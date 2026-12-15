import { isDeepStrictEqual } from 'node:util';
import { accountPattern } from '../inventory/provider.mjs';
import { openJournal } from './journal.mjs';
import { healthyAdmin, originHealth, scope, stamp } from './scope.mjs';
import { inspectRoutes, pathFor, provider, requireFact } from './routes.mjs';

import { detach, writer } from './teardown.mjs';

function validateOptions(options) {
  requireFact(['/health', '/'].includes(options.healthPath) && typeof options.allowOtherRoutes === 'boolean',
    'Use the public /health endpoint or explicitly select the public homepage.');
}

async function confirm(plan, policy, access) {
  validateOptions(plan);
  const opts = {healthPath: plan.healthPath, allowOtherRoutes: plan.allowOtherRoutes};
  const current = await scope(policy, plan.host, opts, access);
  requireFact(isDeepStrictEqual(current, plan), 'Scope or deployment drift; no action taken.');
}

export async function planRoute({policy, host, file, options, access}) {
  validateOptions(options);
  const plan = await scope(policy, host, options, access);
  await inspectRoutes(plan, access);
  const [, status] = await Promise.all([healthyAdmin(policy, plan, access), originHealth(plan, access)]);
  const journal = await openJournal(file, true);
  try {
    journal.record('planned', {plan, status});
    return {state: 'planned', plan, baselineHttpStatus: status};
  } finally { journal.close(); }
}

async function create(plan, journal, access) {
  writer(access);
  // Commit intent before the only remote mutation. Neither a timeout nor a
  // crash after POST transfers ownership of an already-existing route to us.
  journal.record('creating', {});
  const {result} = await provider({...access, token: access.routeWrite, path: pathFor(plan.zoneId),
    method: 'POST', payload: {pattern: plan.host + '/*', script: plan.service}});
  requireFact(typeof result?.id === 'string' && accountPattern.test(result.id) &&
    (result.pattern === undefined || result.pattern === plan.host + '/*') &&
    (result.script === undefined || result.script === plan.service), 'Route creation unconfirmed.');
  journal.record('created', {id: result.id});
  return result.id;
}

async function verifyAttached(state, policy) {
  const {plan, status, routeId, journal, access} = state;
  // An ambiguous route read cannot establish ownership for either verification
  // or rollback. Keep the durable created receipt for the next invocation.
  requireFact(await inspectRoutes(plan, access, routeId), 'Owned route absent.');
  try {
    await confirm(plan, policy, access);
    await healthyAdmin(policy, plan, access);
    requireFact(await originHealth(plan, access) === status, 'Public health differs from baseline.');
  } catch (error) {
    if (journal.get('attached')) throw error;
    journal.finishVerification('healthFailed', {id: routeId});
    if (journal.get('healthFailed')) {
      const result = await detach(state, true);
      throw new Error(result.recovery === 'baseline-restored' ?
        'New route failed verification and was detached. Public health restored.' :
        'New route failed verification and was detached. Original public health unconfirmed.');
    }
    throw error;
  }
  journal.finishVerification('attached', {id: routeId, health: status});
  requireFact(journal.get('attached') && !journal.get('deleting'), 'A concurrent operation is recovering the route.');
  return {state: 'attached', host: plan.host, routeId, health: status, receipts: journal.entries()};
}

export async function operate({action, identity, attachmentPolicy, host, file, access}) {
  const journal = await openJournal(file, false);
  try {
    const original = journal.get('planned');
    const plan = original?.plan;
    requireFact(plan && plan.host === host && plan.accountId === identity.accountId &&
      plan.service === identity.service,
      'Receipt does not authorize this defender and hostname.');
    validateOptions(plan);
    const state = {plan, status: original.status, routeId: journal.get('created')?.id, journal, access};
    if (action === 'detach') return await detach(state, true);
    requireFact(action === 'apply' || action === 'readback', 'Unknown registration command.');
    if (journal.get('deleting')) {
      const rollback = Boolean(journal.get('healthFailed'));
      requireFact(action === 'readback' || rollback, 'Detached plans cannot be applied again; use detach or readback.');
      return await detach(state, rollback);
    }
    const policy = attachmentPolicy();
    requireFact(stamp(policy) === plan.grantDigest, 'Approved consent differs from the registration plan.');
    if (journal.get('healthFailed')) return await detach(state, true);
    if (!state.routeId) {
      requireFact(!journal.get('creating'), 'Unknown creation outcome; manual custody review required.');
      await confirm(plan, policy, access);
      await inspectRoutes(plan, access);
      if (action === 'readback') return {state: 'planned', host, receipts: journal.entries()};
      await healthyAdmin(policy, plan, access);
      requireFact(await originHealth(plan, access) === state.status, 'HTTP baseline drift.');
      await inspectRoutes(plan, access);
      state.routeId = await create(plan, journal, access);
    }
    return await verifyAttached(state, policy);
  } finally { journal.close(); }
}
