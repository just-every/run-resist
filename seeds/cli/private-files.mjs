import { constants } from 'node:fs';
import { link, lstat, mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

function fail(message) {
  throw new Error(message);
}

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export async function privatePath(input) {
  const path = resolve(input);
  const parent = await realpath(dirname(path));
  for (let dir = parent;; dir = dirname(dir)) {
    if (await exists(join(dir, '.git'))) fail('Choose a private path outside Git checkouts.');
    if (dirname(dir) === dir) break;
  }
  return join(parent, basename(path));
}

export async function readPrivateText(input) {
  const path = await privatePath(input);
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (stat.mode & 0o077)) fail('Private input must be a regular file with mode 0600 or stricter.');
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

export async function readPrivateJson(input) {
  const data = await readPrivateText(input);
  try {
    return JSON.parse(data);
  } catch {
    fail('Private input must contain valid JSON.');
  }
}

export async function writePrivateText(input, data) {
  const path = await privatePath(input);
  const directory = await mkdtemp(join(dirname(path), '.resist-'));
  const staging = join(directory, 'receipt');
  try {
    await writeFile(staging, data, { flag: 'wx', mode: 0o600 });
    await link(staging, path);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  return path;
}

export function writePrivateJson(input, document) {
  return writePrivateText(input, `${JSON.stringify(document, null, 2)}\n`);
}
