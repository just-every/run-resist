import {accountPattern} from '../../inventory/provider.mjs';
import {bindingEntries, readBindingSecrets} from './bindings.mjs';

export const cadence = 60_000;
export const inventoryLease = 3 * cadence;

export function releaseIdentity(env) {
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(env.SITE_RELEASE) ||
      !/^[a-f0-9]{64}$/.test(env.SITE_REVISION)) return null;
  return {operation:env.SITE_RELEASE, revision:env.SITE_REVISION};
}

// A changed owner, reader, site, or roster can never open its predecessor's sample,
// even before the first scheduled event for the new installation runs.
export async function authorityKey(env) {
  const bytes = new TextEncoder().encode(JSON.stringify([
    env.SITE_ORIGIN, env.OWNER_EMAIL, env.SESSION_SECRET, env.ACCOUNT_ID,
    env.SCOPE_MODE ?? 'bindings', bindingEntries(env), env.INVENTORY_TOKEN, env.ANALYTICS_TOKEN,
    ...(env.RESIST_READERS === undefined ? [] : [env.RESIST_READERS]),
  ]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function configuration(env) {
  const accountId = env.ACCOUNT_ID;
  const mode = env.SCOPE_MODE ?? 'bindings';
  if (!['account', 'bindings'].includes(mode) || typeof accountId !== 'string' || !accountPattern.test(accountId) ||
      ![env.INVENTORY_TOKEN, env.ANALYTICS_TOKEN].every(token => typeof token === 'string' && token.trim())) {
    throw new Error('Missing or invalid collector configuration.');
  }
  const text = readBindingSecrets(env);
  if (mode === 'bindings' && text === undefined) throw new Error('Owner bindings required.');
  const bindings = text === undefined ? undefined : JSON.parse(text);
  return {accountId, mode, bindings, inventoryToken:env.INVENTORY_TOKEN, analyticsToken:env.ANALYTICS_TOKEN};
}
