import { readDeployment } from '../inventory.mjs';
import { canonicalTimestamp, client } from '../inventory/provider.mjs';

function matches(deployment, target) {
  return deployment?.id === target.deploymentId && deployment.versions?.length === 1 &&
    deployment.versions[0]?.percentage === 100 && deployment.versions[0]?.version_id === target.activeVersion;
}

// No history search. A forward step must be the immediate successor in BOTH provider
// sequences. An old version receiving a new deployment ID is still a rollback.
async function directSuccessor(accountId, script, prior, next, token) {
  if (prior.deploymentId === next.deploymentId || prior.activeVersion === next.activeVersion) return false;
  const get = client(token, fetch);
  const base = `/accounts/${accountId}/workers/scripts/${encodeURIComponent(script)}`;
  const [deployments, versions] = await Promise.all(['deployments', 'versions'].map(resource =>
    get('release history', base + '/' + resource, { page: 1, per_page: 2 })));
  const d = deployments.result?.deployments, v = versions.result?.items;
  return d?.length === 2 && matches(d[0], next) && matches(d[1], prior) &&
    d[0].annotations?.['workers/triggered_by'] !== 'rollback' &&
    v?.length === 2 && v[0].id === next.activeVersion && v[1].id === prior.activeVersion &&
    Number.isSafeInteger(v[0].number) && Number.isSafeInteger(v[1].number) && v[0].number === v[1].number + 1;
}

export async function checkPins(scope, target, previous, confirmed, standing, token) {
  const { script } = target;
  try {
    const pins = await readDeployment({ accountId: scope.accountId, script, token });
    if (confirmed && (confirmed.deployment !== pins.deploymentId || confirmed.version !== pins.activeVersion))
      return { reason: 'receipt-drift' };
    const currentTime = canonicalTimestamp(target.revision);
    const priorTime = canonicalTimestamp(previous?.revision);
    const samePins = previous?.deploymentId === pins.deploymentId && previous.activeVersion === pins.activeVersion;
    const unchanged = samePins && currentTime !== undefined && currentTime === priorTime;
    if (standing && previous && !unchanged) {
      if (samePins) return { reason: 'revision-changed-without-release' };
      // Canonical UTC timestamps sort chronologically after removing Z, even when
      // one fractional part extends the other's digits beyond millisecond precision.
      if (!currentTime || !priorTime || currentTime.slice(0, -1) <= priorTime.slice(0, -1) ||
          !await directSuccessor(scope.accountId, script, previous, pins, token))
        return { reason: 'release-continuity-unproven' };
    }
    return { pins, revision: unchanged ? previous.revision : target.revision,
      change: !previous ? 'new' : unchanged ? 'unchanged' : 'released' };
  } catch { return { reason: 'serving-release-unverified' }; }
}
