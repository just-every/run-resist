import { currentAccount, ledgerAuthorized, scopedLedger } from './authorized.mjs';
import { assertScript } from '../../cli/grant.mjs';
import { accountHealth, count, fresh, time } from '../../doctor/account.mjs';
import { targetHealth } from '../../doctor/target.mjs';
import { enrollmentFingerprint } from '../../runtime/authority-shape.mjs';

const problems = ['account-unconfirmed','identity-mismatch','target-not-found','access-denied','request-throttled',
  'request-deadline','request-budget-exhausted','status-unavailable'];
const safeProblem = value => problems.includes(value) ? value : 'status-unavailable';

function blankTelemetry() {
  const source = () => ({state:'unknown', transportAt:null, acceptedAt:null});
  return {edge:source(), tail:source(), periodic:{state:'unknown', acceptedThrough:null, sampled:null},
    admission:null, pressure:{detector:null, model:null, holds:null}, perimeter:'unknown', dropped:null, lastDropAt:null};
}

export function targetRow(row, checkedAt) {
  const received = row.status === 'received';
  const telemetry = row.telemetry ?? blankTelemetry();
  if (telemetry.admission && !telemetry.admission.state) {
    const {confirmedHosts,unconfirmedHostPositions} = telemetry.admission;
    telemetry.admission = {...telemetry.admission, state:unconfirmedHostPositions.length ? 'incomplete' : 'complete',
      totalHosts:confirmedHosts + unconfirmedHostPositions.length};
  }
  return {script:assertScript(row.script), mode:row.mode, required:row.required, status:row.status,
    ready:Object.fromEntries(['observe','enforce','realTime'].map(k =>
      [k,received && typeof row.ready?.[k] === 'boolean' ? row.ready[k] : null])),
    reasons:row.reasons ?? [], inventoryIssues:row.inventoryIssues ?? [], telemetry,
    holds:count(row.holds), paused:typeof row.paused === 'boolean' ? row.paused : null,
    inventory:row.inventory ?? 'unknown', serving:row.serving ?? 'unknown', enrollment:row.enrollment ?? 'unknown',
    checkedAt, checkGeneration:count(row.checkGeneration), validUntil:count(row.validUntil)};
}

export function liveAccount(result, policy, now) {
  if (!result) return null;
  const body = result.body;
  if (body && (body.accountId !== policy.accountId || body.service !== policy.service || body.adminHost !== policy.adminHost)) {
    return {...accountHealth({problem:'identity-mismatch'}, policy, now),checkedAt:time(result.receivedAt,now)};
  }
  return {...accountHealth(body ? result : {problem:safeProblem(result.problem)}, policy, now), checkedAt:time(result.receivedAt,now)};
}

export async function liveTarget({target, result, policy, manager, recorded, account, roster, now}) {
  let body = result?.body;
  const receivedAt = time(result?.receivedAt, now);
  let problem = result ? safeProblem(result.problem) : 'awaiting-read';
  if (body && (body.script !== target.script || (manager ? body.mode !== target.mode :
      body.accountId !== policy.accountId || body.service !== policy.service))) {
    body = null;
    problem = 'identity-mismatch';
  }
  if (body && (!fresh(receivedAt, now) || (manager &&
      (!fresh(body.checkedAt,now) || !Number.isSafeInteger(body.expires) || !Number.isSafeInteger(body.validUntil) ||
        Math.min(body.expires,body.validUntil) <= now)))) {
    body = null;
    problem = 'status-unavailable';
  }
  const identity = {script:target.script, mode:target.mode, required:target.mode};
  if (!body) return {row:targetRow({...identity,status:problem,reasons:problem === 'awaiting-read' ? [] : [problem]},receivedAt)};
  if (manager) return {row:{...targetRow({...identity,status:'manager-received',validUntil:body.validUntil,
    checkGeneration:body.checkedAt, paused:body.paused, reasons:['manager-scope']},receivedAt),readerExpiresAt:count(body.expires)}};
  try {
    const expectedEnrollment = await enrollmentFingerprint(policy,target);
    const health = targetHealth(target,{body,expectedEnrollment},account ?? accountHealth(null,policy,now),
      target.mode,now,roster.get(target.script));
    const row = targetRow(health,receivedAt);
    if (account && !currentAccount(account,now)) {
      row.ready = {observe:null,enforce:null,realTime:null};
      row.reasons = [...new Set([...row.reasons,'account-unconfirmed'])];
    }
    if (!ledgerAuthorized(row,account,now)) {
      return {row:{...row,telemetry:blankTelemetry(),holds:null,paused:null}};
    }
    const scoped = scopedLedger(body,row,now,recorded);
    row.holds = Array.isArray(scoped.active) ? scoped.active.filter(action => action.expires > now).length : null;
    return {row,body:scoped};
  } catch {
    return {row:targetRow({...identity,status:'status-unavailable',reasons:['status-unavailable']},receivedAt)};
  }
}
