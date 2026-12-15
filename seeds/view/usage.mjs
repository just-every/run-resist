import { estimate } from './usage/estimate.mjs';
import { addCounters, hourMs, hourStart, observation, time, zeroCounters } from './usage/observations.mjs';
import { parseUsageRates, rateSources, windows } from './usage/rates.mjs';

export { parseUsageRates };

function observedHours(sources, from, to) {
  const series = [];
  const totals = zeroCounters();
  const byModel = new Map();
  const latestHour = hourStart(to);
  for (let start = from; start <= latestHour; start += hourMs) {
    const end = start + hourMs;
    const measured = sources.filter(source => source.since < end && source.observedAt >= start);
    if (!measured.length) continue;
    const hourly = zeroCounters();
    for (const source of measured) {
      const row = source.buckets.get(start) ?? source.emptyBucket;
      addCounters(hourly, row);
      if (!byModel.has(source.model)) byModel.set(source.model, zeroCounters());
      addCounters(byModel.get(source.model), row);
    }
    addCounters(totals, hourly);
    series.push({
      start,
      observedSources: measured.length,
      completeSources: measured.filter(source => source.since <= start && source.observedAt >= Math.min(end, latestHour)).length,
      ...hourly,
    });
  }
  return { counters: series.length ? totals : null, byModel, series };
}

function tokenCoverage(calls, tokens, receipts) {
  return {
    count: calls === 0 || receipts > 0 ? tokens : null,
    receipts: receipts ?? null,
    missing: calls != null && receipts != null ? calls - receipts : null,
  };
}

function summarizeWindow(observations, expectedSources, rates, name, hours, to, recorded) {
  const latestHour = hourStart(to);
  const from = Math.max(0, latestHour - (hours - 1) * hourMs);
  const sources = observations.filter(source => source.observedAt >= from);
  const completeSources = sources.filter(source => source.since <= from && source.observedAt >= latestHour).length;
  const coverage = {
    status: !sources.length ? 'unavailable' : completeSources === expectedSources ? 'complete' : 'partial',
    expectedSources,
    observedSources: sources.length,
    completeSources,
    earliestAvailableAt: sources.length ? Math.min(...sources.map(source => Math.max(from, source.since))) : null,
    oldestObservedAt: sources.length ? Math.min(...sources.map(source => source.observedAt)) : null,
    latestObservedAt: sources.length ? Math.max(...sources.map(source => source.observedAt)) : null,
  };
  const { counters, byModel, series } = observedHours(sources, from, to);
  return {
    from,
    to,
    coverage,
    counters,
    series,
    averageModelLatencyMs: counters?.latencySamples > 0 && counters.latencyMs !== null ?
      counters.latencyMs / counters.latencySamples : null,
    tokens: {
      input: tokenCoverage(counters?.modelCalls, counters?.inputTokens, counters?.inputReceipts),
      output: tokenCoverage(counters?.modelCalls, counters?.outputTokens, counters?.outputReceipts),
      total: tokenCoverage(counters?.modelCalls, counters?.totalTokens, counters?.totalReceipts),
    },
    estimate: estimate(counters, byModel, coverage, rates, name, recorded),
  };
}

function summarizeLane(entries, rates, now, recorded) {
  const observations = entries.map(value => observation(value, now)).filter(Boolean);
  const to = recorded && observations.length ? Math.max(...observations.map(source => source.observedAt)) : now;
  return Object.fromEntries(Object.entries(windows).map(([name, hours]) =>
    [name, summarizeWindow(observations, entries.length, rates, name, hours, to, recorded)]));
}

export function summarizeUsage({ production = [], recorded = [], rates = parseUsageRates(), now = Date.now() } = {}) {
  if (!time(now)) throw new Error('Invalid seed usage view time.');
  return {
    currency: 'USD',
    rateSources,
    production: summarizeLane(production, rates, now, false),
    recorded: summarizeLane(recorded, rates, now, true),
  };
}

// Use the fleet window endpoint so neighboring Worker reads remain directly comparable across an hour boundary.
export function summarizeAgentUsage(entry, {rates, now, to, recorded}) {
  if (!entry?.usage) return null;
  const source = observation(entry, now);
  if (!source) return null;
  const window = summarizeWindow([source], 1, rates, '24h', windows['24h'], to, recorded);
  if (!window.counters) return null;
  return {
    from: window.from,
    to: window.to,
    calls: window.counters.modelCalls,
    failures: window.counters.modelFailures,
    budgetSkips: window.counters.budgetSkips,
    acceptedDecisions: window.counters.acceptedDecisions,
    averageModelLatencyMs: window.averageModelLatencyMs,
    inputTokens: window.tokens.input.count,
    outputTokens: window.tokens.output.count,
    estimateUsd: window.estimate.usd,
    estimateStatus: window.estimate.status,
    coverage: window.coverage.status,
  };
}
