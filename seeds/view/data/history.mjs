import { createHash } from 'node:crypto';
import { count, time } from '../../doctor/account.mjs';

const endings = ['expired', 'paused', 'resumed', 'released', 'recovered', 'interrupted', 'drift', 'resynced', 'policy-updated'];
const sources = ['edge', 'tail', 'periodic'];
const origins = ['deterministic', 'model'];
const models = ['pending', 'budget', 'unrequested', 'observe', 'escalate', 'throttle', 'ineligible', 'invalid', 'invalidated', 'timed-out', 'unavailable'];
const alertKinds = ['denials', 'rate', 'errors', 'surge'];
const optional = (value, allowed) => allowed.includes(value) ? value : null;
const array = value => Array.isArray(value) ? value : [];
const fields = ['holdsApplied', 'limitedRequests', 'repairs', 'observedResponses', 'alerts', 'released', 'expired'];
const empty = () => Object.fromEntries(fields.map(field => [field, null]));
const max = (a, b) => a === null ? b : b === null ? a : Math.max(a, b);
const sum = values => values.every(value => value === null) ? null : count(values.reduce((a, b) => a + (b ?? 0), 0));

export function historyTotals(histories) {
  return Object.fromEntries(fields.map(field => [field, sum(histories.map(row => row[field]))]));
}

// Receipt identifiers and manager cursors are used only inside this projector, including for deduplication.
function key(...parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
}

export function projectHistory({scripts, bodies, events, manager, accountVisible, now}) {
  const rows = new Map();
  const actions = new Map();
  const repairs = new Map();
  const histories = new Map(scripts.map(script => [script, empty()]));
  const known = (script, field, n = 0) => {
    if (n !== null) histories.get(script)[field] = max(histories.get(script)[field], n);
  };
  function emit(identity, event) {
    const id = key(event.script, event.type, identity);
    const previous = rows.get(id);
    if (previous?.type === 'alert' && previous.model && previous.model !== 'pending' && event.model === 'pending') return;
    if (previous?.type === 'repair') event.count = max(previous.count,event.count);
    rows.set(id, {...event, id});
  }
  function accept(event, script, identity) {
    if (!event || !time(event.at, now) || !identity || (script !== null && !histories.has(script))) return;
    const {type, at} = event;
    if (script === null) {
      if (manager || !accountVisible) return;
      const kind = {coverage:'coverage-change', incident:'cross-seed-origin-denials', perimeter:'multi-zone-waf'}[type];
      if (!kind || event.kind !== kind) return;
      emit(identity, {script, type, kind, at, ...(type === 'perimeter' && {requests: count(event.requests)})});
      return;
    }
    if (type === 'alert' && alertKinds.includes(event.kind) && sources.includes(event.source)) {
      emit(identity, {script, type, at, kind:event.kind, source:event.source,
        ...(!manager && {model:optional(event.model, models), requests:count(event.requests), denials:count(event.denials), errors:count(event.errors)})});
    }
    if (type === 'repair' && event.kind === 'shared-cache-cookie' && ['observed', 'repaired'].includes(event.outcome)) {
      const repairKey = key(script, identity, event.outcome);
      const n = manager ? null : count(event.count);
      repairs.set(repairKey, {script, outcome:event.outcome, count:max(repairs.get(repairKey)?.count ?? null, n)});
      emit([identity, event.outcome, at], {script, type, at, kind:event.kind, outcome:event.outcome, count:n});
    }
    if (type === 'action' && ['active', ...endings].includes(event.receipt)) {
      const id = key(script, identity);
      const origin = optional(event.origin, origins);
      const limited = manager ? null : count(event.limited);
      const started = manager ? null : time(event.started, now);
      // An ended ledger receipt preserves the original start, even if the feed evicted it.
      const start = started && started <= at ? started : event.receipt === 'active' ? at : null;
      if (start) emit([identity, 'active'], {script, type, at:start, kind:'hold', receipt:'active', origin, ...(event.receipt === 'active' && {limited})});
      if (event.receipt !== 'active') emit([identity, event.receipt], {script, type, at, kind:'hold', receipt:event.receipt, origin, limited});
      actions.set(id, {script, limited:max(actions.get(id)?.limited ?? null, limited)});
    }
  }
  for (const event of array(events)) {
    const script = event?.script ?? null;
    const ref = manager ? event?.cursor : event?.id;
    if (typeof ref === 'string' && ref.length <= 160) accept(event, script, ref);
  }
  for (const [script, body] of bodies) {
    if (manager || !histories.has(script)) continue;
    if (Array.isArray(body.alerts)) known(script, 'alerts');
    if (Array.isArray(body.history) && Array.isArray(body.active)) {
      for (const field of ['holdsApplied', 'released', 'expired']) known(script, field);
    }
    known(script, 'limitedRequests', count(body.limited));
    known(script, 'repairs', count(body.measuredRepairs));
    for (const alert of array(body.alerts)) accept({...alert, type:'alert'}, script, alert?.id);
    for (const action of [...array(body.active), ...array(body.history)]) {
      if (action) accept({...action, type:'action', started:action.at,
        at:action.receipt === 'active' ? action.at : action.ended}, script, action.id);
    }
    if (Object.hasOwn(body, 'outgoing') && body.outgoing === null) {
      known(script, 'repairs');
      known(script, 'observedResponses');
    }
    const out = body.outgoing;
    if (out?.kind === 'shared-cache-cookie' && typeof out.id === 'string') {
      for (const outcome of ['repaired', 'observed']) {
        const repairKey = key(script, out.id, outcome);
        repairs.set(repairKey, {script,outcome,count:max(repairs.get(repairKey)?.count ?? null,count(out[outcome]))});
      }
      const outcome = out.lastOutcome;
      if (['observed', 'repaired'].includes(outcome)) accept({type:'repair', kind:out.kind,
        at:out.lastAt, outcome, count:out[outcome]}, script, out.id);
    }
  }
  const retained = [...rows.values()].sort((a,b) => b.at - a.at || a.id.localeCompare(b.id));
  const counted = new Map();
  for (const row of retained) {
    if (row.script === null) continue;
    const field = row.type === 'alert' ? 'alerts' : row.type === 'action' ?
      ({active:'holdsApplied', released:'released', expired:'expired'})[row.receipt] : null;
    if (!field) continue;
    const pair = key(row.script,field);
    const n = (counted.get(pair) ?? 0) + 1;
    counted.set(pair,n);
    known(row.script, field, n);
  }
  const totals = new Map();
  function add(script, field, n) {
    if (n === null) return;
    const pair = key(script,field);
    const total = (totals.get(pair) ?? 0) + n;
    if (count(total) === null) throw new Error('Invalid historical defence count.');
    totals.set(pair,total);
    known(script, field, total);
  }
  for (const action of actions.values()) add(action.script, 'limitedRequests', action.limited);
  for (const repair of repairs.values()) add(repair.script, repair.outcome === 'repaired' ? 'repairs' : 'observedResponses', repair.count);
  return {histories, events:retained};
}
