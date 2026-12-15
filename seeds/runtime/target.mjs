import {AlertPublisher} from '../alerts.mjs';
import {Engine} from '../engine.mjs';
import {admit} from '../engine/edge.mjs';
import {enabled} from '../engine/response.mjs';
import {assess} from '../model.mjs';
import {readDeployment} from '../inventory.mjs';
import {enrollmentIdentity, hasDeploymentPins, validDeploymentPins} from './authority-shape.mjs';
import {enrollmentFingerprint, ledgerStub, policy} from './policy.mjs';
import {OutgoingReceipts} from './outgoing.mjs';
import {Receipts} from './receipts.mjs';
import {RuntimeUsage} from './usage.mjs';
import {deadline, GRANT_LIFETIME} from './timing.mjs';

function publish(alert) {
  if (alert) console.warn({event: 'resist.alert', id: alert.id, kind: alert.kind, at: alert.at});
}

export class TargetLedger {
  constructor(ctx, env, target) {
    this.ctx = ctx;
    this.env = env;
    this.target = target;
    this.hosts = [...target.hosts].sort();
    this.receipts = new Receipts(ctx.storage.sql);
    const config = policy();
    const binding = enrollmentIdentity(config, target);
    this.engine = new Engine(ctx.storage, JSON.stringify([config.accountId, config.service, config.adminHost]));
    this.usage = ctx.storage.transactionSync(() => {
      this.engine.health(this.args());
      return RuntimeUsage.open(ctx.storage, this.receipts, binding);
    });
    this.engine.db.usage = this.usage;
    this.publisher = new AlertPublisher(ctx.storage, target.script,
      (script, rows) => ledgerStub(env).appendAlerts(script, rows));
    this.outgoing = new OutgoingReceipts(ctx.storage, this.receipts, this.publisher, this.usage);
  }
  flush() {
    this.ctx.waitUntil(this.publisher.flush().catch(() => {
      console.warn({event: 'resist.alert_delivery_gap', at: Date.now()});
    }));
  }
  args(data = {}) {
    return {...data, target: this.target, now: Date.now()};
  }
  async verifyServing(job) {
    const checkedAt = Date.now();
    if (!job.valid || job.until <= checkedAt) return {state: 'inventory-unverified', checkedAt};
    if (this.target.mode === 'observe' && !hasDeploymentPins(this.target)) return {state: 'observe-only', checkedAt};
    if (!validDeploymentPins(this.target)) return {state: 'pins-missing', checkedAt};
    try {
      const signal = AbortSignal.timeout(3000);
      const current = await readDeployment({accountId: policy().accountId, script: this.target.script,
        token: this.env.INVENTORY_TOKEN, fetcher: (input, options) => fetch(input, {...options, signal})});
      const matched = current.activeVersion === this.target.activeVersion && current.deploymentId === this.target.deploymentId;
      return {state: matched ? 'matched' : 'deployment-drift', checkedAt, ...current};
    } catch {
      return {state: 'deployment-unavailable', checkedAt};
    }
  }
  async applyCheck(generation, job) {
    if (!Number.isSafeInteger(generation) || generation > Date.now() + 1000 ||
        job.script !== this.target.script || job.revision !== this.target.revision ||
        job.deploymentId !== this.target.deploymentId || job.activeVersion !== this.target.activeVersion ||
        job.mode !== this.target.mode || JSON.stringify(job.hosts) !== JSON.stringify(this.target.hosts)) {
      throw new Error('Stale enrollment');
    }
    const last = this.receipts.get('generation');
    if (last !== null && generation <= last) return this.summary();
    const incoming = this.receipts.get('incoming');
    if (incoming > generation) return this.summary();
    this.receipts.set('incoming', generation);
    const serving = await this.verifyServing(job);
    serving.enrollmentFingerprint = await enrollmentFingerprint(policy(), this.target);
    if (!this.engine.current(this.args())) throw new Error('Stale enrollment');
    if (generation !== this.receipts.get('incoming') || generation <= (this.receipts.get('generation') ?? 0)) return this.summary();
    let signal;
    this.ctx.storage.transactionSync(() => {
      const now = Date.now();
      this.receipts.resetAdmissions();
      this.receipts.set('serving', serving);
      const valid = (serving.state === 'observe-only' || serving.state === 'matched') && job.valid === true && Number.isSafeInteger(job.until) && job.until > now;
      this.engine.sync(this.args({valid, until: valid ? Math.min(job.until, now + GRANT_LIFETIME) : 0}));
      if (job.metrics) {
        const {start, end, requests, errors, latestMinute, sampled} = job.metrics;
        signal = this.engine.observe(this.args({source: 'periodic', start, end, requests, errors, denials: 0,
          eventId: crypto.randomUUID()}));
        this.receipts.seen('periodic', now, {start, end, requests, errors, latestMinute, sampled});
      }
      this.receipts.set('generation', generation);
    });
    this.signal(signal);
    return this.summary();
  }
  admit(data) {
    const slot = this.hosts.indexOf(data.host);
    if (slot < 0 || typeof data.key !== 'string' || !/^[a-f0-9]{64}$/.test(data.key)) {
      return {limited: false};
    }
    const input = this.args(data);
    const result = this.engine.run(input, (db, state) => {
      const decision = admit(db, state, input);
      this.usage?.add(input.now, {guardChecks: 1, limitedRequests: Number(decision.limited)});
      if (enabled(state, input.now)) this.receipts.admitted(slot, input.now, state.validUntil);
      return decision;
    });
    this.flush();
    return result;
  }
  repairGrant({host, key}) {
    if (!this.target.hosts.includes(host) || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) {
      return {canRepair: false};
    }
    const now = Date.now();
    const status = this.engine.health({target: this.target, now});
    this.flush();
    if (status.paused || status.mode !== 'enforce' || status.validUntil <= now) return {canRepair: false};
    return {canRepair: true, repairUntil: Math.min(status.validUntil, now + 5000)};
  }
  record(data) {
    if (!this.target.hosts.includes(data.host)) throw new Error('Unenrolled host');
    const input = this.args(data);
    const result = this.engine.record(input);
    this.usage?.edge(data, input.now);
    if (data.incident) this.outgoing.accept(data, Date.now());
    this.receipts.seen('edge', Date.now());
    this.signal(result);
  }
  observeTail(data) {
    if (data.source !== 'tail') throw new Error('Invalid source');
    const result = this.engine.observe(this.args(data));
    this.receipts.seen('tail', Date.now());
    this.signal(result);
  }
  signal(result) {
    this.usage?.recover();
    this.flush();
    if (result?.alert?.model === 'budget') this.usage?.add(result.alert.at, {budgetSkips: 1});
    publish(result?.alert);
    if (result?.packet) this.ctx.waitUntil(this.classify(result.packet).catch(() => {
      console.warn({event: 'resist.model_delivery_gap', at: Date.now()});
    }));
  }
  async classify(packet) {
    let decision = null;
    let state = 'unavailable';
    const meter = this.usage?.inference();
    try {
      const reserved = this.env.AI && await deadline(ledgerStub(this.env).reserveModel(), 1_500);
      if (reserved && this.engine.pending(this.args({packet}))) {
        decision = await deadline(assess(this.env.AI, packet, meter), 8_000);
        state = 'received';
      } else if (!reserved && this.env.AI) {
        state = 'budget-exhausted';
      }
    } catch {
      state = 'unavailable';
    }
    const input = this.args({packet, decision});
    let effect;
    try {
      effect = this.engine.decide(input);
    } finally {
      meter?.finished(input.now, state, decision, effect?.alert?.model);
    }
    if (effect.superseded) return;
    this.receipts.set('model', {at: Date.now(), state, applied: effect.applied === true});
    publish(effect.alert);
    this.flush();
  }
  status(includeUsage = true) {
    const status = this.engine.status(this.args());
    this.flush();
    const admission = status.mode === 'enforce' && !status.paused && status.validUntil > Date.now() ?
      this.receipts.admissions(status.validUntil, this.hosts) : null;
    return {...status, ...(includeUsage ? {usage: this.usage?.read() ?? null} : {}),
      generation: this.receipts.get('generation'), admission, serving: this.receipts.get('serving'), sources: this.receipts.sources(), outgoing: this.receipts.get('outgoing')};
  }
  summary() {
    const status = this.status(false);
    return {generation: status.generation, paused: status.paused, validUntil: status.validUntil, active: status.active.length,
      alerts: status.alerts.length, sources: status.sources, serving: status.serving, detector: status.detector};
  }
  async control(data) {
    if (data.operation === 'resume' && data.expectedEnrollment !== await enrollmentFingerprint(policy(), this.target)) {
      return {error: 'enrollment-mismatch'};
    }
    this.ctx.storage.transactionSync(() => {
      this.engine.control(this.args(data));
      if (data.operation === 'pause') this.receipts.resetAdmissions();
    });
    return this.status();
  }
}
