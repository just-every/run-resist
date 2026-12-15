import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {discover} from '../cli/discovery.mjs';
import {readGrant} from '../cli/grant.mjs';
import {readPrivateJson, writePrivateJson} from '../cli/private-files.mjs';
import {previousReceipt, verifySchedules} from '../deploy/custody.mjs';
import {serving} from '../deploy/verify.mjs';
import {accountHealth} from '../doctor/account.mjs';
import {readStatus} from '../doctor/status.mjs';
import {targetHealth} from '../doctor/target.mjs';
import {readBoundOwners} from '../fleet/owner-files.mjs';
import {reconcileFleet} from '../fleet/reconcile.mjs';
import {readStanding} from '../fleet/standing.mjs';
import {joinReceipts} from '../receipts/join.mjs';
import {policyDigest} from '../runtime/authority-shape.mjs';
import {digest} from '../site/deploy/grant.mjs';
import {authorize} from './business.mjs';
import {exists, requireInput, step} from './state.mjs';

const run = promisify(execFile);
const deploy = fileURLToPath(new URL('../deploy.mjs', import.meta.url));

async function reconcile(ctx, prior) {
  const {standing, defender} = ctx;
  const {accountId, service, company} = readStanding(standing, standing.company, prior);
  const token = defender.INVENTORY_TOKEN;
  const owners = await readBoundOwners(standing);
  requireInput(!owners.issues.length, 'Restore the completed, healthy, unlocked owner release receipts at their approved paths.');
  const discovery = await discover({accountId, service}, {routeHosts:standing.targets.flatMap(t => t.hosts)}, defender);
  requireInput(discovery.adminHost === prior.adminHost, 'Reconcile the approved defender hostname with the account namespace.');
  const {report:claims} = await joinReceipts(discovery, owners.rows, token);
  const {grant, report} = await reconcileFleet(discovery, {company:[company]}, claims, prior, owners, standing, token);
  requireInput(grant?.approved && !report.holds.length,
    'Reconcile held release receipts, host assignments and single serving versions with fleet before updating any Worker.');
  return {grant, check:owners.check, changed:report.changes.some(row => row.change !== 'unchanged')};
}

async function deployDefender(ctx, journal, approved, previous, readers) {
  const {data, save, out} = journal;
  const manifest = await writePrivateJson(join(out, 'grant.json'), approved);
  const directory = join(out, 'defender');
  data.attempt = {manifest, directory, readers};
  await save();
  await run(process.execPath, [deploy, '--manifest', manifest, '--out', directory, '--apply',
    ...(previous ? ['--previous', previous] : [])], {env:{...ctx.defender, PATH:process.env.PATH}, timeout:660000});
}

// Advance only from the deployer's authenticated receipt. An uncertain write
// never becomes permission to reserve a new service or repeat a publication.
async function resume(ctx, journal) {
  const {data, save} = journal;
  const {manifest, directory} = data.attempt;
  let file = join(directory, 'receipt.json');
  const upload = join(directory, 'uploaded.json');
  if (!await exists(file) && await exists(upload)) {
    const raw = await readPrivateJson(manifest);
    const policy = readGrant(raw, {approved:true});
    const record = await previousReceipt(upload, policy, ctx.defender, raw.sourceObservedAt);
    requireInput(record.state === 'uploaded', 'Restore the interrupted publication’s signed uploaded stage.');
    await authorize(ctx);
    const out = join(journal.out, 'verification');
    // Verification only. The subprocess receives no deployment credential.
    const {INVENTORY_TOKEN, ADMIN_KEY} = ctx.defender;
    await step('Recheck the uploaded defender version and operator status before recovering its signed receipt.', () =>
      run(process.execPath, [deploy, '--manifest', manifest, '--out', out, '--apply', '--previous', upload],
        {env:{INVENTORY_TOKEN, ADMIN_KEY}, timeout:180000}));
    file = join(out, 'receipt.json');
  }
  if (!await exists(file)) {
    requireInput(!await exists(join(directory, 'attempt.json')),
      'Recover the interrupted defender publication from its private deploy stages. Verify uploaded.json before another apply.');
  } else {
    const record = await previousReceipt(file, readGrant(await readPrivateJson(manifest), {approved:true}), ctx.defender);
    requireInput(record?.state === 'verified', 'Recover the defender’s verified custody receipt.');
    data.defender = {manifest, receipt:file, readers:data.attempt.readers};
  }
  delete data.attempt;
  await save();
}

