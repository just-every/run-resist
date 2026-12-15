import {readDeployment} from '../../inventory/deployment.mjs';
import {accountPattern, client, pages} from '../../inventory/provider.mjs';
import {readScope} from '../../view/cloudflare/inventory.mjs';
import {isVersion} from '../../deploy/wrangler.mjs';
import {need} from './grant.mjs';

export const cron = '* * * * *';

export function provider(grant, credentials, fetcher) {
  const {accountId, service, origin} = grant;
  const token = credentials.CLOUDFLARE_API_TOKEN;
  const base = '/accounts/' + accountId;
  const api = 'https://api.cloudflare.com/client/v4';
  const workerBase = '/workers/workers';
  const script = '/workers/scripts/' + service;
  const d1 = '/d1/database';
  const get = client(token, fetcher);
  async function call(label, path, method = 'GET', value) {
    if (method === 'GET') return (await get(label, base + path.split('?')[0], Object.fromEntries(new URLSearchParams(path.split('?')[1])))).result;
    let response, body;
    try {
      response = await fetcher(api + base + path, {method, redirect:'error', signal:AbortSignal.timeout(45_000),
        headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify(value)});
      body = await response.json();
    } catch { throw new Error(label + ' outcome unknown. Inspect the private journal and provider history before retrying.'); }
    need(response.ok && body?.success === true && !body.errors?.length, label + ' was refused (HTTP ' + response.status + '). Inspect the private journal before retrying.');
    return body.result;
  }

  async function scope(checkAnalytics = false) {
    const [subdomain, scope] = await Promise.all([
      call('account workers.dev origin', '/workers/subdomain'),
      readScope({accountId, token:credentials.INVENTORY_TOKEN, bindings:grant.bindings, mode:grant.scopeMode, fetcher})
    ]);
    need(scope.unmatchedBindings === 0 && origin === 'https://' + service + '.' + subdomain?.subdomain + '.workers.dev',
      'Live inventory differs from the exact owner bindings or canonical origin.');
    if (checkAnalytics) {
      // Settings describe dataset access for this account and this requester.
      const query = `query EclipseAccess($account:string){viewer{accounts(filter:{accountTag:$account}){
        accountTag settings{workersInvocationsAdaptive{enabled} httpRequestsAdaptiveGroups{enabled}}}}}`;
      let response;
      try {
        const reply = await fetcher(api + '/graphql', {method:'POST',redirect:'error',signal:AbortSignal.timeout(10_000),
          headers:{authorization:'Bearer ' + credentials.ANALYTICS_TOKEN, 'content-type':'application/json'},
          body:JSON.stringify({query,variables:{account:accountId}})});
        if (reply.ok) response = await reply.json();
        else await reply.body?.cancel();
      } catch { /* Scope and authentication remain unconfirmed. */ }
      const accounts = response?.data?.viewer?.accounts;
      need((response?.errors == null || Array.isArray(response.errors) && !response.errors.length) &&
        Array.isArray(accounts) && accounts.length === 1 && accounts[0].accountTag === accountId &&
        accounts[0].settings?.workersInvocationsAdaptive?.enabled === true && accounts[0].settings.httpRequestsAdaptiveGroups?.enabled === true,
        'The analytics reader did not prove access to both scoped Cloudflare datasets.');
    }
  }

  async function prepare(operation) {
    const rows = await call('dedicated D1 availability', d1 + '?name=' + grant.database);
    need(Array.isArray(rows) && rows.length === 0, 'The requested D1 name is occupied. Continue only from its verified custody receipt.');
    const created = await call('dedicated Worker reservation', workerBase, 'POST', {
      name:service, logpush:false, observability:{enabled:false}, subdomain:{enabled:true, previews_enabled:false}, tags:['resist-eclipse-' + operation], tail_consumers:[]
    });
    need(created?.name === service && accountPattern.test(created.id) && created.deployed_on === null,
      'Cloudflare did not confirm a fresh dedicated Worker.');
    return created.id;
  }
  async function recoverReservation(record) {
    const found = await call('dedicated Worker reservation', workerBase + '/' + service);
    need(accountPattern.test(found?.id) && found.name === service && found.deployed_on === null &&
      found.tags?.includes('resist-eclipse-' + record.operation), 'The signed attempt does not own this undeployed reservation.');
    await identity({...record,workerId:found.id}, false);
    return found.id;
  }
  async function database(databaseId) {
    const db = databaseId ? await call('D1 identity', d1 + '/' + databaseId) :
      await call('dedicated D1 creation', d1, 'POST', {name:grant.database});
    need(db?.name === grant.database && isVersion(db.uuid) && (!databaseId || databaseId === db.uuid), 'Dedicated D1 identity mismatch.');
    return db.uuid;
  }
  async function query(id, sql, params = []) {
    need(params.every(value => typeof value === 'string' || Number.isSafeInteger(value)), 'Unsupported D1 parameter.');
    const result = await call('dedicated D1 query', d1 + '/' + id + '/query', 'POST', {sql, params:params.map(String)});
    need(Array.isArray(result) && result.length > 0 && result.every(row => row?.success === true), 'D1 did not confirm every SQL statement.');
    return result.at(-1).results;
  }
  async function identity(record, deployed) {
    const w = await call('immutable Worker identity', workerBase + '/' + record.workerId);
    need(w?.id === record.workerId && w.name === service && w.subdomain?.url === origin &&
      w.subdomain.enabled === true && w.subdomain.previews_enabled === false &&
      (deployed === undefined || (deployed ? !!w.deployed_on : w.deployed_on === null)) &&
      Array.isArray(w.references?.domains) && Object.values(w.references).every(v => Array.isArray(v) && v.length === 0) &&
      Array.isArray(w.tail_consumers) && !w.tail_consumers.length && w.logpush === false,
      'Dedicated Worker identity, exposure, dependency or deployment state changed.');
    if (!w.deployed_on) return false;
    const servicePath = base + '/workers/services/' + service;
    const svc = (await get('dedicated service environment', servicePath)).result;
    const environment = svc?.default_environment?.environment;
    need(typeof environment === 'string' && /^[a-zA-Z0-9_-]+$/.test(environment), 'Dedicated service environment unavailable.');
    const routes = await pages(get, {source:'dedicated service routes', path:servicePath + '/environments/' + environment + '/routes', singlePage:true});
    need(!routes.length, 'Dedicated site has an unexpected customer route.');
    return true;
  }
  async function serving(record) {
    const [deployment] = await Promise.all([
      readDeployment({accountId, script:service, token, fetcher}), identity(record, true)
    ]);
    need(deployment.activeVersion === record.activeVersion &&
      (!record.deploymentId || deployment.deploymentId === record.deploymentId), 'The serving deployment differs from the custody receipt.');
    return deployment.deploymentId;
  }
  async function schedule(record, install = false) {
    const path = script + '/schedules';
    const current = await call('site cron', path);
    const configured = current?.schedules;
    need(Array.isArray(configured), 'Could not confirm current site schedule.');
    if (configured.length === 1 && configured[0].cron === cron) return;
    need(install && configured.length === 0, 'Unexpected site cron schedule.');
    // Cloudflare addresses cron by name. Check the immutable identity immediately before this name-bound write.
    await serving(record);
    await call('dedicated site cron installation', path, 'PUT', [{cron}]);
    await schedule(record);
  }
  const versions = id => workerBase + '/' + id + '/versions';
  const version = (record) => call('immutable Worker version', versions(record.workerId) + '/' + record.activeVersion + '?include=modules');
  async function upload(id, body) {
    const created = await call('immutable Worker version publication', versions(id) + '?deploy=true', 'POST', body);
    need(isVersion(created?.id), 'Cloudflare did not confirm a new Worker version.');
    return created.id;
  }
  const current = () => readDeployment({accountId, script:service, token, fetcher});
  return {scope, prepare, recoverReservation, current, database, query, identity, serving, schedule, version, upload};
}
