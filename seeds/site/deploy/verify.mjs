import {bindingSecrets} from '../collector/bindings.mjs';
import {digest, need} from './grant.mjs';

const moduleName = 'site.mjs';
export const compatibility = '2026-09-01';
const authSecrets = ['OWNER_EMAIL', 'SESSION_SECRET'];
const readerSecrets = ['ACCOUNT_ID', 'ANALYTICS_TOKEN', 'INVENTORY_TOKEN'];
function bindings(grant, record, bootstrap) {
  const stageSecrets = bootstrap ? ['SETUP_TOKEN'] : [...readerSecrets, ...Object.keys(bindingSecrets(grant.bindings)),
    ...(grant.readerDigest ? ['RESIST_READERS'] : [])];
  return [
    {name:'DB', type:'d1', database_id:record.databaseId},
    ...Object.entries({SITE_ORIGIN:grant.origin, SITE_REVISION:record.revision, SITE_RELEASE:record.operation, SCOPE_MODE:grant.scopeMode})
      .map(([name,text]) => ({name,type:'plain_text',text})),
    ...[...authSecrets, ...stageSecrets].map(name => ({name,type:'secret_text'}))
  ];
}

export function versionBody(grant, record, code, values, bootstrap = false) {
  return {compatibility_date:compatibility, main_module:moduleName,
    annotations:{'workers/tag':grant.grantDigest, 'workers/message':stageMessage(record, bootstrap)},
    modules:[{name:moduleName, content_type:'application/javascript+module', content_base64:code.toString('base64')}],
    bindings:bindings(grant, record, bootstrap).map(binding => binding.type === 'secret_text' ?
      {...binding, text:values[binding.name]} : binding)};
}

function stageMessage(record, bootstrap, name = 'Resist') {
  return name + ' ' + record.operation + (bootstrap ? ' bootstrap' : ' release');
}
export async function verifyVersion(cf, grant, record, bootstrap = false, requireStage = false) {
  const version = await cf.version(record);
  const modules = version?.modules;
  need(version?.id === record.activeVersion && version.annotations?.['workers/tag'] === grant.grantDigest &&
    // A lost reply may leave a version published under the old name.
    (!requireStage || [stageMessage(record, bootstrap), stageMessage(record, bootstrap, 'Eclipse')]
      .includes(version.annotations['workers/message'])) &&
    version.compatibility_date === compatibility && !version.compatibility_flags?.length && version.main_module === moduleName &&
    Array.isArray(modules) && modules.length === 1 && modules[0].name === moduleName &&
    modules[0].content_type === 'application/javascript+module' && typeof modules[0].content_base64 === 'string' &&
    digest(Buffer.from(modules[0].content_base64, 'base64')) === record.revision, 'Worker code, configuration or grant digest differs from the approved release.');
  const expected = bindings(grant, record, bootstrap);
  need(Array.isArray(version.bindings) && version.bindings.length === expected.length && expected.every(binding => {
    const actual = version.bindings.find(row => row.name === binding.name);
    return actual && Object.entries(binding).every(([key,value]) => actual[key] === value);
  }), 'Worker bindings disagree with the dedicated D1, scope, origin or stage.');
  return Buffer.from(modules[0].content_base64, 'base64');
}

export function siteHttp(origin, fetcher) {
  return async (path, init = {}) => {
    try {
      return await fetcher(origin + path, {...init, redirect:'manual', cache:'no-store', signal:AbortSignal.timeout(15_000)});
    } catch { throw new Error('The dedicated HTTPS site did not respond.'); }
  };
}

export async function checkSite(http, revision) {
  const [page, frame, signin, health] = await Promise.all(['/', '/frame', '/signin', '/health'].map(path => http(path)));
  try {
    need(page.status === 303 && page.headers.get('location') === '/signin' && frame.status === 401 &&
      signin.status === 200 && signin.headers.get('content-type')?.startsWith('text/html'), 'The public owner sign-in or the private page/frame boundary is unverified.');
    const reading = await health.json();
    need(reading && Object.keys(reading).length === 3 && reading.version === revision && typeof reading.ready === 'boolean' &&
      (reading.checkedAt === null || Number.isSafeInteger(reading.checkedAt) && reading.checkedAt > 0 && reading.checkedAt <= Date.now() + 60_000) &&
      (reading.ready ? health.status === 200 && reading.checkedAt > Date.now() - 3 * 60_000 : health.status === 503),
      'The dedicated site did not report the deployed revision and expected collector health.');
    return {ready:reading.ready, checkedAt:reading.checkedAt, version:revision};
  } finally {
    await Promise.all([page, frame, signin, health].filter(r => !r.bodyUsed).map(r => r.body?.cancel()));
  }
}

const ownerQuery = `SELECT o.email, o.role, o.status FROM oa_bootstrap b JOIN oa_operators o ON o.id=b.claim_id WHERE b.singleton=1`;
export async function claimed(cf, grant, record) {
  const owners = await cf.query(record.databaseId, ownerQuery);
  need(Array.isArray(owners) && (owners.length === 0 || owners.length === 1 && owners[0].email === grant.ownerEmail &&
    owners[0].role === 'owner' && owners[0].status === 'active'), 'Native D1 owner identity differs from the exact grant.');
  return owners.length === 1;
}

export async function enroll(cf, grant, record, http, token) {
  const post = (path, value, cookie) => http(path, {method:'POST',
    headers:{Origin:grant.origin, 'Content-Type':'application/json', ...(cookie && {Cookie:cookie})}, body:JSON.stringify(value)});
  if (!await claimed(cf, grant, record)) {
    const response = await post('/auth/bootstrap', {token, displayName:'Owner', returnTo:'/'});
    const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).find(v => /^__Host-operator_session=[^\s;,]+$/.test(v));
    await response.body?.cancel();
    need(response.status === 303 && cookie && await claimed(cf, grant, record), 'Native owner bootstrap was not confirmed.');
    const logout = await post('/auth/signout', {}, cookie);
    await logout.body?.cancel();
    const denied = await http('/frame', {headers:{Cookie:cookie}});
    await denied.body?.cancel();
    need(logout.status === 303 && denied.status === 401, 'Bootstrap session signout was not confirmed.');
  }
  // After a lost bootstrap response the cookie is irretrievable. Revoke only
  // the native setup session inserted by Base in the exact claim transaction.
  const where = `operator_id=(SELECT claim_id FROM oa_bootstrap WHERE singleton=1)
    AND created_at=(SELECT claimed_at FROM oa_bootstrap WHERE singleton=1)
    AND kind='native' AND source_token_id IS NULL AND revoked_at IS NULL`;
  const rows = await cf.query(record.databaseId, 'SELECT count(*) AS n FROM oa_sessions WHERE ' + where);
  need(rows?.length === 1 && [0,1].includes(rows[0].n), 'Bootstrap session identity is ambiguous.');
  if (rows[0].n === 1) await cf.query(record.databaseId, 'UPDATE oa_sessions SET revoked_at=? WHERE ' + where, [String(Date.now())]);
}
