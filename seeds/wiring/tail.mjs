import { writePrivateJson } from '../cli/private-files.mjs';
import { defenderVersion, liveTarget, originVersion } from './scope.mjs';
import { provider, requireFact } from './routes.mjs';

export async function tailPlan({policy, script, file, access}) {
  const {target} = await liveTarget(policy, script, access);
  await Promise.all([defenderVersion(policy, access, 'tail'),
    target.activeVersion === undefined ? null : originVersion(policy, target, access)]);
  const {result} = await provider({...access, token: access.inventory, path:
    '/accounts/' + policy.accountId + '/workers/scripts/' + encodeURIComponent(script) + '/settings'});
  requireFact(result && typeof result === 'object' && !Array.isArray(result), 'Unavailable producer settings.');
  const consumers = result.tail_consumers ?? [];
  requireFact(Array.isArray(consumers) && consumers.every(item => item && typeof item.service === 'string' &&
    [item.environment, item.namespace].every(value => value == null || typeof value === 'string')),
    'Unrecognized tail subscription list.');
  const isDefender = item => item.service === policy.service && !item.namespace &&
    (!item.environment || item.environment === 'production');
  const found = consumers.some(isDefender);
  const report = {accountId: policy.accountId, producer: script, revision: target.revision,
    requiredConsumer: {service: policy.service}, configured: found, existingConsumerCount: consumers.length,
    action: found ? 'verify-delivery' : 'append-in-owning-producer-release',
    sourceReceipt: 'pending-independent-tail-delivery', readAt: Date.now()};
  await writePrivateJson(file, report);
  return report;
}
