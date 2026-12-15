import { GRANT_LIFETIME, MINUTE, TICK } from '../runtime/timing.mjs';

export const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
export const time = (value, now) => count(value) > 0 && value <= now + 30_000 ? value : null;
export const fresh = (value, now, window = GRANT_LIFETIME) => time(value, now) !== null && now - value < window;
export const stateOf = (value, ...states) => states.includes(value) ? value : 'unknown';

function source(value, now) {
  return {
    state: stateOf(value?.state, 'received', 'pending', 'partial', 'unavailable', 'no-verified-zones', 'no-enrolled-scripts'),
    observedAt: time(value?.observedAt, now),
    ...(value?.end && {end: time(value.end, now)}),
  };
}

export function accountHealth(result, policy, now) {
  const body = result?.body;
  if (!body) return {
    identity: result?.problem ?? 'outside-scope', schedule: {state: 'unknown'},
    reasons: result ? [result.problem] : [],
  };

  const reasons = [];
  const warnings = [];
  const lastScheduledAt = time(body.schedule?.lastScheduledAt, now);
  const schedule = {
    state: lastScheduledAt ? now - lastScheduledAt >= GRANT_LIFETIME ? 'stale' :
      now - lastScheduledAt > TICK + MINUTE ? 'overdue' : 'recent' : 'never-received',
    lastScheduledAt, nextExpectedAt: lastScheduledAt && lastScheduledAt + TICK,
    lastOperatorAt: time(body.schedule?.lastOperatorAt, now),
  };
  if (schedule.state !== 'recent') reasons.push('schedule-' + schedule.state);
  if (!fresh(body.at, now)) reasons.push('account-status-stale');

  const cycle = {
    state: stateOf(body.cycle?.state, 'delivering', 'completed'), generation: time(body.cycle?.generation, now),
    completedAt: time(body.cycle?.completedAt, now), expected: count(body.cycle?.expected),
    succeeded: count(body.cycle?.succeeded), failed: count(body.cycle?.failed),
  };
  if (!cycle.generation) reasons.push('controller-cycle-missing');
  else if (!fresh(cycle.generation, now)) reasons.push('controller-cycle-stale');
  if (cycle.generation && (cycle.state !== 'completed' || cycle.completedAt === null || cycle.completedAt < cycle.generation)) {
    reasons.push('controller-cycle-incomplete');
  }
  if (cycle.failed > 0 || (cycle.state === 'completed' &&
      (cycle.failed !== 0 || cycle.succeeded === null || cycle.succeeded !== cycle.expected))) {
    reasons.push('controller-deliveries-unconfirmed');
  }
  if (body.attempt?.state === 'failed' && time(body.attempt.at, now) >= (cycle.generation ?? 0)) {
    reasons.push('latest-controller-check-failed');
  }

  const roster = new Set(policy.targets.map(target => target.script));
  const outsideManifest = Array.isArray(body.scripts) ? body.scripts.filter(row => !roster.has(row?.script) &&
    ['observe', 'enforce'].includes(row?.enrollment) && (row.checkedAt === cycle.generation || row.verification === 'awaiting-check')).length : null;
  if (outsideManifest === null || outsideManifest > 0 || (cycle.generation && cycle.expected !== roster.size)) {
    reasons.push('controller-enrollment-mismatch');
  }

  const sources = Object.fromEntries(['inventory', 'periodic', 'perimeter'].map(name => [name, source(body.sources?.[name], now)]));
  if (sources.inventory.state !== 'received' || !fresh(sources.inventory.observedAt, now)) reasons.push('inventory-unconfirmed');
  if (sources.periodic.state !== 'received' || !fresh(sources.periodic.observedAt, now) || !fresh(sources.periodic.end, now)) {
    reasons.push('periodic-source-unconfirmed');
  }
  if (['partial', 'unavailable', 'pending', 'unknown'].includes(sources.perimeter.state)) {
    warnings.push('perimeter-' + sources.perimeter.state);
  }
  return {
    identity: 'matched', schedule, cycle, sources, outsideManifest,
    inventoryCandidatesUnassigned: count(body.gaps?.unassignedCandidates),
    inventoryScriptsUnclassified: count(body.gaps?.unclassifiedScripts), reasons, warnings,
  };
}
