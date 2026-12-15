import { readDeployment } from '../inventory.mjs';
import { hasDeploymentPins } from '../runtime/authority-shape.mjs';
import { assessGrant, environment, observeInventory } from './discovery.mjs';
import { readGrant } from './grant.mjs';

const batchSize = 8;

export function readGrantInventory(policy, env) {
  return observeInventory(policy.accountId, env, {
    routeHosts: policy.targets.flatMap(target => target.hosts)
  });
}

async function deploymentProofs(policy, targets, env) {
  if (!targets.length) return [];
  const token = environment(env, 'INVENTORY_TOKEN');
  const proofs = [];
  for (let offset = 0; offset < targets.length; offset += batchSize) {
    const batch = targets.slice(offset, offset + batchSize);
    proofs.push(...await Promise.all(batch.map(async target => {
      const { script } = target;
      try {
        const live = await readDeployment({ accountId: policy.accountId, script, token });
        const drift = hasDeploymentPins(target) &&
          (live.activeVersion !== target.activeVersion || live.deploymentId !== target.deploymentId);
        return { script, observedAt: Date.now(), ...live, state: drift ? 'deployment-drift' : 'matched' };
      } catch {
        return { script, observedAt: Date.now(), state: 'deployment-unavailable' };
      }
    })));
  }
  return proofs;
}

export async function verifyDeploymentPins(policy, inventoryAssessment, env, {offline = false} = {}) {
  const inventoryMatched = new Set(inventoryAssessment.valid);
  const pinned = policy.targets.filter(hasDeploymentPins);
  if (offline) {
    return {...inventoryAssessment, pinVerification: pinned.length ? 'unknown-offline' : 'no-pins',
      deploymentProofs: pinned.map(({script}) => ({script, state: 'unknown-offline'}))};
  }
  const proofs = await deploymentProofs(policy, pinned.filter(target => inventoryMatched.has(target.script)), env);
  const rejected = new Map(proofs.filter(proof => proof.state !== 'matched').map(proof => [proof.script, proof.state]));
  const verified = proofs.length === pinned.length && !rejected.size;
  return {
    ...inventoryAssessment,
    pinVerification: !pinned.length ? 'no-pins' : verified ? 'verified' : 'incomplete',
    valid: inventoryAssessment.valid.filter(script => !rejected.has(script)),
    issues: [...inventoryAssessment.issues, ...Array.from(rejected, ([script, kind]) => ({ script, kind }))],
    deploymentProofs: proofs
  };
}

export async function pinDraft(grant, env) {
  const policy = readGrant(grant, { draft: true });
  const desired = policy.targets.filter(target => target.mode === 'enforce');
  if (!desired.length) throw new Error('Choose enforce mode for at least one exact target in the unapproved draft.');
  const inventory = await readGrantInventory(policy, env);
  const eligible = new Set(assessGrant(policy, inventory).valid);
  if (!desired.every(target => eligible.has(target.script))) {
    throw new Error('One or more proposed enforcement targets no longer match provider inventory.');
  }
  const proofs = await deploymentProofs(policy, desired, env);
  if (proofs.some(proof => proof.state !== 'matched')) {
    throw new Error('A proposed serving deployment could not be verified or previously recorded pins drifted.');
  }
  const byScript = new Map(proofs.map(proof => [proof.script, proof]));
  const targets = policy.targets.map(target => {
    const proof = byScript.get(target.script);
    return proof ? { ...target, activeVersion: proof.activeVersion, deploymentId: proof.deploymentId } : target;
  });
  const pinned = { ...grant, sourceObservedAt: inventory.observedAt, targets };
  readGrant(pinned);
  return pinned;
}
