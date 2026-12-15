import {validateDecision, validatePacket} from '../model/contract.mjs';
import {alertRows, limits} from './storage.mjs';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function enabled(state, now) {
  return (
    !state.paused &&
    state.mode === 'enforce' &&
    Boolean(state.activeVersion && state.deploymentId) &&
    state.validUntil > now
  );
}

export function getAlert(db, id) {
  return alertRows(db, 'WHERE alerts.id=?', id)[0];
}

export function notify(db, now, evidence, scope, requestModel) {
  const packet = {id: crypto.randomUUID(), ...evidence};
  const budget = db.one('SELECT modelAfter FROM identity').modelAfter <= now;
  const ask = requestModel && budget;
  // Arm usage recovery in the same durable write that authorizes classification.
  if (ask) db.run('UPDATE identity SET modelAfter=?,usageUnsettled=usageUnsettled+1', now + 30_000);
  db.run(
    `INSERT INTO alerts(id,at,packet,kind,source,model,slot,key) VALUES(?,?,?,?,?,?,?,?)`,
    packet.id,
    now,
    JSON.stringify(packet),
    packet.kind,
    packet.source,
    ask ? 'pending' : requestModel ? 'budget' : 'unrequested',
    scope?.slot ?? null,
    scope?.key ?? null,
  );
  db.run(
    "DELETE FROM alerts WHERE id IN (SELECT id FROM alerts WHERE actionId IS NULL AND model<>'pending' ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET ?)",
    limits.alerts,
  );
  const alert = getAlert(db, packet.id);
  return ask ? {alert, packet} : {alert};
}

export function budgetRefusal(db, now) {
  if (db.one("SELECT count(*) AS n FROM actions WHERE receipt='active' AND expires>?", now).n >= limits.concurrency)
    return 'concurrency-budget';
  if (db.one('SELECT count(*) AS n FROM actions WHERE at>?', now - 3_600_000).n >= limits.actionsPerHour)
    return 'hourly-budget';
  return null;
}

export function actionable(subject) {
  return subject?.basis === 'mutation' || subject?.basis === 'rate';
}

export function activate(db, state, now, subject, alertId, origin) {
  if (
    !enabled(state, now) ||
    !actionable(subject) ||
    subject.first <= state.floor ||
    subject.cooldown > now ||
    subject.last < now - limits.modelAge ||
    subject.first < now - limits.streak ||
    subject.n < 4 ||
    subject.last - subject.first < 500
  )
    return false;
  const refusal = budgetRefusal(db, now);
  if (refusal) {
    db.run('UPDATE alerts SET outcome=? WHERE id=?', refusal, alertId);
    return false;
  }
  const id = crypto.randomUUID();
  const expires = Math.min(now + limits.lease, state.validUntil);
  db.run(
    `INSERT INTO actions(id,alertId,slot,key,at,expires,receipt,origin)
    VALUES(?,?,?,?,?,?,'active',?)`,
    id,
    alertId,
    subject.slot,
    subject.key,
    now,
    expires,
    origin,
  );
  db.run('UPDATE subjects SET cooldown=? WHERE slot=? AND key=?', expires + limits.cooldown, subject.slot, subject.key);
  db.run('UPDATE alerts SET actionId=? WHERE id=?', id, alertId);
  return true;
}

export function decide(db, state, now, packet, decision) {
  try {
    packet = validatePacket(packet);
  } catch {
    return {applied: false};
  }
  const row = db.one("SELECT * FROM alerts WHERE id=? AND model='pending'", packet.id);
  if (!row || Object.entries(JSON.parse(row.packet)).some(([name, value]) => packet[name] !== value))
    return {applied: false};
  let applied = false;
  let reason = null;
  let model;
  if (row.at < now - limits.modelAge || row.at > now) model = 'timed-out';
  else if (decision == null) model = 'unavailable';
  else {
    try {
      decision = validateDecision(packet, decision);
    } catch {
      decision = null;
    }
    reason = decision?.reason ?? null;
    model = decision?.action ?? 'invalid';
    if (model === 'throttle') {
      if (packet.eligible && packet.source === 'edge' && reason === 'repeated-rejections') {
        const subject = db.one('SELECT * FROM subjects WHERE slot=? AND key=?', row.slot, row.key);
        // The original uninterrupted streak must still be open when the answer arrives.
        if (subject && subject.first <= row.at && subject.barrier < subject.first && subject.stage > 0) {
          applied = activate(db, state, now, subject, row.id, 'model');
        }
      }
      if (!applied) model = 'ineligible';
    }
  }
  db.run('UPDATE alerts SET model=?,reason=? WHERE id=?', model, reason, row.id);
  return {applied, alert: getAlert(db, row.id)};
}
