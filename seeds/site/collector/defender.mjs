import {readDeployment} from '../../inventory/deployment.mjs';
import {canonicalTimestamp} from '../../inventory/provider.mjs';
import {maxManagerLifetime} from '../../runtime/manager-token.mjs';
import {GRANT_LIFETIME} from '../../runtime/timing.mjs';
import {cadence, inventoryLease} from './authority.mjs';
import {appendPage, readJson} from './reader-journal.mjs';
import {parseReaders, readerIdentity} from './readers.mjs';

function state(count, rows, expired) {
  if (rows === count && count) return 'connected';
  if (rows) return 'partial';
  return expired ? 'expired' : 'unavailable';
}

// The public grant names an endpoint; the independently fetched, same-account
// inventory supplies its immutable identity and current enabled HTTPS hostname.
export function readerScope(raw, accountId) {
  if (raw === undefined) return null;
  let readers;
  try { readers = parseReaders(raw, accountId); } catch { readers = []; }
  const verified = new Set();
  function candidates(rows, identities) {
    const now = Date.now();
    const scripts = new Map(rows.map(row => [row.script, row]));
    const result = [];
    for (const {grant, workerId, key} of readers) {
      const [target] = grant.targets;
      const row = scripts.get(target.script);
      const {expires} = readerIdentity(key);
      if (expires > now && expires <= now + maxManagerLifetime && identities.get(grant.service) === workerId &&
          scripts.get(grant.service)?.workersDevHost === grant.adminHost && row?.revision === canonicalTimestamp(target.revision)) {
        result.push({target, row});
      }
    }
    return result;
  }
  const attached = (row, host) => host === row.workersDevHost || row.hosts.includes(host);
  function routeHosts(rows, identities, owned) {
    const hosts = new Set();
    for (const {target, row} of candidates(rows, identities)) {
      if (!owned(row)) continue;
      for (const host of target.hosts) {
        if (!attached(row, host)) hosts.add(host);
      }
    }
    return [...hosts];
  }
  function inspect(rows, identities, owned) {
    verified.clear();
    for (const {target, row} of candidates(rows, identities)) {
      if (target.hosts.every(host => attached(row, host) || (owned(row) && row.routeHosts.includes(host)))) verified.add(target.script);
    }
  }
  return {readers, verified, inspect, routeHosts};
}

async function readTarget(reader, {previous, after, access, fetcher, inventoryUntil}) {
  const {grant, key} = reader;
  const [{script, mode, activeVersion, deploymentId}] = grant.targets;
  const {expires, nonce} = readerIdentity(key);
  const started = Date.now();
  if (expires <= started || expires > started + maxManagerLifetime || started >= inventoryUntil) return null;
  if (activeVersion) {
    const serving = await readDeployment({accountId:grant.accountId, script, token:access.inventoryToken,
      async fetcher(input, options) {
        const result = await fetcher(input, options);
        return Response.json(await readJson(result));
      }});
    if (serving.activeVersion !== activeVersion || serving.deploymentId !== deploymentId) return null;
  }
  const deadline = Math.min(inventoryUntil, expires);
  const read = (operation, until) => {
    const remaining = Math.min(until, started + 12_000, Date.now() + 6000) - Date.now();
    if (remaining <= 0) throw new Error('Manager authority expired.');
    // workerd supports manual redirects. readJson rejects every 3xx and
    // redirected response before consuming any body or issuing another fetch.
    return fetcher('https://' + grant.adminHost + '/v1/manager/' + script + '/' + operation, {
      method:'GET', headers:{Authorization:'Bearer ' + key, Accept:'application/json'}, redirect:'manual',
      signal:AbortSignal.timeout(remaining), cache:'no-store',
    }).then(readJson);
  };
  const status = await read('status', deadline);
  const now = Date.now();
  if (status?.script !== script || status.mode !== mode || typeof status.paused !== 'boolean' || status.expires !== expires ||
      !Number.isSafeInteger(status.checkedAt) || status.checkedAt <= 0 || status.checkedAt > now ||
      now - status.checkedAt >= GRANT_LIFETIME || status.checkedAt < (previous?.checkedAt ?? 0) || !Number.isSafeInteger(status.validUntil) ||
      status.validUntil <= now || status.validUntil > now + GRANT_LIFETIME) return null;
  const validUntil = Math.min(status.validUntil, deadline, now + cadence);
  // The manager retains 256 receipts in pages of 64. Drain at most that
  // amount per tick even if the producer keeps appending during collection.
  let journal;
  for (let pageNumber = 0; pageNumber < 4; pageNumber++) {
    const page = await read('alerts' + (after ? '?after=' + after : ''), validUntil);
    const at = Date.now();
    if (at >= validUntil) return null;
    journal = appendPage(page, {script, nonce, expires, previous, after}, at);
    if (page.events.length < 64) break;
    previous = journal;
    after = journal.cursor;
  }
  return {cursor:journal.cursor, target:{script, mode, paused:status.paused,
    checkedAt:status.checkedAt, validUntil, events:journal.events, gap:journal.gap}};
}

export async function collectDefender({readers, verified}, scope, access, fetcher, stored) {
  const allowed = new Set(scope.targets.map(target => target.script));
  const previous = new Map(stored?.defender?.targets.map(row => [row.script, row]));
  const cursors = new Map(stored?.readerCursors);
  const inventoryUntil = scope.inventoryAt + inventoryLease;
  const results = await Promise.all(readers.map(async reader => {
    const script = reader.grant.targets[0].script;
    if (!allowed.has(script) || !verified.has(script)) return null;
    try {
      return await readTarget(reader, {access, fetcher, inventoryUntil, previous:previous.get(script),
        after:cursors.get(script) ?? null});
    } catch { return null; }
  }));
  const now = Date.now();
  const active = results.filter(result => result && result.target.validUntil > now);
  const expired = readers.length > 0 && readers.every(({key}) => readerIdentity(key).expires <= now);
  return {defender:{state:state(readers.length, active.length, expired), configured:readers.length, checkedAt:now,
    targets:active.map(result => result.target)}, readerCursors:active.map(({target, cursor}) => [target.script, cursor])};
}

export function publicFrame(stored, now) {
  // Only D1 needs the reader-specific replay positions. All browser responses,
  // including the initial HTML, pass through this projection.
  const {readerCursors, defender, ...frame} = stored;
  if (!defender) return frame;
  const targets = defender.targets.filter(row => row.validUntil > now);
  return {...frame, defender:{...defender, servedAt:now, targets, state:state(defender.configured, targets.length,
    !targets.length && (defender.state === 'expired' || defender.targets.length > 0))}};
}
