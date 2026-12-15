import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { accountPattern, hostname, scriptPattern, timestamp } from '../inventory/provider.mjs';

export const companyPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
export const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const accountAlias = id => 'cf-' + createHash('sha256').update(id).digest('hex').slice(0, 12);
const validScript = s => typeof s === 'string' && scriptPattern.test(s);
const aliasPattern = /^cf-[a-f0-9]{12}$/;
const differs = (row, key, expected) => row?.[key] !== undefined && row[key] !== expected;
const ownerMismatch = (row, company) => differs(row, 'scope', company) || differs(row, 'company', company);
const validAccount = id => typeof id === 'string' && accountPattern.test(id);

function originHost(value) {
  if (value == null || value === '') return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.origin === value.replace(/\/$/, '') && hostname(url.hostname)) return url.hostname;
  } catch {}
  return false;
}

// Only this projection leaves the parser. Owner state can contain config and secret binding metadata.
function projectRow(row, company, reason, claimedHost = row?.publicHost) {
  const { worker, accountAlias: alias, providerDeploymentId, providerVersionId } = row ?? {};
  const script = validScript(worker) ? worker : null;
  const component = row?.component ?? 'app';
  const pair = typeof row?.project === 'string' && typeof row?.environment === 'string' &&
    row.project && row.environment ? JSON.stringify([company, alias, row.project, row.environment]) : null;
  if (row?.accountId !== undefined && (!validAccount(row.accountId) || differs(row, 'accountAlias', accountAlias(row.accountId))))
    reason = 'account-identity-mismatch';
  else if (company && ownerMismatch(row, company)) reason = 'company-mismatch';
  if (!reason) {
    if (!script || !aliasPattern.test(alias ?? '')) reason = 'invalid-identity';
    else if (!['app', 'page'].includes(component)) reason = 'out-of-scope-component';
    else if (row.pendingUpload || row.pendingSecret || row.ownerWorkerCreated === false || row.hasProviderReceipt === false || row.healthAtReceipt === false ||
      !uuid(providerDeploymentId) || !uuid(providerVersionId)) reason = 'unproven-receipt';
    else if (claimedHost != null && !hostname(claimedHost)) reason = 'invalid-receipt-host';
  }
  return { company, accountId: validAccount(row?.accountId) ? row.accountId : null,
    accountAlias: aliasPattern.test(alias ?? '') ? alias : null, script, component, pair,
    deployment: uuid(providerDeploymentId) ? providerDeploymentId.toLowerCase() : null,
    version: uuid(providerVersionId) ? providerVersionId.toLowerCase() : null,
    host: hostname(claimedHost) ? claimedHost : null, recordedAt: timestamp(row?.fileModifiedAt) ? Date.parse(row.fileModifiedAt) : NaN,
    completed: !reason && row?.ownerWorkerCreated === true && row?.hasProviderReceipt === true && row?.healthAtReceipt === true, reason };
}

function ownerComponent(doc, path) {
  const name = basename(path), env = doc.environment;
  if (typeof env !== 'string' || env.length > 32 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(env)) return;
  // The native deploy hook can also keep its app owner state under the environment directory.
  const parent = dirname(resolve(path));
  if (name === 'state.json' && dirname(parent).endsWith(sep + join('.rer', 'deploy', 'environments')))
    return basename(parent) === env ? 'app' : undefined;
  if (name === env + '.json') return 'app';
  if (name === env + '.page.json') return 'page';
  if (name.endsWith('.page.json') || name.endsWith('.site.json')) return;
  return doc.component ?? doc.receipt?.component;
}

