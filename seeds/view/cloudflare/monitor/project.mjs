export const refreshMs = 30_000;
const rangeMs = 10 * 60_000;
const delayMs = 60_000;

export function edgeWindow(now) {
  const end = Math.floor((now - delayMs) / refreshMs) * refreshMs;
  return {start:end - rangeMs, end};
}

export function project({scope, edge, countries, measurements, window, now}) {
  const available = Boolean(countries);
  const coveredScripts = new Set(edge?.targets.map(target => target.script));
  const targets = (scope?.targets ?? []).map(({script, seed, name, category, surface, hosts}) => ({
    script, seed, name, category, ...(surface && {surface}),
    observable:hosts.length ? (available && coveredScripts.has(script) ? true : null) : false,
    measured:null, ...(measurements?.get(script) ?? {}),
  }));
  const gaps = scope?.targets.some(target => !target.hosts.length);
  const readsInvocations = scope?.targets.some(target => !target.hasCustomDomain);
  const noHostScope = scope && !coveredScripts.size;
  const unmatchedBindings = scope?.unmatchedBindings ?? null;
  const partial = noHostScope || (available && (gaps || edge.shortened || edge.pendingHosts > 0 || unmatchedBindings > 0));
  const stale = available && now > window.end + delayMs + 2 * refreshMs;
  const state = stale ? 'stale' : partial ? 'partial' : available ? 'ready' : 'unavailable';
  let note;
  if (!scope) note = 'Current account inventory or owner bindings could not be verified.';
  else if (edge?.waiting) note = 'Waiting for the first country window after verified ownership. With Cloudflare’s one-minute reporting delay, it normally arrives within two scheduled minutes.';
  else if (noHostScope) note = 'No verified hostname covers the full country measurement window.';
  else if (!available) note = 'Cloudflare edge analytics could not be read for this window.';
  else {
    note = 'Near-real-time edge requests attributed by current Custom Domain and verified workers.dev hostname assignments. Recent counts are provisional. ' +
      'Blocks count explicit Cloudflare security blocks.';
    if (stale) note += ' This reading is older than the current refresh interval.';
    if (countries.sampled) note += ' Cloudflare estimated some request counts from samples.';
    if (gaps) note += ' Deployments without a verified public hostname have no country coverage.';
  }
  if (edge?.shortened && available) note += ' This shorter window begins after ownership was verified. It grows as inventory checks continue.';
  if (edge?.pendingHosts && !edge.waiting) note += ' Recently changed host assignments will appear after a complete window.';
  if (unmatchedBindings > 0) note += ' Some owner bindings could not be matched to current deployments.';
  if (readsInvocations && !measurements) note += ' Independent Worker invocation totals are unavailable.';
  return {
    version:1, source:'analytics', scope:'account', asOf:now, targets,
    origins:{
      state, source:'Cloudflare edge', ...window,
      observedAt:countries?.observedAt ?? null, latest:countries?.latest ?? null, inventoryAt:scope?.inventoryAt ?? null,
      refreshMs, sampled:countries?.sampled ?? null,
      covered:noHostScope ? 0 : available ? coveredScripts.size : null, pendingHosts:edge?.pendingHosts ?? null,
      hosts:scope ? scope.customHosts + scope.workersDevHosts : null,
      customHosts:scope?.customHosts ?? null, workersDevHosts:scope?.workersDevHosts ?? null,
      unclassified:scope?.unclassified ?? null, deployed:scope?.deployed ?? null, unmatchedBindings,
      rows:countries?.rows ?? [], note,
    },
    feed:{state:available || noHostScope ? 'connected' : 'unavailable', checkedAt:now, gap:state !== 'ready'},
  };
}
