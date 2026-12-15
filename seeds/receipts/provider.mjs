import { accountPattern, client, normalizeDnsLabel, pages } from '../inventory/provider.mjs';
import { readRouteProofs } from '../inventory/routes.mjs';
import { workersDevHost } from '../inventory/surfaces.mjs';
import { uuid } from './input.mjs';

// Only the first deployment serves traffic. Never search history for a matching receipt.
export function providerChecks(discovery, token, fetcher) {
  const { inventory, accountId } = discovery;
  const get = client(token, fetcher);
  const base = `/accounts/${accountId}/workers`;
  let namespace;
  const zones = new Map();
  function getZone(zoneId) {
    if (!accountPattern.test(zoneId ?? '') || !inventory.zones?.some(zone => zone.zoneId === zoneId))
      throw new Error('Zone absent from discovery.');
    if (!zones.has(zoneId)) zones.set(zoneId, get('receipt zone', `/zones/${zoneId}`).then(({ result }) => {
      if (result?.account?.id !== accountId || result.id !== zoneId || result.paused !== false || result.status !== 'active' ||
        !inventory.zones.some(zone => zone.zoneId === zoneId && zone.host === result.name)) throw new Error('Zone changed.');
      return { id: zoneId, name: result.name, paused: false, status: 'active' };
    }));
    return zones.get(zoneId);
  }
  return {
    async serving(script) {
      const body = await get('serving deployment', `${base}/scripts/${script}/deployments`, { per_page: 1 });
      const current = body.result?.deployments?.[0];
      if (!uuid(current?.id) || !Array.isArray(current.versions) || current.versions.length === 0) return { reason: 'serving-unproven' };
      if (current.versions.length !== 1 || current.versions[0]?.percentage !== 100) return { reason: 'split-deployment' };
      const version = current.versions[0].version_id;
      if (!uuid(version)) return { reason: 'serving-unproven' };
      return { deployment: current.id.toLowerCase(), version: version.toLowerCase() };
    },
    async hosts(row) {
      namespace ??= get('receipt account namespace', `${base}/subdomain`);
      const [account, subdomain, domains] = await Promise.all([
        namespace, get('receipt Worker subdomain', `${base}/scripts/${row.script}/subdomain`),
        pages(get, { source: 'receipt custom domains', path: `${base}/domains`, query: { service: row.script } })
      ]);
      const currentNamespace = normalizeDnsLabel(account.result?.subdomain);
      if (!currentNamespace || currentNamespace !== inventory.workersSubdomain || typeof subdomain.result?.enabled !== 'boolean') return false;
      if (subdomain.result.enabled) {
        const alias = workersDevHost(row.script, currentNamespace);
        if (!alias || alias !== row.workersDevHost) return false;
      } else if (row.workersDevHost !== undefined) return false;
      const live = new Set();
      for (const domain of domains) {
        if (domain.service !== row.script || typeof domain.enabled !== 'boolean' || typeof domain.environment !== 'string') return false;
        if (!domain.enabled || domain.environment !== 'production') continue;
        const zone = await getZone(domain.zone_id);
        if (zone.name !== domain.zone_name || row.hostZones?.[domain.hostname] !== zone.id || live.has(domain.hostname)) return false;
        live.add(domain.hostname);
      }
      if (live.size !== row.hosts.length || !row.hosts.every(host => live.has(host))) return false;
      const routeHosts = row.routeHosts ?? [];
      if (!routeHosts.length) return true;
      const selectedZones = await Promise.all(routeHosts.map(host => {
        const proof = inventory.routeProofs?.find(r => r.host === host && r.state === 'verified' && r.script === row.script);
        return getZone(proof?.zoneId);
      }));
      const routes = await readRouteProofs(get, routeHosts, selectedZones, [row]);
      return routes.length === routeHosts.length && routes.every(route => route.state === 'verified' && route.script === row.script);
    }
  };
}
