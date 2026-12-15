import { gap, within } from './edge/delivery.mjs';

const MAX_TRACES = 128;
const MAX_PRODUCERS = 32;
const indexes = new WeakMap();
const failures = new Set(['exception', 'exceededCpu', 'exceededMemory', 'scriptNotFound',
  'killSwitch', 'daemonDown', 'loadShed']);

// A Tail invocation can include nested dispatch and service-binding traces.
// Attribute each HTTP invocation to its own platform-reported script. No
// producer-controlled log, exception text, tail attribute or URL is read.
function classify(trace) {
  const info = trace.event;
  if (!info || typeof info !== 'object' || !('request' in info)) return;
  const status = info.response?.status;
  if (failures.has(trace.outcome)) return 'error';
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    gap('tail-http-incomplete');
    return;
  }
  if (status >= 500) return 'error';
  if ([401, 403, 429].includes(status)) return 'denial';
  return 'other';
}

async function deliver(target, samples, ledgerFor) {
  samples.sort(([left, a], [right, b]) => left - right || a.localeCompare(b));
  // Classic Tail has no guaranteed invocation ID. Identical minimized
  // samples in the same millisecond conservatively coalesce on replay.
  const input = new TextEncoder().encode(JSON.stringify([target.script, target.revision, samples]));
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  const eventId = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  await ledgerFor(target).observe({
    source: 'tail', start: samples[0][0], end: samples.at(-1)[0],
    requests: samples.length, errors: samples.filter(([, kind]) => kind === 'error').length,
    denials: samples.filter(([, kind]) => kind === 'denial').length, eventId,
  });
}

export async function collectTail({ events, policy, ledgerFor }) {
  if (!Array.isArray(events)) throw new Error('Invalid Tail batch');
  const now = Date.now();
  let targets = indexes.get(policy);
  if (!targets) {
    targets = new Map(policy.targets.map(target => [target.script, target]));
    indexes.set(policy, targets);
  }
  const groups = new Map();
  if (events.length > MAX_TRACES) gap('tail-batch-cap', events.length - MAX_TRACES);
  for (const trace of events.slice(0, MAX_TRACES)) {
    if (!trace?.scriptName) {
      gap('tail-unattributed');
      continue;
    }
    const target = targets.get(trace.scriptName);
    if (!target || target.script === policy.service || trace.dispatchNamespace != null ||
        trace.preview != null || trace.durableObjectId != null ||
        (trace.entrypoint != null && trace.entrypoint !== 'default')) continue;
    const at = trace.eventTimestamp;
    if (!Number.isSafeInteger(at) || at <= now - 60_000 || at > now) {
      gap('tail-timestamp');
      continue;
    }
    const kind = classify(trace);
    if (!kind) continue;
    if (!groups.has(target)) {
      if (groups.size === MAX_PRODUCERS) {
        gap('tail-producer-cap');
        continue;
      }
      groups.set(target, []);
    }
    groups.get(target).push([at, kind]);
  }
  const deliveries = await Promise.allSettled(Array.from(groups,
    ([target, samples]) => within(deliver(target, samples, ledgerFor), 3000)));
  const failures = deliveries.filter(result => result.status === 'rejected').length;
  if (failures) {
    gap('tail-delivery', failures);
    throw new Error('Tail observation delivery incomplete');
  }
}
