import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {buildSite} from '../../scripts/seeds/site/build.mjs';
import {writePrivateJson} from '../cli/private-files.mjs';
import {sameSet} from '../fleet/standing.mjs';
import {authorityKey, inventoryLease} from '../site/collector/authority.mjs';
import {bindingSecrets} from '../site/collector/bindings.mjs';
import {storedFrame} from '../site/collector/store.mjs';
import {activeCollector} from '../site/deploy/database.mjs';
import {access, digest, receipt, rosterChange, siteGrant} from '../site/deploy/grant.mjs';
import {provider} from '../site/deploy/provider.mjs';
import {publish} from '../site/deploy/publish.mjs';
import {checkSite, claimed, siteHttp, verifyVersion} from '../site/deploy/verify.mjs';
import {ownerConnection, ownerRelease} from './owner.mjs';
import {approvedFile, exists, requireInput, step} from './state.mjs';

const pending = 'Allow the next scheduled collection, then recheck the private frame for all observing targets and current source data.';

async function signedSite(ctx, journal) {
  const {data, out, save} = journal;
  const key = ctx.siteAccess.SESSION_SECRET;
  if (ctx.selection) {
    // Unlike rer owner receipts, independently signed site receipts identify
    // the bundle only. Bind their publisher to the selected release checkout.
    const {stdout} = await promisify(execFile)('git', ['rev-parse','HEAD'],
      {cwd:new URL('../../', import.meta.url), env:{PATH:process.env.PATH}, timeout:10000});
    requireInput(stdout.trim() === ctx.selection.source, 'Use the exact signed Resist checkout selected in this Business.');
  }
  if (data.siteAttempt) {
    const {directory, manifest} = data.siteAttempt;
    const uploaded = join(directory, 'uploaded.json');
    requireInput(await exists(uploaded),
      'Recover the existing site with its signed update stages and previous manifest before retrying.');
    data.site = {manifest, receipt:uploaded};
    delete data.siteAttempt;
    await save();
  }
  const grant = data.site ? siteGrant(await approvedFile(data.site.manifest), true) : ctx.grant;
  const scoped = siteGrant({...ctx.raw, ...(grant.readerDigest && {readerDigest:grant.readerDigest})}, true);
  requireInput(scoped.grantDigest === grant.grantDigest, 'Restore the approved signed site roster and current reader manifest.');
  const release = await receipt(data.site?.receipt ?? ctx.config.dashboard.receipt, grant, key);
  requireInput(['uploaded','verified'].includes(release?.state), 'Resolve the signed site publication and supply its current custody receipt.');
  const update = async readers => {
    const raw = {...ctx.raw, ...(readers && {readerDigest:digest(readers)})};
    const next = siteGrant(raw, true);
    if (next.grantDigest === grant.grantDigest) return;
    rosterChange(grant, next);
    const manifest = await writePrivateJson(join(out, 'site.json'), raw);
    const build = await buildSite(join(out, 'worker'));
    data.siteAttempt = {manifest, directory:out};
    await save();
    const result = await publish({grant:next, formerGrant:grant, prior:release, out, build, fetcher:fetch,
      access:access({...ctx.siteAccess, RESIST_READERS:readers ?? undefined}, false, next)});
    data.site = {manifest, receipt:result.receipt};
    delete data.siteAttempt;
    await save();
    return receipt(result.receipt, next, key);
  };
  return {grant, release, update};
}

async function publicCheck(http, release) {
  if (!release.fingerprint) return checkSite(http, release.revision);
  const [page, frame, signin, health] = await Promise.all(['/', '/frame', '/signin', '/health'].map(path => http(path)));
  await Promise.all([page, frame, signin].map(response => response.body?.cancel()));
  requireInput(page.status === 303 && page.headers.get('location') === '/signin' && frame.status === 401 &&
    signin.status === 200 && health.status === 200 && !health.redirected, 'Restore the exact HTTPS owner sign-in and private dashboard boundary.');
  const result = await health.json();
  requireInput(result.ok === true && result.deployment?.sourceSha === release.source &&
    result.deployment?.fingerprint === release.fingerprint && result.deployment?.versionId === release.activeVersion &&
    result.version === release.revision, 'Reconcile live dashboard health and the recorded rer source, fingerprint and serving version.');
  return result;
}

export async function dashboard(ctx, journal, disconnect) {
  const owner = ctx.config.dashboard.type === 'rer';
  const {grant, release, update} = owner ? {grant:ctx.grant, release:await ownerRelease(ctx)} : await signedSite(ctx, journal);
  const cf = provider(grant, ctx.siteAccess, fetch);
  const http = siteHttp(grant.origin, fetch);
  await Promise.all([cf.database(release.databaseId), cf.serving(release), cf.schedule(release), activeCollector(cf, release),
    !owner && verifyVersion(cf, grant, release)]);
  requireInput(await claimed(cf, grant, release), 'Verify the existing dashboard’s active native owner.');
  await publicCheck(http, release);
  const connect = owner ? await ownerConnection(ctx, journal, cf, release) : update;
  if (!disconnect) await Promise.all([
    step('Verify the dashboard inventory and analytics readers for the approved Worker IDs, zones and both analytics datasets.', () => cf.scope(true)),
    step('Verify the defender inventory and analytics readers for the approved Worker IDs, zones and both analytics datasets.',
      () => provider(grant, ctx.defender, fetch).scope(true)),
  ]);
  return async (readers, observed) => {
    const changed = await connect(readers);
    const live = changed ?? release;
    if (!readers) return live;
    const health = await publicCheck(http, live);
    const since = owner ? journal.data.connection.since : live.publishedAt;
    requireInput(health.ready === true && health.checkedAt >= since, pending);
    const authority = await authorityKey({SITE_ORIGIN:grant.origin, OWNER_EMAIL:grant.ownerEmail, ACCOUNT_ID:grant.accountId,
      ...ctx.siteAccess, ...bindingSecrets(grant.bindings), RESIST_READERS:readers});
    const db = {prepare:sql => ({bind:(...params) => ({all:async () => ({results:await cf.query(live.databaseId, sql, params)})})})};
    const reading = await storedFrame(db, authority, live, Date.now() - inventoryLease);
    const frame = reading?.frame;
    const now = Date.now();
    const scripts = grant.bindings.targets.map(t => t.script);
    requireInput(frame?.scopeMode === 'bindings' && frame.feed.state === 'connected' && !frame.origins.unmatchedBindings &&
      frame.asOf === reading.checkedAt && frame.asOf >= since && frame.asOf <= now && frame.asOf > now - inventoryLease &&
      frame.origins.inventoryAt > now - inventoryLease && frame.defender?.state === 'connected' &&
      sameSet(frame.targets.map(t => t.script), scripts) && sameSet(frame.defender.targets.map(t => t.script), scripts) &&
      frame.defender.targets.every(t => t.mode === 'observe' && t.paused === false && t.validUntil > now &&
        t.checkedAt === observed.targets.find(target => target.script === t.script)?.checkGeneration), pending);
    await cf.serving(live);
    return live;
  };
}
