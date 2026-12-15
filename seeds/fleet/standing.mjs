import { resolve } from 'node:path';
import { assertMatchingScope } from '../cli/discovery.mjs';
import { assertScript, readScope, validHost } from '../cli/grant.mjs';
import { companyPattern } from '../receipts/input.mjs';
import { validDeploymentPins } from '../runtime/authority-shape.mjs';

export const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  new Set(a).size === a.length && new Set(b).size === b.length &&
  a.length === b.length && a.every(value => b.includes(value));

function exact(value, keys) {
  return value && typeof value === 'object' && sameSet(Object.keys(value), keys);
}

// This consent stays constant as individual deployments advance. Every applicable previous
// grant is separately approved and pinned, including its observe-only entries.
export function readStanding(doc, company, previous) {
  if (!exact(doc, ['version', 'approved', 'accountId', 'service', 'adminHost', 'company', 'targets']) ||
      doc.version !== 1 || doc.approved !== true || !companyPattern.test(company ?? '') ||
      company !== doc.company || !Array.isArray(doc.targets) || !previous?.approved)
    throw new Error('Standing consent needs the exact company, approved previous grant and reviewed standing file.');
  assertMatchingScope(readScope(doc), previous);
  if (!sameSet(doc.targets.map(row => row?.script), previous.targets.map(row => row.script)))
    throw new Error('The standing targets differ from the approved previous grant.');
  for (const row of doc.targets) {
    if (!exact(row, ['script', 'hosts', 'mode', 'receipt', 'project', 'environment', 'component', 'receiptHost']) ||
        !['app', 'page'].includes(row.component) || typeof row.project !== 'string' || !row.project ||
        typeof row.environment !== 'string' || !row.environment ||
        typeof row.receipt !== 'string' || resolve(row.receipt) !== row.receipt ||
        (row.receiptHost !== null && !validHost(row.receiptHost)))
      throw new Error('Each standing target needs an exact receipt file, owner project, environment, component and origin hostname.');
    const prior = previous.targets.find(t => t.script === assertScript(row.script));
    if (!validDeploymentPins(prior) || !sameSet(row.hosts, prior.hosts) || row.mode !== prior.mode ||
        (row.receiptHost !== null && !row.hosts.includes(row.receiptHost)))
      throw new Error('Standing scope differs from prior approval or the previous release lacks serving pins.');
  }
  return doc;
}
