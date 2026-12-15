const api = 'https://api.cloudflare.com';
const base = '/client/v4';

export function readCredentials(env) {
  const { INVENTORY_TOKEN, ANALYTICS_TOKEN } = env;
  if (![INVENTORY_TOKEN, ANALYTICS_TOKEN].every(token => typeof token === 'string' && /^[\x21-\x7e]{1,5000}$/.test(token)) ||
      INVENTORY_TOKEN === ANALYTICS_TOKEN || [INVENTORY_TOKEN, ANALYTICS_TOKEN].includes(env.CLOUDFLARE_API_TOKEN)) {
    throw new Error('Supply distinct read-only INVENTORY_TOKEN and ANALYTICS_TOKEN credentials through the environment.');
  }
  return { INVENTORY_TOKEN, ANALYTICS_TOKEN };
}

// The preview can collect from the selected account. No runtime request can
// reach a deploy endpoint, another origin, or a credential-bearing redirect.
export function reader({ accountId, INVENTORY_TOKEN, ANALYTICS_TOKEN }, fetcher, signal) {
  const inventory = new Set(['scripts', 'workers', 'domains', 'subdomain']
    .map(path => `${base}/accounts/${accountId}/workers/${path}`));

  return async request => {
    try {
      const url = new URL(request.url);
      const { pathname, searchParams } = url;
      if (url.origin !== api || url.username || url.password || url.hash) return new Response(null, { status: 403 });
      const zoneList = pathname === base + '/zones' &&
        searchParams.getAll('account.id').length === 1 && searchParams.get('account.id') === accountId;
      const analytics = request.method === 'POST' && pathname === base + '/graphql' && !url.search;
      const allowed = analytics || request.method === 'GET' && (zoneList || inventory.has(pathname));
      const token = analytics ? ANALYTICS_TOKEN : INVENTORY_TOKEN;
      if (!allowed || request.headers.get('authorization') !== 'Bearer ' + token) {
        return new Response(null, { status: 403 });
      }

      let body;
      if (analytics) {
        const payload = await request.json();
        if (!payload || Object.keys(payload).some(key => !['query', 'variables'].includes(key)) ||
            typeof payload.query !== 'string' || !/^query\s+\w+\s*\(/.test(payload.query) ||
            /\bmutation\b/i.test(payload.query) || payload.variables?.account !== accountId) {
          return new Response(null, { status: 403 });
        }
        body = JSON.stringify(payload);
      }
      const response = await fetcher(url, {
        method: request.method, redirect: 'error', body,
        headers: { authorization: 'Bearer ' + token, accept: 'application/json',
          ...(analytics && { 'content-type': 'application/json' }) },
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      return new Response(await response.arrayBuffer(), {
        status: response.status, headers: { 'content-type': 'application/json' },
      });
    } catch {
      return new Response(null, { status: 502 });
    }
  };
}
