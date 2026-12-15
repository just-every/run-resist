import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { privatePath } from './private-files.mjs';

const runtime = fileURLToPath(new URL('../', import.meta.url));
const modules = [
  'worker.mjs', 'ledger.mjs', 'engine.mjs', 'edge.mjs', 'model.mjs', 'tail.mjs',
  'inventory.mjs', 'metrics.mjs', 'alerts.mjs', 'alerts', 'edge', 'engine',
  'inventory', 'metrics', 'model', 'runtime'
];
const requiredSecrets = ['IP_KEY', 'ADMIN_KEY', 'INVENTORY_TOKEN', 'ANALYTICS_TOKEN'];

const entry = `import { makeDefender } from './runtime/worker.mjs';
import policy from './policy.mjs';

export { Ledger, SeedIngress } from './runtime/worker.mjs';
export default makeDefender(policy);
`;

const instructions = `# Resist defender Worker

This directory contains the standalone Worker and the exact approved account,
service and target scope. Keep it private. Wrangler expects a separately held
deployment credential for this account and the following Worker secrets.

- IP_KEY and ADMIN_KEY are independent, high-entropy values.
- INVENTORY_TOKEN and ANALYTICS_TOKEN are account-scoped readers.

An optional independent REPAIR_FEED_KEY grants only the alert feed and
per-script status. It cannot change operator controls.

Verify the build with \`wrangler deploy --dry-run --config wrangler.json\`.
For an authorized first deploy, Wrangler can upload secrets from a private
file using \`--secrets-file\`. The generated config contains secret names only.
The workers.dev host serves bearer-authenticated operator endpoints. Custom
routes, seed service bindings, and Tail producers require separate registration.
`;

export async function packageProject(output, policy) {
  const path = await privatePath(output);
  const config = {
    name: policy.service,
    account_id: policy.accountId,
    main: 'index.mjs',
    compatibility_date: '2026-09-07',
    workers_dev: true,
    preview_urls: false,
    triggers: { crons: ['*/5 * * * *'] },
    durable_objects: { bindings: [{ name: 'LEDGER', class_name: 'Ledger' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['Ledger'] }],
    ai: { binding: 'AI' },
    logpush: false,
    observability: {
      enabled: true,
      logs: { enabled: true, invocation_logs: false },
      traces: { enabled: false }
    },
    secrets: { required: requiredSecrets }
  };
  const write = (name, value) => writeFile(join(path, name), value, { flag: 'wx', mode: 0o600 });
  await mkdir(path, { mode: 0o700 });
  try {
    const dest = join(path, 'runtime');
    await mkdir(dest, { mode: 0o700 });
    const tasks = modules.map(name => cp(join(runtime, name), join(dest, name), {
      recursive: true,
      filter: name => !name.endsWith('.test.mjs')
    }));
    tasks.push(
      write('index.mjs', entry),
      write('policy.mjs', `export default ${JSON.stringify(policy, null, 2)};\n`),
      write('README.md', instructions)
    );
    const failed = (await Promise.allSettled(tasks)).find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    await write('wrangler.json', `${JSON.stringify(config, null, 2)}\n`);
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
  return path;
}
