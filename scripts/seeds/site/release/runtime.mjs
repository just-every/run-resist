import {activationSettings} from '../../../../seeds/activation/runtime.mjs';
import {managedRuntime} from '../../../../seeds/managed/scope.mjs';
import {configuration} from '../../../../seeds/site/collector/authority.mjs';
import {bindingEntries} from '../../../../seeds/site/collector/bindings.mjs';
import {ownerTargets} from '../../../../seeds/view/cloudflare/inventory.mjs';
import {claimPage} from './claim-page.mjs';

export {isLoopbackHost} from '../../../../vendor/base/modules/operator-auth/loopback.mjs';

const preview = env => env.RER_PREVIEW_OWNER_SIGNIN === '/auth/owner-signin';
const noStore = {'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer', 'X-Content-Type-Options':'nosniff'};

function empty(status) {
  return new Response(null, {status, headers:noStore});
}

function collectorState(env) {
  if (preview(env)) return 'preview';
  if (env[managedRuntime]) return env[managedRuntime].active ? 'deployment_integrity' : 'awaiting_configuration';
  if (!env.ACCOUNT_ID && !env.INVENTORY_TOKEN && !env.ANALYTICS_TOKEN &&
      !env.RESIST_READERS && !bindingEntries(env).length) return 'awaiting_configuration';
  try {
    const access = configuration(env);
    return access.inventoryToken !== access.analyticsToken &&
      ownerTargets(access.bindings, access.accountId).size > 0 ? 'configured' : 'invalid';
  } catch { return 'invalid'; }
}

async function setupState(env) {
  const row = await env.DB.prepare(`SELECT b.claim_id, o.email, o.role, o.status
    FROM eclipse_collector_release r LEFT JOIN oa_bootstrap b ON b.singleton=1
    LEFT JOIN oa_operators o ON o.id=b.claim_id
    WHERE r.singleton=1 AND r.operation=? AND r.revision=?`)
    .bind(env.SITE_RELEASE, env.SITE_REVISION).first();
  if (!row || !env.OWNER_EMAIL || !env.SESSION_SECRET) return 503;
  if (row.claim_id === null) return 409;
  return row.email === env.OWNER_EMAIL && row.role === 'owner' && row.status === 'active' ? 200 : 503;
}

// Only broker-applied migrations move the release fence. Retired isolates
// cannot reactivate their own code or replace a successor's sample.
export function bindRelease(site, generation, ownerDeployment = false) {
  const scoped = env => ({...env, SCOPE_MODE:'bindings', SITE_RELEASE:generation.operation, SITE_REVISION:generation.revision});
  const settings = env => ownerDeployment && !preview(env) ? activationSettings(env) : env;
  return {
    async fetch(request, bindings, ctx) {
      const installation = scoped(bindings);
      const url = new URL(request.url);
      const origin = request.headers.get('origin');
      const host = request.headers.get('host');
      if (url.protocol !== 'https:' || url.origin !== installation.SITE_ORIGIN ||
          (origin !== null && origin !== url.origin) || (host !== null && host.toLowerCase() !== url.host)) return empty(404);
      const env = await settings(installation);
      const state = await setupState(env).catch(() => 503);
      const collector = collectorState(env);
      if (url.pathname === '/startup' || url.pathname === '/auth/setup-status') {
        if (!['GET', 'HEAD'].includes(request.method)) return empty(405);
        if (url.pathname === '/auth/setup-status') return empty(state);
        if (state === 503) return empty(503);
        if (collector === 'invalid') return empty(503);
        return request.method === 'HEAD' ? empty(200) : Response.json({ready:true,collector},{headers:noStore});
      }
      if (url.pathname === '/health') {
        // Owner CLI verification needs deployment provenance at /health. The
        // Business broker probes /startup and keeps /health measurement-only.
        if (ownerDeployment && (state === 503 || collector === 'invalid')) return empty(503);
        return site.fetch(request, {...env, RESIST_LOCAL:undefined,
          RER_DEPLOY_FINGERPRINT:ownerDeployment ? env.RER_DEPLOY_FINGERPRINT : undefined,
          SITE_RELEASE:state === 200 && collector === 'configured' ? env.SITE_RELEASE : undefined}, ctx);
      }
      if (state === 503) return empty(503);
      if (state === 409 && url.pathname === '/signin' && !preview(env) &&
          ['GET','HEAD'].includes(request.method) && env.SETUP_TOKEN) return claimPage(request.method,noStore);
      // Preview D1 can be a copy of live data. Native auth still works, but
      // omitting the collector identity makes even copied frames unreadable.
      return site.fetch(request, collector === 'configured' || collector === 'deployment_integrity'
        ? env : {...env, SITE_RELEASE:undefined}, ctx);
    },
    scheduled(controller, bindings, ctx) {
      if (preview(bindings)) return;
      ctx.waitUntil((async () => {
        const env = await settings(scoped(bindings));
        if (['configured','deployment_integrity'].includes(collectorState(env)) && await setupState(env) === 200) {
          return site.scheduled(controller, env, ctx);
        }
      })());
    },
  };
}
