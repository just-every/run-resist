import {isDeepStrictEqual} from 'node:util';
import {generations} from '../../scripts/seeds/site/release/generations.mjs';
import {currentPair, managedQuery} from '../activation/runtime.mjs';
import {requireInput, step} from '../activation/state.mjs';
import {readIntegrity} from '../site/collector/integrity.mjs';
import {authorize} from './business.mjs';
import {provider, serving} from './provider.mjs';
import {connection, identity, lifetime, managedRuntime, watchScope} from './scope.mjs';

const inactive = 'Refresh the verified owner, installation and signed Business policy. Paused or expired authority cannot enroll apps.';
const conflict = 'The dashboard has a different connection or changed during enrollment. Check its current scope before retrying.';
const pending = 'Dashboard update unconfirmed. Verify the current owner deployment and D1 readback before repeating.';
// If the next daily run could be the last chance to renew, allow six hours
// for scheduling drift. Immediate repeats still avoid a write.
const renewWithin = 30 * 60 * 60 * 1000;

async function proposal(ctx, env, row, targets) {
  const auth = ctx.authority;
  const prior = row.connection && JSON.parse(row.connection);
  const existing = prior?.managed;
  requireInput(!row.connection || Object.hasOwn(prior,'managed') && await connection(existing) === row.connection &&
    (!existing || existing.business.id === auth.business.id),conflict);
  if (ctx.disconnect) {
    return {action:existing ? 'disconnected' : 'unchanged',raw:existing ? await connection(null) : row.connection};
  }
  const business = {...auth.business,agent:auth.agent,grant:auth.grant};
  requireInput(currentPair(row,env,business) &&
    isDeepStrictEqual(JSON.parse(row.envelope).document,auth.document),inactive);
  const scope = {business,identity:await identity(env,row),targets};
  const issued = Date.now();
  const same = existing && isDeepStrictEqual(scope,{business:existing.business,identity:existing.identity,targets:existing.targets}) &&
    await watchScope(env,row,row.connection);
  if (same && existing.expires - issued > renewWithin) return {action:'unchanged',raw:row.connection};
  const raw = await connection({...scope,epoch:same ? existing.epoch : crypto.randomUUID(),issued,expires:issued+lifetime});
  requireInput(await watchScope(env,row,raw),inactive);
  return {action:same ? 'renewed' : 'enrolled',raw};
}

async function observation(env,query,read,confirmed,proposal) {
  const {managed,authority} = JSON.parse(proposal);
  requireInput(currentPair(confirmed,env,managed.business) && await watchScope(env,confirmed,proposal),inactive);
  // A verified proposal may describe different apps than the installed list.
  // Never read the preceding roster's sample, even if it is still fresh.
  if (!confirmed.connection || JSON.parse(confirmed.connection).authority !== authority)
    return {status:'not_enrolled',checkedAt:null,validUntil:null,targets:[]};
  const current = async () => {
    const row = await read();
    requireInput(row.connection === confirmed.connection && currentPair(row,env,managed.business),inactive);
    const scope = await watchScope(env,row,row.connection);
    requireInput(scope,inactive);
    return scope;
  };
  // Use exactly the owner's release-fenced query and freshness projection,
  // with just its read method bound to the verified dashboard database.
  const DB = {prepare(sql) {
    requireInput(sql.startsWith('SELECT '),pending);
    return {bind:(...params) => ({all:async () => ({results:await query(sql,params)})})};
  }};
  const {status,checkedAt,validUntil,targets} = await readIntegrity({...env,DB,[managedRuntime]:{read:current}});
  if (status === 'waiting') await current();
  requireInput(['waiting','current','stale'].includes(status),inactive);
  return {status,checkedAt,validUntil,targets};
}

export async function enroll(ctx) {
  const auth = await authorize(ctx);
  const api = provider(auth);
  const paths = [ctx.dashboard,...ctx.targets.map(t => t.path)];
  const releases = [];
  for (const [i,app] of auth.installed.entries()) releases.push(await serving(api,auth,app,paths[i]));
  const [dashboard,...apps] = releases;
  const {operation,revision} = generations.at(-1);
  const env = {...dashboard.vars,OWNER_EMAIL:auth.ownerEmail,SITE_RELEASE:operation,SITE_REVISION:revision,
    RER_VERSION:{id:dashboard.target.versionId},SCOPE_MODE:'bindings'};
  const query = (sql,params) => api.query(dashboard.database,sql,params);
  const inputs = [operation,revision,auth.ownerEmail];
  const read = async () => {
    const [row] = await query(managedQuery,inputs);
    requireInput(row && row.owner_id,pending);
    return row;
  };
  const row = await step(pending,read);
  const {action,raw} = await step(inactive,() => proposal(ctx,env,row,apps.map(app => app.target)));
  await authorize(ctx);
  requireInput((await Promise.all(releases.map(r => r.check()))).every(Boolean),conflict);
  if (ctx.apply && raw !== row.connection) {
    await step(pending,async () => {
      // Recheck the exact owner, release, policy and prior connection in the
      // same statement as the write. No sibling database is ever queried.
      const conditions = ctx.disconnect ? '' : ` AND stopped=0 AND local_paused=0 AND document=? AND envelope=?
        AND json_extract(envelope,'$.exp') > unixepoch()`;
      const changed = await query(`INSERT INTO resist_activation(singleton,connection)
        SELECT 1,? FROM (${managedQuery}) WHERE COALESCE(connection,'')=? AND owner_id=?${conditions}
        ON CONFLICT(singleton) DO UPDATE SET connection=excluded.connection RETURNING singleton`,
      [raw,...inputs,row.connection ?? '',row.owner_id,...(ctx.disconnect ? [] : [row.document,row.envelope])]);
      requireInput(changed.length === 1 && changed[0].singleton === 1,conflict);
    });
  }
  const confirmed = await step(pending,read);
  requireInput(confirmed.connection === (ctx.apply ? raw : row.connection),conflict);
  const result = ctx.disconnect ? null : await step(pending,() => observation(env,query,read,confirmed,raw));
  return {action:ctx.apply ? action : 'verified',changed:ctx.apply && raw !== row.connection,
    targets:apps.length,expiresAt:ctx.apply && result ? JSON.parse(raw).managed.expires : null,observation:result};
}
