import {GRANT_LIFETIME} from './timing.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function validDeploymentPins(target) {
  return typeof target.activeVersion === 'string' && uuid.test(target.activeVersion) &&
    typeof target.deploymentId === 'string' && uuid.test(target.deploymentId);
}

export function hasDeploymentPins(target) {
  return Object.hasOwn(target, 'activeVersion') || Object.hasOwn(target, 'deploymentId');
}

function targetIdentity(target) {
  return [target.script, target.revision, target.deploymentId ?? null, target.activeVersion ?? null,
    target.mode, [...target.hosts].sort()];
}

async function digest(identity) {
  const result = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(identity)));
  return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function enrollmentIdentity(policy, target) {
  return [policy.accountId, policy.service, policy.adminHost, ...targetIdentity(target)];
}

export async function enrollmentFingerprint(policy, target) {
  return digest(enrollmentIdentity(policy, target));
}

export async function policyDigest(policy) {
  // Validated script IDs are unique. Code-unit ordering is identical in Node and workerd.
  const targets = policy.targets.map(targetIdentity).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return digest([policy.accountId, policy.service, policy.adminHost, targets]);
}

// Authenticate the recorded check before interpreting its serving result.
export function deliveryVerification(target, fingerprint, generation, delivery, now) {
  const serving = delivery?.serving;
  if (!target || !fingerprint || delivery?.delivered !== true || delivery.generation !== generation ||
      !Number.isSafeInteger(generation) || generation <= 0 || generation > now || now - generation >= GRANT_LIFETIME ||
      serving?.enrollmentFingerprint !== fingerprint || !Number.isSafeInteger(serving.checkedAt) ||
      serving.checkedAt < generation || serving.checkedAt > now) return 'deployment-unconfirmed';

  if (['pins-missing', 'inventory-unverified', 'deployment-unavailable'].includes(serving.state)) return serving.state;
  if (hasDeploymentPins(target)) {
    if (!validDeploymentPins(serving)) return 'deployment-unconfirmed';
    if (serving.activeVersion !== target.activeVersion || serving.deploymentId !== target.deploymentId) return 'deployment-drift';
    if (serving.state !== 'matched') return 'deployment-unconfirmed';
  } else if (target.mode !== 'observe' || serving.state !== 'observe-only' || hasDeploymentPins(serving)) {
    return 'deployment-unconfirmed';
  }
  if (!Number.isSafeInteger(delivery.validUntil) || delivery.validUntil <= now ||
      delivery.validUntil > now + GRANT_LIFETIME) return 'deployment-unconfirmed';
  return serving.state;
}
