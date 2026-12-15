const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });

export function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function count(value) {
  return isCount(value) ? number.format(value) : 'Unknown';
}

export function amount(value, currency = null) {
  if (!Number.isFinite(value) || value < 0) return 'Unknown';
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    return `${decimal.format(value)} · currency unknown`;
  }
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 6,
    }).format(value);
  } catch {
    return `${decimal.format(value)} ${currency}`;
  }
}

export function latency(value) {
  if (!Number.isFinite(value) || value < 0) return 'Unknown';
  if (value < 1000) return `${decimal.format(value)} ms`;
  return `${decimal.format(value / 1000)} s`;
}

export function utcTime(value, { date = false, seconds = false } = {}) {
  if (!Number.isFinite(value) || value <= 0) return 'Time not reported';
  const options = date
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) }
    : { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) };
  return `${new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC', hourCycle: 'h23' }).format(value)} UTC`;
}

export function timeRange(window) {
  if (!window || !Number.isFinite(window.from) || !Number.isFinite(window.to)) return 'Window bounds not reported';
  return `${utcTime(window.from, { date: true })} — ${utcTime(window.to, { date: true })}`;
}

export function coverageLabel(value) {
  return ({ complete: 'Complete', partial: 'Partial', unavailable: 'Unavailable', unknown: 'Unknown' })[value] ?? 'Unknown';
}

export function budgetLabel(value) {
  return ({
    unconfigured: 'Not configured', unknown: 'Unknown', exceeded: 'Exceeded',
    'at-limit': 'At limit', 'below-limit': 'Within limit', partial: 'Partial',
  })[value] ?? 'Unknown';
}

export function rateSourceLabel(value) {
  return ({
    'cloudflare-published': 'Published Cloudflare rate',
    'owner-configured': 'Configured rate',
    unpriced: 'No rate available',
  })[value] ?? 'Rate source not reported';
}

export function scriptLabel(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Worker not reported';
  return value.trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function numericCounters(window, keys) {
  return keys.filter(([key]) => isCount(window?.counters?.[key]));
}
