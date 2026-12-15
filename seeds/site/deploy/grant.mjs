import {createHash, createHmac, timingSafeEqual} from 'node:crypto';
import {readScope} from '../../cli/grant.mjs';
import {readPrivateJson} from '../../cli/private-files.mjs';
import {labelPattern} from '../../inventory/provider.mjs';
import {bindingSecrets} from '../collector/bindings.mjs';
import {parseReaders} from '../collector/readers.mjs';
import {ownerTargets} from '../../view/cloudflare/inventory.mjs';

export function need(condition, message) {
  if (!condition) throw new Error(message);
}
export const digest = value => createHash('sha256').update(value).digest('hex');
const hex = /^[a-f0-9]{64}$/;

export function siteGrant(raw, approved) {
  const fields = ['version','approved','accountId','service','database','origin','ownerEmail','scopeMode','bindings','businessId','readerDigest'];
  need(raw && Object.keys(raw).every(key => fields.includes(key)) && raw.version === 1 &&
    typeof raw.approved === 'boolean' && (!approved || raw.approved), 'Use an exact version 1 site grant. Apply requires approved: true.');
  const {origin, ownerEmail, database} = raw;
  const scopeMode = Object.hasOwn(raw, 'scopeMode') ? raw.scopeMode : 'bindings';
  need(typeof origin === 'string' && origin.startsWith('https://'), 'Supply the canonical HTTPS workers.dev origin.');
  const {adminHost} = readScope({...raw, adminHost:origin.slice(8)});
  need(typeof database === 'string' && labelPattern.test(database), 'Supply a dedicated lowercase D1 database name.');
  need(typeof ownerEmail === 'string' && ownerEmail === ownerEmail.toLowerCase() &&
    ownerEmail.length <= 254 && /^[^\s@<>\x00-\x1f]+@[^\s@<>\x00-\x1f]+\.[^\s@<>\x00-\x1f]+$/.test(ownerEmail), 'Supply the exact lowercase native owner email.');
  need(['bindings','account'].includes(scopeMode), 'Select bindings scope or explicitly grant account scope.');
  need(raw.bindings && typeof raw.bindings === 'object', 'Supply an explicit owner bindings document, using an empty targets array for no private assignments.');
  const owners = ownerTargets(raw.bindings, raw.accountId);
  need(!owners.has(raw.service), 'The dedicated site cannot also be a selected owner binding.');
  const targets = [...owners].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([script, target]) => ({script, ...target}));
  const bindings = {accountId:raw.accountId, targets};
  bindingSecrets(bindings); // Validate the provider secret budget before the first provider request.
  const businessId = raw.businessId;
  need(businessId === undefined || (scopeMode === 'bindings' && typeof businessId === 'string' &&
    businessId.length <= 255 && /^[^\s\x00-\x1f\x7f]+$/.test(businessId)),
    'Use the exact paired profile Business ID only on a bindings-scoped grant.');
  const {readerDigest} = raw;
  need(!Object.hasOwn(raw, 'readerDigest') || typeof readerDigest === 'string' && hex.test(readerDigest),
    'Use the lowercase SHA-256 digest of the exact private reader settings.');
  const policy = {...(businessId && {businessId}), accountId:raw.accountId, service:raw.service, database, origin, adminHost, ownerEmail, scopeMode, bindings,
    ...(readerDigest && {readerDigest})};
  return {...policy, grantDigest:digest(JSON.stringify(policy))};
}

export function access(env, verifyOnly, grant) {
  const names = ['CLOUDFLARE_API_TOKEN','INVENTORY_TOKEN','SESSION_SECRET', ...(verifyOnly ? [] : ['ANALYTICS_TOKEN'])];
  need(names.every(name => typeof env[name] === 'string' && /^[\x21-\x7e]+$/.test(env[name])) &&
    new Set(names.map(name => env[name])).size === names.length && env.SESSION_SECRET.length >= 32 &&
    env.SESSION_SECRET.length <= 1024 && names.every(name => Buffer.byteLength(env[name]) <= 5000), 'Supply distinct deploy, inventory, analytics and high-entropy native session credentials through the environment.');
  const values = Object.fromEntries(names.map(name => [name, env[name]]));
  if (verifyOnly) return values;
  const raw = env.RESIST_READERS;
  if (!grant.readerDigest && (raw === undefined || raw === '')) return values;
  need(typeof raw === 'string' && raw.length > 0 && grant.readerDigest === digest(raw),
    'Supply RESIST_READERS only with its exact approved readerDigest.');
  const readers = parseReaders(raw, grant.accountId);
  if (grant.scopeMode === 'bindings') {
    const scripts = new Set(grant.bindings.targets.map(target => target.script));
    need(readers.every(reader => scripts.has(reader.grant.targets[0].script)),
      'Each manager reader must belong to the approved site roster.');
  }
  values.RESIST_READERS = raw;
  return values;
}

const sign = (key, payload) => createHmac('sha256', key).update('resist-eclipse-site/receipt/v1\n').update(JSON.stringify(payload)).digest('hex');
export const signed = (key, payload) => ({payload, signature:sign(key, payload)});

export async function receipt(path, grant, key, formerGrant) {
  if (!path) return;
  const record = await readPrivateJson(path);
  const {payload, signature} = record ?? {};
  need(payload && typeof signature === 'string' && hex.test(signature) &&
    timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(key, payload),'hex')) &&
    payload.schema === 1 && [grant.grantDigest, ...(formerGrant ? [formerGrant.grantDigest] : [])].includes(payload.grantDigest), 'Receipt authentication or exact site grant mismatch.');
  return payload;
}

export function rosterChange(previous, next) {
  need(previous.grantDigest !== next.grantDigest &&
    ['scopeMode','accountId','service','origin','database','ownerEmail','businessId'].every(key => previous[key] === next[key]),
    'A roster change requires two distinct approved grants with the same scope mode and the same owner and installation.');
}
