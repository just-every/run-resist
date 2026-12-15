import { assertScript, readGrant, readScope } from '../cli/grant.mjs';
import { count, time } from '../doctor/account.mjs';
import { createHash } from 'node:crypto';
import { readReceipt } from '../report/receipt.mjs';
import { scopedEvents } from './data/authorized.mjs';
import { liveAccount, liveTarget, targetRow } from './data/health.mjs';
import { historyTotals, projectHistory } from './data/history.mjs';
import { applyDiscovery, assertSameScope, isolatedReceipt, recordedUsage } from './data/recordings.mjs';
import { liveTraffic, recordedTraffic, trafficWindows, unavailable } from './data/traffic.mjs';
import { parseUsageRates, summarizeAgentUsage, summarizeUsage } from './usage.mjs';

function clock(now) {
  if (!Number.isSafeInteger(now) || now <= 0 || now > 8_640_000_000_000_000) throw new Error('Invalid view receipt time.');
  return now;
}

function summary(targets, account) {
  const howMany = f => targets.filter(f).length;
  const ready = k => targets.some(t => t.ready[k] !== null) ? howMany(t => t.ready[k] === true) : null;
  const known = targets.filter(t => t.holds !== null);
  const checked = targets.filter(t => t.status === 'received');
  const measured = predicate => checked.length ? checked.filter(predicate).length : null;
  const history = historyTotals(targets.map(t => t.history));
  return {targets:targets.length, received:howMany(t => ['received','manager-received'].includes(t.status)),
    observationReady:ready('observe'), enforcementReady:ready('enforce'), realTimeReady:ready('realTime'),
    activeHolds:known.length ? known.reduce((n,t) => n+t.holds,0) : null, holdStatusKnown:known.length,
    attention:howMany(t => t.reasons.some(r => r !== 'manager-scope')),
    periodicAccepted:measured(t => t.telemetry.periodic.state === 'accepted'),
    periodicNoRow:measured(t => t.telemetry.periodic.state === 'no-row'),
    edgeAccepted:measured(t => t.telemetry.edge.state === 'recently-accepted'),
    tailAccepted:measured(t => t.telemetry.tail.state === 'recently-accepted'),
    coverage:{enforceTargets:howMany(t => t.mode === 'enforce'), inventoryMatched:measured(t => t.inventory === 'matched'),
      admissionComplete:measured(t => t.telemetry.admission?.state === 'complete'),
      unassigned:count(account?.inventoryCandidatesUnassigned), unclassified:count(account?.inventoryScriptsUnclassified)},
    history,
    historyCoverage:Object.fromEntries(Object.keys(history).map(k => [k,howMany(t => t.history[k] !== null)]))};
}

function frame({source,scope,now,account,rows,bodies,events,feed,rates=parseUsageRates(),isolated=null,inventory=null,recordedUsage}) {
  const recorded = source === 'recorded';
  const {histories,events:publicEvents} = projectHistory({scripts:rows.map(r => r.script),bodies,events,
    manager:source === 'manager',accountVisible:account?.identity === 'matched',now});
  const observations = rows.map(row => recordedUsage?.get(row.script) ??
    {usage:bodies.get(row.script)?.usage ?? null, observedAt:row.checkedAt ?? now});
  const usage = summarizeUsage({production:recorded ? [] : observations, recorded:recorded ? observations : [],rates,now});
  const to = usage[recorded ? 'recorded' : 'production']['24h'].to;
  const targets = rows.map((row, index) => ({...row,history:histories.get(row.script),
    historySince:bodies.get(row.script)?.since ?? null,enrollmentSince:bodies.get(row.script)?.usage?.since ?? null,
    agentUsage:source === 'manager' ? null : summarizeAgentUsage(observations[index], {rates,now,to,recorded})}));
  return {version:1,source,scope,asOf:now,account,summary:summary(targets,account),targets,events:publicEvents,
    feed:{state:['connected','unavailable','connecting','recorded'].includes(feed?.state) ? feed.state : 'unknown',
      gap:feed?.gap === true || events?.some(e => count(e?.missingBefore) > 0) === true,checkedAt:time(feed?.checkedAt,now)},
    traffic:trafficWindows(targets),usage,isolated,inventory};
}

