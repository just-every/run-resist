import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renderDocument} from '../document.mjs';
import {loadBrowserAssets} from '../browser.mjs';

const newSecret = () => randomBytes(32).toString('base64url');
const matches = (a, b) => typeof a === 'string' && b !== null &&
  a.length === b.length && /^[\w-]+$/.test(a) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const bootstrap = `(async () => {
  const grant = location.hash.slice(1);
  history.replaceState(null, '', '/start');
  const result = await fetch('/claim', {headers:{'X-Resist-Grant':grant}, credentials:'same-origin', cache:'no-store'});
  if (!result.ok) throw new Error();
  const {path} = await result.json();
  location.replace(path);
})().catch(() => {document.querySelector('p').textContent = 'This launch link has expired or was already used. Restart the view to open a new session.';});`;
const bootPolicy = "default-src 'none'; connect-src 'self'; script-src 'sha256-" +
  createHash('sha256').update(bootstrap).digest('base64') + "'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const bootPage = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Open Resist Defence</title>' +
  '<p>Opening your private defence view…</p><script>' + bootstrap + '</script></html>';
const baseHeaders = {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};

export async function serveView({port, frame, expires = Infinity}) {
  let grant = newSecret(), session = null, deadline = 0;
  const cookieName = 'resist_view_' + randomBytes(8).toString('hex');
  const path = '/view/' + randomBytes(16).toString('hex') + '/';
  const launchExpires = Math.min(Date.now() + 120_000, expires);
  const directory = await mkdtemp(join(tmpdir(), 'resist-view-'));
  const file = join(directory, 'open.html');
  let timer, closing;
  const server = createServer({requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 8192}, (req, res) => {
    const reply = (status, body = '', headers = {}) => {
      if (!res.destroyed) { res.writeHead(status, {...baseHeaders, ...headers}); res.end(body); }
    };
    async function route() {
      const listeningPort = server.address().port;
      const host = '127.0.0.1:' + listeningPort;
      const origin = new URL('http://' + host).origin;
      if (req.headers.host !== host && !(listeningPort === 80 && req.headers.host === '127.0.0.1')) return reply(400);
      if (req.method !== 'GET') return reply(405, '', {Allow: 'GET'});
      if (req.url === '/start') return reply(200, bootPage, {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': bootPolicy
      });
      if ((req.headers.origin !== undefined && req.headers.origin !== origin) ||
          (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))) return reply(403);
      if (req.url === '/claim') {
        if (Date.now() >= launchExpires || !matches(req.headers['x-resist-grant'], grant)) return reply(403);
        grant = null;
        session = newSecret();
        deadline = Math.min(Date.now() + 4 * 60 * 60_000, expires);
        arm(deadline);
        await rm(file, {force: true});
        return reply(200, JSON.stringify({path}), {'Content-Type': 'application/json',
          'Set-Cookie': cookieName + '=' + session + '; Path=' + path + '; Secure; HttpOnly; SameSite=Strict; Max-Age=' +
            Math.floor((deadline - Date.now()) / 1000)});
      }
      if (![path, path + 'frame'].includes(req.url)) return reply(404);
      const cookies = (req.headers.cookie ?? '').split(';').map(s => s.trim()).filter(s => s.startsWith(cookieName + '='));
      const authorized = () => session !== null && !res.destroyed && Date.now() < deadline;
      if (!authorized() || cookies.length !== 1 || !matches(cookies[0].slice(cookieName.length + 1), session)) return reply(403);
      // Source builds may take time to prepare the JS bundle. Sample the
      // authorized frame after that work, including any intervening revocation.
      if (req.url === path) {
        await loadBrowserAssets();
        if (!authorized()) return reply(403);
      }
      const model = await frame();
      if (!authorized()) return reply(403);
      if (req.url === path + 'frame') return reply(200, JSON.stringify(model), {'Content-Type': 'application/json'});
      const html = await renderDocument({frame: model, live: true});
      if (!authorized()) return reply(403);
      return reply(200, html, {'Content-Type': 'text/html; charset=utf-8'});
    }
    route().catch(() => reply(503, 'The private view could not load its browser assets or project the current evidence.',
      {'Content-Type': 'text/plain; charset=utf-8'}));
  });
  server.maxConnections = 32;
  server.keepAliveTimeout = 3000;
  const closed = new Promise(resolve => server.once('close', resolve));
  function close() {
    if (!closing) closing = (async () => {
      grant = session = null;
      clearTimeout(timer);
      if (server.listening) {
        server.close();
        server.closeAllConnections();
        await closed;
      }
      await rm(directory, {recursive: true, force: true});
    })();
    return closing;
  }
  function arm(until) {
    clearTimeout(timer);
    timer = setTimeout(() => { void close(); }, Math.max(1, until - Date.now()));
  }
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    });
    const url = 'http://127.0.0.1:' + server.address().port + '/start#' + grant;
    // The fragment stays out of HTTP requests. Only the private launcher holds
    // the single-use grant, so redirected CLI output is safe to retain.
    await writeFile(file, '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
      '<meta http-equiv="refresh" content="0;url=' + url + '"><title>Open Resist Defence</title>' +
      '<a rel="noreferrer" href="' + url + '">Open the private defence view</a></html>', {mode: 0o600, flag: 'wx'});
    arm(launchExpires);
    return {file, close, closed};
  } catch (error) {
    await close();
    throw error;
  }
}
