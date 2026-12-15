import {deliveryVerification, enrollmentFingerprint} from './authority-shape.mjs';
import {policy} from './policy.mjs';

// Each Worker isolate has one immutable compiled policy. Cache completed digests only.
let fingerprints;
export async function prepareCoverage() {
  if (!fingerprints) {
    const config = policy();
    fingerprints = new Map(await Promise.all(config.targets.map(async target =>
      [target.script, await enrollmentFingerprint(config, target)])));
  }
}

export function servingVerification(entry, receipt, generation, now = Date.now()) {
  const target = entry && policy().target(entry.script);
  if (!target || entry.enrollment !== target.mode || entry.verification !== 'matched') return 'ledger-unconfirmed';
  const state = deliveryVerification(target, fingerprints?.get(target.script), generation, receipt, now);
  if (state === 'observe-only') return 'matched';
  return state === 'deployment-unconfirmed' ? 'ledger-unconfirmed' : state;
}

// Compare completed checks, including serving receipts from the target ledgers.
// Keep the last reliable roster across inventory failures and Worker restarts.
function stateOf(entry, receipt, generation) {
  if (entry.enrollment === 'unassigned') return entry.inventory === 'listed' ? 'unassigned' : null;
  if (entry.verification !== 'matched') return entry.issues?.[0] ?? 'unverified';
  return servingVerification(entry, receipt, generation);
}

export function coverageChange(store, generation, service) {
  const inventory = store.read('sources').inventory.state;
  const previous = store.read('watchInventory');
  const sourceChanged = previous ? previous.state !== inventory : inventory === 'unavailable';
  const counts = {};
  const examples = [];
  if (inventory === 'received') {
    const last = new Map(store.sql.exec('SELECT script,state FROM watch_coverage').toArray().map(row => [row.script, row.state]));
    const rows = store.sql.exec(`SELECT script,entry,json_extract(receipt,'$.generation') AS generation,
      json_extract(receipt,'$.delivered') AS delivered,json_extract(receipt,'$.validUntil') AS validUntil,
      json_extract(receipt,'$.serving') AS serving
      FROM coverage WHERE checked=? AND script<>? ORDER BY script`, generation, service);
    function record(script, from, to) {
      counts[to] = (counts[to] ?? 0) + 1;
      if (examples.length < 8) examples.push({script, from, to});
    }
    for (const row of rows) {
      const {script} = row;
      const delivery = {generation: row.generation, delivered: row.delivered === 1, validUntil: row.validUntil, serving: JSON.parse(row.serving)};
      const state = stateOf(JSON.parse(row.entry), delivery, generation);
      if (!state) continue;
      const from = last.get(script) ?? null;
      last.delete(script);
      if (state === from) continue;
      store.sql.exec('INSERT OR REPLACE INTO watch_coverage VALUES(?,?)', script, state);
      if (previous?.initialized || (state !== 'unassigned' && state !== 'matched')) record(script, from, state);
    }
    for (const [script, from] of last) {
      store.sql.exec('DELETE FROM watch_coverage WHERE script=?', script);
      record(script, from, 'no-longer-listed');
    }
  }
  if (!previous || sourceChanged) {
    store.write('watchInventory', {state: inventory, initialized: inventory === 'received' || previous?.initialized === true});
  }
  if (!sourceChanged && !examples.length) return null;
  return {generation, inventory, counts, examples};
}
