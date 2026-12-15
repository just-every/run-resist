export class ReceiptMismatch extends Error {}
function check(ok) { if (!ok) throw new ReceiptMismatch('GitHub release identity or receipt mismatch'); }

export function releaseProvider(grant, token, fetcher) {
  const root = 'https://api.github.com/repos/' + grant.repository;
  const workflow = '/actions/workflows/' + grant.workflowId;
  const request = async (path, {method='GET', body, optional=false} = {}) => {
    const response = await fetcher(root + path, {method, redirect:'error', signal:AbortSignal.timeout(15_000),
      headers:{Authorization:'Bearer ' + token,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2026-03-10','User-Agent':'resist-seed-repair','Content-Type':'application/json'},
      ...(body ? {body:JSON.stringify(body)} : {})});
    if (optional && response.status === 404) return null;
    if (response.status !== 200) throw Error('GitHub release request failed (HTTP ' + response.status + ')');
    return response.json();
  };
  return {
    async preflight() {
      const [repo,release,tag,shadow,base,wf] = await Promise.all([request(''),request('/releases/tags/'+grant.tag),
        request('/git/ref/tags/'+grant.tag),request('/git/ref/heads/'+grant.tag,{optional:true}),
        request('/git/ref/heads/'+grant.branch),request(workflow)]);
      check(repo.id === grant.repositoryId && repo.full_name?.toLowerCase() === grant.repository &&
        release.tag_name === grant.tag && release.draft === false && release.immutable === true &&
        tag.ref === 'refs/tags/'+grant.tag && tag.object?.type === 'commit' && tag.object.sha === grant.commit && !shadow &&
        base.ref === 'refs/heads/'+grant.branch && base.object?.type === 'commit' && base.object.sha === grant.base &&
        wf.id === grant.workflowId && wf.path === '.github/workflows/'+grant.workflowFile && wf.state === 'active');
    },
    async dispatch(event) {
      const response = await request(workflow+'/dispatches',{method:'POST',body:{ref:grant.tag,inputs:{
        target:grant.script, expected_revision:grant.revision, expected_deployment:grant.deploymentId,
        expected_version:grant.activeVersion, action_id:event.id, alert_id:event.alertId,
        expected_base:grant.base, approved_commit:grant.commit, release_branch:grant.branch}}});
      check(Number.isSafeInteger(response.workflow_run_id) && response.workflow_run_id > 0 &&
        response.run_url === root+'/actions/runs/'+response.workflow_run_id);
      return response.workflow_run_id;
    },
    async receipt(id) {
      const path = '/actions/runs/'+id;
      const run = await request(path);
      const file = '.github/workflows/'+grant.workflowFile;
      check(run.id === id && run.workflow_id === grant.workflowId && run.repository?.id === grant.repositoryId &&
        run.head_repository?.id === grant.repositoryId && run.head_sha === grant.commit &&
        run.head_branch === grant.tag && run.event === 'workflow_dispatch' && run.run_attempt === 1 &&
        [file,file+'@'+grant.tag,file+'@refs/tags/'+grant.tag].includes(run.path));
      if (run.status !== 'completed') {
        check(['requested','queued','pending','waiting','in_progress'].includes(run.status));
        return 'running';
      }
      if (run.conclusion !== 'success') return 'failed';
      const jobs = await request(path+'/attempts/1/jobs?per_page=100');
      check(Array.isArray(jobs.jobs) && jobs.jobs.length === jobs.total_count && jobs.total_count <= 100);
      const match = jobs.jobs.filter(job => job.name === 'Security update' && job.run_id === id &&
        job.conclusion === 'success' && job.steps?.some(s => s.name === 'Verify security update' && s.conclusion === 'success'));
      check(match.length === 1);
      if (grant.effect === 'source') {
        const head = await request('/git/ref/heads/'+grant.branch);
        check(head.ref === 'refs/heads/'+grant.branch && head.object?.type === 'commit' && head.object.sha === grant.commit);
      }
      return grant.effect === 'source' ? 'source-verified' : 'workflow-verified-deployment';
    }
  };
}
