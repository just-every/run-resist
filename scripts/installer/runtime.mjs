import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { lockedWrangler } from '../../seeds/deploy/wrangler.mjs';

const build = resolve('dist/server');
const config = JSON.parse(await readFile(join(build, 'wrangler.json'), 'utf8'));
const site = await readFile(join(build, 'site.mjs'));
const modules = [config.main, 'runtime.mjs', 'site.mjs'].map(path => ({
  type: 'ESModule', path: join(build, path),
}));
const { Miniflare, NoOpLog, convertV4MiniflareOptions } = createRequire(lockedWrangler())('miniflare');

const runtime = new Miniflare(convertV4MiniflareOptions({
  host: '127.0.0.1',
  port: Number(process.env.RER_RUNTIME_PORT),
  cf: false,
  modules,
  modulesRoot: build,
  log: new NoOpLog(),
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  d1Databases: Object.fromEntries(config.d1_databases.map(item => [item.binding, item.database_id])),
  resourcePersistencePath: join('.wrangler', 'state', 'v3'),
  bindings: {
    RESIST_LOCAL: 'true',
    SITE_ORIGIN: process.env.SITE_ORIGIN,
    SITE_REVISION: createHash('sha256').update(site).digest('hex'),
    OWNER_EMAIL: process.env.OWNER_EMAIL,
    SESSION_SECRET: process.env.SESSION_SECRET,
    SETUP_TOKEN: process.env.SETUP_TOKEN,
  },
  outboundService: () => new Response(null, { status: 503 }),
}));

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await runtime.dispose();
}
try {
  await runtime.ready;
} catch (error) {
  await stop();
  throw error;
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
