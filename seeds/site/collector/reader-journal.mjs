import {managerCursor, maxManagerLifetime} from '../../runtime/manager-token.mjs';

const retained = 64;
const receipts = ['active', 'expired', 'paused', 'resumed', 'released', 'recovered', 'interrupted', 'drift', 'resynced', 'policy-updated'];

function choice(value, allowed) {
  if (!allowed.includes(value)) throw new Error('Unrecognized manager receipt.');
  return value;
}

function project(event, earliest, now) {
  const {at, type} = event;
  if (!Number.isSafeInteger(at) || at < earliest || at > now) throw new Error('Invalid manager receipt time.');
  if (type === 'alert') return {type, at, kind:choice(event.kind, ['denials', 'rate', 'errors', 'surge']),
    source:choice(event.source, ['edge', 'tail', 'periodic'])};
  if (type === 'action') return {type, at, receipt:choice(event.receipt, receipts), origin:choice(event.origin, ['deterministic', 'model'])};
  if (type === 'repair') return {type, at, kind:choice(event.kind, ['shared-cache-cookie']), outcome:choice(event.outcome, ['observed', 'repaired'])};
  throw new Error('Unrecognized manager receipt.');
}

export function appendPage(page, {script, nonce, expires, previous, after}, now) {
  const validCursor = value => typeof value === 'string' && managerCursor.test(value) && value.startsWith(nonce + '.');
  if (page?.script !== script || ![null, 'retention', 'cursor-unavailable'].includes(page.gap) ||
      !Array.isArray(page.events) || page.events.length > 64 ||
      page.events.some(event => !validCursor(event?.cursor) || (!page.gap && event.cursor === after)) ||
      new Set(page.events.map(event => event.cursor)).size !== page.events.length ||
      page.cursor !== (page.events.at(-1)?.cursor ?? (page.gap ? null : after))) {
    throw new Error('Invalid manager journal.');
  }
  const events = page.events.map(event => project(event, expires - maxManagerLifetime, now));
  const combined = page.gap ? events : [...(previous?.events ?? []), ...events];
  return {cursor:page.cursor, events:combined.slice(-retained),
    gap:Boolean(page.gap || previous?.gap || combined.length > retained)};
}

// Manager data comes from a credentialed endpoint. Limit decoded bytes even
// when Content-Length is absent or names only a compressed representation.
export async function readJson(response) {
  const limit = 32 * 1024;
  if (response.status !== 200 || response.redirected || !response.body ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('Manager read unavailable.');
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      if (size + value.length > limit) {
        await reader.cancel();
        throw new Error('Manager response exceeds limit.');
      }
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes.subarray(0, size)));
}
