import { adoptPolicy } from '../../vendor/base/modules/agent-door/policy-store.ts';
import { verifyJws } from '../../vendor/base/modules/agent-door/credentials.ts';
import { OWNER_CLAIM_STATUS_PATH, ownerClaimStatusResponse } from '../../vendor/base/modules/demo/owner-claim-status.mjs';
import { configureClaim } from '../../vendor/base/modules/owner-claim/verify.mjs';
import { applyBusinessSettings, installedBusiness, settingsPath, settingsTrust } from './business/settings.mjs';
import { localSite } from './origin.mjs';

const policyPath = '/api/rer/agent-policy';
const pairingPaths = new Set([OWNER_CLAIM_STATUS_PATH, policyPath, settingsPath]);

function pairedTrust(env) {
  const {
    RER_OWNER_CLAIM_ISSUER: issuer,
    RER_OWNER_CLAIM_INSTALLATION_ID: installationId,
    RER_OWNER_CLAIM_APP_ORIGIN: appOrigin,
    RER_OWNER_CLAIM_PUBLIC_KEYS: keys,
  } = env;
  if ([issuer, installationId, appOrigin, keys].every(value => value === undefined || value === '')) return null;
  if (appOrigin !== env.SITE_ORIGIN) throw new Error('Invalid Business pairing origin.');
  return configureClaim({
    issuer, installationId, appOrigin, publicKeys: JSON.parse(keys),
    expectedEmail: env.OWNER_EMAIL?.trim().toLowerCase(),
  });
}

async function nativeOwner(env) {
  return env.DB.prepare(`SELECT o.id FROM oa_bootstrap b JOIN oa_operators o ON o.id=b.claim_id
    WHERE b.singleton=1 AND o.role='owner' AND o.status='active' AND o.email=? COLLATE NOCASE`)
    .bind(env.OWNER_EMAIL).first();
}

export async function installedBusinessName(env) {
  const trust = pairedTrust(env);
  if (!trust) return null;
  return (await installedBusiness(env, settingsTrust(env.RER_BUSINESS_TRUST, trust)))?.name ?? null;
}

export async function pairingResponse(request, env, url) {
  if (!pairingPaths.has(url.pathname)) return null;
  const trust = localSite(env, url) ? null : pairedTrust(env);
  if (!trust) return new Response(null, {status:404});
  const settings = settingsTrust(env.RER_BUSINESS_TRUST, trust);
  if (url.pathname === OWNER_CLAIM_STATUS_PATH) {
    const response = await ownerClaimStatusResponse(request, env);
    if (!response.ok) return response;
    const proof = await response.clone().json();
    if ((await nativeOwner(env))?.id === proof.owner.id) return response;
    await response.body?.cancel();
    return Response.json({error:'native_owner_unavailable'}, {status:409, headers:response.headers});
  }

  if (request.method !== 'POST') return new Response(null,{status:405,headers:{Allow:'POST'}});
  const owner = await nativeOwner(env);
  if (!owner) return Response.json({error:'native_owner_unavailable'}, {status:409});
  if (url.pathname === settingsPath) return applyBusinessSettings(request,env,settings);

  const business = await installedBusiness(env,settings);
  if (!business?.owner || !business.business) return Response.json({error:'business_settings_required'}, {status:409});
  const body = await request.clone().json().catch(() => null);
  if (typeof body?.policy !== 'string') return Response.json({error:'policy_invalid'}, {status:400});
  const signed = await verifyJws(body.policy,'rer-agent-policy+jwt',trust.publicKeys);
  if (!signed || signed.business !== business.business) {
    return Response.json({error:'policy_invalid'}, {status:403});
  }

  // This paired installation receives Business policy without exposing any
  // agent tools. The native owner remains the only local operator subject.
  const policy = {
    options: {
      db: env.DB,
      trust,
      people: {
        async sponsor({sub}) {
          return sub === owner.id || sub === business.owner ? {id:owner.id, active:true} : null;
        },
      },
    },
    now: Date.now,
    tools: [],
  };
  return adoptPolicy(policy, request);
}
