import {human, number} from './dom.mjs';

export function eventName(row) {
  if (row.label) return row.label;
  if (row.type === 'action' && row.kind === 'hold') return row.receipt === 'active' ? 'Hold applied' : 'Hold ' + (row.receipt || 'receipt');
  if (row.kind === 'shared-cache-cookie') return row.outcome === 'repaired' ? 'Cache header repaired' : 'Cache header observed';
  return ({
    'traffic-window':'Traffic window', 'controller-cycle':'Controller cycle',
    'cross-seed-origin-denials':'Coincident origin denials', 'multi-zone-waf':'Multi-zone firewall signal',
    'coverage-change':'Coverage changed', denials:'Origin denials', rate:'Rate signal', surge:'Traffic surge',
  })[row.kind] ?? human(row.kind ?? row.type);
}
export const eventScope = row => row.script ?? 'Estate';
export function eventTone(row) {
  if (['alert','incident','perimeter'].includes(row.type) || row.kind === 'release-changed') return 'amber';
  if (row.kind === 'guard-limit' || row.type === 'action' && row.receipt === 'active') return 'coral';
  if (row.type === 'repair' && row.outcome === 'repaired') return 'teal';
  return 'blue';
}
export function eventDetail(row) {
  if (row.type === 'traffic') return number(row.requests) + (row.sampled === true ? ' sampled requests' : ' requests') +
    (Number.isFinite(row.reportedTargets) ? ' across ' + number(row.reportedTargets) + ' reporting Workers' : '');
  if (row.kind === 'controller-cycle') return Number.isFinite(row.count) ? number(row.count) + (row.count === 1 ? ' Worker checked' : ' Workers checked') : human(row.outcome) + ' controller check';
  const pieces = [];
  if (row.source) pieces.push(human(row.source));
  if (row.origin) pieces.push(human(row.origin));
  if (row.outcome) pieces.push(human(row.outcome));
  if (Number.isFinite(row.limited)) pieces.push(number(row.limited) + (row.limited === 1 ? ' request limited' : ' requests limited'));
  if (Number.isFinite(row.count)) pieces.push(number(row.count) + ' recorded');
  if (Number.isFinite(row.requests)) pieces.push(number(row.requests) + (row.requests === 1 ? ' request' : ' requests'));
  if (Number.isFinite(row.denials)) pieces.push(number(row.denials) + ' denials');
  if (row.model) pieces.push('Model ' + row.model);
  return pieces.join(' · ') || eventName(row);
}
export function evidence(frame) {
  const rows = [...(frame.events ?? [])];
  for (const window of frame.traffic ?? []) {
    if (Number.isFinite(window.end) && Number.isFinite(window.requests))
      rows.push({...window,id:'traffic-' + window.start + '-' + window.end,at:window.end,type:'traffic',kind:'traffic-window'});
  }
  const cycle = frame.account?.cycle;
  if (Number.isFinite(cycle?.completedAt) && !rows.some(row => row.kind === 'controller-cycle' && row.at === cycle.completedAt))
    rows.push({id:'cycle-' + cycle.completedAt,at:cycle.completedAt,type:'check',kind:'controller-cycle',outcome:cycle.state});
  return rows.sort((a,b) => b.at - a.at);
}
export function connection(frame, live, failed, now = Date.now()) {
  if (!live || frame.source === 'recorded') return {label:'Recorded',tone:'blue'};
  const recent = (value, limit) => Number.isFinite(value) && value <= now + 30_000 && now - value < limit;
  if (failed || frame.feed?.state === 'unavailable') return {label:'Disconnected',tone:'amber'};
  if (!recent(frame.asOf,15_000)) return {label:'Stale',tone:'amber'};
  if (frame.feed?.state === 'connecting') return {label:'Connecting',tone:'blue'};
  if (frame.feed?.state === 'connected' && !recent(frame.feed?.checkedAt,45_000)) return {label:'Stale',tone:'amber'};
  if (frame.feed?.state !== 'connected' || frame.feed?.gap) return {label:frame.feed?.gap ? 'Feed gap' : 'Connecting',tone:'amber'};
  return {label:'Live',tone:'green'};
}
