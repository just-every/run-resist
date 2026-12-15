import { loadBrowserAssets } from './browser.mjs';

async function hash(source) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source)));
  return `'sha256-${btoa(String.fromCharCode(...bytes))}'`;
}

let page;
async function browserPage() {
  const { script, style, attributions } = await loadBrowserAssets();
  const notice = attributions.map(([, contents]) => contents.trim()).join('\n\n');
  if (/<\/script|<!--/i.test(script) || /<\/style/i.test(style) || /<!--|--!?>/.test(notice)) {
    throw new Error('The view bundle cannot be embedded safely in HTML.');
  }
  const [scriptHash,styleHash] = await Promise.all([hash(script),hash(style)]);
  return { script, style, notice, scriptHash, styleHash };
}

export async function renderDocument({ frame, live = false, hosted = false, unavailable = false }) {
  const { script, style, notice, scriptHash, styleHash } = await (page ??= browserPage());
  const data = JSON.stringify(frame).replaceAll('<', '\\u003c');
  const isLive = live === true;
  const csp = [
    "default-src 'none'",
    `script-src ${scriptHash}`,
    `style-src ${styleHash}`,
    "img-src data:",
    "font-src data:",
    `connect-src ${isLive ? "'self'" : "'none'"}`,
    "base-uri 'none'",
    `form-action ${hosted ? "'self'" : "'none'"}`,
  ].join('; ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>Resist</title>
<style>${style}</style>
</head>
<body>
<div id="resist" data-live="${isLive}"${hosted ? ` data-hosted="true" data-unavailable="${unavailable === true}"` : ''}></div>
<noscript>Enable JavaScript to open Resist.</noscript>
<script id="resist-frame" type="application/json">${data}</script>
<!--
${notice}
-->
<script type="module">${script}</script>
</body>
</html>
`;
}
