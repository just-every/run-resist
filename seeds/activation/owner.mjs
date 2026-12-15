import {isDeepStrictEqual} from 'node:util';
import {configureClaim} from '../../vendor/base/modules/owner-claim/verify.mjs';
import {settingsTrust} from '../site/business/settings.mjs';
import {readBoundOwners} from '../fleet/owner-files.mjs';
import {accountPattern} from '../inventory/provider.mjs';
import {uuid} from '../receipts/input.mjs';
import {authorityKey} from '../site/collector/authority.mjs';
import {bindingSecrets} from '../site/collector/bindings.mjs';
import {digest} from '../site/deploy/grant.mjs';
import {currentPair, pairingBindings, pairingQuery, sealConnection} from './runtime.mjs';
import {requireInput} from './state.mjs';

const invalid = 'Verify the current healthy rer deployment, exact Worker ID, native owner, D1 and production release receipt.';

export async function ownerRelease(ctx) {
  const {config:{dashboard, company}, grant} = ctx;
  const {workerId, environment, receipt:path} = dashboard;
  const project = 'just-every/run-resist';
  const {accountId, service:worker} = grant;
  requireInput(typeof workerId === 'string' && accountPattern.test(workerId) && environment, invalid);
  const proof = await readBoundOwners({company, accountId, targets:[{script:worker, project, environment, component:'app',
    receiptHost:grant.adminHost, receipt:path}]});
  requireInput(!proof.issues.length, invalid);
  const {readOwnerState} = await import('@runeditrun/rer/modules/deploy-kit/owner');
  const state = await readOwnerState(path, {accountId, project, environment, worker});
  const r = state.receipt;
  const database = state.owned.d1[grant.database];
  requireInput(await proof.check() && !state.pendingPutBack && database?.status === 'created' && uuid(database.id) &&
    r.accountId === accountId && r.worker === worker && r.origin === grant.origin &&
    r.resources?.d1?.some(row => row.binding === 'DB' && row.id === database.id) &&
    /^[a-f0-9]{40}$/.test(r.source?.sha) && /^[a-f0-9]{64}$/.test(r.fingerprint), invalid);
  requireInput(!ctx.selection || r.source.sha === ctx.selection.source,
    'Deploy the current signed Resist selection in this installation before enabling observation.');
  const {generations} = await import('../../scripts/seeds/site/release/generations.mjs');
  return {...generations.at(-1), workerId, databaseId:database.id, activeVersion:r.provider.versionId,
    vars:r.config?.vars ?? {}, deploymentId:r.provider.deploymentId, source:r.source.sha, fingerprint:r.fingerprint, check:proof.check};
}

function checkTrust(ctx, data, release, bindings) {
  const {grant, config:{business}} = ctx;
  const pending = 'Reconcile the served owner claim, Business trust and paired installation with the original rer receipt.';
  if (!business) {
    requireInput(pairingBindings.every(name => !bindings.has(name) && !release.vars[name]), pending);
    return {};
  }
  const vars = {};
  for (const name of pairingBindings) {
    const binding = bindings.get(name);
    requireInput(binding?.type === 'plain_text' && binding.text && binding.text === release.vars[name], pending);
    vars[name] = binding.text;
  }
  const installationId = vars.RER_OWNER_CLAIM_INSTALLATION_ID;
  const issuer = vars.RER_OWNER_CLAIM_ISSUER;
  requireInput(issuer === ctx.issuer && vars.RER_OWNER_CLAIM_APP_ORIGIN === grant.origin &&
    (ctx.disconnect ? data.pairing : installationId === ctx.installationId) &&
    (!data.pairing || isDeepStrictEqual(data.pairing, {issuer, installationId})), pending);
  settingsTrust(vars.RER_BUSINESS_TRUST, configureClaim({issuer, installationId, appOrigin:grant.origin,
    expectedEmail:grant.ownerEmail, publicKeys:JSON.parse(vars.RER_OWNER_CLAIM_PUBLIC_KEYS)}));
  data.pairing = {issuer, installationId};
  return vars;
}

