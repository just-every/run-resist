import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { privateDirectory, writePrivateFile } from '@runeditrun/rer/private-files';
import { prepareOwner } from '../../seeds/site/preview/owner.mjs';

export const ownerKeyPath = 'data/resist-owner-key.json';

export async function claimLocalOwner({ root, origin, input, vars, store, signal }) {
  await privateDirectory(root, ['data']);
  const path = join(root, ownerKeyPath);
  const info = await lstat(path).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (info) {
    if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077) !== 0 || info.uid !== process.getuid()) {
      throw new Error('The existing local owner-key file is not private.');
    }
    await store.step('Keeping the existing local owner key');
    return;
  }

  const worker = { fetch: (url, options) => fetch(url, { ...options, signal }) };
  const key = await prepareOwner(worker, origin, vars.SETUP_TOKEN, input.displayName);
  store.addSecrets?.([key]);
  await writePrivateFile(path, JSON.stringify({ key }) + '\n', true);
  await store.step('Native owner claimed. The private local sign-in key is in ' + ownerKeyPath + '.');
}
