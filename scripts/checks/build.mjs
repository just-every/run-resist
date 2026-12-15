import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeOwnerWorker } from '../seeds/site/release/build-inputs.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const built = spawnSync(process.execPath, ['scripts/seeds/build.mjs'], { cwd: root, stdio: 'inherit' });
if (built.error) throw built.error;
if (built.status !== 0) process.exit(built.status ?? 1);

const dist = join(root, 'dist');
const staging = await mkdtemp(join(dist, '.site-build-'));
try {
  const wrangler = JSON.parse(await readFile(join(root, 'wrangler.jsonc'), 'utf8'));
  const config = {
    main: 'owner.mjs',
    no_bundle: true,
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }],
    compatibility_date: wrangler.compatibility_date,
    compatibility_flags: wrangler.compatibility_flags,
    triggers: wrangler.triggers,
    d1_databases: wrangler.d1_databases.map(database => ({
      ...database, migrations_dir: '../../' + database.migrations_dir,
    })),
  };
  for (const name of ['site.mjs', 'schema.sql']) {
    await copyFile(join(root, 'scripts/seeds/site', name), join(staging, name));
  }
  await writeOwnerWorker(staging);
  await writeFile(join(staging, 'wrangler.json'), JSON.stringify(config, null, 2) + '\n');
  const destination = join(dist, 'server');
  await mkdir(destination, { recursive: true });
  await mkdir(join(dist, 'client'), { recursive: true });
  for (const name of ['owner.mjs', 'runtime.mjs', 'site.mjs', 'schema.sql', 'wrangler.json']) {
    await rename(join(staging, name), join(destination, name));
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
