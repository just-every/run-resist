import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockedWrangler } from '../../seeds/deploy/wrangler.mjs';
import { buildSite } from './site/build.mjs';

const site = fileURLToPath(new URL('site/', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));

async function buildDefender(outdir) {
  const esbuild = createRequire(lockedWrangler())('esbuild');
  try {
    await esbuild.build({
      absWorkingDir: root,
      entryPoints: { defender: 'seeds/worker.mjs' },
      outdir,
      outExtension: { '.js': '.mjs' },
      bundle: true,
      external: ['cloudflare:workers'],
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
    });
  } finally {
    await esbuild.stop();
  }
}

async function main() {
  const scratch = await mkdtemp(join(site, '.build-'));
  try {
    const { workerPath, schemaPath } = await buildSite(scratch);
    await buildDefender(scratch);
    const dist = join(root, 'dist');
    await mkdir(dist, { recursive: true });
    await rename(join(scratch, 'defender.mjs'), join(dist, 'defender.mjs'));
    await rename(schemaPath, join(site, 'schema.sql'));
    await rename(workerPath, join(site, 'site.mjs'));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

await main();
