import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {boundedJSON} from '@runeditrun/rer/modules/deploy-kit/provider';
import {activeWorker, workerOrigin} from '@runeditrun/rer/internal/modules/deploy-kit/worker.mjs';
import {ownerResourceName, ownerWorkerName, readOwnerState} from '@runeditrun/rer/modules/deploy-kit/owner';
import {configureClaim} from '../../vendor/base/modules/owner-claim/verify.mjs';
import {settingsTrust} from '../site/business/settings.mjs';
import {readBoundOwners} from '../fleet/owner-files.mjs';
import {pairingBindings} from '../activation/runtime.mjs';
import {requireInput, step} from '../activation/state.mjs';
import {uuid} from '../receipts/input.mjs';
import {pinned} from './scope.mjs';

const bridge = 'Run through the current Business’s managed Cloudflare bridge and approved grant.';
const check = 'Verify the private owner receipt, active Worker, paired owner and signed release for each selected seed.';
const storage = 'Verify the dashboard’s bound D1, release and one-minute schedule.';

export function provider({issuer,accountId}) {
  const base = issuer + '/api/business/managed-cloudflare';
  const token = process.env.CLOUDFLARE_API_TOKEN;
  requireInput(process.env.CLOUDFLARE_API_BASE_URL?.replace(/\/$/,'') === base &&
    /^bz_cf_[A-Za-z0-9_-]{43}$/.test(token ?? ''),bridge);
  // Only the authenticated Business proxy receives the lease, never a Worker.
  async function send(path, body) {
    const response = await fetch(base + '/accounts/' + accountId + path,{redirect:'error',
      method:body ? 'POST' : 'GET',headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
      body:body && JSON.stringify(body),signal:AbortSignal.timeout(30_000)});
    const data = await boundedJSON(response,4 * 1024 * 1024);
    requireInput(response.ok && data?.success === true && !data.errors?.length,bridge);
    return data.result;
  }
  return {
    request:(path,options) => {
      requireInput(!options && /^\/(workers|d1)\/[a-z0-9/-]+$/.test(path),bridge);
      return send(path);
    },
    async query(id,sql,params) {
      requireInput(uuid(id),storage);
      const result = await send('/d1/database/' + id + '/query',{sql,params:params.map(String)});
      requireInput(result?.length === 1 && result[0].success === true && Array.isArray(result[0].results),storage);
      return result[0].results;
    },
  };
}

function verifyBindings(active, receipt, app, auth) {
  const {id,host} = app, {issuer,ownerEmail} = auth;
  const {origin,provider} = receipt;
  requireInput(active && active.deploymentId === provider.deploymentId && active.versionId === provider.versionId &&
    active.etag === provider.etag && (!app.worker || app.worker.service === receipt.worker &&
      app.worker.version_id === provider.versionId),check);
  const vars = receipt.config.vars;
  requireInput(vars.RER_OWNER_CLAIM_ISSUER === issuer && vars.RER_OWNER_CLAIM_APP_ORIGIN === origin &&
    vars.RER_OWNER_CLAIM_INSTALLATION_ID === id && vars.RER_DEPLOY_SOURCE === receipt.source.sha &&
    vars.RER_DEPLOY_FINGERPRINT === receipt.fingerprint && host.observedDeployment.versionId === provider.versionId &&
    host.observedDeployment.fingerprint === receipt.fingerprint,check);
  settingsTrust(vars.RER_BUSINESS_TRUST,configureClaim({issuer,installationId:id,appOrigin:origin,
    expectedEmail:ownerEmail,publicKeys:JSON.parse(vars.RER_OWNER_CLAIM_PUBLIC_KEYS)}));
  for (const rows of [active.settings.bindings,active.version.resources.bindings]) {
    const map = new Map(rows.map(b => [b.name,b]));
    requireInput(map.size === rows.length &&
      [...pairingBindings,'RER_DEPLOY_SOURCE','RER_DEPLOY_FINGERPRINT'].every(name =>
        map.get(name)?.type === 'plain_text' && map.get(name).text === vars[name]),check);
  }
}

// A deploy project (for example accounting/blotter) can differ from the
// catalogue repository. This hint is untrusted until readBoundOwners verifies
// the canonical private receipt against the authenticated installation.
export async function receiptHint(path) {
  const file = await open(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    requireInput(stat.isFile() && stat.size <= 4 * 1024 * 1024 && !(stat.mode & 0o077) &&
      (!process.getuid || stat.uid === process.getuid()),check);
    const {project,receipt} = JSON.parse(await file.readFile('utf8'));
    return {project,installation:receipt?.config?.vars?.RER_OWNER_CLAIM_INSTALLATION_ID};
  } finally { await file.close(); }
}

export async function serving(api, auth, app, path) {
  return step(check,async () => {
    const {accountId,environment,business} = auth;
    const {project} = await receiptHint(path);
    const script = ownerWorkerName(project,environment);
    const origin = app.host.origin;
    const account = new URL(auth.installed[0].host.origin).hostname.split('.')[1];
    requireInput((app.seed !== 'resist' || project === 'just-every/run-resist') &&
      origin === 'https://' + script + '.' + account + '.workers.dev',check);
    const proof = await readBoundOwners({company:business.id,accountId,targets:[{script,project,environment,
      component:'app',receipt:path,receiptHost:new URL(origin).hostname}]});
    requireInput(!proof.issues.length,check);
    const state = await readOwnerState(path,{project,environment,worker:script,accountId});
    const r = state.receipt;
    const pins = pinned({versionId:r.provider.versionId,sourceSha:r.source.sha,fingerprint:r.fingerprint});
    requireInput(pins && !state.pendingPutBack && r.worker === script && r.accountId === accountId &&
      r.origin === origin && r.source.sha === app.release.source && r.origin === await workerOrigin(api,script),check);
    const active = await activeWorker(api,script);
    verifyBindings(active,r,app,auth);
    requireInput(await proof.check(),check);
    const target = {seed:app.seed,script,...pins};
    if (app.seed !== 'resist') return {target,check:proof.check};
    return step(storage,async () => {
      const name = ownerResourceName(script,'DB'), db = state.owned.d1[name];
      requireInput(db?.status === 'created' && uuid(db.id) &&
        r.resources.d1.some(row => row.binding === 'DB' && row.id === db.id && row.name === name),storage);
      for (const rows of [active.settings.bindings,active.version.resources.bindings]) {
        const bindings = new Map(rows.map(row => [row.name,row]));
        const bound = bindings.get('DB');
        requireInput(bound?.type === 'd1' && (bound.id ?? bound.database_id) === db.id &&
          bindings.get('SITE_ORIGIN')?.text === origin &&
          ['OWNER_EMAIL','SESSION_SECRET'].every(k => bindings.get(k)?.type === 'secret_text') &&
          !rows.some(b => /^(SETUP_TOKEN|ACCOUNT_ID|INVENTORY_TOKEN|ANALYTICS_TOKEN|RESIST_READERS|OWNER_BINDINGS(?:_.*)?)$/.test(b.name)),storage);
      }
      const actual = await api.request('/d1/database/' + db.id);
      const {schedules} = await api.request('/workers/scripts/' + script + '/schedules');
      requireInput(actual?.uuid === db.id && actual.name === name &&
        schedules?.some(row => row.cron === '* * * * *') && active.version.resources.script.handlers.includes('scheduled'),storage);
      return {target,check:proof.check,database:db.id,vars:r.config.vars};
    });
  });
}
