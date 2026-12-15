import {createHmac, timingSafeEqual} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {environment} from '../cli/discovery.mjs';
import {readPrivateJson} from '../cli/private-files.mjs';
import {accountPattern, client, pages} from '../inventory/provider.mjs';
import {overlaps} from '../wiring/routes.mjs';

export function requireFact(value, message) {
  if (!value) throw new Error(message);
}

export function verificationReaders(env) {
  const INVENTORY_TOKEN = environment(env, 'INVENTORY_TOKEN');
  const ADMIN_KEY = environment(env, 'ADMIN_KEY');
  requireFact(INVENTORY_TOKEN !== ADMIN_KEY, 'Supply separate inventory and operator credentials.');
  return {secrets: {INVENTORY_TOKEN, ADMIN_KEY}};
}

export function credentials(env) {
  const deploy = environment(env, 'CLOUDFLARE_API_TOKEN');
  const names = ['INVENTORY_TOKEN', 'ANALYTICS_TOKEN', 'ADMIN_KEY', 'IP_KEY'];
  if (env.REPAIR_FEED_KEY !== undefined) names.push('REPAIR_FEED_KEY');
  const secrets = Object.fromEntries(names.map(name => [name, environment(env, name)]));
  const all = [deploy, ...Object.values(secrets)];
  requireFact(new Set(all).size === all.length && all.every(v => /^[\x21-\x7e]+$/.test(v)),
    'Supply separate deployment, reader and operator credentials.');
  for (const name of ['ADMIN_KEY','IP_KEY','REPAIR_FEED_KEY']) {
    const v = secrets[name];
    if (v !== undefined) requireFact(v.length >= 32 && v.length <= (name === 'IP_KEY' ? 1024 : 2040) &&
      !v.startsWith('resist-status-v1.') && !v.startsWith('resist-manager-v1.'), 'Use independent high-entropy operator and HMAC keys of supported length.');
  }
  return {deploy, secrets};
}

function mac(payload, key) {
  return createHmac('sha256', key).update('resist-seeds/deployment-receipt/v1\n').update(JSON.stringify(payload)).digest();
}

export function seal(payload, key) {
  return {payload, signature: mac(payload, key).toString('hex')};
}

export function keyCommitments(policy, env) {
  const commit = name => createHmac('sha256', environment(env, 'ADMIN_KEY')).update(JSON.stringify([
    'resist-seeds/credential-continuity/v1', policy.accountId, policy.service, policy.adminHost, name, environment(env, name)
  ])).digest('hex');
  return {ingress: commit('IP_KEY'), feed: env.REPAIR_FEED_KEY === undefined ? null : commit('REPAIR_FEED_KEY')};
}

export async function previousReceipt(path, policy, env, sourceObservedAt) {
  if (!path) return;
  const admin = environment(env, 'ADMIN_KEY');
  const {payload, signature} = await readPrivateJson(path);
  requireFact(payload && typeof signature === 'string' && /^[a-f0-9]{64}$/.test(signature) &&
    timingSafeEqual(mac(payload, admin), Buffer.from(signature, 'hex')) &&
    payload.schema === 2 && ['uploaded','verified'].includes(payload.state), 'Previous defender custody receipt could not be authenticated.');
  requireFact(payload.policy.accountId === policy.accountId && payload.policy.adminHost === policy.adminHost &&
    payload.policy.service === policy.service, 'Previous receipt belongs to another defender.');
  if (payload.state === 'verified') {
    const current = keyCommitments(policy, env);
    const previous = payload.keyCommitments;
    requireFact(previous && previous.ingress === current.ingress &&
      (previous.feed === null || (previous.feed && previous.feed === current.feed)),
    'Preserve the enrolled ingress and enabled feed keys. Coordinate a key rotation with their consumers.');
  } else {
    requireFact(Number.isSafeInteger(sourceObservedAt) && sourceObservedAt === payload.sourceObservedAt &&
      isDeepStrictEqual(policy, payload.policy), 'Recover an uploaded version using its original exact approved grant.');
  }
  return payload;
}

