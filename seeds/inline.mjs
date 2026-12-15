import { guard } from './edge.mjs';
import { gap } from './edge/delivery.mjs';
import { isIngressAuthorization } from './edge/https-protocol.mjs';
import { httpsLedger } from './edge/https-client.mjs';
import { deriveActorSecret, deriveHttpsActorSecret, httpsScope } from './edge/token.mjs';

// Enroll only a public module-worker HTTP entrypoint. Incoming private
// service bindings must be excluded by the deployment's trust boundary.
export function protectSeed(app, { script, hosts, mode, transport = 'rpc', accountId, service, adminHost }) {
  if (typeof app?.fetch !== 'function' || typeof script !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(script) ||
      !Array.isArray(hosts) || !hosts.length ||
      hosts.some(host => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host) || !host.includes('.')) ||
      !['https', 'rpc'].includes(transport) || !['enforce', 'observe'].includes(mode)) throw new Error('Invalid seed wrapper');
  const remote = transport === 'https' ? httpsScope(accountId, service, adminHost, script) : null;
  if (remote && hosts.includes(remote.adminHost)) throw new Error('Defender host cannot be a seed host');
  const target = Object.freeze({ script, mode, hosts: Object.freeze([...hosts]) });
  const views = new WeakMap();
  function bindings(env) {
    let view = views.get(env);
    if (!view) {
      const descriptors = Object.getOwnPropertyDescriptors(env);
      delete descriptors.RESIST;
      delete descriptors.RESIST_TOKEN;
      view = { app: Object.create(Object.getPrototypeOf(env), descriptors) };
      views.set(env, view);
    }
    return view;
  }
  const wrapped = Object.create(app);
  // Each modules-format event receives the environment as its second
  // argument. Retain the original handler's receiver, result and context.
  for (const name of ['scheduled', 'queue', 'email', 'tail', 'trace', 'tailStream', 'test', 'connect']) {
    if (typeof app[name] === 'function') Object.defineProperty(wrapped, name, {
      enumerable: true, value: (event, env, ctx) => app[name](event, bindings(env).app, ctx),
    });
  }
  Object.defineProperty(wrapped, 'fetch', { enumerable: true, async value(request, env, ctx) {
    const view = bindings(env);
    if (isIngressAuthorization(request.headers.get('authorization'))) {
      return new Response(null, {status: 403, headers: {'cache-control': 'no-store'}});
    }
    const origin = r => app.fetch(r, view.app, ctx);
    if (!target.hosts.includes(new URL(request.url).host)) return origin(request);
    const token = env.RESIST_TOKEN;
    try {
      if (!remote && !env.RESIST) throw new Error('Missing binding');
      if (!view.signing || view.token !== token) {
        const actor = remote ? deriveHttpsActorSecret : deriveActorSecret;
        view.signing = { IP_KEY: await actor(token, script) };
        view.token = token;
      }
    } catch {
      gap('inline-binding-unavailable');
      return origin(request);
    }
    const ledger = remote ? httpsLedger(token, remote) : {
      admit: data => env.RESIST.admit(token, { script, ...data }),
      repairGrant: data => env.RESIST.repairGrant(token, { script, ...data }),
      record: data => env.RESIST.record(token, { script, ...data }),
    };
    return guard({ request, env: view.signing, ctx, target, origin, ledger });
  } });
  return wrapped;
}
