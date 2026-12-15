import {enrollmentFingerprint} from './authority-shape.mjs';

export const managerPrefix = 'resist-manager-v1.';
export const maxManagerLifetime = 7 * 86_400_000;
export const managerCursor = /^[a-f0-9]{32}\.[a-f0-9]{32}$/;
const encoder = new TextEncoder();
const pattern = /^resist-manager-v1\.(open|read)\.([a-f0-9]{32})\.(\d{13})\.([a-f0-9]{64})$/;

export async function managerToken(master, policy, target, purpose, id, expires) {
  if (typeof master !== 'string' || master.length < 32 || master.length > 2040 ||
      master.startsWith('resist-status-v1.') || master.startsWith(managerPrefix)) throw new Error('Invalid manager issuer key.');
  const scope = await enrollmentFingerprint(policy, target);
  const header = managerPrefix + [purpose, id, expires].join('.');
  const key = await crypto.subtle.importKey('raw', encoder.encode(master), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(header + '.' + scope));
  return header + '.' + Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2, '0')).join('');
}

export async function managerAccess(token, master, policy, target, purpose) {
  const match = pattern.exec(token);
  const expires = Number(match?.[3]);
  const now = Date.now();
  if (!master || !target || !match || match[1] !== purpose || expires <= now || expires > now + maxManagerLifetime) return null;
  const expected = await managerToken(master, policy, target, purpose, match[2], expires);
  return crypto.subtle.timingSafeEqual(encoder.encode(expected), encoder.encode(token)) ? {id: match[2], expires} : null;
}
