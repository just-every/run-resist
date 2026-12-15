import { fresh } from '../../doctor/account.mjs';
import { verifiedUsageTarget } from '../../doctor/usage.mjs';
import { MODEL } from '../../model.mjs';
import { onDevice } from '../usage/rates.mjs';
import { TICK } from '../../runtime/timing.mjs';
import { observation } from '../usage/observations.mjs';

export function currentAccount(account, now) {
  return account?.identity === 'matched' && fresh(account.checkedAt, now) &&
    !account.reasons.includes('account-status-stale');
}

export function ledgerAuthorized(row, account, now) {
  return verifiedUsageTarget(row, now) && (!account ||
    (currentAccount(account, now) && account.cycle?.generation === row.checkGeneration));
}

function sumBuckets(meter, field) {
  let total = 0;
  for (const row of meter.buckets.values()) {
    total += row[field];
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}

// Engine history survives changes to the same Worker name. Keep only receipts attributable to this enrollment.
export function scopedLedger(body, row, now, recorded) {
  const packet = body.usage;
  const modelKnown = packet?.model === MODEL || (recorded && packet?.model === onDevice.model);
  const measured = modelKnown && packet.scope === 'enrollment' && packet.asOf >= row.checkGeneration &&
    fresh(packet.asOf, now, TICK) ? observation({usage:packet, observedAt:row.checkedAt}, now) : null;
  const since = measured ? packet.since : row.checkGeneration;
  const after = rows => Array.isArray(rows) ? rows.filter(value => value?.at >= since && value.at <= now) : null;
  const out = body.outgoing;
  const outgoing = out?.firstAt >= since && out.firstAt <= out.lastAt && out.lastAt <= now ? out :
    out === null ? null : undefined;
  return {since, active:after(body.active), history:after(body.history), alerts:after(body.alerts),
    ...(outgoing !== undefined && {outgoing}), limited:measured ? sumBuckets(measured,'limitedRequests') : null,
    measuredRepairs:measured ? sumBuckets(measured,'repairs') : null,
    usage:measured ? packet : null, sources:body.sources};
}

export function scopedEvents(events, bodies, manager, targets, account, now) {
  const allowed = new Set(targets.filter(row => row.status !== 'access-denied' &&
    row.status !== 'identity-mismatch').map(row => row.script));
  return events.flatMap(event => {
    if (manager) return allowed.has(event?.script) ? [event] : [];
    if (event?.script === null) {
      if (!currentAccount(account,now)) return [];
      if (event.type === 'incident' && (!Array.isArray(event.scripts) || event.scripts.length !== 2 ||
          !event.scripts.every(script => bodies.has(script) && event.firstStarted >= bodies.get(script).since))) return [];
      return [event];
    }
    const ledger = bodies.get(event?.script);
    if (!ledger || !Number.isSafeInteger(event.at) || event.at < ledger.since ||
        (event.type === 'action' && (!Number.isSafeInteger(event.started) || event.started < ledger.since))) return [];
    // A cumulative outgoing counter belongs to this enrollment only when its original journal began inside it.
    if (event.type === 'repair' && event.id !== ledger.outgoing?.id) return [{...event,count:null}];
    return [event];
  });
}
