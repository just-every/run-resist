import {readCountries} from '../view/cloudflare/countries.mjs';
import {rememberScope} from '../view/cloudflare/monitor/hosts.mjs';
import {invocationReader} from '../view/cloudflare/monitor/invocations.mjs';
import {edgeWindow, project} from '../view/cloudflare/monitor/project.mjs';
import {authorityKey, cadence, configuration, inventoryLease, releaseIdentity} from './collector/authority.mjs';
import {collectDefender, publicFrame, readerScope} from './collector/defender.mjs';
import {readCurrentScope, temporaryFailure} from './collector/inventory.mjs';
import {changeRoster, claim, closeRoster, history, publish, status, storedFrame} from './collector/store.mjs';
import {ownedWindow} from './collector/window.mjs';
import {managedRuntime} from '../managed/scope.mjs';
import {collectIntegrity, readIntegrity} from './collector/integrity.mjs';

function hostedFrame(input, mode) {
  const frame = project(input);
  frame.origins.refreshMs = cadence;
  frame.scopeMode = mode;
  return frame;
}

export async function collect(env, fetcher = fetch) {
  if (env[managedRuntime]) return collectIntegrity(env,fetcher);
  const db = env.DB;
  const release = releaseIdentity(env);
  if (!release) return;
  const now = Date.now();
  const ticket = crypto.randomUUID();
  const authority = await authorityKey(env);
  const state = await claim(db, authority, release, Math.floor(now / cadence), ticket);
  if (!state) return;

  const managerScope = readerScope(env.RESIST_READERS, env.ACCOUNT_ID);
  let access, scope;
  try {
    access = configuration(env);
    scope = await readCurrentScope(access, fetcher, () => closeRoster(db, ticket, Date.now(), true), managerScope);
  } catch (error) {
    await closeRoster(db, ticket, Date.now(), temporaryFailure(error));
    return;
  }

  const observedAt = Date.now();
  const expiresAt = scope.inventoryAt + inventoryLease;
  if (observedAt >= expiresAt) {
    await closeRoster(db, ticket, observedAt);
    return;
  }
  const lastReading = managerScope && await storedFrame(db, authority, release, observedAt - inventoryLease);
  const prior = state.inventory_at !== null && observedAt < state.inventory_at + inventoryLease
    ? await history(db, state.history_key) : null;
  const stored = prior ? JSON.parse(prior) : {};
  // A new installation, missed inventory lease, or failed renewal starts a
  // fresh attribution interval. Never query traffic preceding that interval.
  const previous = {hosts:new Map(stored.hosts), scripts:new Map(stored.scripts)};
  const owners = rememberScope(scope.targets, previous, observedAt);
  const content = JSON.stringify({hosts:[...owners.hosts], scripts:[...owners.scripts]});
  if (content !== prior) await changeRoster(db, ticket, content, scope.inventoryAt);

  const {window, edge} = ownedWindow(scope, owners, now);
  let denied = false;
  const analytics = {accountId:access.accountId, token:access.analyticsToken, async fetcher(input, options) {
    if (denied || Date.now() >= expiresAt) throw new Error('Collector read authority unavailable.');
    const response = await fetcher(input, options);
    if (response.status === 401 || response.status === 403) denied = true;
    return response;
  }};
  const [countries, measurements, manager] = await Promise.allSettled([
    edge.targets.length ? readCountries({...analytics, targets:edge.targets, ...window})
      .then(result => ({...result, observedAt:Date.now()})) : null,
    invocationReader(analytics)(scope.targets, owners.scripts, now),
    managerScope && collectDefender(managerScope, scope, access, fetcher, lastReading?.frame),
  ]);
  const receivedAt = Date.now();
  if (denied || receivedAt >= expiresAt) {
    await closeRoster(db, ticket, receivedAt);
    return;
  }
  const frame = hostedFrame({scope, edge, window, countries:countries.value, measurements:measurements.value,
    now:receivedAt}, access.mode);
  // Public hostnames require a country reading, including a successful empty
  // window. Invocation evidence alone is sufficient for hostname-free scopes.
  const hasHosts = owners.hosts.size > 0;
  const observed = hasHosts ? Boolean(countries.value) && frame.origins.state !== 'stale' : Boolean(measurements.value?.size);
  const waiting = hasHosts ? edge.waiting : scope.targets.length > 0 && measurements.value?.size === 0;
  frame.feed.state = observed ? 'connected' : waiting ? 'connecting' : 'unavailable';
  if (manager.value) Object.assign(frame, manager.value);
  await publish(db, ticket, frame, observed);
}

export async function latest(env) {
  if (env[managedRuntime]) return readIntegrity(env);
  const release = releaseIdentity(env);
  if (!release) return null;
  const reading = await storedFrame(env.DB, await authorityKey(env), release, Date.now() - inventoryLease);
  if (!reading) return null;
  const now = Date.now();
  if (reading.frame && reading.frame.origins.inventoryAt + inventoryLease > now) return publicFrame(reading.frame, now);
  const frame = hostedFrame({window:edgeWindow(reading.checkedAt), now:reading.checkedAt},
    env.SCOPE_MODE === 'account' ? 'account' : 'bindings');
  const manager = readerScope(env.RESIST_READERS, env.ACCOUNT_ID);
  if (manager) frame.defender = {state:reading.checkedAt + inventoryLease <= now ? 'expired' : 'unavailable',
    configured:manager.readers.length, checkedAt:reading.checkedAt, servedAt:now, targets:[]};
  return frame;
}

export async function health(env) {
  if (env[managedRuntime]) return {ready:false, checkedAt:null};
  const release = releaseIdentity(env);
  if (!release) return {ready:false, checkedAt:null};
  return status(env.DB, await authorityKey(env), release, inventoryLease);
}
