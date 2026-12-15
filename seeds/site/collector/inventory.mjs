import {readScope} from '../../view/cloudflare/inventory.mjs';

// The classic script list and the paged Worker list are independent snapshots.
// A release can change revisions, page boundaries or deployed status between
// them. Re-read the entire inventory once; never splice pages from two reads.
const movingInventory = /^Incomplete Cloudflare inventory: (?:Workers|Worker identities|immutable Worker identities|undeployed Worker cross-check|deployed Worker revision cross-check|Worker coverage cross-check)$/;

export function temporaryFailure(error) {
  const message = error?.message ?? '';
  return movingInventory.test(message) ||
    /^Cloudflare inventory request failed: [\w ]+(?: \(HTTP (?:429|5\d\d)\))?$/.test(message);
}

export async function readCurrentScope(access, fetcher, suspend, readerScope) {
  // Route evidence is optional. Even many zone pages share one read budget.
  let routeDeadline;
  const inventoryFetch = readerScope ? (input, options) => {
    if (!new URL(input).pathname.endsWith('/workers/routes')) return fetcher(input, options);
    const now = Date.now();
    routeDeadline ??= now + 15_000;
    const remaining = Math.min(10_000, routeDeadline - now);
    if (remaining <= 0) throw new Error('Route evidence deadline reached.');
    return fetcher(input, {...options, signal:AbortSignal.timeout(remaining)});
  } : fetcher;
  const options = {...access, token:access.inventoryToken, includeIdentity:true, fetcher:inventoryFetch, readerScope};
  try {
    return await readScope(options);
  } catch (error) {
    if (!movingInventory.test(error?.message)) throw error;
    await suspend();
    return readScope(options);
  }
}
