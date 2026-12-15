export const siteProductName = 'Resist';

// Called after the deployer has checked the served revision, collector sample,
// native owner claim and signed-out HTTP responses for this exact grant.
export function businessHandoff({origin, revision, scopeMode, checkedAt, businessId}) {
  if (scopeMode !== 'bindings' || !businessId) return null;
  const address = new URL(origin);
  if (address.protocol !== 'https:' || address.origin !== origin || !/^[a-f0-9]{64}$/.test(revision) ||
      !Number.isFinite(Date.parse(checkedAt))) {
    throw new Error('The Business handoff requires a verified HTTPS origin, build digest and check time.');
  }
  return {
    state:'working',
    words:'Resist answered its health check with a recent reading. Its dashboard requires owner sign-in.',
    tools:[{
      name:siteProductName, product:siteProductName, address:address.href,
      checked_at:new Date(checkedAt).toISOString(), answered:true, version:revision.slice(0, 12),
      sign_in_path:'/signin', note:'The collector has a recent reading. Open Resist to inspect the approved Workers.',
    }],
  };
}
