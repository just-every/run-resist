import {join} from 'node:path';
import {issueManager} from '../cli/manager.mjs';
import {operatorRequest} from '../cli/operators.mjs';
import {readPrivateJson, readPrivateText, writePrivateText} from '../cli/private-files.mjs';
import {policyDigest} from '../runtime/authority-shape.mjs';
import {parseReaders, readerIdentity} from '../site/collector/readers.mjs';
import {digest} from '../site/deploy/grant.mjs';
import {authorize} from './business.mjs';
import {requireInput} from './state.mjs';

async function current(entries, observed) {
  for (const {grant, key} of entries) {
    const {script} = grant.targets[0];
    const {expires} = readerIdentity(key);
    if (expires < Date.now() + 6 * 3600_000) return false;
    const proof = observed.targets.find(t => t.script === script);
    try {
      const status = await operatorRequest(grant, grant.adminHost, {MANAGER_TOKEN:key},
        '/v1/manager/' + script + '/status', 'GET', null, undefined, 'MANAGER_TOKEN');
      requireInput(status.script === script && status.mode === 'observe' && status.paused === false &&
        status.expires === expires && status.checkedAt === proof.checkGeneration && status.validUntil === proof.validUntil &&
        status.validUntil > Date.now(), 'Wait for matching manager status and a fresh scheduled delivery.');
    } catch (error) {
      if ([401,403].includes(error.status)) return false;
      throw error;
    }
  }
  return true;
}

export async function readers(ctx, {data, out, save, result}, observed) {
  const {policy, manifest, workerId} = observed;
  const enrollment = await policyDigest(policy);
  const prior = data.readers;
  const {business} = ctx.config;
  const authority = business && digest(JSON.stringify([business.id, business.grant, business.policySeq, ctx.issuer, ctx.agent]));
  if (prior?.enrollment === enrollment && prior.workerId === workerId && prior.authority === authority) {
    const raw = await readPrivateText(prior.path);
    requireInput(digest(raw) === prior.digest, 'Restore the private manager package matching the signed checkpoint.');
    const entries = parseReaders(raw, policy.accountId);
    if (await current(entries, observed)) return raw;
  }
  await authorize(ctx);
  requireInput(await observed.check(), 'The app release changed before reader issuance. Reconcile the owning release.');
  const entries = policy.targets.map(target => ({grant:{...manifest, targets:[target]}, key:'', workerId}));
  const keyBytes = 'resist-manager-v1.read.'.length + 32 + 1 + 13 + 1 + 64;
  requireInput(Buffer.byteLength(JSON.stringify(entries)) + entries.length * keyBytes <= 4096,
    'The approved manager package exceeds the one-secret capacity. Review a smaller complete roster before activation.');
  for (const [index, entry] of entries.entries()) {
    const directory = join(out, 'reader-' + index);
    await issueManager(policy, manifest, {script:entry.grant.targets[0].script, out:directory}, ctx.defender);
    entry.grant = await readPrivateJson(join(directory, 'grant.json'));
    entry.key = await readPrivateText(join(directory, 'reader.key'));
  }
  const raw = JSON.stringify(entries);
  requireInput(await current(parseReaders(raw, policy.accountId), observed),
    'Manager issuance was not confirmed. Recheck the issuer key, verification lease and reader registrations.');
  data.readers = {path:await writePrivateText(join(out, 'readers.json'), raw), digest:digest(raw),
    enrollment, workerId, authority, expires:Math.min(...entries.map(row => readerIdentity(row.key).expires))};
  if (prior) data.journalBoundary = Date.now();
  await save();
  result.readersRenewed = Boolean(prior);
  return raw;
}
