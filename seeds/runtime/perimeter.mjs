import {readPerimeter} from '../metrics.mjs';
import {checkedFetch, GRANT_LIFETIME} from './timing.mjs';

const terminating = new Set(['block', 'challenge', 'jschallenge', 'managedchallenge', 'connectionclose', 'forceconnectionclose']);
const MIN_PER_ZONE_MINUTE = 20;

export function perimeterBindings(policy, discovery) {
  if (!discovery) return [];
  const inventory = discovery.inventory;
  const zones = new Set(inventory.zones.map(zone => zone.zoneId));
  const routes = new Map(inventory.routeProofs.filter(row => row.state === 'verified').map(row => [row.host, row]));
  const scripts = new Map(inventory.scripts.map(row => [row.script, row]));
  const result = [];
  for (const script of discovery.valid) {
    const target = policy.target(script);
    const row = scripts.get(script);
    for (const host of target.hosts) {
      if (host.endsWith('.workers.dev')) continue;
      const route = routes.get(host);
      const zoneId = row.hostZones[host] ?? (route?.script === script ? route.zoneId : null);
      if (zones.has(zoneId)) result.push({script, host, zoneId});
    }
  }
  return result;
}

// Only account-local totals cross the notification boundary. One qualifying
// minute is sufficient; use the strongest single minute in a completed window.
function simultaneous(minutes, start, end) {
  let best;
  for (const zones of minutes.values()) {
    const substantial = [...zones.values()].filter(row => row.count >= MIN_PER_ZONE_MINUTE);
    if (substantial.length < 2) continue;
    const requests = substantial.reduce((sum, row) => sum + row.count, 0);
    if (!best || requests > best.requests) best = {start, end, requests,
      affectedZones: substantial.length, sampled: substantial.some(row => row.sampled)};
  }
  return best;
}

export async function reviewPerimeter(bindings, generation, env) {
  const grouped = new Map();
  const owners = new Map();
  const summaries = new Map();
  for (const {script, host, zoneId} of bindings) {
    if (!grouped.has(zoneId)) grouped.set(zoneId, []);
    grouped.get(zoneId).push(host);
    owners.set(host, script);
    if (!summaries.has(script)) summaries.set(script, {hosts: 0, unavailable: 0, withoutRows: 0, requests: 0, sampled: false});
    summaries.get(script).hosts++;
  }
  const zones = [...grouped].map(([zoneId, hosts]) => ({zoneId, hosts}));
  const base = {checkedAt: generation, hosts: bindings.length, zones: zones.length};
  if (!zones.length) return {source: {...base, state: 'no-verified-zones'}, scripts: []};
  let data;
  if (Date.now() - generation < GRANT_LIFETIME) {
    try {
      data = await readPerimeter({zones, token: env.ANALYTICS_TOKEN, now: generation, fetcher: checkedFetch()});
    } catch { /* All assigned hosts are explicitly unavailable below. */ }
  }
  const unavailable = new Set(data ? data.unavailableZones : grouped.keys());
  for (const zone of unavailable) for (const host of grouped.get(zone)) summaries.get(owners.get(host)).unavailable++;
  for (const host of data?.hostsWithoutRows ?? []) summaries.get(owners.get(host)).withoutRows++;
  const minutes = new Map();
  for (const row of data?.rows ?? []) {
    if (!terminating.has(row.action.toLowerCase()) || !row.requests) continue;
    const script = summaries.get(owners.get(row.host));
    script.requests += row.requests;
    script.sampled ||= row.sampleInterval > 1;
    if (!minutes.has(row.minute)) minutes.set(row.minute, new Map());
    const zones = minutes.get(row.minute);
    const stats = zones.get(row.zoneId) ?? {count: 0, sampled: false};
    stats.count += row.requests;
    stats.sampled ||= row.sampleInterval > 1;
    zones.set(row.zoneId, stats);
  }
  const scripts = [...summaries].map(([script, summary]) => {
    const state = summary.unavailable === summary.hosts ? 'unavailable' : summary.unavailable ? 'partial' :
      summary.withoutRows === summary.hosts ? 'no-row' : 'received';
    // Missing rows have no quantitative meaning. A zero requests value is
    // reported only when at least one actual action bucket was returned.
    if (summary.unavailable + summary.withoutRows === summary.hosts) delete summary.requests;
    return {script, state, ...summary};
  });
  const incident = data && simultaneous(minutes, data.start, data.end);
  if (scripts.some(row => !Number.isSafeInteger(row.requests ?? 0)) ||
      (incident && !Number.isSafeInteger(incident.requests))) {
    return {source: {...base, state: 'unavailable', unavailableZones: zones.length, withoutRows: 0},
      scripts: scripts.map(({script}) => ({script, state: 'unavailable'}))};
  }
  const state = unavailable.size === zones.length ? 'unavailable' : unavailable.size ? 'partial' : 'received';
  return {source: {...base, state, unavailableZones: unavailable.size, withoutRows: data?.hostsWithoutRows.length ?? 0,
    ...(data ? {start: data.start, end: data.end} : {}),
    ...(state !== 'unavailable' ? {observedAt: data.observedAt} : {})},
    scripts, incident};
}
