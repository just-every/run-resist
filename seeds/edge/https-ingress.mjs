import {ledgerStub} from '../runtime/policy.mjs';
import {projectIngress} from './service.mjs';
import {deriveHttpsToken, httpsScope} from './token.mjs';
import {equalMac, readProof, readText, signDelivery, signReceipt} from './https-protocol.mjs';

const pathPattern = /^\/v1\/ingress\/([A-Za-z0-9_-]{1,255})\/(admit|repairGrant|record)$/;
const headers = {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'};
const reject = status => new Response(null, {status, headers});

export async function httpsIngress(request, env, policy, url) {
  const match = pathPattern.exec(url.pathname);
  if (!match || request.url !== 'https://' + policy.adminHost + url.pathname) return reject(404);
  if (request.method !== 'POST') return reject(405);
  const proof = readProof(request.headers.get('authorization'));
  if (!proof) return reject(403);
  const [, script, operation] = match;
  let body;
  try { body = await readText(request, 1024, 1000); }
  catch { return reject(400); }
  try {
    if (script === policy.service) return reject(403);
    const scope = httpsScope(policy.accountId, policy.service, policy.adminHost, script);
    const token = await deriveHttpsToken(env.IP_KEY, scope.accountId, scope.service, scope.adminHost, script);
    const mac = await signDelivery(token, scope, url.pathname, body, proof);
    if (!equalMac(mac, proof.mac) || !policy.target(script)) return reject(403);
    let input;
    try {
      const data = JSON.parse(body);
      if (data?.script !== script) return reject(403);
      input = projectIngress(operation, data).input;
    } catch { return reject(400); }
    const result = await ledgerStub(env, script).deliverHttps(script, operation, input, proof.at, proof.nonce);
    if (result.status !== 200) return reject(result.status);
    const status = operation === 'record' ? 204 : 200;
    const content = status === 204 ? '' : JSON.stringify(result.value);
    const receipt = await signReceipt(token, mac, status, content);
    return new Response(status === 204 ? null : content, {status,
      headers: {...headers, 'content-type': 'application/json', 'resist-ingress-receipt': receipt}});
  } catch { return reject(503); }
}
