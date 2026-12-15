import { deliveryVerification } from '../runtime/authority-shape.mjs';
import { limits } from '../engine/storage.mjs';
import { GRANT_LIFETIME, TICK } from '../runtime/timing.mjs';
import { count, fresh, stateOf, time } from './account.mjs';

const trafficSkew = 90_000;
const inventoryIssues = new Set(['missing-script', 'revision-drift', 'host-drift', 'host-quarantined',
  'invalid-assignment', 'account-mismatch', 'route-unavailable', 'route-ambiguous']);

function enrollmentMatches(config, target) {
  if (!Array.isArray(config?.hosts) || config.hosts.length !== target.hosts.length) return false;
  const hosts = new Set(config.hosts);
  return config.script === target.script && config.mode === target.mode && config.revision === target.revision &&
    config.activeVersion === target.activeVersion && config.deploymentId === target.deploymentId &&
    target.hosts.every(host => hosts.has(host));
}

function liveSource(name, body, now) {
  const transportAt = time(body.sources?.[name]?.at, now);
  const acceptedAt = time(body.detector?.[name + 'At'], now);
  const state = !transportAt ? 'transport-missing' : !fresh(transportAt, now, TICK) ? 'transport-stale' :
    !acceptedAt ? 'accepted-missing' : !fresh(acceptedAt, now, TICK) ? 'accepted-stale' :
    Math.abs(transportAt - acceptedAt) > trafficSkew ? 'watermarks-diverged' : 'recently-accepted';
  return {state, transportAt, acceptedAt};
}

function periodicSource(coverage, body, account, now) {
  const row = stateOf(coverage?.metric, 'received', 'no-row', 'unavailable');
  const receipt = body.sources?.periodic;
  const transportAt = time(receipt?.at, now);
  const acceptedThrough = time(body.detector?.periodicAt, now);
  const end = account.sources?.periodic?.end ?? time(receipt?.end, now);
  const accepted = fresh(end, now) && fresh(transportAt, now) && receipt.end === end && acceptedThrough === end;
  return {row, state: row === 'received' ? accepted ? 'accepted' : 'acceptance-unconfirmed' : row,
    transportAt, acceptedThrough, sampled: row === 'received' && accepted ? receipt.sampled === true : null};
}

function activity(body, now) {
  const active = Array.isArray(body.active) ? body.active : [];
  const history = Array.isArray(body.history) ? body.history : [];
  const alerts = Array.isArray(body.alerts) ? body.alerts : [];
  const holds = Array.isArray(body.active) ? active.filter(row => Number.isSafeInteger(row?.expires) && row.expires > now).length : null;
  const lastDropAt = time(body.detector?.lastDropAt, now);
  const modelAt = time(body.sources?.model?.at, now);
  const recentAlerts = alerts.filter(row => fresh(row?.at, now));
  return {
    holds, dropped: count(body.detector?.dropped), lastDropAt,
    pressure: {
      detector: fresh(lastDropAt, now),
      model: (fresh(modelAt, now) && body.sources.model.state === 'budget-exhausted') ||
        recentAlerts.some(row => row.model === 'budget'),
      holds: holds >= limits.concurrency || [...active, ...history].filter(row => fresh(row?.at, now, 60 * 60_000)).length >= limits.actionsPerHour ||
        recentAlerts.some(row => ['concurrency-budget', 'hourly-budget'].includes(row.receipt)),
    },
  };
}

function servingState(target, body, coverage, controllerRow, accountRead, generation, expectedEnrollment, now) {
  const delivery = coverage?.lastDelivery;
  if (coverage?.script !== target.script || coverage?.checkedAt !== generation || coverage?.enrollment !== target.mode ||
      !delivery || body.generation !== generation || body.validUntil !== delivery.validUntil || body.serving?.checkedAt !== delivery.serving?.checkedAt) {
    return 'deployment-unconfirmed';
  }
  const verify = receipt => deliveryVerification(target, expectedEnrollment, generation, receipt, now);
  const state = verify(delivery);
  if (verify({...delivery, serving: body.serving}) !== state) return 'deployment-unconfirmed';
  if (accountRead && (controllerRow?.checkedAt !== generation || controllerRow.enrollment !== target.mode ||
      controllerRow.verification !== coverage.verification || controllerRow.lastDelivery?.validUntil !== delivery.validUntil ||
      controllerRow.lastDelivery?.serving?.checkedAt !== delivery.serving?.checkedAt || verify(controllerRow.lastDelivery) !== state)) {
    return 'deployment-unconfirmed';
  }
  return state;
}

