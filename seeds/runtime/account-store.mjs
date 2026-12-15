import {coverageChange} from './coverage-watch.mjs';

const RETAIN_REMOVED = 30 * 24 * 60 * 60 * 1000;

export class AccountStore {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS controller (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS coverage (
      script TEXT PRIMARY KEY, checked INTEGER NOT NULL, last_listed INTEGER, entry TEXT NOT NULL, receipt TEXT,
      manager_binding TEXT, manager_epoch INTEGER)`);
    if (!this.sql.exec('PRAGMA table_info(coverage)').toArray().some(column => column.name === 'manager_epoch')) {
      storage.transactionSync(() => {
        this.sql.exec('ALTER TABLE coverage ADD COLUMN manager_binding TEXT');
        this.sql.exec('ALTER TABLE coverage ADD COLUMN manager_epoch INTEGER');
      });
    }
    this.sql.exec(`CREATE TABLE IF NOT EXISTS deliveries (
      script TEXT PRIMARY KEY, generation INTEGER NOT NULL, priority INTEGER NOT NULL, job TEXT NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS delivery_turns (
      turn INTEGER PRIMARY KEY, script TEXT NOT NULL UNIQUE, valid INTEGER NOT NULL)`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS watch_coverage (script TEXT PRIMARY KEY,state TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS model_slots (id INTEGER PRIMARY KEY, at INTEGER NOT NULL)');
  }
  read(key) {
    const row = this.sql.exec('SELECT value FROM controller WHERE key=?', key).toArray()[0];
    return row ? JSON.parse(row.value) : null;
  }
  write(key, value) {
    this.sql.exec('INSERT OR REPLACE INTO controller VALUES (?,?)', key, JSON.stringify(value));
  }
  replace(generation, data) {
    this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM deliveries');
      const bindings = new Map(data.jobs.filter(job => job.valid).map(job => [job.script, JSON.stringify([
        job.revision, job.mode, job.deploymentId, job.activeVersion, [...job.hosts].sort()
      ])]));
      for (const entry of data.coverage) {
        const listed = entry.inventory === 'listed' ? generation : null;
        const binding = bindings.get(entry.script) ?? null;
        // Preserve a manager epoch only across complete, continuously verified checks of the same enrollment.
        // Removed scripts no longer receive jobs in their script ledger, so this boundary belongs here.
        this.sql.exec(`INSERT INTO coverage(script,checked,last_listed,entry,manager_binding,manager_epoch) VALUES(?,?,?,?,?,?)
          ON CONFLICT(script) DO UPDATE SET checked=excluded.checked,
          last_listed=COALESCE(excluded.last_listed,last_listed),entry=excluded.entry,
          receipt=CASE WHEN json_extract(excluded.entry,'$.enrollment')='unassigned' THEN NULL ELSE coverage.receipt END,
          manager_binding=excluded.manager_binding,
          manager_epoch=CASE WHEN coverage.manager_binding=excluded.manager_binding AND coverage.manager_epoch IS NOT NULL
            AND json_extract(coverage.receipt,'$.delivered')=1 AND json_extract(coverage.receipt,'$.generation')=coverage.checked
            AND json_extract(coverage.receipt,'$.validUntil')>? THEN coverage.manager_epoch ELSE excluded.manager_epoch END`,
          entry.script, generation, listed, JSON.stringify(entry), binding, binding ? generation : null, Date.now());
      }
      if (data.sources.inventory.state === 'received') {
        // Only a complete inventory can establish that a previously listed script disappeared.
        this.sql.exec(`UPDATE coverage SET manager_binding=NULL,manager_epoch=NULL,entry=json_set(entry,'$.inventory','no-longer-listed',
          '$.metric','outside-enrollment','$.enrollment','unassigned') WHERE checked<?`, generation);
        this.sql.exec('DELETE FROM coverage WHERE checked<? AND COALESCE(last_listed,checked)<?',
          generation, generation - RETAIN_REMOVED);
      } else {
        this.sql.exec("UPDATE coverage SET manager_binding=NULL,manager_epoch=NULL,entry=json_set(entry,'$.inventory','unavailable') WHERE checked<?", generation);
      }
      for (const job of data.jobs) {
        this.sql.exec('INSERT INTO deliveries VALUES (?,?,?,?)', job.script, generation, job.valid ? 1 : 0, JSON.stringify(job));
      }
      this.sql.exec('DELETE FROM delivery_turns WHERE script NOT IN (SELECT script FROM deliveries)');
      this.write('perimeterJob', data.perimeter.length ? {generation, bindings: data.perimeter} : null);
      data.sources.perimeter = {state: data.perimeter.length ? 'pending' : data.sources.inventory.state === 'unavailable' ?
        'unavailable' : 'no-verified-zones'};
      const previous = this.read('sources') ?? {};
      for (const [name, source] of Object.entries(data.sources)) {
        source.checkedAt = generation;
        source.lastGapAt = source.state === 'unavailable' ? generation : previous[name]?.lastGapAt ?? null;
        source.lastSuccessAt = source.observedAt ?? previous[name]?.lastSuccessAt ?? null;
      }
      this.write('sources', data.sources);
      this.write('cycle', {generation, checkedAt: Date.now(), completedAt: null, expected: data.jobs.length,
        succeeded: 0, failed: 0, state: 'delivering'});
    });
  }
  invalidateManagerEpochs() {
    this.sql.exec('UPDATE coverage SET manager_epoch=NULL WHERE manager_epoch IS NOT NULL');
  }
  finishPerimeter(generation, result, feed) {
    this.storage.transactionSync(() => {
      if (this.read('perimeterJob')?.generation !== generation) return;
      const sources = this.read('sources');
      const source = result.source;
      source.lastSuccessAt = source.observedAt ?? sources.perimeter.lastSuccessAt;
      source.lastGapAt = ['partial','unavailable'].includes(source.state) ? Date.now() : sources.perimeter.lastGapAt;
      sources.perimeter = source;
      this.write('sources', sources);
      for (const {script, ...rollup} of result.scripts) {
        this.sql.exec("UPDATE coverage SET entry=json_set(entry,'$.perimeter',json(?)) WHERE script=? AND checked=?",
          JSON.stringify(rollup), script, generation);
      }
      if (result.incident) feed.perimeter(result.incident);
      this.write('perimeterJob', null);
    });
  }
  hasJobs() {
    return this.sql.exec('SELECT 1 FROM deliveries LIMIT 1').toArray().length > 0;
  }
  takeJobs(limit) {
    return this.storage.transactionSync(() => {
      // Give a newly necessary revocation the first attempt. Repeated invalid
      // checks then share turns with grants, even if a ledger never answers.
      const rows = this.sql.exec(`SELECT d.* FROM deliveries d LEFT JOIN delivery_turns t USING (script)
        ORDER BY CASE WHEN d.priority=0 AND (t.valid IS NULL OR t.valid=1) THEN 0 ELSE 1 END,
        COALESCE(t.turn,0), d.priority, d.script LIMIT ?`, limit).toArray();
      // SQLite gives the replacement row a new turn. Advance on dispatch even
      // if the receipt arrives after a newer check. Keep the payload for crash recovery.
      for (const row of rows) {
        this.sql.exec('INSERT OR REPLACE INTO delivery_turns(script,valid) VALUES (?,?)', row.script, row.priority);
      }
      return rows;
    });
  }
  finish(row, result) {
    this.storage.transactionSync(() => {
      const deleted = this.sql.exec('DELETE FROM deliveries WHERE script=? AND generation=?', row.script, row.generation);
      if (!deleted.rowsWritten) return;
      this.sql.exec('UPDATE coverage SET receipt=? WHERE script=?', JSON.stringify(result), row.script);
      const cycle = this.read('cycle');
      if (result.delivered) cycle.succeeded++;
      else cycle.failed++;
      this.write('cycle', cycle);
    });
  }
  complete(feed, service) {
    const cycle = this.read('cycle');
    if (cycle?.state === 'delivering' && !this.hasJobs()) {
      const changed = this.storage.transactionSync(() => {
        const change = coverageChange(this, cycle.generation, service);
        if (change) feed.coverage(change);
        this.write('cycle', {...cycle, state: 'completed', completedAt: Date.now()});
        return !!change;
      });
      if (changed) feed.notify();
    }
  }
  managerCoverage(script) {
    return this.sql.exec(`SELECT checked AS generation,manager_epoch AS epoch,
      json_extract(entry,'$.verification') AS verification,json_extract(entry,'$.inventory') AS inventory,
      json_extract(receipt,'$.generation') AS deliveredGeneration,json_extract(receipt,'$.delivered') AS delivered,
      json_extract(receipt,'$.validUntil') AS validUntil FROM coverage WHERE script=?`, script).toArray()[0] ?? null;
  }
  status(script) {
    const rows = script === undefined ? this.sql.exec('SELECT * FROM coverage ORDER BY script') :
      this.sql.exec('SELECT * FROM coverage WHERE script=?', script);
    return rows.toArray().map(row => ({...JSON.parse(row.entry), lastListedAt: row.last_listed,
      checkedAt: row.checked, lastDelivery: row.receipt ? JSON.parse(row.receipt) : null}));
  }
  reserveModel(now, window, limit) {
    this.sql.exec('DELETE FROM model_slots WHERE at<=?', now - window);
    const result = this.sql.exec('INSERT INTO model_slots(at) SELECT ? WHERE (SELECT COUNT(*) FROM model_slots) < ?', now, limit);
    return result.rowsWritten === 1;
  }
}
