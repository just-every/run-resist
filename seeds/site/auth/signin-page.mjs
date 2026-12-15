import { allow, sha256 } from '@rer/operator-auth/csp.mjs';
import { securityHeaders } from '@rer/operator-auth/http.mjs';
import { OWNER_KEY_SIGNIN_PATH } from '@rer/operator-auth/owner-key.mjs';
import { style } from './signin-style.mjs';

const html = `<!doctype html>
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
    <p class="intro">Sign in to your private defence dashboard.</p>
    <nav aria-label="Sign-in options">
      <a class="primary" href="${OWNER_KEY_SIGNIN_PATH}">Sign in with your owner key <span aria-hidden="true">→</span></a>
      <a class="business" href="https://app.runeditrun.com/business" rel="noreferrer">Open Run Edit Run Business <span aria-hidden="true">↗</span></a>
    </nav>
    <details><summary>Standalone setup and recovery</summary>
      <p>On the deployment computer, use your approved manifest and current receipt to get a one-time sign-in link.</p>
      <pre><code>resist-seeds site signin --manifest FILE --previous RECEIPT</code></pre>
      <p>After confirming, open <strong>Account → Owner key</strong> and save the key in your password manager.</p>
    </details>
  </section>
</main>
</body></html>`;

let styleSource;
export async function signInPage(method) {
  const headers = new Headers(securityHeaders());
  headers.set('Content-Type', 'text/html; charset=utf-8');
  styleSource ??= await sha256(style);
  headers.set('Content-Security-Policy', allow(headers.get('Content-Security-Policy'), 'style-src', styleSource));
  return new Response(method === 'HEAD' ? null : html, { headers });
}
