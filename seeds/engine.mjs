import {database, expire, health, invalidate, limits, status, sweep, timestamp} from './engine/storage.mjs';
import {admit, record} from './engine/edge.mjs';
import {observe} from './engine/aggregate.mjs';
import {decide} from './engine/response.mjs';
import {hasDeploymentPins, validDeploymentPins} from './runtime/authority-shape.mjs';

// The Worker supplies target from immutable enrollment and obtains now from its own clock.
// All reads, decisions and receipts for one operation share one synchronous transaction.
export class Engine {
  constructor(storage, defender = null) {
    this.storage = storage;
    this.db = database(storage);
    this.defender = defender;
  }

  run({now, target}, work, {currentOnly = false, pendingId} = {}) {
    if (!timestamp(now)) throw new TypeError('Invalid ledger clock');
    return this.storage.transactionSync(() => {
      const db = this.db;
      const hosts = JSON.stringify([...target.hosts].sort());
      const pinned = validDeploymentPins(target);
      const missingGrant = !pinned && (target.mode === 'enforce' || hasDeploymentPins(target));
      const activeVersion = pinned ? target.activeVersion : null;
      const deploymentId = pinned ? target.deploymentId : null;
      let state = db.one('SELECT * FROM identity');
      // A completion from a superseded enrollment must never rebind the ledger.
      if (currentOnly && !state) return {applied: false, superseded: true};
      if (!state) {
        db.run(
          'INSERT INTO identity(id,script,revision,mode,hosts,floor,activeVersion,deploymentId,defender) VALUES(1,?,?,?,?,?,?,?,?)',
          target.script,
          target.revision,
          target.mode,
          hosts,
          now,
          activeVersion,
          deploymentId,
          this.defender,
        );
        state = db.one('SELECT * FROM identity');
      }
      if (state.script !== target.script) throw new Error('Ledger identity mismatch');
      // The previous engine stored the target fields below. Adopt its defender
      // binding on migration while preserving any matching, still-valid holds.
      if (state.defender === null && this.defender !== null && !currentOnly) {
        db.run('UPDATE identity SET defender=?', this.defender);
        state.defender = this.defender;
      }
      const changed =
        state.defender !== this.defender ||
        state.revision !== target.revision ||
        state.mode !== target.mode ||
        state.hosts !== hosts ||
        state.activeVersion !== activeVersion ||
        state.deploymentId !== deploymentId;
      if (changed && currentOnly) return {applied: false, superseded: true};
      if (changed || (state.validUntil && (missingGrant || state.validUntil <= now))) {
        invalidate(db, now, changed || missingGrant ? 'drift' : 'expired');
        if (changed) {
          db.run('DELETE FROM windows');
          db.run('UPDATE identity SET edgeAt=NULL,tailAt=NULL,periodicAt=NULL');
        }
        db.run(
          'UPDATE identity SET revision=?,mode=?,hosts=?,activeVersion=?,deploymentId=?,defender=?',
          target.revision,
          target.mode,
          hosts,
          activeVersion,
          deploymentId,
          this.defender,
        );
        state = db.one('SELECT * FROM identity');
      }
      sweep(db, state, now);
      if (pendingId !== undefined && !db.one("SELECT 1 FROM alerts WHERE id=? AND model='pending'", pendingId)) {
        return {applied: false, superseded: true};
      }
      return work(db, state);
    });
  }

  sync(input) {
    const {now, valid, until} = input;
    return this.run(input, (db, state) => {
      const generation =
        (state.activeVersion && state.deploymentId) || (state.mode === 'observe' && !hasDeploymentPins(input.target));
      if (generation && valid === true && timestamp(until) && until > now && until <= now + limits.inventory) {
        if (!state.validUntil) invalidate(db, now, 'resynced');
        // Never continue enforcement past a shortened inventory grant.
        db.run("UPDATE actions SET expires=MIN(expires,?) WHERE receipt='active'", until);
        db.run('UPDATE identity SET validUntil=?', until);
      } else {
        invalidate(db, now, 'drift');
      }
      return status(db, now);
    });
  }

  admit(input) {
    return this.run(input, (db, state) => admit(db, state, input));
  }
  record(input) {
    return this.run(input, (db, state) => record(db, state, input));
  }
  observe(input) {
    return this.run(input, (db, state) => observe(db, state, input));
  }
  current(input) {
    return this.run(input, () => true, {currentOnly: true}) === true;
  }
  pending(input) {
    if (typeof input.packet?.id !== 'string') return false;
    return this.run(input, () => true, {currentOnly: true, pendingId: input.packet.id}) === true;
  }
  decide(input) {
    if (typeof input.packet?.id !== 'string') return {applied: false};
    return this.run(input, (db, state) => decide(db, state, input.now, input.packet, input.decision),
      {currentOnly: true, pendingId: input.packet.id});
  }
  health(input) {
    return this.run(input, (_db, state) => health(state));
  }
  status(input) {
    return this.run(input, (db) => status(db, input.now));
  }

  control(input) {
    const {now, operation, actionId} = input;
    return this.run(input, (db, state) => {
      expire(db, now);
      if (operation === 'pause' || operation === 'resume') {
        const pause = Number(operation === 'pause');
        if (pause !== state.paused) {
          invalidate(db, now, operation === 'pause' ? 'paused' : 'resumed');
          // Keep the exact inventory deadline across a manual stop, but require a new streak.
          db.run('UPDATE identity SET paused=?,validUntil=?', pause, state.validUntil);
        }
      } else if (operation === 'release') {
        if (typeof actionId !== 'string') throw new TypeError('Missing action ID');
        db.run("UPDATE actions SET receipt='released',ended=? WHERE id=? AND receipt='active'", now, actionId);
      } else throw new TypeError('Unknown control');
      return status(db, now);
    });
  }
}
