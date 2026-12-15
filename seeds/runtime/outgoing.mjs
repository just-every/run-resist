import {TICK} from './timing.mjs';

const outcomes = new Map([['shared-cookie-observed', 'observed'], ['shared-cookie-repaired', 'repaired']]);
const eventId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// Only implicated outgoing responses enter this journal. It contains counts,
// timestamps and opaque delivery IDs. An absent incident is a zero-write path.
export class OutgoingReceipts {
  constructor(storage, receipts, publisher, usage) {
    this.storage = storage;
    this.receipts = receipts;
    this.publisher = publisher;
    this.usage = usage;
    storage.sql.exec('CREATE TABLE IF NOT EXISTS outgoing_seen (id TEXT PRIMARY KEY, at INTEGER NOT NULL)');
    storage.sql.exec('CREATE INDEX IF NOT EXISTS outgoing_seen_time ON outgoing_seen(at)');
  }
  accept(data, now) {
    const outcome = outcomes.get(data.incident);
    if (!outcome || !eventId.test(data.eventId) || !Number.isSafeInteger(data.at) ||
        data.at > now || data.at < now - 120_000) return;
    this.storage.transactionSync(() => {
      const sql = this.storage.sql;
      sql.exec('DELETE FROM outgoing_seen WHERE at<?', now - 120_000);
      if (sql.exec('SELECT 1 FROM outgoing_seen WHERE id=?', data.eventId).toArray().length) return;
      const receipt = this.receipts.get('outgoing') ?? {id: crypto.randomUUID(), scope: 'outgoing-response',
        kind: 'shared-cache-cookie', firstAt: now, observed: 0, repaired: 0, uncountedDeliveries: 0, published: {}};
      const added = sql.exec('INSERT INTO outgoing_seen SELECT ?,? WHERE (SELECT count(*) FROM outgoing_seen)<4096',
        data.eventId, now);
      if (added.rowsWritten === 0) {
        receipt.uncountedDeliveries++;
      } else {
        receipt[outcome]++;
        if (outcome === 'repaired') this.usage?.add(now, {repairs: 1}, data.at);
        receipt.lastAt = now;
        receipt.lastOutcome = outcome;
        // Publish first occurrence of each outcome immediately, then one update
        // per outcome per period. Alternating requests cannot flood the feed.
        if (!receipt.published[outcome] || now - receipt.published[outcome] >= TICK) {
          this.publisher.repair({id: receipt.id, at: now, outcome, count: receipt[outcome]});
          receipt.published[outcome] = now;
        }
      }
      this.receipts.set('outgoing', receipt);
    });
  }
}
