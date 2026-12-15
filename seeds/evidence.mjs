#!/usr/bin/env node
import { lstat, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { ObservationStore } from '../src/store.mjs';
import { privatePath, readPrivateJson, writePrivateJson } from './cli/private-files.mjs';
import { importEvidence, prepareEvidence } from './evidence/bridge.mjs';

const names = ['discovery', 'manifest', 'metrics', 'db', 'out'];
const usage = 'Usage: resist-seeds evidence --discovery FILE --manifest FILE --metrics FILE --db FILE --out FILE\n\nImports matching private receipts into the Resist observation store and writes its graph projection. Paths must be outside Git; use mode-0600 receipts and mode-0700 output directories.';

function argumentsFor(argv) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) return null;
  let parsed;
  try { parsed = parseArgs({ args: argv, options: Object.fromEntries(names.map((name) => [name, { type: 'string' }])), tokens: true, strict: true }); }
  catch { throw new Error(usage); }
  const seen = new Set();
  for (const token of parsed.tokens) if (token.kind !== 'option' || seen.has(token.name)) throw new Error(usage); else seen.add(token.name);
  for (const name of names) if (!parsed.values[name]) throw new Error(`Specify --${name}.`);
  return parsed.values;
}

async function privateDestination(input, fresh) {
  const path = await privatePath(input);
  if ((await stat(dirname(path))).mode & 0o077) throw new Error('Database and output directories must be mode 0700 or stricter.');
  try {
    const info = await lstat(path);
    if (fresh) throw new Error('Graph output already exists; choose a new private path.');
    if (!info.isFile() || (info.mode & 0o077)) throw new Error('Existing database must be a private regular file.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return path;
}

async function main(argv) {
  const options = argumentsFor(argv);
  if (!options) { console.log(usage); return; }
  const [discovery, manifest, metrics] = await Promise.all([options.discovery, options.manifest, options.metrics].map(readPrivateJson));
  const prepared = prepareEvidence({ discovery, manifest, metrics });
  const [dbPath, outPath] = await Promise.all([privateDestination(options.db, false), privateDestination(options.out, true)]);
  if (dbPath === outPath) throw new Error('Database and graph output must use different paths.');
  const store = new ObservationStore(dbPath);
  try {
    const report = importEvidence(prepared, store), file = await writePrivateJson(outPath, report);
    console.log(JSON.stringify({ file, environment: report.environment, manifestStatus: report.manifestStatus,
      matchedDeployments: prepared.observations.filter((row) => row.relation === 'deployed').length,
      imported: report.imported, metricRows: report.analytics.returnedRows, gaps: report.gaps.length, graphEdges: report.graph.edges.length }, null, 2));
  } finally { store.close(); }
}

main(process.argv.slice(2)).catch((error) => { console.error(error.message); process.exitCode = 1; });
