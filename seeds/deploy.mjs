#!/usr/bin/env node
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {assessGrant, assertMatchingScope, readDiscovery} from './cli/discovery.mjs';
import {readGrantInventory, verifyDeploymentPins} from './cli/deployments.mjs';
import {readGrant} from './cli/grant.mjs';
import {packageProject} from './cli/package.mjs';
import {privatePath, readPrivateJson, writePrivateJson} from './cli/private-files.mjs';
import {checkRemovedHosts, credentials, keyCommitments, previousReceipt, requireFact, reserve, seal, serviceTag, verificationReaders, verifySchedules, workerIdentity} from './deploy/custody.mjs';
import {serving, VerificationGap, verifyInstallation} from './deploy/verify.mjs';
import {lockedWrangler, runWrangler} from './deploy/wrangler.mjs';

const help = `resist-seeds deploy --manifest PRIVATE_GRANT --out NEW_DIR [--dry-run | --apply] [--previous PRIVATE_RECEIPT]
                    [--discovery PRIVATE_DISCOVERY]

By default, validate the grant and compile a private Worker using the installed, pinned Wrangler.
A proposed observe-only grant is a rehearsal. Use --discovery for an offline observe-only dry run.
--apply requires explicit approval, fresh inventory, and separate CLOUDFLARE_API_TOKEN, INVENTORY_TOKEN,
ANALYTICS_TOKEN, ADMIN_KEY and IP_KEY. REPAIR_FEED_KEY is optional. Apply uses Linux or macOS /dev/fd.
Provide the last receipt.json for updates. With uploaded.json only INVENTORY_TOKEN and ADMIN_KEY are needed to finish verification.
Read seeds/deploy/README.md for account permissions, custody, recovery and receipt details.`;
function parse(argv) {
  if (argv.length === 1 && ['--help','-h'].includes(argv[0])) return;
  const options = Object.fromEntries(['manifest','out','previous','discovery'].map(k => [k, {type: 'string'}]));
  options.apply = {type: 'boolean'};
  options['dry-run'] = {type: 'boolean'};
  let args;
  try {
    const parsed = parseArgs({args: argv, options, tokens: true});
    requireFact(new Set(parsed.tokens.map(t => t.name)).size === parsed.tokens.length);
    args = parsed.values;
  } catch { throw new Error('Invalid or repeated deploy option. Use resist-seeds deploy --help.'); }
  requireFact(args.manifest && args.out && (!args.apply || (!args.discovery && !args['dry-run'])) && (!args.previous || args.apply),
    'Provide --manifest and --out. --discovery is dry-run only and --previous requires --apply.');
  return args;
}

async function inspect(policy, path, env) {
  let inventory;
  if (path) {
    requireFact(policy.targets.every(t => t.mode === 'observe'), 'Enforcement requires live provider validation.');
    const discovery = readDiscovery(await readPrivateJson(path));
    assertMatchingScope(policy, discovery);
    inventory = discovery.inventory;
  } else {
    inventory = await readGrantInventory(policy, env);
  }
  const check = await verifyDeploymentPins(policy, assessGrant(policy, inventory), env, {offline: Boolean(path)});
  return {inventory, check};
}

async function validatedInventory(policy, path, env) {
  const {inventory, check} = await inspect(policy, path, env);
  requireFact(!check.issues.length && check.valid.length === policy.targets.length,
    'Target revision, host or serving deployment is unverified. Run validate to inspect the drift.');
  return {inventory, check};
}

const record = (out, name, payload, access) => writePrivateJson(join(out, name), seal(payload, access.secrets.ADMIN_KEY));

