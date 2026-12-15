import { validModel } from './rates.mjs';

export const hourMs = 3_600_000;
const retention = 168;

export const counters = [
  'guardChecks', 'limitedRequests', 'edgeResponses', 'edgeDenials', 'edgeErrors',
  'tailRequests', 'tailDenials', 'tailErrors', 'analyticsRequests', 'analyticsErrors', 'repairs',
  'modelCalls', 'acceptedDecisions', 'modelFailures', 'budgetSkips', 'unavailableSkips',
  'inputTokens', 'outputTokens', 'inputReceipts', 'outputReceipts', 'latencyMs', 'latencySamples',
  'detectorDrops',
];
const optionalCounters = ['observeDecisions', 'escalateDecisions', 'throttleDecisions', 'edgeUncountedDeliveries'];
const optionalReceipts = ['totalTokens', 'totalReceipts'];

export const count = value => Number.isSafeInteger(value) && value >= 0;
export const time = value => count(value) && value <= 253_402_300_799_999;
export const hourStart = value => Math.floor(value / hourMs) * hourMs;

function validBucket(row) {
  return row && counters.every(key => count(row[key])) &&
    row.acceptedDecisions + row.modelFailures <= row.modelCalls && row.latencySamples <= row.modelCalls &&
    row.inputReceipts <= row.modelCalls && row.outputReceipts <= row.modelCalls &&
    (row.inputReceipts > 0 || row.inputTokens === 0) && (row.outputReceipts > 0 || row.outputTokens === 0) &&
    (optionalReceipts.every(key => !Object.hasOwn(row, key)) ||
      (count(row.totalReceipts) && row.totalReceipts <= row.modelCalls && count(row.totalTokens) &&
        (row.totalReceipts > 0 || row.totalTokens === 0)));
}

export function observation(value, now) {
  const { usage, observedAt } = value ?? {};
  if (!time(observedAt) || observedAt > now || usage?.version !== 1 || usage.bucketMs !== hourMs ||
      !time(usage.since) || usage.since > observedAt || !validModel(usage.model) ||
      !Array.isArray(usage.buckets) || usage.buckets.length > retention) return null;
  const generatedAt = Object.hasOwn(usage, 'asOf') ? usage.asOf : observedAt;
  if (!time(generatedAt) || generatedAt < usage.since || generatedAt > observedAt + 30_000) return null;
  const latestHour = hourStart(generatedAt);
  const since = Math.max(usage.since, latestHour - (retention - 1) * hourMs);
  const buckets = new Map();
  let lastHour = hourStart(usage.since) - hourMs;
  for (const row of usage.buckets) {
    if (!validBucket(row) || !time(row.start) || hourStart(row.start) !== row.start ||
        row.start <= lastHour || row.start > latestHour) return null;
    lastHour = row.start;
    if (row.start >= hourStart(since)) buckets.set(row.start, row);
  }
  const emptyBucket = zeroCounters();
  for (const key of optionalCounters) {
    if (!buckets.size || ![...buckets.values()].every(row => count(row[key]))) emptyBucket[key] = null;
  }
  return { since, observedAt: Math.min(generatedAt, observedAt), model: usage.model, buckets, emptyBucket };
}

export function zeroCounters() {
  return Object.fromEntries([...counters, ...optionalCounters, ...optionalReceipts].map(key => [key, 0]));
}

export function addCounters(totals, row) {
  for (const key of Object.keys(totals)) {
    const value = optionalReceipts.includes(key) && !Object.hasOwn(row, key) ? 0 : row[key];
    const sum = totals[key] + value;
    totals[key] = count(totals[key]) && count(value) && count(sum) ? sum : null;
  }
}
