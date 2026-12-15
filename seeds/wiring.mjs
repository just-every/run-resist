import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readGrant, readIdentity } from './cli/grant.mjs';
import { readPrivateJson } from './cli/private-files.mjs';
import { planRoute, operate } from './wiring/registration.mjs';
import { tailPlan } from './wiring/tail.mjs';

const usage = `node seeds/wiring.mjs plan|apply|readback|detach --grant FILE --host HOST --receipt FILE
node seeds/wiring.mjs tail-plan --grant FILE --script SCRIPT --out FILE
Plan options: --allow-other-routes (disjoint hosts only), --health-path /health|/
Read credentials: INVENTORY_TOKEN, ROUTES_READ_TOKEN, ADMIN_KEY. Route mutations and pending-install rollback require ROUTES_WRITE_TOKEN.`;

export async function runWiring(argv, env = process.env, fetcher = fetch) {
  const [action, ...rest] = argv;
  if (['--help', '-h'].includes(action)) return {usage};
  const commands = ['plan', 'apply', 'readback', 'detach', 'tail-plan'];
  if (!commands.includes(action)) throw new Error(usage);
  const route = action !== 'tail-plan';
  const string = {type: 'string'};
  const options = {grant: string, ...(route ? {host: string, receipt: string} : {script: string, out: string}),
    ...(action === 'plan' && {'allow-other-routes': {type: 'boolean'}, 'health-path': string})};
  const {values, tokens} = parseArgs({args: rest, options, strict: true, tokens: true});
  if (new Set(tokens.map(token => token.name)).size !== tokens.length) throw new Error('Supply each option once.');
  for (const key of route ? ['grant', 'host', 'receipt'] : ['grant', 'script', 'out']) {
    if (!values[key]) throw new Error(usage);
  }
  const manifest = await readPrivateJson(values.grant);
  const attachmentPolicy = () => readGrant(manifest, {approved: true});
  const access = {fetcher, inventory: env.INVENTORY_TOKEN, admin: env.ADMIN_KEY,
    routeRead: env.ROUTES_READ_TOKEN, routeWrite: env.ROUTES_WRITE_TOKEN};
  if (!route) return tailPlan({policy: attachmentPolicy(), script: values.script, file: values.out, access});
  const args = {host: values.host, file: values.receipt, access};
  if (action === 'plan') return planRoute({...args, policy: attachmentPolicy(), options: {
    healthPath: values['health-path'] ?? '/health', allowOtherRoutes: values['allow-other-routes'] === true}});
  return operate({...args, action, identity: readIdentity(manifest), attachmentPolicy});
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runWiring(process.argv.slice(2)), null, 2)); }
  catch (error) {
    // HTTP or parser failures may carry untrusted, sensitive upstream text.
    const known = error instanceof Error && error.constructor === Error && !error.message.includes('\n') &&
      /^[A-Za-z0-9 ().;,'/_:-]{1,170}$/.test(error.message);
    console.error(known ? error.message : 'Wiring refused or unconfirmed. Check the private receipt and scoped permissions.');
    process.exitCode = 1;
  }
}
