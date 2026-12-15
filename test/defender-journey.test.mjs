import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { issueManager, runManager } from '../seeds/cli/manager.mjs';
import { readGrant } from '../seeds/cli/grant.mjs';

const deps = createRequire(createRequire(import.meta.url).resolve('wrangler/package.json'));
const { Log, LogLevel, Miniflare, convertV4MiniflareOptions } = deps('miniflare');
const { build } = deps('esbuild');

const scope = { accountId: 'a'.repeat(32), service: 'defender', adminHost: 'defender.fixture.workers.dev' };

function providerNetwork(accountId, targets) {
  const base = `/client/v4/accounts/${accountId}/workers`;
  const requests = [];
  const deployments = new Map(targets.map(target => [target.script, {
    id: target.deploymentId,
    versions: [{ version_id: target.activeVersion, percentage: 100 }],
  }]));

  return {
    requests,
    async fetch(request) {
      const url = new URL(request.url);
      assert.equal(url.origin, 'https://api.cloudflare.com');
      assert.ok(request.method === 'GET' || request.method === 'POST' && url.pathname.endsWith('/graphql'));
      requests.push({ method: request.method, pathname: url.pathname });
      const success = result => Response.json({ success: true, result });
      const page = result => Response.json({ success: true, result, result_info: {
        count: result.length,
        total_count: result.length,
        page: 1,
        per_page: Number(url.searchParams.get('per_page')),
      } });

      if (url.pathname === base + '/scripts') {
        return success(targets.map(target => ({ id: target.script, modified_on: target.revision })));
      }
      if (url.pathname === base + '/workers') {
        return page(targets.map((target, index) => ({
          id: String(index + 1).repeat(32),
          name: target.script,
          updated_on: target.revision,
          deployed_on: target.revision,
          subdomain: { enabled: true, url: `https://${target.hosts[0]}` },
        })));
      }
      if (url.pathname === base + '/domains' || url.pathname === '/client/v4/zones') return page([]);
      if (url.pathname === base + '/subdomain') return success({ subdomain: 'fixture' });
      if (url.pathname === '/client/v4/graphql') {
        return Response.json({ data: { viewer: { accounts: [{ accountTag: accountId, workersInvocationsAdaptive: [] }] } } });
      }
      const match = url.pathname.match(new RegExp(`^${base}/scripts/([^/]+)/deployments$`));
      assert.ok(match, `Unexpected provider request: ${url.pathname}`);
      const deployment = deployments.get(match[1]);
      assert.ok(deployment, `Unexpected deployment read: ${match[1]}`);
      return success({ deployments: [deployment] });
    },
  };
}

