import {policyDigest} from '../runtime/authority-shape.mjs';
import {runOperator} from '../cli/operators.mjs';
import {readDeployment} from '../inventory.mjs';
import {requireFact, verifySchedules, workerIdentity} from './custody.mjs';

export async function serving(policy, token, workerId, activeVersion, deploymentId) {
  const [deployed, worker] = await Promise.all([
    readDeployment({accountId: policy.accountId, script: policy.service, token}),
    workerIdentity(policy, token, workerId, {deployed: true})
  ]);
  requireFact(deployed.activeVersion === activeVersion && (!deploymentId || deployed.deploymentId === deploymentId),
    'The active defender version or deployment differs from its custody receipt.');
  return {deployed, worker};
}

function freshIdentity(report, policy) {
  return report.accountId === policy.accountId && report.service === policy.service &&
    report.adminHost === policy.adminHost && Number.isSafeInteger(report.at) && Math.abs(Date.now() - report.at) <= 60_000;
}

export class VerificationGap extends Error {}
async function verifyStep(stage, fn) {
  try { return await fn(); }
  catch { throw new VerificationGap(stage); }
}

export async function verifyInstallation(uploaded, access) {
  const {policy, workerId, activeVersion} = uploaded;
  const token = access.secrets.INVENTORY_TOKEN;
  const {deployed} = await verifyStep('provider-identity-and-version', () => serving(policy, token, workerId, activeVersion));
  await verifyStep('cron-configuration', () => verifySchedules(policy, token, uploaded.schedules));
  await verifyStep('public-authentication', async () => {
    const url = 'https://' + policy.adminHost + '/v1/status';
    const publicReply = await fetch(url, {redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15_000)});
    await publicReply.body?.cancel();
    requireFact(publicReply.status === 401);
  });
  const options = {adminHost: policy.adminHost};
  await verifyStep('operator-check', async () => {
    const check = await runOperator('check', policy, options, access.secrets);
    requireFact(freshIdentity(check, policy));
  });
  const status = await verifyStep('operator-status-and-policy', async () => {
    const report = await runOperator('status', policy, options, access.secrets);
    requireFact(freshIdentity(report, policy) && report.policyDigest === await policyDigest(policy) && Array.isArray(report.scripts) &&
      report.gaps && typeof report.gaps === 'object');
    const enrolled = report.scripts.filter(row => row.enrollment !== 'unassigned');
    const observed = new Map(enrolled.map(row => [row.script, row.enrollment]));
    requireFact(enrolled.length === policy.targets.length && policy.targets.every(t => observed.get(t.script) === t.mode));
    return report;
  });
  // Preserve operational gaps without copying arbitrary remote fields into a receipt.
  const gaps = {};
  for (const key of ['schedulerUnconfirmed', 'awaitingFirstCheck', 'staleCheck', 'verification', 'ledgerFailures',
    'metricsWithoutRow', 'edgeWithoutReceipt', 'tailWithoutReceipt', 'edgeReceiptStale', 'tailReceiptStale']) {
    const v = status.gaps[key];
    if (v === true || Number.isSafeInteger(v) && v > 0) gaps[key] = v;
  }
  for (const key of ['inventory','periodic','perimeter']) {
    if (status.sources?.[key]?.state !== 'received') gaps[key] = true;
  }
  if (status.cycle?.state !== 'completed') gaps.delivery = true;
  if (status.health !== 'current') gaps.runtime = true;
  await verifyStep('final-serving-version', () => serving(policy, token, workerId, activeVersion, deployed.deploymentId));
  return {...uploaded, state: 'verified', deploymentId: deployed.deploymentId, verifiedAt: Date.now(), gaps};
}
