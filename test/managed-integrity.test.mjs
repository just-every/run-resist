import assert from 'node:assert/strict';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {buildSite} from '../scripts/seeds/site/build.mjs';
import {generations} from '../scripts/seeds/site/release/generations.mjs';
import {bindRelease} from '../scripts/seeds/site/release/runtime.mjs';
import {connection, identity, managedEnvironment} from '../seeds/managed/scope.mjs';

const require = createRequire(import.meta.url);
const {Miniflare,convertV4MiniflareOptions} = createRequire(require.resolve('wrangler/package.json'))('miniflare');
const {unstable_splitSqlQuery:splitSql} = require('wrangler');

test('a Business owner sees only fresh deployment checks and a stopped installation makes no further reads', async t => {
  const dir = await mkdtemp(join(tmpdir(),'resist-integrity-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const dbHost = new Miniflare(convertV4MiniflareOptions({cf:false,host:'127.0.0.1',modules:true,
    script:'export default {}',d1Databases:{DB:crypto.randomUUID()}}));
  t.after(() => dbHost.dispose());
  const DB = await dbHost.getD1Database('DB');
  const root = new URL('../migrations/',import.meta.url);
  for (const name of (await readdir(root)).sort()) if (name.endsWith('.sql')) {
    const sql = await readFile(new URL(name,root),'utf8');
    await DB.batch(splitSql(sql).map(text => DB.prepare(text)));
  }
  const generation = generations.at(-1);
  const {workerPath} = await buildSite(join(dir,'site'));
  const site = bindRelease((await import(pathToFileURL(workerPath))).default,generation,true);
  const id = crypto.randomUUID(), sub = crypto.randomUUID(), issuer = 'https://business.example';
  const environment = await managedEnvironment(id);
  const origin = 'https://run-resist-' + environment + '.unit.workers.dev';
  const keys = {current:await crypto.subtle.exportKey('jwk',(await crypto.subtle.generateKey(
    {name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])).publicKey)};
  const env = {DB,OWNER_EMAIL:'owner@example.test',SESSION_SECRET:crypto.randomUUID(),SETUP_TOKEN:crypto.randomUUID(),
    SITE_ORIGIN:origin,RER_VERSION:{id:crypto.randomUUID()},RER_DEPLOY_SOURCE:'a'.repeat(40),RER_DEPLOY_FINGERPRINT:'f'.repeat(64),
    RER_OWNER_CLAIM_ISSUER:issuer,RER_OWNER_CLAIM_APP_ORIGIN:origin,RER_OWNER_CLAIM_INSTALLATION_ID:sub,
    RER_OWNER_CLAIM_PUBLIC_KEYS:JSON.stringify(keys),RER_BUSINESS_TRUST:JSON.stringify({v:1,issuer,keys,audience:origin,subject:sub})};
  const get = (path,cookie) => site.fetch(new Request(origin+path,{headers:cookie ? {cookie} : {}}),env);
  const claim = await site.fetch(new Request(origin+'/auth/bootstrap',{method:'POST',headers:{origin,
    'Content-Type':'application/json','cf-connecting-ip':'192.0.2.1'},body:JSON.stringify({token:env.SETUP_TOKEN,displayName:'Owner'})}),env);
  assert.equal(claim.status,303);
  const cookie = claim.headers.get('set-cookie').split(';')[0];
  delete env.SETUP_TOKEN;
  assert.equal((await get('/frame',cookie)).status,204);

  // Existing adoption and pinned deployment from the authenticated manager.
  const now = Date.now(), aud = origin;
  const doc = {business:id,iss:issuer,sub,aud,email:env.OWNER_EMAIL};
  const envelope = JSON.stringify({...doc,seq:1,paused:false,exp:Math.floor(now/1000)+900,
    document:{schema:'rer-agent-policy/1',catalogue:'rer-agent-classes/1',rules:[{id:'tools',class:'*',do:'autonomous'}]}});
  const pins = {versionId:crypto.randomUUID(),sourceSha:'b'.repeat(40),fingerprint:'c'.repeat(64)};
  const target = {seed:'orders',script:'orders-' + environment,...pins};
  const owner = 'business-owner';
  const record = {business:{id,policySeq:1,agent:'manager',grant:'hosting'},targets:[target],epoch:crypto.randomUUID(),
    issued:now,expires:now + 3600000,identity:await identity({...env,SITE_RELEASE:generation.operation,
      SITE_REVISION:generation.revision},{owner_id:owner,envelope})};
  await DB.batch([
    DB.prepare("INSERT INTO bs_settings(singleton,owner_id,document) VALUES(1,?,?)").bind(owner,JSON.stringify(doc)),
    DB.prepare('INSERT INTO agent_door_state(id,envelope) VALUES(1,?)').bind(envelope),
    DB.prepare('INSERT INTO resist_activation VALUES(1,?)').bind(await connection(record)),
  ]);
  const view = async () => (await get('/frame',cookie)).json();
  assert.equal((await view()).status,'waiting');
  const checks = [];
  t.mock.method(globalThis,'fetch',async (url,options) => {
    checks.push({url,method:options.method,redirect:options.redirect,headers:options.headers});
    return Response.json({ok:true,deployment:pins});
  });
  const tick = async () => {
    const jobs = [];
    site.scheduled({},env,{waitUntil:job => jobs.push(job)});
    for (const job of jobs) await job;
  };
  await tick();
  assert.equal((await get('/frame')).status,401);
  const frame = await view();
  assert.equal(frame.status,'current');
  assert.deepEqual(frame.targets,[{seed:target.seed,script:target.script,state:'matched'}]);
  assert.equal((await (await get('/health')).json()).ready,false);
  await DB.prepare('UPDATE bs_settings SET stopped=1').run();
  assert.deepEqual((await view()).targets,[]);
  await DB.prepare('UPDATE eclipse_collector SET tick=0').run();
  await tick();
  await DB.prepare('UPDATE bs_settings SET stopped=0').run();
  await DB.prepare('UPDATE resist_activation SET connection=?').bind(await connection({...record,
    targets:[{...target,script:'orders-' + await managedEnvironment('another-business')}]})).run();
  assert.equal((await view()).status,'inactive');
  await tick();
  assert.deepEqual(checks,[{url:'https://'+target.script+'.unit.workers.dev/health',method:'GET',
    redirect:'manual',headers:{Accept:'application/json'}}]);
});
