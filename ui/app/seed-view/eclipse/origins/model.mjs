import {countryCode, countryName} from './countries.mjs';

function finiteCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function finiteTimestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function scriptId(value) {
  return typeof value === 'string' && value.length ? value : null;
}

function precision(value) {
  return value === 'second' ? 'second' : value === 'minute' ? 'minute' : null;
}

function retainLastSeen(target, timestamp, accuracy) {
  if (timestamp === null) return;
  if (target.lastSeen === null || timestamp > target.lastSeen) {
    target.lastSeen = timestamp;
    target.lastSeenPrecision = precision(accuracy) ?? 'minute';
  } else if (timestamp === target.lastSeen && (precision(accuracy) !== 'second' || target.lastSeenPrecision !== 'second')) {
    target.lastSeenPrecision = 'minute';
  }
}

function aggregateRows(rows) {
  const byCountry = new Map();
  const byWorkerCountry = new Map();
  for (const row of rows) {
    const script = scriptId(row?.script);
    const count = finiteCount(row?.count);
    if (!script || count === null || count <= 0) continue;
    const code = countryCode(row.country);
    const lastSeen = finiteTimestamp(row.lastSeen);
    const lastSeenPrecision = precision(row.lastSeenPrecision);
    const knownBlocked = row.blocked === null ? finiteCount(row.knownBlocked) ?? 0 : 0;
    const key = script + '\u0000' + code;
    const previous = byWorkerCountry.get(key);
    const blocked = finiteCount(row.blocked);
    const blockedLowerBound = blocked ?? knownBlocked;
    if (previous) {
      previous.count += count;
      previous.blockedLowerBound += blockedLowerBound;
      previous.blockedComplete = previous.blockedComplete && blocked !== null;
      retainLastSeen(previous, lastSeen, lastSeenPrecision);
    } else {
      const workerRow = {
        script, country: code, count, blockedLowerBound,
        blockedComplete: blocked !== null, lastSeen: null, lastSeenPrecision: null,
      };
      retainLastSeen(workerRow, lastSeen, lastSeenPrecision);
      byWorkerCountry.set(key, workerRow);
    }

    let country = byCountry.get(code);
    if (!country) {
      country = {
        code, name: countryName(code), count: 0, workers: new Set(), blockedLowerBound: 0,
        blockedComplete: true, lastSeen: null, lastSeenPrecision: null,
      };
      byCountry.set(code, country);
    }
    country.count += count;
    country.workers.add(script);
    country.blockedLowerBound += blockedLowerBound;
    country.blockedComplete = country.blockedComplete && blocked !== null;
    retainLastSeen(country, lastSeen, lastSeenPrecision);
  }

  const countries = [...byCountry.values()].map(country => ({
    code: country.code,
    name: country.name,
    count: country.count,
    workers: country.workers.size,
    blocked: country.blockedComplete ? country.blockedLowerBound : null,
    ...(!country.blockedComplete && country.blockedLowerBound > 0 ? {knownBlocked: country.blockedLowerBound} : {}),
    ...(country.lastSeen === null ? {} : {lastSeen: country.lastSeen, lastSeenPrecision: country.lastSeenPrecision}),
  }));
  countries.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
  const workerRows = [...byWorkerCountry.values()].map(row => ({
    script: row.script,
    country: row.country,
    count: row.count,
    blocked: row.blockedComplete ? row.blockedLowerBound : null,
    ...(!row.blockedComplete && row.blockedLowerBound > 0 ? {knownBlocked: row.blockedLowerBound} : {}),
    lastSeen: row.lastSeen,
    lastSeenPrecision: row.lastSeenPrecision,
  })).sort((a, b) => a.script.localeCompare(b.script) || a.country.localeCompare(b.country));
  return {countries, workerRows};
}

function reportedTraffic(target) {
  const traffic = target?.traffic;
  const count = finiteCount(traffic?.requests);
  const start = finiteTimestamp(traffic?.start);
  const end = finiteTimestamp(traffic?.end);
  if (traffic?.state !== 'reported' || count === null || start === null || end === null || end <= start) return null;
  return {script: target.script, country: 'ZZ', count, blocked: null, start, end};
}

