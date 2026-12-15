import {setTimeout as sleep} from 'node:timers/promises';
import {buildFrame} from '../data.mjs';
import {retainTraffic} from './history.mjs';

function problem(error) {
  if (error.problem === 'identity-mismatch') return error.problem;
  if ([401, 403].includes(error.status)) return 'access-denied';
  if (error.status === 404) return 'target-not-found';
  if (error.status === 429) return 'request-throttled';
  return 'status-unavailable';
}

export function monitor(access, {rates, discovery} = {}) {
  const stop = new AbortController();
  const signal = stop.signal;
  const {policy, source} = access;
  const scripts = policy.targets.toSorted((a, b) => Number(b.mode === 'enforce') - Number(a.mode === 'enforce'))
    .map(target => target.script);
  const allowed = new Set(scripts);
  const history = source === 'operator' ? retainTraffic() : null;
  const targets = new Map();
  const urgent = new Set();
  const holdExpiries = new Map();
  let account = access.account ? {problem: 'awaiting-read'} : null;
  let events = [], next = 0, accountUrgent = false;
  let feed = {state: 'connecting', gap: false, checkedAt: null};
  let revoked = false, managerLease = null;
  let version = 0, cache;
  function invalidate() {
    revoked = true;
    cache = null;
    managerLease = null;
    events = [];
    urgent.clear();
    holdExpiries.clear();
    history?.clear();
    targets.clear();
    for (const script of scripts) targets.set(script, {problem: 'access-denied', receivedAt: Date.now()});
    if (access.account) account = {problem: 'access-denied', receivedAt: Date.now()};
    feed = {...feed, state: 'unavailable', checkedAt: Date.now()};
    version++;
    stop.abort();
  }
  function rememberExpiry(script, expires, now) {
    if (source === 'operator' && Number.isSafeInteger(expires) && expires > now &&
        expires < (holdExpiries.get(script) ?? Infinity)) holdExpiries.set(script, expires);
  }
  async function watch() {
    let after = null, failures = 0;
    while (!signal.aborted) {
      let delay = 500;
      try {
        const timeout = source === 'manager' ? 8000 : 32_000;
        const page = await access.alerts(after, AbortSignal.any([signal, AbortSignal.timeout(timeout)]));
        if (signal.aborted) break;
        if (page.gap) { events = []; accountUrgent = true; }
        events = events.concat(page.events).slice(-256);
        for (const event of page.events) {
          if (allowed.has(event.script)) {
            urgent.add(event.script);
            if (event.type === 'action' && event.receipt === 'active') rememberExpiry(event.script, event.expires, Date.now());
          }
          if (event.type === 'coverage' && event.script === null) {
            accountUrgent = true;
            for (const item of Array.isArray(event.examples) ? event.examples : []) {
              if (allowed.has(item?.script)) urgent.add(item.script);
            }
          }
          if (event.type === 'incident' && Array.isArray(event.scripts)) {
            for (const script of event.scripts) if (allowed.has(script)) urgent.add(script);
          }
        }
        const caughtUp = source === 'manager' ? page.events.length < 64 : page.cursor === page.latest;
        feed = {state: caughtUp ? 'connected' : 'connecting', gap: feed.gap || Boolean(page.gap) ||
          page.events.some(row => row.missingBefore > 0), checkedAt: Date.now()};
        after = page.cursor;
        failures = 0;
        if (source === 'manager' && page.events.length < 64) delay = 2000;
      } catch (error) {
        if (signal.aborted) break;
        if (problem(error) === 'access-denied') { invalidate(); break; }
        feed = {...feed, state: 'unavailable', checkedAt: Date.now()};
        delay = Math.min(60_000, 2000 * 2 ** Math.min(failures++, 5));
      }
      version++;
      await sleep(delay, undefined, {signal});
    }
  }
  async function receive(read) {
    try {
      const body = await read(AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
      return {body, receivedAt: Date.now()};
    } catch (error) {
      return {problem: problem(error), receivedAt: Date.now()};
    }
  }
  async function checkStatus() {
    // Reserve half each read batch for round-robin coverage even under a flood.
    // A target gets at most one event-driven refresh per ten seconds.
    let failedBatches = 0;
    while (!signal.aborted) {
      const now = Date.now(), batch = new Set();
      // A read after the lease end collects the actual closing receipt. An
      // expired deadline is consumed once, even if the upstream read fails.
      for (const [script, expires] of holdExpiries) {
        if (expires > now) continue;
        holdExpiries.delete(script);
        urgent.delete(script);
        batch.add(script);
        if (batch.size === 3) break;
      }
      for (const script of urgent) {
        if (batch.size >= 3) break;
        if (now - (targets.get(script)?.receivedAt ?? 0) < 10_000) continue;
        urgent.delete(script);
        batch.add(script);
        if (batch.size === 3) break;
      }
      for (let visited = 0; visited < scripts.length && batch.size < 6; visited++) {
        const script = scripts[next++ % scripts.length];
        const renewing = source === 'manager' && managerLease !== null && managerLease - now < 10_000;
        if (now - (targets.get(script)?.receivedAt ?? 0) >= (renewing ? 2500 : 60_000)) batch.add(script);
      }
      const jobs = [...batch].map(async script => {
        const row = await receive(s => access.target(script, s));
        if (signal.aborted) return;
        if (source === 'manager' && row.problem === 'access-denied') { invalidate(); return; }
        if (source === 'manager' && row.body) managerLease = row.body.validUntil;
        for (const hold of Array.isArray(row.body?.active) ? row.body.active : []) rememberExpiry(script, hold?.expires, row.receivedAt);
        history?.observe(script, targets.get(script), row);
        targets.set(script, row);
        version++;
        return row;
      });
      if (access.account && now - (account?.receivedAt ?? 0) >= (accountUrgent ? 10_000 : 60_000)) jobs.push((async () => {
        accountUrgent = false;
        const row = await receive(s => access.account(s));
        if (!signal.aborted) {
          if (!row.body || account?.body?.policyDigest !== row.body.policyDigest) history?.clear();
          account = row;
          version++;
        }
        return row;
      })());
      const rows = await Promise.all(jobs);
      if (rows.length) failedBatches = rows.every(row => row?.problem === 'status-unavailable') ? failedBatches + 1 : 0;
      const cooldown = rows.some(row => row?.problem === 'request-throttled') ? 60_000 :
        Math.min(60_000, 2500 * 2 ** Math.min(5, failedBatches));
      await sleep(cooldown, undefined, {signal});
    }
  }
  function frame() {
    const now = Date.now();
    if (now >= access.expires && !revoked) invalidate();
    if (!revoked && managerLease !== null && now >= managerLease) {
      // A sleeping laptop or an upstream outage can outlast the known
      // inventory lease. Forget sensitive history until a fresh scoped read.
      managerLease = null;
      cache = null;
      events = [];
      urgent.add(scripts[0]);
      targets.set(scripts[0], {problem: 'access-denied', receivedAt: now});
      feed = {...feed, state: 'unavailable', gap: true, checkedAt: now};
      version++;
    }
    if (!cache || cache.version !== version || now >= cache.until) {
      const received = new Map(targets);
      const revision = version;
      const projected = buildFrame({policy, source, account, targets: received,
        events: source === 'manager' && managerLease === null ? [] : events, feed, now, rates, discovery});
      let until = now + 2000;
      for (const expires of holdExpiries.values()) if (expires > now) until = Math.min(until, expires);
      cache = {until, version, frame: projected.then(value => {
        if (revision !== version) return frame();
        return history && !signal.aborted ? history.project(value, received) : value;
      })};
    }
    return cache.frame;
  }
  async function sampleHistory() {
    // Browser timers can sleep in a background tab. One projection per minute
    // keeps the observed five-minute windows without triggering defender reads.
    let failed = false;
    while (history && !signal.aborted) {
      await sleep(60_000, undefined, {signal});
      try { await frame(); failed = false; }
      catch {
        if (!failed) console.warn('The current traffic history sample could not be projected.');
        failed = true;
      }
    }
  }
  const done = Promise.allSettled([watch(), checkStatus(), sampleHistory()]);
  return {frame, async close() { stop.abort(); history?.clear(); await done; }};
}
