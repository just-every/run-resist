import { append, button, field, node } from './dom.mjs';
import { barChart } from './charts.mjs';
import { amount, count, coverageLabel, timeRange } from './format.mjs';
import { onDeviceCharge, pureOnDeviceUsage, trafficRows, windowData } from './data.mjs';
import { intervalUnit, trafficAggregate } from './traffic.mjs';

function compactWindowButtons(selected) {
  const group = node('div', 'usage-window-pills', null, { role: 'group', 'aria-label': 'Usage time window' });
  for (const period of ['1h', '24h', '7d']) {
    group.append(button(period, `usage-window-pill${period === selected ? ' is-selected' : ''}`, {
      'data-window': period,
      'aria-pressed': period === selected,
    }));
  }
  return group;
}

function sourceCopy(frame, scope) {
  if (scope?.isolated) return scope.detail ?? scope.label ?? 'Isolated local recording';
  if (frame?.source === 'recorded') return 'Recorded system snapshot';
  if (frame?.source === 'manager') return 'Manager usage read';
  if (frame?.source === 'operator') return 'Current usage read';
  return 'Usage source not reported';
}

function renderUnmetered(frame, scope, onOpen) {
  const root = node('section', 'usage-rail usage-rail--unmetered', null, { 'aria-label': 'Usage and cost summary' });
  const heading = node('header', 'usage-rail__heading');
  append(heading, node('p', 'usage-eyebrow', 'Measured traffic'), node('h2', '', 'Worker activity'));
  root.append(heading);

  const rows = trafficRows(frame);
  const aggregate = trafficAggregate(frame);
  const volume = node('div', 'usage-rail__traffic-volume');
  append(
    volume,
    node('strong', '', aggregate.total === null ? 'Unknown' : count(aggregate.total)),
    node('span', '', 'requests across measured intervals'),
    node('small', '', rows.length ? timeRange({ from: rows[0].start, to: rows.at(-1).end }) : 'Traffic time bounds not reported'),
  );
  root.append(volume);

  const chart = barChart(rows, 'requests', 'Worker requests per exact measured interval', 'traffic', { compact: true, unit: intervalUnit(rows) });
  if (chart) {
    const chartWrap = node('div', 'usage-rail__chart');
    append(chartWrap, chart, node('p', 'usage-rail__chart-label', `${count(aggregate.requestRows)} of ${count(aggregate.rows)} windows · ${aggregate.sampledKnown ? `${count(aggregate.sampled)} of ${count(aggregate.sampledKnown)} sampled` : 'sampling not reported'}`));
    root.append(chartWrap);
  } else {
    root.append(node('p', 'usage-rail__chart-label usage-rail__chart-label--empty', 'No request series is available in this frame'));
  }

  root.append(node('p', 'usage-rail__unmetered-note', 'Agent usage and cost are not recorded for this window.'));
  const source = node('p', 'usage-rail__source', sourceCopy(frame, scope));
  root.append(source);
  const open = button('Open usage details', 'usage-rail__open', { 'aria-label': 'Open full Usage and cost view', 'data-open-usage': 'true' });
  open.addEventListener('click', onOpen);
  root.append(open);
  return root;
}

function renderMeasured(frame, scope, period, window, onOpen) {
  const counters = window?.counters ?? null;
  const estimate = window?.estimate ?? null;
  const onDevice = onDeviceCharge(window);
  const pureDevice = pureOnDeviceUsage(window);
  const root = node('section', 'usage-rail', null, { 'aria-label': 'Usage and cost summary' });
  const heading = node('header', 'usage-rail__heading');
  append(heading, node('p', 'usage-eyebrow', 'Usage'), node('h2', '', 'Agent consumption'));
  root.append(heading, compactWindowButtons(period));

  const metrics = node('div', 'usage-rail__metrics');
  append(
    metrics,
    field('Model calls', count(counters?.modelCalls), `${coverageLabel(window?.coverage?.status)} coverage`, 'usage-field--primary'),
    pureDevice
      ? field('Remote inference charge', amount(pureDevice.remoteInferenceUsd, frame?.usage?.currency), 'On-device inference · no provider charge')
      : field('Gross model estimate', amount(estimate?.usd, frame?.usage?.currency), estimate?.status === 'partial' ? 'Partial rate coverage' : estimate?.status === 'unknown' ? 'Rate cost unknown' : 'Measured receipts only'),
  );
  root.append(metrics);

  const series = Array.isArray(window?.series) ? window.series : [];
  const modelChart = barChart(series, 'modelCalls', 'Model calls per measured interval', 'blue', { compact: true, unit: 'calls / interval' });
  if (modelChart) {
    const chartWrap = node('div', 'usage-rail__chart');
    append(chartWrap, node('p', 'usage-rail__chart-label', 'Model calls · measured intervals'), modelChart);
    root.append(chartWrap);
  }

  const accepted = counters?.acceptedDecisions;
  const hasOutcomes = Number.isSafeInteger(accepted) || Number.isSafeInteger(counters?.modelFailures)
    || Number.isSafeInteger(counters?.budgetSkips) || Number.isSafeInteger(counters?.unavailableSkips);
  if (hasOutcomes) {
    const facts = node('div', 'usage-rail__facts');
    facts.append(field('Accepted decisions', count(accepted)));
    const failures = [counters?.modelFailures, counters?.budgetSkips, counters?.unavailableSkips].map(count).join(' / ');
    facts.append(field('Failures / skips', failures, 'Model / budget / unavailable'));
    root.append(facts);
  }

  const notes = [];
  if (pureDevice) {
    notes.push('Local device and Worker costs are unmeasured.');
  } else if (onDevice) {
    notes.push(`${count(onDevice.calls)} on-device calls · remote charge ${amount(onDevice.remoteInferenceUsd, frame?.usage?.currency)} · local device costs unmeasured`);
  }
  if (estimate?.budgetStatus && estimate.budgetStatus !== 'unconfigured' && estimate.budgetStatus !== 'unknown') {
    notes.push(`Budget · ${estimate.budgetStatus}`);
  }
  if (notes.length) root.append(node('p', 'usage-rail__measured-note', notes.join(' · ')));
  root.append(node('p', 'usage-rail__source', sourceCopy(frame, scope)));
  const open = button('Open usage details', 'usage-rail__open', { 'aria-label': 'Open full Usage and cost view', 'data-open-usage': 'true' });
  open.addEventListener('click', onOpen);
  root.append(open);
  return root;
}

export function renderCompact(frame, scope, period, onOpen) {
  const activeFrame = scope?.frame ?? frame;
  const window = windowData(activeFrame, scope?.lane ?? 'production', period);
  const calls = window?.counters?.modelCalls;
  if (!Number.isSafeInteger(calls) || calls < 0) return renderUnmetered(activeFrame, scope, onOpen);
  return renderMeasured(activeFrame, scope, period, window, onOpen);
}
