import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtemp, readFile, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {deviceCredentialHandle, saveState} from '@runeditrun/rer/internal/cli/business/state.mjs';
import {fileCredentialStore} from '@runeditrun/rer/internal/cli/business/credential-file.mjs';
import {buildSite} from '../scripts/seeds/site/build.mjs';
import {generations} from '../scripts/seeds/site/release/generations.mjs';
import {bindRelease} from '../scripts/seeds/site/release/runtime.mjs';
import {runActivation} from '../seeds/activation/run.mjs';
import {activationSettings} from '../seeds/activation/runtime.mjs';
import {readGrant} from '../seeds/cli/grant.mjs';
import {keyCommitments, seal} from '../seeds/deploy/custody.mjs';
import {enrollmentFingerprint, policyDigest} from '../seeds/runtime/authority-shape.mjs';
import {managerToken} from '../seeds/runtime/manager-token.mjs';

const accountId = '1'.repeat(32);
const service = 'run-resist-production';
const defender = 'watch-orders';
const script = 'orders';
const ownerEmail = 'owner@example.test';
const host = name => name + '.unit.workers.dev';
const origin = name => 'https://' + host(name);
const uuid = () => crypto.randomUUID();
const provider = () => ({versionId:uuid(), deploymentId:uuid()});

async function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const root = new URL('../migrations/', import.meta.url);
  for (const file of (await readdir(root)).sort()) if (file.endsWith('.sql')) db.exec(await readFile(new URL(file, root), 'utf8'));
  db.prepare("INSERT INTO oa_operators(id,email,display_name,role,status,created_at) VALUES('owner',?,'Owner','owner','active',1)").run(ownerEmail);
  db.exec("INSERT INTO oa_bootstrap VALUES(1,'owner',1)");
  const prepare = (sql, args = []) => ({
    bind:(...values) => prepare(sql, values),
    first:async () => db.prepare(sql).get(...args) ?? null,
    all:async () => ({results:db.prepare(sql).all(...args)}),
    run:async () => db.prepare(sql).run(...args),
  });
  return {db, DB:{prepare, batch:async statements => statements.map(s => s.run())}};
}

