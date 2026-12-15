import {signFields} from './token.mjs';

export const ingressPrefix = '/v1/ingress/';
export const proofScheme = 'Resist-Ingress-v1';
export const maxAge = 10_000;
const futureSkew = 2_000;
const authorization = /^Resist-Ingress-v1 ([1-9]\d{12})\.([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([0-9a-f]{64})$/;

export function isIngressAuthorization(header) {
  return typeof header === 'string' && (header.startsWith(proofScheme + ' ') ||
    /^Bearer resist-https-v1\.[0-9a-f]{64}$/i.test(header));
}

export function fresh(at, now) {
  return Number.isSafeInteger(at) && at > now - maxAge && at <= now + futureSkew;
}

export function readProof(header) {
  const match = typeof header === 'string' && header.length < 150 && authorization.exec(header);
  if (match && fresh(Number(match[1]), Date.now())) return {at: Number(match[1]), nonce: match[2], mac: match[3]};
}

export function signDelivery(token, scope, path, body, {at, nonce}) {
  return signFields(token, [proofScheme, scope.accountId, scope.service, scope.adminHost, scope.script,
    'POST', path, 'application/json', at, nonce, body]);
}

// Read through EOF with a hard cap even when Content-Length is absent or misleading.
export async function readText(message, limit, timeout) {
  const length = message.headers.get('content-length');
  if (!message.body || message.headers.get('content-type') !== 'application/json' || message.headers.has('content-encoding') ||
      (length !== null && (!/^\d{1,10}$/.test(length) || Number(length) > limit))) throw new Error('Invalid ingress content');
  const reader = message.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    reader.cancel().catch(() => {});
  }, timeout);
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (timedOut) throw new Error('Ingress body deadline');
      if (done) break;
      if (size + value.byteLength > limit) {
        reader.cancel().catch(() => {});
        throw new Error('Ingress content too large');
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes.subarray(0, size));
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}

export function signReceipt(token, requestMac, status, body) {
  return signFields(token, ['resist-https-receipt-v1', requestMac, status, body]);
}

const encoder = new TextEncoder();
export function equalMac(expected, supplied) {
  return typeof supplied === 'string' && /^[0-9a-f]{64}$/.test(supplied) &&
    crypto.subtle.timingSafeEqual(encoder.encode(expected), encoder.encode(supplied));
}
