// Frames for large estates can exceed a single D1 value. Publish bounded chunks
// and their pointer together, with a fence against a late, superseded cron run.
const chunkChars = 48_000;
const current = `EXISTS (SELECT 1 FROM eclipse_collector_release AS active WHERE active.singleton=1
  AND active.operation=eclipse_collector.operation AND active.revision=eclipse_collector.revision)`;
const sameReading = 'authority=excluded.authority AND operation=excluded.operation AND revision=excluded.revision';
const sweep = `DELETE FROM eclipse_collector_parts WHERE document NOT IN
  (SELECT coalesce(history_key, '') FROM eclipse_collector UNION SELECT coalesce(frame_key, '') FROM eclipse_collector)`;

export function claim(db, authority, release, tick, ticket) {
  return db.prepare(`INSERT INTO eclipse_collector (singleton,authority,operation,revision,tick,ticket)
    SELECT 1,?,operation,revision,?,? FROM eclipse_collector_release WHERE singleton=1 AND operation=? AND revision=?
    ON CONFLICT(singleton) DO UPDATE SET tick=excluded.tick, ticket=excluded.ticket, authority=excluded.authority,
      operation=excluded.operation, revision=excluded.revision,
      history_key=CASE WHEN authority=excluded.authority THEN history_key END,
      frame_key=CASE WHEN ${sameReading} THEN frame_key END,
      checked_at=CASE WHEN ${sameReading} THEN checked_at END,
      inventory_at=CASE WHEN authority=excluded.authority THEN inventory_at END,
      ready=CASE WHEN ${sameReading} THEN ready ELSE 0 END
    WHERE operation!=excluded.operation OR revision!=excluded.revision OR
      excluded.tick > tick OR (excluded.tick = tick AND authority!=excluded.authority)
    RETURNING history_key, inventory_at`).bind(authority, tick, ticket, release.operation, release.revision).first();
}

export async function history(db, key) {
  if (!key) return null;
  const {results} = await db.prepare('SELECT body FROM eclipse_collector_parts WHERE document=? ORDER BY part')
    .bind(key).all();
  return results.length ? results.map(row => row.body).join('') : null;
}

function writeDocument(db, ticket, key, content) {
  const parts = [];
  for (let i = 0; i < content.length; i += chunkChars) {
    parts.push(db.prepare(`INSERT INTO eclipse_collector_parts (document,part,body)
      SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM eclipse_collector WHERE ticket=? AND ${current})`)
      .bind(key, i / chunkChars, content.slice(i, i + chunkChars), ticket));
  }
  return parts;
}

// Remove the old frame immediately on an observed ownership change, before
// analytics queries, which can fail or complete after another cron invocation.
export async function changeRoster(db, ticket, content, at) {
  const key = ticket + '/history';
  await db.batch([...writeDocument(db, ticket, key, content),
    db.prepare(`UPDATE eclipse_collector SET history_key=?, frame_key=NULL, inventory_at=?, checked_at=?, ready=0 WHERE ticket=? AND ${current}`)
      .bind(key, at, at, ticket), db.prepare(sweep)]);
}

export async function closeRoster(db, ticket, now, retainHistory = false) {
  const history = retainHistory ? '' : 'history_key=NULL, inventory_at=NULL,';
  await db.batch([
    db.prepare(`UPDATE eclipse_collector SET ${history} frame_key=NULL, checked_at=?, ready=0 WHERE ticket=? AND ${current}`)
      .bind(now, ticket), db.prepare(sweep)]);
}

export async function publish(db, ticket, frame, ready) {
  const key = ticket + '/frame';
  await db.batch([...writeDocument(db, ticket, key, JSON.stringify(frame)),
    db.prepare(`UPDATE eclipse_collector SET frame_key=?, inventory_at=?, checked_at=?, ready=? WHERE ticket=? AND ${current}`)
      .bind(key, frame.origins.inventoryAt, frame.asOf, Number(ready), ticket), db.prepare(sweep)]);
}

export async function storedFrame(db, authority, release, earliest) {
  const {results} = await db.prepare(`SELECT checked_at, body FROM eclipse_collector
    LEFT JOIN eclipse_collector_parts ON document=frame_key AND inventory_at>?
    WHERE singleton=1 AND authority=? AND operation=? AND revision=? AND ${current}
      AND checked_at IS NOT NULL ORDER BY part`).bind(earliest, authority, release.operation, release.revision).all();
  if (!results.length) return null;
  return {checkedAt:results[0].checked_at,
    frame:results[0].body === null ? null : JSON.parse(results.map(row => row.body).join(''))};
}

export async function status(db, authority, release, lease) {
  const row = await db.prepare(`SELECT ready, inventory_at, checked_at FROM eclipse_collector
    WHERE singleton=1 AND authority=? AND operation=? AND revision=? AND ${current}`)
    .bind(authority, release.operation, release.revision).first();
  return {ready:row?.ready === 1 && row.inventory_at + lease > Date.now(), checkedAt:row?.checked_at ?? null};
}
