// The engine owns one SQLite Durable Object per account/script binding.
export const limits = Object.freeze({
  inventory: 15 * 60_000,
  edgeAge: 30_000,
  streak: 30_000,
  modelAge: 15_000,
  lease: 30_000,
  cooldown: 90_000,
  concurrency: 4,
  actionsPerHour: 12,
  events: 8192,
  subjects: 2048,
  observationalSubjects: 512,
  alertRetention: 86_400_000,
  alerts: 192,
});

export function database(storage) {
  const run = (sql, ...args) => storage.sql.exec(sql, ...args);
  const rows = (sql, ...args) => run(sql, ...args).toArray();
  const one = (sql, ...args) => rows(sql, ...args)[0];
  run(`CREATE TABLE IF NOT EXISTS identity (
    id INTEGER PRIMARY KEY CHECK(id=1), script TEXT, revision TEXT, mode TEXT, hosts TEXT,
    paused INTEGER DEFAULT 0, validUntil INTEGER DEFAULT 0, floor INTEGER,
    swept INTEGER DEFAULT 0, modelAfter INTEGER DEFAULT 0, edgeAt INTEGER, tailAt INTEGER,
    periodicAt INTEGER, limited INTEGER DEFAULT 0, dropped INTEGER DEFAULT 0,
    activeVersion TEXT, deploymentId TEXT, lastDropAt INTEGER, defender TEXT, usageUnsettled INTEGER NOT NULL DEFAULT 0)`);
  run('CREATE TABLE IF NOT EXISTS seen (source TEXT, event TEXT, expires INTEGER, PRIMARY KEY(source,event))');
  run('CREATE TABLE IF NOT EXISTS recovery (bucket INTEGER PRIMARY KEY, key TEXT, at INTEGER)');
  run('CREATE INDEX IF NOT EXISTS seen_expiry ON seen(expires)');
  run(`CREATE TABLE IF NOT EXISTS subjects (slot INTEGER, key TEXT, first INTEGER,
    last INTEGER, barrier INTEGER, n INTEGER, rates INTEGER, stage INTEGER, cooldown INTEGER, basis TEXT, PRIMARY KEY(slot,key))`);
  run(`CREATE TABLE IF NOT EXISTS actions (id TEXT PRIMARY KEY, alertId TEXT, slot INTEGER, key TEXT,
    at INTEGER, expires INTEGER, ended INTEGER, receipt TEXT, origin TEXT, limited INTEGER DEFAULT 0)`);
  run('CREATE INDEX IF NOT EXISTS action_receipt ON actions(receipt,expires)');
  run('CREATE INDEX IF NOT EXISTS action_scope ON actions(slot,key,receipt)');
  run(`CREATE TABLE IF NOT EXISTS alerts (id TEXT PRIMARY KEY, at INTEGER, packet TEXT, kind TEXT,
    source TEXT, model TEXT, reason TEXT, slot INTEGER, key TEXT, actionId TEXT, outcome TEXT DEFAULT 'observed')`);
  run('CREATE INDEX IF NOT EXISTS alert_time ON alerts(at)');
  run(
    'CREATE TABLE IF NOT EXISTS windows (source TEXT, start INTEGER, end INTEGER, requests INTEGER, errors INTEGER, denials INTEGER, PRIMARY KEY(source,start))',
  );
  const db = {run, rows, one};
  const oldSubjects = !rows('PRAGMA table_info(subjects)').some((column) => column.name === 'basis');
  const columns = rows('PRAGMA table_info(identity)').map(column => column.name);
  if (!columns.includes('defender')) run('ALTER TABLE identity ADD COLUMN defender TEXT');
  if (!columns.includes('usageUnsettled')) run('ALTER TABLE identity ADD COLUMN usageUnsettled INTEGER NOT NULL DEFAULT 0');
  const oldIdentity = !columns.includes('activeVersion');
  if (oldSubjects || oldIdentity) {
    // Older evidence lacks a method class or serving deployment. Revoke its
    // pending decisions and holds in the same transaction as the schema change.
    storage.transactionSync(() => {
      if (oldSubjects) run('ALTER TABLE subjects ADD COLUMN basis TEXT');
      if (oldIdentity) {
        run('ALTER TABLE identity ADD COLUMN activeVersion TEXT');
        run('ALTER TABLE identity ADD COLUMN deploymentId TEXT');
        run('ALTER TABLE identity ADD COLUMN lastDropAt INTEGER');
        run('UPDATE identity SET edgeAt=NULL,tailAt=NULL,periodicAt=NULL');
      }
      invalidate(db, Date.now(), 'policy-updated');
      // The generation floor rejects all pre-upgrade edge events. Their old
      // undifferentiated success/denial dedup entries can be reclaimed now.
      run("DELETE FROM seen WHERE source='edge'");
    });
  }
  return db;
}

