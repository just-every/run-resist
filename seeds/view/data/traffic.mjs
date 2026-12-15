import { count, time } from '../../doctor/account.mjs';

const width = 5 * 60_000;
export const unavailable = () => ({state:'unavailable', start:null, end:null, requests:null, errors:null, sampled:null});

function window(value, now) {
  return value && time(value.start, now) && time(value.end, now) &&
    value.end - value.start === width && value.start % width === 0 ? {start:value.start, end:value.end} : null;
}
function measured(range, row) {
  const requests = count(row?.requests);
  const errors = count(row?.errors);
  if (!range || requests === null || errors === null || errors > requests) return unavailable();
  return {state:'reported', ...range, requests, errors, sampled:typeof row.sampled === 'boolean' ? row.sampled : null};
}
function absent(range) {
  return {...unavailable(), ...range, state:'no-row'};
}
export function liveTraffic(row, body, account, now) {
  if (row.telemetry?.periodic?.state === 'no-row') return absent(window(account?.sources?.periodic, now));
  const receipt = body?.sources?.periodic;
  return row.telemetry?.periodic?.state === 'accepted' ? measured(window(receipt, now), receipt) : unavailable();
}

export function recordedTraffic(reports, scripts, now) {
  const byScript = new Map();
  for (const metrics of reports) {
    const report = metrics.periodic;
    if (report?.state === 'unavailable') continue;
    if (report?.state !== 'received' || !Array.isArray(report.rows) || !Array.isArray(report.missingScripts)) {
      throw new Error('Use a completed Worker metrics receipt with a measured window.');
    }
    if (Number.isSafeInteger(report.end) && (report.end > now || report.start < now - 86_400_000)) continue;
    const range = window(report, now);
    if (!range) throw new Error('Use an aligned five-minute Worker metrics window.');
    const valid = new Set(Array.isArray(metrics.valid) ? metrics.valid : []);
    const seen = new Set();
    // Retrospective reads can legitimately be collected after the doctor ran.
    // Only the measurement window must end by the recorded health check.
    const receiptAt = count(report.receivedAt ?? report.observedAt ?? metrics.checkedAt);
    const readAt = receiptAt > 0 && receiptAt <= 8_640_000_000_000_000 ? receiptAt : null;
    function insert(script, row) {
      if (!valid.has(script) || !scripts.has(script)) return;
      if (seen.has(script)) throw new Error('Worker metrics receipt contains conflicting rows.');
      seen.add(script);
      if (row.state === 'unavailable') return;
      if (!byScript.has(script)) byScript.set(script,new Map());
      const windows = byScript.get(script);
      const previous = windows.get(range.start);
      if (previous && previous.readAt === readAt && JSON.stringify(previous.row) !== JSON.stringify(row)) {
        throw new Error('Concurrent Worker metrics receipts disagree on the same window.');
      }
      if (!previous || (previous.readAt ?? 0) <= (readAt ?? 0)) windows.set(range.start,{row,readAt});
    }
    for (const row of report.rows) insert(row?.script, measured(range,row));
    for (const script of report.missingScripts) insert(script, absent(range));
  }
  return new Map([...byScript].map(([script,windows]) => [script,[...windows.values()].map(({row,readAt}) => ({...row,readAt}))
    .sort((a,b) => a.start - b.start)]));
}

export function trafficWindows(targets) {
  const windows = new Map();
  for (const traffic of targets.flatMap(row => row.trafficHistory ?? [row.traffic])) {
    if (traffic.state === 'unavailable' || !traffic.start || !traffic.end) continue;
    const {start, end} = traffic;
    const row = windows.get(start) ?? {start, end, requests:null, errors:null, reportedTargets:0, noRowTargets:0, sampled:null, readAt:null};
    if (traffic.readAt) row.readAt = Math.max(row.readAt ?? 0,traffic.readAt);
    if (traffic.state === 'no-row') row.noRowTargets++;
    else {
      row.reportedTargets++;
      row.requests = (row.requests ?? 0) + traffic.requests;
      row.errors = (row.errors ?? 0) + traffic.errors;
      row.sampled = row.reportedTargets === 1 ? traffic.sampled : row.sampled === true || traffic.sampled === true ? true :
        row.sampled === false && traffic.sampled === false ? false : null;
      if (!Number.isSafeInteger(row.requests) || !Number.isSafeInteger(row.errors)) throw new Error('Invalid Worker request totals.');
    }
    windows.set(start,row);
  }
  return [...windows.values()].sort((a,b) => a.start - b.start);
}
