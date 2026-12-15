import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {paired} from '@runeditrun/rer/internal/cli/business/local-commands.mjs';
import {mcpClient} from '@runeditrun/rer/internal/cli/business/questions.mjs';
import {decide} from '../../vendor/base/modules/agent-door/policy/decide.ts';
import {validateDocument} from '../../vendor/base/modules/agent-door/policy/document.ts';
import {readBoundOwners} from '../fleet/owner-files.mjs';
import {businessHandoff} from '../site/business.mjs';
import {checkPair} from '../site/business/prepare.mjs';
import {requireInput, step} from './state.mjs';

const refresh = 'Refresh the active Business session, assigned executor, dedicated account and approved Workers and D1 grant.';
const selected = 'Confirm one current, unheld signed Resist selection and its matching deployed release before activation.';
const review = 'Read the current Business policy and requalify publication, reader issuance and observing access.';
const pairedSite = 'Verify this Business’s active paired Resist installation, owner, release and current policy adoption.';

export async function selection(ctx, handover) {
  const matches = handover.wanted?.filter(row => row.listing === 'resist');
  const item = matches?.[0], signature = item?.release_signature;
  const seed = JSON.parse(await readFile(new URL('../../seed.json', import.meta.url)));
  requireInput(handover.catalogue === 'fresh' && matches?.length === 1 && !item.selection_held &&
    ['just-every/run-resist', 'https://github.com/just-every/run-resist'].includes(item.repository) &&
    item.version?.replace(/^v/, '') === seed.version && /^[0-9a-f]{40}$/.test(item.source_revision) &&
    signature?.state === 'signed' && signature.publisher === 'just-every' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/.test(signature.key_id ?? '') &&
    /^[0-9a-f]{64}$/.test(signature.statement_sha256) && [item.version, 'v' + seed.version].includes(signature.tag) &&
    signature.revision === item.source_revision, selected);
  const release = {source:item.source_revision, selection:item.selection_id, signature};
  requireInput(!ctx.selection || isDeepStrictEqual(ctx.selection, release), selected);
  ctx.selection = release;
}

function policyCheck(ctx, policy, agent) {
  requireInput(policy.seq > 0 && policy.seq === ctx.config.business.policySeq && policy.policy, review);
  const document = validateDocument(policy.policy);
  const classes = ['access','live','security','sensitive'].map(name => ({class:name,
    facts:{measure:1, ...(name === 'access' && {direction:'widens'})}}));
  // This command has neither an approval channel nor daily usage counters.
  requireInput(!document.rules.some(r => (r.max !== undefined || r.max_per_day !== undefined) &&
    (r.class === '*' || classes.some(c => c.class === r.class)) && (!r.seed || r.seed === 'resist')) &&
    decide({document, revision:policy.revision, call:{seed:'resist', specialist:null, agent, classes}}).result === 'autonomous', review);
  ctx.policy = document;
}

async function checkApps(ctx, apps, policy, call, handover) {
  const {grant, standing} = ctx;
  const sites = apps.filter(row => row.listing === 'resist' && row.address === grant.origin + '/');
  requireInput(sites.length === 1 && (!sites[0].worker_deployment || sites[0].worker_deployment.service === grant.service), pairedSite);
  const id = sites[0].installation_id;
  if (ctx.config.dashboard.type === 'rer') {
    requireInput(id && (!ctx.installationId || ctx.installationId === id), pairedSite);
    const {installation} = await call('installation.status', {installation_id:id});
    const host = installation?.state?.selfHost;
    const adoption = policy.adoptions?.filter(row => row.installation_id === id);
    requireInput(installation?.id === id && installation.business_id === grant.businessId &&
      installation.state.lifecycle === 'active' && host?.origin === grant.origin && host.releaseId && host.verifiedAt &&
      adoption?.length === 1 && adoption[0].installed && adoption[0].state === 'adopted' && adoption[0].behind === false &&
      adoption[0].adopted_seq === policy.seq, pairedSite);
    ctx.installationId = id;
  } else requireInput(!id, 'Use the existing paired owner deployment for this dashboard.');
  const proof = await readBoundOwners(standing);
  const check = 'Confirm each approved Worker against one current Business installation and its exact healthy release receipt.';
  requireInput(!proof.issues.length, check);
  for (const target of standing.targets) {
    const {seed} = grant.bindings.targets.find(t => t.script === target.script);
    const receipt = proof.rows.find(row => row.script === target.script);
    const matches = apps.filter(row => (row.listing ?? row.app) === seed &&
      [row.address, row.app_url, row.open_url].some(url => url && new URL(url).origin === 'https://' + target.receiptHost) &&
      (!row.worker_deployment || row.worker_deployment.service === target.script && row.worker_deployment.version_id === receipt.version));
    requireInput(matches.length === 1 && !handover.wanted.some(row => row.listing === seed && row.selection_held), check);
  }
  requireInput(await proof.check(), check);
  return sites[0];
}

export async function authorize(ctx) {
  const {config:{business}, grant, session} = ctx;
  if (!business) return;
  return step(refresh, async () => {
    const {state:manager, api} = await paired();
    requireInput(manager.businessId === business.id && manager.origin === api.origin &&
      (!ctx.issuer || ctx.issuer === manager.origin && ctx.agent === manager.executorId), refresh);
    ctx.issuer = manager.origin;
    ctx.agent = manager.executorId;
    const call = await mcpClient(api, manager, {signal:AbortSignal.timeout(30000)});
    const handover = await call('read_handover');
    const {profile} = await call('business.profile.read');
    const inventory = await call('installations.list');
    checkPair({profile, handover, inventory, grant, session, grantId:business.grant});
    const grants = handover.grants.filter(row => row.id === business.grant);
    requireInput(handover.hosting !== 'managed' && grants.length === 1 &&
      [undefined,'cloudflare'].includes(grants[0].transport) && grants[0].executor_id === manager.executorId && grants[0].revoked_at === null &&
      ['workers:write','d1:write'].every(access => grants[0].permissions.includes(access)), refresh);
    if (ctx.disconnect) return;
    await selection(ctx, handover);
    const policy = await call('read_policy');
    await step(review, () => policyCheck(ctx, policy, manager.executorId));
    const site = await checkApps(ctx, inventory.apps.map(row => row.reported ?? row), policy, call, handover);
    await ctx.verifyOwner?.();
    return {site, call};
  });
}

export async function register(ctx, release) {
  if (!ctx.config.business) return;
  const {site, call} = await authorize(ctx);
  const {grant, config:{business}, session} = ctx;
  const handoff = businessHandoff({...grant, revision:release.revision, checkedAt:new Date().toISOString()});
  const tool = handoff.tools[0];
  tool.worker_deployment = {service:grant.service, version_id:release.activeVersion};
  const confirmed = row => row.address === tool.address && row.product === tool.product && row.version === tool.version &&
    row.agent_check?.answered === true && isDeepStrictEqual(row.worker_deployment, tool.worker_deployment);
  if (confirmed(site)) return;
  const retry = 'Dashboard verified. Check Business registration and retry with the same checkpoint and a current session.';
  await step(retry, async () => {
    const report = {...handoff, session, grant_id:business.grant};
    const echo = await call('session.report', report);
    requireInput(echo.session === session && echo.state === report.state && echo.grant_id === report.grant_id &&
      isDeepStrictEqual(echo.tools, report.tools), retry);
    const {site:installed} = await authorize(ctx);
    requireInput(confirmed(installed) && installed.agent_check.checked_at === tool.checked_at, retry);
  });
}
