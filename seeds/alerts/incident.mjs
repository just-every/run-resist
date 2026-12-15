import { policy } from '../runtime/policy.mjs';

const windowMs = 60_000;
const cooldownMs = 5 * windowMs;

function enrollment(sql, script, now, started) {
  const target = policy().target(script);
  if (target?.mode !== 'enforce') return;
  const row = sql.exec('SELECT checked,entry,receipt FROM coverage WHERE script=?', script).toArray()[0];
  if (!row?.receipt) return;
  const entry = JSON.parse(row.entry);
  const receipt = JSON.parse(row.receipt);
  const serving = receipt.serving;
  if (entry.enrollment === 'enforce' && entry.inventory === 'listed' && entry.verification === 'matched' &&
      receipt.delivered === true && receipt.generation === row.checked && receipt.validUntil > now &&
      serving?.state === 'matched' && serving.checkedAt >= row.checked && serving.checkedAt <= started &&
      serving.activeVersion === target.activeVersion && serving.deploymentId === target.deploymentId) {
    return JSON.stringify(target);
  }
}

function corroborated(sql, script, action) {
  // The original edge alert precedes its linked action in the transactional outbox.
  const proof = sql.exec(`SELECT cursor,event FROM live_events WHERE script=?
    AND json_extract(event,'$.id')=? ORDER BY cursor LIMIT 1`, script, action.alertId).toArray()[0];
  if (!proof) return false;
  const alert = JSON.parse(proof.event);
  const deterministic = action.origin === 'deterministic';
  if (alert.type !== 'alert' || alert.source !== 'edge' || !['denials', 'rate'].includes(alert.kind) ||
      alert.actionId !== null || alert.at > action.started || action.started - alert.at >= windowMs ||
      alert.errors !== 0 || alert.denials !== alert.requests || alert.denials < (deterministic ? 8 : 4) ||
      alert.spanMs < (deterministic ? 1000 : 500) || (deterministic && alert.at !== action.started)) return false;
  // A delivery gap or an earlier receipt for this action makes the start ambiguous.
  return !sql.exec(`SELECT 1 FROM live_events WHERE script=? AND cursor>=?
    AND (json_extract(event,'$.missingBefore') IS NOT NULL OR json_extract(event,'$.id')=?) LIMIT 1`,
    script, proof.cursor, action.id).toArray().length;
}

export function initializeIncident(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS live_incident(id INTEGER PRIMARY KEY CHECK(id=1),
    script TEXT, enrollment TEXT, started INTEGER, warned INTEGER)`);
}

// Called before inserting the new action, inside the feed's existing append transaction.
// A single pending script is sufficient: the first different eligible script completes a pair.
export function observeHold(sql, script, action, now) {
  if (action.type !== 'action' || action.receipt !== 'active' || action.at !== action.started ||
      action.missingBefore || action.started > now || action.started <= now - windowMs || action.expires <= now) return;
  const last = sql.exec('SELECT * FROM live_incident WHERE id=1').toArray()[0];
  if (last?.warned > now - cooldownMs) return;
  const identity = enrollment(sql, script, now, action.started);
  if (!identity || !corroborated(sql, script, action)) return;
  if (last?.script && last.script !== script && last.started > now - windowMs &&
      enrollment(sql, last.script, now, now) === last.enrollment) {
    sql.exec('INSERT OR REPLACE INTO live_incident(id,warned) VALUES(1,?)', now);
    return { type: 'incident', scope: 'account', kind: 'cross-seed-origin-denials', interpretation: 'coincidence-only',
      id: crypto.randomUUID(), at: now, scripts: [last.script, script].sort(),
      firstStarted: Math.min(last.started, action.started), lastStarted: Math.max(last.started, action.started) };
  }
  if (last?.script === script && last.enrollment === identity && last.started >= action.started) return;
  sql.exec('INSERT OR REPLACE INTO live_incident(id,script,enrollment,started) VALUES(1,?,?,?)', script, identity, action.started);
}
