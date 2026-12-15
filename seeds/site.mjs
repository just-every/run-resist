#!/usr/bin/env node
import {mkdir, open, readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {buildSite} from '../scripts/seeds/site/build.mjs';
import {privatePath, readPrivateJson, writePrivateJson} from './cli/private-files.mjs';
import {access, digest, need, receipt, rosterChange, siteGrant} from './site/deploy/grant.mjs';
import {cron, provider} from './site/deploy/provider.mjs';
import {publish} from './site/deploy/publish.mjs';
import {checkInstallPair, finishInstall} from './site/business/install.mjs';

const help = `resist-seeds site --manifest PRIVATE_SITE_GRANT --out NEW_PRIVATE_DIR
                  [--dry-run | --apply | --verify] [--previous PRIVATE_RECEIPT]
                  [--business-session SESSION --business-grant GRANT [--requested-for EXACT_OUTSIDE_CHOICE]]
                  [--previous-manifest OLD_APPROVED_SCOPE | --rollback PRIVATE_VERIFIED_TARGET] [--open-owner]
resist-seeds site signin --manifest PRIVATE_SITE_GRANT --previous CURRENT_PRIVATE_RECEIPT

Build the private Resist Worker and D1 schema. The default writes local artifacts only.
--apply requires an approved grant and independent CLOUDFLARE_API_TOKEN, INVENTORY_TOKEN,
ANALYTICS_TOKEN, SESSION_SECRET. New installations reserve fresh names and claim the owner.
Business apply requires the paired session and grant. Supply both on --verify to register a currently verified site.
--open-owner on interactive apply delivers the short-lived native sign-in link to your terminal.
Use both approved manifests to change the same Business roster. Keep private stage receipts. Updates and rollback require the current uploaded or verified receipt.
--verify reads the provider and public health using a signed uploaded/verified receipt.
See seeds/site/deploy/README.md for the manifest, permissions, recovery and rollback.
To connect an optional manager reader, see seeds/site/deploy/readers.md.`;

export async function runSite(argv, env = process.env, fetcher = fetch) {
  const started = Date.now();
  if (argv.length === 1 && ['--help','-h'].includes(argv[0])) return {help};
  const options = Object.fromEntries(['manifest','out','previous','rollback','previous-manifest','business-session','business-grant','requested-for'].map(k => [k,{type:'string'}]));
  for (const key of ['dry-run','apply','verify','open-owner']) options[key] = {type:'boolean'};
  let values;
  try {
    const parsed = parseArgs({args:argv, options, tokens:true});
    need(new Set(parsed.tokens.map(token => token.name)).size === parsed.tokens.length);
    values = parsed.values;
  } catch { throw new Error('Invalid or repeated site option. Use resist-seeds site --help.'); }
  const {manifest, out:directory, apply, verify, previous, rollback} = values;
  need(manifest && directory && [values['dry-run'], apply, verify].filter(Boolean).length <= 1 &&
    (!previous || apply || verify) && (!verify || previous) && (!rollback || apply && previous),
    'Supply --manifest and --out. Use --previous for apply or verification, and --rollback with --apply and --previous.');
  const session = values['business-session'], grantId = values['business-grant'];
  const requestedFor = values['requested-for'];
  const paired = session !== undefined || grantId !== undefined || requestedFor !== undefined;
  need(!paired || (session && grantId && (apply || verify) && !values['open-owner'] && requestedFor !== ''),
    'Paired registration needs both --business-session and --business-grant with --apply or --verify.');
  if (values['open-owner']) {
    need(apply && process.stdin.isTTY && process.stdout.isTTY, '--open-owner needs --apply in an interactive terminal.');
    const tty = await open('/dev/tty', 'w');
    await tty.close();
  }
  const grant = siteGrant(await readPrivateJson(manifest), Boolean(apply || verify));
  const leased = Object.hasOwn(env, 'RER_BUSINESS_GRANT');
  if (leased && (apply || verify)) {
    need(grant.scopeMode === 'bindings' && grant.businessId, 'A Business lease requires a Business-tagged bindings grant.');
  }
  if ((apply && grant.businessId) || (leased && verify)) {
    need(paired, 'Supply the paired Business session and grant for this deployment or leased verification.');
  }
  const secrets = apply || verify ? access(env, verify, grant) : null;
  let formerGrant;
  if (values['previous-manifest']) {
    need(apply && previous && !rollback, 'A roster change needs --apply, --previous and --previous-manifest.');
    formerGrant = siteGrant(await readPrivateJson(values['previous-manifest']), true);
    rosterChange(formerGrant, grant);
  }
  const prior = await receipt(previous, grant, secrets?.SESSION_SECRET, formerGrant);
  const target = await receipt(rollback, grant, secrets?.SESSION_SECRET);
  if (formerGrant) {
    const current = ['uploaded','verified'].includes(prior.state) && prior.grantDigest === formerGrant.grantDigest;
    const resuming = ['updating','published'].includes(prior.state) && prior.grantDigest === grant.grantDigest &&
      prior.previous?.grantDigest === formerGrant.grantDigest;
    need(current || resuming, 'The receipt must authenticate the prior roster or this exact roster change in progress.');
  }
  const out = await privatePath(directory);
  await mkdir(out, {mode:0o700});
  const build = await buildSite(join(out,'worker'));
  const [code, sql] = await Promise.all([readFile(build.workerPath), readFile(build.schemaPath,'utf8')]);
  need(build.revision === digest(code), 'The downloaded or bundled Worker digest differs from its release.');
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  try { db.exec(sql); } finally { db.close(); }
  const plan = {state:'dry-run', revision:build.revision, schemaDigest:digest(sql), grantDigest:grant.grantDigest,
    service:grant.service, database:grant.database, origin:grant.origin, scopeMode:grant.scopeMode,
    ownerBindings:grant.bindings.targets.length, cron, previewUrls:false, customerRoutes:[], remoteWrites:0};
  const planPath = await writePrivateJson(join(out,'plan.json'), plan);
  if (!apply && !verify) return {state:'dry-run', revision:build.revision, plan:planPath};
  const pair = {grant, session, grantId, requestedFor, env};
  if (paired) pair.selectionId = await checkInstallPair(pair);
  const optionsForPublish = {grant, access:secrets, prior, rollback:target, verifyOnly:verify, build, out, fetcher, formerGrant};
  const result = await publish(optionsForPublish);
  if (paired) return finishInstall(result, optionsForPublish, pair, started + 180_000);
  if (values['open-owner']) {
    const {presentOwnerLink} = await import('./site/auth/signin.mjs');
    const current = await receipt(result.receipt, grant, secrets.SESSION_SECRET);
    await presentOwnerLink(provider(grant, secrets, fetcher), grant, current);
  }
  return result;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  // The installer consumes the reader itself. Source build tools must never inherit it.
  const env = {...process.env};
  delete process.env.RESIST_READERS;
  runSite(process.argv.slice(2), env).then(result => console.log(result.help ?? JSON.stringify(result, null, 2))).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
