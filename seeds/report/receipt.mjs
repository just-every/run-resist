import { assertScript } from '../cli/grant.mjs';
import { knownNotes } from './language.mjs';

const modes = ['observe', 'enforce'];
const requiredModes = [...modes, 'real-time'];
const identityStates = ['matched', 'outside-scope', 'identity-mismatch', 'access-denied', 'request-throttled', 'status-unavailable'];
const targetStates = ['received', 'identity-mismatch', 'target-not-found', 'access-denied', 'request-throttled',
  'request-deadline', 'request-budget-exhausted', 'status-unavailable', 'account-unconfirmed'];
const liveStates = ['transport-missing', 'transport-stale', 'accepted-missing', 'accepted-stale',
  'watermarks-diverged', 'recently-accepted'];
const accountSources = ['received', 'pending', 'partial', 'unavailable', 'no-verified-zones', 'no-enrolled-scripts'];
const metricStates = ['received', 'no-row', 'unavailable'];
const timeLimit = 8_640_000_000_000_000;

function check(condition) {
  if (!condition) throw new Error('Use a version 1 receipt produced by resist-seeds doctor.');
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const state = (value, ...allowed) => allowed.includes(value) ? value : 'unknown';
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const time = value => Number.isSafeInteger(value) && value > 0 && value <= timeLimit ? value : null;
const flag = value => typeof value === 'boolean' ? value : null;

function source(value) {
  return { state: state(value?.state, ...accountSources), observedAt: time(value?.observedAt), end: time(value?.end) };
}

function readAccount(account, scope) {
  if (scope === 'target') {
    check(account.identity === 'outside-scope');
    return null;
  }
  check(identityStates.includes(account.identity) && account.identity !== 'outside-scope');
  const schedule = account.schedule;
  const cycle = account.cycle;
  return {
    identity: account.identity,
    schedule: {
      state: state(schedule?.state, 'recent', 'overdue', 'stale', 'never-received'),
      lastScheduledAt: time(schedule?.lastScheduledAt),
      nextExpectedAt: time(schedule?.nextExpectedAt),
      lastOperatorAt: time(schedule?.lastOperatorAt)
    },
    cycle: {
      state: state(cycle?.state, 'delivering', 'completed'),
      generation: time(cycle?.generation),
      completedAt: time(cycle?.completedAt),
      expected: count(cycle?.expected),
      succeeded: count(cycle?.succeeded),
      failed: count(cycle?.failed)
    },
    sources: {
      inventory: source(account.sources?.inventory),
      periodic: source(account.sources?.periodic),
      perimeter: source(account.sources?.perimeter)
    },
    outsideManifest: count(account.outsideManifest),
    inventoryCandidatesUnassigned: count(account.inventoryCandidatesUnassigned),
    inventoryScriptsUnclassified: count(account.inventoryScriptsUnclassified),
    reasons: knownNotes(account.reasons),
    warnings: knownNotes(account.warnings)
  };
}

function liveSource(value) {
  return { state: state(value?.state, ...liveStates), transportAt: time(value?.transportAt),
    acceptedAt: time(value?.acceptedAt) };
}

function admission(value) {
  if (!object(value) || !Number.isSafeInteger(value.confirmedHosts) || value.confirmedHosts < 0 ||
      !Array.isArray(value.unconfirmedHostPositions)) {
    return { state: 'insufficient', confirmedHosts: null, totalHosts: null, unconfirmedHostPositions: [] };
  }
  const positions = value.unconfirmedHostPositions;
  const totalHosts = value.confirmedHosts + positions.length;
  if (!Number.isSafeInteger(totalHosts) || totalHosts < 1 ||
      !positions.every(position => Number.isSafeInteger(position) && position > 0 && position <= totalHosts) ||
      new Set(positions).size !== positions.length) {
    return { state: 'insufficient', confirmedHosts: null, totalHosts: null, unconfirmedHostPositions: [] };
  }
  return { state: positions.length ? 'incomplete' : 'complete', confirmedHosts: value.confirmedHosts,
    totalHosts, unconfirmedHostPositions: [...positions].sort((left, right) => left - right) };
}

function telemetry(value, mode) {
  const periodic = value?.periodic;
  return {
    edge: liveSource(value?.edge),
    tail: liveSource(value?.tail),
    admission: mode === 'enforce' ? admission(value?.admission) : null,
    periodic: {
      state: state(periodic?.state, ...metricStates, 'accepted', 'acceptance-unconfirmed'),
      transportAt: time(periodic?.transportAt),
      acceptedThrough: time(periodic?.acceptedThrough),
      sampled: flag(periodic?.sampled)
    },
    perimeter: state(value?.perimeter, 'received', 'no-row', 'no-zone', 'pending', 'unavailable', 'partial', 'unverified'),
    dropped: count(value?.dropped),
    lastDropAt: time(value?.lastDropAt),
    pressure: { detector: flag(value?.pressure?.detector), model: flag(value?.pressure?.model), holds: flag(value?.pressure?.holds) }
  };
}

function readTarget(row) {
  check(object(row) && modes.includes(row.mode) && requiredModes.includes(row.required) &&
    targetStates.includes(row.status) && Array.isArray(row.reasons));
  const basic = { script: assertScript(row.script), mode: row.mode, required: row.required, status: row.status,
    reasons: knownNotes(row.reasons) };
  if (row.status !== 'received') return { ...basic, telemetry: telemetry({}, row.mode) };
  check(object(row.ready) && object(row.telemetry));
  return {
    ...basic,
    enrollment: state(row.enrollment, 'matched', 'drift', 'missing'),
    inventory: state(row.inventory, 'matched', 'unverified', 'unavailable', 'awaiting-check'),
    serving: state(row.serving, 'observe-only', 'matched', 'deployment-drift', 'deployment-unavailable',
      'pins-missing', 'inventory-unverified', 'deployment-unconfirmed'),
    validUntil: time(row.validUntil),
    paused: flag(row.paused),
    holds: count(row.holds),
    checkGeneration: time(row.checkGeneration),
    inventoryIssues: knownNotes(row.inventoryIssues),
    ready: { observe: flag(row.ready.observe), enforce: flag(row.ready.enforce), realTime: flag(row.ready.realTime) },
    telemetry: telemetry(row.telemetry, row.mode)
  };
}

function summarize(targets) {
  const howMany = predicate => targets.filter(predicate).length;
  const knownHolds = targets.filter(row => Number.isSafeInteger(row.holds));
  const admissionKnown = targets.filter(row => row.mode === 'enforce' && row.telemetry.admission.state !== 'insufficient');
  return {
    targets: targets.length,
    enforceTargets: howMany(row => row.mode === 'enforce'),
    received: howMany(row => row.status === 'received'),
    verified: howMany(row => row.inventory === 'matched'),
    observationReady: howMany(row => row.ready?.observe),
    enforcementReady: howMany(row => row.mode === 'enforce' && row.ready?.enforce),
    realTimeReady: howMany(row => row.ready?.realTime),
    admissionIncomplete: howMany(row => row.mode === 'enforce' && row.telemetry.admission.state !== 'complete'),
    admissionConfirmedHosts: admissionKnown.reduce((sum, row) => sum + row.telemetry.admission.confirmedHosts, 0),
    admissionKnownHosts: admissionKnown.reduce((sum, row) => sum + row.telemetry.admission.totalHosts, 0),
    admissionMissingHosts: admissionKnown.reduce((sum, row) => sum + row.telemetry.admission.unconfirmedHostPositions.length, 0),
    edgeAccepted: howMany(row => row.telemetry?.edge.state === 'recently-accepted'),
    tailAccepted: howMany(row => row.telemetry?.tail.state === 'recently-accepted'),
    periodicAccepted: howMany(row => row.telemetry?.periodic.state === 'accepted'),
    periodicNoRow: howMany(row => row.telemetry?.periodic.state === 'no-row'),
    attention: howMany(row => row.reasons.length),
    activeHolds: knownHolds.reduce((sum, row) => sum + row.holds, 0),
    holdTargets: howMany(row => row.holds > 0),
    holdStatusKnown: knownHolds.length,
    paused: howMany(row => row.paused),
    pauseStatusKnown: howMany(row => typeof row.paused === 'boolean'),
    pressure: howMany(row => Object.values(row.telemetry?.pressure ?? {}).includes(true))
  };
}

export function readReceipt(input) {
  check(object(input) && input.version === 1 && time(input.checkedAt) && ['account', 'target'].includes(input.scope) &&
    ['manifest', ...requiredModes].includes(input.required) && typeof input.ok === 'boolean' &&
    object(input.account) && Array.isArray(input.account.reasons) && object(input.requests) &&
    Array.isArray(input.targets) && input.targets.length && (input.scope !== 'target' || input.targets.length === 1));
  const account = readAccount(input.account, input.scope);
  const receivedTargets = input.targets.map(readTarget);
  const sourceAttention = receivedTargets.filter(row => row.reasons.length).length;
  check(input.ok === (!account?.reasons.length && sourceAttention === 0));
  const targets = receivedTargets.map(row => {
    const admissionReady = row.mode !== 'enforce' || row.telemetry.admission.state === 'complete';
    const required = input.required === 'manifest' ? row.required : input.required;
    const requiresEnforcement = row.mode === 'enforce' && ['enforce', 'real-time'].includes(required);
    const reasons = [...row.reasons];
    if (requiresEnforcement && !admissionReady && !reasons.includes('admission-evidence-insufficient')) {
      reasons.push('admission-evidence-insufficient');
    }
    return { ...row, reasons, ready: {
      ...row.ready,
      enforce: row.mode === 'enforce' && row.ready?.enforce === true && admissionReady,
      realTime: row.ready?.realTime === true && admissionReady
    }};
  });
  check(new Set(targets.map(row => row.script)).size === targets.length);
  const totals = summarize(targets);
  return {
    checkedAt: input.checkedAt, scope: input.scope, required: input.required,
    ok: input.ok && !account?.reasons.length && totals.attention === 0, account, totals, targets,
    requests: { limit: count(input.requests.limit), account: count(input.requests.account), targets: count(input.requests.targets) }
  };
}
