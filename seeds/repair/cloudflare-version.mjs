import {readDeployment} from '../inventory/deployment.mjs';
import {client} from '../inventory/provider.mjs';
import {validDeploymentPins} from '../runtime/authority-shape.mjs';
import {ReceiptMismatch} from './provider.mjs';

async function seedHealth(host, version, fetcher) {
  const reply = await fetcher('https://'+host+'/health', {method:'GET',redirect:'error',cache:'no-store',
    headers:{Accept:'application/json','Cache-Control':'no-cache'},signal:AbortSignal.timeout(10_000)});
  if (reply.status !== 200 || reply.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || !reply.body) {
    await reply.body?.cancel();
    throw Error('Version-bearing seed health unavailable');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of reply.body) {
    length += chunk.length;
    if (length > 8192) throw Error('Seed health response too large');
    chunks.push(chunk);
  }
  const health = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (health?.status !== 'ok' || health.ok !== true || health.deployment?.versionId !== version)
    throw Error('Seed health or serving version mismatch');
}

export function cloudflareVersionProvider(grant, token, fetcher) {
  const {accountId,script,activeVersion,deploymentId,preparedVersion} = grant;
  const root = '/accounts/'+accountId+'/workers';
  const path = root+'/scripts/'+script+'/deployments';
  const get = client(token,fetcher);
  const serving = async (expectedDeployment,expectedVersion) => {
    const pins = await readDeployment({accountId,script,token,fetcher});
    if (pins.deploymentId !== expectedDeployment || pins.activeVersion !== expectedVersion)
      throw new ReceiptMismatch('Cloudflare serving deployment or version changed');
  };
  const versionNumber = async id => {
    const {result} = await get('prepared release version',root+'/workers/'+script+'/versions/'+id);
    if (result?.id !== id || !Number.isSafeInteger(result.number) || result.number < 1)
      throw new ReceiptMismatch('Cloudflare version identity mismatch');
    return result.number;
  };
  return {
    baseline: () => seedHealth(grant.healthHost,activeVersion,fetcher),
    async preflight() {
      const [prior,next] = await Promise.all([versionNumber(activeVersion),versionNumber(preparedVersion)]);
      if (next <= prior) throw new ReceiptMismatch('Prepared release must be a newer Worker version');
      await serving(deploymentId,activeVersion);
    },
    async dispatch() {
      const reply = await fetcher('https://api.cloudflare.com/client/v4'+path,{method:'POST',redirect:'error',
        headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},
        signal:AbortSignal.timeout(15_000),
        body:JSON.stringify({strategy:'percentage',versions:[{version_id:preparedVersion,percentage:100}]})});
      if (reply.status !== 200) throw Error('Cloudflare deployment request failed (HTTP '+reply.status+')');
      const {success,errors,result} = await reply.json();
      if (success !== true || !Array.isArray(errors) || errors.length || !result ||
          !validDeploymentPins({deploymentId:result.id,activeVersion:preparedVersion}) || result.id === deploymentId ||
          result.strategy !== 'percentage' || !Array.isArray(result.versions) || result.versions.length !== 1 ||
          result.versions[0]?.version_id !== preparedVersion || result.versions[0]?.percentage !== 100)
        throw new ReceiptMismatch('Unconfirmed Cloudflare deployment write');
      return result.id;
    },
    async receipt(id) {
      try {
        await serving(id,preparedVersion);
        await seedHealth(grant.healthHost,preparedVersion,fetcher);
        await serving(id,preparedVersion);
      } catch {
        return 'verification-unknown';
      }
      return 'deployment-verified';
    }
  };
}