function ownerRow(doc, path, company) {
  const receipt = doc.receipt;
  const id = doc.accountId;
  let reason;
  const alias = validAccount(id) ? accountAlias(id) : null;
  const component = ownerComponent(doc, path);
  if (!alias || differs(receipt, 'accountId', id) || differs(doc, 'accountAlias', alias) || differs(receipt, 'accountAlias', alias))
    reason = 'account-identity-mismatch';
  else if (ownerMismatch(doc, company) || ownerMismatch(receipt, company)) reason = 'company-mismatch';
  else if (!['app', 'page'].includes(component)) reason = 'unproven-owner-component';
  else if (doc.version !== 1 || !doc.project || differs(receipt, 'worker', doc.worker) ||
      differs(doc, 'component', component) || differs(receipt, 'component', component)) reason = 'owner-identity-mismatch';
  return projectRow({ worker: doc.worker, accountId: id, accountAlias: alias,
    component, project: doc.project, environment: doc.environment, ownerWorkerCreated: doc.owned?.worker?.status === 'created',
    healthAtReceipt: receipt?.health?.ok, pendingUpload: Boolean(doc.pendingUpload || doc.pendingSecret), providerDeploymentId: receipt?.provider?.deploymentId,
    providerVersionId: receipt?.provider?.versionId }, company, reason, originHost(receipt?.origin));
}

function projectDocument(doc, path, companies, found) {
  const rows = [];
  const projectGroups = (groups, field) => {
    for (const group of groups) {
      if (!companyPattern.test(group?.setupAlias ?? '') || !Array.isArray(group[field])) throw new Error('Invalid grouped receipt export.');
      const selected = companies.has(group.setupAlias);
      if (selected) found.add(group.setupAlias);
      for (const row of group[field]) {
        rows.push(projectRow(row, group.setupAlias, selected ? null : 'company-out-of-scope'));
      }
    }
  };
  if (Array.isArray(doc?.businesses)) {
    projectGroups(doc.businesses, 'targets');
    for (const row of [...(doc.publiclyAddressableStandalone ?? []), ...(doc.standaloneSummaryOnly ?? [])])
      rows.push(projectRow(row, null, 'standalone-out-of-scope'));
  } else if (Array.isArray(doc?.companies)) {
    projectGroups(doc.companies, 'records');
    for (const row of doc.fleetReceipts ?? []) rows.push(projectRow(row, null, 'fleet-out-of-scope'));
  } else {
    if (companies.size !== 1) throw new Error('Choose exactly one company for ungrouped inputs.');
    const [company] = companies;
    found.add(company);
    if (doc?.kind === 'rer-deploy-owner-state') rows.push(ownerRow(doc, path, company));
    else if (doc?.kind === 'rer-deploy-site-receipt') rows.push(projectRow(doc.receipt ?? doc, company, 'site-out-of-scope'));
    else if (Array.isArray(doc) || doc?.accountAlias) {
      for (const row of Array.isArray(doc) ? doc : [doc]) rows.push(projectRow(row, company));
    } else rows.push(projectRow(null, company, 'unsupported-record'));
  }
  return rows;
}

async function readInput(path, companies, found) {
  const name = basename(path);
  if (name.endsWith('.hook.json')) {
    if (companies.size === 1) found.add([...companies][0]);
    return [projectRow(null, null, 'hook-pointer-not-followed')];
  }
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error('Expected a regular owner receipt or export of up to 8 MiB.');
    let doc;
    try { doc = JSON.parse(await handle.readFile('utf8')); }
    catch { throw new Error('Receipt input must contain valid JSON.'); }
    return projectDocument(doc, path, companies, found);
  } finally { await handle.close(); }
}

export async function loadReceipts(paths, companies) {
  const rows = [], found = new Set();
  for (const path of paths) {
    const stat = await lstat(path);
    if (!stat.isDirectory()) { rows.push(...await readInput(path, companies, found)); continue; }
    // Exactly one directory level. Ignore subdirectories and never dereference hook paths or links.
    const entries = await readdir(path, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.name.endsWith('.json')) continue;
      if (!entry.isFile()) rows.push(projectRow(null, null, 'non-regular-input'));
      else rows.push(...await readInput(join(path, entry.name), companies, found));
    }
  }
  if ([...companies].some(company => !found.has(company))) throw new Error('A selected company had no input group or explicit owner export.');
  return rows;
}
