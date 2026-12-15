import { append, button, field, node, sectionHeading } from './dom.mjs';
import { barChart } from './charts.mjs';
import {
  amount, count, coverageLabel, latency, timeRange, utcTime,
} from './format.mjs';
import { WINDOWS, pureOnDeviceUsage, sourceLabel, timestamp } from './data.mjs';
import { renderCostBasis, renderModelBreakdown } from './cost.mjs';
import { renderTargetTrafficPanel, renderTrafficPanel, trafficAggregate } from './traffic.mjs';

function sourceControls(options, selected) {
  if (options.length <= 1) return null;
  const group = node('div', 'usage-source-options', null, { role: 'group', 'aria-label': 'Usage evidence source' });
  for (const option of options) {
    const control = button(option.label, `usage-source-option${option.id === selected ? ' is-selected' : ''}`, {
      'data-scope': option.id,
      'aria-pressed': option.id === selected,
      title: option.detail ?? option.label,
    });
    group.append(control);
  }
  return group;
}

function periodControls(selected) {
  const group = node('div', 'usage-periods', null, { role: 'group', 'aria-label': 'Usage time window' });
  for (const window of WINDOWS) {
    group.append(button(window.label, `usage-period${selected === window.id ? ' is-selected' : ''}`, {
      'data-window': window.id,
      'aria-pressed': selected === window.id,
    }));
  }
  return group;
}

function metric(label, value, detail, emphasis = false) {
  const card = node('article', `usage-kpi${emphasis ? ' usage-kpi--accent' : ''}`);
  append(card, node('p', 'usage-kpi__label', label), node('strong', 'usage-kpi__value', value));
  if (detail) card.append(node('span', 'usage-kpi__detail', detail));
  return card;
}

function hasCounterMeasures(window) {
  return Boolean(window?.counters && Object.values(window.counters).some((value) => Number.isSafeInteger(value)));
}

function readMeta(frame, window, scope) {
  const meta = node('div', 'usage-read-meta');
  const readAt = timestamp(frame);
  const scopeName = scope?.isolated ? scope.detail ?? scope.label ?? 'Isolated recording' : sourceLabel(frame, scope);
  const readCopy = readAt ? `${scopeName} · ${scope?.isolated ? 'captured' : 'read'} ${utcTime(readAt, { date: true, seconds: true })}` : `${scopeName} · time not reported`;
  const windowCopy = window ? `Window ${timeRange(window)}` : 'Window bounds not reported';
  append(meta, node('span', '', readCopy), node('span', '', windowCopy));
  return meta;
}

function tokensSummary(window) {
  const total = window?.tokens?.total?.count;
  if (Number.isSafeInteger(total) && total >= 0) return count(total);
  const input = window?.tokens?.input?.count;
  const output = window?.tokens?.output?.count;
  if (Number.isSafeInteger(input) && input >= 0 && Number.isSafeInteger(output) && output >= 0) return count(input + output);
  return 'Unknown';
}

function tokenCoverageNote(window, knownTokens) {
  const tokens = window?.tokens ?? {};
  const missingFields = [
    ['input', tokens.input],
    ['output', tokens.output],
  ].filter(([, detail]) => !Number.isSafeInteger(detail?.count) && Number.isSafeInteger(detail?.missing) && detail.missing > 0);
  const totalMissing = !Number.isSafeInteger(tokens.total?.count) && Number.isSafeInteger(tokens.total?.missing) && tokens.total.missing > 0
    ? tokens.total.missing
    : 0;

  if (knownTokens.length === 0 && totalMissing > 0) {
    const calls = window?.counters?.modelCalls;
    if (Number.isSafeInteger(calls) && totalMissing >= calls) return `None of the ${count(calls)} calls reported token counts.`;
    if (Number.isSafeInteger(calls)) return `Token counts are missing from ${count(totalMissing)} of ${count(calls)} calls.`;
    return `Token counts are missing from ${count(totalMissing)} receipts.`;
  }
  if (missingFields.length === 2 && totalMissing > 0) {
    const missing = Math.max(totalMissing, ...missingFields.map(([, detail]) => detail.missing));
    return `Input, output and total token counts are missing from ${count(missing)} receipts.`;
  }
  if (missingFields.length) {
    const names = missingFields.map(([name]) => name).join(' and ');
    const missing = Math.max(...missingFields.map(([, detail]) => detail.missing));
    return `${names[0].toUpperCase()}${names.slice(1)} token counts are missing from ${count(missing)} receipts${totalMissing ? '; total token count remains unknown.' : '.'}`;
  }
  if (totalMissing > 0) return `Total token count is missing from ${count(totalMissing)} receipts.`;
  if (knownTokens.length === 0) return 'Token counts are not reported for this window.';
  return null;
}

