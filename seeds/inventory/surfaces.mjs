import { accountPattern, canonicalTimestamp, hostname, indexRows, normalizeDnsLabel, requireInventory, scriptPattern, timestamp } from "./provider.mjs";

export function listScripts(classicRows, workerRows) {
  const classic = indexRows(classicRows, row => row?.id, "script identities");
  const workers = indexRows(workerRows, row => row?.name, "Worker identities");
  indexRows(workerRows, row => row?.id, "immutable Worker identities");
  const active = new Map();
  const undeployed = [];
  for (const [script, worker] of workers) {
    const revision = canonicalTimestamp(worker.updated_on);
    requireInventory(scriptPattern.test(script) && accountPattern.test(worker.id) && revision, "Worker metadata");
    const known = classic.get(script);
    if (worker.deployed_on === null) {
      requireInventory(!known || canonicalTimestamp(known.modified_on) === revision, "undeployed Worker cross-check");
      undeployed.push(script);
      continue;
    }
    requireInventory(timestamp(worker.deployed_on) && canonicalTimestamp(known?.modified_on) === revision,
      "deployed Worker revision cross-check");
    active.set(script, { revision, subdomain: worker.subdomain, hostZones: {} });
  }
  requireInventory([...classic.keys()].every(script => workers.has(script)), "Worker coverage cross-check");
  return { active, undeployed: undeployed.sort() };
}

export function bindDomains(domains, zones, accountId, active) {
  const zoneIndex = indexRows(zones, row => row?.id, "zone identities");
  indexRows(zones, row => row?.name, "zone names");
  for (const [zoneId, zone] of zoneIndex) {
    requireInventory(accountPattern.test(zoneId) && hostname(zone.name) && zone.account?.id === accountId &&
      typeof zone.status === "string" && typeof zone.paused === "boolean", "account zone metadata");
  }
  const byDomain = indexRows(domains, row => row?.hostname, "custom hostname identities");
  const quarantinedHosts = [];
  for (const [host, domain] of byDomain) {
    const { environment, enabled, service, zone_id: zoneId, zone_name: zoneName } = domain;
    const zone = zoneIndex.get(zoneId);
    requireInventory(hostname(host) && !host.endsWith(".workers.dev") && typeof enabled === "boolean" &&
      typeof environment === "string" && typeof service === "string" && typeof zoneId === "string" &&
      accountPattern.test(zoneId) && hostname(zoneName),
      "custom hostname metadata");
    if (!zone || zone.name !== zoneName || (host !== zoneName && !host.endsWith("." + zoneName))) {
      quarantinedHosts.push({ host, zoneId, reason: "zone-unverified" });
      continue;
    }
    if (zone.status !== "active" || zone.paused) {
      quarantinedHosts.push({ host, zoneId, reason: "zone-inactive" });
      continue;
    }
    if (!enabled || environment !== "production") continue;
    const worker = active.get(service);
    requireInventory(worker, "custom hostname Worker association");
    worker.hostZones[host] = zoneId;
  }
  const activeZones = zones.filter(zone => zone.status === "active" && !zone.paused)
    .map(zone => ({ host: zone.name, zoneId: zone.id }))
    .sort((a, b) => a.host.localeCompare(b.host));
  return { zones: activeZones, quarantinedHosts };
}

export function workersDevHost(script, accountSubdomain) {
  const name = normalizeDnsLabel(script);
  const namespace = normalizeDnsLabel(accountSubdomain);
  if (name && namespace) return `${name}.${namespace}.workers.dev`;
}

export function verifiedWorkersDev(script, subdomain, accountSubdomain) {
  if (subdomain == null) return undefined;
  requireInventory(typeof subdomain === "object" && !Array.isArray(subdomain) &&
    (subdomain.enabled === undefined || typeof subdomain.enabled === "boolean"),
    "Worker subdomain metadata");
  if (subdomain.enabled !== true) return undefined;
  const exactHost = workersDevHost(script, accountSubdomain);
  const authority = typeof subdomain.url === "string" && /^https:\/\/([A-Za-z0-9.-]+)$/.exec(subdomain.url)?.[1];
  requireInventory(exactHost && authority && authority.toLowerCase() === exactHost,
    "Worker subdomain account association");
  return exactHost;
}
