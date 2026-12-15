# Resist operator guide

Open the [Resist dashboard](site/deploy/README.md) for private Cloudflare account readings in the browser, including country origins. Install it as a dedicated Worker and D1 database for a [paired Run Edit Run Business](skills/resist-seeds/business-site.md) or for an independent Cloudflare account operator.

Run one standalone defender Worker per Cloudflare account. Each business can manage it through its existing release process or agent. It discovers Workers through account APIs and holds separate SQLite Durable Object state for each enrolled script. It can watch a script through scheduled analytics and Tail delivery. Traffic controls require a verified route in front of the origin or an inline adapter using a named binding or signed HTTPS.

Start with the [self-hosting guide](INSTALL.md). The [business agent skill](skills/resist-seeds/SKILL.md) covers installation, monitoring and recovery. For a company release, [reconcile owner receipts](fleet/README.md), [deploy with custody checks](deploy/README.md) and [verify actual coverage](doctor/README.md). An inventory match or deployment receipt alone establishes no traffic coverage.

## Prepare the account

Use Node 22.13+ and install the pinned Wrangler with `npm ci` at the standalone package root. Enable the account's workers.dev subdomain and choose a dedicated defender service. Run all commands below from the package root. Use a directory you own outside every Git checkout with mode 0700 and `umask 077`. Keep receipts, grants, packaged policies, secrets and cursor logs there. The CLI reads private manifest and receipt files with mode 0600 or stricter and requires new output paths.

Set these credentials through your secret manager. Use separate values and a separate scope for each account.

| Credential | Scope |
| --- | --- |
| `INVENTORY_TOKEN` | Workers Metadata Read-Only or Workers Scripts Read for the selected account, plus Zone Read for its zones. `discover` and `fleet` also read Worker Routes when checking a supplied route hostname. The account view reads deployed Worker inventory, Custom Domains, zones and workers.dev settings. Used by discovery, reconciliation and defender inventory. |
| `ANALYTICS_TOKEN` | Account Analytics Read for Workers invocation and Cloudflare edge HTTP request aggregates used by the account view, `metrics` and the defender. The defender's periodic perimeter rollup also needs Zone Analytics Read on enrolled zones. |
| `IP_KEY`, `ADMIN_KEY` | Independent high-entropy secrets of at least 32 characters. The defender uses the first for traffic scope signing and the second for operator authentication. Use `IP_KEY` locally only to derive inline tokens. |
| `CLOUDFLARE_API_TOKEN` | Kept with the operator or release system. Scope to the named defender when available. Initial Worker creation may require account-level Workers edit permission. Keep deployment credentials out of the defender. |
| `ROUTES_READ_TOKEN`, `ROUTES_WRITE_TOKEN` | Local Workers Routes Read and a separate short-lived Workers Routes Write token for the selected zone. Supply the writer only for apply or detach. The provider permission is zone-wide and the CLI checks the exact hostname. |

Set a distinct `REPAIR_FEED_KEY` when deploying if the service will issue scoped manager readers or provide a feed to the trusted repair broker. Keep the long-lived key in the defender and with the operators responsible for issuance or repair. Give the release job its derived `REPAIR_STATUS_TOKEN` and separately approved release authority. The token can read only one script's status and remains valid until the master key changes or the script is removed. [Source repair guide](repair/README.md) · [Cloudflare permission reference](https://developers.cloudflare.com/fundamentals/api/reference/permissions/) · [Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/) · [Route API permissions](https://developers.cloudflare.com/api/workers/routes/methods/create/)

## Optionally inspect the Cloudflare account locally

For a short-lived inspection on the operator's machine, open Resist locally on loopback. It uses Cloudflare read-only inventory and analytics APIs. Provide the selected account ID and make `INVENTORY_TOKEN` and `ANALYTICS_TOKEN` available through the secret manager.

```sh
node seeds/bin.mjs view --cloudflare "$account_id"
```

The inventory read lists deployed Worker scripts and metadata, attached Custom Domains, account zones and the account workers.dev subdomain. It needs Workers Metadata Read-Only or Workers Scripts Read, and Zone Read for the account's zones. The analytics read needs Account Analytics Read for `httpRequestsAdaptiveGroups` and `workersInvocationsAdaptive`. Route Read is used by `discover` and `fleet` when they check an explicitly supplied route hostname.

