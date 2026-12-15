import { accountPattern, hostname } from '../inventory/provider.mjs';

export function requireFact(ok, message) {
  if (!ok) throw new Error(message);
}

export function overlaps(pattern, host) {
  // The new route covers every path and both schemes. All that can disjoint two
  // routes here is an exact host or a legal leading-wildcard suffix.
  const authority = pattern.replace(/^https?:\/\//i, '').split('/')[0].toLowerCase();
  if (authority === '*') return true;
  const suffix = authority.replace(/^\*/, '').replace(/^\./, '');
  requireFact(hostname(suffix), 'Unrecognized route pattern; ownership review required.');
  if (authority === suffix) return host === suffix;
  if (authority === '*.' + suffix) return host.endsWith('.' + suffix);
  if (authority === '*' + suffix) return host.endsWith(suffix);
  throw new Error('Unrecognized route pattern; ownership review required.');
}

export async function provider({ fetcher, token, path, method = 'GET', payload, allowMissing = false }) {
  requireFact(typeof token === 'string' && token.length > 0, 'Missing scoped provider token.');
  const result = await fetcher('https://api.cloudflare.com/client/v4' + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: {Authorization: 'Bearer ' + token, ...(payload && {'Content-Type': 'application/json'})},
    ...(payload && {body: JSON.stringify(payload)}),
  });
  if (allowMissing && result.status === 404) { await result.body?.cancel(); return null; }
  requireFact(result.ok, 'Provider request failed (HTTP ' + result.status + ').');
  const body = await result.json();
  requireFact(body?.success === true && (body.errors == null || (Array.isArray(body.errors) && !body.errors.length)),
    'Provider did not confirm the operation.');
  return body;
}

export const pathFor = zoneId => {
  requireFact(typeof zoneId === 'string' && accountPattern.test(zoneId), 'Invalid zone identity.');
  return '/zones/' + zoneId + '/workers/routes';
};

export async function inspectRoutes(plan, access, ownedId = null, {teardown = false} = {}) {
  const {result: routes, result_info: page} = await provider({...access,
    token: access.routeRead, path: pathFor(plan.zoneId)});
  requireFact(Array.isArray(routes) && (!page || (page.total_count === routes.length &&
    page.count === routes.length && page.page === 1 && (page.total_pages ?? 1) <= 1)),
    'Incomplete zone routes.');
  const ids = new Set();
  let owned = false;
  for (const row of routes) {
    requireFact(typeof row?.id === 'string' && accountPattern.test(row.id) && !ids.has(row.id) &&
      typeof row.pattern === 'string' && row.pattern.length > 0, 'Malformed zone route.');
    ids.add(row.id);
    if (row.id === ownedId) {
      requireFact(row.pattern === plan.host + '/*' && row.script === plan.service, 'Owned route drift.');
      owned = true;
    } else if (teardown) {
      requireFact(row.pattern !== plan.host + '/*', 'Another route now holds the recorded pattern.');
    } else {
      requireFact(!overlaps(row.pattern, plan.host), 'Another route overlaps this host.');
      requireFact(plan.allowOtherRoutes, 'Non-overlapping routes present. Review the zone and explicitly allow other routes.');
    }
  }
  return owned;
}
