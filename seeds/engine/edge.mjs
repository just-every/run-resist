import {acceptEvent, dropped, limits, timestamp} from './storage.mjs';
import {recordRecovery, recoveryBucket, reset} from './recovery.mjs';
import {activate, actionable, budgetRefusal, enabled, getAlert, notify, uuid} from './response.mjs';

function scope(state, host, key) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) return;
  const slot = JSON.parse(state.hosts).indexOf(host);
  if (slot >= 0) return {slot, key};
}

export function admit(db, state, {now, host, key}) {
  const bound = scope(state, host, key);
  if (!bound || !enabled(state, now)) return {limited: false};
  const row = db.one(
    "SELECT id,expires FROM actions WHERE slot=? AND key=? AND receipt='active' AND expires>?",
    bound.slot,
    key,
    now,
  );
  if (!row) return {limited: false};
  db.run('UPDATE actions SET limited=limited+1 WHERE id=?', row.id);
  db.run('UPDATE identity SET limited=limited+1');
  return {limited: true, retryAfter: Math.ceil((row.expires - now) / 1000)};
}

export function record(db, state, {now, at, host, key, status, eventId, mutation}) {
  const bound = scope(state, host, key);
  if (
    !bound ||
    !timestamp(at) ||
    at <= state.floor ||
    at > now ||
    !Number.isInteger(status) ||
    status < 100 ||
    status > 599 ||
    typeof eventId !== 'string' ||
    !uuid.test(eventId)
  )
    return {};
  const {slot} = bound;
  const denied = status === 401 || status === 403 || status === 429;
  // A read of a signed-out session often returns 401 repeatedly. Only origin
  // rate limits and explicit mutation denials may contribute to a hold.
  const basis = mutation === true ? 'mutation' : status === 429 ? 'rate' : 'read';
  let subject = db.one('SELECT * FROM subjects WHERE slot=? AND key=?', slot, key);
  if (!denied) {
    recordRecovery(db, subject, slot, key, at, now, status);
    return {};
  }
  if (at <= now - limits.edgeAge) return {};
  const observational = basis === 'read';
  const delivery = acceptEvent(db, observational ? 'edge-read' : 'edge', eventId, now, now + limits.edgeAge);
  if (delivery === 'duplicate') return {};
  if (subject?.n && at >= subject.first && basis !== subject.basis) {
    // Treat a changed method class on the same HMAC as an interruption, including
    // an out-of-order origin result. Do not inherit the previous grant or budget.
    reset(db, subject, subject.last, now, status);
    subject = db.one('SELECT * FROM subjects WHERE slot=? AND key=?', slot, key);
  }
  if (delivery !== 'accepted') return {};
  if (!subject || (subject.n === 0 && subject.cooldown <= now)) {
    const capacity = observational ? limits.observationalSubjects : limits.subjects;
    const filter = observational ? "basis='read'" : "basis<>'read'";
    if (db.one(`SELECT count(*) AS n FROM subjects WHERE (n>0 OR cooldown>?) AND ${filter}`, now).n >= capacity) {
      dropped(db, now);
      return {};
    }
  }
  if (!subject) {
    const bucket = recoveryBucket(slot, key);
    const previous = db.one('SELECT key,at FROM recovery WHERE bucket=?', bucket);
    if (previous && at <= previous.at) {
      if (previous.key !== key) dropped(db, now);
      return {};
    }
    const barrier = Math.max(state.floor, previous?.at ?? 0);
    db.run(
      'INSERT INTO subjects(slot,key,first,last,barrier,n,rates,stage,cooldown,basis) VALUES(?,?,?,?,?,0,0,0,0,?)',
      slot,
      key,
      at,
      at,
      barrier,
      basis,
    );
    subject = {slot, key, first: at, last: at, barrier, basis, n: 0, rates: 0, stage: 0, cooldown: 0};
  }
  if (at < subject.last || at <= subject.barrier || at <= subject.cooldown) return {};
  db.run('UPDATE identity SET edgeAt=MAX(COALESCE(edgeAt,0),?)', at);
  if (subject.n === 0 || at - subject.first > limits.streak) {
    if (subject.stage)
      db.run("UPDATE alerts SET model='invalidated' WHERE slot=? AND key=? AND model='pending'", slot, key);
    Object.assign(subject, {first: at, n: 0, rates: 0, stage: 0});
  }
  subject.basis = basis;
  subject.last = at;
  subject.n++;
  subject.rates += Number(status === 429);
  const spanMs = at - subject.first;
  let stage = subject.stage;
  if (subject.n >= 8 && spanMs >= 1_000) stage = 2;
  else if (stage === 0 && subject.n >= 4 && spanMs >= 500) stage = 1;
  db.run(
    'UPDATE subjects SET first=?,last=?,n=?,rates=?,stage=?,basis=? WHERE slot=? AND key=?',
    subject.first,
    at,
    subject.n,
    subject.rates,
    stage,
    basis,
    slot,
    key,
  );
  if (stage === subject.stage) return {};
  const evidence = {
    kind: subject.rates === subject.n ? 'rate' : 'denials',
    source: 'edge',
    requests: subject.n,
    denials: subject.n,
    errors: 0,
    successes: 0,
    spanMs,
    eligible: actionable(subject) && enabled(state, now) && !budgetRefusal(db, now),
  };
  const result = notify(db, now, evidence, bound, stage === 1 && !state.paused);
  if (stage === 2) {
    activate(db, state, now, subject, result.alert.id, 'deterministic');
    result.alert = getAlert(db, result.alert.id);
  }
  return result;
}
