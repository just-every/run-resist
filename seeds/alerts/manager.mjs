// One instance per script Durable Object. The account feed never enters this journal.
// The outbox insert and the manager projection commit in the same Engine transaction.
export class ManagerJournal {
  constructor(storage, binding) {
    this.storage = storage;
    this.sql = storage.sql;
    storage.transactionSync(() => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS manager_binding(scope TEXT PRIMARY KEY)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS manager_readers(id TEXT PRIMARY KEY, expires INTEGER, validThrough INTEGER, base INTEGER, opened INTEGER, epoch INTEGER, lost INTEGER DEFAULT 0)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS manager_events(seq INTEGER PRIMARY KEY, originAt INTEGER, sourceId TEXT, event TEXT NOT NULL, cursor TEXT UNIQUE DEFAULT (lower(hex(randomblob(16)))), UNIQUE(sourceId,event))');
      if (!this.sql.exec('SELECT 1 FROM manager_binding WHERE scope=?', binding).toArray().length) {
        this.sql.exec('DELETE FROM manager_readers');
        this.sql.exec('DELETE FROM manager_events');
        this.sql.exec('DELETE FROM manager_binding');
        this.sql.exec('INSERT INTO manager_binding VALUES(?)', binding);
      }
      // Only report a gap to readers who could have seen the evicted receipt.
      this.sql.exec(`CREATE TRIGGER IF NOT EXISTS manager_evict BEFORE DELETE ON manager_events BEGIN
        UPDATE manager_readers SET lost=1 WHERE lost=0 AND base<OLD.seq AND opened<OLD.originAt;
      END`);
      this.sql.exec(`CREATE TRIGGER IF NOT EXISTS manager_capture AFTER INSERT ON feed_outbox
        WHEN EXISTS (SELECT 1 FROM manager_readers WHERE opened <
          COALESCE(json_extract(NEW.event,'$.started'),json_extract(NEW.event,'$.at'))
          AND min(expires,validThrough)>unixepoch('subsec')*1000) BEGIN
        INSERT OR IGNORE INTO manager_events(originAt,sourceId,event) VALUES(
          COALESCE(json_extract(NEW.event,'$.started'),json_extract(NEW.event,'$.at')),json_extract(NEW.event,'$.id'),
          CASE json_extract(NEW.event,'$.type')
          WHEN 'alert' THEN json_object('type','alert','at',json_extract(NEW.event,'$.at'),
            'kind',json_extract(NEW.event,'$.kind'),'source',json_extract(NEW.event,'$.source'))
          WHEN 'action' THEN json_object('type','action','at',json_extract(NEW.event,'$.at'),
            'receipt',json_extract(NEW.event,'$.receipt'),'origin',json_extract(NEW.event,'$.origin'))
          WHEN 'repair' THEN json_object('type','repair','at',json_extract(NEW.event,'$.at'),
            'kind','shared-cache-cookie','outcome',json_extract(NEW.event,'$.outcome'))
          END);
        DELETE FROM manager_events WHERE seq <= (SELECT max(seq)-256 FROM manager_events);
      END`);
    });
  }

  renew(validUntil, now) {
    this.sql.exec('DELETE FROM manager_readers WHERE expires<=? OR validThrough<=? OR ?<=?', now, now, validUntil, now);
    this.sql.exec('UPDATE manager_readers SET validThrough=?', validUntil);
  }

  access(operation, {id, expires}, after, status, generation, epoch) {
    const now = Date.now();
    if (expires <= now || status.validUntil <= now || status.generation !== generation) return null;
    return this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM manager_readers WHERE expires<=? OR validThrough<=? OR epoch<>?', now, now, epoch);
      if (operation === 'open') {
        this.sql.exec(`INSERT OR IGNORE INTO manager_readers(id,expires,validThrough,base,opened,epoch)
          SELECT ?,?,?,COALESCE((SELECT max(seq) FROM manager_events),0),?,?
          WHERE (SELECT count(*) FROM manager_readers)<32`, id, expires, status.validUntil, now, epoch);
      }
      const reader = this.sql.exec('SELECT base,opened,lost FROM manager_readers WHERE id=? AND expires=?', id, expires).toArray()[0];
      if (!reader) return null;
      if (operation !== 'alerts') return {script: status.script, mode: status.mode, paused: status.paused,
        checkedAt: generation, validUntil: status.validUntil, expires};
      const {base, opened} = reader;
      // A cursor contains the reader nonce and a random receipt ID. Neither exposes a sequence or count.
      const anchor = after?.startsWith(id + '.') && this.sql.exec(
        'SELECT seq FROM manager_events WHERE cursor=? AND seq>? AND originAt>?',
        after.slice(id.length + 1), base, opened).toArray()[0];
      const gap = after && !anchor ? 'cursor-unavailable' : !after && reader.lost ? 'retention' : null;
      const rows = this.sql.exec('SELECT cursor,event FROM manager_events WHERE seq>? AND originAt>? ORDER BY seq LIMIT 64',
        anchor?.seq ?? base, opened).toArray();
      const events = rows.map(row => ({cursor: id + '.' + row.cursor, ...JSON.parse(row.event)}));
      return {script: status.script, cursor: events.at(-1)?.cursor ?? (anchor ? after : null), gap, events};
    });
  }
}
