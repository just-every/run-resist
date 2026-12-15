import { hasDeploymentPins, validDeploymentPins } from './authority-shape.mjs';
export { enrollmentFingerprint } from './authority-shape.mjs';

const namePattern = /^[A-Za-z0-9_-]{1,255}$/;
const domainLabel = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

function exactHost(host) {
  return typeof host === 'string' && host.length <= 253 && host.includes('.') &&
    host.split('.').every(label => domainLabel.test(label));
}

let installed;

export function installPolicy(input) {
  if (!input || !/^[0-9a-f]{32}$/.test(input.accountId) || typeof input.service !== 'string' || !domainLabel.test(input.service) ||
      !exactHost(input.adminHost) || !input.adminHost.startsWith(input.service + '.') ||
      !input.adminHost.endsWith('.workers.dev') || input.adminHost.split('.').length !== 4 ||
      !Array.isArray(input.targets)) throw new Error('Invalid defender identity');
  if (installed) throw new Error('Duplicate defender configuration');
  const targets = [];
  const byScript = new Map();
  const byHost = new Map();
  for (const entry of input.targets) {
    if (!entry || typeof entry.script !== 'string' || !namePattern.test(entry.script) ||
        byScript.has(entry.script) || input.service === entry.script ||
        typeof entry.revision !== 'string' || !entry.revision || entry.revision.length > 128 ||
        !['observe', 'enforce'].includes(entry.mode) || !Array.isArray(entry.hosts) ||
        (entry.mode === 'enforce' && !entry.hosts.length) ||
        ((entry.mode === 'enforce' || hasDeploymentPins(entry)) && !validDeploymentPins(entry))) {
      throw new Error('Invalid defender enrollment');
    }
    const target = Object.freeze({script: entry.script, revision: entry.revision, mode: entry.mode,
      hosts: Object.freeze([...entry.hosts]),
      ...(hasDeploymentPins(entry) ? {activeVersion: entry.activeVersion, deploymentId: entry.deploymentId} : {})});
    for (const host of target.hosts) {
      if (!exactHost(host) || host === input.adminHost || byHost.has(host)) {
        throw new Error('Invalid defender hostname');
      }
      byHost.set(host, target);
    }
    targets.push(target);
    byScript.set(target.script, target);
  }
  installed = Object.freeze({accountId: input.accountId, service: input.service, adminHost: input.adminHost,
    targets: Object.freeze(targets), target: script => byScript.get(script), host: value => byHost.get(value)});
  return installed;
}

export function policy() {
  if (!installed) throw new Error('Defender policy is unavailable');
  return installed;
}

export function objectName(script) {
  return script === undefined ? policy().accountId + ':controller' : policy().accountId + ':script:' + script;
}

export function ledgerStub(env, script) {
  return env.LEDGER.get(env.LEDGER.idFromName(objectName(script)));
}

// Expose only the operations each ingress adapter accepts. Stub creation stays inside
// each call so a binding failure follows the edge adapter's normal delivery-gap path.
export function ingressLedger(env, target) {
  let stub;
  const get = () => stub ??= ledgerStub(env, target.script);
  return {
    admit: data => get().admit(target.script, data),
    repairGrant: data => get().repairGrant(target.script, data),
    record: data => get().record(target.script, data),
    observe: data => get().observeTail(target.script, data),
  };
}
