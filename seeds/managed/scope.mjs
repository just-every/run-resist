// Shared by the paired manager and the Worker. D1 contains only pinned public
// deployment metadata. Its existing activation fence retires in-flight samples.
import {canonical} from '../../vendor/base/modules/agent-door/policy/document.ts';
import {bindingEntries} from '../site/collector/bindings.mjs';
import {releaseIdentity} from '../site/collector/authority.mjs';
import {deploymentIdentity} from '../site/deployment.mjs';

export const managedRuntime = Symbol.for('resist.deployment-integrity');
export const lifetime = 36 * 60 * 60 * 1000;
export const maxTargets = 32;
export const identifier = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes),byte => byte.toString(16).padStart(2,'0')).join('');
}

export async function managedEnvironment(business) {
  return 'rerb' + (await hash(business)).slice(0,20);
}

export function pinned({versionId,sourceSha,fingerprint} = {}) {
  return deploymentIdentity({RER_VERSION:{id:versionId},RER_DEPLOY_SOURCE:sourceSha,RER_DEPLOY_FINGERPRINT:fingerprint});
}

export async function identity(env, row) {
  const {document} = JSON.parse(row.envelope);
  return hash(canonical([env.SITE_ORIGIN,env.OWNER_EMAIL,row.owner_id,env.RER_OWNER_CLAIM_ISSUER,
    env.RER_OWNER_CLAIM_INSTALLATION_ID,env.RER_OWNER_CLAIM_PUBLIC_KEYS,env.RER_BUSINESS_TRUST,
    releaseIdentity(env),deploymentIdentity(env),document]));
}

export async function connection(managed) {
  // A still-authorized renewal of the same pins retains its sample. Re-enrollment
  // after a lapse or any scope change gets a fresh epoch and a new sample fence.
  const {issued,expires,...stable} = managed ?? {};
  const authority = managed ? await hash('resist/deployment-integrity/v1\n' + canonical(stable)) : null;
  return JSON.stringify({authority,managed});
}

// Only the stable tenant segment and the account subdomain on our own verified
// workers.dev origin can form a probe destination. Never resolve a supplied URL.
export async function watchScope(env, row, raw) {
  const {authority,managed} = JSON.parse(raw);
  const {business,epoch,issued,expires,targets} = managed;
  const policy = JSON.parse(row.envelope);
  const now = Date.now();
  if (!releaseIdentity(env) || !deploymentIdentity(env) || env.RER_PREVIEW_OWNER_SIGNIN || env.RESIST_LOCAL ||
      env.SCOPE_MODE !== 'bindings' || bindingEntries(env).length || env.ACCOUNT_ID || env.INVENTORY_TOKEN ||
      env.ANALYTICS_TOKEN || env.RESIST_READERS || env.RER_OWNER_CLAIM_APP_ORIGIN !== env.SITE_ORIGIN ||
      !business?.id || !business.policySeq || !business.agent || !business.grant || !epoch ||
      !Number.isSafeInteger(policy.exp) || policy.exp * 1000 <= now ||
      !Number.isSafeInteger(issued) || !Number.isSafeInteger(expires) || issued > now || expires <= now ||
      expires > issued + lifetime || !Array.isArray(targets) || !targets.length || targets.length > maxTargets ||
      managed.identity !== await identity(env,row) || raw !== await connection(managed)) return null;
  const suffix = await managedEnvironment(business.id);
  const [self,account] = new URL(env.SITE_ORIGIN).hostname.split('.');
  if (!label.test(account) || self !== 'run-resist-' + suffix ||
      env.SITE_ORIGIN !== 'https://' + self + '.' + account + '.workers.dev') return null;
  const scripts = new Set([self]), seeds = new Set(['resist']);
  for (const target of targets) {
    const {seed,script} = target;
    if (typeof seed !== 'string' || !identifier.test(seed) || seed.length > 80 || seeds.has(seed) ||
        typeof script !== 'string' || !label.test(script) || !script.endsWith('-' + suffix) ||
        script.split('-').filter(part => /^rerb[a-f0-9]{20}$/.test(part)).length !== 1 ||
        scripts.has(script) || !pinned(target)) return null;
    scripts.add(script);
    seeds.add(seed);
  }
  return {authority,account,targets,until:Math.min(expires,policy.exp * 1000)};
}
