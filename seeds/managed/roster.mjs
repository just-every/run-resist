import {createHash} from 'node:crypto';
import {requireInput} from '../activation/state.mjs';
import {uuid} from '../receipts/input.mjs';
import {connection, maxTargets} from './scope.mjs';

export const conflict = 'The stored roster or reviewed scope changed. Stop and review the complete approved roster with a fresh preview. Do not retry automatically.';

// Even an empty -> enrolled -> empty sequence must invalidate the first
// review. The Worker treats a cleared connection as inactive in both formats.
export function retired(epoch = crypto.randomUUID()) {
  return JSON.stringify({authority:null,managed:null,epoch});
}

export async function stored(raw,business) {
  if (raw === null) return null;
  const prior = JSON.parse(raw);
  if (prior?.managed === null) {
    requireInput(raw === await connection(null) || uuid(prior.epoch) && raw === retired(prior.epoch),conflict);
    return null;
  }
  const targets = prior?.managed?.targets;
  requireInput(prior?.managed?.business?.id === business.id && Array.isArray(targets) && targets.length &&
    targets.length <= maxTargets && members(targets).size === targets.length && await connection(prior.managed) === raw,conflict);
  return prior.managed;
}

function members(targets) {
  return new Set(targets.map(({seed,script}) => seed+'='+script));
}

function previous(row) {
  return members(JSON.parse(row.connection)?.managed?.targets ?? []);
}

// Bind this private comparison to the reviewed proposal as well as the exact
// stored snapshot. A sample arriving between calls does not change the roster.
// This is never a credential. Each call independently establishes authority.
export function review(ctx,dashboard,targets,row,state,prior = previous(row)) {
  const {issuer,accountId,business,agent,grant} = ctx.authority;
  const revision = createHash('sha256').update(JSON.stringify([
    'resist/managed-roster/v1',issuer,accountId,business,agent,grant,dashboard.database,dashboard.target,
    ctx.disconnect,targets,row.owner_id,row.stopped,row.local_paused,row.document,row.envelope,row.connection,state,
  ])).digest('hex');
  return {state,revision,sameMembers:prior.size === targets.length && prior.isSubsetOf(members(targets)),
    retired:state === 'empty' && row.connection !== null};
}

export function checkReview(ctx,dashboard,targets,row,state) {
  if (!ctx.apply) return;
  const prior = previous(row);
  const roster = review(ctx,dashboard,targets,row,state,prior);
  if (ctx.ifRoster !== undefined) requireInput(ctx.ifRoster === roster.revision,conflict);
  else if (!ctx.disconnect) {
    // Only first setup and renewal of a live exact match are safe by default.
    requireInput(row.connection === null || roster.state === 'match',
      'Review the existing or retired enrollment and complete approved roster. Use --if-roster only after confirming the change.');
  }
  if (ctx.disconnect) return;
  if (ctx.priorMembers.length || !prior.isSubsetOf(members(targets))) {
    requireInput(prior.size === ctx.priorMembers.length && prior.isSubsetOf(new Set(ctx.priorMembers)),
      'Stop. Verify the full previously approved roster and confirm every prior seed and script with --prior-member.');
  }
}
