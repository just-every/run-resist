#!/usr/bin/env node
import { lstat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { environment, readDiscovery } from './cli/discovery.mjs';
import { privatePath, readPrivateJson, writePrivateJson } from './cli/private-files.mjs';
import { companyPattern, loadReceipts } from './receipts/input.mjs';
import { joinReceipts } from './receipts/join.mjs';

const help = `Usage
  resist-seeds receipts --discovery FILE --company OWNER --receipt FILE_OR_DIRECTORY --out NEW_DIRECTORY

Repeat --company to select exact setupAlias groups in a coverage or deployment-evidence export.
For one company's own exported .rer/deploy directory or flat receipt list, specify one --company label.
Repeat --receipt to combine explicitly supplied inputs. Directories are read one level deep.
Lamp's environment.page.json belongs beside its main owner's environment.json.
A flat receipt is a JSON row or array with accountAlias (cf- and the first 12 hex characters of SHA-256
of the account ID), worker, providerVersionId and providerDeploymentId. Optional component, project
and environment preserve companion relationships. Use the original filenames for raw state exports.
INVENTORY_TOKEN supplies a read-only Cloudflare inventory token. The output directory must be new and
outside Git. report.json records holds and verified identities. grant.json proposes observation only
when one or more Workers match. Review company and host scope before separately recording approval.`;

export async function runReceiptImport(argv, env = process.env, fetcher = fetch) {
  if (argv.includes('--help') || !argv.length) return { help };
  const { values } = parseArgs({ args: argv, options: {
    discovery: { type: 'string' }, out: { type: 'string' }, receipt: { type: 'string', multiple: true },
    company: { type: 'string', multiple: true }
  } });
  if (!values.discovery || !values.out || !values.receipt?.length || !values.company?.length ||
      !values.company.every(company => companyPattern.test(company))) throw new Error('Supply a discovery, receipt inputs, exact company labels and a new output directory. See --help.');
  const token = environment(env, 'INVENTORY_TOKEN');
  const companies = new Set(values.company);
  const [discovery, rows, out] = await Promise.all([
    readPrivateJson(values.discovery).then(readDiscovery), loadReceipts(values.receipt, companies), privatePath(values.out)
  ]);
  try {
    await lstat(out);
    throw Object.assign(new Error('Output already exists. Choose a new private directory.'), { code: 'EEXIST' });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const { report, grant } = await joinReceipts(discovery, rows, token, fetcher);
  // Exclusively claim a new directory so reruns cannot replace either evidence or an approved grant.
  await mkdir(out, { mode: 0o700 });
  await writePrivateJson(join(out, 'report.json'), { ...report, companies: [...companies].sort() });
  if (grant) await writePrivateJson(join(out, 'grant.json'), grant);
  return { directory: out, proposed: report.proposed, heldRecords: report.held.length,
    unavailable: report.held.filter(r => r.reason === 'verification-unavailable').length, approved: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runReceiptImport(process.argv.slice(2)).then(result => {
    console.log(result.help ?? JSON.stringify(result, null, 2));
    if (result.unavailable) process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
