import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readPrivateJson } from '../../cli/private-files.mjs';
import { need, receipt, siteGrant } from '../deploy/grant.mjs';
import { provider } from '../deploy/provider.mjs';
import { verifyVersion } from '../deploy/verify.mjs';
import { OWNER_SIGNIN_PATH, OWNER_SIGNIN_SECONDS, ownerSigninDigest } from './owner-signin-grant.mjs';

const help = 'resist-seeds site signin --manifest PRIVATE_SITE_GRANT --previous CURRENT_PRIVATE_RECEIPT [--open]\nUse --open on macOS to open the confirmation page in your default browser.';

// Initial human access or recovery for independent installs. Business Open
// writes the same Base grant through the owner's connected Cloudflare account.
export async function issueOwnerLink(cf, grant, record) {
  need(['uploaded', 'verified'].includes(record?.state) && record.grantDigest === grant.grantDigest &&
    record.origin === grant.origin && record.service === grant.service && record.database === grant.database &&
    record.databaseId && record.deploymentId, 'Supply the current signed site upload or verification receipt.');
  await cf.database(record.databaseId);
  await verifyVersion(cf, grant, record);
  await cf.serving(record);
  const token = randomBytes(32).toString('base64url');
  const id = randomUUID();
  const now = Date.now();
  const rows = await cf.query(record.databaseId, `INSERT INTO oa_owner_signins
    (id,token_hash,operator_id,operator_version,created_at,expires_at)
    SELECT ?,?,o.id,o.version,?,? FROM oa_bootstrap b JOIN oa_operators o ON o.id=b.claim_id
    JOIN eclipse_site_install i ON i.singleton=b.singleton WHERE b.singleton=1 AND o.email=?
    AND o.role='owner' AND o.status='active' AND i.grant_digest=? AND i.schema_digest=? AND i.writer IS NULL
    RETURNING id`, [id, await ownerSigninDigest(token), String(now), String(now + OWNER_SIGNIN_SECONDS * 1000),
    grant.ownerEmail, grant.grantDigest, record.schemaDigest]);
  need(rows?.length === 1 && rows[0].id === id, 'The recorded installation and active owner did not authorize sign-in.');
  const link = new URL(OWNER_SIGNIN_PATH, grant.origin);
  link.searchParams.set('token', token);
  return link;
}

export async function presentOwnerLink(cf, grant, record, { openBrowser = false } = {}) {
  if (openBrowser) {
    need(process.platform === 'darwin', 'Automatic browser launch requires macOS. Run without --open in your deployment terminal.');
    const link = await issueOwnerLink(cf, grant, record);
    // LaunchServices receives an Apple event. The grant travels on stdin,
    // never through a shell, process argument, launcher output, or local file.
    const script = "ObjC.import('AppKit');\n" +
      'if (!$.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString(' + JSON.stringify(link.href) + '))) throw Error();';
    const child = spawnSync('/usr/bin/osascript', ['-l', 'JavaScript', '-'], {
      input: script, stdio: ['pipe', 'ignore', 'ignore'], timeout: 15000,
    });
    need(child.status === 0, 'The confirmation page could not be opened on this Mac. Run sign-in again.');
    return;
  }
  need(process.stdin.isTTY && process.stdout.isTTY, 'Open sign-in from an interactive deployment terminal to receive the private link.');
  // Keep the credential out of command output, subprocess arguments, and
  // machine-readable deployment receipts. Open the terminal before minting.
  const terminal = await open(process.platform === 'win32' ? 'CONOUT$' : '/dev/tty', 'w');
  try {
    const link = await issueOwnerLink(cf, grant, record);
    await terminal.writeFile('Open this private link within 15 minutes and choose Confirm.\n' + link.href + '\n');
  } finally {
    await terminal.close();
  }
}

export async function runSignin(argv, env = process.env, fetcher = fetch) {
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) { process.stdout.write(help + '\n'); return; }
  const { values, tokens } = parseArgs({ args: argv, tokens: true,
    options: { manifest: { type: 'string' }, previous: { type: 'string' }, open: { type: 'boolean' } } });
  need(values.manifest && values.previous && new Set(tokens.map(token => token.name)).size === tokens.length, help);
  need(values.open || process.stdin.isTTY && process.stdout.isTTY, 'Use --open on macOS or run sign-in in an interactive deployment terminal.');
  need(env.CLOUDFLARE_API_TOKEN && env.SESSION_SECRET?.length >= 32 && env.CLOUDFLARE_API_TOKEN !== env.SESSION_SECRET,
    'Supply the deployment Cloudflare credential and the native SESSION_SECRET through the environment.');
  const grant = siteGrant(await readPrivateJson(values.manifest), true);
  const record = await receipt(values.previous, grant, env.SESSION_SECRET);
  const cf = provider(grant, { CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN }, fetcher);
  await presentOwnerLink(cf, grant, record, { openBrowser: values.open });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runSignin(process.argv.slice(2)).catch(error => {
    console.error(error.code?.startsWith('ERR_PARSE_ARGS') ? help : error.message);
    process.exitCode = 1;
  });
}
