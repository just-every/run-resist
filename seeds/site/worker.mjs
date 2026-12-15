import {authenticate} from './auth.mjs';
import {collect, health, latest} from './collector.mjs';
import {deploymentIdentity} from './deployment.mjs';
import {exactOrigin, localSite} from './origin.mjs';
import {installedBusinessName, pairingResponse} from './pairing.mjs';
import {renderDocument} from '../view/document.mjs';

const jsonHeaders = {'Content-Type':'application/json; charset=utf-8'};
const htmlHeaders = {'Content-Type':'text/html; charset=utf-8'};
const privateHeaders = {
  'Cache-Control':'private, no-store',
  'Cross-Origin-Opener-Policy':'same-origin',
  'Cross-Origin-Resource-Policy':'same-origin',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
};

function json(value, status = 200) {
  return new Response(JSON.stringify(value),{status,headers:jsonHeaders});
}

async function healthResponse(env, url) {
  const version = /^[a-f0-9]{64}$/.test(env.SITE_REVISION) ? env.SITE_REVISION : null;
  const reading = await health(env).catch(() => null);
  const checkedAt = Number.isSafeInteger(reading?.checkedAt) && reading.checkedAt > 0 ? reading.checkedAt : null;
  const ready = version !== null && checkedAt !== null && reading.ready === true;
  const collection = {ready,checkedAt,version};
  const deployment = deploymentIdentity(env);
  if (!deployment && !localSite(env, url)) return json(collection,ready ? 200 : 503);

  // The standard deploy probe checks availability before a collector has run.
  // Query the original installed schema, while reporting collection separately.
  const ok = await env.DB?.prepare('SELECT singleton FROM eclipse_collector_release WHERE singleton = 1')
    .first().then(() => true, () => false) ?? false;
  return json({
    ok, status:ok ? 'ok' : 'unavailable', ...collection,
    deployment,
  },ok ? 200 : 503);
}

async function dispatch(request, env) {
  const url = new URL(request.url);
  if (!exactOrigin(request,url,env)) return new Response(null,{status:404});
  if (url.pathname === '/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
    }
    return healthResponse(env,url);
  }

  const pairing = await pairingResponse(request,env,url);
  if (pairing) return pairing;
  const authorization = await authenticate(request,env);
  if (authorization !== null) return authorization;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  }
  if (url.pathname !== '/' && url.pathname !== '/frame') return new Response(null,{status:404});

  const stored = await latest(env).then(frame => ({frame}),() => ({frame:null,unavailable:true}));
  if (url.pathname === '/frame') {
    if (stored.unavailable) return new Response(null,{status:503});
    if (stored.frame === null) return new Response(null,{status:204});
    return json(stored.frame);
  }

  const businessName = await installedBusinessName(env);
  const hosting = localSite(env,url) ? 'local' : env.RER_OWNER_CLAIM_INSTALLATION_ID ? 'business' : 'independent';
  const integrity = stored.frame?.source === 'deployment-integrity' ? stored.frame : null;
  const html = await renderDocument({...stored,live:true,hosted:true,businessName,hosting,integrity,
    frame:integrity ? null : stored.frame,collectorConfigured:Boolean(env.SITE_RELEASE && env.ACCOUNT_ID)});
  return new Response(html,{headers:{...htmlHeaders,'Referrer-Policy':'strict-origin'}});
}

export default {
  async fetch(request, env) {
    const response = await dispatch(request,env).catch(() => new Response(null,{status:503}));
    const headers = new Headers(response.headers);
    for (const [name,value] of Object.entries(privateHeaders)) headers.set(name,value);
    if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy','no-referrer');
    headers.append('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'");
    return new Response(request.method === 'HEAD' ? null : response.body,{status:response.status,headers});
  },
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(collect(env));
  },
};
