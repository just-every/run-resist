import {
  PAGE_LIMIT, completedWindow, isHost, isScopeId, providerResponse, queryBatches, requireToken,
} from "./provider.mjs";
import { SECURITY_DATASET, SECURITY_SELECTION, securityBuckets } from "./security.mjs";

// Cloudflare permits ten zone scopes per GraphQL request.
const ZONES_PER_QUERY = 10;
const QUERY = `query SeedPerimeter($zones: [string!], $hosts: [string!], $from: Time, $to: Time) {
  viewer { zones(filter: { zoneTag_in: $zones }) {
    zoneTag
    ${SECURITY_SELECTION}
  } }
}`;

export async function readPerimeter({ zones, token, now = Date.now(), fetcher = fetch }) {
  const scopes = enrolledZones(zones);
  const window = completedWindow(now);
  const results = { ...window, rows: [], hostsWithoutRows: [], unavailableZones: [] };
  if (!scopes.length) return results;

  requireToken(token);
  const batches = await queryBatches(scopes, (batch) => readBatch(batch, { fetcher, token, window }), ZONES_PER_QUERY);
  for (const batch of batches) {
    results.rows.push(...batch.rows);
    results.hostsWithoutRows.push(...batch.hostsWithoutRows);
    results.unavailableZones.push(...batch.unavailableZones);
  }
  return results;
}

function enrolledZones(zones) {
  if (!Array.isArray(zones)) throw new Error("Invalid Cloudflare perimeter scope");
  const zoneIds = new Set();
  const hostnames = new Set();
  const scopes = [];
  for (const entry of zones) {
    const { zoneId, hosts } = entry ?? {};
    if (!isScopeId(zoneId) || !Array.isArray(hosts) || zoneIds.has(zoneId)) {
      throw new Error("Invalid Cloudflare perimeter scope");
    }
    zoneIds.add(zoneId);
    for (const host of hosts) {
      if (!isHost(host) || hostnames.has(host)) throw new Error("Invalid Cloudflare perimeter host");
      hostnames.add(host);
    }
    if (hosts.length) scopes.push({ zoneId, hosts: new Set(hosts) });
  }
  return scopes;
}

async function readBatch(scopes, { fetcher, token, window }) {
  const allowed = new Map(scopes.map(({ zoneId, hosts }) => [zoneId, hosts]));
  const zoneIds = [...allowed.keys()];
  const result = { rows: [], hostsWithoutRows: [], unavailableZones: zoneIds };
  let body;
  try {
    body = await providerResponse({
      fetcher, token, window, query: QUERY,
      variables: { zones: zoneIds, hosts: scopes.flatMap(({ hosts }) => [...hosts]) },
    });
  } catch {
    return result;
  }
  const zones = body?.data?.viewer?.zones;
  if (!Array.isArray(zones)) return result;

  // An unscoped error can affect the whole response. A scoped error applies
  // only to its response index, which is never used to assign a zone identity.
  const failed = failedIndices(body.errors, zones.length);
  if (failed === null) return result;

  const received = new Set();
  const complete = new Set();
  for (const [index, zone] of zones.entries()) {
    if (!zone) continue;
    const zoneId = zone.zoneTag;
    const hosts = allowed.get(zoneId);
    if (!hosts || received.has(zoneId)) throw new Error("Invalid Cloudflare perimeter zone");
    received.add(zoneId);

    const groups = zone[SECURITY_DATASET];
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      const host = group?.dimensions?.clientRequestHTTPHost;
      if (typeof host === "string" && !hosts.has(host)) throw new Error("Invalid Cloudflare perimeter host pairing");
    }
    if (groups.length >= PAGE_LIMIT || failed.has(index)) continue;
    let rows;
    try {
      rows = securityBuckets(groups, hosts, window);
    } catch {
      continue;
    }
    const reported = new Set(rows.map(({ host }) => host));
    result.rows.push(...rows.map((row) => ({ zoneId, ...row })));
    result.hostsWithoutRows.push(...[...hosts].filter((host) => !reported.has(host)));
    complete.add(zoneId);
  }
  result.unavailableZones = zoneIds.filter((zoneId) => !complete.has(zoneId));
  return result;
}

function failedIndices(errors, zonesLength) {
  const indices = new Set();
  if (errors == null) return indices;
  if (!Array.isArray(errors)) return null;
  for (const error of errors) {
    const path = error?.path;
    if (!Array.isArray(path)) return null;
    const prefix = path[0] === "SeedPerimeter" ? 1 : 0;
    const [viewer, zones, index] = path.slice(prefix);
    if (viewer !== "viewer" || zones !== "zones" || !/^(0|[1-9]\d*)$/.test(String(index)) ||
        Number(index) >= zonesLength) return null;
    indices.add(Number(index));
  }
  return indices;
}
