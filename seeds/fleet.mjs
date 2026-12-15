#!/usr/bin/env node
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assertMatchingScope, discover, environment } from './cli/discovery.mjs';
import { assertScript, readGrant, readIdentity } from './cli/grant.mjs';
import { privatePath, readPrivateJson, writePrivateJson } from './cli/private-files.mjs';
import { readBoundOwners } from './fleet/owner-files.mjs';
import { reconcileFleet } from './fleet/reconcile.mjs';
import { readStanding, sameSet } from './fleet/standing.mjs';
import { companyPattern, loadReceipts } from './receipts/input.mjs';
import { joinReceipts } from './receipts/join.mjs';

const help = `Usage: resist-seeds fleet --account ID --service NAME --out NEW_DIR
  [--company LABEL ... --receipt FILE_OR_DIRECTORY ...] [--catalogue-file FILE]
  [--script NAME ...] [--route-host HOST ...] [--previous MANIFEST] [--standing FILE]

Read the live account with INVENTORY_TOKEN. Supply private owner exports, exact Worker names,
an owning catalogue, or any combination. Repeat --company to select groups in a multi-company export.
With --previous, report changes against that manifest.
Standing release consent requires --previous and --company. It reads exactly the receipt files
named by the standing contract. See seeds/fleet/README.md for the contract and release hook.
A held reconciliation exits nonzero. Inventory, report and any grant are private local files.`;

export async function runFleet(argv, env = process.env) {
  if (argv.includes('--help') || !argv.length) return { help };
  const single = { type: 'string' }, many = { ...single, multiple: true };
  const { values: opts } = parseArgs({ args: argv, options: {
    account: single, service: single, out: single, company: many, receipt: many, script: many,
    'catalogue-file': single, 'route-host': many, previous: single, standing: single
  } });
  const identity = readIdentity({ accountId: opts.account, service: opts.service });
  const companies = new Set(opts.company ?? []);
  if (!opts.out || [...companies].some(label => !companyPattern.test(label)) ||
      (opts.receipt?.length && !companies.size) || (companies.size > 1 && (!opts.receipt || opts.standing)))
    throw new Error('Use exact --company labels for receipt inputs. Multiple companies require grouped exports without standing consent.');
  opts.script?.forEach(assertScript);
  const out = await privatePath(opts.out);
  await mkdir(out, { mode: 0o700 });
  let priorScope;
  let stage = 'consent-input-invalid';
  let report, grant;
  try {
    const token = environment(env, 'INVENTORY_TOKEN');
    const [previous, consent] = await Promise.all([
      opts.previous ? readPrivateJson(opts.previous) : null, opts.standing ? readPrivateJson(opts.standing) : null
    ]);
    if (opts.previous) {
      const scope = readGrant(previous);
      if (scope.accountId !== identity.accountId || scope.service !== identity.service)
        throw new Error('Previous grant belongs to a different account or service.');
      priorScope = scope;
    }
    const standing = opts.standing ? readStanding(consent, [...companies][0], previous) : null;
    if (standing && opts.receipt && !sameSet(opts.receipt.map(p => resolve(p)), [...new Set(standing.targets.map(t => t.receipt))]))
      throw new Error('Receipt inputs differ from the exact standing file set.');
    const routeHosts = [...new Set([...(opts['route-host'] ?? []), ...(priorScope?.targets ?? []).flatMap(row => row.hosts)])];
    stage = 'inventory-unavailable';
    const discovery = await discover(identity, { cataloguePath: opts['catalogue-file'], routeHosts }, env);
    await writePrivateJson(join(out, 'inventory.json'), discovery);
    stage = 'scope-unverified';
    if (previous) assertMatchingScope(previous, discovery);
    let owners;
    if (standing) owners = await readBoundOwners(standing);
    else {
      try {
        const rows = opts.receipt ? await loadReceipts(opts.receipt, companies) : [];
        owners = { rows, issues: [] };
      } catch { owners = { rows: [], issues: [{ reason: 'owner-input-unavailable' }] }; }
    }
    const { report: receiptReport } = await joinReceipts(discovery, owners.rows, token);
    ({ report, grant } = await reconcileFleet(discovery, opts, receiptReport, previous, owners, standing, token));
  } catch (error) {
    await writePrivateJson(join(out, 'report.json'), { version: 1, ...identity, companies: [...companies].sort(),
      state: 'held', approved: false, checkedAt: Date.now(), holds: [{ reason: stage }],
      previousTargets: priorScope?.targets ?? [], confirmedTargets: [] });
    throw error;
  }
  await writePrivateJson(join(out, 'report.json'), report);
  if (grant) await writePrivateJson(join(out, 'grant.json'), grant);
  return { directory: out, state: report.state, approved: report.approved, targets: grant?.targets.length ?? 0,
    holds: report.holds.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runFleet(process.argv.slice(2)).then(result => {
    console.log(result.help ?? JSON.stringify(result));
    if (result.state === 'held') process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
