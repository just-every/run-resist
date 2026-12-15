#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readMetrics } from './metrics.mjs';
import { deriveHttpsToken, deriveIngressToken } from './edge/token.mjs';
import { pinDraft, readGrantInventory, verifyDeploymentPins } from './cli/deployments.mjs';
import { assertMatchingScope, assessGrant, discover, environment, readDiscovery } from './cli/discovery.mjs';
import { assertScript, proposeGrant, readGrant, readIdentity, readScope, VERSION } from './cli/grant.mjs';
import { readAlerts, runOperator, watchAlerts } from './cli/operators.mjs';
import { issueManager, runManager } from './cli/manager.mjs';
import { help, parseCLI } from './cli/options.mjs';
import { packageProject } from './cli/package.mjs';
import { readPrivateJson, readPrivateText, writePrivateJson, writePrivateText } from './cli/private-files.mjs';

const emit = data => console.log(JSON.stringify(data, null, 2));

async function savedDiscovery(path, policy) {
  const discovery = readDiscovery(await readPrivateJson(path));
  if (policy) assertMatchingScope(policy, discovery);
  return discovery;
}

async function inspect(policy, grant, args, env, { verifyServing = false } = {}) {
  const discovery = args.discovery ? await savedDiscovery(args.discovery, policy) : null;
  const liveServing = verifyServing && policy.targets.some(target => target.mode === 'enforce');
  const saved = discovery && !liveServing;
  const inventory = saved ? discovery.inventory : await readGrantInventory(policy, env);
  const assessment = assessGrant(policy, inventory);
  const checked = verifyServing
    ? await verifyDeploymentPins(policy, assessment, env, {offline: Boolean(saved)})
    : assessment;
  return {
    version: VERSION,
    ...readScope(policy),
    policyDigest: createHash('sha256').update(JSON.stringify(policy)).digest('hex'),
    consentRecorded: grant.approved,
    manifestSourceObservedAt: grant.sourceObservedAt,
    checkedAt: Date.now(),
    inventorySource: saved ? 'saved-receipt' : 'provider-read',
    ...checked
  };
}

async function metrics(policy, grant, args, env) {
  const token = environment(env, 'ANALYTICS_TOKEN');
  const check = await inspect(policy, grant, args, env);
  let periodic = { state: 'no-verified-targets' };
  if (check.valid.length) {
    try {
      const data = await readMetrics({ accountId: policy.accountId, scripts: check.valid, token });
      periodic = { state: 'received', ...data, receivedAt: Date.now() };
    } catch {
      periodic = { state: 'unavailable', at: Date.now() };
    }
  }
  const file = await writePrivateJson(args.out, { ...check, periodic });
  emit({ file, verified: check.valid.length, drift: check.issues.length, periodic: periodic.state,
    withObservations: periodic.rows?.length ?? null, withoutRows: periodic.missingScripts?.length ?? null });
  if (periodic.state === 'unavailable') process.exitCode = 1;
}

async function main(argv, env) {
  const { command, args } = parseCLI(argv);
  if (command === 'help') {
    console.log(help);
    return;
  }
  if (command === 'discover') {
    const scope = readIdentity({ accountId: args.account, service: args.service });
    if (args['admin-host'] !== undefined) scope.adminHost = readScope({ ...scope, adminHost: args['admin-host'] }).adminHost;
    const discovery = await discover(scope, { cataloguePath: args['catalogue-file'], routeHosts: args['route-host'] }, env);
    const file = await writePrivateJson(args.out, discovery);
    emit({ file, adminHost: discovery.adminHost, observedAt: discovery.inventory.observedAt, ...discovery.coverage });
    return;
  }
  if (command === 'propose') {
    const discovery = await savedDiscovery(args.discovery);
    const selected = args['script-file'] ? (await readPrivateText(args['script-file'])).split(/\r?\n/)
      .map(line => line.trim()).filter(Boolean) : [];
    const grant = proposeGrant(discovery, { catalogue: args.catalogue, scripts: [...(args.script ?? []), ...selected] });
    const file = await writePrivateJson(args.out, grant);
    emit({ file, proposed: grant.targets.length, approved: false });
    return;
  }

  if (args.reader) return runManager(command, args);
  const grant = await readPrivateJson(args.manifest);
  if (command === 'pin') {
    const pinned = await pinDraft(grant, env);
    const file = await writePrivateJson(args.out, pinned);
    emit({ file, pinned: pinned.targets.filter(target => target.mode === 'enforce').length, approved: false,
      inventoryReadAt: pinned.sourceObservedAt });
    return;
  }
  const policy = readGrant(grant, { approved: command !== 'metrics' && command !== 'validate' });
  if (command === 'manager-grant') return emit(await issueManager(policy, grant, args, env));
  if (command === 'validate' || command === 'build') {
    const check = await inspect(policy, grant, args, env, { verifyServing: true });
    if (command === 'build') {
      if (check.issues.length || check.valid.length !== policy.targets.length) {
        throw new Error('One or more grants drifted from inventory. Run validate for the exact mismatches.');
      }
      const directory = await packageProject(args.out, policy);
      emit({ directory, targets: policy.targets.length, digest: check.policyDigest,
        pinVerification: check.pinVerification, inventoryReadAt: check.observedAt });
    } else {
      const file = await writePrivateJson(args.out, check);
      emit({ file, verified: check.valid.length, drift: check.issues.length, unassigned: check.unassigned.length,
        proposedHosts: check.proposedHosts, approved: check.consentRecorded,
        pinVerification: check.pinVerification, inventoryReadAt: check.observedAt });
      if (check.issues.length || check.valid.length !== policy.targets.length) process.exitCode = 1;
    }
    return;
  }
  if (command === 'metrics') return metrics(policy, grant, args, env);
  if (command === 'inline-token' || command === 'https-token') {
    const script = assertScript(args.script);
    if (!policy.targets.some(row => row.script === script)) {
      throw new Error('Inline tokens require a target in the approved manifest.');
    }
    const master = environment(env, 'IP_KEY');
    const token = command === 'https-token'
      ? await deriveHttpsToken(master, policy.accountId, policy.service, policy.adminHost, script)
      : await deriveIngressToken(master, policy.accountId, script);
    const file = await writePrivateText(args.out, token);
    emit({ file });
    return;
  }
  if (command === 'watch') return watchAlerts(policy, args, env);
  if (command === 'alerts') {
    emit(await readAlerts(policy, args, env));
    return;
  }
  emit(await runOperator(command, policy, {
    adminHost: args['admin-host'], script: args.script, actionId: args['action-id'], statusReader: args['status-reader']
  }, env));
}

main(process.argv.slice(2), process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
