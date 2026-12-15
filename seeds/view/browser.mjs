import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockedWrangler } from '../deploy/wrangler.mjs';

const ui = new URL('../../ui/app/', import.meta.url);
const browserAttributions = [
  ['THREE-0.185.1-NOTICE.md', new URL('vendor/THREE-0.185.1-NOTICE.md', ui)],
  ['THIRD_PARTY_NOTICES.md', new URL('../../THIRD_PARTY_NOTICES.md', import.meta.url)],
];

async function buildBrowserAssets() {
  const wrangler = createRequire(lockedWrangler());
  const esbuild = wrangler('esbuild');
  try {
    const [result, attributions] = await Promise.all([
      esbuild.build({
        absWorkingDir: fileURLToPath(ui),
        entryPoints: ['seed-view/main.mjs'],
        outfile: 'seed-view.js',
        bundle: true,
        platform: 'browser',
        format: 'esm',
        target: 'es2022',
        supported: { 'inline-script': false, 'inline-style': false },
        loader: { '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl', '.woff2': 'dataurl' },
        minify: true,
        write: false,
        metafile: true,
        legalComments: 'none',
      }),
      Promise.all(browserAttributions.map(async ([name, path]) => [name, await readFile(path, 'utf8')])),
    ]);
    const script = result.outputFiles.find(file => basename(file.path) === 'seed-view.js')?.text;
    const style = result.outputFiles.find(file => basename(file.path) === 'seed-view.css')?.text;
    // esbuild records embedded CSS data URLs as imports in its metafile.
    const imports = Object.values(result.metafile.outputs).flatMap(file => file.imports);
    const embedded = entry => entry.kind === 'url-token' &&
      /^data:(?:image\/(?:svg\+xml|png|webp)|font\/woff2)[;,]/i.test(entry.path);
    if (!script || !style || result.outputFiles.length !== 2 ||
        !imports.every(embedded)) {
      throw new Error('The view bundle must contain self-contained JavaScript and CSS.');
    }
    return { script, style, attributions };
  } finally {
    await esbuild.stop();
  }
}

let assets;
export function loadBrowserAssets() {
  return assets ??= buildBrowserAssets();
}
