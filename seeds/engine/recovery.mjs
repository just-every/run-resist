import {limits} from './storage.mjs';

export function reset(db, subject, at, now, status) {
  if (at < subject.first) return;
  const barrier = Math.max(subject.last, at);
  const {slot, key} = subject;
  db.run(
    'UPDATE subjects SET first=?,last=?,barrier=?,n=0,rates=0,stage=0 WHERE slot=? AND key=?',
    barrier,
    barrier,
    barrier,
    slot,
    key,
  );
  db.run("UPDATE alerts SET model='invalidated' WHERE slot=? AND key=? AND model='pending'", slot, key);
  db.run(
    "UPDATE actions SET receipt=?,ended=? WHERE slot=? AND key=? AND receipt='active' AND expires>?",
    status >= 200 && status < 400 ? 'recovered' : 'interrupted',
    now,
    slot,
    key,
    now,
  );
}

// One watermark for each of 4096 HMAC buckets. An unrelated newer success can
// conservatively delay a new streak; a collision can never erase a success.
export function recoveryBucket(slot, key) {
  return (Number.parseInt(key.slice(0, 3), 16) + slot) % 4096;
}

export function recordRecovery(db, subject, slot, key, at, now, status) {
  const stale = at <= now - limits.edgeAge;
  if (stale && (!subject || at < subject.first)) return;
  const bucket = recoveryBucket(slot, key);
  let barrier = at;
  if (subject && at >= subject.first) {
    barrier = Math.max(at, subject.last);
    reset(db, subject, at, now, status);
    if (subject.cooldown <= now) db.run('DELETE FROM subjects WHERE slot=? AND key=?', slot, key);
  }
  // MAX makes repeated deliveries idempotent; healthy traffic requires no
  // per-event dedup slots and allocates no denial subjects.
  db.run(
    `INSERT INTO recovery(bucket,key,at) VALUES(?,?,?)
    ON CONFLICT(bucket) DO UPDATE SET key=excluded.key,at=excluded.at WHERE excluded.at>recovery.at`,
    bucket,
    key,
    barrier,
  );
  if (!stale) db.run('UPDATE identity SET edgeAt=MAX(COALESCE(edgeAt,0),?)', at);
}