async function installation(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'resist-activation-')));
  const original = globalThis.fetch;
  t.after(async () => {globalThis.fetch = original; await rm(root, {recursive:true, force:true});});
  const {db, DB} = await database(t);
  const local = async (name, data) => {
    const path = join(root, name);
    await writeFile(path, JSON.stringify(data), {mode:0o600});
    return path;
  };
  const env = {CLOUDFLARE_ACCOUNT_ID:accountId, CLOUDFLARE_API_TOKEN:uuid(), SESSION_SECRET:uuid(), ADMIN_KEY:uuid(),
    IP_KEY:uuid(), REPAIR_FEED_KEY:uuid(), INVENTORY_TOKEN:uuid(), ANALYTICS_TOKEN:uuid(),
    DEFENDER_INVENTORY_TOKEN:uuid(), DEFENDER_ANALYTICS_TOKEN:uuid()};
  const releases = {[script]:provider(), [service]:provider(), [defender]:provider()};
  const ids = {[script]:'2'.repeat(32), [service]:'3'.repeat(32), [defender]:'4'.repeat(32), unrelated:'5'.repeat(32)};
  const generation = generations.at(-1);
  const {workerPath} = await buildSite(join(root, 'build'));
  const {revision} = generation;
  const site = bindRelease((await import(pathToFileURL(workerPath))).default, {...generation, revision}, true);
  const runtime = {DB, OWNER_EMAIL:ownerEmail, SESSION_SECRET:env.SESSION_SECRET, SITE_ORIGIN:origin(service),
    RER_VERSION:{id:releases[service].versionId}, RER_DEPLOY_SOURCE:'a'.repeat(40), RER_DEPLOY_FINGERPRINT:'b'.repeat(64)};
  const databaseId = uuid(), databaseName = service + '-db';
  const version = {id:runtime.RER_VERSION.id, bindings:[{type:'d1', name:'DB', database_id:databaseId},
    ...['SESSION_SECRET','OWNER_EMAIL'].map(name => ({type:'secret_text', name})),
    ...['SITE_ORIGIN','RER_DEPLOY_SOURCE','RER_DEPLOY_FINGERPRINT'].map(name => ({name, type:'plain_text', text:runtime[name]}))]};
  const owned = {worker:{status:'created'}, d1:{[databaseName]:{status:'created', id:databaseId}}, r2:{}, kv:{}, queues:{}};
  const owner = (worker, project) => ({version:1, kind:'rer-deploy-owner-state', accountId, worker, project,
    component:'app', environment:'production', owned, receipt:{accountId, version:1, worker, origin:origin(worker),
      provider:releases[worker], health:{ok:true, versionId:releases[worker].versionId},
      resources:{d1:[{binding:'DB', id:databaseId}]}, source:{sha:runtime.RER_DEPLOY_SOURCE}, fingerprint:runtime.RER_DEPLOY_FINGERPRINT}});
  const at = Date.now() - 2000;
  const revisionTime = new Date(at).toISOString();
  const app = owner(script, 'company/orders');
  const appReceipt = await local('orders.json', app);
  const target = {script, mode:'observe', hosts:[host(script)], revision:revisionTime,
    deploymentId:releases[script].deploymentId, activeVersion:releases[script].versionId};
  const scope = {version:1, approved:true, accountId, service:defender, adminHost:host(defender)};
  const manifest = {...scope, sourceObservedAt:at, targets:[target]};
  const policy = readGrant(manifest, {approved:true});
  const receipt = seal({schema:2, state:'verified', policy, workerId:ids[defender], uploadedAt:at,
    activeVersion:releases[defender].versionId, deploymentId:releases[defender].deploymentId,
    keyCommitments:keyCommitments(policy, env), schedules:['*/5 * * * *']}, env.ADMIN_KEY);
  const siteGrant = {version:1, approved:true, accountId, service, database:databaseName, origin:origin(service),
    ownerEmail, scopeMode:'bindings', bindings:{accountId, targets:[{script, seed:script, workerId:ids[script]}]}};
  const config = {version:1, approved:true, action:'observe-and-renew', company:'shop', accountId, business:null,
    site:await local('site.json', siteGrant), defender:await local('grant.json', manifest), defenderReceipt:await local('custody.json', receipt),
    standing:await local('standing.json', {...scope, company:'shop', targets:[{script, mode:'observe', hosts:target.hosts,
      project:app.project, environment:app.environment, component:'app', receipt:appReceipt, receiptHost:host(script)}]}),
    dashboard:{type:'rer', environment:'production', workerId:ids[service],
      receipt:await local('production.json', owner(service, 'just-every/run-resist'))}};
  const settings = await local('config.json', config);
  const state = join(root, 'private');
  const writes = [];
  const flags = {};
  const current = new Set();
  const checkGeneration = Date.now() - 1000;
  const validUntil = checkGeneration + 900000;
  const serving = {state:'matched', checkedAt:checkGeneration, enrollmentFingerprint:await enrollmentFingerprint(policy, target),
    activeVersion:target.activeVersion, deploymentId:target.deploymentId};
  const coverage = {script, enrollment:'observe', verification:'matched', metric:'no-row', checkedAt:checkGeneration,
    lastDelivery:{generation:checkGeneration, validUntil, delivered:true, serving}};
  const json = Response.json.bind(Response);
  const success = result => json({success:true, result});
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input), path = url.pathname;
    assert.ok(['error','manual'].includes(init.redirect));
    if (url.origin === origin(service)) return site.fetch(new Request(url, init), runtime, {});
    if (url.origin === origin(defender)) {
      const token = new Headers(init.headers).get('authorization').slice(7);
      if (path.startsWith('/v1/manager/orders/')) {
        const [, purpose, nonce, deadline] = token.split('.');
        const expires = Number(deadline);
        assert.equal(token, await managerToken(env.REPAIR_FEED_KEY, policy, target, purpose, nonce, expires));
        if (path.endsWith('/open')) {
          writes.push('manager');
          if (flags.refuse) return Response.redirect('https://other.invalid/');
          current.add(nonce);
          return json({script, expires});
        }
        if (!current.has(nonce)) return new Response(null, {status:403});
        return json(path.endsWith('/alerts') ? {script, gap:null, events:[], cursor:null} :
          {script, expires, validUntil, checkedAt:checkGeneration, mode:'observe', paused:false});
      }
      assert.equal(token, env.ADMIN_KEY);
      const base = {accountId, service:defender, adminHost:host(defender)};
      if (path === '/v1/status/orders') return json({...base, script, enrollment:target, coverage,
        generation:checkGeneration, validUntil, serving, paused:false, active:[], detector:{dropped:0}});
      assert.equal(path, '/v1/status');
      const read = {state:'received', observedAt:checkGeneration, end:checkGeneration};
      return json({...base, at:checkGeneration, policyDigest:await policyDigest(policy), scripts:[coverage],
        schedule:{lastScheduledAt:flags.unscheduled ? null : checkGeneration},
        cycle:{generation:checkGeneration, state:'completed', completedAt:checkGeneration, expected:1, succeeded:1, failed:0},
        sources:{inventory:read, periodic:read, perimeter:read}});
    }
    assert.equal(url.origin, 'https://api.cloudflare.com');
    const page = result => json({success:true, result, result_info:{count:result.length, total_count:result.length,
      per_page:Number(url.searchParams.get('per_page')), page:1}});
    if (path === '/client/v4/graphql') return json({data:{viewer:{accounts:[{accountTag:accountId,
      settings:{workersInvocationsAdaptive:{enabled:true}, httpRequestsAdaptiveGroups:{enabled:true}},
      httpRequestsAdaptiveGroups:[], latest:[], workersInvocationsAdaptive:[]}]}}});
    if (path === '/client/v4/zones') return page([]);
    const prefix = '/client/v4/accounts/' + accountId;
    assert.ok(path.startsWith(prefix + '/'));
    const route = path.slice(prefix.length);
    if (route === '/d1/database/' + databaseId + '/query') {
      const {sql, params} = JSON.parse(init.body);
      if (!sql.startsWith('SELECT')) writes.push('D1');
      return success([{success:true, results:db.prepare(sql).all(...params)}]);
    }
    assert.equal(init.method, 'GET');
    if (route === '/d1/database/' + databaseId) return success({name:databaseName, uuid:databaseId});
    if (route === '/workers/subdomain') return success({subdomain:'unit'});
    if (route === '/workers/domains') return page([]);
    if (route === '/workers/scripts') return success(Object.keys(ids).map(id => ({id, modified_on:revisionTime})));
    const workers = Object.entries(ids).map(([name, id]) => ({id, name, updated_on:revisionTime, deployed_on:revisionTime,
      references:{domains:[]}, tail_consumers:[], logpush:false, subdomain:{enabled:true, previews_enabled:false, url:origin(name)}}));
    if (route === '/workers/workers') return page(workers);
    if (route === '/workers/workers/' + ids[service] + '/versions/' + version.id) return success(version);
    if (route.startsWith('/workers/workers/')) return success(workers.find(w => route.endsWith(w.id)));
    if (route.endsWith('/routes')) return success([]);
    if (route === '/workers/services/' + service) return success({default_environment:{environment:'production'}});
    if (route === '/workers/scripts/orders/subdomain') return success({enabled:true});
    const name = route.split('/')[3];
    if (route.endsWith('/schedules')) return success({schedules:[{cron:name === defender ? '*/5 * * * *' : '* * * * *'}]});
    if (route.endsWith('/deployments')) return success({deployments:[{id:releases[name].deploymentId,
      versions:[{version_id:releases[name].versionId, percentage:100}]}]});
    throw Error('Unexpected provider request');
  };
  const pass = (...args) => runActivation(['--config',settings,'--state',state,...args], env);
  const tick = async () => {
    const jobs = [];
    site.scheduled({}, runtime, {waitUntil:job => jobs.push(job)});
    for (const job of jobs) await job;
  };
  return {root, local, config, version, siteGrant, runtime, env, state, flags, db, pass, writes, current, tick, releases, ids,
    connected:extra => activationSettings({...runtime, SCOPE_MODE:'bindings', SITE_RELEASE:generation.operation, SITE_REVISION:revision, ...extra})};
}

