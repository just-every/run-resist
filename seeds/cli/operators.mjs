import { enrollmentFingerprint } from '../runtime/authority-shape.mjs';
import { assertScript, readScope } from './grant.mjs';
import { environment } from './discovery.mjs';

const action = /^[a-zA-Z0-9_-]{1,128}$/;
const mutations = new Set(['pause', 'resume', 'release']);

export async function operatorRequest(policy, adminHost, env, path, method, data, signal, credential = 'ADMIN_KEY') {
  const scope = readScope({ ...policy, adminHost });
  if (scope.adminHost !== policy.adminHost) throw new Error('The operator host must match the approved manifest.');

  const key = environment(env, credential);
  if (key.length < 32 || key.length > 2040) throw new Error(`${credential} must be a high-entropy bearer credential.`);
  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  if (data) headers['Content-Type'] = 'application/json';
  const timeout = AbortSignal.timeout(60_000);
  let response;
  try {
    response = await fetch(`https://${scope.adminHost}${path}`, {
      method,
      headers,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(data ? { body: JSON.stringify(data) } : {})
    });
  } catch {
    throw new Error('The defender could not be reached at the verified operator hostname.');
  }
  if (response.status === 409 && data?.operation === 'resume') {
    throw new Error('Resume refused (HTTP 409). The defender enrollment differs from this manifest.');
  }
  if (!response.ok) {
    const error = new Error(`The defender operator request failed (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error('The defender returned an invalid operator response.');
  }
  if (!body || typeof body !== 'object' || JSON.stringify(body).includes(key)) {
    throw new Error('The defender returned an invalid operator response.');
  }
  return body;
}

function assertIdentity(body, policy) {
  if (body.accountId !== policy.accountId || body.service !== policy.service) {
    throw new Error('The operator response belongs to another defender identity.');
  }
}

export async function runOperator(command, policy, { adminHost, script, actionId, statusReader }, env) {
  if (script) assertScript(script);
  const target = policy.targets.find(row => row.script === script);
  if (mutations.has(command) && !target) {
    throw new Error('Control operations require a script in the approved manifest.');
  }
  if (statusReader && (command !== 'target' || !target)) {
    throw new Error('A scoped status reader requires a target in the approved manifest.');
  }
  if (command === 'release' && !action.test(actionId)) throw new Error('Release requires an exact action ID.');
  const path = command === 'check' ? '/v1/check' : command === 'status' ? '/v1/status' :
    command === 'target' ? `/v1/status/${script}` : `/v1/control/${script}`;
  const data = mutations.has(command) ? { operation: command, ...(actionId ? { actionId } : {}) } : null;
  if (command === 'resume') data.expectedEnrollment = await enrollmentFingerprint(policy, target);
  const method = command === 'status' || command === 'target' ? 'GET' : 'POST';
  const body = await operatorRequest(policy, adminHost, env, path, method, data, undefined,
    statusReader ? 'TARGET_STATUS_TOKEN' : 'ADMIN_KEY');
  if (command === 'status' || command === 'check' || command === 'target') assertIdentity(body, policy);
  if (script && body.script !== script) throw new Error('The operator response belongs to another target.');
  return body;
}

function integerOption(input, limit, name) {
  if (input === undefined) return 0;
  if (!/^\d+$/.test(input) || Number(input) > limit) throw new Error(`Use a valid nonnegative integer for --${name}.`);
  return Number(input);
}

export async function readAlerts(policy, args, env, signal) {
  const after = integerOption(args.after, Number.MAX_SAFE_INTEGER, 'after');
  const wait = integerOption(args.wait, 25, 'wait');
  const query = new URLSearchParams({ after, wait });
  const body = await operatorRequest(policy, args['admin-host'], env, `/v1/alerts?${query}`, 'GET', null, signal);
  assertIdentity(body, policy);
  if (!Number.isSafeInteger(body.cursor) || body.cursor < 0 ||
    !Number.isSafeInteger(body.oldest) || body.oldest < 0 ||
    !Number.isSafeInteger(body.latest) || body.latest < body.oldest || body.cursor > body.latest ||
    ![null, 'retention', 'cursor-ahead'].includes(body.gap) ||
    !Array.isArray(body.events) || body.events.length > 64) {
    throw new Error('The defender returned an invalid alert cursor.');
  }
  let previous = body.gap ? Math.max(0, body.oldest - 1) : after;
  for (const event of body.events) {
    if (event?.cursor !== previous + 1) throw new Error('The defender returned a discontinuous alert page.');
    previous = event.cursor;
  }
  if (body.cursor !== previous) throw new Error('The defender returned a discontinuous alert page.');
  return body;
}

export async function watchAlerts(policy, args, env) {
  const stopped = new AbortController();
  const stop = () => stopped.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let after = args.after;
  try {
    while (!stopped.signal.aborted) {
      const page = await readAlerts(policy, { ...args, after, wait: '25' }, env, stopped.signal);
      if (page.gap) console.log(JSON.stringify({
        type: 'stream-gap', gap: page.gap, after: Number(after ?? 0),
        cursor: page.cursor, oldest: page.oldest, latest: page.latest
      }));
      for (const event of page.events) console.log(JSON.stringify(event));
      after = String(page.cursor);
    }
  } catch (error) {
    if (!stopped.signal.aborted) throw error;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