test('an authenticated one-script manager sees its edge hold, while other scopes and expired readers stay closed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'resist-defender-journey-'));
  const targets = ['orders', 'billing'].map(script => ({
    script,
    revision: new Date().toISOString(),
    hosts: [`${script}.fixture.workers.dev`],
    mode: 'enforce',
    activeVersion: crypto.randomUUID(),
    deploymentId: crypto.randomUUID(),
  }));
  const providers = targets.map(target => providerNetwork(scope.accountId, [target]));
  const bundle = await build({
    stdin: {
      contents: `import { makeDefender } from './worker.mjs';
        export { Ledger } from './worker.mjs';
        export default makeDefender(${JSON.stringify({ ...scope, targets })});`,
      resolveDir: fileURLToPath(new URL('../seeds/', import.meta.url)),
    },
    bundle: true,
    format: 'esm',
    write: false,
    external: ['cloudflare:workers'],
  });
  const admin = crypto.randomUUID();
  const issuer = crypto.randomUUID();
  const runtime = new Miniflare(convertV4MiniflareOptions({
    log: new Log(LogLevel.ERROR),
    cf: { colo: 'BNE' },
    workers: [{
      name: scope.service,
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-09-01',
      bindings: {
        ADMIN_KEY: admin,
        REPAIR_FEED_KEY: issuer,
        INVENTORY_TOKEN: 'inventory-fixture',
        ANALYTICS_TOKEN: 'analytics-fixture',
        IP_KEY: crypto.randomUUID(),
      },
      durableObjects: { LEDGER: { className: 'Ledger', useSQLite: true } },
      async outboundService(request) {
        const url = new URL(request.url);
        if (targets.some(target => target.hosts.includes(url.hostname))) return new Response(null, { status: 403 });
        assert.equal(url.hostname, 'api.cloudflare.com');
        if (/\/workers\/(scripts|workers)$/.test(url.pathname)) {
          const replies = await Promise.all(providers.map(async provider => (await provider.fetch(request)).json()));
          const rows = replies.flatMap(({ result }, index) => result.map(row => row.name
            ? { ...row, id: String(index + 1).repeat(32) }
            : row));
          const resultInfo = replies[0].result_info;
          return Response.json({ success: true, result: rows, ...(resultInfo && { result_info: {
            ...resultInfo,
            total_count: rows.length,
            count: rows.length,
          } }) });
        }
        const index = targets.findIndex(target => url.pathname.endsWith(`/scripts/${target.script}/deployments`));
        return providers[Math.max(0, index)].fetch(request);
      },
    }],
  }));
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
    try { await runtime.dispose(); } finally { await rm(root, { recursive: true, force: true }); }
  });

  globalThis.fetch = (input, init) => runtime.dispatchFetch(input, init);
  const manifest = {
    version: 1,
    ...scope,
    sourceObservedAt: Date.now(),
    approved: true,
    targets,
  };
  const policy = readGrant(manifest, { approved: true });
  const api = (path, token, method = 'GET') => runtime.dispatchFetch(`https://${scope.adminHost}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const check = await api('/v1/check', admin, 'POST');
  assert.equal(check.status, 200);
  const checked = await check.json();
  assert.equal(checked.cycle.succeeded, targets.length);
  const current = await api('/v1/status/orders', admin);
  assert.equal((await current.json()).coverage.verification, 'matched');

  const reader = join(root, 'orders-reader');
  await issueManager(policy, manifest, { script: 'orders', out: reader, 'ttl-seconds': '60' }, { REPAIR_FEED_KEY: issuer });
  const token = (await readFile(join(reader, 'reader.key'), 'utf8')).trim();
  assert.equal((await api('/v1/manager/orders/alerts', token)).status, 200);
  assert.equal((await api('/v1/manager/orders/alerts')).status, 401);
  assert.equal((await api('/v1/manager/orders/alerts', issuer)).status, 403);
  assert.equal((await api('/v1/manager/billing/alerts', token)).status, 401);
  assert.equal((await api('/v1/control/orders', token, 'POST')).status, 401);

  async function hit(target, ip) {
    const response = await runtime.dispatchFetch(`https://${target.hosts[0]}/controlled-signal`, {
      method: 'POST',
      headers: { 'cf-connecting-ip': ip },
    });
    return response.status;
  }

  assert.equal(await hit(targets[0], '192.0.2.1'), 403);
  await sleep(1050);
  for (let count = 0; count < 7; count++) assert.equal(await hit(targets[0], '192.0.2.1'), 403);
  assert.equal(await hit(targets[0], '192.0.2.1'), 429);

  const capture = async (command, directory = reader) => {
    const lines = [];
    console.log = (...values) => lines.push(values.join(' '));
    try { await runManager(command, { reader: directory }); }
    finally { console.log = originalLog; }
    return lines.map(line => JSON.parse(line));
  };
  const status = (await capture('manager-status'))[0];
  assert.equal(status.script, 'orders');
  assert.equal(status.mode, 'enforce');
  const page = (await capture('manager-alerts'))[0];
  assert.equal(page.script, 'orders');
  assert.ok(page.events.some(event => event.type === 'action' && event.receipt === 'active'));
  assert.ok(page.events.every(event => Object.keys(event).every(key =>
    ['cursor', 'type', 'at', 'kind', 'source', 'receipt', 'origin', 'outcome'].includes(key))));
  assert.equal(await hit(targets[1], '198.51.100.3'), 403);
  assert.equal((await (await api('/v1/status/orders', admin)).json()).active.length, 1);
  assert.equal((await (await api('/v1/status/billing', admin)).json()).active.length, 0);

  const accountFeed = await api('/v1/alerts', admin);
  const rows = (await accountFeed.json()).events;
  assert.ok(rows.some(event => event.script === 'orders' && event.type === 'action' && event.receipt === 'active'));
  assert.ok(rows.every(event => event.script !== 'billing'));
  assert.ok(providers.flatMap(provider => provider.requests).every(({ method }) => method === 'GET' || method === 'POST'));
  assert.ok(providers.flatMap(provider => provider.requests).every(({ method, pathname }) =>
    method === 'GET' || pathname.endsWith('/graphql')));

  const expiringReader = join(root, 'short-reader');
  await issueManager(policy, manifest, { script: 'orders', out: expiringReader, 'ttl-seconds': '1' }, { REPAIR_FEED_KEY: issuer });
  assert.equal((await capture('manager-status', expiringReader))[0].script, 'orders');
  await sleep(1050);
  await assert.rejects(runManager('manager-status', { reader: expiringReader }), /HTTP 401/);
});
