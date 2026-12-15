import { accountPattern, hostname, indexRows, pages, requireInventory, scriptPattern } from "./provider.mjs";

function parseRoutes(rows) {
  const indexed = indexRows(rows, row => row?.id, "Worker Route identities");
  return [...indexed.values()].map(({ id, pattern, script }) => {
    const match = typeof pattern === "string" && /^(https?:\/\/)?([^/\s:?#]+)(\/[^\s?#]*)?$/i.exec(pattern);
    requireInventory(accountPattern.test(id) && match &&
      (script == null || (typeof script === "string" && (script === "" || scriptPattern.test(script)))),
      "Worker Route metadata");
    const [, scheme, authority, path] = match;
    const wildcard = authority.startsWith("*");
    const suffix = (wildcard ? authority.slice(1) : authority).toLowerCase();
    requireInventory((wildcard && !suffix) || hostname(wildcard && suffix.startsWith(".") ? suffix.slice(1) : suffix),
      "Worker Route hostname");
    return { id, pattern, script, suffix, wildcard, broad: wildcard && !scheme && path === "/*" };
  });
}

function proof(host, zoneId, routes, active) {
  const base = { host, zoneId };
  const matching = routes.filter(route => route.wildcard ? host.endsWith(route.suffix) : host === route.suffix);
  if (!matching.length) return { ...base, state: "missing" };
  const exact = matching.filter(route => route.pattern === `${host}/*`);
  const [only] = exact;
  // A same-path wildcard host has lower precedence than an exact hostname.
  // A scheme or path exception with another handler can change the association.
  if (exact.length !== 1 || !active.has(only.script) ||
      matching.some(route => route.script !== only.script && !route.broad)) {
    return { ...base, state: "ambiguous" };
  }
  return { ...base, state: "verified", script: only.script, pattern: only.pattern, routeId: only.id };
}

export async function readRouteProofs(get, routeHosts, zoneRows, scripts) {
  const occupied = new Set(scripts.flatMap(row => row.hosts));
  const active = new Set(scripts.map(row => row.script));
  const hosts = [...new Set(routeHosts)].filter(host => !occupied.has(host) && !host.endsWith(".workers.dev"));
  const zones = [...zoneRows].sort((left, right) => right.name.length - left.name.length);
  const byZone = new Map();
  const proofs = [];

  for (const host of hosts) {
    const zone = zones.find(({ name }) => host === name || host.endsWith("." + name));
    if (!zone || zone.status !== "active" || zone.paused) {
      proofs.push({ host, state: "no-zone" });
    } else {
      if (!byZone.has(zone.id)) byZone.set(zone.id, []);
      byZone.get(zone.id).push(host);
    }
  }

  async function readZone([zoneId, names]) {
    try {
      const rows = await pages(get, {
        source: "Worker Routes", path: `/zones/${zoneId}/workers/routes`, singlePage: true,
      });
      const routes = parseRoutes(rows);
      return names.map(host => proof(host, zoneId, routes, active));
    } catch {
      return names.map(host => ({ host, zoneId, state: "unavailable" }));
    }
  }

  // Leave connections available for other Worker sources while isolating failed zones.
  const batches = [...byZone];
  for (let start = 0; start < batches.length; start += 4) {
    const results = await Promise.all(batches.slice(start, start + 4).map(readZone));
    proofs.push(...results.flat());
  }
  return proofs.sort((left, right) => left.host.localeCompare(right.host));
}
