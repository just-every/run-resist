import { assessGrant } from '../cli/discovery.mjs';
import { proposeGrant, readGrant } from '../cli/grant.mjs';
import { checkPins } from './release.mjs';
import { sameSet } from './standing.mjs';

const informational = new Set(['company-out-of-scope', 'standalone-out-of-scope', 'fleet-out-of-scope',
  'site-out-of-scope', 'hook-pointer-not-followed', 'account-out-of-scope', 'superseded-receipt']);

export async function reconcileFleet(discovery, options, receiptReport, previous, owners, standing, token) {
  const { inventory } = discovery;
  const byScript = new Map(inventory.scripts.map(row => [row.script, row]));
  const prior = new Map(previous?.targets.map(row => [row.script, row]));
  const confirmed = new Map(receiptReport.confirmed.map(row => [row.script, row]));
  const issues = [...owners.issues, ...receiptReport.held.filter(row => standing || !informational.has(row.reason))];
  // An ignored site file and a receipt from another account cannot claim a
  // Worker in this account. A different owner in this same account still can.
  const unresolved = new Set(receiptReport.held.filter(row => row.script &&
    !['account-out-of-scope', 'site-out-of-scope'].includes(row.reason) &&
    (!confirmed.has(row.script) || !informational.has(row.reason))).map(row => row.script));
  const explicit = [...new Set([...(options.script ?? []), ...confirmed.keys()])];
  for (const script of explicit) {
    if (!byScript.has(script) || script === discovery.service) issues.push({ script, reason: 'selected-worker-unavailable' });
  }
  const selected = explicit.filter(script => byScript.has(script) && script !== discovery.service);
  const catalogue = !!discovery.catalogue?.current.some(seed => seed.associatedCustomHosts.length);
  const candidate = selected.length || catalogue ? proposeGrant(discovery, { catalogue, scripts: selected }) : null;
  const changes = [], targets = [];
  const candidates = new Set(candidate?.targets.map(target => target.script));
  for (const [script, old] of prior) {
    if (!candidates.has(script)) {
      const possibleReassignments = inventory.scripts.filter(row => row.script !== script &&
        [...row.hosts, ...row.routeHosts, row.workersDevHost].some(host => old.hosts.includes(host))).map(row => row.script);
      issues.push({ script, reason: byScript.has(script) ? 'previous-target-unselected' : 'previous-worker-missing', possibleReassignments });
    }
  }
  for (const proof of inventory.routeProofs ?? []) {
    if (proof.state !== 'verified') issues.push({ host: proof.host, reason: 'route-' + proof.state });
  }
  const assessed = candidate ? assessGrant(readGrant(candidate), inventory) : null;
  const invalid = new Set(assessed?.issues.map(issue => issue.script));
  for (const issue of assessed?.issues ?? []) issues.push({ script: issue.script, reason: issue.kind });

  async function inspect(target) {
    const { script } = target, old = prior.get(script);
    if (unresolved.has(script) || invalid.has(script)) {
      issues.push({ script, reason: 'selected-worker-unconfirmed' });
      return;
    }
    if (old && !sameSet(old.hosts, target.hosts)) {
      issues.push({ script, reason: 'host-set-changed', previousHosts: old.hosts, currentHosts: target.hosts });
      return;
    }
    if (standing && (!old || !confirmed.has(script))) {
      issues.push({ script, reason: 'outside-standing-receipt-scope' });
      return;
    }
    const { pins, revision, change, reason } = await checkPins(discovery, target, old, confirmed.get(script), standing, token);
    if (reason) {
      issues.push({ script, reason });
      return;
    }
    targets.push({ ...target, revision, mode: old?.mode ?? 'observe', ...pins });
    changes.push({ script, change });
  }
  const rows = candidate?.targets ?? [];
  for (let i = 0; i < rows.length; i += 4) await Promise.all(rows.slice(i, i + 4).map(inspect));
  if (standing && !await owners.check()) issues.push({ reason: 'owner-file-changed-during-check' });
  if (!targets.length && !issues.length) issues.push({ reason: 'no-confirmed-targets' });
  const order = (a, b) => (a.script ?? '').localeCompare(b.script ?? '') || (a.reason ?? '').localeCompare(b.reason ?? '');
  targets.sort(order);
  const held = issues.length > 0;
  // Never replace a prior grant with a subset on missing/renamed scripts or hosts.
  const grant = targets.length && !(held && (previous || standing)) ?
    { ...candidate, approved: Boolean(standing && !held), targets } : null;
  if (grant) readGrant(grant);
  const enrolled = new Set(targets.map(target => target.script));
  return { grant, report: {
    version: 1, accountId: discovery.accountId, service: discovery.service, adminHost: discovery.adminHost,
    companies: [...new Set(options.company)].sort(), inventoryObservedAt: inventory.observedAt, checkedAt: Date.now(),
    state: held ? 'held' : grant?.approved ? 'approved' : 'proposed',
    approved: grant?.approved ?? false, changes: changes.sort(order), holds: issues.sort(order),
    previousTargets: previous?.targets ?? [], confirmedTargets: targets, receipts: receiptReport,
    unassignedWorkers: [...byScript.keys()].filter(script => script !== discovery.service && !enrolled.has(script))
  } };
}
