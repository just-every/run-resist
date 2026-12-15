#!/usr/bin/env node
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readPrivateJson, writePrivateText } from './cli/private-files.mjs';
import { readReceipt } from './report/receipt.mjs';
import { reportPage } from './report/page.mjs';

const help = `Usage
  resist-seeds report --doctor FILE --out NEW.html [--label TEXT]

Render a version 1 doctor receipt as a private, self-contained HTML report.
Use a mode-0600 receipt and a new output file in a private directory outside Git.
The report opens offline and uses no credentials. --label adds a short context line.
Timestamps use the local timezone. Set TZ to use a different timezone.`;

export async function reportCommand(argv) {
  if (!argv.length || argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help };
  let parsed;
  try {
    const string = { type: 'string' };
    parsed = parseArgs({ args: argv, options: { doctor: string, out: string, label: string }, tokens: true });
  } catch {
    throw new Error('Invalid options. Run resist-seeds report --help.');
  }
  if (new Set(parsed.tokens.map(token => token.name)).size !== parsed.tokens.length) {
    throw new Error('Supply each option once.');
  }
  const { doctor, out, label = '' } = parsed.values;
  if (!doctor || !out) throw new Error('Specify --doctor and --out.');
  if (extname(out).toLowerCase() !== '.html') throw new Error('Use a new .html output file.');
  if ([...label].length > 120 || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(label)) {
    throw new Error('Use a single-line context label of at most 120 characters.');
  }
  const receipt = readReceipt(await readPrivateJson(doctor));
  const file = await writePrivateText(out, reportPage(receipt, label.trim()));
  return { file, scope: receipt.scope, targets: receipt.targets.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  reportCommand(process.argv.slice(2)).then(result => {
    console.log(result.help ?? JSON.stringify(result));
  }).catch(error => {
    console.error(error.code ? `Private file operation failed (${error.code}).` : error.message);
    process.exitCode = 2;
  });
}
