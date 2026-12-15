import {gap} from '../edge/delivery.mjs';

// The runtime never publishes a continuous observation across a known write
// gap. Classification is armed in the detector's existing reservation write,
// so even total storage loss followed by eviction leaves durable evidence.
export class UsageCoverage {
  constructor(storage, receipts, scope) {
    this.storage = storage;
    this.receipts = receipts;
    this.scope = scope;
    this.activeModels = 0;
    this.lost = false;
    this.unsettledFinishes = 0;
    this.retryAt = 0;
    const prior = receipts.get('usageCoverage');
    const unsettled = storage.sql.exec('SELECT usageUnsettled FROM identity').toArray()[0]?.usageUnsettled;
    if (prior?.scope === scope && !receipts.get('usageLost') && !unsettled) {
      this.state = prior;
    } else {
      const changed = prior?.scope !== scope;
      this.restart(changed, changed ? Date.now() : prior.floor, true);
    }
  }
  restart(changed, floor, opening = false) {
    const now = Date.now();
    const since = !changed && now % 3_600_000 === 0 ? now + 1 : now;
    const state = {scope: this.scope, epoch: crypto.randomUUID(), floor, since};
    this.storage.transactionSync(() => {
      const sql = this.storage.sql;
      sql.exec('DELETE FROM usage_hours');
      if (changed) {
        sql.exec('DELETE FROM usage_edge_seen');
        sql.exec("DELETE FROM runtime_receipts WHERE key IN ('usageSince','usageAnalyticsEnd')");
      }
      if (opening) sql.exec('UPDATE identity SET usageUnsettled=0');
      else if (this.unsettledFinishes) sql.exec('UPDATE identity SET usageUnsettled=MAX(0,usageUnsettled-?)', this.unsettledFinishes);
      sql.exec("DELETE FROM runtime_receipts WHERE key='usageLost'");
      this.receipts.set('usageCoverage', state);
    });
    this.state = state;
    this.unsettledFinishes = 0;
    this.lost = false;
  }
  fail(signal) {
    gap(signal);
    if (this.lost) return;
    this.lost = true;
    // An independent receipt also survives rollup schema or statement errors.
    // The durable classification reservation covers a fully unwritable store.
    try { this.receipts.set('usageLost', true); } catch {}
  }
  ready(now = Date.now()) {
    if (!this.lost) return true;
    if (this.activeModels || now < this.retryAt) return false;
    this.retryAt = now + 5000;
    try {
      if (this.receipts.get('usageCoverage')?.epoch !== this.state.epoch) return false;
      this.restart(false, this.state.floor);
      return true;
    } catch {
      return false;
    }
  }
  readable(now) {
    if (!this.ready(now) || now < this.state.since) return false;
    const saved = this.receipts.get('usageCoverage');
    if (saved?.epoch !== this.state.epoch) return false;
    if (this.receipts.get('usageLost')) this.lost = true;
    return !this.lost;
  }
  owns(epoch) {
    if (this.lost || epoch !== this.state.epoch) return false;
    try {
      return this.receipts.get('usageCoverage')?.epoch === epoch;
    } catch {
      this.fail('usage-scope');
      return false;
    }
  }
}
