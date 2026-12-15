import { allow, sha256 } from '@rer/operator-auth/csp.mjs';
import { securityHeaders } from '@rer/operator-auth/http.mjs';
import { OWNER_KEY_SIGNIN_PATH } from '@rer/operator-auth/owner-key.mjs';
import { style } from './signin-style.mjs';

const localHelp = `<details open><summary>Find your local owner key</summary>
      <p>Open this file in the folder where you ran setup and copy the <code>key</code> value.</p>
      <pre><code>data/resist-owner-key.json</code></pre>
      <p>If you replaced the key in Account, use the most recent one you saved.</p>
    </details>`;
const recovery = `<details><summary>Standalone setup and recovery</summary>
      <p>On the deployment computer, use your approved manifest and current receipt to get a one-time sign-in link.</p>
      <pre><code>resist-seeds site signin --manifest FILE --previous RECEIPT</code></pre>
      <p>After confirming, open <strong>Account → Owner key</strong> and save the key in your password manager.</p>
    </details>`;

const html = local => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Sign in · Resist</title><style>${style}</style></head>
<body>
<div class="sky" aria-hidden="true"><div class="stars"></div><div class="orb"></div></div>
<header><span class="mark" aria-hidden="true"></span></header>
<main>
  <section aria-labelledby="title">
    <h1 id="title">Resist</h1>
    <p class="intro">${local ? 'Sign in to your local dashboard.' : 'Sign in to your private defence dashboard.'}</p>
    <nav aria-label="Sign-in options">
      <a class="primary" href="${OWNER_KEY_SIGNIN_PATH}">Sign in with your owner key <span aria-hidden="true">→</span></a>
      ${local ? '' : '<a class="business" href="https://app.runeditrun.com/business" rel="noreferrer">Open Run Edit Run Business <span aria-hidden="true">↗</span></a>'}
    </nav>
    ${local ? localHelp : recovery}
  </section>
</main>
</body></html>`;

let styleSource;
export async function signInPage(method, local) {
  const headers = new Headers(securityHeaders());
  headers.set('Content-Type', 'text/html; charset=utf-8');
  styleSource ??= await sha256(style);
  headers.set('Content-Security-Policy', allow(headers.get('Content-Security-Policy'), 'style-src', styleSource));
  return new Response(method === 'HEAD' ? null : html(local), { headers });
}
