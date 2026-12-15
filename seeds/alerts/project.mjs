function value(ok, v) {
  if (!ok) throw new TypeError('Invalid alert event');
  return v;
}
const uuid = (v) =>
  value(
    typeof v === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v) && v.length === 36,
    v,
  );
const integer = (v) => value(Number.isSafeInteger(v) && v >= 0, v);
const choice = (v, options) => value(options.includes(v), v);

// Reconstruct the event on the receiving side of the script/account boundary.
// Silently dropping extra fields also prevents accidentally retaining new Engine fields.
export function project(e) {
  const type = choice(e.type, ['alert', 'action', 'repair']);
  const base = { type, id: uuid(e.id), at: integer(e.at) };
  if (type === 'repair') {
    return {
      ...base,
      kind: choice(e.kind, ['shared-cache-cookie']),
      outcome: choice(e.outcome, ['observed', 'repaired']),
      count: value(Number.isSafeInteger(e.count) && e.count > 0, e.count),
    };
  }
  if (type === 'action') {
    return {
      ...base,
      alertId: uuid(e.alertId),
      started: integer(e.started),
      expires: integer(e.expires),
      receipt: choice(e.receipt, [
        'active',
        'expired',
        'paused',
        'resumed',
        'released',
        'recovered',
        'interrupted',
        'drift',
        'resynced',
        'policy-updated',
      ]),
      origin: choice(e.origin, ['deterministic', 'model']),
      limited: integer(e.limited),
    };
  }
  return {
    ...base,
    kind: choice(e.kind, ['denials', 'rate', 'errors', 'surge']),
    source: choice(e.source, ['edge', 'tail', 'periodic']),
    model: choice(e.model, [
      'pending',
      'budget',
      'unrequested',
      'observe',
      'escalate',
      'throttle',
      'ineligible',
      'invalid',
      'invalidated',
      'timed-out',
      'unavailable',
    ]),
    reason: choice(e.reason, [
      null,
      'repeated-rejections',
      'service-fault',
      'mixed-traffic',
      'too-little-evidence',
      'unusual-volume',
    ]),
    actionId: e.actionId === null ? null : uuid(e.actionId),
    requests: integer(e.requests),
    denials: integer(e.denials),
    errors: integer(e.errors),
    spanMs: integer(e.spanMs),
  };
}
