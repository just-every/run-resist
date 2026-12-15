import {readGrant} from '../cli/grant.mjs';
import {credentials} from '../deploy/custody.mjs';
import {readStanding, sameSet} from '../fleet/standing.mjs';
import {access, digest, siteGrant} from '../site/deploy/grant.mjs';
import {approvedFile, requireInput, step} from './state.mjs';

export async function inputs(path, session, env, disconnect) {
  const config = await step('Supply the private approved activation configuration.', () => approvedFile(path));
  const {business, company, dashboard, accountId} = config;
  requireInput(config.version === 1 && config.approved === true && config.action === 'observe-and-renew' &&
    ['rer','site'].includes(dashboard?.type) && dashboard.receipt && company && accountId,
    'Record current approval for observation, reader renewal and the existing dashboard receipt.');
  const [raw, manifest, contract] = await step('Supply the approved site, defender and standing fleet grants.',
    () => Promise.all([config.site, config.defender, config.standing].map(approvedFile)));
  const grant = siteGrant(raw, true);
  const baseline = readGrant(manifest, {approved:true});
  const standing = readStanding(contract, company, manifest);
  requireInput(grant.scopeMode === 'bindings' && grant.accountId === accountId && baseline.accountId === accountId &&
    grant.service !== baseline.service && !grant.readerDigest && !env.RESIST_READERS &&
    baseline.targets.every(t => t.mode === 'observe') && grant.bindings.targets.every(t => t.workerId) &&
    sameSet(grant.bindings.targets.map(t => t.script), baseline.targets.map(t => t.script)),
    'Reconcile the same-account, immutable site roster and pinned observe-only fleet. Resolve existing reader settings first.');
  requireInput(env.CLOUDFLARE_ACCOUNT_ID === accountId && !env.MANAGED_CLOUDFLARE_API_TOKEN,
    'Use the approved dedicated Cloudflare account. Shared hosting needs tenant-scoped provider reads.');
  requireInput(business === null ? !grant.businessId && !session && !env.RER_BUSINESS_GRANT :
    business?.id === grant.businessId && grant.businessId && session && business.grant && business.grant === env.RER_BUSINESS_GRANT &&
      (disconnect || Number.isSafeInteger(business.policySeq) && business.policySeq > 0), 'Match the current Business, grant, policy and assigned session or use independent operator custody throughout.');
  const retireOwner = disconnect && dashboard.type === 'rer';
  const needed = ['CLOUDFLARE_API_TOKEN','SESSION_SECRET',
    ...(!retireOwner ? ['INVENTORY_TOKEN','ANALYTICS_TOKEN'] : []),
    ...(!disconnect ? ['DEFENDER_INVENTORY_TOKEN','DEFENDER_ANALYTICS_TOKEN','ADMIN_KEY','IP_KEY','REPAIR_FEED_KEY'] : [])];
  for (const name of needed) requireInput(env[name], 'Supply ' + name + ' from this installation’s approved secret store.');
  requireInput(new Set(needed.map(name => env[name])).size === needed.length,
    'Use separate deployment, dashboard, defender, issuer and runtime reader credentials.');
  const siteAccess = retireOwner ? {CLOUDFLARE_API_TOKEN:env.CLOUDFLARE_API_TOKEN, SESSION_SECRET:env.SESSION_SECRET} :
    access(env, false, grant);
  const {CLOUDFLARE_API_TOKEN, ADMIN_KEY, IP_KEY, REPAIR_FEED_KEY} = env;
  const defender = {CLOUDFLARE_API_TOKEN, ADMIN_KEY, IP_KEY, REPAIR_FEED_KEY,
    INVENTORY_TOKEN:env.DEFENDER_INVENTORY_TOKEN, ANALYTICS_TOKEN:env.DEFENDER_ANALYTICS_TOKEN};
  if (!disconnect) credentials(defender);
  // The Business may rotate a grant or approve a new policy for the same
  // installation. Recheck both live, while retaining immutable scope custody.
  const scope = digest(JSON.stringify([{...config, business:business?.id ?? null}, raw, manifest, contract]));
  return {config, scope, grant, raw, manifest, standing, siteAccess, defender, session, disconnect};
}
