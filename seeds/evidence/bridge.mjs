import { createHash } from 'node:crypto';
import { OBSERVATION_SCHEMA_VERSION, validateStoredObservation } from '../../src/contracts.mjs';
import { projectStoredEnvironment } from '../../src/projection.mjs';
import { readDiscovery } from '../cli/discovery.mjs';
import { assertScript, readGrant, readScope, validHost } from '../cli/grant.mjs';

const DIMENSION = /^[a-z][a-z0-9_-]{0,63}$/i;
const check = (condition, message) => { if (!condition) throw new Error(message); };
const hash = (value) => createHash('sha256').update(value).digest('hex');
const epoch = (value, name) => { check(Number.isSafeInteger(value) && value > 0, `${name} must be a positive epoch-millisecond value.`); return value; };
function entityId(value, prefix, limit = 150) { return value.length <= limit ? value : `${prefix}-${hash(value).slice(0, 32)}`; }
function observation(fields) {
  return validateStoredObservation({ schemaVersion: OBSERVATION_SCHEMA_VERSION, id: `seed-evidence-${hash(JSON.stringify(fields)).slice(0, 40)}`, ...fields });
}

function metricsRows(metrics, policy, manifest) {
  const scope = readScope(manifest);
  check(metrics?.version === 1 && metrics.accountId === scope.accountId && metrics.service === scope.service && metrics.adminHost === scope.adminHost,
    'Metrics receipt scope does not match the discovery and manifest.');
  check(metrics.policyDigest === hash(JSON.stringify(policy)) && metrics.manifestSourceObservedAt === manifest.sourceObservedAt,
    'Metrics receipt does not match this exact manifest.');
  check(metrics.consentRecorded === manifest.approved && metrics.inventorySource === 'provider-read', 'Metrics receipt lacks matching consent or fresh provider status.');
  check(metrics.targetCount === policy.targets.length && Array.isArray(metrics.valid) && Array.isArray(metrics.issues), 'Metrics validation summary is invalid.');
  epoch(metrics.observedAt, 'metrics.observedAt'); epoch(metrics.checkedAt, 'metrics.checkedAt');
  check(metrics.checkedAt >= metrics.observedAt, 'Metrics validation time precedes its provider inventory read.');
  const valid = new Set(metrics.valid); metrics.valid.forEach(assertScript);
  check(valid.size === metrics.valid.length, 'Metrics receipt repeats a verified script.');
  const issues = new Map();
  for (const issue of metrics.issues) {
    assertScript(issue?.script);
    check(DIMENSION.test(issue.kind) && !issues.has(issue.script), 'Metrics receipt contains an invalid or duplicate validation issue.');
    issues.set(issue.script, issue.kind);
  }
  const p = metrics.periodic;
  check(p && ['received', 'unavailable', 'no-verified-targets'].includes(p.state), 'Metrics receipt has an unsupported analytics status.');
  if (p.state !== 'received') return { valid, issues, rows: new Map(), periodic: p, missing: new Set(), conflicts: new Set() };
  check(Array.isArray(p.rows) && Array.isArray(p.missingScripts), 'Received analytics receipt has invalid row lists.');
  epoch(p.start, 'periodic.start'); epoch(p.end, 'periodic.end'); epoch(p.observedAt, 'periodic.observedAt'); epoch(p.receivedAt, 'periodic.receivedAt');
  check(p.end > p.start && p.observedAt >= metrics.checkedAt && p.receivedAt >= p.observedAt, 'Analytics receipt has an empty window or invalid read chronology.');
  const rows = new Map();
  for (const row of p.rows) {
    assertScript(row?.script);
    check(!rows.has(row.script) && Number.isSafeInteger(row.requests) && row.requests >= 0 && Number.isSafeInteger(row.errors) && row.errors >= 0 && row.errors <= row.requests,
      'Analytics receipt repeats a script or contains invalid aggregate counts.');
    check(Number.isSafeInteger(row.latestMinute) && row.latestMinute >= p.start && row.latestMinute < p.end && row.latestMinute % 60_000 === 0 && typeof row.sampled === 'boolean',
      'Analytics receipt contains an invalid or out-of-window minute.');
    const outcomes = Object.entries(row.outcomes ?? {});
    check(outcomes.length > 0 && outcomes.every(([name, count]) => DIMENSION.test(name) && Number.isSafeInteger(count) && count >= 0) &&
      outcomes.reduce((sum, [, count]) => sum + count, 0) === row.requests, 'Analytics outcomes do not match the reported count.');
    rows.set(row.script, row);
  }
  const missing = new Set(p.missingScripts); p.missingScripts.forEach(assertScript);
  check(missing.size === p.missingScripts.length, 'Analytics receipt repeats a missing script.');
  return { valid, issues, rows, periodic: p, missing, conflicts: new Set([...missing].filter((script) => rows.has(script))) };
}

