import {readInventory} from '../../inventory.mjs';
import {classifier} from '../../inventory/classify.mjs';
import {accountPattern, canonicalTimestamp, scriptPattern} from '../../inventory/provider.mjs';

const seedLabel = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const classify = classifier();

export function ownerTargets(bindings, accountId) {
  const owners = new Map();
  if (bindings === undefined) return owners;
  if (bindings?.accountId !== accountId) {
    throw new Error('Owner bindings must select the same Cloudflare account.');
  }
  if (!Array.isArray(bindings.targets) || Object.keys(bindings).some(key => !['accountId','targets'].includes(key))) {
    throw new Error('Invalid owner bindings.');
  }
  const ids = new Set();
  for (const target of bindings.targets) {
    if (!target || Object.keys(target).some(key => !['script','seed','revision','workerId'].includes(key)) ||
        typeof target.script !== 'string' || !scriptPattern.test(target.script) ||
        typeof target.seed !== 'string' || target.seed.length > 128 || !seedLabel.test(target.seed) ||
        Object.hasOwn(target, 'revision') === Object.hasOwn(target, 'workerId') || owners.has(target.script)) {
      throw new Error('Invalid or ambiguous owner binding.');
    }
    const {script, seed, workerId} = target;
    if (Object.hasOwn(target, 'workerId')) {
      if (typeof workerId !== 'string' || !accountPattern.test(workerId) || ids.has(workerId)) {
        throw new Error('Invalid or ambiguous owner binding.');
      }
      ids.add(workerId);
      owners.set(script, {seed, workerId});
    } else {
      const revision = canonicalTimestamp(target.revision);
      if (!revision) throw new Error('Invalid or ambiguous owner binding.');
      owners.set(script, {seed, revision});
    }
  }
  return owners;
}

function matchesOwner(row, owner, workerId) {
  if (!owner || (owner.workerId ? workerId !== owner.workerId : row.revision !== owner.revision)) return false;
  return !row.hosts.some(host => {
    const {seed} = classify(row.script, [host]);
    return seed && seed !== owner.seed;
  });
}

export async function readScope({accountId, token, bindings, fetcher, mode = 'account', includeIdentity = false, readerScope}) {
  if (!['account', 'bindings'].includes(mode)) throw new Error('Invalid inventory scope.');
  const owners = ownerTargets(typeof bindings === 'function' ? await bindings() : bindings, accountId);
  const identities = new Map();
  const owned = (row, ids) => matchesOwner(row, owners.get(row.script), ids.get(row.script));
  const routeHosts = readerScope ? (rows, ids) => readerScope.routeHosts(rows, ids, row => owned(row, ids)) : undefined;
  const {scripts, observedAt} = await readInventory({accountId, token, fetcher, routeHosts}, (script, workerId) => {
    identities.set(script, workerId);
  });
  readerScope?.inspect(scripts, identities, row => owned(row, identities));
  const targets = [];
  let customHosts = 0, workersDevHosts = 0;
  let unmatchedBindings = owners.size;
  for (const row of scripts) {
    const owner = owners.get(row.script);
    if (mode === 'bindings' && !owner) continue;
    if (owner) {
      if (!owned(row, identities)) continue;
      unmatchedBindings--;
    }
    const seed = row.seed ?? owner?.seed;
    if (!seed) continue;
    customHosts += row.hosts.length;
    if (row.workersDevHost) workersDevHosts++;
    targets.push({
      script:row.script, seed, name:seed, category:row.seed ? row.category : 'business',
      ...(row.surface && {surface:row.surface}),
      hosts:row.workersDevHost ? [...row.hosts, row.workersDevHost] : row.hosts,
      hasCustomDomain:row.hosts.length > 0,
      boundRevision:owner?.revision,
      ...(includeIdentity && {workerId:identities.get(row.script)}),
    });
  }
  return {targets, customHosts, workersDevHosts, inventoryAt:observedAt,
    deployed:mode === 'account' ? scripts.length : null,
    unclassified:mode === 'account' ? scripts.length - targets.length : null, unmatchedBindings};
}
