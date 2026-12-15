import {connection} from '../../evidence.mjs';

const interval = 2500;
const dateLimit = 8_640_000_000_000_000;
export const isTime = time => Number.isSafeInteger(time) && time > 0 && time <= dateLimit;

export function frameIsValid(frame, source) {
  return frame?.version === 1 && frame.source === source && isTime(frame.asOf) &&
    Array.isArray(frame.targets) && frame.targets.every(target => typeof target?.script === 'string') &&
    (source !== 'analytics' || frame.scope === 'account');
}

export function readerPolling(source, {hosted = false,onFrame,onWaiting,onFailure,onEnd}) {
  const integrity = source === 'deployment-integrity';
  const delay = integrity ? 60_000 : hosted ? 15_000 : interval;
  let timer, active, ended = false, requested = false, paused = false;
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => void read(),delay);
  }
  async function read() {
    if (ended || paused) return;
    if (active) {requested = true; return;}
    active = new AbortController();
    try {
      const signal = AbortSignal.any([active.signal, AbortSignal.timeout(source === 'analytics' ? 30_000 : 8000)]);
      const requestStart = performance.now();
      const response = await fetch('frame',{
        cache:'no-store', credentials:'same-origin', redirect:'error', referrerPolicy:'no-referrer', signal,
      });
      if (ended || active.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        dispose();
        onEnd();
        return;
      }
      if (hosted && response.status === 204) {onWaiting(); return;}
      if (!response.ok) throw new Error('Frame unavailable');
      const next = await response.json();
      if (ended || active.signal.aborted) return;
      // A new release may switch between deployment checks and traffic.
      // Reopen the authenticated document for its current mode and settings.
      if (hosted && (next?.source === 'deployment-integrity') !== integrity) {
        dispose();
        location.reload();
        return;
      }
      if (!integrity && !frameIsValid(next,source)) throw new Error('Invalid frame');
      onFrame(next,requestStart);
    } catch {
      if (!ended && !active.signal.aborted) onFailure();
    } finally {
      active = null;
      if (!ended && !paused) schedule(requested ? 0 : delay);
      requested = false;
    }
  }
  function dispose() {
    ended = true;
    clearTimeout(timer);
    active?.abort();
  }
  schedule(delay);
  return {read,dispose,
    pause() {paused = true; clearTimeout(timer); active?.abort();},
    resume() {paused = false; void read();},
  };
}

export function accessDeadline(frame, readerExpiresAt = null) {
  const deadlines = [readerExpiresAt,...frame.targets.flatMap(target => [target.validUntil,target.readerExpiresAt])].filter(isTime);
  return deadlines.length ? Math.min(...deadlines) : null;
}

export function accessProblem(frame, now = Date.now()) {
  if (frame.targets.some(target => target.status === 'access-denied'))
    return 'The manager reader lost access or its grant expired. Open a newly issued reader.';
  if (frame.targets.some(target => isTime(target.readerExpiresAt) && target.readerExpiresAt <= now))
    return 'The manager reader has expired. Open a newly issued reader.';
  const deadline = accessDeadline(frame);
  if (deadline !== null && deadline <= now) return 'The manager grant has expired. Waiting for a fresh authorized read.';
  if (frame.feed?.state === 'unavailable')
    return 'The manager feed is unavailable. Waiting for an authorized read.';
  return null;
}

export function viewStatus(frame,{failed = false,locked = false,replay = false,ended = false,waiting = false,now = Date.now()} = {}) {
  if (ended) return {label:'Session ended',tone:'amber',stale:true};
  if (waiting) return failed ? {label:'Unavailable',tone:'amber',stale:true} : {label:'Waiting',tone:'blue',stale:false};
  if (!locked && frame.source === 'recorded') return {label:'Recorded',tone:'blue',stale:false};
  if (locked || failed) return {label:'Disconnected',tone:'amber',stale:true};
  if (replay) return {label:'Historical',tone:'blue',stale:false};
  if (frame.source !== 'analytics') {
    const state = connection(frame,true,false,now);
    return {...state,stale:['Stale','Disconnected','Feed gap'].includes(state.label)};
  }
  const {feed,origins} = frame;
  if (feed?.state === 'unavailable') return {label:'Unavailable',tone:'amber',stale:true};
  const refreshMs = Number.isFinite(origins?.refreshMs) ? origins.refreshMs : 30_000;
  const grace = Math.max(45_000,refreshMs * 3);
  if (!isTime(frame.asOf) || now - frame.asOf > grace || frame.asOf > now + 30_000)
    return {label:'Stale',tone:'amber',stale:true};
  if (feed?.state === 'connecting' || origins?.state === 'loading')
    return {label:'Connecting',tone:'blue',stale:false};
  if (origins?.state === 'stale' || (isTime(feed?.checkedAt) && now - feed.checkedAt > grace))
    return {label:'Stale',tone:'amber',stale:true};
  if (feed?.state === 'connected') return {label:'Live',tone:'green',stale:false};
  return {label:'Connecting',tone:'blue',stale:false};
}
