import {readInventory, reconcile} from '../inventory.mjs';
import {readMetrics} from '../metrics.mjs';
import {perimeterBindings} from './perimeter.mjs';
import {checkedFetch, GRANT_LIFETIME} from './timing.mjs';

function timestamp(value, now) {
  return Number.isSafeInteger(value) && value > 0 && value <= now + 30_000;
}

function fresh(value, now) {
  return timestamp(value, now) && now - value < GRANT_LIFETIME;
}

async function discovery(policy, env, fetcher) {
  const inventory = await readInventory({accountId: policy.accountId, token: env.INVENTORY_TOKEN,
    routeHosts: policy.targets.flatMap(target => target.hosts), fetcher});
  if (!fresh(inventory.observedAt, Date.now())) throw new Error('Inventory expired');
  return {...reconcile(inventory, policy), inventory};
}

async function traffic(policy, env, now, fetcher) {
  if (!policy.targets.length) return null;
  const metrics = await readMetrics({accountId: policy.accountId, token: env.ANALYTICS_TOKEN,
    scripts: policy.targets.map(target => target.script), now, fetcher});
  if (!fresh(metrics.observedAt, Date.now()) || !fresh(metrics.end, Date.now()) ||
      !timestamp(metrics.start, metrics.end) || metrics.start >= metrics.end) throw new Error('Metrics expired');
  return metrics;
}

export async function snapshot(policy, env, now) {
  const fetcher = checkedFetch();
  const [inventoryResult, metricsResult] = await Promise.allSettled([discovery(policy, env, fetcher), traffic(policy, env, now, fetcher)]);
  const discoveryData = inventoryResult.status === 'fulfilled' ? inventoryResult.value : null;
  const metrics = metricsResult.status === 'fulfilled' ? metricsResult.value : null;
  const at = Date.now();
  const sources = {
    inventory: discoveryData ? {state: 'received', observedAt: discoveryData.inventory.observedAt,
      scripts: discoveryData.inventory.scripts.length} : {state: 'unavailable'},
    periodic: metrics ? {state: 'received', observedAt: metrics.observedAt, start: metrics.start, end: metrics.end,
      returnedScripts: metrics.rows.length, missingScripts: metrics.missingScripts?.length ?? 0} :
      {state: policy.targets.length ? 'unavailable' : 'no-enrolled-scripts'},
  };
  for (const [source, receipt] of Object.entries(sources)) {
    if (receipt.state === 'unavailable') console.warn({event: 'resist.source_gap', source, at});
  }
  const valid = new Set(discoveryData?.valid);
  const issues = new Map();
  for (const issue of discoveryData?.issues ?? []) {
    if (!issues.has(issue.script)) issues.set(issue.script, []);
    issues.get(issue.script).push(issue.kind);
  }
  const listed = new Map((discoveryData?.inventory.scripts ?? []).map(entry => [entry.script, entry]));
  const undeployed = new Set(discoveryData?.inventory.undeployed ?? []);
  const rows = new Map((metrics?.rows ?? []).map(row => [row.script, row]));
  const perimeter = perimeterBindings(policy, discoveryData);
  const scopedScripts = new Set(perimeter.map(binding => binding.script));
  const coverage = [];
  const jobs = [];
  for (const script of new Set([...listed.keys(), ...undeployed, ...policy.targets.map(target => target.script)])) {
    const target = policy.target(script);
    const item = listed.get(script);
    const inventory = !discoveryData ? 'unavailable' : item ? 'listed' : undeployed.has(script) ? 'undeployed' : 'missing';
    if (!target) {
      coverage.push({script, inventory, category: item?.category ?? 'unknown', enrollment: 'unassigned', metric: 'outside-enrollment'});
      continue;
    }
    const verified = valid.has(script);
    const row = rows.get(script);
    const metric = !metrics ? 'unavailable' : !row ? 'no-row' : 'received';
    coverage.push({script, inventory, category: item?.category ?? 'unknown', enrollment: target.mode,
      verification: verified ? 'matched' : discoveryData ? 'unverified' : 'unavailable',
      issues: issues.get(script) ?? [], metric, perimeter: {state: !verified ? 'unverified' :
        scopedScripts.has(script) ? 'pending' : 'no-zone'}});
    jobs.push({script, revision: target.revision, mode: target.mode, hosts: target.hosts, deploymentId: target.deploymentId, activeVersion: target.activeVersion, valid: verified,
      until: verified ? Math.min(at, discoveryData.inventory.observedAt) + GRANT_LIFETIME : 0,
      metrics: row ? {start: metrics.start, end: metrics.end, requests: row.requests, errors: row.errors,
        latestMinute: row.latestMinute ?? null, sampled: row.sampled ?? metrics.sampled ?? null} : null});
  }
  return {sources, coverage, jobs, perimeter};
}
