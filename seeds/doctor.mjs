#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { environment } from './cli/discovery.mjs';
import { assertScript, readGrant, readScope } from './cli/grant.mjs';
import { privatePath, readPrivateJson, writePrivateJson } from './cli/private-files.mjs';
import { accountHealth } from './doctor/account.mjs';
import { readStatus } from './doctor/status.mjs';
import { targetHealth } from './doctor/target.mjs';
import { usageReceipts } from './doctor/usage.mjs';

const usage = `Usage
  resist-seeds doctor --manifest FILE --out FILE [--require manifest|observe|enforce|real-time] [--request-budget N] [--include-usage]
  resist-seeds doctor --manifest FILE --out FILE --script ID --status-reader [--require manifest|observe|enforce|real-time] [--include-usage]

By default, check scheduled observation for observe targets and live edge protection for enforce targets.
Use ADMIN_KEY for an account check or TARGET_STATUS_TOKEN for a scoped target check.
Use --include-usage to record verified hourly usage for an offline resist-seeds view.
Use a new output path in a private directory outside Git.`;

function parse(argv) {
  const string = {type: 'string'};
  let parsed;
  try {
    parsed = parseArgs({args: argv, tokens: true, options: {
      manifest: string, out: string, require: string, 'request-budget': string, script: string, 'status-reader': {type: 'boolean'},
      'include-usage': {type: 'boolean'},
    }});
  } catch {
    throw new Error('Invalid options. Run resist-seeds doctor --help.');
  }
  if (new Set(parsed.tokens.map(token => token.name)).size !== parsed.tokens.length) throw new Error('Supply each option once.');
  const args = parsed.values;
  if (!args.manifest || !args.out) throw new Error('Specify --manifest and --out.');
  args.require ??= 'manifest';
  if (!['manifest', 'observe', 'enforce', 'real-time'].includes(args.require)) {
    throw new Error('Use --require manifest, observe, enforce, or real-time.');
  }
  if (Boolean(args['status-reader']) !== (args.script !== undefined)) {
    throw new Error('Specify --script together with --status-reader.');
  }
  const budget = args['request-budget'];
  if (budget !== undefined && (!/^[1-9]\d*$/.test(budget) || !Number.isSafeInteger(Number(budget)))) {
    throw new Error('Use a positive integer for --request-budget.');
  }
  return args;
}

function tally(items, value) {
  const totals = {};
  for (const item of items) {
    const key = value(item);
    totals[key] = (totals[key] ?? 0) + 1;
  }
  return totals;
}

function summarize(targets) {
  const howMany = predicate => targets.filter(predicate).length;
  return {
    targets: targets.length,
    liveStatusReceived: howMany(row => row.status === 'received'),
    enrollmentMatched: howMany(row => row.enrollment === 'matched'),
    needsAttention: howMany(row => row.reasons.length),
    observationReady: howMany(row => row.ready?.observe),
    enforcementReady: howMany(row => row.ready?.enforce),
    realTimeReady: howMany(row => row.ready?.realTime),
    edgeRecentlyAccepted: howMany(row => row.telemetry?.edge.state === 'recently-accepted'),
    tailRecentlyAccepted: howMany(row => row.telemetry?.tail.state === 'recently-accepted'),
    periodic: tally(targets, row => row.telemetry?.periodic.state ?? 'unknown'),
    perimeter: tally(targets, row => row.telemetry?.perimeter ?? 'unknown'),
    paused: howMany(row => row.paused),
    activeHolds: targets.reduce((sum, row) => sum + (row.holds ?? 0), 0),
    targetsWithDetectorDrops: howMany(row => row.telemetry?.pressure.detector),
    targetsWithModelPressure: howMany(row => row.telemetry?.pressure.model),
    targetsWithHoldPressure: howMany(row => row.telemetry?.pressure.holds),
  };
}

async function main(argv, env) {
  if (!argv.length || argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    console.log(usage);
    return;
  }
  const args = parse(argv);
  const policy = readGrant(await readPrivateJson(args.manifest), {approved: true});
  await privatePath(args.out);
  const statusReader = args['status-reader'] === true;
  if (statusReader && (policy.targets.length !== 1 || policy.targets[0].script !== assertScript(args.script))) {
    throw new Error('Use a single-target approved manifest matching --script.');
  }
  const credential = statusReader ? 'TARGET_STATUS_TOKEN' : 'ADMIN_KEY';
  const key = environment(env, credential);
  if (key.length < 32 || key.length > 2040) throw new Error(`${credential} must be a high-entropy bearer credential.`);

  const limit = args['request-budget'] ? Number(args['request-budget']) : policy.targets.length + Number(!statusReader);
  const data = await readStatus(policy, env, policy.targets, limit, statusReader);
  const checkedAt = Date.now();
  const account = accountHealth(data.account, policy, checkedAt);
  const roster = new Map((Array.isArray(data.account?.body?.scripts) ? data.account.body.scripts : []).map(row => [row?.script, row]));
  const targets = policy.targets.map(target => targetHealth(target, data.status.get(target.script), account,
    args.require === 'manifest' ? target.mode : args.require, checkedAt, roster.get(target.script)));
  const totals = summarize(targets);
  const ok = account.reasons.length === 0 && totals.needsAttention === 0;
  const report = {version: 1, checkedAt, scope: statusReader ? 'target' : 'account', defender: readScope(policy),
    required: args.require, ok, requests: data.requests, account, totals, targets};
  if (args['include-usage']) report.usage = usageReceipts(targets, data.status, account, checkedAt);
  const file = await writePrivateJson(args.out, report);
  console.log(JSON.stringify({file, ok, scope: report.scope, required: report.required, requests: report.requests,
    accountReasons: account.reasons, totals}));
  if (!ok) process.exitCode = 1;
}

main(process.argv.slice(2), process.env).catch(error => {
  console.error(error.code ? `Private file operation failed (${error.code}).` : error.message);
  process.exitCode = 2;
});
