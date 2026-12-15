import {readMetrics} from '../../../metrics.mjs';
import {completedWindow} from '../../../metrics/provider.mjs';

// Each provider window is immutable in this cache, and an inventory renewal
// replaces the reader so measurements cannot carry across a changed binding.
export function invocationReader({accountId, token, fetcher}) {
  let last;
  return async (targets, owners, now) => {
    const withoutCustomDomains = targets.filter(target => !target.hasCustomDomain);
    if (!withoutCustomDomains.length) return new Map();
    const window = completedWindow(now);
    if (last?.end === window.end) return last.totals;
    // Only count windows wholly within the revision the owner linked.
    const scripts = withoutCustomDomains.filter(target => owners.get(target.script).since <= window.start)
      .map(target => target.script);
    const totals = new Map();
    if (scripts.length) {
      const {start, end, rows, missingScripts} = await readMetrics({accountId, scripts, now, token, fetcher});
      for (const {script, requests, sampled} of rows) {
        totals.set(script, {measured:requests, measurement:{start, end, sampled, state:'measured'}});
      }
      for (const script of missingScripts) {
        totals.set(script, {measured:null, measurement:{start, end, sampled:null, state:'no-row'}});
      }
    }
    last = {end:window.end, totals};
    return totals;
  };
}