const base = policy => '/accounts/' + policy.accountId + '/workers/workers';

export async function workerIdentity(policy, token, workerId, {deployed}) {
  requireFact(accountPattern.test(workerId), 'Invalid immutable Worker identity.');
  const {result} = await client(token, fetch)('defender Worker identity', base(policy) + '/' + workerId);
  requireFact(result?.id === workerId && result.name === policy.service && (deployed ?
    typeof result.deployed_on === 'string' && result.subdomain?.enabled === true &&
    result.subdomain.url === 'https://' + policy.adminHost : result.deployed_on === null),
  'Immutable Worker identity, deployment state or operator hostname changed.');
  return result;
}

export async function verifySchedules(policy, token, expected) {
  const {result} = await client(token, fetch)('defender cron schedule',
    '/accounts/' + policy.accountId + '/workers/scripts/' + policy.service + '/schedules');
  const rows = result?.schedules;
  requireFact(Array.isArray(rows) && rows.length === expected.length &&
    rows.every(row => expected.includes(row?.cron)), 'Defender cron schedules differ from the recorded release.');
}

export async function serviceTag(policy, token) {
  const {result} = await client(token, fetch)('defender service tag',
    '/accounts/' + policy.accountId + '/workers/services/' + policy.service);
  const tag = result?.default_environment?.script?.tag;
  requireFact(typeof tag === 'string' && accountPattern.test(tag), 'Could not verify the defender service tag.');
  return tag;
}

export async function reserve(policy, token) {
  let response;
  try {
    response = await fetch('https://api.cloudflare.com/client/v4' + base(policy), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({name: policy.service})
    });
  } catch { throw new Error('Worker reservation outcome unknown. Inspect provider history before retrying.'); }
  if (response.status === 409) {
    await response.body?.cancel();
    throw new Error('Cloudflare refused the reservation because this Worker name already exists.');
  }
  let body;
  try { body = await response.json(); } catch {}
  requireFact(response.ok && body?.success === true && !body.errors?.length && body.result?.name === policy.service &&
    typeof body.result.id === 'string' && accountPattern.test(body.result.id),
  'Cloudflare did not confirm the exact Worker reservation. Inspect provider history before retrying.');
  return body.result.id;
}

// Only former host-to-script bindings could be orphaned by a policy change.
// Consult the defender's own routes, including wildcard and path-specific routes.
export async function checkRemovedHosts(old, policy, token, worker) {
  const current = new Map(policy.targets.map(t => [t.script, new Set(t.hosts)]));
  const removed = old.targets.flatMap(t => t.hosts.filter(h => !current.get(t.script)?.has(h)));
  if (!removed.length) return;
  const dependents = worker.references;
  requireFact(Array.isArray(dependents?.domains) && Array.isArray(dependents?.workers) &&
    dependents.domains.every(d => typeof d?.hostname === 'string' && !removed.includes(d.hostname)) &&
    dependents.workers.every(w => typeof w?.name === 'string' &&
      !old.targets.some(t => t.script === w.name && t.hosts.some(h => removed.includes(h)))),
  'Resolve existing Custom Domain or producer binding references before changing an ingress host.');
  const get = client(token, fetch);
  const service = '/accounts/' + policy.accountId + '/workers/services/' + policy.service;
  const {result} = await get('defender environment', service);
  const name = result?.default_environment?.environment;
  requireFact(typeof name === 'string' && /^[a-zA-Z0-9_-]+$/.test(name), 'Could not identify the defender environment.');
  const routes = await pages(get, {source: 'defender routes', path: service + '/environments/' + name + '/routes', singlePage: true});
  requireFact(routes.every(row => typeof row?.pattern === 'string' && row.pattern.length > 0 &&
    !removed.some(host => overlaps(row.pattern, host))), 'Detach and verify existing defender routes before removing or moving enrolled hosts.');
}
