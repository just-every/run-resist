import {managedRuntime, pinned} from '../../managed/scope.mjs';
import {cadence, inventoryLease, releaseIdentity} from './authority.mjs';
import {claim, publish, storedFrame} from './store.mjs';

const source = 'deployment-integrity';
const states = new Set(['matched','changed','unavailable','unverified']);

async function boundedBody(response) {
  if (!response.body) return;
  const reader = response.body.getReader(), data = new Uint8Array(65536);
  let size = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data.subarray(0,size)));
      if (size + value.length > data.length) return;
      data.set(value,size);
      size += value.length;
    }
  } finally { await reader.cancel().catch(() => {}); }
}

async function check(target, account, request) {
  const url = 'https://' + target.script + '.' + account + '.workers.dev/health';
  try {
    const response = await request(url,{method:'GET',redirect:'manual',cache:'no-store',
      headers:{Accept:'application/json'},signal:AbortSignal.timeout(5000)});
    if (response.redirected || response.status !== 200) {
      await response.body?.cancel();
      return response.redirected || response.status >= 300 && response.status < 400 ? 'unverified' : 'unavailable';
    }
    const body = await boundedBody(response).catch(() => null);
    if (body?.ok === false) return 'unavailable';
    if (body?.ok !== true || !body.deployment || !pinned(body.deployment)) return 'unverified';
    return ['versionId','sourceSha','fingerprint'].every(key => body.deployment[key] === target[key]) ? 'matched' : 'changed';
  } catch { return 'unavailable'; }
}

export async function collectIntegrity(env, request) {
  const read = env[managedRuntime].read;
  const scope = await read(), release = releaseIdentity(env);
  if (!scope || !release) return;
  const ticket = crypto.randomUUID(), now = Date.now();
  if (!await claim(env.DB,scope.authority,release,Math.floor(now/cadence),ticket)) return;
  const results = [];
  for (let i = 0; i < scope.targets.length; i += 4) {
    if (Date.now() >= scope.until || !(await read())) return;
    results.push(...await Promise.all(scope.targets.slice(i,i+4).map(t => check(t,scope.account,request))));
  }
  if (Date.now() >= scope.until || !(await read())) return;
  // Only states are retained. No response body, customer data or traffic readiness.
  await publish(env.DB,ticket,{source,asOf:Date.now(),origins:{inventoryAt:now},results},false);
}

export async function readIntegrity(env) {
  const read = env[managedRuntime].read;
  const scope = await read(), release = releaseIdentity(env);
  const empty = (status,validUntil = null) =>
    ({source,status,checkedAt:null,servedAt:Date.now(),validUntil,targets:[]});
  if (!scope || !release) return empty('inactive');
  const reading = await storedFrame(env.DB,scope.authority,release,Date.now()-inventoryLease);
  if (!reading) return empty('waiting',scope.until);
  const {frame,checkedAt} = reading;
  const current = await read(), servedAt = Date.now();
  if (!current || current.until <= servedAt) return empty('inactive');
  const validUntil = Math.min(frame?.origins?.inventoryAt + inventoryLease,current.until);
  if (frame?.source !== source || !Number.isSafeInteger(checkedAt) || checkedAt !== frame.asOf ||
      checkedAt > servedAt || !(frame.origins?.inventoryAt <= checkedAt && validUntil > servedAt) ||
      frame.results?.length !== scope.targets.length || !frame.results.every(state => states.has(state)))
    return empty('stale',current.until);
  const targets = scope.targets.map(({script,seed},i) => ({script,seed,state:frame.results[i]}));
  return {source,status:'current',checkedAt,servedAt,validUntil,targets};
}
