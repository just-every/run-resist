import { classifier } from "./inventory/classify.mjs";
import { accountPattern, canonicalTimestamp, client, hostname, indexRows, normalizeDnsLabel, pages, requireInventory } from "./inventory/provider.mjs";
import { readRouteProofs } from "./inventory/routes.mjs";
import { bindDomains, listScripts, verifiedWorkersDev, workersDevHost } from "./inventory/surfaces.mjs";

export { readDeployment } from "./inventory/deployment.mjs";

export async function readInventory({ accountId, token, fetcher = fetch, classification, routeHosts = [] }, visitActiveWorker) {
  if (typeof accountId !== "string" || !accountPattern.test(accountId) ||
      typeof token !== "string" || !token.trim()) throw new Error("Cloudflare account and inventory token required");
  const validHosts = value => Array.isArray(value) && value.every(hostname);
  if (typeof routeHosts !== "function" && !validHosts(routeHosts)) throw new Error("Use exact Worker Route hostnames");

  const observedAt = Date.now();
  const get = client(token, fetcher);
  const base = `/accounts/${accountId}/workers`;
  // The legacy list supplies modified_on. The paged list identifies deployed Workers and their subdomain state.
  const [classic, workers, domains, zoneRows, accountSubdomain] = await Promise.all([
    pages(get, { source: "scripts", path: `${base}/scripts`, singlePage: true }),
    pages(get, {
      source: "Workers", path: `${base}/workers`, query: { order_by: "name", order: "asc" },
    }),
    pages(get, { source: "custom domains", path: `${base}/domains` }),
    pages(get, {
      source: "zones", path: "/zones", perPage: 50, query: { "account.id": accountId, order: "name" },
    }),
    get("account Workers subdomain", `${base}/subdomain`, {}, 10007),
  ]);

  const workersSubdomain = normalizeDnsLabel(accountSubdomain?.result?.subdomain);
  requireInventory(accountSubdomain === null || workersSubdomain, "account Workers subdomain");
  const { active, undeployed } = listScripts(classic, workers);
  const { zones, quarantinedHosts } = bindDomains(domains, zoneRows, accountId, active);
  const quarantined = new Set(quarantinedHosts.map(entry => entry.host));
  const classify = classifier(classification);
  const scripts = [...active.keys()].sort().map(script => {
    const { revision, subdomain, hostZones } = active.get(script);
    const hosts = Object.keys(hostZones).sort();
    const workersDevHost = verifiedWorkersDev(script, subdomain, workersSubdomain);
    return {
      script, revision, hosts, hostZones, routeHosts: [], ...classify(script, hosts),
      ...(workersDevHost ? { workersDevHost } : {}),
    };
  });
  indexRows(scripts.filter(row => row.workersDevHost), row => row.workersDevHost, "Worker subdomain ownership");
  // A scoped reader can select its routes after verifying current Worker
  // identities, while using this same consistent account inventory.
  if (typeof routeHosts === "function") {
    const identities = new Map(workers.filter(row => active.has(row.name)).map(row => [row.name, row.id]));
    routeHosts = routeHosts(scripts, identities);
    if (!validHosts(routeHosts)) throw new Error("Use exact Worker Route hostnames");
  }
  const trustedRouteHosts = routeHosts.filter(host => !quarantined.has(host));
  const routeProofs = trustedRouteHosts.length ? await readRouteProofs(get, trustedRouteHosts, zoneRows, scripts) : [];
  const byScript = new Map(scripts.map(row => [row.script, row]));
  for (const route of routeProofs) {
    if (route.state === "verified") byScript.get(route.script).routeHosts.push(route.host);
  }
  // The account viewer can check the provider identity privately after all cross-checks pass.
  if (visitActiveWorker) {
    for (const { name, id } of workers) {
      if (active.has(name)) visitActiveWorker(name, id);
    }
  }
  return {
    accountId, observedAt, scripts, zones, undeployed, routeProofs, quarantinedHosts,
    ...(workersSubdomain ? { workersSubdomain } : {}),
  };
}

function timestampMatches(observed, approved) {
  const instant = canonicalTimestamp(observed);
  return instant !== undefined && instant === canonicalTimestamp(approved);
}

function hostIssue(inventory, row, host, routes) {
  if (row.hosts.includes(host) || (row.workersDevHost && host === row.workersDevHost &&
      host === workersDevHost(row.script, inventory.workersSubdomain))) return;
  const route = routes.get(host);
  if (route?.state === "verified" && route.script === row.script && row.routeHosts?.includes(host)) return;
  if (route?.state === "unavailable") return "route-unavailable";
  if (route?.state === "ambiguous") return "route-ambiguous";
  return "host-drift";
}

export function reconcile(inventory, policy) {
  const scripts = new Map(inventory.scripts.map(row => [row.script, row]));
  const routes = new Map((inventory.routeProofs ?? []).map(route => [route.host, route]));
  const quarantined = new Set((inventory.quarantinedHosts ?? []).map(entry => entry.host));
  const assigned = new Set(policy.targets.map(target => target.script));
  const valid = [];
  const issues = [];

  for (const target of policy.targets) {
    const { script, hosts, mode, revision } = target;
    const row = scripts.get(script);
    let kind;
    if (inventory.accountId !== policy.accountId || !accountPattern.test(policy.accountId ?? "")) {
      kind = "account-mismatch";
    } else if (!row) kind = "missing-script";
    else if (!timestampMatches(row.revision, revision)) kind = "revision-drift";
    else if ((mode !== "observe" && mode !== "enforce") || !Array.isArray(hosts) ||
      (mode === "enforce" && !hosts.length)) kind = "invalid-assignment";
    else {
      for (const host of hosts) {
        kind = quarantined.has(host) ? "host-quarantined" : hostIssue(inventory, row, host, routes);
        if (kind) break;
      }
    }

    if (kind) issues.push({ script, kind });
    else valid.push(script);
  }

  const unassigned = [...scripts.keys()].filter(script => !assigned.has(script));
  return { valid, issues, unassigned };
}