Eligible `run-<slug>.com` production Custom Domains classify a Worker to a seed automatically. The viewer includes the Worker’s other verified production Custom Domains and its exact enabled workers.dev alias. Use the optional owner binding for Workers whose seed is not established by a canonical host. Keep it private. Choose a revision-pinned assignment that refreshes after releases or an owner-confirmed provider ID assignment that persists across routine code releases. The [Resist view guide](view/README.md#read-a-cloudflare-account) documents the binding schema, time windows, attribution and filters.

## Discover and approve

Set `account`, `service`, `state` and `catalogue` to the Cloudflare account ID, defender service name, absolute private directory and owning catalogue JSON. Add `--route-host HOST` to discovery for each hostname served by an exact existing `HOST/*` Worker Route without a scheme. Discovery checks for conflicting route assignments. An exact script ID can still enroll for scheduled observation when an HTTP hostname cannot be verified. `--admin-host HOST` can pin the expected workers.dev operator hostname.

```sh
node seeds/bin.mjs discover --account "$account" --service "$service" \
  --catalogue-file "$catalogue" --out "$state/inventory.json"
node seeds/bin.mjs propose --discovery "$state/inventory.json" \
  --catalogue --out "$state/proposed.json"
```

Review missing seed surfaces, verified aliases, undeployed scripts, quarantined domains and archived lineages with live deployments. Reconcile every unassigned or unknown Worker with the owning deployment records, including business installations and paired site Workers. The catalogue option selects associated Custom Domains for known current seeds. Add repeated `--script ID` or a private `--script-file FILE` with one exact script ID per line for separately identified installations. In accounts without a catalogue, omit `--catalogue-file` and `--catalogue` and use that explicit selection. It also includes verified workers.dev and supplied route associations. A script with no proven HTTP hostname can be enrolled for observation. Cloudflare Pages Projects and dispatch namespaces require separate inventory and coverage work.

For company-owned deployments, set `company` to the exact owner label and `receipt_input` to the owner's private export or receipt directory. The receipt importer independently checks the current serving deployment and version, host associations and paired page ownership. Review its hold report and any observe-only grant before adding those scripts to the account manifest. Resolve duplicate or conflicting entries with fresh provider and owner evidence. [Receipt importer](receipts.mjs)

```sh
node seeds/bin.mjs receipts --discovery "$state/inventory.json" --company "$company" \
  --receipt "$receipt_input" --out "$state/owner-check"
```

Review deployment ownership, account, admin hostname, exact script ID, provider revision, hostnames and mode. Keep `"mode": "observe"` for the first rollout. For promotion, obtain a fresh proposal after the app is serving its new release. Copy the proposal to a private draft, leave `"approved": false` and set only the selected targets to `"mode": "enforce"`. Run `pin` to check their current scope and record `deploymentId` and `activeVersion` from the single version serving 100% of traffic. A split deployment, a stale revision or a mismatched pin holds the proposal. [Defender update procedure](INSTALL.md#update-the-defender-after-an-app-release-or-a-mode-change) · [Cloudflare deployment identity](https://developers.cloudflare.com/api/workers/deployments/methods/list/)

```sh
node seeds/bin.mjs pin --manifest "$state/enforcement-draft.json" --out "$state/pinned.json"
```

The owner records consent in a private copy with `"approved": true` after reviewing the exact proposal or pinned draft. Preserve the reviewed inputs and record who authorized the manifest through your release process.

```sh
grant="$state/approved.json"
node seeds/bin.mjs validate --manifest "$grant" --out "$state/validation.json"
node seeds/bin.mjs metrics --manifest "$grant" --out "$state/metrics.json"
node seeds/bin.mjs build --manifest "$grant" --out "$state/worker"
WRANGLER_SEND_METRICS=false ./node_modules/.bin/wrangler deploy --dry-run \
  --config "$state/worker/wrangler.json" --outdir "$state/worker/dry-run"
```

`validate` and `metrics` can also check a proposal before approval. Use a fresh provider read before release. For an observe-only manifest, `validate` and `build` accept `--discovery FILE` for a local comparison. An enforce target requires live inventory and serving-version verification for either command. `metrics` reports the latest completed period and which scripts have no rows. Missing rows, delayed data and sampling leave coverage uncertain.

To bring inventory and aggregate telemetry into a local SQLite observation store, use the original discovery, the matching observe manifest and the metrics receipt from that exact manifest. The import writes a private graph and gap report. It grants no traffic authority. [Evidence importer](evidence.mjs)

```sh
node seeds/bin.mjs evidence --discovery "$state/inventory.json" --manifest "$grant" \
  --metrics "$state/metrics.json" --db "$state/observations.sqlite" --out "$state/graph.json"
```

## Deploy and confirm observation

The guided deployer uses the locked Wrangler. It verifies custody before updates, sends only the resident secrets to Cloudflare, and records independent serving and operator readbacks. Keep the deployment credential separate. The first command below is a dry run. Use the second only for an authorized initial installation. For subsequent deployments supply the previous verified receipt with `--previous`. Read the [recovery procedure](deploy/README.md) after any interrupted operation.

```sh
node seeds/bin.mjs deploy --manifest "$grant" --out "$state/rehearsal"
node seeds/bin.mjs deploy --manifest "$grant" --apply --out "$state/initial"
```

Set `admin` from independently verified Cloudflare account and service metadata, and `script` to an exact selected ID. The CLI checks the supplied host against the approved grant before sending the bearer.

```sh
node seeds/bin.mjs check --manifest "$grant" --admin-host "$admin"
node seeds/bin.mjs status --manifest "$grant" --admin-host "$admin"
node seeds/bin.mjs target --manifest "$grant" --admin-host "$admin" --script "$script"
node seeds/bin.mjs alerts --manifest "$grant" --admin-host "$admin" --after 0
node seeds/bin.mjs watch --manifest "$grant" --admin-host "$admin"
```

Confirm an unauthenticated status request returns 401. Review `status` for a recent scheduled heartbeat, a completed delivery cycle, matching inventory and serving versions, missing sources and ledger delivery gaps. The operator check has its own heartbeat. Check each target's current `validUntil` and fresh per-source receipts after wiring. Use independently approved, harmless traffic to establish the first edge and Tail receipts. A passing health probe covers that request only.

`watch` emits one JSON object per line. Script events include the exact script, opaque event ID, timestamp and structured incident, action or response repair fields. Persist the last processed cursor per defender and use `--after CURSOR` to restart. Ctrl-C exits the watch. The account feed retains up to 2,048 events and reports expired or ahead-of-feed cursors as `stream-gap`. `missingBefore` signals missing events from a script. Reconcile a gap against target status and the relevant deployment before relying on that interval. Start with one reader per defender and fan out downstream as needed.

If two independently verified scripts begin qualifying holds within a minute, the account feed emits a `cross-seed-origin-denials` warning. It records the two script names and times. The timing alone establishes no shared cause or authority to change another script. Inspect each target’s own evidence. Warnings have a five-minute cooldown. The release broker receives a cursor without the account-level details.

A completed check can emit one admin-only `coverage-change` event. The first complete inventory establishes a baseline for listed Workers. Later events count changes such as newly unassigned Workers, revision or serving drift, and recovery. Each event includes up to eight script examples. Consult `status` for the full roster. An inventory outage alerts once and preserves the previous roster for comparison when inventory recovers. The release broker sees only the account-event cursor.

To check a deployment after the scheduled cycle, run the health command. It writes the report even when required evidence is missing. The local HTML contains deployment details and should stay with the right operator.

```sh
node seeds/bin.mjs doctor --manifest "$grant" --out "$state/health.json"
node seeds/bin.mjs report --doctor "$state/health.json" --out "$state/coverage.html"
```

Open the private defence view to inspect enrolled Workers, recent receipts, coverage and available usage. Use `view --manifest` for a live operator session or `view --doctor` to render saved evidence as offline HTML. The live viewer reads the deployed defender. [Defence view guide](view/README.md)

## Run a shared account

Install `REPAIR_FEED_KEY` on the defender and load the same key in the issuer's environment. If the defender is already installed, add the key with an update using the last verified deployment receipt. Issue a time-limited alert reader using `manager-grant` against the current grant for each approved Worker and deliver it through the business's secure credential channel. The manager can use `manager-status` and `manager-watch` without access to provider credentials, other companies or traffic controls. Issue a new reader after the enrollment changes. [Manager reader guide](alerts/README.md)

The business manager can also open `resist-seeds view --reader "$state/manager-reader"` with the issued package. Each view uses one Worker reader. [Defence view guide](view/README.md#open-a-live-session)

## Wire traffic and Tail

**Same-domain route.** Set `seed_host` to an exact enrolled hostname already served by the same account's active Worker Custom Domain. The route runs first and forwards the original request to that Custom Domain. Keep `global_fetch_strictly_public` disabled on the defender. Serialize changes with the origin and zone owners. The plan checks exact ownership, both serving versions, a fresh unpaused defender enrollment, route overlap, and a public 2xx `/health` response. Use `--health-path /` only when the homepage is the approved read-only health check. If the zone has unrelated routes, review them before using `--allow-other-routes`. Matching wildcards, path exceptions and existing routes on the host cause refusal. [Cloudflare route precedence](https://developers.cloudflare.com/workers/configuration/routing/routes/) · [Fetch compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public)

```sh
route_receipt="$state/route.sqlite"
node seeds/bin.mjs wiring plan --grant "$grant" --host "$seed_host" --receipt "$route_receipt"
node seeds/bin.mjs wiring apply --grant "$grant" --host "$seed_host" --receipt "$route_receipt"
node seeds/bin.mjs wiring readback --grant "$grant" --host "$seed_host" --receipt "$route_receipt"
```

`apply` adds one `<host>/*` mapping. Retain the original grant and SQLite receipt for its provider route ID and baseline health. Use a distinct receipt per hostname and registration. The existing DNS and Custom Domain are the recovery path.

**Inline entrypoint.** Use this in the owning seed's normal release when a same-domain route is unsuitable. Set this module as the seed Worker's main entrypoint. Install the standalone Resist package in the seed’s build project and bundle `resist-seeds/inline` with the Worker. The original module exports the seed handler.

```js
import app from './worker.mjs';
import { protectSeed } from 'resist-seeds/inline';

export * from './worker.mjs';
export default protectSeed(app, {
  script: 'example-seed',
  hosts: ['app.example.com'],
  mode: 'observe'
});
```

In the seed's effective Wrangler configuration use the named entrypoint on the same account's defender. Reserve these binding names in the seed. Set the output of `inline-token` as the seed's secret `RESIST_TOKEN` through its release secret manager. The token is scoped to one account and script. Keep the HMAC master key on the defender and in operator custody. [Cloudflare named service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/#named-entrypoints)

```toml
[[services]]
binding = "RESIST"
service = "example-defender"
entrypoint = "SeedIngress"
```

```sh
node seeds/bin.mjs inline-token --manifest "$grant" --script "$script" \
  --out "$state/inline.token"
```

Replace the example names with the approved values. Use the reviewed host list. To promote, release the wrapper with `mode: 'enforce'` while the defender still observes. Refresh the defender with the newly serving app release and verify admission per enrolled host. Enable enforcement only for trusted public Cloudflare ingress. Check that untrusted private callers cannot reach the guarded default fetch entrypoint, since a private binding can construct its own request metadata. Trust the seed code and dependencies with their own script-scoped token. The guard requires Cloudflare colo and client-IP metadata and refuses attribution for recognized Worker subrequests and pseudo IPv4. Choose one traffic guard per host. A platform asset path that bypasses the inline fetch handler bypasses its coverage. [Defender update procedure](INSTALL.md#update-the-defender-after-an-app-release-or-a-mode-change) · [Cloudflare ingress headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)

**Signed HTTPS.** For a deployment process that accepts Worker code and secrets but cannot install a named binding, use the [HTTPS inline guide](edge/README.md). The [producer command](producer/README.md) generates a wrapper and artifact options for the existing Run Edit Run release process. The producer uses an exact operator hostname, a separate script-specific credential from `https-token` and signed request and response data. Verify the producer’s effective fetch compatibility flags and confirm the existing app routes still work. Keep the defender’s same-domain route setting separate.

**Tail producer.** Run the following read-only plan, then make changes in the owning producer release. Append `{"service":"<defender-service>"}` to its effective `tail_consumers` array and preserve every existing entry. Confirm the actual uploader sends that setting. Tail Workers require Workers Paid or Enterprise. After release, recheck the revision, read back the producer settings and confirm the defender receives a fresh, attributable observation for that producer. Review missing or stale receipts even when the subscription is configured. [Cloudflare Tail Workers](https://developers.cloudflare.com/workers/observability/logs/tail-workers/)

```sh
node seeds/bin.mjs wiring tail-plan --grant "$grant" --script "$script" \
  --out "$state/tail-plan.json"
```

## Effects and limits

- A verified enforce target can temporarily return 429 with `Retry-After` to the same script, host, method, exact path and client network address. Query strings are excluded and clients sharing the same network address can share a scope. Only repeated origin 401/403 on POST, PUT, PATCH or DELETE can supply authorization-denial evidence for a hold. Signed-out reads yielding 401/403 remain observable and never trigger a hold. Repeated origin 429 can qualify on reads and mutations. The deterministic brake requires eight trusted denials across one second. A valid model decision can act after four across 500 ms. Holds last up to 30 seconds under a fresh inventory grant, with per-script budgets and cooldown.
- A response with Set-Cookie and an explicit shared-cache grant creates a structured observation. In enforce mode a fresh grant can tighten the outgoing response to `Cache-Control: private, no-store`, remove the targeted CDN and surrogate cache directives and remove Expires. The response status, cookies and body are preserved. Missing attribution, pause or unavailable authorization prevents the outgoing change. Existing caches and origin configuration require independent recovery if affected.
- Service errors, surges, Tail observations and periodic aggregates can raise incidents. They cannot authorize a traffic hold. The guard forwards to the origin when attribution or admission is unavailable. Coverage gaps are visible in source status or sanitized diagnostics. On the routed Worker, a hostname absent from its compiled policy can return 404 while the route still points at it.
- The hosted model is Meta Llama 3.3 70B via the account's Workers AI binding. It receives bounded counts, an opaque incident ID and enum metadata. It has no traffic payloads, credentials or tools. The ledger validates the schema and checks current authority before acting. Late, invalid or unavailable decisions have no effect. The current model budget is up to 24 calls per account per five minutes. Diagnose excess or missing model coverage through target status. Hosted model availability and latency need live verification. [Model card](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) · [Workers AI JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/)
- The defender retains opaque scope keys and minimized receipts without raw addresses, paths, headers or bodies. Its build disables invocation logs. Review producer logging and provider settings separately, since those surfaces can expose request details. [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- The scheduled perimeter rollup reads terminating Cloudflare security actions for enrolled, verified hostnames in owned zones. At least 20 terminations in the same UTC minute in each of two or more zones can produce one authenticated account-level `multi-zone-waf` alert per five-minute window. Counts may be sampled estimates. `status.sources.perimeter` and each target's `coverage.perimeter` report gaps. The rollup can remain pending briefly after the inventory cycle completes. These alerts carry no traffic or source-change authority. [Cloudflare Security Analytics](https://developers.cloudflare.com/waf/analytics/security-analytics/) · [GraphQL sampling](https://developers.cloudflare.com/analytics/graphql-api/sampling/)
- The perimeter rollup and Workers metrics are periodic. Tail emits eligible named producer HTTP observations after execution. The defender has no full real-time WAF stream. Direct aliases and previews, non-HTTP events, unidentified Tail producers, platform asset paths, and unassigned or unmapped apps may lack coverage. At fleet size, confirm scheduled batches complete and watch for stale grants, dropped observations, per-script hotspots, provider sampling, quotas and cost. The account status is a point-in-time report. [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## Deploy an approved security fix

A [separate repair runner](repair/README.md) can promote a tested Worker version or a reviewed source release when a qualifying action is active. It checks the origin's denial evidence against the current enrollment. It uses an independent, time-limited publishing grant for the prepared Worker version and checks both the provider deployment and the application's reported version after publication. Reconcile the result through the owner's normal release receipts. The defender itself has no deployment credential.

## Stop, recover and re-approve

Pause an enrolled script to cancel its holds and stop new traffic effects. Verify per-script status and normal origin health. Pause leaves the defender in the request path.

```sh
node seeds/bin.mjs pause --manifest "$grant" --admin-host "$admin" --script "$script"
```

To lift only one active hold, take its ID from target status and release it.

```sh
node seeds/bin.mjs release --manifest "$grant" --admin-host "$admin" \
  --script "$script" --action-id "$action_id"
```

Resume only after the owner confirms trust and scope and a new inventory check shows the current grant. The CLI sends an enrollment fingerprint from the approved manifest. The server returns 409 if it differs from the deployed policy.

```sh
node seeds/bin.mjs resume --manifest "$grant" --admin-host "$admin" --script "$script"
```

Revision, serving version, deployment ID or host drift invalidates affected actions on reconciliation. An inventory lease lasts at most 15 minutes. Use fresh discovery, verify the exact new revisions and hosts, pin new serving identities for enforce targets and rebuild the defender. Follow the [standing release policy](fleet/README.md) when it applies. Otherwise record approval for the updated scope. Inline or Tail configuration changes and secret changes can also produce new versions. Recheck coverage after every seed release, including rapid redeployments and rollbacks. Attachment verification checks the versions in its route receipt. Plan detach and re-registration when changing those versions. [Cloudflare versions and deployments](https://developers.cloudflare.com/workers/versions-and-deployments/)

**Restore the origin before removing coverage or undeploying.** Detach with the original grant and route receipt. Teardown checks current zone custody and the recorded route ID, pattern and defender service. It can remove the owned route during an admin outage or serving-version drift. Confirm `readback` reports `detached` with `baseline-restored`. Removal can succeed even when the original Custom Domain or baseline health has changed. Treat any other recovery result as unresolved and check it with the origin owner. A fresh apply that fails verification attempts to remove its own new route.

```sh
node seeds/bin.mjs wiring detach --grant "$grant" --host "$seed_host" --receipt "$route_receipt"
node seeds/bin.mjs wiring readback --grant "$grant" --host "$seed_host" --receipt "$route_receipt"
```

If deletion returns an unknown outcome, start with `readback`. A confirmed removal and healthy origin complete recovery. If the unchanged owned route remains after the previous request deadline, an explicit detach can retry. For drift or a lost create acknowledgment, stop automated writes. Use Cloudflare audit and deployment history and the recorded route ID, if available, to establish custody. A matching name alone cannot prove custody. In the zone dashboard or scoped route API, match the exact route ID, hostname and defender service and confirm the original Custom Domain before removing the route. Check public health again afterward. Serialize recovery with the zone owner because the provider read and delete are separate operations. [Cloudflare route deletion](https://developers.cloudflare.com/api/workers/routes/methods/delete/)

For inline recovery, restore the owning seed's original entrypoint through its normal release and verify the public hostname serves it. Remove the seed binding and its secret as part of that release. Remove Tail consumers from the owning producer releases and verify settings before retiring the defender. Keep custody receipts and stop any authorized repair watcher using its own recovery procedure.

## Optional Apple assessment harness

On macOS 26 or newer with Apple Intelligence enabled, build the evaluator
from the repository root with Swift 6.2 or newer. Keep the executable and
[validated model packet](model/contract.mjs) in your private state directory.

```sh
swift build --product resist-assess
cp "$(swift build --show-bin-path)/resist-assess" "$state/resist-assess"
node scripts/seeds/local-model/assess.mjs "$state/resist-assess" < "$state/model-packet.json"
```

You can also compile directly with
`swiftc scripts/seeds/local-model/assess.swift -o "$state/resist-assess"`.
The local evaluator uses Apple FoundationModels. The dashboard and Worker
build and deploy without Swift. The hosted Worker uses Workers AI.
