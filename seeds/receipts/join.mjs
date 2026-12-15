import { proposeGrant } from '../cli/grant.mjs';
import { reconcile } from '../inventory.mjs';
import { accountAlias } from './input.mjs';
import { providerChecks } from './provider.mjs';

export async function joinReceipts(discovery, rows, token, fetcher = fetch) {
  const { inventory, accountId } = discovery;
  const alias = accountAlias(accountId);
  const active = new Map(inventory.scripts.map(row => [row.script, row]));
  if (active.size !== inventory.scripts.length) throw new Error('Discovery contains overlapping Worker identities.');
  const endpoints = providerChecks(discovery, token, fetcher);
  const claims = new Map();
  const owners = new Map(), latest = new Map(), disputed = new Set();
  const held = [], confirmed = [], incomplete = new Map();
  function hold(row, reason) {
    const entry = { company: row.company, script: row.script, reason };
    held.push(entry);
    return entry;
  }
  for (const row of rows) {
    const contradictory = ['account-identity-mismatch', 'owner-identity-mismatch', 'company-mismatch', 'unproven-owner-component'].includes(row.reason);
    const foreign = row.reason !== 'account-identity-mismatch' &&
      ((row.accountId && row.accountId !== accountId) || (row.accountAlias && row.accountAlias !== alias));
    if (!foreign && contradictory && row.script) disputed.add(row.script);
    if (!foreign && row.accountAlias === alias && row.script && row.company && row.reason !== 'site-out-of-scope') {
      if (!owners.has(row.script)) owners.set(row.script, new Set());
      owners.get(row.script).add(row.company);
      if (Number.isFinite(row.recordedAt)) latest.set(row.script, Math.max(latest.get(row.script) ?? -Infinity, row.recordedAt));
    }
    const reason = foreign ? 'account-out-of-scope' : row.reason || (row.accountAlias !== alias ? 'account-out-of-scope' :
      row.script === discovery.service ? 'defender-out-of-scope' : !active.has(row.script) ? 'missing-in-discovery' : null);
    if (reason) {
      const entry = hold(row, reason);
      if (foreign && row.reason) entry.receiptReason = row.reason;
      if (reason === 'unproven-receipt' && row.accountAlias === alias && row.script) {
        if (!incomplete.has(row.script)) incomplete.set(row.script, []);
        incomplete.get(row.script).push({ row, entry });
      }
      continue;
    }
    if (!claims.has(row.script)) claims.set(row.script, []);
    claims.get(row.script).push(row);
  }

  const currentApps = new Set();
  let deploymentReads = 0, hostChecks = 0;
  async function check([script, records]) {
    const row = active.get(script);
    const first = records[0];
    async function verify() {
      if (disputed.has(script) || owners.get(script)?.size !== 1 || records.some(r => r.company !== first.company || r.component !== first.component || r.pair !== first.pair))
        return 'conflicting-owner-receipts';
      if (first.component === 'page' && (!first.pair || !currentApps.has(first.pair))) return 'unverified-parent-app';
      deploymentReads++;
      const serving = await endpoints.serving(script);
      if (serving.reason) return serving.reason;
      const matching = [];
      for (const r of records) {
        if (r.version === serving.version && r.deployment === serving.deployment) matching.push(r);
      }
      if (!matching.length) return 'receipt-drift';
      // A historical deployment can serve again after rollback. A newer dated owner record must still agree.
      if (latest.has(script) && !matching.some(r => r.recordedAt === latest.get(script))) return 'newer-receipt-unconfirmed';
      const { targets: [target] } = proposeGrant(discovery, { scripts: [script] });
      if (reconcile(inventory, { accountId, targets: [target] }).issues.length ||
        matching.some(r => r.host && !target.hosts.includes(r.host))) return 'receipt-host-drift';
      hostChecks++;
      if (!await endpoints.hosts(row)) return 'host-drift';
      // Only a later, affirmative owner/health receipt for this same installation may
      // supersede an incomplete attempt. Preserve the old record and its chronology.
      const earlier = incomplete.get(script) ?? [];
      const completed = matching.filter(r => r.completed && r.pair && Number.isFinite(r.recordedAt))
        .sort((a, b) => b.recordedAt - a.recordedAt)[0];
      if (earlier.some(({ row: r }) => !completed || r.company !== completed.company ||
          r.component !== completed.component || r.pair !== completed.pair || !Number.isFinite(r.recordedAt) ||
          r.recordedAt >= completed.recordedAt)) return 'ambiguous-incomplete-receipt';
      for (const { row: r, entry } of earlier) {
        Object.assign(entry, { reason: 'superseded-receipt', previousReason: 'unproven-receipt',
          recordedAt: new Date(r.recordedAt).toISOString(), component: r.component,
          supersededBy: { recordedAt: new Date(completed.recordedAt).toISOString(),
            deployment: serving.deployment, version: serving.version } });
      }
      for (const r of records) if (!matching.includes(r)) hold(r, 'superseded-receipt');
      confirmed.push({ company: first.company, script, component: first.component, deployment: serving.deployment,
        version: serving.version, matchingReceipts: matching.length });
      if (first.component === 'app' && first.pair) currentApps.add(first.pair);
    }
    let reason;
    try { reason = await verify(); } catch { reason = 'verification-unavailable'; }
    if (reason) for (const r of records) hold(r, reason);
  }
  const entries = [...claims.entries()];
  // Verify apps before their separate page Workers. An orphaned page is never queried.
  for (const page of [false, true]) {
    const selected = entries.filter(([, rows]) => (rows[0].component === 'page') === page);
    for (let i = 0; i < selected.length; i += 4) await Promise.all(selected.slice(i, i + 4).map(check));
  }
  confirmed.sort((a, b) => a.script.localeCompare(b.script));
  held.sort((a, b) => (a.script ?? '').localeCompare(b.script ?? '') ||
    (a.company ?? '').localeCompare(b.company ?? '') || a.reason.localeCompare(b.reason));
  const grant = confirmed.length ? proposeGrant(discovery, { scripts: confirmed.map(r => r.script) }) : null;
  const report = { version: 1, accountAlias: alias, inventoryObservedAt: inventory.observedAt, checkedAt: Date.now(),
    deploymentReads, hostChecks, inventoryWorkersOutsideProposal: active.size - confirmed.length, proposed: confirmed.length, approved: false, confirmed, held };
  return { report, grant };
}