export function timestamp(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function expire(db, now) {
  db.run("UPDATE actions SET receipt='expired',ended=expires WHERE receipt='active' AND expires<=?", now);
}

export function sweep(db, state, now) {
  if (state.swept > now - 5_000) return;
  db.run('DELETE FROM seen WHERE expires<=?', now);
  db.run('DELETE FROM recovery WHERE at<=?', now - limits.edgeAge);
  db.run('DELETE FROM subjects WHERE last<? AND cooldown<=?', now - limits.edgeAge * 2, now);
  db.run('DELETE FROM actions WHERE at<?', now - limits.alertRetention);
  db.run('DELETE FROM alerts WHERE at<?', now - limits.alertRetention);
  db.run("UPDATE alerts SET model='timed-out' WHERE model='pending' AND at<?", now - limits.modelAge);
  db.run("DELETE FROM windows WHERE (source='tail' AND end<?) OR end<?", now - 120_000, now - 86_400_000);
  db.run('UPDATE identity SET swept=?', now);
}

// When the deduplication budget fills, skip new evidence until space is safe to reclaim.
export function dropped(db, now) {
  db.run('UPDATE identity SET dropped=dropped+1,lastDropAt=?', now);
  db.usage?.add(now, {detectorDrops: 1});
}

export function acceptEvent(db, source, id, now, expires) {
  if (db.one('SELECT 1 FROM seen WHERE source=? AND event=?', source, id)) return 'duplicate';
  if (db.one('SELECT count(*) AS n FROM seen WHERE source=?', source).n >= limits.events) {
    dropped(db, now);
    return 'full';
  }
  db.run('INSERT INTO seen VALUES(?,?,?)', source, id, expires);
  return 'accepted';
}

export function invalidate(db, now, reason) {
  expire(db, now);
  db.run("UPDATE actions SET receipt=?,ended=? WHERE receipt='active'", reason, now);
  db.run("UPDATE alerts SET model='invalidated' WHERE model='pending'");
  db.run('DELETE FROM subjects');
  db.run('DELETE FROM recovery');
  db.run('UPDATE identity SET floor=?,validUntil=0', now);
}

export function actionRows(db, where, ...args) {
  return db.rows(
    `SELECT id,alertId,at,expires,ended,receipt,origin,limited
    FROM actions ${where} ORDER BY at DESC,rowid DESC LIMIT 32`,
    ...args,
  );
}

export function alertRows(db, where, ...args) {
  return db
    .rows(
      `SELECT alerts.*,COALESCE(actions.receipt,alerts.outcome) AS receipt
    FROM alerts LEFT JOIN actions ON actions.id=alerts.actionId ${where}`,
      ...args,
    )
    .map(publicAlert);
}

function publicAlert(row) {
  const {id, at, model, reason, actionId, receipt} = row;
  const {kind, source, requests, denials, errors, successes, spanMs, eligible} = JSON.parse(row.packet);
  return {
    id,
    at,
    kind,
    source,
    requests,
    denials,
    errors,
    successes,
    spanMs,
    eligible,
    model,
    reason,
    actionId,
    receipt,
  };
}

export function health(state) {
  const {mode, paused, validUntil, edgeAt, tailAt, periodicAt, dropped, lastDropAt} = state;
  return {mode, paused: Boolean(paused), validUntil, detector: {edgeAt, tailAt, periodicAt, dropped, lastDropAt}};
}

export function status(db, now) {
  expire(db, now);
  const state = db.one(
    'SELECT script,revision,activeVersion,deploymentId,mode,paused,validUntil,edgeAt,tailAt,periodicAt,limited,dropped,lastDropAt FROM identity',
  );
  return {
    ...state,
    ...health(state),
    active: actionRows(db, "WHERE receipt='active'"),
    history: actionRows(db, "WHERE receipt<>'active'"),
    alerts: alertRows(db, 'ORDER BY alerts.at DESC,alerts.rowid DESC LIMIT 32'),
  };
}
