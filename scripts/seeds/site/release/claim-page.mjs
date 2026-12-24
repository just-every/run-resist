// Registered production installations claim the configured owner through Base's
// native bootstrap. The setup code stays in the POST body on this app origin.
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light"><title>Claim Resist</title></head>
<body><main><h1>Claim Resist</h1>
<p>Enter the one-time owner setup code from this installation’s Run Edit Run settings.</p>
<form method="post" action="/auth/bootstrap">
<label>Owner setup code <input type="password" name="token" autocomplete="off" required maxlength="1024"></label>
<input type="hidden" name="displayName" value="Owner"><input type="hidden" name="returnTo" value="/">
<button type="submit">Claim this installation</button>
</form></main></body></html>`;

export function claimPage(method, headers) {
  // The form posts natively. Under no-referrer a browser sends Origin: null, which the
  // same-origin check refuses. strict-origin sends this origin without the path.
  return new Response(method === 'HEAD' ? null : html, {headers:{...headers,
    'Referrer-Policy':'strict-origin',
    'Content-Type':'text/html; charset=utf-8',
    'Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    'X-Frame-Options':'DENY',
  }});
}
