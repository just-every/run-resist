import { initializeIncident, observeHold } from './incident.mjs';
import { project } from './project.mjs';
import { perimeterWindow } from './perimeter.mjs';

const batchSize = 64;
const retained = 2048;

export class AlertFeed {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.waiters = new Map();
    initializeIncident(this.sql);
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS live_events(cursor INTEGER PRIMARY KEY AUTOINCREMENT,script TEXT,event TEXT,received INTEGER)',
    );
    this.sql.exec('CREATE TABLE IF NOT EXISTS live_sources(script TEXT PRIMARY KEY,seq INTEGER NOT NULL)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS live_perimeter(id INTEGER PRIMARY KEY CHECK(id=1),end INTEGER NOT NULL)',
    );
  }

  append(script, rows) {
    if (
      typeof script !== 'string' || !/^[a-zA-Z0-9_-]{1,255}$/.test(script) ||
      !Array.isArray(rows) || !rows.length || rows.length > 32
    ) throw new TypeError('Invalid alert batch');
    const changed = this.storage.transactionSync(() => {
      const before = this.sql.exec('SELECT seq FROM live_sources WHERE script=?', script).toArray()[0]?.seq ??
        0;
      let last = before;
      let previous = 0;
      for (const { seq, event } of rows) {
        if (!Number.isSafeInteger(seq) || seq <= previous) throw new TypeError('Invalid alert sequence');
        previous = seq;
        if (seq <= last) continue; // The RPC acknowledgement may have been lost.
        const item = project(event);
        if (seq > last + 1) item.missingBefore = seq - last - 1;
        const incident = observeHold(this.sql, script, item, Date.now());
        this.insert(script, item);
        if (incident) this.insert(null, incident);
        last = seq;
      }
      if (last === before) return false;
      this.sql.exec('INSERT OR REPLACE INTO live_sources VALUES(?,?)', script, last);
      this.trim();
      return true;
    });
    if (changed) this.notify();
    return rows.at(-1).seq;
  }

  // The controller commits its comparison state and this row in the same transaction.
  coverage(change) {
    this.insert(null, {type: 'coverage', scope: 'account', kind: 'coverage-change',
      id: crypto.randomUUID(), at: Date.now(), ...change});
    this.trim();
  }

  perimeter(input) {
    const at = Date.now();
    const window = perimeterWindow(input, at);
    const added = this.storage.transactionSync(() => {
      // A singleton watermark survives eviction of individual feed events.
      const change = this.sql.exec(
        `INSERT INTO live_perimeter(id,end) VALUES(1,?)
        ON CONFLICT(id) DO UPDATE SET end=excluded.end WHERE end<excluded.end`,
        window.end,
      );
      if (!change.rowsWritten) return false;
      this.insert(null, {
        type: 'perimeter',
        scope: 'account',
        kind: 'multi-zone-waf',
        id: crypto.randomUUID(),
        at,
        ...window,
      });
      this.trim();
      return true;
    });
    if (added) this.notify();
    return added;
  }

  insert(script, event) {
    this.sql.exec(
      'INSERT INTO live_events(script,event,received) VALUES(?,?,?)',
      script,
      JSON.stringify(event),
      Date.now(),
    );
  }

  trim() {
    this.sql.exec(
      'DELETE FROM live_events WHERE cursor <= (SELECT max(cursor)-? FROM live_events)',
      retained,
    );
  }

  notify() {
    for (const wake of this.waiters.keys()) wake();
    this.waiters.clear();
  }

  summary() {
    const oldest =
      this.sql.exec('SELECT cursor FROM live_events ORDER BY cursor LIMIT 1').toArray()[0]?.cursor ?? 0;
    const tail =
      this.sql.exec('SELECT cursor,received FROM live_events ORDER BY cursor DESC LIMIT 1').toArray()[0];
    const latest = tail?.cursor ?? 0;
    return { oldest, latest, retained: latest ? latest - oldest + 1 : 0, latestAt: tail?.received ?? null };
  }

  page(after) {
    const { oldest, latest } = this.summary();
    const gap = after > latest ? 'cursor-ahead' : after < oldest - 1 ? 'retention' : null;
    const start = gap ? Math.max(0, oldest - 1) : after;
    const rows = this.sql.exec(
      'SELECT cursor,script,event FROM live_events WHERE cursor>? ORDER BY cursor LIMIT ?',
      start,
      batchSize,
    );
    const events = rows.toArray().map(({ cursor, script, event }) => ({
      cursor,
      script,
      ...JSON.parse(event),
    }));
    return { cursor: events.at(-1)?.cursor ?? start, oldest, latest, gap, events };
  }

  async read({ after, wait }) {
    if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(wait) || wait < 0 || wait > 25) {
      throw new TypeError('Invalid alert query');
    }
    const first = this.page(after);
    if (first.events.length || first.gap || !wait) return first;
    // Disconnected requests can lose their timer when workerd cancels their
    // context. Expire abandoned registrations before enforcing the reader cap.
    const now = Date.now();
    for (const [wake, deadline] of this.waiters) {
      if (deadline <= now) this.waiters.delete(wake);
    }
    if (this.waiters.size >= 32) throw new Error('Alert readers at capacity');
    let wake, timer;
    try {
      // Register in the same synchronous turn as the empty read. Another
      // request can append while this request is suspended in the object.
      await new Promise((resolve) => {
        wake = resolve;
        this.waiters.set(wake, now + wait * 1000);
        timer = setTimeout(wake, wait * 1000);
      });
      return this.page(after);
    } finally {
      clearTimeout(timer);
      this.waiters.delete(wake);
    }
  }
}
