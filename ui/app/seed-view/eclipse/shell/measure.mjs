import {number,stamp} from '../../dom.mjs';
import {isTime} from './feed.mjs';

const timeParts = {timeZone:'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'};
const minuteClock = new Intl.DateTimeFormat('en-GB',timeParts);
const secondClock = new Intl.DateTimeFormat('en-GB',{...timeParts,second:'2-digit'});
const date = new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short'});
const duration = new Intl.NumberFormat('en',{maximumFractionDigits:0});

export function windowLabel({start,end,refreshMs} = {}) {
  if (!isTime(start) || !isTime(end) || end < start) return 'No measured window';
  const usesSeconds = (refreshMs > 0 && refreshMs < 60_000) || start % 60_000 !== 0 || end % 60_000 !== 0;
  const clock = usesSeconds ? secondClock : minuteClock;
  const spansDays = Math.floor(start / 86_400_000) !== Math.floor(end / 86_400_000);
  const startLabel = spansDays ? date.format(start) + ' ' + clock.format(start) : clock.format(start);
  return startLabel + '–' + clock.format(end) + ' UTC' + (spansDays ? ' · ' + date.format(end) : '');
}

export function measureAge(time, now = Date.now()) {
  if (!isTime(time)) return 'Unknown age';
  const seconds = Math.max(0,Math.floor((now - time) / 1000));
  if (seconds < 5) return 'Just now';
  if (seconds < 60) return duration.format(seconds) + 's ago';
  if (seconds < 3600) return duration.format(Math.floor(seconds / 60)) + 'm ago';
  return duration.format(Math.floor(seconds / 3600)) + 'h ago';
}

export function atCursor(frame,cursor) {
  if (cursor === null) return frame;
  const window = frame.traffic?.find(reading => reading.end === cursor);
  const targets = frame.targets.map(target => ({...target,
    traffic:(target.trafficHistory ?? [target.traffic]).find(reading =>
      reading?.end === cursor && reading.start === window?.start) ?? null,
  }));
  return {...frame,targets,traffic:window ? [window] : [],historyAt:cursor};
}

export function activeWindow(frame,target) {
  if (frame.source === 'analytics') {
    const origins = frame.origins ?? {};
    const measured = ['ready','partial','stale'].includes(origins.state) && origins.covered !== 0;
    return measured ? origins : {...origins,start:null,end:null,latest:null};
  }
  return target ? target.traffic ?? {} : frame.traffic?.at(-1) ?? {};
}

export function windowStamp(window) {
  return isTime(window.start) && isTime(window.end) ? stamp(window.start) + ' to ' + stamp(window.end) : 'No measured window';
}

export const count = value => Number.isFinite(value) ? number(value) : '—';

export function coverageLabel(covered, total) {
  return Number.isFinite(covered) ? number(covered) + ' of ' + number(total) : 'Unknown';
}

export function scopeLabel(frame) {
  if (frame.source === 'analytics') return frame.scopeMode === 'bindings' ? 'Scoped analytics' : 'Account analytics';
  if (frame.source === 'manager') return 'Manager reader';
  if (frame.source === 'recorded') return 'Isolated recording';
  return frame.scope === 'account' ? 'Account defence' : 'Scoped defence';
}
