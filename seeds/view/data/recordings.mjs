import { readScope } from '../../cli/grant.mjs';
import { classifier } from '../../inventory/classify.mjs';
import { usageReceipts } from '../../doctor/usage.mjs';
import { count, time } from '../../doctor/account.mjs';

export function assertSameScope(expected, actual) {
  const a = readScope(expected);
  const b = readScope(actual);
  if (['accountId','service','adminHost'].some(k => a[k] !== b[k])) throw new Error('The receipts belong to different defender identities.');
}
function date(value) {
  const t = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isSafeInteger(t) && t > 0 ? t : null;
}

// A hosted exercise proves these recorded outcomes within its own isolated environment.
export function isolatedReceipt(input) {
  if (input == null) return null;
  const report = input.report;
  const quota = report?.quota;
  const checkedAt = date(input.checkedAt);
  if (input.verified !== true || !checkedAt || !quota || !Array.isArray(quota.linkedFeedReceipts)) {
    throw new Error('Use a verified hosted recording with linked outcome receipts.');
  }
  return {kind:'hosted-canary', checkedAt, startedAt:date(input.started), completedAt:date(input.proofCompleted),
    removed:input.removed === true, grantRevoked:input.grantRevoked === true,
    holdsApplied:quota.linkedFeedReceipts.includes('active') ? 1 : null,
    expired:quota.linkedFeedReceipts.includes('expired') && quota.expiredAtScheduledTime === true ? 1 : null,
    limitedRequests:count(quota.edge429Responses), originDenials:count(quota.origin429Responses),
    repairs:count(report.repaired), observedResponses:count(report.observed), leaseMs:count(quota.leaseMs)};
}

const slug = value => typeof value === 'string' && value.length <= 63 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const categories = ['site','demo','install','business','infrastructure','candidate','unknown'];

// A catalogue label needs a current owner entry and a matching custom-domain assignment in inventory.
export function applyDiscovery(input, rows, now, accountVisible) {
  if (!input) return {rows,inventory:null};
  const inventory = input.inventory;
  const asOf = time(inventory?.observedAt, now);
  if (!asOf || inventory.accountId !== input.accountId || !Array.isArray(inventory.scripts)) {
    throw new Error('Use a timestamped discovery receipt for the selected account.');
  }
  const scripts = new Map(inventory.scripts.map(r => [r?.script,r]));
  if (scripts.has(undefined) || scripts.size !== inventory.scripts.length) throw new Error('Invalid inventory rows.');
  const current = Array.isArray(input.catalogue?.current) ? input.catalogue.current : [];
  const catalogue = new Map(current.filter(entry => slug(entry?.seed)).map(entry => [entry.seed,entry]));
  const classify = classifier({catalogueSlugs:catalogue.keys()});
  const selectedListed = rows.filter(t => scripts.has(t.script)).length;
  const enriched = rows.map(row => {
    const item = scripts.get(row.script);
    const category = categories.includes(item?.category) ? item.category : null;
    const labels = {seed:null,surface:null,category,catalogueAsOf:asOf};
    const entry = catalogue.get(item?.seed);
    if (entry && item.classificationBasis === 'catalogue-custom-domain' && Array.isArray(item.hosts) &&
        Array.isArray(entry.hosts)) {
      const matching = entry.hosts.filter(h => h?.script === row.script && h.surface === item.surface &&
        typeof h.host === 'string' && item.hosts.includes(h.host)).map(h => h.host);
      const verified = classify(row.script,matching);
      if (verified.classificationBasis === 'catalogue-custom-domain' && verified.seed === entry.seed &&
          verified.category === category && verified.surface === item.surface) {
        labels.seed = entry.seed;
        labels.surface = verified.surface;
      }
    }
    return {...row,...labels};
  });
  const named = enriched.filter(t => t.seed);
  return {rows:enriched,inventory:accountVisible ? {asOf,listed:scripts.size,selectedListed,
    outsideSelected:scripts.size - selectedListed,undeployed:Array.isArray(inventory.undeployed) ? inventory.undeployed.length : null,
    catalogueSeeds:new Set(named.map(t => t.seed)).size,catalogueWorkers:named.length} : null};
}

// A scoped doctor may include one separately timed usage receipt per successful Worker read.
export function recordedUsage(input, selected, account, now) {
  const status = new Map();
  const allowed = new Set(selected.map(row => row.script));
  const seen = new Set();
  for (const row of Array.isArray(input) ? input : []) {
    if (!allowed.has(row?.script)) continue;
    if (seen.has(row.script)) {
      status.delete(row.script);
      continue;
    }
    seen.add(row.script);
    if (row.usage?.scope === 'enrollment' && Number.isSafeInteger(row.usage.asOf) && row.observedAt === Math.min(now,row.usage.asOf)) {
      status.set(row.script,{body:{usage:row.usage}});
    }
  }
  const verified = usageReceipts(selected,status,account ?? {identity:'outside-scope'},now);
  return new Map(verified.map(row => [row.script,row]));
}
