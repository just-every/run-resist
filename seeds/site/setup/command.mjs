import { mkdir, rmdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { environment } from '../../cli/discovery.mjs';
import { readIdentity } from '../../cli/grant.mjs';
import { privatePath, writePrivateJson } from '../../cli/private-files.mjs';
import { need, siteGrant } from '../deploy/grant.mjs';
import { readSelection, verifySelection } from './roster.mjs';

const help = `rer setup -- --site --account ID --service NAME --database NAME --owner-email EMAIL
    --out NEW_PRIVATE_DIR [--target WORKER=SEED ...] [--bindings PRIVATE_FILE]
    [--business-id PAIRED_BUSINESS_ID | --operator-account]

Supply exact owner assignments as repeatable --target options or in a private owner bindings file.
--operator-account explicitly includes eligible canonical deployments plus any supplied assignments.
Setup verifies deployed Workers using INVENTORY_TOKEN and writes an unapproved site-grant.json
outside Git. Review the grant before approving any deployment.`;

const string = { type: 'string' };
const options = {
  account: string, service: string, database: string, 'owner-email': string, out: string,
  target: { ...string, multiple: true }, bindings: string, 'business-id': string,
  'operator-account': { type: 'boolean' },
};

export async function runSiteSetup(argv, env = process.env, fetcher = fetch) {
  if (!argv.length || argv.length === 1 && ['--help', '-h'].includes(argv[0])) return { help };
  let values;
  try {
    const parsed = parseArgs({ args: argv, options, tokens: true });
    const singles = parsed.tokens.filter(token => token.name !== 'target').map(token => token.name);
    need(new Set(singles).size === singles.length);
    values = parsed.values;
  } catch { throw new Error('Invalid or repeated site setup option. Use rer setup -- --site -h.'); }

  const identity = readIdentity({ accountId: values.account, service: values.service });
  const { database, out: directory, 'owner-email': ownerEmail, 'business-id': businessId, 'operator-account': operator } = values;
  need(database && directory && ownerEmail, 'Supply --database, --owner-email and --out.');
  need(!operator || businessId === undefined, 'Use bindings scope for a paired Business.');
  const selected = await readSelection(identity.accountId, values.target, values.bindings);
  need(operator || selected.size, 'Supply at least one exact owner assignment, or explicitly select --operator-account.');
  need(!selected.has(identity.service), 'The dedicated site cannot also be a selected owner binding.');
  const out = await privatePath(directory);
  const token = environment(env, 'INVENTORY_TOKEN');
  const verified = await verifySelection(identity, selected, token, fetcher);
  const draft = { version: 1, approved: false, ...identity, database, ownerEmail,
    scopeMode: operator ? 'account' : 'bindings', ...(businessId !== undefined && { businessId }), ...verified };
  const { bindings } = siteGrant(draft, false);

  await mkdir(out, { mode: 0o700 });
  try {
    const grant = await writePrivateJson(join(out, 'site-grant.json'), { ...draft, bindings });
    return { state: 'draft', grant };
  } catch (error) {
    await rmdir(out).catch(() => {});
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  runSiteSetup(process.argv.slice(2)).then(result => console.log(result.help ?? JSON.stringify(result))).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
