import { isCount, utcTime } from './format.mjs';

const SVG = 'http://www.w3.org/2000/svg';

function svgNode(tag, attributes = {}, text = null) {
  const result = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) result.setAttribute(name, String(value));
  if (text !== null) result.textContent = text;
  return result;
}

export function barChart(points, valueKey, label, tone = 'blue', { compact = false, unit = null } = {}) {
  const known = points.map((point) => ({ point, value: point?.[valueKey] })).filter(({ value }) => isCount(value));
  if (!known.length) return null;

  const width = 640;
  const height = compact ? 58 : 88;
  const baseline = height - 9;
  const plotHeight = compact ? 38 : 61;
  const maxValue = Math.max(...known.map(({ value }) => value), 0);
  const peakIndex = maxValue > 0 ? points.findIndex((point) => point?.[valueKey] === maxValue) : -1;
  const step = width / Math.max(points.length, 1);
  const barWidth = Math.max(3, Math.min(compact ? 11 : 18, step * 0.56));
  const svg = svgNode('svg', {
    class: `usage-sparkline usage-sparkline--${tone}${compact ? ' usage-sparkline--compact' : ''}`,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${label}: ${known.length} measured interval${known.length === 1 ? '' : 's'}${unit ? `; unit ${unit}` : ''}`,
    preserveAspectRatio: 'none',
  });
  svg.append(svgNode('title', {}, label));
  const first = known[0].point;
  const last = known[known.length - 1].point;
  const from = Number.isFinite(first?.start) ? utcTime(first.start, { date: true }) : 'start not reported';
  const toValue = Number.isFinite(last?.end) ? last.end : last?.start;
  const to = Number.isFinite(toValue) ? utcTime(toValue, { date: true }) : 'end not reported';
  svg.append(svgNode('desc', {}, `${label}, ${unit ? `unit ${unit}; ` : ''}measured from ${from} through ${to}. Unknown intervals are left blank.`));
  svg.append(svgNode('line', { x1: 0, y1: baseline, x2: width, y2: baseline, class: 'usage-sparkline__baseline' }));

  for (const [index, point] of points.entries()) {
    const value = point?.[valueKey];
    if (!isCount(value)) continue;
    const ratio = maxValue > 0 ? value / maxValue : 0;
    const barHeight = maxValue > 0 ? Math.max(value === 0 ? 1 : 2, plotHeight * ratio) : 1;
    const x = index * step + (step - barWidth) / 2;
    const y = baseline - barHeight;
    const pointTime = Number.isFinite(point?.start) ? utcTime(point.start, { date: true, seconds: true }) : 'time not reported';
    const pointEnd = Number.isFinite(point?.end) ? ` – ${utcTime(point.end, { date: true, seconds: true })}` : '';
    const sampled = typeof point?.sampled === 'boolean' ? ` · ${point.sampled ? 'sampled' : 'not sampled'}` : '';
    const errors = isCount(point?.errors) ? ` · ${point.errors.toLocaleString('en')} errors` : '';
    const title = `${value.toLocaleString('en')}${unit ? ` ${unit}` : ''} · ${pointTime} ${pointEnd}${sampled}${errors}`;
    svg.append(svgNode('rect', {
      x: x.toFixed(2), y: y.toFixed(2), width: barWidth.toFixed(2), height: barHeight.toFixed(2), rx: compact ? 1 : 2,
      class: tone === 'traffic' && index === peakIndex ? 'usage-sparkline__bar usage-sparkline__bar--peak' : 'usage-sparkline__bar',
    }));
    svg.lastChild.append(svgNode('title', {}, title));
    svg.append(svgNode('circle', { cx: (x + barWidth / 2).toFixed(2), cy: y.toFixed(2), r: compact ? 1.5 : 2.6, class: 'usage-sparkline__point' }));
    svg.lastChild.append(svgNode('title', {}, title));
  }
  return svg;
}

export function horizontalBar(value, maxValue, label) {
  const svg = svgNode('svg', {
    class: 'usage-volume-bar', viewBox: '0 0 1000 8', role: 'img',
    'aria-label': `${label}: ${isCount(value) ? value.toLocaleString('en') : 'unknown'} requests`,
    preserveAspectRatio: 'none',
  });
  svg.append(svgNode('rect', { x: 0, y: 1, width: 1000, height: 6, rx: 3, class: 'usage-volume-bar__track' }));
  if (isCount(value) && maxValue > 0) {
    svg.append(svgNode('rect', {
      x: 0, y: 1, width: Math.max(0, Math.min(1000, Math.round(value / maxValue * 1000))), height: 6, rx: 3,
      class: 'usage-volume-bar__fill',
    }));
  }
  return svg;
}