export async function observe(ctx, journal) {
  const {data, save} = journal;
  if (data.attempt) await resume(ctx, journal);
  const prior = data.defender ? await readPrivateJson(data.defender.manifest) : ctx.manifest;
  const previous = data.defender?.receipt ?? ctx.config.defenderReceipt;
  const previousPolicy = readGrant(prior, {approved:true});
  const old = await previousReceipt(previous, previousPolicy, ctx.defender);
  requireInput(!old || old.state === 'verified' && await policyDigest(old.policy) === await policyDigest(previousPolicy),
    'Use the last verified receipt and exact approved manifest for this defender.');
  const {grant, changed, check} = await reconcile(ctx, prior);
  const readers = digest(JSON.stringify([ctx.defender.INVENTORY_TOKEN, ctx.defender.ANALYTICS_TOKEN]));
  if (!old || changed || !old.keyCommitments.feed || data.defender && data.defender.readers !== readers) {
    await authorize(ctx);
    requireInput(await check(), 'The app release changed during reconciliation. Run again after the release lock closes.');
    await step('Inspect the defender deploy stages, publication authority, Workers AI, Durable Objects and cron access before resuming.',
      () => deployDefender(ctx, journal, grant, previous, readers));
    await resume(ctx, journal);
  }
  const manifest = data.defender ? await readPrivateJson(data.defender.manifest) : prior;
  const policy = readGrant(manifest, {approved:true});
  const receipt = await previousReceipt(data.defender?.receipt ?? previous, policy, ctx.defender);
  requireInput(receipt?.state === 'verified' && await policyDigest(receipt.policy) === await policyDigest(readGrant(grant)),
    'Reconcile the defender’s signed custody with the approved enrollment.');
  const token = ctx.defender.INVENTORY_TOKEN;
  await Promise.all([serving(policy, token, receipt.workerId, receipt.activeVersion, receipt.deploymentId),
    verifySchedules(policy, token, receipt.schedules)]);
  if (!data.defender) {
    data.defender = {manifest:ctx.config.defender, receipt:previous, readers};
    await save();
  }
  journal.result.enrolled = policy.targets.length;
  const status = await readStatus(policy, ctx.defender, policy.targets, policy.targets.length + 1, false);
  const at = Date.now();
  const account = accountHealth(status.account, policy, at);
  const roster = new Map(status.account?.body?.scripts?.map(row => [row.script, row]));
  const targets = policy.targets.map(t => targetHealth(t, status.status.get(t.script), account, 'observe', at, roster.get(t.script)));
  requireInput(!account.reasons.length && account.schedule.lastScheduledAt >= receipt.uploadedAt &&
    status.account.body.policyDigest === await policyDigest(policy) &&
    targets.every(t => t.ready?.observe && !t.paused && t.serving === 'matched' &&
      t.validUntil > at && t.checkGeneration >= receipt.uploadedAt),
    'Wait for a fresh scheduled defender check and complete delivery. Inspect doctor for enrollment, serving-pin, pause or source gaps.');
  journal.result.observing = targets.length;
  journal.result.realTime = targets.filter(t => t.ready.realTime).length;
  journal.result.noRow = targets.filter(t => t.telemetry.periodic.state === 'no-row').length;
  return {manifest, policy, targets, workerId:receipt.workerId, check};
}
