import {isDeepStrictEqual} from 'node:util';
import {paired} from '@runeditrun/rer/internal/cli/business/local-commands.mjs';
import {mcpClient} from '@runeditrun/rer/internal/cli/business/questions.mjs';
import {decide} from '../../vendor/base/modules/agent-door/policy/decide.ts';
import {validateDocument} from '../../vendor/base/modules/agent-door/policy/document.ts';
import {selection} from '../activation/business.mjs';
import {requireInput, step} from '../activation/state.mjs';
import {managedEnvironment} from './scope.mjs';
import {receiptHint} from './provider.mjs';

const refresh = 'Refresh the current managed Business session, assigned executor and approved managed Workers and D1 grant.';
const policyError = 'Check current policy and adoption. Enrollment needs autonomous permission to update internal monitoring.';
const pairedError = 'Pair and verify the native owner of each selected installation on its current deployed release.';

function signedSeed(handover, seed) {
  const rows = handover.wanted.filter(row => row.listing === seed);
  const item = rows[0], signature = item?.release_signature;
  requireInput(rows.length === 1 && !item.selection_held && item.version && item.repository &&
    /^[0-9a-f]{40}$/.test(item.source_revision) && signature?.state === 'signed' &&
    signature.publisher === 'just-every' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/.test(signature.key_id ?? '') &&
    /^[0-9a-f]{64}$/.test(signature.statement_sha256) && signature.revision === item.source_revision &&
    [item.version,'v' + item.version.replace(/^v/,'')].includes(signature.tag),
  'Choose one current signed release for each seed. Held or unsigned deployments cannot be monitored.');
  return {version:item.version.replace(/^v/,''),source:item.source_revision,signature};
}

function permitted(policy, agent, count) {
  requireInput(Number.isSafeInteger(policy.seq) && policy.seq > 0 && policy.policy,policyError);
  const document = validateDocument(policy.policy);
  const classes = [{class:'standard',facts:{measure:count}}, {class:'live',facts:{measure:1,service:'resist'}},
    {class:'security',facts:{measure:1,setting:'deployment-integrity'}}];
  // This read-only roster changes the monitor's configuration. It grants nobody
  // new access and has no mechanism to approve exceptions or count daily use.
  requireInput(!document.rules.some(r => r.max_per_day !== undefined && (!r.seed || r.seed === 'resist') &&
    (r.class === '*' || classes.some(c => c.class === r.class))) &&
    decide({document,revision:policy.revision?.revision,call:{seed:'resist',specialist:null,agent,classes}})
      .result === 'autonomous',policyError);
  return document;
}

async function installation(call, apps, policy, handover, manager, seed, dashboard) {
  // Withdrawal can remove an app from the catalogue. A disconnect can only
  // retire the exact, still-owned dashboard in this receipt, never add a pin.
  const release = policy && signedSeed(handover,seed);
  const matches = apps.filter(row => row.listing === seed);
  const app = matches[0], id = policy ? app?.installation_id : (await receiptHint(dashboard)).installation;
  requireInput(id && (!policy || matches.length === 1 && app.version?.replace(/^v/,'') === release.version),pairedError);
  // The retained native-owner challenge includes exact deployment pins. Calling
  // app.verify_owner here would also deliver new settings to the sibling app.
  const {installation} = await call('installation.status',{installation_id:id});
  const host = installation?.state?.selfHost;
  requireInput(installation?.id === id && installation.business_id === manager.businessId &&
    installation.state.lifecycle === 'active' && host?.releaseId && host.verifiedAt &&
    host.expectedOwnerEmail === handover.owner_email && host.observedDeployment?.sourceSha &&
    (!policy || host.observedDeployment.sourceSha === release.source && app.address === host.origin + '/'),pairedError);
  if (policy) {
    const adoption = policy.adoptions.filter(row => row.installation_id === id);
    requireInput(adoption.length === 1 && adoption[0].installed && adoption[0].state === 'adopted' &&
      adoption[0].behind === false && adoption[0].adopted_seq === policy.seq,policyError);
  }
  return {seed,id,release:release ?? {source:host.observedDeployment.sourceSha},host,worker:policy && app.worker_deployment};
}

export async function authorize(ctx) {
  return step(refresh,async () => {
    const {state:manager,api} = await paired();
    const {session,disconnect,targets} = ctx;
    const grant = process.env.RER_BUSINESS_GRANT;
    const environment = await managedEnvironment(manager.businessId);
    requireInput(manager.origin === api.origin && manager.origin === process.env.RER_MANAGED_CLOUDFLARE_ORIGIN &&
      manager.origin.startsWith('https://') && grant,refresh);
    const call = await mcpClient(api,manager,{signal:AbortSignal.timeout(60_000)});
    const handover = await call('read_handover');
    const {profile} = await call('business.profile.read');
    const sessions = handover.sessions?.filter(row => row.session === session);
    const grants = handover.grants?.filter(row => row.id === grant);
    const access = grants?.[0], accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    requireInput(profile?.business_id === manager.businessId && handover.owner_email && handover.stopped === false &&
      handover.hosting === 'managed' && handover.environment === environment && sessions?.length === 1 &&
      ['started','working'].includes(sessions[0].state) && grants?.length === 1 && access.state === 'approved' &&
      access.transport === 'managed_proxy' && access.executor_id === manager.executorId && access.revoked_at === null &&
      access.account_id === accountId && /^[a-f0-9]{32}$/.test(accountId) && access.permissions.includes('d1:write') &&
      ['workers','account'].every(family => ['read','write'].some(p => access.permissions.includes(family + ':' + p))),refresh);
    if (!disconnect) await selection(ctx,handover);
    const policy = disconnect ? null : await call('read_policy');
    const document = disconnect ? null : await step(policyError,async () => permitted(policy,manager.executorId,targets.length));
    const apps = disconnect ? [] : (await call('installations.list')).apps.map(row => row.reported ?? row);
    const installed = [];
    for (const seed of ['resist',...targets.map(t => t.seed)]) {
      installed.push(await step(pairedError,() => installation(call,apps,policy,handover,manager,seed,ctx.dashboard)));
    }
    const authority = {issuer:manager.origin,agent:manager.executorId,grant,accountId,environment,installed,
      business:{id:manager.businessId,policySeq:policy?.seq},ownerEmail:handover.owner_email,document};
    requireInput(!ctx.authority || isDeepStrictEqual(ctx.authority,authority),refresh);
    ctx.authority = authority;
    return authority;
  });
}
