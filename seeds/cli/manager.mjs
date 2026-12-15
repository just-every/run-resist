import {lstat, mkdir, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {managerCursor, managerToken, maxManagerLifetime} from '../runtime/manager-token.mjs';
import {environment} from './discovery.mjs';
import {assertScript, readGrant} from './grant.mjs';
import {operatorRequest} from './operators.mjs';
import {privatePath, readPrivateJson, readPrivateText, writePrivateJson, writePrivateText} from './private-files.mjs';

function call(policy, token, operation, query = '', signal) {
  const script = policy.targets[0].script;
  return operatorRequest(policy, policy.adminHost, {MANAGER_TOKEN: token}, '/v1/manager/' + script + '/' + operation + query,
    operation === 'open' ? 'POST' : 'GET', null, signal, 'MANAGER_TOKEN');
}

export async function issueManager(policy, grant, args, env) {
  const script = assertScript(args.script);
  const target = policy.targets.find(row => row.script === script);
  if (!target) throw new Error('Select a script in the approved defender manifest.');
  const ttl = args['ttl-seconds'] ?? '86400';
  if (!/^[1-9]\d{0,5}$/.test(ttl) || Number(ttl) * 1000 > maxManagerLifetime) throw new Error('Use a lifetime between one second and seven days.');
  const expires = Date.now() + Number(ttl) * 1000;
  const id = crypto.randomUUID().replaceAll('-', '');
  const key = environment(env, 'REPAIR_FEED_KEY');
  const scoped = {...grant, targets: [target]};
  const [opener, token] = await Promise.all(['open', 'read'].map(purpose => managerToken(key, scoped, target, purpose, id, expires)));
  const directory = await privatePath(args.out);
  await mkdir(directory, {mode: 0o700});
  try {
    await writePrivateJson(join(directory, 'grant.json'), scoped);
    await writePrivateText(join(directory, 'reader.key'), token);
    const status = await call(scoped, opener, 'open');
    if (status.script !== script || status.expires !== expires) throw new Error('Invalid manager issuance receipt.');
    return {directory, script, expires};
  } catch (error) {
    await rm(directory, {recursive: true, force: true});
    throw error;
  }
}

export async function runManager(command, args) {
  const path = await privatePath(args.reader);
  const stat = await lstat(path);
  if (!stat.isDirectory() || (stat.mode & 0o077) || stat.uid !== process.getuid()) throw new Error('Use an owned private reader directory (0700).');
  const policy = readGrant(await readPrivateJson(join(path, 'grant.json')), {approved: true});
  const token = await readPrivateText(join(path, 'reader.key'));
  if (policy.targets.length !== 1 || !/^resist-manager-v1\.read\.[a-f0-9]{32}\.\d{13}\.[a-f0-9]{64}$/.test(token)) {
    throw new Error('Use the single-script manager reader package.');
  }
  let after = args.after;
  if (after !== undefined && !managerCursor.test(after)) throw new Error('Use the opaque cursor from this manager reader.');
  const stopped = new AbortController();
  const stop = () => stopped.abort();
  const watch = command === 'manager-watch';
  if (watch) { process.once('SIGINT', stop); process.once('SIGTERM', stop); }
  try {
    do {
      const status = command === 'manager-status';
      let page;
      try {
        page = await call(policy, token, status ? 'status' : 'alerts', status || !after ? '' : '?after=' + after, stopped.signal);
      } catch (error) {
        if (!watch || error.status !== 503 || Date.now() >= Number(token.split('.')[3])) throw error;
        await sleep(2000, undefined, {signal: stopped.signal});
        continue;
      }
      if (page.script !== policy.targets[0].script) throw new Error('Unexpected manager response scope.');
      if (status || !watch) { console.log(JSON.stringify(page, null, 2)); return; }
      if (page.gap) console.log(JSON.stringify({type: 'stream-gap', gap: page.gap, cursor: page.cursor}));
      for (const event of page.events) console.log(JSON.stringify(event));
      after = page.cursor;
      if (page.events.length < 64) await sleep(2000, undefined, {signal: stopped.signal});
    } while (!stopped.signal.aborted);
  } catch (error) {
    if (!stopped.signal.aborted) throw error;
  } finally {
    if (watch) { process.off('SIGINT', stop); process.off('SIGTERM', stop); }
  }
}
