import {createHmac, randomUUID} from 'node:crypto';
import {lstat, mkdir, realpath, rename, rmdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {privatePath, readPrivateJson, writePrivateJson} from '../cli/private-files.mjs';

export function requireInput(value, action) {
  if (!value) throw new Pending(action);
}
export class Pending extends Error {}
export async function step(action, work) {
  try { return await work(); }
  catch (error) {
    if (error instanceof Pending) throw error;
    throw new Pending(action);
  }
}

export async function approvedFile(path) {
  const info = await lstat(path);
  requireInput(await realpath(path) === resolve(path) && info.uid === process.getuid() && info.nlink === 1,
    'Restore the canonical, privately owned approval file.');
  return readPrivateJson(path);
}

export async function exists(path) {
  try { await lstat(path); return true; }
  catch (error) { if (error.code !== 'ENOENT') throw error; return false; }
}

export async function withState(directory, scope, secret, run) {
  const state = await privatePath(directory);
  if (!await exists(state)) await mkdir(state, {mode:0o700});
  const info = await lstat(state);
  requireInput(info.isDirectory() && !(info.mode & 0o077) && info.uid === process.getuid() && await realpath(state) === state,
    'Use a private, owned activation directory outside Git with permissions 0700.');
  const lock = join(state, 'pass.lock');
  await step('Another pass owns the activation lock. Check its private stage before recovering an interrupted pass.',
    () => mkdir(lock, {mode:0o700}));
  try {
    const file = join(state, 'current.json');
    const sign = data => createHmac('sha256', secret).update('resist/activation/checkpoint/v1\n')
      .update(JSON.stringify(data)).digest('hex');
    const stored = await exists(file) ? await approvedFile(file) : null;
    requireInput(!stored || stored.data?.scope === scope && sign(stored.data) === stored.signature,
      'Restore the matching signed activation checkpoint, approved scope and stable site secret.');
    const data = stored?.data ?? {scope};
    const save = async () => {
      const next = await writePrivateJson(join(state, randomUUID()), {data, signature:sign(data)});
      await rename(next, file);
    };
    return await run({state, data, save});
  } finally { await rmdir(lock); }
}
