import { canonical } from '../../../vendor/base/modules/agent-door/policy/document.ts';
import { createBusinessSettings } from '../../../vendor/base/modules/business-settings/index.ts';

const fields = {settings:1, values:['display_name']};
export const settingsPath = '/api/rer/business-settings';

export function settingsTrust(raw, ownerTrust) {
  const trust = JSON.parse(raw);
  if (trust?.v !== 1 || trust.issuer !== ownerTrust.issuer || trust.audience !== ownerTrust.appOrigin ||
      trust.subject !== ownerTrust.installationId || canonical(trust.keys) !== canonical(ownerTrust.publicKeys) ||
      (trust.email !== undefined && trust.email !== ownerTrust.expectedEmail)) {
    throw new Error('Invalid Business settings trust.');
  }
  return {...trust, email:ownerTrust.expectedEmail};
}

export function applyBusinessSettings(request, env, trust) {
  return createBusinessSettings({db:env.DB, trust, business:fields}).handle(request);
}

export function installedBusiness(env, trust) {
  return env.DB.prepare(`SELECT owner_id AS owner, json_extract(document,'$.business') AS business,
    json_extract(document,'$.values.display_name') AS name FROM bs_settings
    WHERE singleton=1 AND stopped=0 AND json_extract(document,'$.iss')=?
      AND json_extract(document,'$.sub')=? AND json_extract(document,'$.aud')=?
      AND json_extract(document,'$.email')=?`)
    .bind(trust.issuer,trust.subject,trust.audience,trust.email).first();
}
