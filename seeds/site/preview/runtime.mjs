import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { buildSite } from '../../../scripts/seeds/site/build.mjs';
import { readPrivateJson } from '../../cli/private-files.mjs';
import { lockedWrangler } from '../../deploy/wrangler.mjs';
import { bindingSecrets } from '../collector/bindings.mjs';
import { siteGrant } from '../deploy/grant.mjs';
import { cron } from '../deploy/provider.mjs';
import { compatibility } from '../deploy/verify.mjs';
import { prepareOwner } from './owner.mjs';
import { readCredentials, reader } from './reader.mjs';

const host = '127.0.0.1';
const token = () => randomBytes(32).toString('base64url');
const run = promisify(execFile);

async function certificateFiles(directory) {
  const certificate = join(directory, 'loopback.pem');
  const privateKey = join(directory, 'loopback-key.pem');
  try {
    await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-batch',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', privateKey, '-out', certificate],
    { env: { PATH: process.env.PATH }, timeout: 10_000 });
  } catch {
    throw new Error('Could not create the local TLS certificate. Install OpenSSL with subject alternative name support.');
  }
  const [httpsCert, httpsKey] = await Promise.all([certificate, privateKey].map(path => readFile(path, 'utf8')));
  await rm(privateKey);
  return { certificate, httpsCert, httpsKey };
}

function schedule(worker, signal) {
  const minute = 60_000;
  function arm() {
    const now = Date.now();
    const delay = minute - now % minute;
    return setTimeout(async () => {
      timer = arm();
      try {
        const result = await worker.scheduled({ cron, scheduledTime: now + delay });
        if (result.outcome !== 'ok') throw new Error();
      } catch {
        if (!signal.aborted) console.error('The local Resist scheduled event did not complete.');
      }
    }, delay);
  }
  let timer = arm();
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
}

export async function startSitePreview({ manifest, port, env = process.env, fetcher = fetch }) {
  const grant = siteGrant(await readPrivateJson(manifest), false);
  const credentials = readCredentials(env);
  const { accountId, ownerEmail, scopeMode, bindings } = grant;
  const origin = new URL(`https://${host}:${port}`).origin;
  const directory = await mkdtemp(join(tmpdir(), 'resist-eclipse-dev-'));
  // Miniflare's signal handler calls process.exit before async cleanup resumes.
  const removeWorkspace = () => rmSync(directory, { recursive: true, force: true });
  process.once('exit', removeWorkspace);
  const stop = new AbortController();
  let runtime;
  const close = async () => {
    stop.abort();
    try {
      await runtime?.dispose();
    } finally {
      await rm(directory, { recursive: true, force: true });
      process.off('exit', removeWorkspace);
    }
  };

  try {
    const require = createRequire(lockedWrangler());
    const { unstable_splitSqlQuery } = require('wrangler');
    const { Miniflare, NoOpLog, convertV4MiniflareOptions } = require('miniflare');
    const { certificate, httpsCert, httpsKey } = await certificateFiles(directory);
    const build = await buildSite(join(directory, 'worker'));
    const [script, schema] = await Promise.all([build.workerPath, build.schemaPath].map(path => readFile(path, 'utf8')));
    const release = randomUUID();
    const setup = token();
    runtime = new Miniflare(convertV4MiniflareOptions({
      host, port, https: true, httpsCert, httpsKey, cf: false, modules: true, script,
      log: new NoOpLog(), handleStructuredLogs() {},
      compatibilityDate: compatibility, d1Databases: ['DB'],
      bindings: {
        SITE_ORIGIN: origin, SITE_REVISION: build.revision, SITE_RELEASE: release, SCOPE_MODE: scopeMode,
        OWNER_EMAIL: ownerEmail, SESSION_SECRET: token(), SETUP_TOKEN: setup,
        ACCOUNT_ID: accountId, ...credentials, ...bindingSecrets(bindings),
      },
      unsafeRuntimeEnv: Object.fromEntries([...Object.keys(credentials), 'CLOUDFLARE_API_TOKEN',
        'CLOUDFLARE_API_KEY', 'CF_API_TOKEN', 'CF_API_KEY', 'SESSION_SECRET', 'RESIST_READERS'].map(name => [name, ''])),
      outboundService: reader({ accountId, ...credentials }, fetcher, stop.signal),
    }));
    if ((await runtime.ready).origin !== origin) throw new Error('The HTTPS listener did not bind at the requested origin.');
    const db = await runtime.getD1Database('DB');
    await db.batch(unstable_splitSqlQuery(schema).map(sql => db.prepare(sql)));
    await db.prepare('INSERT INTO eclipse_collector_release(singleton,operation,revision) VALUES(1,?,?)')
      .bind(release, build.revision).run();
    const worker = await runtime.getWorker();
    const ownerKeyFile = join(directory, 'owner-key');
    await writeFile(ownerKeyFile, (await prepareOwner(worker, origin, setup)) + '\n', { flag: 'wx', mode: 0o600 });
    schedule(worker, stop.signal);
    return { origin, certificate, ownerKeyFile, close };
  } catch {
    await close();
    throw new Error('The private HTTPS Resist preview could not start. Check OpenSSL, the locked dependencies and the loopback port.');
  }
}
