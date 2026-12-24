// A real browser claims the production Worker over HTTPS, as the first owner of
// a new installation does, then signs in again with a private one-use link.
import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {chromium} from '@playwright/test';
import {buildSite} from '../scripts/seeds/site/build.mjs';
import {writeOwnerWorker} from '../scripts/seeds/site/release/build-inputs.mjs';
import {OWNER_SIGNIN_PATH, ownerSigninDigest} from '../vendor/base/modules/operator-auth/owner-signin-grant.mjs';

const require = createRequire(import.meta.url);
const {Miniflare,convertV4MiniflareOptions} = createRequire(require.resolve('wrangler/package.json'))('miniflare');
const {unstable_splitSqlQuery:splitSql} = require('wrangler');
const secret = () => randomBytes(32).toString('base64url');

async function freePort() {
  const server = createServer().listen(0,'127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  const {port} = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function installation(t) {
  const dir = await mkdtemp(join(tmpdir(),'resist-first-owner-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await buildSite(dir);
  await writeOwnerWorker(dir);
  const modules = await Promise.all(['owner.mjs','runtime.mjs','site.mjs'].map(async name =>
    ({type:'ESModule',path:join(dir,name),contents:await readFile(join(dir,name),'utf8')})));
  const port = await freePort(), origin = 'https://127.0.0.1:' + port, setup = secret();
  const runtime = new Miniflare(convertV4MiniflareOptions({
    host:'127.0.0.1',port,https:true,cf:false,modules,modulesRoot:dir,
    compatibilityDate:'2026-09-01',d1Databases:['DB'],versionMetadata:'RER_VERSION',
    bindings:{SITE_ORIGIN:origin,SCOPE_MODE:'bindings',OWNER_EMAIL:'owner@example.test',SESSION_SECRET:secret(),
      SETUP_TOKEN:setup,RER_DEPLOY_SOURCE:'a'.repeat(40),RER_DEPLOY_FINGERPRINT:'b'.repeat(64)},
    outboundService:() => new Response(null,{status:502}),
  }));
  t.after(() => runtime.dispose());
  await runtime.ready;
  const DB = await runtime.getD1Database('DB');
  const root = new URL('../migrations/',import.meta.url);
  for (const name of (await readdir(root)).sort()) if (name.endsWith('.sql')) {
    await DB.batch(splitSql(await readFile(new URL(name,root),'utf8')).map(sql => DB.prepare(sql)));
  }
  return {DB,origin,setup};
}

test('a first owner claims the dashboard in a browser once, and private links work once', async t => {
  const {DB,origin,setup} = await installation(t);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const visit = async () => (await browser.newContext({ignoreHTTPSErrors:true})).newPage();
  const count = async table => (await DB.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
  const frame = async page => (await page.request.get(origin + '/frame')).status();
  const submit = async (page,path,button) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === path),
      button.click(),
    ]);
    await page.waitForLoadState();
    return response.status();
  };

  // Another site holding the code cannot post it here.
  const foreign = await visit();
  await foreign.route('https://elsewhere.example/',route => route.fulfill({contentType:'text/html',
    body:`<form method="post" action="${origin}/auth/bootstrap"><input name="token" value="${setup}"><button>Go</button></form>`}));
  await foreign.goto('https://elsewhere.example/');
  assert.equal(await submit(foreign,'/auth/bootstrap',foreign.getByRole('button')),404);
  assert.equal(await count('oa_bootstrap'),0);

  const owner = await visit();
  await owner.goto(origin + '/signin');
  await owner.getByLabel('Owner setup code').fill(setup);
  assert.equal(await submit(owner,'/auth/bootstrap',owner.getByRole('button',{name:'Claim this installation'})),303);
  assert.equal(owner.url(),origin + '/');
  assert.equal(await frame(owner),204);
  assert.equal(await count('oa_operators'),1);

  // The spent code opens nothing, and the page no longer asks for it.
  const later = await visit();
  await later.goto(origin + '/signin');
  assert.equal(await later.getByLabel('Owner setup code').count(),0);
  const again = await later.request.post(origin + '/auth/bootstrap',{headers:{origin},form:{token:setup,displayName:'Owner'},maxRedirects:0});
  assert.equal(again.status(),409);
  assert.equal(await count('oa_sessions'),1);

  // Business Open and `rer signin` write this one-use grant to the app's database.
  const token = secret(), now = Date.now();
  await DB.prepare(`INSERT INTO oa_owner_signins(id,token_hash,operator_id,operator_version,created_at,expires_at)
    SELECT ?,?,id,version,?,? FROM oa_operators`).bind(randomUUID(),await ownerSigninDigest(token),now,now + 900_000).run();
  const link = `${origin}${OWNER_SIGNIN_PATH}?token=${token}`;
  await later.goto(link);
  assert.equal(await submit(later,OWNER_SIGNIN_PATH,later.getByRole('button',{name:'Confirm'})),303);
  assert.equal(later.url(),origin + '/');
  assert.equal(await frame(later),204);
  const reused = await visit();
  assert.equal((await reused.goto(link)).status(),400);
  assert.equal(await frame(reused),401);
});
