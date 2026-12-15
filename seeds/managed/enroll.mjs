import {isDeepStrictEqual} from 'node:util';
import {generations} from '../../scripts/seeds/site/release/generations.mjs';
import {currentPair, managedQuery} from '../activation/runtime.mjs';
import {requireInput, step} from '../activation/state.mjs';
import {readIntegrity} from '../site/collector/integrity.mjs';
import {authorize} from './business.mjs';
import {provider, serving} from './provider.mjs';
import {checkReview, conflict, retired, review, stored} from './roster.mjs';
import {connection, identity, lifetime, managedRuntime, watchScope} from './scope.mjs';

const inactive = 'Refresh the verified owner, installation and signed Business policy. Paused or expired authority cannot enroll apps.';
const pending = 'Dashboard update unconfirmed. Verify the current owner deployment and D1 readback before repeating.';
// If the next daily run could be the last chance to renew, allow six hours
// for scheduling drift. Immediate repeats still avoid a write.
const renewWithin = 30 * 60 * 60 * 1000;

async function proposal(ctx, env, row, targets) {
  const auth = ctx.authority;
  const existing = await stored(row.connection,auth.business);
  if (ctx.disconnect) {
    // A first opt-out can race setup before anything has been enrolled.
    if (!existing && row.connection !== null) return {action:'unchanged',state:'empty',raw:row.connection};
    return {action:'disconnected',state:existing ? 'different' : 'empty',raw:retired()};
  }
  const business = {...auth.business,agent:auth.agent,grant:auth.grant};
  requireInput(currentPair(row,env,business) &&
    isDeepStrictEqual(JSON.parse(row.envelope).document,auth.document),inactive);
  const scope = {business,identity:await identity(env,row),targets};
  const issued = Date.now();
  const same = existing && isDeepStrictEqual(scope,{business:existing.business,identity:existing.identity,targets:existing.targets}) &&
    await watchScope(env,row,row.connection);
  const state = !existing ? 'empty' : same ? 'match' : 'different';
  if (same && existing.expires - issued > renewWithin) return {action:'unchanged',state,raw:row.connection};
  const raw = await connection({...scope,epoch:same ? existing.epoch : crypto.randomUUID(),issued,expires:issued+lifetime});
  requireInput(await watchScope(env,row,raw),inactive);
  return {action:same ? 'renewed' : 'enrolled',state,raw};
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
    requireInput(isDeepStrictEqual(row,confirmed) && currentPair(row,env,managed.business),inactive);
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
  const targets = apps.map(app => app.target);
  const {action,state,raw} = await step(inactive,() => proposal(ctx,env,row,targets));
  await authorize(ctx);
  requireInput((await Promise.all(releases.map(r => r.check()))).every(Boolean),conflict);
  checkReview(ctx,dashboard,targets,row,state);
  if (ctx.apply && raw !== row.connection) {
    await step(pending,async () => {
      // Recheck the exact owner, release, policy and prior connection in the
      // same statement as the write. No sibling database is ever queried.
      // A withdrawal can run without a policy. Still compare the exact rows
      // that were reviewed, including the absence of an adopted policy.
      const fields = ['stopped','local_paused','document','envelope'];
      const snapshot = fields.map(key => key + (row[key] === null ? ' IS NULL' : '=?')).join(' AND ');
      const values = fields.map(key => row[key]).filter(value => value !== null);
      const active = ctx.disconnect ? '' : ` AND stopped=0 AND local_paused=0 AND json_extract(envelope,'$.exp') > unixepoch()`;
      const renewal = action === 'renewed' ? ` AND json_extract(connection,'$.managed.expires') > unixepoch('subsec')*1000` : '';
      const changed = await query(`INSERT INTO resist_activation(singleton,connection)
        SELECT 1,? FROM (${managedQuery}) WHERE COALESCE(connection,'')=? AND owner_id=? AND ${snapshot}${active}${renewal}
        ON CONFLICT(singleton) DO UPDATE SET connection=excluded.connection RETURNING singleton`,
      [raw,...inputs,row.connection ?? '',row.owner_id,...values]);
      requireInput(changed.length === 1 && changed[0].singleton === 1,conflict);
    });
  }
  const confirmed = await step(pending,read);
  requireInput(isDeepStrictEqual(confirmed,ctx.apply ? {...row,connection:raw} : row),conflict);
  const roster = review(ctx,dashboard,targets,confirmed,ctx.apply ? (ctx.disconnect ? 'empty' : 'match') : state);
  const result = ctx.disconnect ? null : await step(pending,() => observation(env,query,read,confirmed,raw));
  return {action:ctx.apply ? action : 'verified',changed:ctx.apply && raw !== row.connection,
    roster,targets:apps.length,expiresAt:ctx.apply && result ? JSON.parse(raw).managed.expires : null,observation:result};
}
