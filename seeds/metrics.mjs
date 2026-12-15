import {
  PAGE_LIMIT, bucket, completedWindow, isCount, isDimension, isScript, providerRows,
  queryBatches, sampledInterval, scope,
} from "./metrics/provider.mjs";

export { readSecurityEvents } from "./metrics/security.mjs";
export { readPerimeter } from "./metrics/perimeter.mjs";

const QUERY = `query SeedWorkerMetrics($account: string, $scripts: [string!], $from: Time, $to: Time) {
  viewer { accounts(filter: { accountTag: $account }) {
    accountTag
    workersInvocationsAdaptive(limit: ${PAGE_LIMIT}, filter: {
      scriptName_in: $scripts, datetime_geq: $from, datetime_lt: $to
    }) {
      dimensions { scriptName status datetimeMinute }
      sum { requests errors }
      avg { sampleInterval }
    }
  } }
}`;

export async function readMetrics({ accountId, scripts, token, now = Date.now(), fetcher = fetch }) {
  scope(accountId, scripts, isScript);
  const window = completedWindow(now);
  const summaries = await queryBatches(scripts, async (batch) => {
    const rows = await providerRows({
      fetcher, token, query: QUERY, variables: { account: accountId, scripts: batch }, window,
      level: "accounts", id: accountId, field: "workersInvocationsAdaptive",
    });
    return summarize(rows, batch, window);
  });
  const reported = new Set(summaries.map((row) => row.script));
  return { ...window, rows: summaries, missingScripts: scripts.filter((script) => !reported.has(script)) };
}

function summarize(rows, batch, window) {
  const approved = new Set(batch);
  const seen = new Set();
  const byScript = new Map();
  for (const row of rows) {
    const { scriptName: script, status, datetimeMinute } = row?.dimensions ?? {};
    const { requests, errors } = row?.sum ?? {};
    const interval = row?.avg?.sampleInterval;
    const minute = bucket(datetimeMinute, window);
    const key = JSON.stringify([script, status, minute]);
    if (!approved.has(script) || !isDimension(status) || !Number.isFinite(minute) ||
        !isCount(requests) || !isCount(errors) || errors > requests || !sampledInterval(interval) || seen.has(key)) {
      throw new Error("Invalid Cloudflare Worker metric group");
    }
    seen.add(key);
    if (!byScript.has(script)) {
      byScript.set(script, { script, requests: 0, errors: 0, latestMinute: minute, sampled: false, outcomes: {} });
    }
    const summary = byScript.get(script);
    summary.requests += requests;
    summary.errors += errors;
    summary.latestMinute = Math.max(summary.latestMinute, minute);
    summary.sampled ||= interval > 1;
    const prior = Object.hasOwn(summary.outcomes, status) ? summary.outcomes[status] : 0;
    summary.outcomes[status] = prior + requests;
    if (!isCount(summary.requests) || !isCount(summary.errors)) throw new Error("Cloudflare Worker metric overflow");
  }
  return [...byScript.values()];
}
