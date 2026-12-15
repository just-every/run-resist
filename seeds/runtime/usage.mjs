import {MODEL} from '../model.mjs';
import {gap} from '../edge/delivery.mjs';
import {UsageCoverage} from './usage-coverage.mjs';

const hour = 3_600_000;
const retained = 168;
const replayMs = 120_000;
const replayLimit = 32_768;
const eventId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fields = [
  'guardChecks', 'limitedRequests', 'edgeResponses', 'edgeDenials', 'edgeErrors', 'edgeUncountedDeliveries',
  'tailRequests', 'tailDenials', 'tailErrors', 'analyticsRequests', 'analyticsErrors', 'repairs',
  'modelCalls', 'acceptedDecisions', 'observeDecisions', 'escalateDecisions', 'throttleDecisions',
  'modelFailures', 'budgetSkips', 'unavailableSkips', 'inputTokens', 'outputTokens',
  'inputReceipts', 'outputReceipts', 'totalTokens', 'totalReceipts', 'latencyMs', 'latencySamples', 'detectorDrops',
];
const counters = new Set(fields);
const statements = new Map();
const bucket = at => Math.floor(at / hour) * hour;

function increment(keys) {
  const names = keys.join(',');
  let sql = statements.get(names);
  if (!sql) {
    if (!keys.every(key => counters.has(key))) throw new Error('Unknown usage field');
    sql = `INSERT INTO usage_hours(start,${names}) VALUES(?,${keys.map(() => '?').join(',')})
      ON CONFLICT(start) DO UPDATE SET ${keys.map(key => key + '=' + key + '+excluded.' + key).join(',')}`;
    statements.set(names, sql);
  }
  return sql;
}

