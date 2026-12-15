import { hasDeploymentPins, validDeploymentPins } from '../runtime/authority-shape.mjs';

export const VERSION = 1;

const accountPattern = /^[a-f0-9]{32}$/;
const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const scriptPattern = /^[a-zA-Z0-9_-]{1,255}$/;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function exactKeys(object, keys) {
  return object && typeof object === 'object' && !Array.isArray(object) &&
    Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key));
}

export function validHost(value) {
  return typeof value === 'string' && value.length <= 253 &&
    value.includes('.') && value.split('.').every(part => labelPattern.test(part));
}

export function assertScript(script) {
  check(typeof script === 'string' && scriptPattern.test(script), 'Use an exact provider Worker script ID.');
  return script;
}

export function readIdentity(value) {
  const { accountId, service } = value;
  check(typeof accountId === 'string' && accountPattern.test(accountId), 'Use an exact Cloudflare account ID.');
  check(typeof service === 'string' && labelPattern.test(service), 'Use a lowercase Worker service name valid on workers.dev.');
  return { accountId, service };
}

export function readScope(value) {
  const { accountId, service } = readIdentity(value);
  const { adminHost } = value;
  const parts = validHost(adminHost) ? adminHost.split('.') : [];
  check(parts.length === 4 && parts[0] === service && parts[2] === 'workers' && parts[3] === 'dev',
    'Use the exact admin hostname for this service on workers.dev.');
  return { accountId, service, adminHost };
}

export function assertAccountHost(scope, inventory) {
  check(inventory.accountId === scope.accountId, 'Inventory belongs to another Cloudflare account.');
  check(scope.adminHost === `${scope.service}.${inventory.workersSubdomain}.workers.dev` &&
    typeof inventory.workersSubdomain === 'string' && labelPattern.test(inventory.workersSubdomain),
  'Inventory did not verify the exact workers.dev admin hostname.');
}

export function readGrant(grant, { approved = false, draft = false } = {}) {
  check(exactKeys(grant, ['version', 'accountId', 'service', 'adminHost', 'sourceObservedAt', 'approved', 'targets']) &&
    grant.version === VERSION && Number.isSafeInteger(grant.sourceObservedAt) && grant.sourceObservedAt > 0 &&
    typeof grant.approved === 'boolean' && Array.isArray(grant.targets) && grant.targets.length > 0,
  'Use a versioned consent manifest with at least one explicitly selected target.');
  check(!approved || grant.approved, 'Consent has not been recorded for this exact manifest.');
  check(!draft || !grant.approved, 'Pinning requires an unapproved manifest.');
  const scope = readScope(grant);
  const scripts = new Set([scope.service]);
  const hosts = new Set([scope.adminHost]);
  const targets = grant.targets.map(row => {
    const pinned = row && typeof row === 'object' && hasDeploymentPins(row);
    const keys = ['script', 'revision', 'hosts', 'mode', ...(pinned ? ['activeVersion', 'deploymentId'] : [])];
    check(exactKeys(row, keys), 'Grant entries require script, revision, hosts and mode, with both serving deployment pins when present.');
    const script = assertScript(row.script);
    check(!scripts.has(script), 'Every target script must be unique and separate from the defender service.');
    scripts.add(script);
    check(typeof row.revision === 'string' && row.revision.length <= 64 && Number.isFinite(Date.parse(row.revision)),
      'Every target needs an exact deployment revision from inventory.');
    check(row.mode === 'observe' || row.mode === 'enforce', 'Target mode must be observe or enforce.');
    check(!pinned || validDeploymentPins(row), 'Serving deployment pins must be exact lowercase UUIDs.');
    check(row.mode !== 'enforce' || pinned || draft, 'Run pin on the unapproved draft to verify its serving deployments.');
    check(Array.isArray(row.hosts) && (row.mode !== 'enforce' || row.hosts.length > 0),
      'Enforcement requires at least one exact host.');
    for (const host of row.hosts) {
      check(validHost(host) && !hosts.has(host), 'Target hostnames must be exact, unique and separate from the admin host.');
      hosts.add(host);
    }
    return { script, revision: row.revision, hosts: row.hosts, mode: row.mode,
      ...(pinned ? { activeVersion: row.activeVersion, deploymentId: row.deploymentId } : {}) };
  });
  return { ...scope, targets };
}

export function proposeGrant(discovery, { catalogue, scripts }) {
  const scope = readScope(discovery);
  const inventory = discovery.inventory;
  assertAccountHost(scope, inventory);
  const byScript = new Map(inventory.scripts.map(row => [row.script, row]));
  const requested = new Map();
  if (catalogue) {
    check(discovery.catalogue, 'Read the owning catalogue during discovery before selecting its targets.');
    for (const row of discovery.catalogue.current) {
      for (const { script, host } of row.associatedCustomHosts) {
        if (!requested.has(script)) requested.set(script, new Set());
        requested.get(script).add(host);
      }
    }
  }
  for (const script of scripts) {
    assertScript(script);
    const match = byScript.get(script);
    check(match, 'A requested script did not match an active provider inventory entry.');
    const enrolledHosts = [...match.hosts, ...(match.routeHosts ?? [])];
    if (match.workersDevHost) enrolledHosts.push(match.workersDevHost);
    requested.set(script, new Set(enrolledHosts));
  }
  const grant = {
    version: VERSION,
    ...scope,
    sourceObservedAt: inventory.observedAt,
    approved: false,
    targets: Array.from(requested, ([script, hosts]) => ({
      script,
      revision: byScript.get(script).revision,
      hosts: [...hosts].sort(),
      mode: 'observe'
    })).sort((left, right) => left.script.localeCompare(right.script))
  };
  readGrant(grant);
  return grant;
}
