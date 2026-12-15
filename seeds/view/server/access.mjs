import {lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {environment} from '../../cli/discovery.mjs';
import {readGrant} from '../../cli/grant.mjs';
import {operatorRequest, readAlerts} from '../../cli/operators.mjs';
import {privatePath, readPrivateJson, readPrivateText} from '../../cli/private-files.mjs';
import {managerCursor} from '../../runtime/manager-token.mjs';

function mismatch() {
  return Object.assign(new Error('The read response differs from the approved scope.'), {problem: 'identity-mismatch'});
}

function operatorAccess(policy, env) {
  // The broker reads target status and the redacted account feed. Only an
  // operator can read the controller status. Never escalate after a failed read.
  const broker = Object.hasOwn(env, 'REPAIR_FEED_KEY');
  const credential = broker ? 'REPAIR_FEED_KEY' : 'ADMIN_KEY';
  const key = environment(env, credential);
  if (key.length < 32 || key.length > 2040) throw new Error(`Use a high-entropy ${credential}.`);
  const auth = {[credential]: key};
  const scripts = new Set(policy.targets.map(row => row.script));
  const get = (path, signal) => operatorRequest(policy, policy.adminHost, auth, path, 'GET', null, signal, credential);
  function sameIdentity(body) {
    if (body.accountId !== policy.accountId || body.service !== policy.service) throw mismatch();
    return body;
  }
  return {
    policy, source: 'operator', expires: Infinity,
    account: broker ? null : async signal => {
      const body = sameIdentity(await get('/v1/status', signal));
      if (body.adminHost !== policy.adminHost) throw mismatch();
      return body;
    },
    async target(script, signal) {
      if (!scripts.has(script)) throw mismatch();
      const body = sameIdentity(await get('/v1/status/' + script, signal));
      if (body.script !== script) throw mismatch();
      return body;
    },
    async alerts(after, signal) {
      // readAlerts validates account identity and every sequence number before
      // advancing the cursor. Its existing GET transport calls its key ADMIN_KEY.
      const page = await readAlerts(policy, {'admin-host': policy.adminHost,
        after: String(after ?? 0), wait: after === null ? '0' : '25'}, {ADMIN_KEY: key}, signal);
      return {...page, events: page.events.filter(row => row.script === null || scripts.has(row.script))};
    }
  };
}

async function managerAccess(input) {
  const directory = await privatePath(input);
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
    throw new Error('Use an owned private manager reader directory (0700).');
  }
  const [grant, key] = await Promise.all([readPrivateJson(join(directory, 'grant.json')), readPrivateText(join(directory, 'reader.key'))]);
  const policy = readGrant(grant, {approved: true});
  const binding = /^resist-manager-v1\.read\.([a-f0-9]{32})\.(\d{13})\.[a-f0-9]{64}$/.exec(key);
  if (policy.targets.length !== 1 || !binding) throw new Error('Use a single-target manager reader package.');
  const [, nonce, expiry] = binding;
  const expires = Number(expiry);
  if (expires <= Date.now()) throw new Error('The manager reader has expired.');
  const {script, mode} = policy.targets[0];
  async function get(operation, signal) {
    const body = await operatorRequest(policy, policy.adminHost, {MANAGER_TOKEN: key},
      '/v1/manager/' + script + '/' + operation, 'GET', null, signal, 'MANAGER_TOKEN');
    if (body.script !== script) throw mismatch();
    return body;
  }
  function validCursor(cursor) {
    return typeof cursor === 'string' && managerCursor.test(cursor) && cursor.startsWith(nonce + '.');
  }
  return {
    policy, source: 'manager', account: null, expires,
    async target(id, signal) {
      if (id !== script) throw mismatch();
      const body = await get('status', signal);
      if (body.mode !== mode || body.expires !== expires || typeof body.paused !== 'boolean' ||
          !Number.isSafeInteger(body.checkedAt) || !Number.isSafeInteger(body.validUntil)) throw mismatch();
      return {script, mode, checkedAt: body.checkedAt, validUntil: body.validUntil, paused: body.paused, expires};
    },
    async alerts(after, signal) {
      if (after !== null && !validCursor(after)) throw mismatch();
      const page = await get('alerts' + (after ? '?after=' + after : ''), signal);
      if (![null, 'retention', 'cursor-unavailable'].includes(page.gap) ||
          !Array.isArray(page.events) || page.events.length > 64 ||
          page.events.some(row => !validCursor(row?.cursor)) ||
          new Set(page.events.map(row => row.cursor)).size !== page.events.length ||
          (!page.gap && after && page.events.some(row => row.cursor === after)) ||
          page.cursor !== (page.events.at(-1)?.cursor ?? (page.gap ? null : after))) {
        throw new Error('Invalid manager alert page.');
      }
      // A manager's receipt format deliberately omits quantities and internal
      // action IDs. Retain only fields belonging to that narrower contract.
      const events = page.events.map(({cursor, type, at, kind, source, receipt, origin, outcome}) =>
        ({cursor, script, type, at, kind, source, receipt, origin, outcome}));
      return {cursor: page.cursor, gap: page.gap, events};
    }
  };
}

export async function openAccess({manifest, reader}, env) {
  if (reader) return managerAccess(reader);
  return operatorAccess(readGrant(await readPrivateJson(manifest), {approved: true}), env);
}
