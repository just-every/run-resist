import {businessHandoff, siteProductName} from '../business.mjs';

// The platform can retire another host for the same named product, even in a
// working report. Check platform and reported app rows before handing it one.
function productKey(value) {
  const key = String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // A report from before the rename still refers to the same installation.
  return key === 'resisteclipse' ? 'resist' : key;
}
function compatibleInventory({apps}, tool, requestedFor) {
  if (!Array.isArray(apps)) return false;
  const origin = new URL(tool.address).origin;
  const product = productKey(tool.product);
  for (const app of apps) {
    for (const row of [app, app.reported].filter(Boolean)) {
      const names = row.product ? [row.product] : [row.name, row.app];
      const sameProduct = names.some(name => productKey(name) === product);
      for (const value of [row.address, row.app_url, row.open_url].filter(Boolean)) {
        const address = new URL(value);
        if (address.origin === origin && (address.href !== tool.address || !sameProduct)) return false;
        if (sameProduct && address.origin !== origin) return false;
        // installations.list omits outside choice words. A new declaration can
        // retire another agent-reported, non-catalogue app for that same choice.
        if (requestedFor && row.set_up_by === 'agent' && !row.listing && address.origin !== origin) {
          throw new Error('Business hides the outside choice on another reported app. See the paired guide before assigning this choice.');
        }
      }
    }
  }
  return true;
}

export function checkPair({grant, profile, handover, inventory, session, grantId, requestedFor, selectionId}) {
  const access = handover.grants?.find(row => row.id === grantId);
  if (!grant.businessId || profile?.business_id !== grant.businessId) {
    throw new Error('The paired Business profile must match the Business ID in the approved site grant.');
  }
  if (handover.stopped !== false || typeof handover.owner_email !== 'string' ||
      handover.owner_email.toLowerCase() !== grant.ownerEmail || access?.state !== 'approved' ||
      access.account_id !== grant.accountId || !['started', 'working'].includes(
        handover.sessions?.find(row => row.session === session)?.state)) {
    throw new Error('The current pairing must confirm the active session, approved account and verified site owner.');
  }
  if (handover.environment || access.transport === 'managed_proxy') {
    throw new Error('This installer needs collectors with read access to the Business’s own Cloudflare account.');
  }
  if (grant.scopeMode !== 'bindings' || !compatibleInventory(inventory, {address:new URL(grant.origin).href, product:siteProductName}, requestedFor)) {
    throw new Error('The Business needs bindings scope and an app inventory compatible with this installation.');
  }
  if (requestedFor !== undefined) {
    const matches = handover.wanted?.filter(row => row.words === requestedFor && !('listing' in row || 'keep' in row));
    if (!requestedFor || requestedFor.includes('[credential]') || matches?.length !== 1 || selectionId !== undefined && matches[0].selection_id !== selectionId) {
      throw new Error('The outside choice must exactly match the current handover wanted words and selection.');
    }
    return matches[0].selection_id;
  }
}

export function pairedReport(context) {
  checkPair(context);
  const {grant, release, session, grantId} = context;
  const observed = release.businessHandoff?.tools?.[0];
  const report = businessHandoff({origin:grant.origin, scopeMode:grant.scopeMode, businessId:grant.businessId, revision:release.revision,
    checkedAt:observed?.checked_at});
  if (!report || !observed || observed.address !== report.tools[0].address ||
      observed.version !== report.tools[0].version || observed.answered !== true) {
    throw new Error('Use the authenticated verified receipt for this bindings-scoped installation.');
  }
  if (context.requestedFor !== undefined) report.tools[0].requested_for = context.requestedFor;
  return {session, grant_id:grantId, ...report};
}
