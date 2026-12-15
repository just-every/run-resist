import { spawnSync } from 'node:child_process';

const root = new URL('../../', import.meta.url);
const env = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'CI', 'PLAYWRIGHT_BROWSERS_PATH']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
Object.assign(env, { WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' });
for (const [command, args] of [
  [process.execPath, ['scripts/checks/build.mjs']],
  ['pnpm', ['run', 'check:deployment-spec']],
  ['pnpm', ['test']],
]) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