function admissionEvidence(target, body, generation, authorized, now) {
  const proof = body.admission;
  const lease = body.validUntil;
  const current = authorized && generation > 0 && proof?.generation === generation &&
    Number.isSafeInteger(lease) && lease > now && lease <= now + GRANT_LIFETIME &&
    proof.validUntil === lease && body.coverage?.lastDelivery?.validUntil === lease && body.paused === false;
  const unconfirmed = [];
  for (const [index, host] of target.hosts.entries()) {
    const at = current && proof.byHost?.[host];
    if (!fresh(at, now, TICK) || at > now || at < body.serving?.checkedAt || at >= lease) unconfirmed.push(index + 1);
  }
  return {confirmedHosts: target.hosts.length - unconfirmed.length, unconfirmedHostPositions: unconfirmed};
}

export function targetHealth(target, result, account, required, now, controllerRow) {
  const summary = {script: target.script, mode: target.mode, required};
  const body = result?.body;
  if (!body) return {...summary, status: result?.problem ?? 'account-unconfirmed', reasons: [result?.problem ?? 'account-unconfirmed']};

  const coverage = body.coverage;
  const generation = account.cycle?.generation ?? time(coverage?.checkedAt, now);
  const delivery = coverage?.lastDelivery;
  const enrollment = !body.enrollment ? 'missing' : enrollmentMatches(body.enrollment, target) ? 'matched' : 'drift';
  const inventory = stateOf(coverage?.verification, 'matched', 'unverified', 'unavailable', 'awaiting-check');
  const edge = liveSource('edge', body, now);
  const tail = liveSource('tail', body, now);
  const periodic = periodicSource(coverage, body, account, now);
  const perimeter = stateOf(coverage?.perimeter?.state, 'received', 'no-row', 'no-zone', 'pending', 'unavailable', 'partial', 'unverified');
  const serving = servingState(target, body, coverage, controllerRow, account.identity === 'matched', generation, result.expectedEnrollment, now);
  const authorized = enrollment === 'matched' && inventory === 'matched' && serving === 'matched' && delivery?.delivered === true;
  const admission = target.mode === 'enforce' ? admissionEvidence(target, body, generation, authorized, now) : null;
  const paused = typeof body.paused === 'boolean' ? body.paused : null;
  const validUntil = count(body.validUntil);
  const {holds, dropped, lastDropAt, pressure} = activity(body, now);

  const observeReasons = [];
  if (enrollment !== 'matched') observeReasons.push('enrollment-' + enrollment);
  if (!fresh(generation, now)) observeReasons.push('target-check-missing-or-stale');
  if (coverage?.script !== target.script || coverage?.enrollment !== target.mode || coverage?.checkedAt !== generation ||
      delivery?.generation !== generation || delivery?.delivered !== true) {
    observeReasons.push('target-delivery-unconfirmed');
  }
  if (inventory !== 'matched') observeReasons.push('inventory-' + inventory);
  if (periodic.state !== 'accepted' && periodic.state !== 'no-row') observeReasons.push('periodic-' + periodic.state);
  if (paused === null || holds === null || dropped === null) observeReasons.push('live-status-incomplete');

  if (!['matched', 'observe-only'].includes(serving) && !observeReasons.includes(serving)) observeReasons.push(serving);

  const enforcement = [];
  if (target.mode !== 'enforce') enforcement.push('enforce-mode-required');
  if (validUntil === null || validUntil <= now || validUntil > now + GRANT_LIFETIME) enforcement.push('lease-missing-or-expired');
  if (paused) enforcement.push('paused');
  if (edge.state !== 'recently-accepted') enforcement.push('edge-' + edge.state);
  if (admission?.unconfirmedHostPositions.length) enforcement.push('admission-unconfirmed');
  if (pressure.detector) enforcement.push('recent-detector-drops');

  const live = target.mode === 'enforce' ? enforcement : [];
  if (target.mode === 'observe') {
    if (edge.state !== 'recently-accepted' && tail.state !== 'recently-accepted') live.push('live-evidence-missing');
    if (pressure.detector) live.push('recent-detector-drops');
  }
  const reasons = [...observeReasons, ...(required === 'enforce' ? enforcement : required === 'real-time' ? live : [])];
  return {...summary, status: 'received', enrollment, inventory, serving, validUntil, paused, holds,
    checkGeneration: generation, inventoryIssues: (Array.isArray(coverage?.issues) ? coverage.issues : []).filter(issue => inventoryIssues.has(issue)),
    telemetry: {edge, admission, tail, periodic, perimeter, dropped, lastDropAt, pressure},
    ready: {observe: !observeReasons.length, enforce: !observeReasons.length && !enforcement.length,
      realTime: !observeReasons.length && !live.length}, reasons};
}
