import {
  PAGE_LIMIT, bucket, completedWindow, isCount, isDimension, isHost, providerRows,
  queryBatches, sampledInterval, scope,
} from "./provider.mjs";

export const SECURITY_DATASET = "httpRequestsAdaptiveGroups";

export const SECURITY_SELECTION = `
    ${SECURITY_DATASET}(limit: ${PAGE_LIMIT}, filter: {
      clientRequestHTTPHost_in: $hosts, datetime_geq: $from, datetime_lt: $to,
      requestSource: "eyeball", securityAction_neq: "unknown"
    }) {
      dimensions { clientRequestHTTPHost datetimeMinute securityAction }
      count
      avg { sampleInterval }
    }`;

const QUERY = `query SeedEdgeSecurity($zone: string, $hosts: [string!], $from: Time, $to: Time) {
  viewer { zones(filter: { zoneTag: $zone }) {
    zoneTag
    ${SECURITY_SELECTION}
  } }
}`;

export async function readSecurityEvents({ zoneId, hosts, token, now = Date.now(), fetcher = fetch }) {
  scope(zoneId, hosts, isHost);
  const window = completedWindow(now);
  const rows = await queryBatches(hosts, async (batch) => {
    const groups = await providerRows({
      fetcher, token, query: QUERY, variables: { zone: zoneId, hosts: batch }, window,
      level: "zones", id: zoneId, field: SECURITY_DATASET,
    });
    return securityBuckets(groups, batch, window);
  });
  const reported = new Set(rows.map((row) => row.host));
  return { ...window, rows, hostsWithoutRows: hosts.filter((host) => !reported.has(host)) };
}

export function securityBuckets(groups, batch, window) {
  const approved = new Set(batch);
  const seen = new Set();
  return groups.map((group) => {
    const { clientRequestHTTPHost: host, datetimeMinute, securityAction: action } = group?.dimensions ?? {};
    const sampleInterval = group?.avg?.sampleInterval;
    const requests = group?.count;
    const minute = bucket(datetimeMinute, window);
    const key = JSON.stringify([host, action, minute]);
    if (!approved.has(host) || !Number.isFinite(minute) || !isDimension(action) || action === "unknown" ||
        !isCount(requests) || !sampledInterval(sampleInterval) || seen.has(key)) {
      throw new Error("Invalid Cloudflare security metric group");
    }
    seen.add(key);
    return { host, minute, action, requests, sampleInterval };
  });
}
