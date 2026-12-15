import {createHmac, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {writePrivateJson} from '../../cli/private-files.mjs';
import {bindingSecrets} from '../collector/bindings.mjs';
import {businessHandoff} from '../business.mjs';
import {digest, need, signed} from './grant.mjs';
import {provider} from './provider.mjs';
import {checkSite, claimed, enroll, siteHttp, verifyVersion, versionBody} from './verify.mjs';

import {activate, activeCollector, ensureSchema, withWriter} from './database.mjs';

export async function publish({grant, access, prior, rollback, verifyOnly, build, out, fetcher, formerGrant}) {
  const key = access.SESSION_SECRET;
  const cf = provider(grant, access, fetcher);
  const http = siteHttp(grant.origin, fetcher);
  const save = (name, state) => writePrivateJson(join(out, name + '.json'), signed(key, state));
  const sql = await readFile(build.schemaPath, 'utf8');
  let code = await readFile(build.workerPath);
  const schemaDigest = digest(sql);
  const revision = digest(code);
  need(build.revision === revision, 'The bundled Worker differs from its build digest.');
  const values = {...access, ACCOUNT_ID:grant.accountId, OWNER_EMAIL:grant.ownerEmail, ...bindingSecrets(grant.bindings)};
  need(prior || grant.scopeMode !== 'bindings' || grant.bindings.targets.length > 0,
    'A new Business installation needs at least one owner-bound target.');
  await cf.scope(!verifyOnly);

  let record = prior;
  if (rollback) {
    need(['uploaded','verified'].includes(prior?.state) && rollback.state === 'verified' &&
      rollback.workerId === prior.workerId && rollback.databaseId === prior.databaseId && rollback.schemaDigest === prior.schemaDigest &&
      rollback.activeVersion !== prior.activeVersion, 'Rollback needs two distinct verified versions of the same site and D1 schema.');
  }
  if (verifyOnly) {
    need(['uploaded','verified'].includes(record?.state), 'Verification needs a signed uploaded or verified receipt.');
    await cf.database(record.databaseId);
    await ensureSchema(cf, record, sql, false);
    return complete(record, false);
  }
  if (['uploaded','verified'].includes(prior?.state)) {
    await cf.database(prior.databaseId);
    await ensureSchema(cf, prior, sql, false);
    await verifyCurrent(prior, formerGrant ?? grant);
    need(rollback || schemaDigest === prior.schemaDigest, 'A changed D1 schema requires a reviewed migration before publication.');
    if (rollback) code = await verifyVersion(cf, grant, rollback);
    record = {...prior, state:'updating', operation:randomUUID(), revision:rollback?.revision ?? revision, grantDigest:grant.grantDigest,
      previous:{activeVersion:prior.activeVersion, deploymentId:prior.deploymentId, revision:prior.revision, operation:prior.operation, grantDigest:prior.grantDigest},
      rollbackTarget:rollback?.activeVersion ?? null, rollbackOperation:rollback?.operation ?? null};
    delete record.checkedAt;
    delete record.health;
    delete record.businessHandoff;
    await save('updating', record);
  } else if (!prior) {
    const attempt = {schema:1, state:'attempt', grantDigest:grant.grantDigest, service:grant.service, database:grant.database,
      origin:grant.origin, scopeMode:grant.scopeMode, schemaDigest, revision, operation:randomUUID()};
    await save('attempt', attempt);
    record = {...attempt, state:'reserved', workerId:await cf.prepare(attempt.operation)};
    await save('reserved', record);
  } else {
    need(['attempt','reserved','database','bootstrap','updating','published'].includes(record.state) &&
      record.schemaDigest === schemaDigest && (record.revision === revision || record.rollbackTarget),
      'Resume from the latest signed stage using the original release and grant.');
    if (record.rollbackTarget) code = await verifyVersion(cf, grant, {...record, activeVersion:record.rollbackTarget, operation:record.rollbackOperation});
  }

  if (record.previous && record.previous.grantDigest !== record.grantDigest) {
    need(formerGrant?.grantDigest === record.previous.grantDigest && record.grantDigest === grant.grantDigest,
      'Resume a roster change with the original --previous-manifest and the newly approved grant.');
  }
  if (record.state === 'attempt') {
    record = {...record, state:'reserved', workerId:await cf.recoverReservation(record)};
    await save('reserved', record);
  }
  if (record.state === 'reserved') {
    await cf.identity(record, false);
    record = {...record, state:'database', databaseId:await cf.database()};
    await save('database', record);
  }
  await cf.database(record.databaseId);
  await ensureSchema(cf, record, sql, record.state === 'database', formerGrant?.grantDigest);
  await withWriter(cf, record, async renew => {
    if (prior && ['database','bootstrap','updating'].includes(record.state) && await cf.identity(record)) {
      const live = await cf.current();
      if (live.activeVersion !== record.activeVersion) {
        // A previous write may have committed just before its response or
        // journal was lost. Recover only this signed operation's exact stage.
        const bootstrap = record.state === 'database';
        const recovered = {...record, ...live, state:bootstrap ? 'bootstrap' : 'published'};
        await verifyVersion(cf, grant, recovered, bootstrap, true);
        if (!bootstrap) recovered.publishedAt = Date.now();
        record = recovered;
        await save(record.state, record);
      }
    }
    if (record.state === 'database') {
      await cf.identity(record, false);
      await renew();
      const token = setupToken();
      const bootstrap = {OWNER_EMAIL:grant.ownerEmail, SESSION_SECRET:key, SETUP_TOKEN:token};
      record = {...record, state:'bootstrap', activeVersion:await cf.upload(record.workerId, versionBody(grant, record, code, bootstrap, true))};
      await save('bootstrap', record);
    }
    if (record.state === 'bootstrap') {
      await cf.serving(record);
      await verifyVersion(cf, grant, record, true);
      await checkSite(http, record.revision);
      await renew();
      await enroll(cf, grant, record, http, setupToken());
      await cf.serving(record);
    }
    if (record.state === 'updating') {
      // Re-check after obtaining the writer lock and before publishing.
      await verifyCurrent({...record, ...record.previous}, formerGrant ?? grant);
    }
    if (record.state !== 'published') {
      need(await claimed(cf, grant, record), 'The native owner has not claimed this site.');
      await renew();
      const activeVersion = await cf.upload(record.workerId, versionBody(grant, record, code, values));
      record = {...record, state:'published', activeVersion, deploymentId:null, publishedAt:Date.now()};
      await save('published', record);
    }
    record.deploymentId = await cf.serving(record);
    await verifyVersion(cf, grant, record);
    await renew();
    await activate(cf, record, formerGrant?.grantDigest);
    await cf.schedule(record, !record.previous);
  });
  record = {...record, state:'uploaded'};
  await save('uploaded', record);
  return complete(record, true);

  function setupToken() {
    return createHmac('sha256', key).update('resist-eclipse/one-time-enrollment\n' + record.workerId + '\n' + record.databaseId + '\n' + record.operation).digest('base64url');
  }
  async function verifyCurrent(current, policy = grant) {
    await Promise.all([cf.serving(current), verifyVersion(cf, policy, current), cf.schedule(current), activeCollector(cf, current)]);
    need(await claimed(cf, grant, current), 'The native owner no longer matches the exact grant.');
  }
  async function complete(current, wroteUpload) {
    await verifyCurrent(current);
    const health = await checkSite(http, current.revision);
    await cf.serving(current);
    if (!health.ready || health.checkedAt < current.publishedAt) {
      if (!wroteUpload) {
        const {health:pastHealth, checkedAt:pastCheck, businessHandoff:pastHandoff, ...ongoing} = current;
        await save('uploaded', {...ongoing,state:'uploaded'});
      }
      return {state:grant.scopeMode === 'bindings' && !grant.bindings.targets.length ? 'empty-scope' : 'awaiting-sample', receipt:join(out,'uploaded.json'), health};
    }
    const checkedAt = new Date().toISOString();
    const handoff = businessHandoff({businessId:grant.businessId, origin:grant.origin, revision:current.revision, scopeMode:grant.scopeMode, checkedAt});
    const payload = {...current, state:'verified', health, checkedAt, businessHandoff:handoff};
    return {state:'verified', receipt:await save('receipt', payload), health};
  }
}
