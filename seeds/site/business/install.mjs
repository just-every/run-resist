import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {receipt} from '../deploy/grant.mjs';
import {publish} from '../deploy/publish.mjs';
import {readPair, submitReport} from './client.mjs';
import {checkPair, pairedReport} from './prepare.mjs';

export async function checkInstallPair(pair) {
  const {env, grantId, grant} = pair;
  if (env.RER_BUSINESS_GRANT !== grantId || env.CLOUDFLARE_ACCOUNT_ID !== grant.accountId) {
    throw new Error('Run paired deployment under rer business run --grant with the same approved grant and account.');
  }
  return checkPair({...await readPair(env), ...pair});
}

// Only poll the public health endpoint. Provider identity, owner, version and
// roster are checked again through the ordinary read-only verification path.
async function waitForSample({grant, fetcher}, uploaded, deadline) {
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return false;
    try {
      const response = await fetcher(grant.origin + '/health', {method:'GET', redirect:'error', cache:'no-store',
        signal:AbortSignal.timeout(Math.min(5_000, remaining))});
      if (response.ok) {
        const sample = await response.json();
        if (sample.ready === true && sample.version === uploaded.revision &&
            Number.isSafeInteger(sample.checkedAt) && sample.checkedAt >= uploaded.publishedAt) return true;
      } else {
        await response.body?.cancel();
      }
    } catch { /* A read can fail during propagation. Keep the signed uploaded receipt. */ }
    await delay(Math.min(8_000, Math.max(0, deadline - Date.now())));
  }
}

export async function finishInstall(result, options, pair, deadline) {
  const {grant, access, out} = options;
  let verified = result;
  if (result.state === 'awaiting-sample' && !options.verifyOnly) {
    const uploaded = await receipt(result.receipt, grant, access.SESSION_SECRET);
    if (!await waitForSample(options, uploaded, deadline)) return result;
    const confirmDir = join(out, 'business-verification');
    await mkdir(confirmDir, {mode:0o700});
    verified = await publish({...options, out:confirmDir, prior:uploaded, rollback:undefined,
      formerGrant:undefined, verifyOnly:true});
  }
  if (verified.state !== 'verified') return verified;
  try {
    const release = await receipt(verified.receipt, grant, access.SESSION_SECRET);
    const report = pairedReport({...pair, ...await readPair(pair.env), release});
    const business = await submitReport(report, pair.env, grant.businessId);
    return {...verified, business};
  } catch (error) {
    throw new Error('Site verification succeeded. ' + error.message + ' Verified receipt: ' + verified.receipt);
  }
}
