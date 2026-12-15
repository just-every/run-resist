import { gap } from './delivery.mjs';

const cacheFields = ['cache-control', 'cdn-cache-control', 'cloudflare-cdn-cache-control', 'surrogate-control'];

// Walk comma-separated directives without interpreting a comma inside a quoted
// extension value as a policy. Only unambiguous, explicit grants qualify.
function allowsSharing(value, targeted) {
  if (!value) return false;
  // At most three known directives can enter this map.
  const grants = new Map();
  let quoted = false;
  let start = 0;
  for (let i = 0; i <= value.length; i++) {
    const char = value[i];
    if (quoted && char === '\\') { i++; continue; }
    if (char === '"') quoted = !quoted;
    if (quoted || (char !== ',' && i !== value.length)) continue;
    let member = value.slice(start, i).trim();
    if (targeted) member = member.split(';', 1)[0].trim();
    start = i + 1;
    const equal = member.indexOf('=');
    const name = (equal < 0 ? member : member.slice(0, equal)).trim().toLowerCase();
    const arg = equal < 0 ? null : member.slice(equal + 1).trim();
    if (['no-store', 'private', 'no-cache'].includes(name) && (!targeted || arg !== '?0')) return false;
    if (name !== 'public' && name !== 's-maxage' && !(targeted && name === 'max-age')) continue;
    if (grants.has(name)) return false;
    const positive = name === 'public'
      ? arg === null || (targeted && arg === '?1')
      : /^0*[1-9]\d*$/.test(arg) || (!targeted && /^"0*[1-9]\d*"$/.test(arg));
    grants.set(name, positive);
  }
  return !quoted && (grants.get('public') || (grants.get('s-maxage') ?? grants.get('max-age')));
}

function result(response, incident = null) {
  return Object.freeze({ response, incident });
}

// authorize is a bounded, side-effect-free read of the target's current
// admission after receipt of the origin headers. No cookie values leave here.
export async function projectPrivateResponse(response, mode, authorize) {
  if (response.status < 200 || !response.headers.has('set-cookie') ||
      !cacheFields.some((name, i) => allowsSharing(response.headers.get(name), i !== 0))) return result(response);
  const observed = 'shared-cookie-observed';
  if (mode !== 'enforce') return result(response, observed);
  try {
    const grant = await authorize();
    if (grant?.canRepair !== true || !Number.isSafeInteger(grant.repairUntil) ||
        grant.repairUntil <= Date.now()) return result(response, observed);
    const projected = new Response(response.body, response);
    projected.headers.set('cache-control', 'private, no-store');
    for (const field of cacheFields.slice(1)) projected.headers.delete(field);
    projected.headers.delete('expires');
    return result(projected, 'shared-cookie-repaired');
  } catch {
    gap('private-response-unavailable');
    return result(response, observed);
  }
}