function overview(frame, window) {
  const counters = window?.counters ?? null;
  const estimate = window?.estimate ?? null;
  const usageCurrency = frame?.usage?.currency;
  const calls = counters?.modelCalls;
  const callDetail = window ? `${coverageLabel(window.coverage?.status)} usage coverage` : 'No model usage window reported';
  const traffic = trafficAggregate(frame);
  const trafficRange = traffic.rows ? timeRange({ from: traffic.from, to: traffic.to }) : 'Time bounds not reported';
  const trafficDetail = traffic.rows
    ? `${traffic.rows} intervals · ${traffic.sampledKnown ? `${count(traffic.sampled)} of ${count(traffic.sampledKnown)} sampled` : 'sampling not reported'} · ${trafficRange}`
    : 'No measured Worker intervals';
  const result = node('div', 'usage-kpis');
  if (Number.isSafeInteger(calls) && calls >= 0) {
    const onDevice = pureOnDeviceUsage(window);
    if (onDevice) {
      const latencySamples = counters?.latencySamples;
      const decisionSplit = counters?.observeDecisions !== undefined || counters?.escalateDecisions !== undefined || counters?.throttleDecisions !== undefined
        ? `Observe ${count(counters.observeDecisions)} · escalate ${count(counters.escalateDecisions)} · throttle ${count(counters.throttleDecisions)}`
        : 'Decision split not reported';
      append(
        result,
        metric('Model calls', count(calls), callDetail, true),
        metric('Remote inference charge', amount(onDevice.remoteInferenceUsd, usageCurrency), 'On-device inference · no provider charge', true),
        metric('Accepted decisions', count(counters?.acceptedDecisions), decisionSplit),
        metric('Average model latency', latency(window?.averageModelLatencyMs), Number.isSafeInteger(latencySamples) ? `${count(latencySamples)} measured samples` : 'Sample count not reported'),
      );
      return result;
    }
    const tokenDetail = window?.tokens?.total?.receipts !== undefined
      ? `${count(window.tokens.total.receipts)} total-token receipts`
      : 'Receipt coverage not reported';
    append(
      result,
      metric('Model calls', count(calls), callDetail, true),
      metric('Gross model estimate', amount(estimate?.usd, usageCurrency), estimate?.status ? `${estimate.status} rate coverage` : 'Estimate status unknown'),
      metric('Accepted decisions', count(counters?.acceptedDecisions), 'Outcome counters from this usage frame'),
      metric('Tokens', tokensSummary(window), tokenDetail),
    );
  } else {
    const requestLabel = traffic.requestRows === traffic.rows ? 'Worker requests' : 'Known Worker requests';
    const errorLabel = traffic.errorRows === traffic.rows ? 'Worker errors' : 'Known Worker errors';
    append(
      result,
      metric(requestLabel, traffic.total === null ? 'Unknown' : count(traffic.total), trafficDetail, true),
      metric('Model calls', count(calls), callDetail),
      metric(errorLabel, traffic.errors === null ? 'Unknown' : count(traffic.errors), `${count(traffic.errorRows)} of ${count(traffic.rows)} intervals report errors`),
      metric('Usage coverage', coverageLabel(window?.coverage?.status), 'Model metering is separate from Worker traffic'),
    );
  }
  return result;
}

function usageActivity(frame, window) {
  const section = node('section', 'usage-panel usage-model-panel');
  const title = sectionHeading('Model activity', 'Measured usage', 'Receipt-backed model calls, latency and tokens for the selected window.');
  append(title, node('span', 'usage-panel__period', window ? timeRange(window) : 'No usage window reported'));
  section.append(title);

  const series = Array.isArray(window?.series) ? window.series : [];
  const chart = barChart(series, 'modelCalls', 'Model calls per measured interval', 'blue');
  const chartBox = node('div', `usage-chart-box${chart ? '' : ' usage-chart-box--empty'}`);
  if (chart) {
    const axis = node('div', 'usage-chart-axis');
    append(axis, node('span', '', utcTime(series[0]?.start, { date: true })));
    if (series.length > 1) axis.append(node('span', 'usage-chart-axis__right', utcTime(series[series.length - 1]?.end, { date: true })));
    append(chartBox, chart, axis);
  } else {
    append(chartBox, node('p', 'usage-empty-title', 'No model-call series reported'));
    if (!hasCounterMeasures(window)) {
      const missingWindow = window ? timeRange(window) : 'the selected period';
      chartBox.append(node('p', 'usage-empty-copy', `No agent usage ledger was available for ${missingWindow}. Model calls, decisions, latency and tokens were not recorded; Worker traffic appears above.`));
    } else {
      chartBox.append(node('p', 'usage-empty-copy', 'No measured model-call intervals are available for this window.'));
    }
  }
  section.append(chartBox);
  if (!hasCounterMeasures(window)) return section;

  const token = window?.tokens ?? {};
  const table = node('dl', 'usage-measure-grid');
  if (!pureOnDeviceUsage(window)) {
    const latencySamples = window?.counters?.latencySamples;
    const latencyDescription = Number.isSafeInteger(latencySamples) && latencySamples >= 0
      ? `${count(latencySamples)} measured samples`
      : 'Sample count unknown';
    table.append(field('Average model latency', latency(window?.averageModelLatencyMs), latencyDescription));
  }

  const knownTokens = [
    ['Input tokens', token.input],
    ['Output tokens', token.output],
    ['Total tokens', token.total],
  ].filter(([, detail]) => Number.isSafeInteger(detail?.count) && detail.count >= 0);
  for (const [label, detail] of knownTokens) {
    table.append(field(label, count(detail.count), `${count(detail.receipts)} receipts · ${count(detail.missing)} missing`));
  }
  if (knownTokens.length) section.append(table);
  const tokenNote = tokenCoverageNote(window, knownTokens);
  if (tokenNote) section.append(node('p', 'usage-token-note', tokenNote));
  return section;
}

