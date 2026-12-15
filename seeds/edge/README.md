# Install the inline HTTPS guard

Use the HTTPS transport when the owning application can bundle a module Worker, install one secret and call the defender’s public HTTPS hostname. Choose one guard for each hostname. A same-host Cloudflare Route and an inline wrapper on the same request would both submit observations.

1. Approve the application’s exact script and hosts in `observe` mode. Set `grant` to the approved manifest used to deploy the defender. From the unpacked Resist package, generate the HTTPS credential on the operator machine with `IP_KEY` available. The command writes a private file and prints its location. An installed CLI accepts `resist-seeds` in place of `node seeds/bin.mjs`.

   ```sh
   node seeds/bin.mjs https-token --manifest "$grant" --script "$script" --out "$state/seed-https.token"
   ```

2. Use the owning release’s secret manager to supply the file contents as the application Worker secret `RESIST_TOKEN`. Reserve that name for the wrapper. Keep the account master and operator credentials on the defender and operator machine. Each defender should have an independent master. Code holding this credential can submit observations and query admission for this script’s enrolled hosts. Trust the application code and its dependencies accordingly.

3. Wrap the application’s public default fetch handler in its existing build. Bundle the entrypoint and its imports with the owning Worker. This example assumes the standalone `resist-seeds` package is installed in the build. Copy the identity and hostnames from the approved manifest into trusted build configuration. Start the wrapper in observe mode.

   ```js
   import app from './worker.mjs';
   import { protectSeed } from 'resist-seeds/inline';

   export * from './worker.mjs';
   export default protectSeed(app, {
     transport: 'https',
     accountId: '0123456789abcdef0123456789abcdef',
     service: 'example-defender',
     adminHost: 'example-defender.example-account.workers.dev',
     script: 'example-seed',
     hosts: ['app.example.com'],
     mode: 'observe'
   });
   ```

4. Include `global_fetch_strictly_public` in the **calling application's** effective Cloudflare compatibility flags for same-account calls to the defender on workers.dev. Preserve the application's other flags. Check the uploaded producer metadata. Run Edit Run’s first-party deploy kit can add this flag, while a Business artifact built from authored configuration needs it in that configuration. The flag changes all the caller’s global fetches. Review existing same-zone origin fetches for loops. A defender acting as a same-host Cloudflare Route needs private-origin fetch routing. Leave the strictly-public flag disabled on that defender. [Cloudflare Worker fetch](https://developers.cloudflare.com/workers/runtime-apis/fetch/) · [Fetch compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public)

5. Release the observation build through the owning application’s normal process. Collect the new app receipt and refresh the defender in `observe` mode using a fresh fleet proposal and the last verified defender receipt. After the controller verifies the new serving release, visit a guarded path on each enrolled hostname and check the edge transport and detector timestamps. [Defender update procedure](../INSTALL.md#update-the-defender-after-an-app-release-or-a-mode-change)

6. To enable admission, first keep the defender in `observe` and release the application with `mode: 'enforce'` in the wrapper configuration. That build starts asking the defender before the origin runs. Check normal public behavior and collect the release receipt. Rerun `fleet` against the current release. Set the intended target to `enforce` in the fresh, unapproved proposal and use `pin` to verify the currently serving deployment and version. After approval, update the defender using the last verified defender receipt. [Defender update procedure](../INSTALL.md#update-the-defender-after-an-app-release-or-a-mode-change)

7. After a fresh controller check confirms the pins and grants a lease, send a benign request through the wrapper on **each** enrolled host. Run `doctor` against the newly installed grant. The default checks each script according to its approved mode. Target status shows the latest accepted admission call by hostname. The private doctor receipt identifies any unconfirmed hosts by their positions in the grant. Verify the public responses too. A ledger receipt confirms the call reached the defender. A client timeout or a path that bypasses the wrapper can still leave traffic unprotected.

## Scope and behavior

The wrapper preserves the application request and response streams. Platform assets or other paths served before its fetch handler bypass it. Enroll a public Cloudflare ingress where the platform supplies visitor address metadata. Untrusted private callers that can synthesize a request with platform metadata make that entrypoint unsuitable for attribution. The guard skips unattributable requests, recognized Worker subrequests and pseudo IPv4. It ignores forwarded-address headers. The defender takes no visitor identity from its own HTTP request headers. [Cloudflare ingress headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)

Ordinary browser requests continue through the application handler. The wrapper makes fresh outbound POST requests to three fixed paths on the approved administrator hostname. It transmits the enrolled script and host, a keyed digest of the original script, host, method, path and actor, and the existing bounded event fields. The public request’s query string, cookie, authorization, body and raw client address stay outside that projection. Cloudflare may attach its own transport metadata to subrequests. The ingress ignores it. Application-level gap logs contain fixed signal names and counts.

The HTTPS credential is scoped to the account, defender service, administrator hostname and enrolled script. Requests use a new nonce and a keyed proof over that identity, method, path, content type, timestamp and exact UTF-8 JSON body. The defender accepts bounded JSON bodies up to 1 KiB, checks the schema, and consumes each nonce once in the script's Durable Object. Proofs expire after ten seconds, with up to two seconds of forward clock skew. Each script allows at most 8,192 unexpired deliveries. A full window rejects new deliveries until space is available. Signed responses bind the result to the individual request. Redirects are refused. The signing credential stays inside the owning Worker. The ingress exposes admission, repair authorization and observation only. The defender’s existing policy owns all enforcement and model decisions.

Observe mode reports background events after the application responds. Enforce mode waits up to 200 ms for an admission decision. A response that sets a cookie and explicitly allows shared caching can require a second check of up to 200 ms. The asynchronous record deadline is three seconds. Missing credentials, timeouts, bad proofs or unavailable service preserve the origin behavior for the affected operation and can leave a gap in coverage. Each transport call consumes a Worker subrequest and invokes the defender and its target Durable Object.

The named `SeedIngress` service binding uses `transport: 'rpc'` (the wrapper default) and the `inline-token` credential. Select HTTPS explicitly and use `https-token` for it. Detach an inline installation by reverting the wrapper in the owning release and removing its scoped secret. Pausing or removing the enrollment on the defender stops enforcement. Removing the enrollment also rejects incoming HTTPS deliveries.