test('an existing dashboard accepts only fresh reads and renews a lost enrollment without creating another site', async t => {
  t.mock.timers.enable({apis:['Date'], now:Date.now()});
  const f = await installation(t);
  const {pass, flags, writes} = f;
  const saved = f.env.DEFENDER_ANALYTICS_TOKEN;
  delete f.env.DEFENDER_ANALYTICS_TOKEN;
  assert.equal((await pass()).state, 'pending');
  f.env.DEFENDER_ANALYTICS_TOKEN = saved;
  flags.unscheduled = true;
  const waiting = await pass();
  assert.equal(waiting.enrolled, 1, JSON.stringify(waiting));
  assert.equal(waiting.observing, 0);
  assert.deepEqual(writes, []);
  flags.unscheduled = false;
  flags.refuse = true;
  assert.equal((await pass()).state, 'pending');
  assert.deepEqual(writes, ['manager']);
  flags.refuse = false;
  const first = await pass();
  assert.equal(first.observing, 1, JSON.stringify(first));
  assert.equal(first.reporting, false);
  assert.deepEqual(writes, ['manager','manager','D1']);
  assert.equal((await f.connected()).ACCOUNT_ID, accountId);
  const stored = f.db.prepare('SELECT connection FROM resist_activation').get().connection;
  for (const token of Object.values(f.env)) assert.ok(!stored.includes(token));
  assert.equal((await f.connected({RER_VERSION:{id:uuid()}})).ACCOUNT_ID, undefined);
  assert.equal((await f.connected({SESSION_SECRET:uuid()})).ACCOUNT_ID, undefined);
  assert.equal((await f.connected({RESIST_READERS:'conflicting'})).ACCOUNT_ID, undefined);
  await f.tick();
  t.mock.timers.tick(125000);
  await f.tick();
  const observed = await pass();
  assert.equal(observed.state, 'observing', JSON.stringify(observed));
  assert.equal(observed.noRow, 1);
  assert.equal(observed.realTime, 0);
  assert.equal((await pass()).reporting, true);
  assert.deepEqual(writes, ['manager','manager','D1']);
  f.current.clear();
  const renewal = await pass();
  assert.equal(renewal.readersRenewed, true, JSON.stringify(renewal));
  assert.equal(renewal.reporting, false);
  assert.deepEqual(writes.slice(3), ['manager','D1']);
  assert.throws(() => f.db.exec('UPDATE eclipse_collector SET ready=1'));
  const altered = JSON.parse(f.db.prepare('SELECT connection FROM resist_activation').get().connection);
  altered.data = (altered.data[0] === 'a' ? 'b' : 'a') + altered.data.slice(1);
  f.db.prepare('UPDATE resist_activation SET connection=?').run(JSON.stringify(altered));
  assert.equal((await f.connected()).ACCOUNT_ID, undefined);
  assert.equal((await pass()).state, 'pending');
  assert.equal(writes.length, 5);
});

