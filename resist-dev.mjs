import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readGrant } from './seeds/cli/grant.mjs';
import { packageProject } from './seeds/cli/package.mjs';
import { readPrivateJson } from './seeds/cli/private-files.mjs';
import { lockedWrangler } from './seeds/deploy/wrangler.mjs';

const usage = `Usage: rer dev -- --manifest PRIVATE_GRANT [--port PORT]
       rer dev -- --site PRIVATE_SITE_GRANT [--port PORT]`;

async function serve(directory, configPath, port) {
  const wrangler = lockedWrangler();
  const child = spawn(process.execPath, [
    wrangler, 'dev', '--config', configPath, '--local', '--ip', '127.0.0.1',
    '--port', port, '--inspector-port', '0'
  ], {
    cwd: directory,
    stdio: 'inherit',
    env: {
      HOME: directory, XDG_CONFIG_HOME: directory, XDG_CACHE_HOME: directory, TMPDIR: directory,
      PATH: process.env.PATH, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false'
    }
  });
  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    return await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve(code ?? (128 + constants.signals[signal])));
    });
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      manifest: { type: 'string' },
      site: { type: 'string' },
      port: { type: 'string', default: '8787' },
      help: { type: 'boolean', short: 'h' }
    }
  });
  if (values.help) {
    console.log(usage);
    return 0;
  }
  if (Boolean(values.manifest) === Boolean(values.site) || !/^[1-9][0-9]{0,4}$/.test(values.port) || Number(values.port) > 65535) {
    throw new Error(usage);
  }
  if (values.site) {
    const { startSitePreview } = await import('./seeds/site/preview/runtime.mjs');
    const stop = new AbortController();
    const interrupt = () => stop.abort();
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    let preview;
    try {
      preview = await startSitePreview({ manifest: values.site, port: Number(values.port) });
      if (!stop.signal.aborted) {
        console.log(`Open ${preview.origin}/auth/owner-key/signin`);
        console.log(`Loopback TLS certificate is at ${preview.certificate}.`);
        console.log(`Read the owner key privately from ${preview.ownerKeyFile} and paste it on the sign-in page.`);
        await once(stop.signal, 'abort');
      }
      return 0;
    } finally {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
      await preview?.close();
    }
  }
  const policy = readGrant(await readPrivateJson(values.manifest));
  const directory = await mkdtemp(join(tmpdir(), 'resist-preview-'));
  try {
    const bundle = await packageProject(join(directory, 'worker'), policy);
    await copyFile(new URL('./resist-preview.mjs', import.meta.url), join(bundle, 'preview.mjs'));
    const generated = JSON.parse(await readFile(join(bundle, 'wrangler.json'), 'utf8'));
    const config = {
      name: generated.name,
      main: 'preview.mjs',
      compatibility_date: generated.compatibility_date,
      durable_objects: generated.durable_objects,
      migrations: generated.migrations,
      workers_dev: false,
      preview_urls: false
    };
    const configPath = join(bundle, 'wrangler.local.json');
    await writeFile(configPath, JSON.stringify(config), { mode: 0o600 });
    await writeFile(join(bundle, '.dev.vars'), 'ADMIN_KEY=' + randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
    console.log(`Once Wrangler is ready, open http://127.0.0.1:${values.port}/v1/status`);
    return await serve(directory, configPath, values.port);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
