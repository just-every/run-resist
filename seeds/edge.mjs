import { gap, within } from './edge/delivery.mjs';
import { ingressAddress, scopeKey } from './edge/identity.mjs';
import { projectPrivateResponse } from './edge/private-response.mjs';

// origin receives the original request, including the original body stream
// and redirect policy. No inspection, cloning or replay of either HTTP body.
export async function guard({ request, env, ctx, target, ledger, origin }) {
  const at = Date.now();
  const url = new URL(request.url);
  const host = url.hostname;
  if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password ||
      !target?.hosts.includes(host)) {
    gap('unassigned-host');
    return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
  }

  const actor = ingressAddress(request);
  if (!actor) {
    gap('unattributed-ingress');
    return origin(request);
  }
  let key;
  try {
    // A WHATWG URL can collapse dot segments that are still distinct in the
    // original incoming request target. Keep the serialized path verbatim.
    const path = /^https?:\/\/[^/?#]*(\/[^?#]*)?/i.exec(request.url)?.[1] || '/';
    key = await scopeKey(env, target.script, host, request.method, path, actor);
  } catch {
    gap('signing-unavailable');
    return origin(request);
  }

  if (target.mode === 'enforce') {
    try {
      const result = await within(ledger.admit({ host, key }), 200);
      if (typeof result?.limited !== 'boolean') throw new Error('Invalid admission');
      if (result.limited) {
        const headers = new Headers({ 'cache-control': 'private, no-store' });
        if (Number.isSafeInteger(result.retryAfter) && result.retryAfter > 0) {
          headers.set('retry-after', String(result.retryAfter));
        }
        return new Response(null, { status: 429, headers });
      }
    } catch {
      gap('admission-unavailable');
    }
  }

  let response;
  try {
    response = await origin(request);
  } catch (error) {
    gap('origin-no-response');
    throw error;
  }
  let outgoing = response;
  let incident;
  try {
    const projected = await projectPrivateResponse(response, target.mode, async () => {
      try {
        const grant = await within(ledger.repairGrant({ host, key }), 200);
        if (grant?.canRepair === false) return { canRepair: false, repairUntil: 0 };
        if (grant?.canRepair !== true || !Number.isSafeInteger(grant.repairUntil)) {
          throw new Error('Invalid repair authorization');
        }
        return { canRepair: grant.repairUntil > Date.now(), repairUntil: grant.repairUntil };
      } catch {
        gap('repair-grant-unavailable');
        return { canRepair: false, repairUntil: 0 };
      }
    });
    outgoing = projected.response;
    incident = projected.incident;
  } catch {
    gap('response-inspection-unavailable');
  }
  try {
    const mutation = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method);
    const observation = { host, key, status: response.status, mutation, eventId: crypto.randomUUID(), at };
    if (incident) observation.incident = incident;
    ctx.waitUntil(within(ledger.record(observation), 3000).catch(() => gap('record-unavailable')));
  } catch {
    gap('record-unavailable');
  }
  return outgoing;
}
