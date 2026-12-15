import {managerAccess, managerPrefix} from './manager-token.mjs';
const encoder = new TextEncoder();
const prefix = 'resist-status-v1.';
const scriptName = /^[A-Za-z0-9_-]{1,255}$/;
const strongKey = value => typeof value === 'string' && value.length >= 32 && value.length <= 2040;

export async function deriveStatusToken(master, accountId, service, script) {
  if (!strongKey(master) || master.startsWith(prefix) || typeof accountId !== 'string' || !/^[a-f0-9]{32}$/.test(accountId) ||
      typeof service !== 'string' || !scriptName.test(service) || typeof script !== 'string' || !scriptName.test(script)) throw new Error('Invalid status credential scope');
  const key = await crypto.subtle.importKey('raw', encoder.encode(master), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const input = JSON.stringify(['resist-status-v1', accountId, service, script]);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(input)));
  return prefix + Array.from(signature, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function operatorRole(request, env, config, statusScript, manager) {
  const admin = env.ADMIN_KEY;
  const broker = env.REPAIR_FEED_KEY;
  if (!strongKey(admin) || admin.startsWith(prefix) || admin.startsWith(managerPrefix) ||
      (strongKey(broker) && (broker === admin || broker.startsWith(prefix) || broker.startsWith(managerPrefix)))) return 'misconfigured';
  const header = request.headers.get('Authorization');
  if (!header || header.length > 2048 || !header.startsWith('Bearer ')) return 'unknown';
  const token = header.slice(7);
  if (token.startsWith(managerPrefix)) {
    if (!strongKey(broker) || !manager) return 'unknown';
    return await managerAccess(token, broker, config, config.target(manager.script), manager.purpose) ?? 'unknown';
  }
  if (token.startsWith(prefix)) {
    if (!strongKey(broker) || !statusScript || !/^resist-status-v1\.[0-9a-f]{64}$/.test(token)) return 'unknown';
    const expected = await deriveStatusToken(broker, config.accountId, config.service, statusScript);
    return crypto.subtle.timingSafeEqual(encoder.encode(token), encoder.encode(expected)) ? 'target' : 'unknown';
  }
  const hash = text => crypto.subtle.digest('SHA-256', encoder.encode(text));
  const [supplied, adminHash, brokerHash] = await Promise.all([
    hash(token), hash(admin), strongKey(broker) ? hash(broker) : null,
  ]);
  if (crypto.subtle.timingSafeEqual(adminHash, supplied)) return 'admin';
  return brokerHash && crypto.subtle.timingSafeEqual(brokerHash, supplied) ? 'broker' : 'unknown';
}
