import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { accountAlias, loadReceipts } from '../receipts/input.mjs';

const identity = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');

async function unchanged(path, stamp) {
  try {
    if (await realpath(path) !== path || identity(await lstat(path, { bigint: true })) !== stamp) return false;
    await lstat(path + '.lock');
    return false;
  } catch (error) {
    // A missing input also returns ENOENT. Only an absent sibling lock is acceptable.
    return error.code === 'ENOENT' && error.path === path + '.lock';
  }
}

function completeOwnerProof(doc, target, accountId, company, row) {
  if (row?.reason || row?.company !== company || row.accountAlias !== accountAlias(accountId) ||
      row.component !== target.component || row.host !== target.receiptHost ||
      row.pair !== JSON.stringify([company, accountAlias(accountId), target.project, target.environment])) return false;
  if (doc.kind === 'rer-deploy-owner-state') {
    const r = doc.receipt;
    return doc.worker === target.script && doc.accountId === accountId &&
      (doc.company === undefined || doc.company === company) && (doc.scope === undefined || doc.scope === company) &&
      r?.provider?.versionId?.toLowerCase() === row.version && r?.provider?.deploymentId?.toLowerCase() === row.deployment &&
      r.health?.ok === true && (r.health.versionId === undefined || r.health.versionId === row.version);
  }
  // An owner may publish an atomic current-release set from its own deployment pipeline.
  // Require affirmative post-deploy evidence and the full account ID at this trust boundary.
  const entries = Array.isArray(doc) ? doc : [doc];
  const records = entries.filter(r => r?.worker === target.script);
  return records.length === 1 && records.every(r => r.accountId === accountId && r.scope === company &&
    r.project === target.project && r.environment === target.environment &&
    r.component === target.component && r.publicHost === target.receiptHost &&
    r.ownerWorkerCreated === true && r.hasProviderReceipt === true && r.healthAtReceipt === true &&
    !r.pendingUpload && !r.pendingSecret && r.providerVersionId?.toLowerCase() === row.version &&
    r.providerDeploymentId?.toLowerCase() === row.deployment);
}

async function readBoundFile(path, targets, contract) {
  if (await realpath(path) !== path) throw new Error('Receipt path changed.');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.size > 8n * 1024n * 1024n || (stat.mode & 0o077n) ||
        (process.getuid && stat.uid !== BigInt(process.getuid()))) throw new Error('Untrusted receipt file.');
    const stamp = identity(stat);
    const rows = await loadReceipts([path], new Set([contract.company]));
    const doc = JSON.parse(await handle.readFile('utf8'));
    if (!await unchanged(path, stamp)) throw new Error('Receipt changed during read.');
    const issues = [];
    for (const target of targets) {
      const matches = rows.filter(row => row.script === target.script);
      if (matches.length !== 1 || !completeOwnerProof(doc, target, contract.accountId, contract.company, matches[0]))
        issues.push({ script: target.script, reason: 'standing-owner-receipt-mismatch' });
    }
    if (rows.some(row => !targets.some(t => t.script === row.script)))
      issues.push({ reason: 'unexpected-owner-receipt' });
    return { rows, issues, check: () => unchanged(path, stamp) };
  } finally { await handle.close(); }
}

export async function readBoundOwners(contract) {
  const files = Map.groupBy(contract.targets, target => target.receipt);
  const rows = [], issues = [], checks = [];
  for (const [path, targets] of files) {
    try {
      const input = await readBoundFile(path, targets, contract);
      rows.push(...input.rows);
      issues.push(...input.issues);
      checks.push(input.check);
    } catch {
      issues.push(...targets.map(({ script }) => ({ script, reason: 'standing-owner-file-unavailable' })));
    }
  }
  return { rows, issues, check: async () => (await Promise.all(checks.map(check => check()))).every(Boolean) };
}
