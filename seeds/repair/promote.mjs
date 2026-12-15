// Install alongside signal.mjs at .github/resist/ in the seed release repository.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {corroborated, uuid} from './signal.mjs';

export async function sourceUpdate(operation, env, event, fetcher=fetch, cwd=process.cwd()) {
  const grant = JSON.parse(env.RESIST_REPAIR_GRANT);
  const {inputs} = event;
  const expectedRef = 'refs/tags/'+grant.tag;
  const sha = x => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
  if (grant.version !== 1 || grant.approved !== true || grant.effect !== 'source' ||
      !sha(grant.commit) || !sha(grant.base) || grant.commit === grant.base ||
      ![grant.tag,grant.branch].every(v => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(v)) ||
      typeof grant.service !== 'string' || !/^[a-z0-9-]+$/.test(grant.service) ||
      !/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(grant.adminHost) || grant.adminHost.split('.')[0] !== grant.service ||
      !/^[a-zA-Z0-9_-]{1,255}$/.test(grant.script) || !/^[a-f0-9]{32}$/.test(grant.accountId) ||
      env.GITHUB_REPOSITORY?.toLowerCase() !== grant.repository || env.GITHUB_REPOSITORY_ID !== String(grant.repositoryId) ||
      env.GITHUB_SHA !== grant.commit || env.GITHUB_REF !== expectedRef || env.GITHUB_RUN_ATTEMPT !== '1' ||
      env.GITHUB_WORKFLOW_REF !== env.GITHUB_REPOSITORY+'/.github/workflows/'+grant.workflowFile+'@'+expectedRef ||
      env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || inputs?.approved_commit !== grant.commit ||
      inputs.expected_base !== grant.base || inputs.target !== grant.script || inputs.expected_revision !== grant.revision ||
      inputs.expected_deployment !== grant.deploymentId || inputs.expected_version !== grant.activeVersion ||
      inputs.release_branch !== grant.branch || !uuid(inputs.action_id) || !uuid(inputs.alert_id))
    throw Error('Release environment does not authorize this operation');
  const git = (...args) => execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  const ref = 'refs/heads/'+grant.branch;
  if (operation === 'verify') {
    if (git('ls-remote','--exit-code','origin',ref) !== grant.commit+'\t'+ref) throw Error('Source readback mismatch');
    return;
  }
  if (operation !== 'apply' || typeof env.REPAIR_STATUS_TOKEN !== 'string' || !/^resist-status-v1\.[a-f0-9]{64}$/.test(env.REPAIR_STATUS_TOKEN))
    throw Error('Missing release operation or read-only feed key');
  git('merge-base','--is-ancestor',grant.base,grant.commit);
  if (git('ls-remote','--exit-code','origin',ref) !== grant.base+'\t'+ref) throw Error('Release branch drifted');
  const read = async path => {
    const response = await fetcher('https://'+grant.adminHost+path,{method:'GET',redirect:'error',
      headers:{Authorization:'Bearer '+env.REPAIR_STATUS_TOKEN},signal:AbortSignal.timeout(8_000)});
    if (response.status !== 200) throw Error('Defender verification failed');
    return response.json();
  };
  const status = await read('/v1/status/'+grant.script);
  if (!corroborated(status,grant,inputs.action_id,inputs.alert_id,Date.now())) throw Error('Repair authority expired or changed');
  // Ancestry above forbids destructive updates. The server-side lease atomically
  // requires the approved old tip even when another publisher races this run.
  const pushed = git('push','--porcelain','--force-with-lease='+ref+':'+grant.base,'origin',grant.commit+':'+ref);
  if (!pushed.split('\n').some(line => line.startsWith(' \t'+grant.commit+':'+ref+'\t')))
    throw Error('Expected a fast-forward release update receipt');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await sourceUpdate(process.argv[2],process.env,JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'))); }
  catch { console.error('Security source update failed; check the approval, live ledger and branch receipt.'); process.exitCode=1; }
}
