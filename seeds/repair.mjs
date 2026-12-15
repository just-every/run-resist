import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {readPrivateJson, writePrivateText} from './cli/private-files.mjs';
import {repairGrant} from './repair/grant.mjs';
import {corroborated, currentEnrollment, eligibleEvent} from './repair/signal.mjs';
import {ReceiptMismatch, releaseProvider} from './repair/provider.mjs';
import {cloudflareVersionProvider} from './repair/cloudflare-version.mjs';
import {journal} from './repair/journal.mjs';

function defender(grant, token, fetcher) {
  return async path => {
    const response = await fetcher('https://'+grant.adminHost+path, {method:'GET',redirect:'error',
      signal:AbortSignal.timeout(35_000),headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
    if (response.status !== 200) throw Error('Defender read failed (HTTP '+response.status+')');
    return response.json();
  };
}

async function page(read, grant, cursor, wait) {
  const p = await read('/v1/alerts?after='+cursor+'&wait='+wait);
  const integer = x => Number.isSafeInteger(x) && x >= 0;
  if (p.accountId !== grant.accountId || p.service !== grant.service || ![null,'retention','cursor-ahead'].includes(p.gap) ||
      ![p.oldest,p.latest,p.cursor].every(integer) || p.oldest > p.latest || p.cursor > p.latest ||
      !Array.isArray(p.events) || p.events.length > 64 ||
      !p.gap && (p.events.some((e,i) => e.cursor !== cursor+i+1) || p.cursor !== cursor+p.events.length))
    throw Error('Invalid defender feed or cursor');
  return p;
}

async function tick(grant, state, read, provider, wait) {
  const prior = state.read();
  if (prior.state === 'running') {
    let receipt;
    try { receipt = await provider.receipt(prior.run); }
    catch (error) {
      if (!(error instanceof ReceiptMismatch)) throw error;
      receipt = 'verification-unknown';
    }
    if (receipt !== 'running') state.finish(receipt);
    return state.read();
  }
  if (prior.state !== 'watching') return prior;
  const direct = grant.effect === 'cloudflare-version';
  if (direct && Date.now() >= grant.expiresAt) {
    state.stopWatching('grant-expired');
    return state.read();
  }
  const p = await page(read,grant,prior.cursor,wait);
  if (p.gap === 'cursor-ahead') throw Error('Defender cursor reset; reconcile the repair grant');
  if (p.gap || p.events.some(e => Object.hasOwn(e,'missingBefore'))) {
    state.hold(p.latest,'feed-gap','incomplete-feed');
    return state.read();
  }
  for (const event of p.events) {
    if (!eligibleEvent(event,grant,Date.now()) || (direct && event.at < grant.validFrom)) continue;
    try { await provider.preflight(); }
    catch (error) {
      if (!direct) throw error;
      state.stopWatching('preflight-unverified');
      return state.read();
    }
    const status = await read('/v1/status/'+grant.script);
    const authorized = () => {
      const now = Date.now();
      return (!direct || (now >= grant.validFrom && now < grant.expiresAt)) &&
        eligibleEvent(event,grant,now) && corroborated(status,grant,event.id,event.alertId,now);
    };
    if (!authorized()) {
      let reason = 'action-or-alert-unconfirmed';
      if (status.paused === true) reason = 'target-paused';
      else if (!currentEnrollment(status,grant,Date.now())) reason = 'enrollment-stale-or-changed';
      else if (!eligibleEvent(event,grant,Date.now())) reason = 'action-expired';
      else if (direct && Date.now() >= grant.expiresAt) reason = 'grant-expired';
      state.hold(event.cursor,'target-or-signal-changed',reason);
      continue;
    }
    if (!state.claim(event.alertId,event.cursor)) {
      if (state.read().state === 'watching') continue;
      break;
    }
    if (direct && !authorized()) state.withheld();
    else state.sent(await provider.dispatch(event));
    break;
  }
  state.advance(p.cursor);
  return state.read();
}

export async function runRepair(argv, {env=process.env,fetcher=fetch,report=console.log} = {}) {
  const [command,grantFile,stateFile] = argv;
  if (argv.length !== 3 || !['init','once','watch','status','status-token'].includes(command))
    throw Error('Usage: node repair.mjs init|once|watch|status PRIVATE_GRANT_JSON PRIVATE_STATE_SQLITE, or status-token PRIVATE_GRANT_JSON PRIVATE_TOKEN_FILE');
  const grant = repairGrant(await readPrivateJson(grantFile));
  if (command !== 'status' && (typeof env.REPAIR_FEED_KEY !== 'string' || env.REPAIR_FEED_KEY.length < 32))
    throw Error('Provide the defender read-only REPAIR_FEED_KEY');
  if (command === 'status-token') {
    const {deriveStatusToken} = await import('./runtime/authority-operator.mjs');
    const value = await deriveStatusToken(env.REPAIR_FEED_KEY,grant.accountId,grant.service,grant.script);
    await writePrivateText(stateFile,value+'\n');
    return {state:'status-token-written'};
  }
  const direct = grant.effect === 'cloudflare-version';
  const credential = direct ? 'REPAIR_CLOUDFLARE_TOKEN' : 'REPAIR_ACTIONS_TOKEN';
  const token = env[credential];
  if ((['once','watch'].includes(command) || (direct && command === 'init')) &&
      (typeof token !== 'string' || !token.trim() || token === env.REPAIR_FEED_KEY))
    throw Error('Provide a separate release credential in '+credential);
  const provider = direct ? cloudflareVersionProvider(grant,token,fetcher) : releaseProvider(grant,token,fetcher);
  const read = defender(grant,env.REPAIR_FEED_KEY,fetcher);
  if (command === 'init' && direct) {
    const now = Date.now();
    if (now < grant.validFrom || now >= grant.expiresAt) throw Error('Repair grant is outside its authorization window');
    const status = await read('/v1/status/'+grant.script);
    if (!currentEnrollment(status,grant,Date.now())) throw Error('Unconfirmed enrollment for the approved health host');
    await provider.preflight();
    await provider.baseline();
  }
  // Do not replay attacks that predate this specific authorization.
  const initialize = command === 'init' ? {cursor:(await page(read,grant,0,0)).latest} : null;
  const state = await journal(stateFile,grant,initialize,command === 'status');
  try {
    if (initialize || command === 'status') return state.read();
    if (command === 'once') return await tick(grant,state,read,provider,0);
    let previous;
    for (;;) {
      const row = await tick(grant,state,read,provider,25);
      const note = JSON.stringify(row);
      if (previous !== note) report(note);
      previous = note;
      if (!['watching','running'].includes(row.state)) return row;
      if (row.state === 'running') await sleep(5_000);
    }
  } finally { state.close(); }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = await runRepair(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if (['dispatch-unknown','verification-unknown','failed','preflight-unverified','grant-expired','authorization-ended'].includes(result.state)) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
