import {accountPattern} from '../../inventory/provider.mjs';
import {readCountries} from './countries.mjs';
import {readScope} from './inventory.mjs';
import {countryScope, rememberScope} from './monitor/hosts.mjs';
import {invocationReader} from './monitor/invocations.mjs';
import {edgeWindow, project, refreshMs} from './monitor/project.mjs';

const inventoryMs = 3 * 60_000;

export function cloudflareMonitor({accountId, inventoryToken, analyticsToken, bindings, fetcher = fetch}) {
  if (typeof accountId !== 'string' || !accountPattern.test(accountId) ||
      ![inventoryToken, analyticsToken].every(token => typeof token === 'string' && token.trim())) {
    throw new Error('Cloudflare account and both read credentials are required.');
  }
  const stop = new AbortController();
  const read = (url, options) => fetcher(url, {...options,
    signal:options.signal ? AbortSignal.any([stop.signal, options.signal]) : stop.signal,
  });
  let scope, owners, readInvocations, cached, pending, next = 0;

  async function refresh(now) {
    const window = edgeWindow(now);
    if (!scope || now >= scope.inventoryAt + inventoryMs) {
      // Drop expired scope before trying a renewal. A failed or changed grant
      // must never leave the last browser roster or its measurements in use.
      scope = null;
      readInvocations = null;
      try {
        scope = await readScope({accountId, token:inventoryToken, bindings, fetcher:read});
      } catch {
        return project({window, now:Date.now()});
      }
      owners = rememberScope(scope.targets, owners, Date.now());
      readInvocations = invocationReader({accountId, token:analyticsToken, fetcher:read});
    }
    const edge = countryScope(scope, owners, window.start);
    const [countries, measurements] = await Promise.allSettled([
      edge.targets.length ? readCountries({accountId, token:analyticsToken, targets:edge.targets, ...window, fetcher:read})
        .then(result => ({...result, observedAt:Date.now()})) : null,
      readInvocations(scope.targets, owners.scripts, now),
    ]);
    const receivedAt = Date.now();
    // A suspended process can resume a request after the inventory lease.
    if (receivedAt >= scope.inventoryAt + inventoryMs) {
      scope = null;
      return project({window, now:receivedAt});
    }
    return project({scope, edge, window, countries:countries.value, measurements:measurements.value, now:receivedAt});
  }

  async function frame() {
    stop.signal.throwIfAborted();
    const now = Date.now();
    if (!pending && (!cached || now >= next)) {
      pending = refresh(now).then(value => {
        stop.signal.throwIfAborted();
        cached = value;
        next = Math.floor(now / refreshMs) * refreshMs + refreshMs;
        if (scope) next = Math.min(next, scope.inventoryAt + inventoryMs);
      }).finally(() => { pending = null; });
    }
    await pending;
    return {...cached, asOf:Date.now()};
  }
  return {frame, async close() {
    stop.abort();
    await pending?.catch(() => {});
    cached = scope = owners = readInvocations = null;
  }};
}
