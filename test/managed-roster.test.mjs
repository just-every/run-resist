import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {test} from 'node:test';
import {managedProvider} from './helpers/managed-provider.mjs';

let sequence = 0;
async function command(items,session,seeds,args = [],refuse = false) {
  const {argv,exitCode} = process, {log,error} = console;
  const proposal = seeds.length ? seeds.flatMap(seed => ['--target',seed+'='+items[seed].path]) : ['--disconnect'];
  process.argv = ['node','command.mjs','--session',session,'--dashboard',items.resist.path,...proposal,...args];
  let output,failure;
  console.log = result => {output = result;};
  console.error = message => {failure = message;};
  try {
    await import('../seeds/managed/command.mjs?run='+(++sequence));
    assert.equal(process.exitCode ?? 0,refuse ? 1 : 0,failure ?? 'expected refusal');
    if (!refuse) return JSON.parse(output);
    assert.equal(output,undefined);
    assert.ok(failure);
    assert.doesNotMatch(failure,/blotter|uptime|@|[a-f0-9]{32}/);
  } finally {
    process.argv = argv;
    process.exitCode = exitCode;
    console.log = log;
    console.error = error;
  }
}

const apply = review => ['--apply','--if-roster',review.roster.revision];

test('two managers review the full roster before enrollment, replacement, repeat and withdrawal',async t => {
  const {db,items,io} = await managedProvider(t);
  const first = (...args) => command(items,'first',['blotter'],...args);
  const second = (...args) => command(items,'second',['uptime'],...args);
  const disconnect = (...args) => command(items,'second',[],...args);
  const empty = await first(), other = await second();
  assert.equal(empty.roster.state,'empty');
  assert.equal(empty.roster.retired,false);
  assert.equal(empty.roster.sameMembers,false);
  assert.equal(empty.observation.status,'not_enrolled');
  assert.equal(io.writes,0);
  await second(apply(empty),true);
  const installed = await first(apply(empty));
  assert.equal(installed.roster.state,'match');
  assert.equal(installed.roster.sameMembers,true);
  assert.equal(installed.action,'enrolled');
  assert.equal(installed.observation.status,'waiting');
  const repeat = await first(apply(installed));
  assert.equal(repeat.action,'unchanged');
  assert.deepEqual(repeat.roster,installed.roster);
  await first(apply(empty),true);
  await second(apply(other),true);
  await second(['--apply'],true);
  const before = io.samples;
  const review = await second();
  assert.equal(review.roster.state,'different');
  assert.deepEqual(review.observation,{status:'not_enrolled',checkedAt:null,validUntil:null,targets:[]});
  assert.equal(io.samples,before);
  assert.doesNotMatch(JSON.stringify(review),/blotter|@|bz_/);
  assert.equal(io.writes,1);
  const retirement = await disconnect();
  assert.equal(retirement.observation,null);
  assert.equal(retirement.roster.state,'different');
  assert.equal(retirement.roster.sameMembers,false);
  await disconnect(apply(review),true);
  assert.equal(review.roster.sameMembers,false);
  await second(apply(review),true);
  await second([...apply(review),'--prior-member','uptime='+items.uptime.worker],true);
  const replacement = await second([...apply(review),'--prior-member','blotter='+items.blotter.worker]);
  assert.equal(replacement.roster.state,'match');
  await first(apply(installed),true);
  await first(['--apply'],true);
  await disconnect(apply(retirement),true);
  assert.equal(io.writes,2);
  assert.deepEqual((await second()).roster,replacement.roster);
  const cleared = await disconnect(apply(await disconnect()));
  assert.equal(cleared.action,'disconnected');
  assert.equal(cleared.roster.state,'empty');
  assert.equal(cleared.roster.retired,true);
  assert.equal(cleared.observation,null);
  assert.deepEqual((await disconnect()).roster,cleared.roster);
  assert.equal((await first()).roster.retired,true);
  await second(apply(replacement),true);
  await first(apply(empty),true);
  await first(['--apply'],true);
  assert.equal(io.writes,3);
  assert.equal((await first(apply(await first()))).action,'enrolled');
  assert.equal(db.prepare('SELECT count(*) AS n FROM resist_activation').get().n,1);
});

