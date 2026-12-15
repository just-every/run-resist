#!/usr/bin/env node
import {extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {readPrivateJson, writePrivateText} from './cli/private-files.mjs';
import {assertMatchingScope, environment, readDiscovery} from './cli/discovery.mjs';
import {accountPattern} from './inventory/provider.mjs';
import {cloudflareMonitor} from './view/cloudflare/monitor.mjs';
import {snapshotFrame} from './view/data.mjs';
import {renderDocument} from './view/document.mjs';
import {parseUsageRates} from './view/usage/rates.mjs';
import {openAccess} from './view/server/access.mjs';
import {serveView} from './view/server/loopback.mjs';
import {monitor} from './view/server/monitor.mjs';

const help = `Usage
  resist-seeds view --manifest APPROVED.json [--discovery FILE] [--port N] [--rates FILE]
  resist-seeds view --reader MANAGER_DIRECTORY [--port N] [--rates FILE]
  resist-seeds view --cloudflare ACCOUNT_ID [--bindings FILE] [--port N]
  resist-seeds view --doctor FILE --out NEW.html [--metrics FILE ...] [--discovery FILE]
                    [--manifest FILE] [--isolated FILE] [--rates FILE]

Open the private launch file printed by the live command within two minutes.
Live sessions bind to 127.0.0.1, last up to four hours and end on Ctrl+C.
With --manifest, supply REPAIR_FEED_KEY for read-only target status and a
redacted feed, or ADMIN_KEY for controller status and the full approved feed.
--reader uses only the supplied single-Worker manager package.
--cloudflare reads the selected account's Worker inventory and aggregate analytics.
Supply INVENTORY_TOKEN and ANALYTICS_TOKEN in the server environment.
--bindings adds private owner-confirmed Worker-to-seed assignments pinned to a revision or immutable Worker ID.
Recorded HTML works offline. Repeat --metrics FILE for up to 288 five-minute windows.
Keep private JSON files mode 0600 outside Git.`;

function options(argv) {
  const names = ['manifest', 'reader', 'cloudflare', 'bindings', 'port', 'rates', 'doctor', 'out', 'metrics', 'discovery', 'isolated'];
  let parsed;
  try {
    parsed = parseArgs({args: argv, options: Object.fromEntries(names.map(name => [name,
      {type: 'string', multiple: name === 'metrics'}])), tokens: true});
  } catch { throw new Error('Invalid options. Run resist-seeds view --help.'); }
  const a = parsed.values;
  const single = parsed.tokens.filter(token => token.name !== 'metrics').map(token => token.name);
  if (new Set(single).size !== single.length || Object.values(a).flat().some(value => !value)) {
    throw new Error('Supply each option with its value. Only --metrics can repeat.');
  }
  if (a.metrics?.length > 288) throw new Error('Supply up to 288 recorded five-minute metrics windows.');
  if (a.bindings && !a.cloudflare) throw new Error('Use --bindings with --cloudflare.');
  if (a.cloudflare) {
    a.cloudflare = a.cloudflare.toLowerCase();
    if (!accountPattern.test(a.cloudflare)) throw new Error('Use an exact 32-digit hexadecimal Cloudflare account ID.');
    if (Object.keys(a).some(name => !['cloudflare', 'bindings', 'port'].includes(name))) {
      throw new Error('Use --cloudflare with the account ID, optional --bindings and optional --port.');
    }
  }
  if (a.doctor) {
    if (a.reader || a.port || !a.out || extname(a.out).toLowerCase() !== '.html') {
      throw new Error('Use --doctor with a new --out HTML file.');
    }
  } else {
    if (a.out || a.metrics || (a.discovery && !a.manifest) || a.isolated ||
        [a.manifest, a.reader, a.cloudflare].filter(Boolean).length !== 1) {
      throw new Error('Choose one live source (--manifest, --reader or --cloudflare) or use --doctor for recorded evidence.');
    }
    if (a.port && (!/^\d{1,5}$/.test(a.port) || Number(a.port) > 65535)) throw new Error('Use a port from 0 to 65535.');
  }
  return a;
}

async function liveSource(args, env, rates) {
  if (args.cloudflare) {
    const accountId = args.cloudflare;
    const inventoryToken = environment(env, 'INVENTORY_TOKEN');
    const analyticsToken = environment(env, 'ANALYTICS_TOKEN');
    const bindings = args.bindings ? () => readPrivateJson(args.bindings) : undefined;
    return {expires: Infinity, start: () => cloudflareMonitor({accountId, inventoryToken, analyticsToken, bindings})};
  }
  const access = await openAccess(args, env);
  const discovery = args.discovery && readDiscovery(await readPrivateJson(args.discovery));
  if (discovery) assertMatchingScope(access.policy, discovery);
  return {expires: access.expires, start: () => monitor(access, {rates, discovery})};
}

export async function viewCommand(argv, env = process.env) {
  if (!argv.length || argv.length === 1 && ['--help', '-h'].includes(argv[0])) return {help};
  const args = options(argv);
  const rates = parseUsageRates(args.rates ? await readPrivateJson(args.rates) : undefined);
  if (args.doctor) {
    const records = Object.fromEntries(await Promise.all(['doctor', 'manifest', 'discovery', 'isolated']
      .filter(name => args[name]).map(async name => [name, await readPrivateJson(args[name])])));
    const metrics = [];
    for (let i = 0; i < (args.metrics?.length ?? 0); i += 8) {
      metrics.push(...await Promise.all(args.metrics.slice(i, i + 8).map(readPrivateJson)));
    }
    const frame = await snapshotFrame({...records, metrics: metrics.length > 1 ? metrics : metrics[0], rates});
    const file = await writePrivateText(args.out, await renderDocument({frame}));
    return {file, mode: 'recorded'};
  }
  const source = await liveSource(args, env, rates);
  let live, service;
  const stop = () => { if (service) void service.close(); };
  try {
    service = await serveView({port: Number(args.port ?? 0), expires: source.expires, frame() {
      live ??= source.start();
      return live.frame();
    }});
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log(JSON.stringify({launchFile: service.file, expiresIn: 'up to 2 minutes'}));
    await service.closed;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await Promise.all([live?.close(), service?.close()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  viewCommand(process.argv.slice(2)).then(result => {
    if (result) console.log(result.help ?? JSON.stringify(result));
  }).catch(error => {
    console.error(error.code ? 'Local view failed (' + error.code + ').' : error.message);
    process.exitCode = 2;
  });
}