function nonAnalyticsRows(targets, selected) {
  const roster = new Map(targets.map(target => [target.script, target]));
  const known = [...roster.values()].map(target => reportedTraffic(target)).filter(Boolean);
  if (selected) {
    const row = known.find(item => item.script === selected);
    return row ? {rows: [row], complete: true} : {rows: [], complete: false};
  }
  if (!targets.length || !known.length) return {rows: [], complete: false};
  const windows = new Map();
  for (const row of known) {
    const key = row.start + ':' + row.end;
    if (!windows.has(key)) windows.set(key, []);
    windows.get(key).push(row);
  }
  const rows = [...windows.values()].sort((a, b) => b[0].end - a[0].end || b[0].start - a[0].start)[0];
  rows.sort((a, b) => a.script.localeCompare(b.script));
  return {rows, complete: rows.length === targets.length};
}

function visibleRows(rows, country) {
  return country ? rows.filter(row => row.country === country) : rows;
}

function workerRequests(target, rows, analytics, selected, country, completeWindow) {
  if (selected && target.script !== selected) return null;
  if (analytics) {
    if (!completeWindow) return null;
    if (target.observable !== true) return null;
    return rows.filter(row => row.script === target.script &&
      (!country || countryCode(row.country) === country))
      .reduce((sum, row) => sum + (finiteCount(row.count) ?? 0), 0);
  }
  if (country && country !== 'ZZ') return null;
  return rows.filter(row => row.script === target.script)
    .reduce((sum, row) => sum + (finiteCount(row.count) ?? 0), 0);
}

export function originModel(frame, {selected = null, country = null, motion = true, stale = false} = {}) {
  const targets = Array.isArray(frame?.targets) ? frame.targets.filter(target => scriptId(target?.script)) : [];
  const analytics = frame?.source === 'analytics';
  const origins = analytics && frame?.origins && typeof frame.origins === 'object' ? frame.origins : null;
  const targetByScript = new Map(targets.map(target => [target.script, target]));
  const selectedScript = typeof selected === 'string' && selected.length ? selected : null;
  const selectedCountry = country ? countryCode(country) : null;

  let sourceRows;
  let completeWindow;
  if (analytics) {
    const observedState = ['ready', 'partial', 'stale'].includes(origins?.state);
    sourceRows = observedState && Array.isArray(origins?.rows) ? origins.rows.filter(row => {
      const target = targetByScript.get(row?.script);
      return Boolean(target && target.observable === true);
    }) : [];
    completeWindow = observedState && finiteTimestamp(origins?.observedAt) !== null;
  } else {
    const measured = nonAnalyticsRows(targets, selectedScript);
    sourceRows = measured.rows;
    completeWindow = measured.complete;
  }

  const workerFiltered = selectedScript === null
    ? sourceRows
    : sourceRows.filter(row => row?.script === selectedScript);
  const {countries, workerRows} = aggregateRows(workerFiltered);
  const rows = visibleRows(workerRows, selectedCountry);
  const visibleCountries = selectedCountry
    ? countries.filter(item => item.code === selectedCountry)
    : countries;
  const slots = visibleCountries.map(item => ({...item, codes: [item.code]}));

  const selectedTarget = selectedScript ? targetByScript.get(selectedScript) : null;
  let total = null;
  if (analytics && completeWindow) {
    const covered = finiteCount(origins?.covered);
    const coverageKnown = selectedScript
      ? selectedTarget?.observable === true || countries.length > 0
      : covered === null ? countries.length > 0 : covered > 0;
    if (coverageKnown) total = countries.reduce((sum, item) => sum + item.count, 0);
  } else if (!analytics && completeWindow) {
    total = countries.reduce((sum, item) => sum + item.count, 0);
  }

  const isStale = Boolean(stale || origins?.state === 'stale');
  const workers = targets.map(target => ({
    script: target.script,
    seed: typeof target.seed === 'string' && target.seed.length ? target.seed : null,
    name: typeof target.name === 'string' && target.name.trim() ? target.name : target.script,
    requests: workerRequests(target, sourceRows, analytics, selectedScript, selectedCountry, completeWindow),
    measured: finiteCount(target.measured),
    category: typeof target.category === 'string' ? target.category : null,
    observable: typeof target.observable === 'boolean' ? target.observable : null,
  }));

  return {
    workers,
    rows: rows.map(row => ({
      script: row.script,
      country: row.country,
      count: row.count,
      blocked: row.blocked,
      ...(row.knownBlocked > 0 ? {knownBlocked: row.knownBlocked} : {}),
      ...(row.lastSeen === null ? {} : {lastSeen: row.lastSeen, lastSeenPrecision: row.lastSeenPrecision}),
    })),
    slots,
    selected: selectedScript,
    country: selectedCountry,
    motion: Boolean(motion) && !isStale,
    stale: isStale,
    measured: analytics,
    unit: analytics ? 'requests' : 'invocations',
    countries,
    total,
  };
}
