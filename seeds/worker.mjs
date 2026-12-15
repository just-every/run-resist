import {guard} from './edge.mjs';
import {httpsIngress} from './edge/https-ingress.mjs';
import {ingressPrefix, isIngressAuthorization} from './edge/https-protocol.mjs';
import {collectTail} from './tail.mjs';
import {installPolicy, ingressLedger, ledgerStub} from './runtime/policy.mjs';
import {managerPrefix} from './runtime/manager-token.mjs';
import {operator} from './runtime/operator.mjs';

export {Ledger} from './ledger.mjs';
export {SeedIngress} from './edge/service.mjs';

export function makeDefender(config) {
  const policy = installPolicy(config);
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      const authorization = request.headers.get('Authorization');
      if (url.hostname === policy.adminHost && !url.port) {
        if (url.protocol !== 'https:') return new Response(null, {status: 403});
        if (url.pathname.startsWith(ingressPrefix)) return httpsIngress(request, env, policy, url);
        if (isIngressAuthorization(authorization)) return new Response(null, {status: 401});
        return operator(request, env, url.pathname);
      }
      const target = policy.host(url.hostname);
      if (!target || url.port) return new Response(null, {status: 404});
      // A misaddressed defender credential must never reach the enrolled origin.
      if (isIngressAuthorization(authorization)) return new Response(null, {status: 403});
      if (authorization && /^Bearer\s+/i.test(authorization)) {
        const token = authorization.replace(/^Bearer\s+/i, '');
        if (token.startsWith(managerPrefix) || /^resist-status-v1\.[0-9a-f]{64}$/.test(token) ||
            (token.length >= 32 && (token === env.ADMIN_KEY || token === env.REPAIR_FEED_KEY))) {
          return new Response(null, {status: 403, headers: {'Cache-Control': 'no-store'}});
        }
      }
      // A Cloudflare Route in front of an enrolled same-host Custom Domain runs
      // this guard before that domain's Worker. Fetch forwards the original request.
      return guard({request, env, ctx, target, ledger: ingressLedger(env, target), origin: req => fetch(req)});
    },
    scheduled(_controller, env, ctx) {
      ctx.waitUntil(ledgerStub(env).check('scheduled'));
    },
    async tail(events, env) {
      await collectTail({events, policy, ledgerFor: target => ingressLedger(env, target)});
    },
  };
}