export async function buildFrame({policy,account=null,targets=new Map(),events=[],feed,source='operator',now=Date.now(),rates,discovery}) {
  clock(now);
  if (!['operator','manager','recorded'].includes(source) || !Array.isArray(policy?.targets) ||
      !(targets instanceof Map) || !Array.isArray(events)) throw new Error('Invalid scoped view input.');
  readScope(policy);
  if (policy.targets.some(t => !['observe','enforce'].includes(t?.mode) || !Array.isArray(t.hosts))) {
    throw new Error('Invalid view target enrollment.');
  }
  const manager = source === 'manager';
  const scripts = new Set(policy.targets.map(t => assertScript(t.script)));
  if (scripts.size !== policy.targets.length || (manager && scripts.size !== 1)) throw new Error('Invalid view target scope.');
  if (discovery && !manager) assertSameScope(policy,discovery);
  const accountResult = manager ? null : liveAccount(account,policy,now);
  const rawAccount = accountResult?.identity === 'matched' ? account.body : null;
  const roster = new Map((Array.isArray(rawAccount?.scripts) ? rawAccount.scripts : []).map(r => [r?.script,r]));
  const results = await Promise.all(policy.targets.map(target => liveTarget({target,result:targets.get(target.script),
    policy,manager,recorded:source === 'recorded',account:accountResult,roster,now})));
  const bodies = new Map();
  const rows = results.map(({row,body}) => {
    if (body) bodies.set(row.script,body);
    return {...row,traffic:liveTraffic(row,body,rawAccount,now)};
  });
  return frame({source,scope:manager ? 'manager' : account ? 'account' : 'targets',now,account:accountResult,
    ...applyDiscovery(manager ? null : discovery,rows,now,accountResult?.identity === 'matched'),bodies,
    events:scopedEvents(events,bodies,manager,rows,accountResult,now),feed,rates});
}

export async function snapshotFrame({doctor,metrics,isolated,manifest,discovery,rates}) {
  const receipt = readReceipt(doctor);
  let selected = receipt.targets;
  const reports = Array.isArray(metrics) ? metrics : metrics ? [metrics] : [];
  for (const other of [...reports,manifest,discovery]) if (other) assertSameScope(doctor.defender,other);
  if (manifest) {
    const policy = readGrant(manifest,{draft:manifest.approved === false});
    const digest = createHash('sha256').update(JSON.stringify(policy)).digest('hex');
    if (reports.some(report => report?.policyDigest && report.policyDigest !== digest)) {
      throw new Error('The Worker metrics receipt belongs to another manifest.');
    }
    const allowed = new Map(policy.targets.map(t => [t.script,t.mode]));
    selected = selected.filter(t => allowed.get(t.script) === t.mode);
  }
  const now = clock(receipt.checkedAt);
  const history = recordedTraffic(reports,new Set(selected.map(t => t.script)),now);
  const rows = selected.map(t => {
    const trafficHistory = history.get(t.script) ?? [];
    return {...targetRow(t,now),traffic:trafficHistory.at(-1) ?? unavailable(),trafficHistory};
  });
  const accountVisible = receipt.scope === 'account' && selected.length === receipt.targets.length;
  return frame({source:'recorded',scope:accountVisible ? 'account' : 'targets',
    now,account:accountVisible ? receipt.account : null,...applyDiscovery(discovery,rows,now,accountVisible),
    bodies:new Map(),events:[],feed:{state:'recorded',checkedAt:null},
    rates,isolated:isolatedReceipt(isolated),recordedUsage:recordedUsage(doctor.usage,selected,receipt.account,now)});
}
