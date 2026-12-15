import { project } from './project.mjs';

// These SQL projections run in the Engine transaction. Subject keys, hostnames,
// request details and the full model packet never enter either delivery journal.
const alertFields = `'type','alert','id',NEW.id,'at',NEW.at,'kind',NEW.kind,'source',NEW.source,
  'model',NEW.model,'reason',NEW.reason,'actionId',NEW.actionId,
  'requests',json_extract(NEW.packet,'$.requests'),'denials',json_extract(NEW.packet,'$.denials'),
  'errors',json_extract(NEW.packet,'$.errors'),'spanMs',json_extract(NEW.packet,'$.spanMs')`;
const actionFields = `'type','action','id',NEW.id,'alertId',NEW.alertId,'at',COALESCE(NEW.ended,NEW.at),
  'started',NEW.at,'expires',NEW.expires,'receipt',NEW.receipt,'origin',NEW.origin,'limited',NEW.limited`;

const trimOutbox = 'DELETE FROM feed_outbox WHERE seq <= (SELECT max(seq)-256 FROM feed_outbox)';

function capture(sql, name, on, fields) {
  sql.exec(`CREATE TRIGGER IF NOT EXISTS feed_${name} AFTER ${on} BEGIN
    INSERT INTO feed_outbox(event) VALUES(json_object(${fields}));
    ${trimOutbox};
  END`);
}

export class AlertPublisher {
  constructor(storage, script, send) {
    this.storage = storage;
    this.sql = storage.sql;
    this.script = script;
    this.send = send;
    this.retryAt = 0;
    storage.transactionSync(() => {
      this.sql.exec(
        'CREATE TABLE IF NOT EXISTS feed_outbox(seq INTEGER PRIMARY KEY AUTOINCREMENT,event TEXT NOT NULL)',
      );
      capture(this.sql, 'alert_created', 'INSERT ON alerts', alertFields);
      capture(
        this.sql,
        'alert_updated',
        'UPDATE OF model,reason ON alerts WHEN NEW.model IS NOT OLD.model OR NEW.reason IS NOT OLD.reason',
        alertFields,
      );
      capture(this.sql, 'action_created', 'INSERT ON actions', actionFields);
      capture(
        this.sql,
        'action_updated',
        'UPDATE OF receipt,expires ON actions WHEN NEW.receipt IS NOT OLD.receipt OR NEW.expires IS NOT OLD.expires',
        actionFields,
      );
    });
  }

  repair({ id, at, outcome, count }) {
    const receipt = project({ type: 'repair', kind: 'shared-cache-cookie', id, at, outcome, count });
    this.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO feed_outbox(event) VALUES(?)', JSON.stringify(receipt));
      this.sql.exec(trimOutbox);
    });
  }

  async flush() {
    if (this.sending) return this.sending;
    if (Date.now() < this.retryAt) return;
    const rows = this.batch();
    if (!rows.length) return;
    this.sending = this.drain(rows).catch((error) => {
      this.retryAt = Date.now() + 5_000;
      throw error;
    }).finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  batch() {
    return this.sql.exec('SELECT seq,event FROM feed_outbox ORDER BY seq LIMIT 32').toArray();
  }

  async drain(rows) {
    // Bound one invocation's RPC budget. The next ledger operation or scheduled
    // check continues a full backlog, including after process interruption.
    for (let batch = 0; rows.length && batch < 8; batch++) {
      const through = rows.at(-1).seq;
      const ack = await this.send(
        this.script,
        rows.map(({ seq, event }) => ({ seq, event: JSON.parse(event) })),
      );
      if (ack !== through) throw new Error('Invalid alert delivery acknowledgement');
      this.sql.exec('DELETE FROM feed_outbox WHERE seq<=?', through);
      rows = this.batch();
    }
  }
}
