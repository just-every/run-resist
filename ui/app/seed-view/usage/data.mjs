export const WINDOWS = [
  { id: '1h', label: '1 hour' },
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
];

export function recordingList(frame) {
  return Array.isArray(frame?.recordings)
    ? frame.recordings.filter((recording) => recording && recording.frame && typeof recording.frame === 'object')
    : [];
}

function hasReportedUsage(windows) {
  if (!windows || typeof windows !== 'object') return false;
  return Object.values(windows).some((window) => {
    if (!window || typeof window !== 'object') return false;
    if (window.counters && typeof window.counters === 'object' && Object.values(window.counters).some((value) => Number.isSafeInteger(value))) return true;
    if (Array.isArray(window.series) && window.series.some((point) => point && typeof point === 'object' && Object.values(point).some((value) => Number.isSafeInteger(value)))) return true;
    return Number.isSafeInteger(window.coverage?.observedSources) && window.coverage.observedSources > 0;
  });
}

export function scopeOptions(frame, { isolatedMode = false } = {}) {
  const options = [{
    id: 'current', label: isolatedMode ? 'Isolated recording' : 'System window', frame,
    lane: isolatedMode ? 'recorded' : 'production', isolated: isolatedMode,
  }];
  if (!isolatedMode && hasReportedUsage(frame?.usage?.recorded)) {
    options.push({ id: 'earlier', label: 'Earlier observed', frame, lane: 'recorded', isolated: false });
  }
  for (const [index, recording] of recordingList(frame).entries()) {
    const providedLabel = typeof recording.label === 'string' && recording.label.trim() ? recording.label.trim() : 'Isolated run';
    options.push({
      id: `run:${index}`,
      label: providedLabel,
      detail: providedLabel,
      frame: recording.frame,
      lane: 'recorded',
      isolated: true,
    });
  }
  return options;
}

export function selectedScope(frame, id, options = {}) {
  return scopeOptions(frame, options).find((option) => option.id === id) ?? scopeOptions(frame, options)[0];
}

export function windowData(frame, lane, period) {
  const windows = frame?.usage?.[lane];
  return windows && Object.hasOwn(windows, period) ? windows[period] : null;
}

export function onDeviceCharge(window) {
  const remote = window?.estimate?.onDevice;
  return remote && Number.isSafeInteger(remote.calls) && remote.calls > 0 && Number.isFinite(remote.remoteInferenceUsd)
    ? remote
    : null;
}

export function pureOnDeviceUsage(window) {
  const remote = onDeviceCharge(window);
  const modelCalls = window?.counters?.modelCalls;
  return remote && Number.isSafeInteger(modelCalls) && remote.calls === modelCalls ? remote : null;
}

export function trafficRows(frame) {
  if (!Array.isArray(frame?.traffic)) return [];
  return [...frame.traffic].filter((row) => row && typeof row === 'object')
    .sort((left, right) => (left.start ?? 0) - (right.start ?? 0));
}

export function targetTraffic(frame) {
  if (!Array.isArray(frame?.targets)) return [];
  return frame.targets.map((target) => ({ target, traffic: target?.traffic }))
    .filter(({ traffic }) => traffic && typeof traffic === 'object');
}

export function sourceLabel(frame, scope) {
  if (scope?.isolated) return 'Isolated local recording';
  if (scope?.id === 'earlier') return 'Earlier observed usage';
  if (scope?.lane === 'recorded') return frame?.source === 'recorded' ? 'Recorded system snapshot' : 'Earlier observed usage';
  if (frame?.source === 'recorded') return 'Recorded system snapshot';
  if (frame?.source === 'operator') return 'Current operator read';
  if (frame?.source === 'manager') return 'Current manager read';
  return 'System usage';
}

export function timestamp(frame) {
  return Number.isFinite(frame?.asOf) ? frame.asOf : Number.isFinite(frame?.checkedAt) ? frame.checkedAt : null;
}
