import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readDeployment, readInventory, reconcile } from '../inventory.mjs';
import { accountPattern, client, pages } from '../inventory/provider.mjs';
import { assertAccountHost, validHost } from '../cli/grant.mjs';
import { provider, requireFact } from './routes.mjs';

export const stamp = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function deployment(accountId, script, access) {
  const {activeVersion, deploymentId} = await readDeployment({accountId, script, token: access.inventory,
    fetcher: access.fetcher});
  // This field name is part of the original durable receipt format.
  return {versionId: activeVersion, deploymentId};
}

export async function originVersion(policy, target, access) {
  const current = await deployment(policy.accountId, target.script, access);
  if (target.mode === 'enforce' || target.activeVersion !== undefined) {
    requireFact(target.deploymentId === current.deploymentId && target.activeVersion === current.versionId,
      'Serving deployment does not match the approved pins.');
  }
  return current;
}

export async function defenderVersion(policy, access, handler) {
  const active = await deployment(policy.accountId, policy.service, access);
  const {result} = await provider({...access, token: access.inventory, path: '/accounts/' + policy.accountId +
    '/workers/scripts/' + policy.service + '/versions/' + active.versionId});
  const runtime = result?.resources?.script_runtime;
  const handlers = result?.resources?.script?.handlers;
  requireFact(result?.id === active.versionId && Array.isArray(handlers) && handlers.includes(handler) &&
    runtime && typeof runtime.compatibility_date === 'string', 'Defender version or handler unavailable.');
  const flags = runtime.compatibility_flags ?? [];
  requireFact(Array.isArray(flags) && flags.every(flag => typeof flag === 'string') &&
    (handler !== 'fetch' || !flags.includes('global_fetch_strictly_public')),
    'Defender routing compatibility could loop back through the public route.');
  return active;
}

export async function liveTarget(policy, script, access) {
  const target = policy.targets.find(row => row.script === script);
  requireFact(target, 'The approved grant does not include this producer.');
  const inventory = await readInventory({accountId: policy.accountId, token: access.inventory,
    fetcher: access.fetcher, routeHosts: target.hosts});
  assertAccountHost(policy, inventory);
  requireFact(reconcile(inventory, {...policy, targets: [target]}).valid.includes(script),
    'Grant, origin or revision drift.');
  const defender = inventory.scripts.find(row => row.script === policy.service);
  requireFact(defender?.workersDevHost === policy.adminHost, 'Admin service ownership unverified.');
  return {target, origin: inventory.scripts.find(row => row.script === script), defender};
}

export async function scope(policy, host, options, access) {
  requireFact(validHost(host) && host !== policy.adminHost && !host.endsWith('.workers.dev'),
    'A single enrolled Worker Custom Domain is required.');
  const entry = policy.targets.find(row => row.hosts.includes(host));
  requireFact(entry, 'The approved grant does not include this host.');
  const {target, origin, defender} = await liveTarget(policy, entry.script, access);
  const zoneId = origin.hostZones[host];
  requireFact(origin.hosts.includes(host) && zoneId, 'No active production Custom Domain for this host.');
  const [originDeployment, defenderDeployment, domains] = await Promise.all([
    originVersion(policy, target, access), defenderVersion(policy, access, 'fetch'),
    pages(client(access.inventory, access.fetcher), {source: 'enrolled Custom Domain',
      path: '/accounts/' + policy.accountId + '/workers/domains', query: {hostname: host}})]);
  const domain = domains.find(row => row.hostname === host);
  requireFact(domains.length === 1 && domain?.zone_id === zoneId && domain.service === target.script &&
    domain.enabled === true && domain.environment === 'production' && typeof domain.id === 'string' &&
    accountPattern.test(domain.id), 'Unconfirmed Custom Domain ID.');
  return {accountId: policy.accountId, service: policy.service, adminHost: policy.adminHost, host, zoneId,
    script: target.script, revision: target.revision, mode: target.mode, grantDigest: stamp(policy),
    domainId: domain.id, originDeployment, defenderDeployment, defenderRevision: defender.revision, ...options};
}

export async function healthyAdmin(policy, plan, access) {
  const base = 'https://' + policy.adminHost + '/v1/status';
  requireFact(typeof access.admin === 'string' && access.admin.length >= 32 && access.admin.length <= 2048 &&
    !/\s/.test(access.admin) && ![access.inventory, access.routeRead, access.routeWrite].includes(access.admin),
    'Supply a separate private operator credential.');
  const get = (url, authorized) => access.fetcher(url, {method: 'GET', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(15_000), headers: authorized ? {Authorization: 'Bearer ' + access.admin} : {}});
  const [publicStatus, accountReply, targetReply] = await Promise.all([
    get(base, false), get(base, true), get(base + '/' + encodeURIComponent(plan.script), true)]);
  requireFact(publicStatus.status === 401 && accountReply.status === 200 && targetReply.status === 200,
    'Authenticated defender unavailable or public status exposed.');
  const [account, target] = await Promise.all([accountReply.json(), targetReply.json()]);
  const configured = policy.targets.find(row => row.script === plan.script);
  const now = Date.now();
  requireFact(account.accountId === policy.accountId && account.service === policy.service && account.adminHost === policy.adminHost &&
    Number.isSafeInteger(account.at) && Math.abs(now - account.at) < 60_000 &&
    account.sources?.inventory?.state === 'received' && Number.isSafeInteger(account.sources.inventory.observedAt) &&
    account.sources.inventory.observedAt <= now + 30_000 && now - account.sources.inventory.observedAt < 900_000 &&
    isDeepStrictEqual(target.enrollment, configured) && (configured.mode !== 'enforce' ||
      (target.serving?.state === 'matched' && target.serving.deploymentId === configured.deploymentId &&
       target.serving.activeVersion === configured.activeVersion && Number.isSafeInteger(target.serving.checkedAt) &&
       target.serving.checkedAt <= now + 30_000 && now - target.serving.checkedAt < 900_000)) && target.script === plan.script &&
    target.revision === plan.revision && target.mode === plan.mode && target.paused === false &&
    Number.isSafeInteger(target.validUntil) && target.validUntil > now && target.coverage?.verification === 'matched',
    'Runtime enrollment or inventory health does not match this host.');
}

export async function originHealth(plan, access) {
  const result = await access.fetcher('https://' + plan.host + plan.healthPath, {
    method: 'GET', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(12_000),
  });
  await result.body?.cancel();
  requireFact(result.status >= 200 && result.status < 300, 'Origin health check failed.');
  return result.status;
}
