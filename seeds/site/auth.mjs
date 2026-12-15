import { createOperatorAuth } from '@rer/operator-auth/service.mjs';
import { createAuthHandler } from '@rer/operator-auth/routes.mjs';
import { securityHeaders } from '@rer/operator-auth/http.mjs';
import { signInPage } from './auth/signin-page.mjs';
import { OWNER_SIGNIN_PATH } from '@rer/operator-auth/owner-signin-grant.mjs';
import { OWNER_KEY_PATH, OWNER_KEY_SIGNIN_PATH } from '@rer/operator-auth/owner-key.mjs';
import { deploymentIdentity } from './deployment.mjs';
import { exactOrigin, localSite } from './origin.mjs';

const bootstrap = '/auth/bootstrap';
const signout = '/auth/signout';
const read = new Set(['GET', 'HEAD']);
const authRoutes = new Set([bootstrap, signout, OWNER_SIGNIN_PATH, OWNER_KEY_PATH, OWNER_KEY_SIGNIN_PATH]);

function refusal(request, status, error) {
  return new Response(request.method === 'HEAD' ? null : JSON.stringify({ error }), {
    status, headers: { ...securityHeaders(), 'Content-Type': 'application/json' },
  });
}

function redirect(location, cookie) {
  const headers = new Headers(securityHeaders());
  headers.set('Location', location);
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers });
}

async function requireOwner(request, env, auth, path) {
  const session = await auth.getSession(request);
  if (!session) return path === '/frame' ? refusal(request, 401, 'unauthenticated') : redirect('/signin');
  if (session.kind !== 'native' || session.operator.role !== 'owner' || session.operator.status !== 'active')
    return refusal(request, 403, 'owner_required');
  const claim = await env.DB.prepare('SELECT claim_id FROM oa_bootstrap WHERE singleton=1').first();
  return claim?.claim_id === session.operator.id ? null : refusal(request, 403, 'owner_required');
}

export async function authenticate(request, env) {
  try {
    const url = new URL(request.url);
    const canonical = new URL(env.SITE_ORIGIN);
    const local = localSite(env, canonical);
    if ((!local && canonical.protocol !== 'https:') || canonical.origin !== env.SITE_ORIGIN || !env.DB ||
      !env.OWNER_EMAIL || !env.SESSION_SECRET) return refusal(request, 503, 'auth_unavailable');
    if (!exactOrigin(request, url, env)) return refusal(request, 403, 'invalid_origin');

    const path = url.pathname;
    const authRoute = authRoutes.has(path);
    if (!authRoute && !['/', '/app', '/frame', '/signin'].includes(path)) return refusal(request, 404, 'not_found');
    if (!authRoute && !read.has(request.method)) return refusal(request, 405, 'method_not_allowed');

    // Base validates the exact retained token and fences the owner write. A
    // standard deploy can recover its 409 acknowledgement until it retires
    // that token, even if a previous invocation committed the claim first.
    let setup;
    if (path === bootstrap) {
      const claim = await env.DB.prepare('SELECT claim_id FROM oa_bootstrap WHERE singleton=1').first();
      if (!env.SETUP_TOKEN || (claim && (request.method !== 'POST' || !deploymentIdentity(env)))) {
        return refusal(request, 404, 'not_found');
      }
      setup = env.SETUP_TOKEN;
    }
    const auth = createOperatorAuth({
      db: env.DB,
      config: {
        origin: canonical.origin, local, OWNER_EMAIL: env.OWNER_EMAIL, allowList: [env.OWNER_EMAIL],
        SESSION_SECRET: env.SESSION_SECRET, SETUP_TOKEN: setup,
        branding: { productName: 'Resist', signInPath: '/signin', accentColor: '#b9b1ff' },
      },
      clientIp: incoming => incoming.headers.get('cf-connecting-ip'),
    });
    if (authRoute) {
      if (path === OWNER_KEY_PATH) {
        const denied = await requireOwner(request, env, auth, path);
        if (denied) return denied;
      }
      const response = await createAuthHandler(auth)(request);
      const cookie = response.headers.get('set-cookie');
      if (cookie && [204, 303].includes(response.status)) {
        const contentType = request.headers.get('content-type')?.split(';')[0];
        if (path === signout && contentType === 'application/json') return response;
        return redirect(path === signout ? '/signin' : '/', cookie);
      }
      return response;
    }
    if (path === '/signin') return await signInPage(request.method, local);
    const denied = await requireOwner(request, env, auth, path);
    if (denied) return denied;
    // Base's owner key pages return to /app after enrollment.
    return path === '/app' ? redirect('/') : null;
  } catch {
    return refusal(request, 503, 'auth_unavailable');
  }
}
