import {authorityKey, configuration, releaseIdentity} from '../site/collector/authority.mjs';
import {bindingEntries, bindingSecrets} from '../site/collector/bindings.mjs';
import {parseReaders, readerIdentity} from '../site/collector/readers.mjs';
import {ownerTargets} from '../view/cloudflare/inventory.mjs';
import {maxManagerLifetime} from '../runtime/manager-token.mjs';
import {managedRuntime, watchScope} from '../managed/scope.mjs';

// The owner release has no management endpoint. Only the authenticated publisher
// writes D1. Bind the encrypted connection to this exact installation AND to the
// pre-existing settings. A copied D1 or a changed Worker cannot inherit access.
export const pairingBindings = ['RER_OWNER_CLAIM_ISSUER', 'RER_OWNER_CLAIM_INSTALLATION_ID',
  'RER_OWNER_CLAIM_APP_ORIGIN', 'RER_OWNER_CLAIM_PUBLIC_KEYS', 'RER_BUSINESS_TRUST'];
const utf8 = new TextEncoder();
const bytes = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
const base64 = data => btoa(String.fromCharCode(...new Uint8Array(data)));

async function cipher(env, authority, iv) {
  if (!releaseIdentity(env) || !env.RER_VERSION?.id || !env.SITE_ORIGIN || !env.OWNER_EMAIL ||
      !env.SESSION_SECRET || env.SESSION_SECRET.length < 32 || env.SCOPE_MODE !== 'bindings' ||
      env.RESIST_READERS !== undefined) throw new Error('Ambiguous activation settings.');
  const secret = await crypto.subtle.importKey('raw', utf8.encode(env.SESSION_SECRET), 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:utf8.encode(env.SITE_ORIGIN),
    info:utf8.encode('resist/activation/v1')}, secret, {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
  const additionalData = utf8.encode(JSON.stringify([env.RER_VERSION.id, releaseIdentity(env), await authorityKey(env), authority,
    ...pairingBindings.map(name => env[name])]));
  return {key, options:{name:'AES-GCM', iv, additionalData}};
}

function connected(env, {collector, readers}) {
  if (collector && (bindingEntries(env).length || env.ACCOUNT_ID || env.INVENTORY_TOKEN || env.ANALYTICS_TOKEN))
    throw new Error('Collector already provided by deployment.');
  const next = {...env, RESIST_READERS:readers, ...(collector && {
    ACCOUNT_ID:collector.accountId, INVENTORY_TOKEN:collector.inventory, ANALYTICS_TOKEN:collector.analytics,
    ...bindingSecrets(collector.bindings),
  })};
  const {accountId, bindings, inventoryToken, analyticsToken} = configuration(next);
  const targets = ownerTargets(bindings, accountId);
  const entries = parseReaders(readers, accountId);
  const now = Date.now();
  if (inventoryToken === analyticsToken || entries.length !== targets.size || entries.some(({grant, key, workerId}) => {
    const target = grant.targets[0];
    const {expires} = readerIdentity(key);
    // The reader's workerId identifies the defender. The collector verifies the
    // deployment and target IDs independently against current account inventory.
    const id = targets.get(target.script)?.workerId;
    return !id || id === workerId || workerId !== entries[0].workerId || grant.service !== entries[0].grant.service ||
      grant.adminHost !== entries[0].grant.adminHost || targets.has(grant.service) || target.mode !== 'observe' || !target.activeVersion ||
      expires <= now || expires > now + maxManagerLifetime;
  })) throw new Error('Invalid activation scope or lifetime.');
  return next;
}

export async function sealConnection(env, settings) {
  const authority = settings === null ? null : await authorityKey(connected(env, settings));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const {key, options} = await cipher(env, authority, nonce);
  const data = await crypto.subtle.encrypt(options, key, utf8.encode(JSON.stringify(settings)));
  return JSON.stringify({authority, iv:base64(nonce), data:base64(data)});
}

// Adopted signed settings and policy can be stopped independently of the
// deployment. Do not keep collecting on a paused, changed or expired policy.
export const pairingQuery = `SELECT s.stopped, s.owner_id, s.document, p.local_paused, p.envelope
  FROM bs_settings s LEFT JOIN agent_door_state p ON p.id=1 WHERE s.singleton=1`;

export function currentPair(row, env, business) {
  if (!business) return !row && pairingBindings.every(name => !env[name]);
  if (!row?.owner_id || row.stopped !== 0 || row.local_paused !== 0) return false;
  const policy = JSON.parse(row.envelope);
  if (policy?.revoked?.agents.includes(business.agent) || policy?.revoked?.consents.includes(business.grant)) return false;
  const matches = doc => doc?.business === business.id && doc.iss === env.RER_OWNER_CLAIM_ISSUER &&
    doc.sub === env.RER_OWNER_CLAIM_INSTALLATION_ID && doc.aud === env.SITE_ORIGIN;
  const settings = JSON.parse(row.document);
  return matches(settings) && settings.email === env.OWNER_EMAIL && matches(policy) &&
    policy.paused === false && policy.document && policy.seq === business.policySeq && policy.exp * 1000 > Date.now();
}

// The manager uses the same read as cron. A retired release, native owner or
// replaced connection cannot start another probe or read the previous sample.
export const managedQuery = `SELECT a.connection, p.* FROM eclipse_collector_release r
  JOIN oa_bootstrap b ON b.singleton=r.singleton JOIN oa_operators o ON o.id=b.claim_id
  LEFT JOIN resist_activation a ON a.singleton=r.singleton LEFT JOIN (${pairingQuery}) p ON 1
  WHERE r.singleton=1 AND r.operation=? AND r.revision=?
    AND o.role='owner' AND o.status='active' AND o.email=?`;

async function managedSettings(env, raw, managed) {
  const read = async () => {
    const row = await env.DB.prepare(managedQuery).bind(env.SITE_RELEASE,env.SITE_REVISION,env.OWNER_EMAIL).first();
    if (row?.connection !== raw || !currentPair(row,env,managed.business)) return null;
    return watchScope(env,row,raw);
  };
  const active = Boolean(await read());
  return {...env,[managedRuntime]:{read,active}};
}

export async function activationSettings(env) {
  try {
    const row = await env.DB.prepare('SELECT connection FROM resist_activation WHERE singleton=1').first();
    if (!row) return env;
    const {authority, iv, data, managed} = JSON.parse(row.connection);
    if (managed) return await managedSettings(env,row.connection,managed);
    if (row.connection !== JSON.stringify({authority, iv, data}) || bytes(iv).length !== 12 ||
        base64(bytes(iv)) !== iv || base64(bytes(data)) !== data) throw new Error('Malformed connection.');
    const {key, options} = await cipher(env, authority, bytes(iv));
    const clear = await crypto.subtle.decrypt(options, key, bytes(data));
    const settings = JSON.parse(new TextDecoder().decode(clear));
    if (settings && currentPair(await env.DB.prepare(pairingQuery).first(), env, settings.business)) {
      const next = connected(env, settings);
      if (authority === await authorityKey(next)) return next;
    }
  } catch { /* An expired, unreadable or conflicting connection has no collector authority. */ }
  // Keep native owner sign-in and deployment health available. The release
  // adapter withholds SITE_RELEASE from all collection and frame reads.
  const {ACCOUNT_ID, INVENTORY_TOKEN, ANALYTICS_TOKEN, RESIST_READERS, ...inactive} = env;
  for (const [name] of bindingEntries(env)) delete inactive[name];
  return inactive;
}
