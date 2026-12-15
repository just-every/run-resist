import {assertScript, readScope, validHost} from '../cli/grant.mjs';

import {validDeploymentPins} from '../runtime/authority-shape.mjs';

const common = ['version','approved','accountId','service','adminHost','script','revision','activeVersion','deploymentId'];
const github = [...common,'repository',
  'repositoryId','workflowId','workflowFile','tag','commit','base','branch','effect'];
const cloudflare = [...common,'effect','preparedVersion','tested','exclusiveWriter','healthHost','validFrom','expiresAt'];
const sha = /^[a-f0-9]{40}$/;
const ref = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/;

export function repairGrant(input) {
  const direct = input?.effect === 'cloudflare-version';
  const required = direct ? cloudflare : github;
  if (!input || Object.keys(input).length !== required.length || !required.every(k => Object.hasOwn(input,k)) ||
      input.version !== 1 || input.approved !== true) throw Error('Expected an explicitly approved repair grant');
  readScope(input);
  assertScript(input.script);
  if (!validDeploymentPins(input) || input.script === input.service || typeof input.revision !== 'string' || input.revision.length > 64 ||
      !Number.isFinite(Date.parse(input.revision))) throw Error('Invalid repair target');
  if (direct) {
    if (!validDeploymentPins({deploymentId:input.deploymentId,activeVersion:input.preparedVersion}) ||
        input.activeVersion === input.preparedVersion || input.tested !== true || input.exclusiveWriter !== true ||
        !validHost(input.healthHost) || !/[a-z]$/.test(input.healthHost) || input.healthHost === input.adminHost ||
        ![input.validFrom,input.expiresAt].every(t => Number.isSafeInteger(t) && t > 0) ||
        input.expiresAt <= input.validFrom) throw Error('Invalid prepared Cloudflare version grant');
  } else if (typeof input.repository !== 'string' || !/^[a-z0-9-]+\/[a-z0-9][a-z0-9_.-]*$/.test(input.repository) ||
      ![input.workflowId,input.repositoryId].every(n => Number.isSafeInteger(n) && n > 0) ||
      typeof input.workflowFile !== 'string' || !/^[a-zA-Z0-9_-]{1,100}\.ya?ml$/.test(input.workflowFile) ||
      ![input.tag,input.branch].every(v => typeof v === 'string' && ref.test(v)) ||
      input.tag === input.branch || ![input.commit,input.base].every(v => typeof v === 'string' && sha.test(v)) ||
      input.commit === input.base || !['source','deployment'].includes(input.effect)) throw Error('Invalid repair grant');
  return Object.fromEntries(required.map(k => [k,input[k]]));
}