function inventoryRows(discovery, targets) {
  const wanted = new Set(targets.map((target) => target.script)), rows = new Map();
  for (const row of discovery.inventory.scripts) {
    if (!wanted.has(row?.script)) continue;
    const script = assertScript(row.script);
    check(!rows.has(script) && typeof row.revision === 'string' && Number.isFinite(Date.parse(row.revision)), 'Discovery has a duplicate or invalid target row.');
    const hosts = [...(row.hosts ?? []), ...(row.routeHosts ?? []), ...(row.workersDevHost ? [row.workersDevHost] : [])];
    check(Array.isArray(row.hosts ?? []) && Array.isArray(row.routeHosts ?? []) && hosts.every(validHost), 'Discovery target host evidence is invalid.');
    rows.set(script, { revision: row.revision, hosts: new Set(hosts) });
  }
  return rows;
}

export function prepareEvidence({ discovery: rawDiscovery, manifest, metrics }) {
  const discovery = readDiscovery(rawDiscovery), dScope = readScope(discovery), policy = readGrant(manifest), mScope = readScope(manifest);
  check(dScope.accountId === mScope.accountId && dScope.service === mScope.service && dScope.adminHost === mScope.adminHost &&
    manifest.sourceObservedAt === discovery.inventory.observedAt, 'Discovery and manifest do not share an exact account, service and inventory scope.');
  const { valid, issues, rows, periodic, missing, conflicts } = metricsRows(metrics, policy, manifest);
  check(metrics.checkedAt >= manifest.sourceObservedAt, 'Provider validation predates the discovery used by this manifest.');
  const inventory = inventoryRows(discovery, policy.targets), targets = new Set(policy.targets.map((target) => target.script));
  const environment = `cloudflare-${manifest.accountId}-${manifest.service}`, namespace = `cloudflare-${manifest.accountId}`;
  const analyticsNamespace = `cloudflare-analytics-${manifest.accountId}`, producerId = 'seed-evidence-bridge';
  const manifestStatus = manifest.approved ? 'approved' : 'proposed', observations = [], gaps = [], entityAliases = [];
  for (const script of valid) if (!targets.has(script)) gaps.push({ script, code: 'unmatched-validation-row' });
  for (const script of issues.keys()) if (!targets.has(script)) gaps.push({ script, code: 'unmatched-validation-issue' });
  for (const script of rows.keys()) if (!targets.has(script)) gaps.push({ script, code: 'unmatched-metric-row' });
  for (const script of missing) if (!targets.has(script)) gaps.push({ script, code: 'unmatched-missing-row' });
  const alias = (kind, id, script, revision) => {
    if (id !== script && id !== `${script}@${revision}`) entityAliases.push({ kind, id, script, ...(revision ? { revision } : {}) });
    return id;
  };

  for (const target of policy.targets) {
    const found = inventory.get(target.script);
    const matched = Boolean(found && found.revision === target.revision && target.hosts.every((host) => found.hosts.has(host)));
    const issue = issues.get(target.script), verified = valid.has(target.script) && !issue;
    const workloadId = alias('workload', entityId(target.script, 'worker', 50), target.script);
    if (!verified) gaps.push({ script: target.script, code: issue ? 'provider-validation-issue' : 'not-currently-verified', ...(issue ? { reason: issue } : {}) });
    if (!matched) gaps.push({ script: target.script, code: found ? 'discovery-manifest-mismatch' : 'discovery-row-absent' });
    if (verified && matched) {
      const deploymentSource = `${target.script}@${target.revision}`;
      const deploymentId = alias('deployment', entityId(deploymentSource, 'deployment'), target.script, target.revision);
      observations.push(observation({ producerId, environment, product: manifest.service, observedAt: new Date(metrics.checkedAt).toISOString(),
        subject: { kind: 'workload', namespace, id: workloadId }, relation: 'deployed', object: { kind: 'deployment', namespace, id: deploymentId },
        provenance: 'control-plane', attributes: { operation: 'exact-manifest-inventory-match', status: manifestStatus } }));
    }
    const row = rows.get(target.script);
    if (conflicts.has(target.script)) { gaps.push({ script: target.script, code: 'conflicting-metric-row-status' }); continue; }
    if (!row) {
      gaps.push({ script: target.script, code: periodic.state === 'received' ? missing.has(target.script) ? 'no-metric-row' : 'row-absent-from-receipt' : `metrics-${periodic.state}`,
        meaning: 'Activity is unknown; no inactivity is inferred.' });
      continue;
    }
    if (!verified || !matched || periodic.state !== 'received') { gaps.push({ script: target.script, code: 'metric-row-suppressed-unverified-target' }); continue; }
    for (const [outcome, count] of Object.entries(row.outcomes)) {
      const reportId = `worker-${workloadId}-${periodic.start}-${periodic.end}-${outcome}-n${count}-e${row.errors}-s${row.sampled ? 1 : 0}`;
      observations.push(observation({ producerId, environment, product: manifest.service, observedAt: new Date(row.latestMinute).toISOString(),
        subject: { kind: 'resource', namespace: analyticsNamespace, id: reportId }, relation: 'issued',
        object: { kind: 'workload', namespace, id: workloadId }, provenance: 'control-plane',
        attributes: { operation: 'workers-invocations', status: row.sampled ? 'sampled' : 'unsampled' } }));
    }
  }
  return { environment, observations, gaps, entityAliases, evidence: {
    accountId: manifest.accountId, service: manifest.service, adminHost: manifest.adminHost, manifestStatus, manifestTargets: policy.targets.length,
    discoveryObservedAt: new Date(discovery.inventory.observedAt).toISOString(), providerValidatedAt: new Date(metrics.checkedAt).toISOString(),
    verifiedTargets: policy.targets.filter((target) => valid.has(target.script)).length,
    matchedTargets: policy.targets.filter((target) => valid.has(target.script) && inventory.has(target.script) && inventory.get(target.script).revision === target.revision &&
      target.hosts.every((host) => inventory.get(target.script).hosts.has(host))).length,
    analytics: { state: periodic.state, window: periodic.state === 'received' ? { start: periodic.start, end: periodic.end } : null,
      returnedRows: periodic.state === 'received' ? periodic.rows.length : 0,
      missingRows: periodic.state === 'received' ? policy.targets.filter((target) => !rows.has(target.script)).length : policy.targets.length },
  } };
}

export function importEvidence(prepared, store, now = Date.now()) {
  const results = prepared.observations.map((record) => store.append(record));
  const view = projectStoredEnvironment({ store, environment: prepared.environment, now });
  return { environment: prepared.environment, ...prepared.evidence, entityAliases: prepared.entityAliases,
    imported: { observations: results.length, appended: results.filter((row) => !row.duplicate).length, duplicates: results.filter((row) => row.duplicate).length },
    gaps: prepared.gaps, graph: { environment: view.environment, generatedAt: view.generatedAt, observationCount: view.observationCount,
      nodes: view.nodes, edges: view.edges, sharedDependencies: view.sharedDependencies, interpretation: view.interpretation } };
}
