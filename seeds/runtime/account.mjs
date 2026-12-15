import {AlertFeed} from '../alerts.mjs';
import {prepareCoverage, servingVerification} from './coverage-watch.mjs';
import {AccountStore} from './account-store.mjs';
import {ledgerStub, policy} from './policy.mjs';
import {reviewPerimeter} from './perimeter.mjs';
import {snapshot} from './snapshot.mjs';
import {deadline, GRANT_LIFETIME, TICK} from './timing.mjs';

const BATCH = 30;
const PARALLEL = 4;

export class Account {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.store = new AccountStore(ctx.storage);
    this.feed = new AlertFeed(ctx.storage);
    this.checking = null;
    this.draining = null;
  }
  check(trigger = 'operator') {
    if (trigger !== 'scheduled' && trigger !== 'operator') throw new Error('Invalid check source');
    this.store.write(trigger, Date.now());
    if (!this.checking) this.checking = this.runCheck().finally(() => { this.checking = null; });
    return this.checking;
  }
  async runCheck() {
    const generation = Math.max(Date.now(), (this.store.read('cycle')?.generation ?? 0) + 1);
    this.store.write('attempt', {at: generation, state: 'reading'});
    try {
      const data = await snapshot(policy(), this.env, generation);
      // Schedule before persisting the work. An interrupted caller leaves a wakeup
      // for every committed batch, including batches too large for one invocation.
      await this.ctx.storage.setAlarm(Date.now() + 1_000);
      this.store.replace(generation, data);
      this.store.write('attempt', {at: generation, state: 'read'});
      await this.drain(6);
      return this.report(false);
    } catch {
      this.store.invalidateManagerEpochs();
      this.store.write('attempt', {at: generation, state: 'failed'});
      console.error({event: 'resist.check_failed', at: Date.now()});
      throw new Error('Check unavailable');
    }
  }
  drain(limit = BATCH) {
    if (!this.draining) this.draining = this.runBatch(limit).finally(() => { this.draining = null; });
    return this.draining;
  }
  async runBatch(limit) {
    await prepareCoverage();
    if (this.store.hasJobs()) {
      // A crash between target commit and receipt can replay the delivery. The
      // target commits its generation atomically with the evidence and the grant.
      await this.ctx.storage.setAlarm(Date.now() + 15_000);
      for (let i = 0; i < limit; i += PARALLEL) {
        // A check can replace all pending work while the previous wave is in flight.
        const rows = this.store.takeJobs(Math.min(PARALLEL, limit - i));
        if (!rows.length) break;
        await Promise.all(rows.map(async row => {
          const at = Date.now();
          try {
            const call = ledgerStub(this.env, row.script).applyCheck(row.script, row.generation, JSON.parse(row.job));
            const result = await deadline(call, 4_000);
            if (result.generation !== row.generation) throw new Error('Unconfirmed check generation');
            this.store.finish(row, {delivered: true, generation: row.generation, at, ...result});
          } catch {
            this.store.finish(row, {delivered: false, generation: row.generation, at, gap: 'ledger-unconfirmed'});
            console.warn({event: 'resist.ledger_gap', at});
          }
        }));
      }
    }
    this.store.complete(this.feed, policy().service);
    if (this.store.hasJobs() || this.store.read('perimeterJob')) await this.ctx.storage.setAlarm(Date.now() + 100);
    // A pre-scheduled alarm with no work is harmless. Deleting it here could
    // erase a concurrent check's newly scheduled wakeup.
  }
  async alarm() {
    if (this.store.hasJobs()) return this.drain();
    const job = this.store.read('perimeterJob');
    if (!job) return;
    await this.ctx.storage.setAlarm(Date.now() + 30_000);
    await prepareCoverage();
    const roster = new Map(this.store.status().map(row => [row.script, row]));
    const verified = [];
    const excluded = new Set();
    for (const binding of job.bindings) {
      const row = roster.get(binding.script);
      const serving = servingVerification(row, row?.lastDelivery, job.generation);
      if (row?.checkedAt !== job.generation || serving !== 'matched') excluded.add(binding.script);
      else verified.push(binding);
    }
    const result = await reviewPerimeter(verified, job.generation, this.env);
    for (const script of excluded) result.scripts.push({script, state: 'unverified'});
    this.store.finishPerimeter(job.generation, result, this.feed);
    if (['partial','unavailable'].includes(result.source.state)) {
      console.warn({event: 'resist.source_gap', source: 'perimeter', state: result.source.state, at: Date.now()});
    }
  }
  async report(includeScripts = true) {
    await prepareCoverage();
    const now = Date.now();
    const attempt = this.store.read('attempt');
    const cycle = this.store.read('cycle');
    const sources = this.store.read('sources');
    const lastScheduledAt = this.store.read('scheduled');
    const schedule = {lastScheduledAt, lastOperatorAt: this.store.read('operator'),
      nextExpectedAt: lastScheduledAt ? lastScheduledAt + TICK : null,
      state: !lastScheduledAt ? 'never-received' : now - lastScheduledAt >= GRANT_LIFETIME ? 'stale' :
        now - lastScheduledAt > TICK + 60_000 ? 'overdue' : 'recent'};
    const scripts = this.store.status();
    const recorded = new Set(scripts.map(row => row.script));
    for (const target of policy().targets) {
      if (!recorded.has(target.script)) scripts.push({script: target.script, enrollment: target.mode,
        verification: 'awaiting-check', inventory: 'unknown', metric: 'unknown', lastDelivery: null});
    }
    const enrolled = scripts.filter(row => row.enrollment !== 'unassigned' || policy().target(row.script));
    const gaps = {
      schedulerUnconfirmed: schedule.state !== 'recent',
      noEnrollment: policy().targets.length === 0,
      unassignedCandidates: scripts.filter(row => row.enrollment === 'unassigned' && row.inventory === 'listed' &&
        ['install','site','demo','candidate'].includes(row.category) && row.script !== policy().service).length,
      unclassifiedScripts: scripts.filter(row => row.enrollment === 'unassigned' && row.inventory === 'listed' &&
        row.category === 'unknown' && row.script !== policy().service).length,
      inventoryUnavailable: sources?.inventory?.state !== 'received',
      periodicUnavailable: enrolled.length > 0 && sources?.periodic?.state !== 'received',
      perimeterPending: sources?.perimeter?.state === 'pending',
      perimeterUnavailable: ['unavailable','partial'].includes(sources?.perimeter?.state),
      perimeterNoVerifiedZones: enrolled.length > 0 && sources?.perimeter?.state === 'no-verified-zones',
      perimeterWithoutRow: sources?.perimeter?.withoutRows ?? 0,
      deploymentUnverified: enrolled.filter(row => row.checkedAt !== cycle?.generation ||
        servingVerification(row, row.lastDelivery, cycle?.generation, now) !== 'matched').length,
      detectorRecentLoss: enrolled.filter(row => row.lastDelivery?.detector?.lastDropAt &&
        now - row.lastDelivery.detector.lastDropAt < GRANT_LIFETIME).length,
      edgeEvidenceMissingOrStale: enrolled.filter(row => row.lastDelivery?.sources?.edge &&
        (!row.lastDelivery?.detector?.edgeAt || now-row.lastDelivery.detector.edgeAt >= GRANT_LIFETIME)).length,
      tailEvidenceMissingOrStale: enrolled.filter(row => row.lastDelivery?.sources?.tail &&
        (!row.lastDelivery?.detector?.tailAt || now-row.lastDelivery.detector.tailAt >= GRANT_LIFETIME)).length,
      awaitingFirstCheck: !cycle,
      staleCheck: !!cycle && now - cycle.generation >= GRANT_LIFETIME,
      attemptFailed: attempt?.state === 'failed',
      verification: enrolled.filter(row => row.verification !== 'matched').length,
      metricsWithoutRow: enrolled.filter(row => row.metric === 'no-row').length,
      ledgerFailures: cycle?.failed ?? 0,
      edgeWithoutReceipt: enrolled.filter(row => !row.lastDelivery?.sources?.edge).length,
      tailWithoutReceipt: enrolled.filter(row => !row.lastDelivery?.sources?.tail).length,
      edgeReceiptStale: enrolled.filter(row => row.lastDelivery?.sources?.edge && now - row.lastDelivery.sources.edge.at >= GRANT_LIFETIME).length,
      tailReceiptStale: enrolled.filter(row => row.lastDelivery?.sources?.tail && now - row.lastDelivery.sources.tail.at >= GRANT_LIFETIME).length,
    };
    const health = !cycle ? 'awaiting-check' : gaps.staleCheck ? 'stale' :
      cycle.state !== 'completed' ? 'delivering' : Object.values(gaps).some(Boolean) ? 'gaps' : 'current';
    return {accountId: policy().accountId, service: policy().service, adminHost: policy().adminHost, at: now, health, schedule, attempt, cycle, sources, gaps, alerts: this.feed.summary(),
      detectorDroppedTotal: enrolled.reduce((n,row) => n + (row.lastDelivery?.detector?.dropped ?? 0), 0),
      ...(includeScripts ? {scripts} : {})};
  }
  lookup(script) {
    return this.store.status(script)[0] ?? null;
  }
  reserveModel() {
    // A persistent account-wide cap complements the engine's per-case budget.
    return this.store.reserveModel(Date.now(), TICK, 24);
  }
}
