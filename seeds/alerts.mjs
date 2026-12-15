export { AlertPublisher } from './alerts/publisher.mjs';
export { AlertFeed } from './alerts/feed.mjs';

function integer(params, key, fallback, max) {
  if (!params.has(key)) return fallback;
  const value = params.get(key);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > max || String(n) !== value) {
    throw new TypeError('Invalid alert cursor or wait');
  }
  return n;
}

export function parseAlertQuery(params) {
  for (const key of params.keys()) {
    if (!['after', 'wait'].includes(key) || params.getAll(key).length !== 1) {
      throw new TypeError('Invalid alert query');
    }
  }
  return {
    after: integer(params, 'after', 0, Number.MAX_SAFE_INTEGER),
    wait: integer(params, 'wait', 25, 25),
  };
}
