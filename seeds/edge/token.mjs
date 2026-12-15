const encoder = new TextEncoder();
const scriptName = /^[A-Za-z0-9_-]{1,255}$/;
const label = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const httpsPrefix = 'resist-https-v1.';

export async function signFields(secret, fields) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify(fields)));
  return Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('');
}

function assertScope(accountId, script) {
  if (typeof accountId !== 'string' || !/^[0-9a-f]{32}$/.test(accountId) ||
      typeof script !== 'string' || !scriptName.test(script)) throw new Error('Invalid ingress configuration');
}

function assertMaster(master) {
  if (typeof master !== 'string' || master.length < 32 || master.length > 1024) {
    throw new Error('Invalid ingress configuration');
  }
}

export function httpsScope(accountId, service, adminHost, script) {
  assertScope(accountId, script);
  const labels = typeof adminHost === 'string' ? adminHost.split('.') : [];
  if (labels.length !== 4 || labels[0] !== service || !label.test(service) || !label.test(labels[1]) ||
      labels[2] !== 'workers' || labels[3] !== 'dev' || service === script) throw new Error('Invalid HTTPS ingress scope');
  return Object.freeze({accountId, service, adminHost, script});
}

export async function deriveIngressToken(master, accountId, script) {
  assertMaster(master);
  assertScope(accountId, script);
  return signFields(master, ['seed-ingress-token-v1', accountId, script]);
}

export async function deriveHttpsToken(master, accountId, service, adminHost, script) {
  assertMaster(master);
  httpsScope(accountId, service, adminHost, script);
  return httpsPrefix + await signFields(master, [httpsPrefix, accountId, service, adminHost, script]);
}

export function deriveActorSecret(token, script) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw new Error('Invalid seed binding');
  return signFields(token, ['seed-ingress-actor-v1', script]);
}

export function deriveHttpsActorSecret(token, script) {
  if (typeof token !== 'string' || !/^resist-https-v1\.[0-9a-f]{64}$/.test(token)) throw new Error('Invalid HTTPS ingress key');
  return signFields(token, ['seed-https-actor-v1', script]);
}
