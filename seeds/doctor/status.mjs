import { enrollmentFingerprint } from '../runtime/authority-shape.mjs';
import { runOperator } from '../cli/operators.mjs';

const concurrency = 6;
const targetWindow = 60_000;

async function read(command, policy, env, options) {
  try {
    return {body: await runOperator(command, policy, {adminHost: policy.adminHost, ...options}, env)};
  } catch (error) {
    const message = error?.message;
    if (message === 'The operator response belongs to another defender identity.' ||
        message === 'The operator response belongs to another target.') return {problem: 'identity-mismatch'};
    const http = /^The defender operator request failed \(HTTP (\d{3})\)\.$/.exec(message)?.[1];
    if (http === '404' && command === 'target') return {problem: 'target-not-found'};
    if (http === '401' || http === '403') return {problem: 'access-denied'};
    if (http === '429') return {problem: 'request-throttled'};
    return {problem: 'status-unavailable'};
  }
}

export async function readStatus(policy, env, targets, limit, statusReader) {
  const requests = {limit, account: 0, targets: 0};
  let account = null;
  if (!statusReader) {
    requests.account++;
    account = await read('status', policy, env);
    if (account.body && account.body.adminHost !== policy.adminHost) account = {problem: 'identity-mismatch'};
    if (!account.body) return {account, requests, status: new Map()};
  }

  const status = new Map();
  const ordered = [...targets.filter(target => target.mode === 'enforce'), ...targets.filter(target => target.mode !== 'enforce')];
  const deadline = Date.now() + targetWindow;
  let next = 0;
  let throttled = false;
  async function worker() {
    while (next < ordered.length) {
      const target = ordered[next++];
      const {script} = target;
      const problem = throttled ? 'request-throttled' : Date.now() >= deadline ? 'request-deadline' :
        requests.account + requests.targets >= limit ? 'request-budget-exhausted' : null;
      if (problem) {
        status.set(script, {problem});
        continue;
      }
      requests.targets++;
      const result = await read('target', policy, env, {script, statusReader});
      if (result.body) result.expectedEnrollment = await enrollmentFingerprint(policy, target);
      status.set(script, result);
      throttled ||= result.problem === 'request-throttled';
    }
  }
  await Promise.all(Array.from({length: Math.min(concurrency, ordered.length)}, worker));
  return {account, requests, status};
}
