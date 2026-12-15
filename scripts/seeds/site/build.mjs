import {createHash} from 'node:crypto';
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lockedWrangler} from '../../../seeds/deploy/wrangler.mjs';
import {loadBrowserAssets} from '../../../seeds/view/browser.mjs';
import {loadAuthSource} from './auth-source.mjs';

const root = new URL('../../../',import.meta.url);
const viewDirectory = fileURLToPath(new URL('seeds/view',root));

function embeddedView(assets) {
  return {
    name:'resist-embedded-view',
    setup(build) {
      build.onResolve({filter:/^\.\/browser\.mjs$/}, args => args.resolveDir === viewDirectory ?
        {path:'browser.mjs',namespace:'resist-view'} : undefined);
      build.onLoad({filter:/.*/,namespace:'resist-view'}, () => ({
        contents:`const assets = ${JSON.stringify(assets)}; export const loadBrowserAssets = () => assets;`,
      }));
    },
  };
}

async function compileSite(assets,auth) {
  const esbuild = createRequire(lockedWrangler())('esbuild');
  try {
    const result = await esbuild.build({
      absWorkingDir:fileURLToPath(root),
      entryPoints:['seeds/site/worker.mjs'],
      outfile:'site.mjs',
      bundle:true,
      platform:'browser',
      format:'esm',
      target:'es2022',
      conditions:['workerd','worker','browser'],
      minify:true,
      metafile:true,
      write:false,
      plugins:[embeddedView(assets)],
      alias:auth.alias,
      banner:{js:`/* Run Edit Run Base attribution\n${auth.license.trim()}\n*/`},
    });
    if (result.outputFiles.length !== 1 || Object.values(result.metafile.outputs).some(file => file.imports.length)) {
      throw new Error('The hosted Resist Worker must be a self-contained ESM module.');
    }
    return result.outputFiles[0].contents;
  } finally {
    await esbuild.stop();
  }
}

export async function buildSite(outDir) {
  const [assets,auth,collectorSchema] = await Promise.all([
    loadBrowserAssets(),loadAuthSource(),
    readFile(new URL('seeds/site/collector/schema.sql',root),'utf8'),
  ]);
  const worker = await compileSite(assets,auth);
  const revision = createHash('sha256').update(worker).digest('hex');
  const out = resolve(outDir);
  const workerPath = join(out,'site.mjs');
  const schemaPath = join(out,'schema.sql');
  await mkdir(out,{recursive:true});
  await writeFile(workerPath,worker,{flag:'wx'});
  try {
    await writeFile(schemaPath,`${auth.schema.trim()}\n\n${collectorSchema.trim()}\n`,{flag:'wx'});
  } catch (error) {
    await rm(workerPath,{force:true});
    throw error;
  }
  return {revision,workerPath,schemaPath};
}
