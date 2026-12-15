import {isDeepStrictEqual} from 'node:util';
import {ledgerAuthorized} from '../data/authorized.mjs';
import {trafficWindows} from '../data/traffic.mjs';

const period = 5 * 60_000;
const hour = 12 * period;

export function retainTraffic() {
  const workers = new Map();
  function project(frame, received) {
    const {asOf, account} = frame;
    const earliest = Math.floor(asOf / period) * period - hour;
    const accountMismatch = account && (account.identity !== 'matched' ||
      account.reasons.includes('controller-enrollment-mismatch'));
    const targets = frame.targets.map(target => {
      const script = target.script;
      let worker = workers.get(script);
      if (accountMismatch || !ledgerAuthorized(target, account, asOf)) {
        // Account and target reads are independent. During a normal cron
        // rollover, withhold the previous lease's windows until both agree.
        const generation = received.get(script)?.body?.coverage?.checkedAt;
        const rollover = !accountMismatch && account?.cycle?.generation && generation &&
          generation !== account.cycle.generation && worker?.validUntil > asOf &&
          target.status === 'received' && target.enrollment === 'matched' && target.inventory === 'matched' &&
          target.serving === 'deployment-unconfirmed';
        if (!rollover) workers.delete(script);
        return {...target, trafficHistory: []};
      }
      const epoch = target.enrollmentSince ?? null;
      if (!worker || worker.validUntil <= asOf || worker.epoch !== epoch) {
        worker = {windows: new Map(), epoch};
        workers.set(script, worker);
      }
      worker.validUntil = target.validUntil;
      for (const start of worker.windows.keys()) if (start < earliest || start >= asOf) worker.windows.delete(start);
      const row = target.traffic;
      if (row && ['reported', 'no-row'].includes(row.state) && Number.isSafeInteger(row.start) &&
          row.start > 0 && row.start % period === 0 && row.end === row.start + period &&
          row.start >= earliest && row.end <= asOf) {
        worker.windows.set(row.start, {...row, readAt: target.checkedAt});
      }
      const trafficHistory = [...worker.windows.values()].sort((a, b) => a.start - b.start);
      return {...target, trafficHistory};
    });
    return {...frame, targets, traffic: trafficWindows(targets)};
  }
  function observe(script, previous, current) {
    if (!workers.has(script)) return;
    // An urgent read can detect and then recover from drift between two
    // browser frames. Invalidate on that read even while the tab is asleep.
    const prior = previous?.body, body = current?.body;
    if (!body || body.coverage?.verification !== 'matched' ||
        !['matched', 'observe-only'].includes(body.serving?.state) ||
        body.validUntil <= current.receivedAt || !isDeepStrictEqual(body.enrollment, prior?.enrollment) ||
        body.serving?.enrollmentFingerprint !== prior?.serving?.enrollmentFingerprint ||
        body.usage?.since !== prior?.usage?.since) workers.delete(script);
  }
  return {project, observe, clear: () => workers.clear()};
}