test('foreign credentials, changed serving pins and target replacement cannot authorize writes', async t => {
  const f = await installation(t);
  const {pass, env, writes} = f;
  env.CLOUDFLARE_ACCOUNT_ID = '7'.repeat(32);
  assert.equal((await pass()).state, 'pending');
  env.CLOUDFLARE_ACCOUNT_ID = accountId;
  const original = f.releases[script];
  f.releases[script] = provider();
  assert.equal((await pass()).state, 'pending');
  f.releases[script] = original;
  f.ids[script] = '6'.repeat(32);
  assert.equal((await pass()).state, 'pending');
  assert.deepEqual(writes, []);
});

// Supply only the network edges and an existing installation. The CLI still
// uses the real local paired credential store, Business transport and owner state.
async function pair(t, f) {
  const {root, runtime, db, config, local, version} = f;
  const issuer = 'https://pair.invalid', id = 'installation', business = 'business', executor = 'computer';
  for (const name of ['RER_BUSINESS_CREDENTIAL_DIR','RER_BUSINESS_STATE_DIR']) {
    const saved = process.env[name];
    t.after(() => {if (saved === undefined) delete process.env[name]; else process.env[name] = saved;});
  }
  process.env.RER_BUSINESS_CREDENTIAL_DIR = join(root, 'credentials');
  process.env.RER_BUSINESS_STATE_DIR = join(root, 'pairing');
  const state = {origin:issuer, businessId:business, executorId:executor, credentialVersion:2};
  await saveState(state);
  const device = 'bz_device_' + randomBytes(32).toString('base64url');
  const access = 'bz_task_' + randomBytes(32).toString('base64url');
  await fileCredentialStore(process.env.RER_BUSINESS_CREDENTIAL_DIR).set(deviceCredentialHandle(state), device);
  const keys = {key:await crypto.subtle.exportKey('jwk', (await crypto.subtle.generateKey(
    {name:'ECDSA', namedCurve:'P-256'}, true, ['sign','verify'])).publicKey)};
  const trust = {v:1, issuer, subject:id, audience:runtime.SITE_ORIGIN, keys};
  const vars = {RER_OWNER_CLAIM_ISSUER:issuer, RER_OWNER_CLAIM_INSTALLATION_ID:id, RER_OWNER_CLAIM_APP_ORIGIN:trust.audience,
    RER_OWNER_CLAIM_PUBLIC_KEYS:JSON.stringify(keys), RER_BUSINESS_TRUST:JSON.stringify(trust)};
  Object.assign(runtime, vars);
  version.bindings.push(...Object.entries(vars).map(([name,text]) => ({name, text, type:'plain_text'})));
  const owner = JSON.parse(await readFile(config.dashboard.receipt));
  owner.receipt.config = {vars};
  await local('production.json', owner);
  const revision = runtime.RER_DEPLOY_SOURCE;
  const {version:release} = JSON.parse(await readFile(new URL('../seed.json',import.meta.url)));
  const selection = {listing:'resist', repository:'just-every/run-resist', version:release, source_revision:revision,
    release_signature:{state:'signed', publisher:'just-every', key_id:'test', statement_sha256:'c'.repeat(64), tag:'v' + release, revision}};
  const grant = {id:'grant', state:'approved', executor_id:executor, account_id:accountId, revoked_at:null, permissions:['workers:write','d1:write']};
  const handover = {stopped:false, owner_email:ownerEmail, catalogue:'fresh', wanted:[selection], sessions:[{session:'manager', state:'working'}], grants:[grant]};
  const policy = {seq:1, revision:null, policy:{schema:'rer-agent-policy/1', catalogue:'rer-agent-classes/1',
    rules:[{id:'tools', class:'*', do:'autonomous'}], spend:{none:true}},
    adoptions:[{installation_id:id, state:'adopted', installed:true, adopted_seq:1, behind:false}]};
  const doc = {business, email:ownerEmail, iss:issuer, sub:id, aud:trust.audience};
  db.prepare("INSERT INTO bs_settings(singleton,owner_id,document) VALUES(1,'owner',?)").run(JSON.stringify(doc));
  async function approve() {
    config.business = {id:business, grant:grant.id, policySeq:policy.seq};
    f.env.RER_BUSINESS_GRANT = grant.id;
    await local('config.json', config);
    await local('site.json', {...f.siteGrant, businessId:business});
    db.prepare('INSERT OR REPLACE INTO agent_door_state(id,envelope) VALUES(1,?)').run(JSON.stringify(
      {...doc, paused:false, seq:policy.seq, document:policy.policy, exp:Math.floor(Date.now()/1000) + 900}));
    policy.adoptions[0].adopted_seq = policy.seq;
  }
  const installation = {id, business_id:business, state:{lifecycle:'active', selfHost:{origin:trust.audience, releaseId:'release', verifiedAt:new Date().toISOString()}}};
  const site = {app:'resist', listing:'resist', name:'Resist', product:'Resist', address:trust.audience + '/', installation_id:id};
  const apps = [site, {app:script, listing:script, address:origin(script) + '/', worker_deployment:{service:script, version_id:f.releases[script].versionId}}];
  const tools = {read_handover:handover, 'business.profile.read':{profile:{business_id:business}}, 'installations.list':{apps},
    'installation.status':{installation}, read_policy:policy};
  const provider = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin !== issuer) return provider(input, init);
    assert.equal(init.redirect, 'error');
    for (const secret of Object.values(f.env)) if (secret !== grant.id) assert.ok(!init.body.includes(secret));
    const authorization = new Headers(init.headers).get('authorization');
    if (url.pathname === '/api/business/executors/token') {
      assert.equal(authorization, 'Bearer ' + device);
      return Response.json({access_token:access, token_type:'Bearer',
        audience:issuer + '/api/business/mcp', task_id:null, expires_in:240, expires_at:new Date(Date.now()+240000).toISOString()});
    }
    assert.equal(url.pathname, '/api/business/mcp');
    assert.equal(authorization, 'Bearer ' + access);
    const message = JSON.parse(init.body);
    const response = result => Response.json({jsonrpc:'2.0', id:message.id, result});
    if (message.method === 'initialize') return response({protocolVersion:message.params.protocolVersion});
    if (message.method === 'notifications/initialized') return new Response(null, {status:204});
    const {name, arguments:args} = message.params;
    if (name === 'installation.status') assert.equal(args.installation_id, id);
    if (name === 'session.report') {
      f.writes.push('report');
      if (f.flags.registrationFails) return response({isError:true});
      const tool = args.tools[0];
      Object.assign(site, {version:tool.version, worker_deployment:tool.worker_deployment, agent_check:{answered:true, checked_at:tool.checked_at}});
      return response({structuredContent:args});
    }
    assert.ok(tools[name]);
    return response({structuredContent:tools[name]});
  };
  return {handover, selection, grant, policy, approve, installation, apps, pass:(...args) => f.pass('--business-session','manager',...args)};
}