function coveragePanel(window) {
  const section = node('section', 'usage-panel usage-coverage-panel');
  section.append(sectionHeading('Measurement quality', 'Coverage & freshness', 'Source completeness is shown for this exact time window.'));
  const coverage = window?.coverage ?? null;
  const grid = node('div', 'usage-coverage-grid');
  append(
    grid,
    field('Coverage', coverage ? coverageLabel(coverage.status) : 'Unknown', 'Unknown is not zero'),
    field('Observed sources', count(coverage?.observedSources), `${count(coverage?.completeSources)} complete`),
    field('Expected sources', count(coverage?.expectedSources), 'Expected by the usage collector'),
    field('Earliest available', utcTime(coverage?.earliestAvailableAt, { date: true }), 'UTC'),
    field('Oldest observed', utcTime(coverage?.oldestObservedAt, { date: true }), 'UTC'),
    field('Latest observed', utcTime(coverage?.latestObservedAt, { date: true }), 'UTC'),
  );
  section.append(grid);
  return section;
}

const OUTCOME_COUNTERS = [
  ['Accepted decisions', 'acceptedDecisions'],
  ['Observe decisions', 'observeDecisions'],
  ['Escalate decisions', 'escalateDecisions'],
  ['Throttle decisions', 'throttleDecisions'],
  ['Model failures', 'modelFailures'],
  ['Budget skips', 'budgetSkips'],
  ['Unavailable skips', 'unavailableSkips'],
];

const DEFENCE_COUNTERS = [
  ['Guard checks', 'guardChecks'],
  ['Limited requests', 'limitedRequests'],
  ['Edge responses', 'edgeResponses'],
  ['Edge denials', 'edgeDenials'],
  ['Edge errors', 'edgeErrors'],
  ['Tail requests', 'tailRequests'],
  ['Tail denials', 'tailDenials'],
  ['Tail errors', 'tailErrors'],
  ['Analytics requests', 'analyticsRequests'],
  ['Analytics errors', 'analyticsErrors'],
  ['Repairs', 'repairs'],
  ['Detector drops', 'detectorDrops'],
  ['Uncounted edge deliveries', 'edgeUncountedDeliveries'],
];

function counterGrid(rows, counters) {
  const grid = node('dl', 'usage-counter-grid');
  for (const [label, key] of rows) grid.append(field(label, count(counters?.[key])));
  return grid;
}

function decisionsPanel(window, detailsOpen = false) {
  const section = node('section', 'usage-panel usage-decisions');
  section.append(sectionHeading('Agent outcomes', 'Decisions, failures & skips', 'These counters report model and policy outcomes, not application traffic.'));
  section.append(counterGrid(OUTCOME_COUNTERS, window?.counters));
  const details = node('details', 'usage-details');
  if (detailsOpen) details.open = true;
  details.append(node('summary', '', 'Show measured defence counters'));
  details.append(node('p', 'usage-section-description', 'Ledger and runtime counters for the selected frame and window.'));
  details.append(counterGrid(DEFENCE_COUNTERS, window?.counters));
  section.append(details);
  return section;
}

export function renderFull(frame, scope, period, options) {
  const activeFrame = scope?.frame ?? frame;
  const window = options?.window ?? null;
  const root = node('section', 'usage-page');

  const controls = node('div', 'usage-page__controls');
  const source = node('div', 'usage-toolbar-source');
  if (options?.scopeOptions?.length > 1) source.append(sourceControls(options.scopeOptions, options.scopeId));
  append(source, readMeta(activeFrame, window, scope));
  append(controls, source, periodControls(period));
  root.append(controls);
  root.append(overview(activeFrame, window));

  const primary = node('div', 'usage-primary-grid');
  append(primary, usageActivity(activeFrame, window), renderCostBasis(activeFrame, window));
  const context = node('div', 'usage-context-grid');
  if (hasCounterMeasures(window)) context.append(decisionsPanel(window, options?.detailsOpen));
  context.append(coveragePanel(window));

  const modelled = Number.isSafeInteger(window?.counters?.modelCalls) && window.counters.modelCalls >= 0;
  const modelBreakdown = Array.isArray(window?.estimate?.models) && window.estimate.models.length
    ? renderModelBreakdown(window, activeFrame)
    : null;
  if (modelled) {
    append(root, primary, context, modelBreakdown);
  }
  root.append(renderTrafficPanel(activeFrame));
  if (!modelled) append(root, primary, context, modelBreakdown);

  root.append(renderTargetTrafficPanel(activeFrame));
  return root;
}
