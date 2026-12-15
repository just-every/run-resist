import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runSiteSetup } from '../seeds/site/setup/command.mjs';

const accountId = 'a'.repeat(32);
const service = 'defender-site';
const revision = '2026-12-15T00:00:00.000Z';
const workers = [
  { name: 'orders', id: 'b'.repeat(32), deployed_on: revision, updated_on: revision },
  { name: 'billing', id: 'c'.repeat(32), deployed_on: revision, updated_on: revision },
  { name: 'unused', id: 'd'.repeat(32), deployed_on: revision, updated_on: revision },
  { name: 'not-deployed', id: 'e'.repeat(32), deployed_on: null, updated_on: revision },
];

function inventory(token) {
  return async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://api.cloudflare.com');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, `Bearer ${token}`);
    const base = `/client/v4/accounts/${accountId}/workers/`;
    if (url.pathname === base + 'subdomain') {
      return Response.json({ success: true, result: { subdomain: 'fixture' } });
    }
    if (url.pathname === base + 'scripts') {
      return Response.json({ success: true, result: workers.filter(worker => worker.deployed_on)
        .map(worker => ({ id: worker.name, modified_on: revision })) });
    }
    const rows = {
      [base + 'workers']: workers,
      [base + 'domains']: [],
      '/client/v4/zones': [],
    }[url.pathname];
    assert.ok(rows, `Unexpected inventory request: ${url.pathname}`);
    const pageSize = Math.max(1, Number(url.searchParams.get('per_page')) || rows.length);
    return Response.json({ success: true, result: rows,
      result_info: { page: 1, per_page: pageSize, total_count: rows.length, count: rows.length } });
  };
}

test('site setup verifies the chosen account Worker and writes only that private binding', async t => {
  const root = await mkdtemp(join(tmpdir(), 'resist-site-setup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const token = 'inventory-fixture';
  const out = join(root, 'site-setup');
  const args = [
    '--account', accountId,
    '--service', service,
    '--database', 'defender-data',
    '--owner-email', 'owner@example.test',
    '--out', out,
    '--business-id', 'paired-business-fixture',
    '--target', 'orders=orders',
  ];
  const result = await runSiteSetup(args, { INVENTORY_TOKEN: token }, inventory(token));
  const draft = JSON.parse(await readFile(result.grant, 'utf8'));
  assert.equal(result.state, 'draft');
  assert.equal(draft.approved, false);
  assert.equal(draft.scopeMode, 'bindings');
  assert.equal(draft.businessId, 'paired-business-fixture');
  assert.deepEqual(draft.bindings.targets, [{ script: 'orders', seed: 'orders', workerId: workers[0].id }]);
  assert.equal((await stat(out)).mode & 0o777, 0o700);
  assert.equal((await stat(result.grant)).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(draft).includes(token));

  await assert.rejects(runSiteSetup(args.filter(value => value !== '--target' && value !== 'orders=orders'),
    { INVENTORY_TOKEN: token }, inventory(token)), /at least one exact owner assignment/);
  await assert.rejects(runSiteSetup([...args.slice(0, -2), '--target', 'not-deployed=orders'],
    { INVENTORY_TOKEN: token }, inventory(token)), /active deployment/);
  assert.equal((await readFile(result.grant, 'utf8')).includes('unused'), false);
});
