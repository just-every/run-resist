import { isLoopbackHost } from '@rer/operator-auth/loopback.mjs';

export function localSite(env, url) {
  return env.RESIST_LOCAL === 'true' && url.origin === env.SITE_ORIGIN && isLoopbackHost(url.hostname);
}

export function exactOrigin(request, url, env) {
  const requestOrigin = request.headers.get('Origin');
  const host = request.headers.get('Host');
  const local = localSite(env, url);
  const transport = url.protocol === 'https:' || (local && url.protocol === 'http:');
  return transport && url.origin === env.SITE_ORIGIN &&
    (host?.toLowerCase() === url.host || (host === null && !local)) &&
    (requestOrigin === null || requestOrigin === env.SITE_ORIGIN);
}
