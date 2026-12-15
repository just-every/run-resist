import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir,open,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lockedWrangler} from '../../../../seeds/deploy/wrangler.mjs';
import {collectMigrations} from '../../../delivery/base/migrations.mjs';
import {activationSql,generations,schemaHash} from './generations.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function checkedFile(path, expected) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 24 * 1024 * 1024) throw Error('Expected a regular release input within artifact bounds.');
    const bytes = await file.readFile();
    if (digest(bytes) !== expected) throw Error('Build digest differs from the reviewed release generation: ' + path);
    return bytes;
  } finally { await file.close(); }
}

async function buildRuntime() {
  const esbuild = createRequire(lockedWrangler())('esbuild');
  try {
    const entry = fileURLToPath(new URL('./runtime.mjs',import.meta.url));
    const result = await esbuild.build({entryPoints:[entry],format:'esm',platform:'browser',
      target:'es2022',bundle:true,write:false,minify:true});
    return result.outputFiles[0].contents;
  } finally { await esbuild.stop(); }
}

// Production entry for the standalone owner deployer. Its install verification
// requires /health provenance. Loopback dev keeps the site's local auth policy.
export async function writeOwnerWorker(out) {
  const generation = generations.at(-1);
  const runtime = await buildRuntime();
  if (digest(runtime) !== generation.runtime) throw Error('Owner adapter differs from the reviewed generation.');
  await checkedFile(join(out,'site.mjs'),generation.revision);
  const entry = `import site from './site.mjs';
import {bindRelease,isLoopbackHost} from './runtime.mjs';
const hosted = bindRelease(site, ${JSON.stringify(generation)}, true);
export default {
  fetch(request,env,ctx) {
    if (env.RESIST_LOCAL === 'true' && isLoopbackHost(new URL(request.url).hostname)) {
      return site.fetch(request,env,ctx);
    }
    return hosted.fetch(request,env,ctx);
  },
  scheduled:hosted.scheduled,
};
`;
  await Promise.all([writeFile(join(out,'owner.mjs'),entry),writeFile(join(out,'runtime.mjs'),runtime)]);
}

export async function stageInputs(root, work) {
  const current = generations.at(-1);
  const built = join(root,'scripts/seeds/site');
  const [site,schema,runtime] = await Promise.all([checkedFile(join(built,'site.mjs'),current.revision),
    checkedFile(join(built,'schema.sql'),schemaHash), buildRuntime()]);
  if (digest(runtime) !== current.runtime) throw Error('Changed release adapter requires a reviewed generation: ' + digest(runtime));
  await Promise.all(['server','assets','migrations'].map(directory => mkdir(join(work,directory))));
  if (!schema.equals(await readFile(join(root,'migrations/0000_eclipse.sql')))) throw Error('Initial schema differs from reviewed migration history.');
  const migrations = await collectMigrations(root,[{binding:'DB',path:'migrations'}],[{binding:'DB',kind:'d1'}]);
  for (const {name,sql} of migrations) await writeFile(join(work,'migrations',name),sql);
  for (const [index,generation] of generations.entries()) {
    const name = generation.migration;
    const sql = activationSql(generation,generations[index-1]);
    if (sql !== await readFile(join(root,'migrations',name),'utf8')) throw Error('Activation differs from migration history: ' + name);
  }
  const entry = `import site from './site.mjs';
import {bindRelease} from './runtime.mjs';
export default bindRelease(site, ${JSON.stringify(current)});
`;
  await Promise.all([
    writeFile(join(work,'server/site.mjs'),site), writeFile(join(work,'server/runtime.mjs'),runtime),
    writeFile(join(work,'server/index.mjs'),entry),
    writeFile(join(work,'server/wrangler.json'),await readFile(new URL('./wrangler.json',import.meta.url))),
  ]);
}