test('a paired manager rechecks the signed selection, policy, deployed trust and grant before renewal or registration', async t => {
  t.mock.timers.enable({apis:['Date'], now:Date.now()});
  const f = await installation(t);
  const {policy, approve, selection, handover, installation:installed, grant, apps, pass} = await pair(t, f);
  assert.equal((await f.pass()).state, 'pending'); // A paired version cannot be adopted as an independent deployment.
  await approve();
  const binding = f.version.bindings.find(row => row.name === 'RER_OWNER_CLAIM_INSTALLATION_ID');
  for (const [obj, field, wrong] of [[handover,'wanted',[]],[handover,'stopped',true],[handover,'catalogue','stale'],
    [selection,'selection_held',true],[selection.release_signature,'state','unsigned'],[selection.release_signature,'revision','c'.repeat(40)],
    [policy,'policy',null],[policy,'seq',0],[policy.adoptions[0],'behind',true],[policy.policy.rules[0],'do','blocked'],
    [grant,'revoked_at',new Date().toISOString()],[grant,'permissions',['workers:write']],[grant,'executor_id','other'],
    [installed,'business_id','another'],[binding,'text','another'],[apps[1].worker_deployment,'version_id',uuid()]]) {
    const saved = obj[field];
    obj[field] = wrong;
    assert.equal((await pass()).state, 'pending', field);
    assert.deepEqual(f.writes, [], field);
    obj[field] = saved;
  }
  const initial = await pass();
  assert.equal(initial.observing, 1, JSON.stringify(initial));
  assert.deepEqual(f.writes, ['manager','D1']);
  await f.tick();
  t.mock.timers.tick(125000);
  await f.tick();
  f.flags.registrationFails = true;
  const failure = await pass();
  assert.ok(failure.state === 'pending' && failure.reporting, JSON.stringify(failure));
  f.flags.registrationFails = false;
  assert.equal((await pass()).registered, true);
  assert.equal((await pass()).registered, true);
  assert.deepEqual(f.writes, ['manager','D1','report','report']);
  f.db.exec('UPDATE agent_door_state SET local_paused=1');
  assert.equal((await f.connected()).ACCOUNT_ID, undefined);
  f.current.clear();
  assert.equal((await pass()).state, 'pending');
  f.db.exec('UPDATE agent_door_state SET local_paused=0');
  for (const revoked of [{agents:[grant.executor_id],consents:[]},{agents:[],consents:[grant.id]}]) {
    f.db.prepare("UPDATE agent_door_state SET envelope=json_set(envelope,'$.revoked',json(?))").run(JSON.stringify(revoked));
    assert.equal((await f.connected()).ACCOUNT_ID, undefined);
    assert.equal((await pass()).state, 'pending');
    assert.equal(f.writes.length, 4);
  }
  await approve();
  handover.wanted.length = 0;
  assert.equal((await pass()).state, 'pending');
  assert.equal(f.writes.length, 4);
  handover.wanted.push(selection);
  grant.id = 'replacement';
  policy.seq++;
  await approve();
  const renewed = await pass();
  assert.equal(renewed.readersRenewed, true, JSON.stringify(renewed));
  assert.deepEqual(f.writes.slice(4), ['manager','D1']);
  handover.wanted.length = 0;
  apps.length = 0;
  policy.policy = null;
  for (const key of ['ADMIN_KEY','REPAIR_FEED_KEY','INVENTORY_TOKEN','DEFENDER_INVENTORY_TOKEN']) delete f.env[key];
  grant.state = 'revoked';
  assert.equal((await pass('--disconnect')).state, 'pending');
  grant.state = 'approved';
  assert.equal((await pass('--disconnect')).state, 'disconnected');
  assert.equal((await pass('--disconnect')).state, 'disconnected');
  assert.equal((await f.connected()).ACCOUNT_ID, undefined);
  assert.deepEqual(f.writes.slice(6), ['D1']);
});
