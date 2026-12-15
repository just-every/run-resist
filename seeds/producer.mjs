#!/usr/bin/env node
import {mkdir, open, rmdir, unlink} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {assertScript, readGrant} from './cli/grant.mjs';
import {privatePath, readPrivateJson} from './cli/private-files.mjs';
import {lockedWrangler} from './deploy/wrangler.mjs';

const inlineMain = 'resist-inline.js';
const optionsFile = 'producer.json';
const relativeModule = /^(?:[A-Za-z0-9][A-Za-z0-9_.-]*\/)*[A-Za-z0-9][A-Za-z0-9_.-]*\.m?js$/;
const usage = [
  'Usage',
  '  resist-seeds producer --manifest FILE --script ID --out DIRECTORY [--main MODULE]',
  '',
  'Generate an HTTPS wrapper in a new private directory outside Git.',
  'MODULE names the original compiled ESM entry and defaults to rer-entry.js.',
  'The approved target determines the mode. Install RESIST_TOKEN separately.',
].join('\n');

function parse(argv) {
  const string = {type: 'string'};
  let parsed;
  try {
    parsed = parseArgs({args: argv, tokens: true, options: {manifest: string, script: string, out: string, main: string}});
  } catch {
    throw new Error('Invalid options. Run resist-seeds producer --help.');
  }
  if (new Set(parsed.tokens.map(token => token.name)).size !== parsed.tokens.length) throw new Error('Supply each option once.');
  const {manifest, script, out, main = 'rer-entry.js'} = parsed.values;
  if (!manifest || !script || !out) throw new Error('Specify --manifest, --script and --out.');
  if (main === inlineMain || main.length > 240 || !relativeModule.test(main)) {
    throw new Error('Use a relative .js or .mjs entry name distinct from the generated wrapper.');
  }
  return {manifest, script: assertScript(script), out, main};
}

async function bundle(main, scope) {
  const wrangler = createRequire(lockedWrangler());
  let esbuild;
  try {
    esbuild = wrangler('esbuild');
  } catch {
    throw new Error('The pinned Wrangler installation is missing its bundler.');
  }
  const original = './' + main;
  const specifier = JSON.stringify(original);
  const contents = [
    'import {protectSeed} from "./inline.mjs";',
    'import app from ' + specifier + ';',
    'export * from ' + specifier + ';',
    'export default protectSeed(app, ' + JSON.stringify(scope) + ');',
  ].join('\n');
  try {
    const result = await esbuild.build({
      stdin: {contents, resolveDir: fileURLToPath(new URL('.', import.meta.url))},
      bundle: true, platform: 'neutral', format: 'esm', target: 'es2022',
      external: [original], write: false, logLevel: 'silent',
    });
    return result.outputFiles[0].contents;
  } catch {
    throw new Error('Could not bundle the HTTPS wrapper with pinned Wrangler dependencies.');
  } finally {
    await esbuild.stop();
  }
}

async function writeProducer(out, code) {
  await mkdir(out, {mode: 0o700});
  const written = [];
  const files = [
    [inlineMain, code],
    [optionsFile, JSON.stringify({
      mainModule: inlineMain,
      additionalModules: [{name: inlineMain, type: 'esm', path: inlineMain}],
      optionalSecretNames: ['RESIST_TOKEN'],
      requiredCompatibilityFlags: ['global_fetch_strictly_public'],
    }, null, 2) + '\n'],
  ];
  try {
    for (const [name, data] of files) {
      const path = join(out, name);
      const file = await open(path, 'wx', 0o600);
      written.push(path);
      try { await file.writeFile(data); }
      finally { await file.close(); }
    }
  } catch (error) {
    await Promise.allSettled(written.map(path => unlink(path)));
    await rmdir(out).catch(() => {});
    throw error;
  }
}

async function main(argv) {
  if (argv.length === 0 || argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    console.log(usage);
    return;
  }
  const args = parse(argv);
  const {accountId, service, adminHost, targets} = readGrant(await readPrivateJson(args.manifest), {approved: true});
  const target = targets.find(row => row.script === args.script);
  if (!target?.hosts.length) throw new Error('Choose an approved target with at least one exact hostname.');
  const {script, hosts, mode} = target;
  const out = await privatePath(args.out);
  const code = await bundle(args.main, {transport: 'https', accountId, service, adminHost, script, hosts, mode});
  await writeProducer(out, code);
  console.log(JSON.stringify({module: inlineMain, options: optionsFile}));
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.code ? 'Private file operation failed. Check the manifest and fresh output directory.' : error.message);
  process.exitCode = 1;
});
