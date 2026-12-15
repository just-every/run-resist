import { append, node, sectionHeading } from './dom.mjs';
import { barChart, horizontalBar } from './charts.mjs';
import { count, scriptLabel, timeRange, utcTime } from './format.mjs';
import { targetTraffic, trafficRows } from './data.mjs';

export function intervalUnit(rows) {
  const lengths = rows.map((row) => Number.isFinite(row.start) && Number.isFinite(row.end) ? row.end - row.start : null);
  if (!lengths.length || lengths.some((length) => length === null || length <= 0 || length !== lengths[0])) return 'requests / interval';
  if (lengths[0] % 3_600_000 === 0) return `requests / ${lengths[0] / 3_600_000} h`;
  if (lengths[0] % 60_000 === 0) return `requests / ${lengths[0] / 60_000} min`;
  return `requests / ${lengths[0] / 1000} sec`;
}

export function trafficAggregate(frame) {
  const rows = trafficRows(frame);
  const requests = rows.filter((row) => Number.isSafeInteger(row.requests) && row.requests >= 0);
  const errors = rows.filter((row) => Number.isSafeInteger(row.errors) && row.errors >= 0);
  const sampled = rows.filter((row) => row.sampled === true).length;
  const sampledKnown = rows.filter((row) => typeof row.sampled === 'boolean').length;
  const sortedIntervals = rows.every((row, index) => Number.isFinite(row.start) && Number.isFinite(row.end) && row.end >= row.start
    && (index === 0 || rows[index - 1].end <= row.start));
  return {
    rows: rows.length,
    requestRows: requests.length,
    errorRows: errors.length,
    sampled,
    sampledKnown,
    from: rows[0]?.start ?? null,
    to: rows.at(-1)?.end ?? null,
    total: sortedIntervals && requests.length ? requests.reduce((sum, row) => sum + row.requests, 0) : null,
    errors: sortedIntervals && errors.length ? errors.reduce((sum, row) => sum + row.errors, 0) : null,
  };
}

export function renderTrafficPanel(frame) {
  const section = node('section', 'usage-panel usage-traffic-panel');
  const title = sectionHeading('Measured application history', 'Worker traffic', 'Cloudflare invocation aggregates are separate from model calls and agent decisions.');
  section.append(title);
  const rows = trafficRows(frame);
  const unit = intervalUnit(rows);
  const chart = barChart(rows, 'requests', 'Worker requests per exact measured interval', 'traffic', { unit });
  const aggregate = trafficAggregate(frame);
  const sampleCopy = aggregate.sampledKnown ? `${count(aggregate.sampled)} of ${count(aggregate.sampledKnown)} windows sampled` : 'Sampling status not reported';
  const range = rows.length ? timeRange({ from: rows[0].start, to: rows.at(-1).end }) : 'Window bounds not reported';
  if (rows.length) title.append(node('span', 'usage-panel__period', `${range} · ${sampleCopy}`));
  if (chart) {
    const chartBox = node('div', 'usage-traffic-chart');
    append(chartBox, chart, node('p', 'usage-chart-caption', `Unit: ${unit}. Each point title carries its exact UTC bounds, request count, errors and sampling state.`));
    const legend = node('div', 'usage-chart-legend', null, { 'aria-label': 'Worker traffic chart legend' });
    const valueLegend = node('span', 'usage-chart-legend__item');
    append(valueLegend, node('i', 'usage-chart-legend__swatch'), node('span', '', unit));
    legend.append(valueLegend);
    if (rows.some((row) => Number.isSafeInteger(row.requests) && row.requests > 0)) {
      const peakLegend = node('span', 'usage-chart-legend__item');
      append(peakLegend, node('i', 'usage-chart-legend__swatch usage-chart-legend__swatch--peak'), node('span', '', 'Highest measured interval'));
      legend.append(peakLegend);
    }
    chartBox.append(legend);
    const axis = node('div', 'usage-chart-axis');
    append(axis, node('span', '', utcTime(rows[0]?.start, { date: true, seconds: true })));
    if (rows.length > 1) axis.append(node('span', 'usage-chart-axis__right', utcTime(rows.at(-1)?.end, { date: true, seconds: true })));
    chartBox.append(axis);
    section.append(chartBox);
  } else {
    section.append(node('p', 'usage-empty-inline', rows.length ? 'Worker intervals are present, but their request volumes are unknown.' : 'No Worker traffic intervals are available in this frame.'));
  }
  return section;
}

export function renderTargetTrafficPanel(frame) {
  const section = node('section', 'usage-panel usage-target-traffic');
  section.append(sectionHeading('Worker detail', 'Top reported traffic', 'Bars compare only reported Workers. No-row and unavailable targets remain unknown.'));
  const rows = targetTraffic(frame);
  const reported = rows.filter(({ traffic }) => traffic.state === 'reported' && Number.isSafeInteger(traffic.requests) && traffic.requests >= 0)
    .sort((left, right) => right.traffic.requests - left.traffic.requests);
  const noRows = rows.filter(({ traffic }) => traffic.state === 'no-row').length;
  const unavailable = rows.filter(({ traffic }) => traffic.state === 'unavailable').length;
  const knownStates = reported.length + noRows + unavailable;
  const unknown = Math.max(0, rows.length - knownStates);
  const max = reported.length ? reported[0].traffic.requests : 0;
  const list = node('ol', 'usage-worker-list');
  for (const { target, traffic } of reported.slice(0, 10)) {
    const item = node('li', 'usage-worker-row');
    const identity = node('div', 'usage-worker-row__identity');
    append(identity, node('strong', '', scriptLabel(target.script)), node('code', '', target.script));
    const volume = node('span', 'usage-worker-row__volume', `${count(traffic.requests)} requests`);
    const bar = horizontalBar(traffic.requests, max, scriptLabel(target.script));
    const meta = node('small', '', `${count(traffic.errors)} errors · ${timeRange({ from: traffic.start, to: traffic.end })}${typeof traffic.sampled === 'boolean' ? ` · ${traffic.sampled ? 'sampled' : 'not sampled'}` : ''}`);
    append(item, identity, volume, bar, meta);
    list.append(item);
  }
  if (list.childElementCount) section.append(list);
  else section.append(node('p', 'usage-empty-inline', 'No per-Worker request counts are reported in this frame.'));
  const states = node('div', 'usage-target-state-counts');
  append(states, node('span', '', `${count(reported.length)} reported`), node('span', '', `${count(noRows)} with no row`), node('span', '', `${count(unavailable)} unavailable`), node('span', '', `${count(unknown)} unknown`));
  section.append(states);
  return section;
}
