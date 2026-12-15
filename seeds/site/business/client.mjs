import {execFile} from 'node:child_process';
import {isDeepStrictEqual, promisify} from 'node:util';

const run = promisify(execFile);
async function businessCall(env, tool, args) {
  const siteSecrets = ['SESSION_SECRET','INVENTORY_TOKEN','ANALYTICS_TOKEN','SETUP_TOKEN','OWNER_BINDINGS','RESIST_READERS'];
  const pairingEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
    !siteSecrets.includes(key) && !/^(CLOUDFLARE_|CF_|MANAGED_CLOUDFLARE_)/i.test(key)));
  try {
    const command = run('rer', ['business', 'call', tool, ...(args ? ['--args-file', '-'] : []), '--json'],
      {maxBuffer:8 * 1024 * 1024, env:pairingEnv});
    if (args) {
      command.child.stdin.on('error', () => {}); // Process exit supplies the CLI failure.
      command.child.stdin.end(JSON.stringify(args));
    }
    const {stdout} = await command;
    return JSON.parse(stdout);
  } catch {
    throw new Error('The paired rer CLI did not confirm ' + tool + '. Read current Business state before repeating a report.');
  }
}

export async function readPair(env) {
  const [handover, inventory, {profile}] = await Promise.all([
    businessCall(env, 'read_handover'), businessCall(env, 'installations.list'), businessCall(env, 'business.profile.read'),
  ]);
  return {handover, inventory, profile};
}

export async function submitReport(report, env, businessId) {
  const echo = await businessCall(env, 'session.report', report);
  if (echo.session !== report.session || echo.state !== report.state || echo.grant_id !== report.grant_id ||
      !isDeepStrictEqual(echo.tools, report.tools)) {
    throw new Error('The Business report echo differs from the submission. Check the session before reporting again.');
  }
  const {apps} = await businessCall(env, 'installations.list');
  const tool = report.tools[0];
  const matching = apps.filter(row => {
    const installed = row.reported ?? row;
    return installed.address === tool.address && installed.product === tool.product && installed.version === tool.version &&
      installed.agent_check?.answered === true && installed.agent_check.checked_at === tool.checked_at;
  });
  if (matching.length !== 1 || !matching[0].app) {
    throw new Error('The Business accepted the report but the installation readback is unconfirmed.');
  }
  const app = matching[0].app;
  const claim = '/business/' + encodeURIComponent(businessId) + '/apps/' + encodeURIComponent(app).replaceAll('%3A', ':') + '/claim';
  return {state:'registered', app, address:tool.address, checked_at:tool.checked_at, session_state:report.state,
    claim_path:claim, tools_visibility:'Tools lists this address once a finished or stopped session retains it.',
    ...(tool.requested_for && {owner_access:'Opening a private outside choice requires Business to verify its owner origin.'})};
}