// One instance belongs to the enrolled script's SQLite Durable Object. Counters
// from edge, Tail and provider analytics cover overlapping views of traffic.
export class RuntimeUsage {
  static open(storage, receipts, identity) {
    try {
      return new RuntimeUsage(storage, receipts, identity);
    } catch {
      try { receipts.set('usageLost', true); } catch {}
      gap('usage-init');
      return null;
    }
  }
  constructor(storage, receipts, identity) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS usage_hours (start INTEGER PRIMARY KEY,
      ${fields.map(key => key + ' INTEGER NOT NULL DEFAULT 0').join(',')})`);
    this.sql.exec(`CREATE TRIGGER IF NOT EXISTS usage_expire AFTER INSERT ON usage_hours BEGIN
      DELETE FROM usage_hours WHERE start < NEW.start-${(retained - 1) * hour}; END`);
    this.sql.exec('CREATE TABLE IF NOT EXISTS usage_edge_seen (seq INTEGER PRIMARY KEY, event TEXT NOT NULL UNIQUE, received INTEGER NOT NULL)');
    this.sql.exec(`CREATE TRIGGER IF NOT EXISTS usage_edge_rotate AFTER INSERT ON usage_edge_seen
      WHEN NEW.seq > ${replayLimit} BEGIN DELETE FROM usage_edge_seen WHERE seq = NEW.seq-${replayLimit}; END`);
    this.coverage = new UsageCoverage(storage, receipts, JSON.stringify([identity, MODEL]));
    this.lastCleanup = 0;
  }
  recover() {
    this.coverage.ready();
  }
  write(at, values) {
    this.sql.exec(increment(Object.keys(values)), bucket(at), ...Object.values(values));
  }
  add(at, values, observedAt) {
    if (this.coverage.lost || (observedAt !== undefined && observedAt <= this.coverage.state.floor)) return;
    try {
      this.write(at, values);
    } catch {
      this.coverage.fail('usage-rollup');
    }
  }
  inference() {
    const coverage = this.coverage;
    coverage.activeModels++;
    const {epoch} = coverage.state;
    let start;
    return {
      started: () => {
        start = Date.now();
        if (coverage.owns(epoch)) this.add(start, {modelCalls: 1});
      },
      // A deadline may expire before the provider's billable receipt arrives.
      received: tokens => {
        if (coverage.owns(epoch)) this.add(start, tokens);
      },
      finished: (now, state, decision, acceptedAction) => {
        coverage.activeModels--;
        if (!coverage.owns(epoch)) {
          if (coverage.lost && epoch === coverage.state.epoch) coverage.unsettledFinishes++;
          return;
        }
        const values = {};
        if (start === undefined) {
          values[state === 'budget-exhausted' ? 'budgetSkips' : 'unavailableSkips'] = 1;
        } else {
          values.latencyMs = Math.max(0, now - start);
          values.latencySamples = 1;
          if (!decision) values.modelFailures = 1;
          if (['observe', 'escalate', 'throttle'].includes(acceptedAction)) {
            values.acceptedDecisions = 1;
            values[acceptedAction + 'Decisions'] = 1;
          }
        }
        try {
          this.storage.transactionSync(() => {
            this.write(start ?? now, values);
            this.sql.exec('UPDATE identity SET usageUnsettled=MAX(0,usageUnsettled-1)');
          });
        } catch {
          coverage.unsettledFinishes++;
          coverage.fail('usage-model');
        }
      },
    };
  }
  observe({source, now, start, end, requests, errors, denials}) {
    if (this.coverage.lost || start <= this.coverage.state.floor) return;
    if (source === 'tail') {
      this.add(now, {tailRequests: requests, tailDenials: denials, tailErrors: errors});
      return;
    }
    try {
      this.storage.transactionSync(() => {
        const fresh = this.sql.exec(`INSERT INTO runtime_receipts(key,value) VALUES('usageAnalyticsEnd',?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(value AS INTEGER)<=? RETURNING key`,
          String(end), start).toArray();
        if (fresh.length) this.write(now, {analyticsRequests: requests, analyticsErrors: errors});
      });
    } catch {
      this.coverage.fail('usage-analytics');
    }
  }
  edge(data, now) {
    if (this.coverage.lost || !Number.isSafeInteger(data.at) || data.at <= this.coverage.state.floor ||
        data.at < now - replayMs || data.at > now ||
        typeof data.eventId !== 'string' || data.eventId.length !== 36 || !eventId.test(data.eventId) ||
        !Number.isInteger(data.status) || data.status < 100 || data.status > 599) return;
    try {
      this.storage.transactionSync(() => {
        // The two rowid lookups are indexed. Refuse excess deliveries rather
        // than evicting a still-replayable event or scanning the journal.
        const accepted = this.sql.exec(`INSERT INTO usage_edge_seen(event,received)
          SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM usage_edge_seen
            WHERE seq=(SELECT MAX(seq) FROM usage_edge_seen)-? AND received>=?)
          ON CONFLICT(event) DO NOTHING RETURNING seq`, data.eventId, now, replayLimit - 1, now - replayMs).toArray();
        if (!accepted.length) {
          if (!this.sql.exec('SELECT 1 FROM usage_edge_seen WHERE event=?', data.eventId).toArray().length) {
            this.write(now, {edgeUncountedDeliveries: 1});
          }
          return;
        }
        this.write(now, {edgeResponses: 1, edgeDenials: Number([401, 403, 429].includes(data.status)),
          edgeErrors: Number(data.status >= 500)});
      });
    } catch {
      this.coverage.fail('usage-edge');
    }
  }
  read(asOf = Date.now()) {
    try {
      if (!this.coverage.readable(asOf)) return null;
      const end = bucket(asOf);
      if (asOf - this.lastCleanup >= replayMs) {
        // Bound cleanup work on the same ledger that serves guarded admissions.
        const first = this.sql.exec('SELECT seq,received FROM usage_edge_seen ORDER BY seq LIMIT 1').toArray()[0];
        if (first && first.received < asOf - replayMs) {
          this.sql.exec('DELETE FROM usage_edge_seen WHERE seq BETWEEN ? AND ? AND received<?',
            first.seq, first.seq + 1023, asOf - replayMs);
        }
        this.sql.exec('DELETE FROM usage_hours WHERE start<?', end - (retained - 1) * hour);
        this.lastCleanup = asOf;
      }
      const buckets = this.sql.exec(`SELECT start,${fields.join(',')} FROM usage_hours
        WHERE start BETWEEN ? AND ? ORDER BY start`, end - (retained - 1) * hour, end).toArray();
      return {version: 1, scope: 'enrollment', model: MODEL, since: this.coverage.state.since, asOf, bucketMs: hour, buckets};
    } catch {
      gap('usage-read');
      return null;
    }
  }
}
