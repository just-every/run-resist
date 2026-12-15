import {spawn} from 'node:child_process';
import {mkdtemp, open, readFile, rm, unlink} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {basename, dirname, join, sep} from 'node:path';
import {devNull, tmpdir} from 'node:os';

const require = createRequire(new URL('../../package.json', import.meta.url));
const packageRoot = dirname(require.resolve('./package.json'));

export function lockedWrangler() {
  const pkg = require('./package.json');
  const pinned = pkg.dependencies?.wrangler ?? pkg.devDependencies?.wrangler;
  const missing = 'Install the pinned Wrangler dependency from the package lock.';
  if (!/^\d+\.\d+\.\d+$/.test(pinned ?? '')) throw new Error(missing);
  try {
    const manifest = require.resolve('wrangler/package.json');
    const dependency = dirname(manifest);
    const modules = dirname(dependency);
    const virtualStore = join(packageRoot, 'node_modules', '.pnpm') + sep;
    // npm may place this dependency beside resist-seeds in the consuming project.
    // Node also searches NODE_PATH and global paths. Only accept this installation tree.
    const inTree = modules === join(packageRoot, 'node_modules') ||
      (basename(modules) === 'node_modules' &&
        (packageRoot.startsWith(modules + sep) || modules.startsWith(virtualStore)));
    const installed = require(manifest);
    if (!inTree || basename(dependency) !== 'wrangler' || installed.name !== 'wrangler' ||
        installed.version !== pinned) throw new Error(missing);
    // The bin wrapper starts another Node and drops extra secret descriptors.
    const cli = join(dependency, 'wrangler-dist', 'cli.js');
    if (require.resolve(cli) !== cli) throw new Error(missing);
    return cli;
  } catch {
    throw new Error(missing);
  }
}

// Both descriptors refer to an unlinked regular file before any secret bytes are written.
// The read descriptor starts at offset zero on both Linux and macOS.
async function secretInput(directory, secrets) {
  const path = join(directory, 'input');
  const writer = await open(path, 'wx', 0o600);
  let reader;
  try {
    reader = await open(path, 'r');
    await unlink(path);
    await writer.writeFile(JSON.stringify(secrets));
    return reader;
  } catch (error) {
    await reader?.close();
    throw error;
  } finally {
    await writer.close();
  }
}

export async function runWrangler(project, policy, access, expectedTag) {
  const cli = lockedWrangler();
  const dir = await mkdtemp(join(tmpdir(), 'resist-wrangler-'));
  let input;
  try {
    const output = join(dir, 'result.jsonl');
    const env = {
      HOME: dir, XDG_CONFIG_HOME: dir, XDG_CACHE_HOME: dir, TMPDIR: dir,
      CI: 'true', PATH: dirname(process.execPath), NO_COLOR: '1',
      WRANGLER_WRITE_LOGS: 'false', WRANGLER_SEND_METRICS: 'false',
      WRANGLER_OUTPUT_FILE_PATH: output,
      ...(expectedTag && {WRANGLER_CI_MATCH_TAG: expectedTag}),
      ...(access && {CLOUDFLARE_API_TOKEN: access.deploy, CLOUDFLARE_ACCOUNT_ID: policy.accountId})
    };
    const args = [cli, 'deploy', '--config', join(project, 'wrangler.json'), '--env-file', devNull];
    if (expectedTag) args.push('--strict');
    if (access) {
      input = await secretInput(dir, access.secrets);
      args.push('--secrets-file', '/dev/fd/3');
    } else {
      args.push('--dry-run', '--outdir', join(project, 'dry-run'));
    }
    const code = await new Promise((resolve, reject) => {
      const proc = spawn(process.execPath, args, {cwd: project, env,
        stdio: ['ignore', 'ignore', 'ignore', ...(input ? [input.fd] : [])],
        timeout: 300_000, killSignal: 'SIGKILL'});
      let interrupted = false;
      const stop = () => { interrupted = true; proc.kill('SIGTERM'); };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      proc.once('error', reject);
      proc.once('close', code => {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        resolve(interrupted ? null : code);
      });
    });
    if (code !== 0) throw new Error('Wrangler did not complete.');
    const rows = (await readFile(output, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    const reports = rows.filter(row => row.type === 'deploy' && row.version === 1);
    if (reports.length !== 1 || reports[0].worker_name !== policy.service ||
        reports[0].worker_name_overridden !== false || (access ? !isVersion(reports[0].version_id) :
          reports[0].version_id !== null || !(reports[0].bundle_size?.raw_bytes > 0))) throw new Error();
    return {version: reports[0].version_id, bytes: reports[0].bundle_size?.raw_bytes};
  } catch {
    throw new Error(access ? 'Wrangler publication was not confirmed. Inspect the attempt and Cloudflare history before another write.' :
      'The pinned Wrangler dry run failed to produce a bundle.');
  } finally {
    await input?.close();
    await rm(dir, {force: true, recursive: true});
  }
}

export const isVersion = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
