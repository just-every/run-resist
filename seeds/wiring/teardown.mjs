import { accountPattern, client, hostname, pages } from '../inventory/provider.mjs';
import { originHealth } from './scope.mjs';
import { inspectRoutes, pathFor, provider, requireFact } from './routes.mjs';

export function writer(access) {
  requireFact(typeof access.routeWrite === 'string' && access.routeWrite.length > 0 &&
    ![access.inventory, access.admin].includes(access.routeWrite),
    'Supply a separate temporary zone-scoped Workers Routes Write token.');
}

async function ownedRoute(plan, routeId, access) {
  requireFact(typeof routeId === 'string' && accountPattern.test(routeId) && accountPattern.test(plan.zoneId),
    'No provider-issued ownership receipt for this route.');
  const {result: zone} = await provider({...access, token: access.inventory, path: '/zones/' + plan.zoneId});
  requireFact(zone?.id === plan.zoneId && zone.account?.id === plan.accountId && hostname(zone.name) &&
    (plan.host === zone.name || plan.host.endsWith('.' + zone.name)), 'Zone custody changed; no deletion authorized.');
  const one = await provider({...access, token: access.routeRead,
    path: pathFor(plan.zoneId) + '/' + routeId, allowMissing: true});
  if (one === null) {
    // A 404 alone could conceal a permission error. An independent full
    // zone list must also confirm absence and rule out a replacement.
    requireFact(!await inspectRoutes(plan, access, routeId, {teardown: true}), 'Inconsistent route readback.');
    return false;
  }
  requireFact(one.result?.id === routeId && one.result.pattern === plan.host + '/*' &&
    one.result.script === plan.service, 'Owned route drift; no deletion authorized.');
  return true;
}

async function remove(plan, routeId, journal, access) {
  writer(access);
  if (!journal.get('deleting')) {
    journal.record('deleting', {});
  } else {
    const attempts = journal.entries().filter(row => row.phase === 'deleting' || row.phase.startsWith('deleteRetry-'));
    requireFact(Date.now() - attempts.at(-1).at >= 15_000, 'Previous deletion still in flight. Use readback.');
    journal.record('deleteRetry-' + attempts.length, {});
  }
  const {result} = await provider({...access, token: access.routeWrite,
    path: pathFor(plan.zoneId) + '/' + routeId, method: 'DELETE'});
  requireFact(result?.id === routeId, 'Deletion unconfirmed. Use readback before further action.');
  journal.record('deleteAcknowledged', {id: routeId});
}

async function recovery(plan, status, access) {
  // The edge rule can safely be removed even when an owner moved the origin.
  // Contact only the original, still-verified production Custom Domain.
  try {
    const rows = await pages(client(access.inventory, access.fetcher), {source: 'recovery Custom Domain',
      path: '/accounts/' + plan.accountId + '/workers/domains', query: {hostname: plan.host}});
    const [domain] = rows;
    if (rows.length !== 1 || domain?.id !== plan.domainId || domain.hostname !== plan.host ||
        domain.zone_id !== plan.zoneId || domain.service !== plan.script ||
        domain.enabled !== true || domain.environment !== 'production') return {recovery: 'origin-binding-changed'};
    const health = await originHealth(plan, access);
    return {health, recovery: health === status ? 'baseline-restored' : 'http-baseline-changed'};
  } catch { return {recovery: 'health-unconfirmed'}; }
}

export async function detach({plan, status, routeId, journal, access}, mayWrite) {
  const pending = Boolean(journal.get('deleting'));
  const present = await ownedRoute(plan, routeId, access);
  requireFact(present || pending, 'Owned route disappeared; no deletion issued.');
  if (present) {
    requireFact(mayWrite && !journal.get('deleteAcknowledged'),
      'Deletion pending or ambiguous; use detach after readback.');
    await remove(plan, routeId, journal, access);
    requireFact(!await ownedRoute(plan, routeId, access), 'Deletion unconfirmed. Use readback.');
  }
  const result = await recovery(plan, status, access);
  if (!journal.get('detached')) journal.record('detached', {id: routeId, ...result});
  return {state: 'detached', host: plan.host, routeId, ...result, receipts: journal.entries()};
}
