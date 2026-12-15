// The engine owns detection and action history. This journal describes transport
// receipts only, including quiet periods in which an alert was never produced.
export class Receipts {
  constructor(sql) {
    this.sql = sql;
    this.admittedAt = new Map();
    sql.exec('CREATE TABLE IF NOT EXISTS runtime_receipts (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS runtime_admissions (slot INTEGER PRIMARY KEY, at INTEGER NOT NULL, generation INTEGER NOT NULL, validUntil INTEGER NOT NULL)');
  }
  resetAdmissions() {
    this.sql.exec('DELETE FROM runtime_admissions');
    this.admittedAt.clear();
  }
  admitted(slot, now, validUntil) {
    if (now - (this.admittedAt.get(slot) ?? 0) < 30_000) return;
    // A restart can lose the in-memory throttle. Keep the durable write coalesced too.
    this.sql.exec(`INSERT INTO runtime_admissions (slot,at,generation,validUntil)
      SELECT ?,?,CAST(value AS INTEGER),? FROM runtime_receipts WHERE key='generation'
      ON CONFLICT(slot) DO UPDATE SET at=excluded.at,generation=excluded.generation,validUntil=excluded.validUntil
      WHERE excluded.at - at >= 30000 OR excluded.generation != generation OR excluded.validUntil != validUntil`, slot, now, validUntil);
    this.admittedAt.set(slot, now);
  }
  admissions(validUntil, hosts) {
    const generation = this.get('generation');
    const rows = this.sql.exec('SELECT slot,at FROM runtime_admissions WHERE generation=? AND validUntil=? AND slot>=0 AND slot<?',
      generation, validUntil, hosts.length);
    return {generation, validUntil, byHost: Object.fromEntries(rows.toArray().map(({slot, at}) => [hosts[slot], at]))};
  }
  get(key) {
    const row = this.sql.exec('SELECT value FROM runtime_receipts WHERE key=?', key).toArray()[0];
    return row ? JSON.parse(row.value) : null;
  }
  set(key, value) {
    this.sql.exec('INSERT OR REPLACE INTO runtime_receipts VALUES(?,?)', key, JSON.stringify(value));
  }
  seen(source, now, details = {}) {
    const last = this.get(source);
    // Edge/tail receipts are watermarks, coalesced to avoid a write per request.
    if (source === 'periodic' || !last || now - last.at >= 30_000) this.set(source, {at: now, ...details});
  }
  sources() {
    return Object.fromEntries(['edge', 'tail', 'periodic', 'model'].map(source => [source, this.get(source)]));
  }
}
