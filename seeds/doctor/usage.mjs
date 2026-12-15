import { MODEL } from '../model.mjs';
import { GRANT_LIFETIME } from '../runtime/timing.mjs';
import { count, observation, zeroCounters } from '../view/usage/observations.mjs';
import { fresh } from './account.mjs';

const fields = Object.keys(zeroCounters());

export function verifiedUsageTarget(row, now) {
  return row.status === 'received' && row.enrollment === 'matched' && row.inventory === 'matched' &&
    (row.serving === 'matched' || (row.mode === 'observe' && row.serving === 'observe-only')) &&
    fresh(row.checkGeneration, now) && row.checkGeneration <= now &&
    Number.isSafeInteger(row.validUntil) && row.validUntil > now && row.validUntil <= now + GRANT_LIFETIME;
}

export function portableUsage(usage, observedAt, now) {
  if (usage?.scope !== 'enrollment' || usage.model !== MODEL || !fresh(usage.asOf, now) || !fresh(observedAt, now) ||
      observedAt !== Math.min(usage.asOf, now)) return null;
  const source = observation({usage, observedAt}, now);
  if (!source) return null;

  // The runtime allows older buckets without newer counters. Keep those fields absent.
  const buckets = Array.from(source.buckets, ([start, row]) => {
    const bucket = {start};
    for (const field of fields) if (count(row[field])) bucket[field] = row[field];
    return bucket;
  });
  return {version: 1, scope: 'enrollment', model: MODEL, bucketMs: usage.bucketMs, since: source.since, asOf: usage.asOf, buckets};
}

export function usageReceipts(targets, status, account, now) {
  const receipts = [];
  for (const row of targets) {
    if (!verifiedUsageTarget(row, now) || (account.identity !== 'outside-scope' &&
        (account.identity !== 'matched' || account.cycle?.generation !== row.checkGeneration ||
         account.reasons.includes('account-status-stale')))) continue;
    const packet = status.get(row.script)?.body?.usage;
    if (!Number.isSafeInteger(packet?.asOf) || packet.asOf < row.checkGeneration) continue;
    const observedAt = Math.min(packet.asOf, now);
    const usage = portableUsage(packet, observedAt, now);
    if (usage) receipts.push({script: row.script, observedAt, usage});
  }
  return receipts;
}