export async function ownerConnection(ctx, journal, cf, release) {
  const {grant, siteAccess} = ctx;
  const {data, save} = journal;
  const version = await cf.version(release);
  const bindings = new Map(version.bindings.map(b => [b.name, b]));
  requireInput(version.id === release.activeVersion && bindings.size === version.bindings.length &&
    bindings.get('DB')?.database_id === release.databaseId && bindings.get('SITE_ORIGIN')?.text === grant.origin &&
    bindings.get('RER_DEPLOY_SOURCE')?.text === release.source && bindings.get('RER_DEPLOY_FINGERPRINT')?.text === release.fingerprint &&
    ['OWNER_EMAIL','SESSION_SECRET'].every(name => bindings.get(name)?.type === 'secret_text') &&
    !bindings.has('SETUP_TOKEN') && !bindings.has('RESIST_READERS'), invalid);
  const existing = [...bindings.keys()].filter(k => /^(ACCOUNT_ID|INVENTORY_TOKEN|ANALYTICS_TOKEN|OWNER_BINDINGS(?:_.*)?)$/.test(k));
  const expected = {ACCOUNT_ID:grant.accountId, INVENTORY_TOKEN:siteAccess.INVENTORY_TOKEN,
    ANALYTICS_TOKEN:siteAccess.ANALYTICS_TOKEN, ...bindingSecrets(grant.bindings)};
  requireInput(!existing.length || existing.length === Object.keys(expected).length &&
    existing.every(name => Object.hasOwn(expected, name) && bindings.get(name)?.type === 'secret_text'),
    'Reconcile the existing site collector settings under its owning rer release before activation.');
  const env = {SCOPE_MODE:'bindings', SITE_ORIGIN:grant.origin, OWNER_EMAIL:grant.ownerEmail, SESSION_SECRET:siteAccess.SESSION_SECRET,
    SITE_RELEASE:release.operation, SITE_REVISION:release.revision, RER_VERSION:{id:release.activeVersion},
    ...checkTrust(ctx, data, release, bindings), ...(existing.length && expected)};
  const query = (sql, params) => cf.query(release.databaseId, sql, params);
  const business = ctx.config.business && {id:grant.businessId, agent:ctx.agent,
    grant:ctx.config.business.grant, policySeq:ctx.config.business.policySeq};
  ctx.verifyOwner = async () => {
    requireInput(await release.check(), invalid);
    if (business && ctx.disconnect) return;
    const [row] = await query(pairingQuery);
    requireInput(currentPair(row, env, business) && (!business || isDeepStrictEqual(JSON.parse(row.envelope).document, ctx.policy)),
      'Refresh the deployed Business settings and signed policy and confirm the owner has not paused or withdrawn access.');
  };
  await ctx.verifyOwner();
  const read = async () => (await query('SELECT connection FROM resist_activation WHERE singleton=1'))[0]?.connection;
  const prior = await read();
  if (existing.length && !prior && !ctx.disconnect) {
    const [current] = await query('SELECT authority FROM eclipse_collector WHERE singleton=1 AND operation=? AND revision=?',
      [release.operation, release.revision]);
    requireInput(current?.authority === await authorityKey(env),
      'Verify the deployed collector’s account, roster and exact credentials with a current scheduled sample before connecting.');
  }
  const previous = prior === undefined ? null : digest(prior);
  if (data.writing && data.writing.digest === previous) {
    data.connection = data.writing;
    delete data.writing;
    await save();
  }
  requireInput(previous === (data.connection?.digest ?? null),
    'The encrypted connection differs from private custody. Restore its checkpoint and reconcile the existing installation.');
  requireInput(!ctx.disconnect || data.connection, 'Restore the existing encrypted connection and signed checkpoint before disconnecting.');
  return async readers => {
    const settings = readers === null ? null : {readers,
      ...(business && {business}), ...(!existing.length && {collector:{accountId:grant.accountId,
      bindings:grant.bindings, inventory:siteAccess.INVENTORY_TOKEN, analytics:siteAccess.ANALYTICS_TOKEN}})};
    const connection = await sealConnection(env, settings);
    const {authority} = JSON.parse(connection);
    if (data.connection?.authority === authority && release.activeVersion === data.connection.version) return;
    await ctx.verifyOwner();
    await cf.serving(release);
    data.writing = {digest:digest(connection), authority, version:release.activeVersion, since:Date.now()};
    await save();
    const changed = await query(`INSERT INTO resist_activation(singleton,connection)
      SELECT 1,? FROM eclipse_collector_release r JOIN oa_bootstrap b ON b.singleton=r.singleton
      JOIN oa_operators o ON o.id=b.claim_id WHERE r.singleton=1 AND r.operation=? AND r.revision=?
      AND o.role='owner' AND o.status='active' AND o.email=?
      AND COALESCE((SELECT connection FROM resist_activation WHERE singleton=1),'')=?
      ON CONFLICT(singleton) DO UPDATE SET connection=excluded.connection RETURNING singleton`,
    [connection, release.operation, release.revision, grant.ownerEmail, prior ?? '']);
    requireInput(changed?.[0]?.singleton === 1 && await read() === connection,
      'Connection update unconfirmed. Recheck the owner, release and encrypted D1 readback before repeating.');
    data.connection = data.writing;
    delete data.writing;
    await save();
  };
}