async function publish(out, project, policy, env, access, old, sourceObservedAt) {
  // Check again after compilation, as close as possible to the write.
  const {inventory} = await validatedInventory(policy, null, env);
  const token = access.secrets.INVENTORY_TOKEN;
  const present = inventory.scripts.find(row => row.script === policy.service);
  let workerId = old?.workerId;
  let expectedTag;
  if (old) {
    requireFact(present?.workersDevHost === policy.adminHost, 'Previous defender is absent or its hostname changed.');
    const {worker} = await serving(policy, token, workerId, old.activeVersion, old.deploymentId);
    await checkRemovedHosts(old.policy, policy, token, worker);
    await verifySchedules(policy, token, old.schedules);
    expectedTag = await serviceTag(policy, token);
  } else {
    requireFact(!present && !inventory.undeployed.includes(policy.service), 'Worker name is already occupied. Updates require its verified custody receipt.');
  }
  const config = JSON.parse(await readFile(join(project, 'wrangler.json'), 'utf8'));
  const schedules = config.triggers.crons;
  const startedAt = Date.now();
  await record(out, 'attempt.json', {schema: 2, state: 'attempt', policy, startedAt, workerId: workerId ?? null,
    previousVersion: old?.activeVersion ?? null, previousDeployment: old?.deploymentId ?? null}, access);
  if (!old) {
    workerId = await reserve(policy, access.deploy);
    await record(out, 'reservation.json', {schema: 2, state: 'reserved', policy, workerId, startedAt}, access);
    await workerIdentity(policy, token, workerId, {deployed: false});
  } else {
    await serving(policy, token, workerId, old.activeVersion, old.deploymentId);
  }
  const {version} = await runWrangler(project, policy, access, expectedTag);
  requireFact(version !== old?.activeVersion, 'Wrangler did not establish a new version. Inspect deployment history.');
  const uploaded = {schema: 2, state: 'uploaded', policy, workerId, activeVersion: version, uploadedAt: Date.now(),
    sourceObservedAt, keyCommitments: keyCommitments(policy, access.secrets), schedules};
  await record(out, 'uploaded.json', uploaded, access);
  return complete(out, uploaded, access);
}

async function complete(out, uploaded, access, targetGaps = {}) {
  let verified;
  try {
    verified = await verifyInstallation(uploaded, access);
  } catch (error) {
    const gap = error instanceof VerificationGap ? error.message : 'unavailable';
    await record(out, 'verification-gap.json', {...uploaded, state: 'verification-gap', gap, checkedAt: Date.now()}, access);
    throw new Error('Upload recorded, verification incomplete (' + gap + '). Inspect provider and operator status. Use the original uploaded.json with --previous and the same grant to verify again without publishing.');
  }
  Object.assign(verified.gaps, targetGaps);
  const receipt = await record(out, 'receipt.json', verified, access);
  return {state: 'verified', receipt, workerId: verified.workerId, version: verified.activeVersion,
    deploymentId: verified.deploymentId, operationalGaps: verified.gaps};
}

async function main(argv, env) {
  const args = parse(argv);
  if (!args) return console.log(help);
  const grant = await readPrivateJson(args.manifest);
  const policy = readGrant(grant, {approved: Boolean(args.apply)});
  requireFact(grant.approved || policy.targets.every(t => t.mode === 'observe'), 'Unapproved rehearsals require observe-only targets.');
  const old = await previousReceipt(args.previous, policy, env, grant.sourceObservedAt);
  const out = await privatePath(args.out);
  if (old?.state === 'uploaded') {
    const access = verificationReaders(env);
    await mkdir(out, {mode: 0o700});
    let targetGaps = {};
    try {
      const {check} = await inspect(policy, null, env);
      if (check.issues.length) targetGaps.targets = check.issues;
    } catch {
      targetGaps.targetInventory = 'unavailable';
    }
    const result = await complete(out, old, access, targetGaps);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const access = args.apply ? credentials(env) : null;
  requireFact(!args.apply || ['linux','darwin'].includes(process.platform), 'Publication needs a POSIX private secret descriptor.');
  lockedWrangler();
  const {inventory, check} = await validatedInventory(policy, args.discovery, env);
  await mkdir(out, {mode: 0o700});
  const project = await packageProject(join(out, 'worker'), policy);
  if (!grant.approved) await writeFile(join(project, 'README.md'), '# Observe-only rehearsal\n\nThis bundle was compiled from an unapproved draft. Use the deploy command with a reviewed, approved grant for publication.\n');
  const bundle = await runWrangler(project, policy);
  const plan = {state: grant.approved ? 'dry-run' : 'unapproved-rehearsal', approved: grant.approved,
    inventory: args.discovery ? 'saved-discovery' : 'live', inventoryObservedAt: inventory.observedAt,
    pinVerification: check.pinVerification,
    service: policy.service, targets: policy.targets.length, bundleBytes: bundle.bytes, directory: project};
  await writePrivateJson(join(out, 'plan.json'), plan);
  const result = args.apply ? await publish(out, project, policy, env, access, old, grant.sourceObservedAt) : plan;
  console.log(JSON.stringify(result, null, 2));
}

main(process.argv.slice(2), process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
