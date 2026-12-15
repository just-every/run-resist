// The paired manager and provider HTTP boundary. All queries run against the
// migrated dashboard database. Sibling databases are not exposed to the grant.
import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {deviceCredentialHandle, saveState} from '@runeditrun/rer/internal/cli/business/state.mjs';
import {fileCredentialStore} from '@runeditrun/rer/internal/cli/business/credential-file.mjs';
import {ownerWorkerName} from '@runeditrun/rer/modules/deploy-kit/owner';
import {managedEnvironment} from '../../seeds/managed/scope.mjs';

const issuer = 'https://business.example';
const owner = 'owner@example.test';
const accountId = 'a'.repeat(32);
const fixture = kind => 'bz_' + kind + '_' + randomBytes(32).toString('base64url');

export async function managedProvider(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(),'resist-managed-')));
  const db = new DatabaseSync(':memory:');
  t.after(async () => {db.close(); await rm(dir,{recursive:true,force:true});});
  const root = new URL('../../migrations/',import.meta.url);
  for (const file of (await readdir(root)).sort()) if (file.endsWith('.sql')) db.exec(await readFile(new URL(file,root),'utf8'));
  const id = randomUUID(), environment = await managedEnvironment(id);
  const manager = {origin:issuer,businessId:id,executorId:randomUUID(),credentialVersion:2};
  const grant = {id:randomUUID(),state:'approved',executor_id:manager.executorId,transport:'managed_proxy',account_id:accountId,
    revoked_at:null,permissions:['account:read','workers:write','d1:write']};
  const vars = {RER_BUSINESS_CREDENTIAL_DIR:join(dir,'credentials'),RER_BUSINESS_STATE_DIR:join(dir,'state'),
    RER_MANAGED_CLOUDFLARE_ORIGIN:issuer,CLOUDFLARE_API_BASE_URL:issuer+'/api/business/managed-cloudflare',
    CLOUDFLARE_API_TOKEN:fixture('cf'),RER_BUSINESS_GRANT:grant.id,CLOUDFLARE_ACCOUNT_ID:accountId};
  for (const [name,value] of Object.entries(vars)) {
    const prior = process.env[name];
    t.after(() => {if (prior === undefined) delete process.env[name]; else process.env[name] = prior;});
    process.env[name] = value;
  }
  await saveState(manager);
  await fileCredentialStore(vars.RER_BUSINESS_CREDENTIAL_DIR).set(deviceCredentialHandle(manager),fixture('device'));
  const {version} = JSON.parse(await readFile(new URL('../../seed.json',import.meta.url)));
  const keys = {current:await crypto.subtle.exportKey('jwk',(await crypto.subtle.generateKey(
    {name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])).publicKey)};
  const handover = {stopped:false,owner_email:owner,hosting:'managed',environment,grants:[grant],catalogue:'fresh',
    wanted:[],sessions:['first','second'].map(session => ({session,state:'working'}))};
  const policy = {seq:1,adoptions:[],policy:{schema:'rer-agent-policy/1',catalogue:'rer-agent-classes/1',
    rules:[{id:'tools',class:'*',do:'autonomous'}]}};
  const apps = [], items = {};
  for (const {seed,repository,project} of [
    {seed:'resist',repository:'just-every/run-resist',project:'just-every/run-resist'},
    {seed:'blotter',repository:'just-every/run-blotter',project:'accounting/blotter'},
    {seed:'uptime',repository:'just-every/run-uptime',project:'runeditrun/uptime-monitor'},
  ]) {
    const worker = ownerWorkerName(project,environment), dbName = worker+'-db', database = randomUUID();
    const origin = 'https://'+worker+'.unit.workers.dev', installation = randomUUID();
    const pins = {sourceSha:randomBytes(20).toString('hex'),fingerprint:randomBytes(32).toString('hex'),versionId:randomUUID()};
    const config = {RER_OWNER_CLAIM_ISSUER:issuer,RER_OWNER_CLAIM_PUBLIC_KEYS:JSON.stringify(keys),
      RER_OWNER_CLAIM_INSTALLATION_ID:installation,RER_OWNER_CLAIM_APP_ORIGIN:origin,
      RER_BUSINESS_TRUST:JSON.stringify({v:1,issuer,audience:origin,subject:installation,keys}),
      RER_DEPLOY_SOURCE:pins.sourceSha,RER_DEPLOY_FINGERPRINT:pins.fingerprint,SITE_ORIGIN:origin,SCOPE_MODE:'bindings'};
    const bindings = [...Object.entries(config).map(([name,text]) => ({name,text,type:'plain_text'})),
      {type:'d1',id:database,name:'DB'},{type:'secret_text',name:'SESSION_SECRET'},{type:'secret_text',name:'OWNER_EMAIL'}];
    const provider = {deploymentId:randomUUID(),versionId:pins.versionId,etag:'test-etag'};
    const state = {kind:'rer-deploy-owner-state',version:1,accountId,worker,project,environment,
      owned:{worker:{status:'created'},d1:{[dbName]:{status:'created',id:database}},r2:{},kv:{},queues:{}},
      receipt:{accountId,version:1,worker,origin,config:{vars:config},source:{sha:pins.sourceSha,version},fingerprint:pins.fingerprint,
        resources:{d1:[{binding:'DB',name:dbName,id:database}]},provider,health:{ok:true,versionId:pins.versionId}}};
    const path = join(dir,seed,'.rer','deploy',environment+'.json');
    await mkdir(join(dir,seed,'.git'),{recursive:true});
    await mkdir(join(dir,seed,'.rer','deploy'),{recursive:true});
    await writeFile(path,JSON.stringify(state),{mode:0o600});
    const selfHost = {origin,expectedOwnerEmail:owner,releaseId:randomUUID(),verifiedAt:new Date().toISOString(),observedDeployment:pins};
    apps.push({listing:seed,app:seed,installation_id:installation,version,address:origin+'/'});
    policy.adoptions.push({installation_id:installation,state:'adopted',installed:true,adopted_seq:policy.seq,behind:false});
    handover.wanted.push({listing:seed,repository,version,source_revision:pins.sourceSha,
      release_signature:{state:'signed',publisher:'just-every',key_id:'fixture',statement_sha256:'c'.repeat(64),tag:'v'+version,revision:pins.sourceSha}});
    items[seed] = {worker,path,bindings,dbName,database,provider,
      installation:{id:installation,business_id:id,state:{lifecycle:'active',selfHost}}};
  }
  const {installation,database,dbName} = items.resist;
  const doc = {business:id,iss:issuer,sub:installation.id,aud:installation.state.selfHost.origin,email:owner};
  const envelope = {...doc,seq:policy.seq,paused:false,exp:Math.floor(Date.now()/1000)+900,document:policy.policy};
  db.prepare("INSERT INTO oa_operators(id,email,display_name,role,status,created_at) VALUES('owner',?,'Owner','owner','active',1)").run(owner);
  db.exec("INSERT INTO oa_bootstrap VALUES(1,'owner',1)");
  db.prepare("INSERT INTO bs_settings(singleton,owner_id,document) VALUES(1,'owner',?)").run(JSON.stringify(doc));
  db.prepare('INSERT INTO agent_door_state(id,envelope) VALUES(1,?)').run(JSON.stringify(envelope));
  const tools = {read_handover:handover,read_policy:policy,'business.profile.read':{profile:{business_id:id}},'installations.list':{apps}};
  const io = {writes:0,samples:0};
  t.mock.method(globalThis,'fetch',async (input,init) => {
    const {origin,pathname} = new URL(input);
    assert.equal(origin,issuer);
    assert.equal(init.redirect,'error');
    if (pathname === '/api/business/executors/token') return Response.json({access_token:fixture('task'),token_type:'Bearer',
      audience:issuer+'/api/business/mcp',task_id:null,expires_in:240,expires_at:new Date(Date.now()+240000).toISOString()});
    if (pathname === '/api/business/mcp') {
      const message = JSON.parse(init.body), reply = result => Response.json({jsonrpc:'2.0',id:message.id,result});
      if (message.method === 'initialize') return reply({protocolVersion:message.params.protocolVersion});
      if (message.method === 'notifications/initialized') return new Response(null,{status:204});
      const {name,arguments:args} = message.params;
      const item = Object.values(items).find(x => x.installation.id === args.installation_id);
      if (name === 'installation.status') return reply({structuredContent:{installation:item.installation}});
      assert.ok(tools[name]);
      return reply({structuredContent:tools[name]});
    }
    const prefix = '/api/business/managed-cloudflare/accounts/'+accountId;
    assert.ok(pathname.startsWith(prefix));
    assert.equal(init.headers.Authorization,'Bearer '+vars.CLOUDFLARE_API_TOKEN);
    const route = pathname.slice(prefix.length), ok = result => Response.json({success:true,result,errors:[]});
    if (route === '/d1/database/'+database+'/query') {
      assert.equal(init.method,'POST');
      const {sql,params} = JSON.parse(init.body);
      if (!sql.startsWith('SELECT')) {io.writes++; io.beforeWrite?.();}
      if (sql.includes('eclipse_collector_parts')) io.samples++;
      return ok([{success:true,results:db.prepare(sql).all(...params)}]);
    }
    assert.equal(init.method,'GET');
    if (route === '/d1/database/'+database) return ok({uuid:database,name:dbName});
    if (route === '/workers/subdomain') return ok({subdomain:'unit'});
    const {provider,bindings} = Object.values(items).find(x => route.startsWith('/workers/scripts/'+x.worker+'/'));
    const {deploymentId,versionId,etag} = provider;
    if (route.endsWith('/subdomain')) return ok({enabled:true});
    if (route.endsWith('/settings')) return ok({bindings});
    if (route.endsWith('/schedules')) return ok({schedules:[{cron:'* * * * *'}]});
    if (route.endsWith('/deployments')) return ok({deployments:[{id:deploymentId,versions:[{version_id:versionId,percentage:100}]}]});
    if (route.endsWith('/versions/'+versionId)) return ok({id:versionId,resources:{bindings,script:{etag,handlers:['fetch','scheduled']}}});
    throw Error('Unexpected managed provider request');
  });
  return {db,items,io,handover};
}
