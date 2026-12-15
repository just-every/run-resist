import {DurableObject} from 'cloudflare:workers';
import {ManagerJournal} from './alerts/manager.mjs';
import {DeliveryWindow} from './edge/https-replay.mjs';
import {Account} from './runtime/account.mjs';
import {TargetLedger} from './runtime/target.mjs';
import {objectName, policy} from './runtime/policy.mjs';

export class Ledger extends DurableObject {
  #deliveries;
  #account;
  #target;
  #manager;

  #requireIdentity(script) {
    const intended = this.env.LEDGER.idFromName(objectName(script));
    if (!this.ctx.id.equals(intended)) throw new Error('Ledger identity mismatch');
  }
  #controller() {
    this.#requireIdentity();
    return this.#account ??= new Account(this.ctx, this.env);
  }
  #forScript(script) {
    const target = policy().target(script);
    if (!target) throw new Error('Unknown enrollment');
    this.#requireIdentity(script);
    if (!this.#target) {
      this.#target = new TargetLedger(this.ctx, this.env, target);
      if (this.ctx.storage.sql.exec('PRAGMA table_info(manager_binding)').toArray().length) this.#openManager(target);
    }
    return this.#target;
  }
  #openManager(target) {
    const config = policy();
    const binding = JSON.stringify([config.accountId, config.service, config.adminHost, target.script,
      target.revision, target.mode, target.activeVersion, target.deploymentId, [...target.hosts].sort()]);
    return this.#manager ??= new ManagerJournal(this.ctx.storage, binding);
  }
  check(trigger) { return this.#controller().check(trigger); }
  appendAlerts(script, rows) {
    if (!policy().target(script)) throw new Error('Unknown enrollment');
    return this.#controller().feed.append(script, rows);
  }
  readAlerts(query) { return this.#controller().feed.read(query); }
  accountStatus() { return this.#controller().report(); }
  coverage(script) { return this.#controller().lookup(script); }
  managerCoverage(script) { return this.#controller().store.managerCoverage(script); }
  reserveModel() { return this.#controller().reserveModel(); }
  alarm() { return this.#controller().alarm(); }
  async applyCheck(script, generation, job) {
    const result = await this.#forScript(script).applyCheck(generation, job);
    this.#manager?.renew(result.validUntil, Date.now());
    return result;
  }
  managerRead(script, operation, access, after, generation, epoch) {
    const ledger = this.#forScript(script);
    const status = ledger.engine.health(ledger.args());
    const serving = ledger.receipts.get('serving');
    const target = ledger.target;
    if ((target.mode === 'enforce' || target.activeVersion) && (serving?.state !== 'matched' ||
        !Number.isSafeInteger(serving.checkedAt) || serving.checkedAt < generation || serving.checkedAt > Date.now() ||
        serving.activeVersion !== target.activeVersion || serving.deploymentId !== target.deploymentId)) return null;
    const journal = operation === 'open' ? this.#openManager(target) : this.#manager;
    return journal?.access(operation, access, after,
      {...status, script, generation: ledger.receipts.get('generation')}, generation, epoch) ?? null;
  }
  admit(script, data) { return this.#forScript(script).admit(data); }
  repairGrant(script, data) { return this.#forScript(script).repairGrant(data); }
  record(script, data) { return this.#forScript(script).record(data); }
  deliverHttps(script, operation, input, at, nonce) {
    const target = this.#forScript(script);
    if (!['admit', 'repairGrant', 'record'].includes(operation)) throw new Error('Invalid ingress operation');
    const window = this.#deliveries ??= new DeliveryWindow(this.ctx.storage);
    const status = window.claim(at, nonce);
    if (status !== 200) return {status};
    return {status, value: target[operation](input)};
  }
  observeTail(script, data) { return this.#forScript(script).observeTail(data); }
  scriptStatus(script) { return this.#forScript(script).status(); }
  control(script, data) { return this.#forScript(script).control(data); }
}