test('a change preserves every prior member unless the approved full record confirms a removal',async t => {
  const {db,items,io,handover} = await managedProvider(t);
  const one = (...args) => command(items,'first',['blotter'],...args);
  const both = (...args) => command(items,'second',['uptime','blotter'],...args);
  assert.equal((await one(['--apply'])).action,'enrolled');
  const add = await both();
  assert.equal(add.roster.sameMembers,false);
  const enlarged = await both(apply(add));
  assert.equal(enlarged.targets,2);
  const remove = await one();
  const saved = ['--prior-member','blotter='+items.blotter.worker,'--prior-member','uptime='+items.uptime.worker];
  await one([...apply(remove),...saved.slice(0,2)],true);
  await one([...apply(remove),...saved.slice(2)],true);
  const prior = () => db.prepare('SELECT connection FROM resist_activation').get().connection;
  const age = hours => {
    const value = JSON.parse(prior());
    value.managed.issued -= hours*3600000;
    value.managed.expires -= hours*3600000;
    db.prepare('UPDATE resist_activation SET connection=?').run(JSON.stringify(value));
  };
  age(24);
  const renewal = await both();
  const renewed = await both(apply(renewal));
  assert.equal(renewed.action,'renewed');
  await both(apply(renewal),true);
  assert.equal((await both(apply(renewed))).action,'unchanged');
  await one([...apply(remove),...saved],true);

  // Change the actual database between authorization and the write itself.
  const planned = [...apply(await one()),...saved];
  const current = prior();
  io.beforeWrite = () => age(1);
  await one(planned,true);
  assert.notEqual(prior(),current);
  assert.equal((await both()).roster.state,'match');
  io.beforeWrite = () => db.exec('UPDATE bs_settings SET stopped=1');
  const beforeStop = prior();
  await one([...apply(await one()),...saved],true);
  assert.equal(prior(),beforeStop);
  io.beforeWrite = null;
  await both([],true);
  db.exec('UPDATE bs_settings SET stopped=0');
  handover.stopped = true;
  await both([],true);
  handover.stopped = false;

  age(37);
  const expired = await both();
  assert.equal(expired.roster.state,'different');
  assert.equal(expired.roster.sameMembers,true);
  assert.equal(expired.observation.status,'not_enrolled');
  await both(['--apply'],true);
  assert.equal((await both(apply(expired))).action,'enrolled');
  const reduced = await one([...apply(await one()),...saved]);
  assert.equal(reduced.targets,1);
  assert.equal((await one(apply(reduced))).action,'unchanged');
  handover.wanted = [];
  db.exec('DELETE FROM agent_door_state');
  assert.equal((await command(items,'first',[],['--apply'])).action,'disconnected');
});

test('a verified new serving version on the same script needs review, without disclosing old pins',async t => {
  const {db,items,io} = await managedProvider(t);
  const run = (...args) => command(items,'first',['blotter'],...args);
  const initial = await run(apply(await run()));
  const {provider,installation,path} = items.blotter;
  const old = provider.versionId;
  provider.versionId = crypto.randomUUID();
  const receipt = JSON.parse(await readFile(path));
  receipt.receipt.provider.versionId = receipt.receipt.health.versionId = provider.versionId;
  await writeFile(path,JSON.stringify(receipt));
  await run([],true); // The paired installation has not verified this serving version yet.
  installation.state.selfHost.observedDeployment.versionId = provider.versionId;
  const preview = await run();
  assert.equal(preview.roster.state,'different');
  assert.equal(preview.roster.sameMembers,true);
  assert.equal(preview.observation.status,'not_enrolled');
  for (const value of [old,provider.versionId,installation.id,installation.business_id,items.blotter.worker,
    installation.state.selfHost.expectedOwnerEmail,process.env.CLOUDFLARE_API_TOKEN]) {
    assert.ok(!JSON.stringify(preview).includes(value));
  }
  await run(apply(initial),true);
  await run(['--apply'],true);
  assert.equal(io.writes,1);
  const updated = await run(apply(preview));
  assert.equal(updated.roster.state,'match');
  assert.equal(updated.observation.status,'waiting');
  assert.equal((await run(apply(updated))).action,'unchanged');
  assert.equal(io.writes,2);
  db.exec("UPDATE bs_settings SET stopped=1");
  const withdraw = () => command(items,'first',[]);
  const retiring = await withdraw();
  io.beforeWrite = () => db.exec('UPDATE bs_settings SET stopped=0');
  await command(items,'first',[],apply(retiring),true);
  assert.equal((await run()).roster.state,'match');
});

test('an opt-out during setup invalidates even the first empty preview',async t => {
  const {items,io} = await managedProvider(t);
  const initial = await command(items,'first',['blotter']);
  const optOut = (...args) => command(items,'second',[],...args);
  const retired = await optOut(apply(await optOut()));
  assert.equal(retired.roster.retired,true);
  await command(items,'first',['blotter'],apply(initial),true);
  assert.equal((await optOut(apply(retired))).action,'unchanged');
  assert.equal(io.writes,1);
});
