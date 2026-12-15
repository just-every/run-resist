import {parseAlertQuery} from '../alerts.mjs';
import {managerCursor} from './manager-token.mjs';
import {operatorRole} from './authority-operator.mjs';
import {policyDigest} from './authority-shape.mjs';
import {ledgerStub, policy} from './policy.mjs';

// Each isolate installs one immutable policy. Only retain the completed digest across requests.
let installedDigest;

function json(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
}

async function controlBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0]?.trim() !== 'application/json') return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let length = 0;
  const bytes = new Uint8Array(1024);
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) { await reader.cancel(); return null; }
      bytes.set(value, length);
      length += value.length;
    }
    const data = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, length)));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const keys = Object.keys(data);
    if (keys.length === 1 && (data.operation === 'pause' || data.operation === 'resume')) return {operation: data.operation};
    if (keys.length === 2 && data.operation === 'resume' && typeof data.expectedEnrollment === 'string' &&
        /^[0-9a-f]{64}$/.test(data.expectedEnrollment)) return {operation: 'resume', expectedEnrollment: data.expectedEnrollment};
    if (keys.length === 2 && data.operation === 'release' && typeof data.actionId === 'string' &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(data.actionId)) return {operation: 'release', actionId: data.actionId};
    return null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function operator(request, env, path) {
  const config = policy();
  const match = /^\/v1\/(control|status)\/([a-zA-Z0-9_-]{1,255})$/.exec(path);
  const statusScript = request.method === 'GET' && match?.[1] === 'status' ? match[2] : null;
  const managerRoute = /^\/v1\/manager\/([a-zA-Z0-9_-]{1,255})\/(open|status|alerts)$/.exec(path);
  const manager = managerRoute && request.method === (managerRoute[2] === 'open' ? 'POST' : 'GET') ?
    {script: managerRoute[1], operation: managerRoute[2], purpose: managerRoute[2] === 'open' ? 'open' : 'read'} : null;
  const access = await operatorRole(request, env, config, statusScript, manager);
  if (access === 'misconfigured') return json({error: 'operator-key-configuration'}, 503);
  if (access === 'unknown') {
    return new Response(null, {status: 401, headers: {'Cache-Control': 'no-store', 'WWW-Authenticate': 'Bearer'}});
  }
  if (access === 'broker' && !statusScript && (request.method !== 'GET' || path !== '/v1/alerts')) {
    return json({error: 'forbidden'}, 403);
  }
  try {
    if (managerRoute) {
      if (!manager || typeof access !== 'object') return json({error: 'forbidden'}, 403);
      const params = new URL(request.url).searchParams;
      let after = null;
      if (params.size) {
        if (manager.operation !== 'alerts' || params.size !== 1 || !params.has('after')) return json({error: 'invalid-query'}, 400);
        after = params.get('after');
        if (!managerCursor.test(after)) return json({error: 'invalid-query'}, 400);
      }
      const coverage = await ledgerStub(env).managerCoverage(manager.script);
      if (!Number.isSafeInteger(coverage?.epoch) || coverage.verification !== 'matched' || coverage.inventory !== 'listed') return json({error: 'access-unavailable'}, 403);
      if (coverage.deliveredGeneration !== coverage.generation) return json({error: 'verification-pending'}, 503);
      if (coverage.delivered !== 1 || coverage.validUntil <= Date.now()) return json({error: 'access-unavailable'}, 403);
      const result = await ledgerStub(env, manager.script).managerRead(manager.script, manager.operation, access, after, coverage.generation, coverage.epoch);
      return result && Date.now() < Math.min(access.expires, coverage.validUntil) ? json(result) : json({error: 'access-unavailable'}, 403);
    }
    if (request.method === 'GET' && path === '/v1/alerts') {
      let query;
      try { query = parseAlertQuery(new URL(request.url).searchParams); }
      catch { return json({error: 'invalid-alert-query'}, 400); }
      const page = await ledgerStub(env).readAlerts(query);
      // Historical entries from removed enrollments retain a cursor for consumer continuity.
      if (access === 'broker') page.events = page.events.map(event => config.target(event.script) ? event :
        {cursor: event.cursor, type: event.script === null ? 'account-only' : 'outside-enrollment'});
      return json({accountId: config.accountId, service: config.service, ...page});
    }
    if (request.method === 'GET' && path === '/v1/status') {
      installedDigest ??= await policyDigest(config);
      return json({...await ledgerStub(env).accountStatus(), policyDigest: installedDigest});
    }
    if (request.method === 'POST' && path === '/v1/check') return json(await ledgerStub(env).check('operator'));
    if (!match) return json({error: 'not-found'}, 404);
    const [, route, script] = match;
    const target = config.target(script);
    if (request.method === 'GET' && route === 'status') {
      if (!target && access !== 'admin') return json({error: 'not-found'}, 404);
      const [coverage, ledger] = await Promise.all([ledgerStub(env).coverage(script),
        target ? ledgerStub(env, script).scriptStatus(script) : null]);
      if (!coverage && !ledger) return json({error: 'not-found'}, 404);
      return json({...ledger, accountId: config.accountId, service: config.service, script, enrollment: target ?? null, coverage});
    }
    if (request.method === 'POST' && route === 'control' && target) {
      const data = await controlBody(request);
      if (!data) return json({error: 'invalid-control'}, 400);
      if (data.operation === 'resume' && !data.expectedEnrollment) return json({error: 'enrollment-mismatch'}, 409);
      const result = await ledgerStub(env, script).control(script, data);
      return json(result, result?.error === 'enrollment-mismatch' ? 409 : 200);
    }
    return json({error: 'not-found'}, 404);
  } catch {
    console.warn({event: 'resist.operator_gap', at: Date.now()});
    return json({error: 'operation-unavailable'}, 503);
  }
}
