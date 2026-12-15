// Wrangler loads this entry only in the isolated local preview.
import defender from './index.mjs';
import policy from './policy.mjs';
export { Ledger } from './index.mjs';

const status = /^\/v1\/status(?:\/[a-zA-Z0-9_-]{1,255})?$/;

export default {
  async fetch(request, env, ctx) {
    const { hostname, pathname, search } = new URL(request.url);
    if (hostname !== '127.0.0.1' || request.method !== 'GET' || !status.test(pathname) || search) {
      return new Response(null, { status: 404 });
    }
    const headers = { Authorization: 'Bearer ' + env.ADMIN_KEY };
    const operatorURL = new URL(pathname, 'https://' + policy.adminHost);
    const response = await defender.fetch(new Request(operatorURL, { headers }), env, ctx);
    const responseHeaders = new Headers(response.headers);
    responseHeaders.set('X-Resist-Mode', 'local-preview');
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  }
};
