# Read defence evidence in Resist

Open the [hosted Resist dashboard](../site/deploy/README.md) in your browser for the latest scheduled account reading. The optional local command opens a private session from an approved defender manifest, a one-Worker manager reader or a read-only Cloudflare account source. Use `--doctor` to render a self-contained HTML recording from saved defender evidence. [Seed defence operation and recovery](../README.md)

## Run the installed command

Use Node 22.13 or later and npm 10 or later. In an unpacked standalone release, run `npm ci` or `rer install` first. The installed `resist-seeds` executable accepts the commands below. From the root of an unpacked release, use `node seeds/bin.mjs view` or `npm run resist-seeds -- view`. With Run Edit Run, use `rer view --` followed by the same view options. For example, `rer view -- --help` shows the local command help.

Set `state` in the examples to your private state directory with mode `0700` outside every Git checkout. Keep input JSON and reader files at mode `0600` or stricter. Existing state directories and evidence can be reused. Use a fresh output filename each time you render HTML.

## Read a Cloudflare account

The hosted dashboard uses one minute scheduled Cloudflare reads. It opens privately from its dedicated site. For an optional account inspection on your computer, make `INVENTORY_TOKEN` and `ANALYTICS_TOKEN` available to the local command through your secret manager, then pass the selected account ID. Its usage form is `resist-seeds view --cloudflare ACCOUNT_ID [--bindings PRIVATE_FILE] [--port N]`.

```sh
resist-seeds view --cloudflare "$account_id"
resist-seeds view --cloudflare "$account_id" --bindings "$state/owner-bindings.json"
```

`--cloudflare` accepts one 32-character lowercase hexadecimal account ID. Both account views use `INVENTORY_TOKEN` with Workers Metadata Read-Only or Workers Scripts Read for that account and Zone Read for its zones. Inventory reads deployed Worker metadata, attached Custom Domains, zones and the workers.dev subdomain. `ANALYTICS_TOKEN` needs Account Analytics Read. The account GraphQL reads are `httpRequestsAdaptiveGroups` for edge host and country aggregates and `workersInvocationsAdaptive` for eligible Worker invocation totals. The queries select aggregate geography, security action, count and time groups, and Worker invocation metrics. Worker Routes, Pages and preview URLs are outside country attribution. The local viewer listens on loopback using the private launch process described below.

The local account viewer and the hosted `account` mode match eligible `run-<slug>.com` production Custom Domains to seed slugs. They also include each matched Worker's verified production Custom Domains and exact enabled workers.dev alias. Supported canonical forms include `www`, `demo` and `demo.test` prefixes. Other script-to-seed assignments require an owner binding. Hosted `bindings` mode requires an exact owner binding for each displayed Worker, including canonical deployments, and keeps account-wide roster counts out of the reading. The local inventory refreshes every three minutes. Hosted inventory renews on each scheduled collection and the previous reading's inventory authority expires after three minutes.

The private JSON supplied to `--bindings` has exactly two top-level keys, `accountId` and `targets`. Each target uses one of these exact forms:

```json
{
  "accountId": "ACCOUNT_ID",
  "targets": [
    {"script": "EXACT_WORKER_NAME", "seed": "lowercase-seed-slug", "revision": "WORKER_UPDATED_ON"}
  ]
}
```

```json
{
  "accountId": "ACCOUNT_ID",
  "targets": [
    {"script": "EXACT_WORKER_NAME", "seed": "lowercase-seed-slug", "workerId": "WORKER_PROVIDER_ID"}
  ]
}
```

`accountId` must equal the selected account ID. Each target has exactly `script`, `seed` and either `revision` or `workerId`. Use one unique exact Worker script name per target. Script names use 1–255 letters, numbers, underscores or hyphens. A seed is a lowercase slug of alphanumeric segments separated by single hyphens, with at most 128 characters. The `revision` form uses the Worker's current `updated_on` timestamp from Cloudflare inventory and must be refreshed after each Worker release. The `workerId` form uses the Worker's exact unique lowercase 32-hex provider object ID from current Worker metadata. It identifies the Worker separately from its name. Owners confirm this script-to-seed assignment. Cloudflare matches the selected account, exact script name and provider ID on each inventory read, so this form persists across routine code releases. The ID confirms provider continuity for that account and name. Owner project information still defines the assignment after a project change. The ID is checked privately and omitted from the viewer frame. Update `seed` when ownership changes and remove assignments that are no longer owned. A stale or conflicting binding is excluded from the live roster and contributes to the unmatched count in coverage. These owner bindings describe a read-only view scope and provide no enforcement authority. Cloudflare supplies current attached custom hostnames and verified workers.dev metadata during inventory refreshes.

Country origins use Cloudflare edge HTTP request aggregates over up to ten minutes. The window ends at least one minute behind the query time. The hosted browser fetches the latest stored reading and schedules no provider work. At first collection, the hosted window starts after verified ownership and grows as provider data settles. If an assignment changes, the new assignment waits until its eligible window is available. The local account session refreshes edge analytics every 30 seconds. Its initial lookback uses the current hostname assignments subject to revision bounds, and a change observed during the session needs a full window before reappearing. Counts can change while Cloudflare completes aggregation. A `sampleInterval` above one marks estimated counts. Read the displayed window, freshness and coverage before interpreting a quiet field.

Each observed country in the active reading has its own inlet in the dashboard. The field emphasizes selected and prominent origins with captions. Use **Origins by country** to search the full set or focus a country, and select a Worker to filter its country rows. Unrecognized locations appear as **Unknown location**. Animated threads illustrate aggregate volume, measured Cloudflare blocks and hostname attribution to Worker destinations within the active filters. Confirm delivery with the independent Worker or defender evidence appropriate to the task.

Cloudflare aggregates edge requests by hostname, country, `securityAction` and time bucket. Resist maps each hostname to its verified Worker and adds the relevant rows. Explicit `securityAction: block` contributes to the Cloudflare block count. If action data is incomplete, Resist can report a known lower bound while the full count stays unknown. An edge block may happen before a Worker runs. Use the separately activated defender's scoped receipts for Resist detections, holds and response actions.

Cloudflare invocation analytics provide separate completed five-minute totals for Workers without a Custom Domain after a three-minute settling delay. These totals describe script executions and carry no country attribution. A Worker without a verified public hostname can still have invocation readings. Missing rows remain unknown. Provider permissions, delays, sampling and query limits can yield partial or unavailable readings.

## Open a live session

The account operator selects an approved defender grant. Use the account's `REPAIR_FEED_KEY` from the secret manager for enrolled target status and the redacted feed. Use `ADMIN_KEY` only when account controller status and the broader approved feed are needed. The view gives `REPAIR_FEED_KEY` precedence when both are set. The broader key stays with the account operator. The view uses read requests against the defender identity and target scope from the grant. This live manifest session opens Resist with the approved defender receipts. Its scoped Worker invocation windows can appear under **Unknown location** because the defender telemetry has no country field. The `--reader` manager session stays within its single-Worker grant for status and receipts. For geographic readings use the hosted or local read-only account source.

```sh
resist-seeds view --manifest "$state/approved.json" \
  --discovery "$state/review/inventory.json"
```

`--discovery` is optional. Use the corresponding `fleet` discovery receipt for verified catalogue names where available. Read its timestamp alongside the live check. Without controller access, account-wide state is unavailable.

For a business sharing the account, the operator confirms ownership and issues a short-lived reader for each approved Worker. Hand over each private directory through the business's credential channel. The directory must be owned by the local reader's OS user and contain `grant.json` and `reader.key`. Open one authorized Worker per view. The manager sees that Worker's mode, pause state, check and lease, and scoped alert, action and repair receipts in Resist. Account summaries, doctor readiness, traffic quantities and country origins are not part of this reader. [Manager reader guide](../alerts/README.md)

```sh
resist-seeds view --reader "$state/manager-reader"
```

Leave the command running in the foreground. In your browser's Open File dialog, select the local HTML path printed as `launchFile` within two minutes, or sooner if the reader expires first. The file holds a one-use grant and is removed when claimed. Keep it private. The session listens on `127.0.0.1` at an automatically selected port and lasts up to four hours, bounded by a manager reader's expiry. Use `--port N` to choose a specific free local port. Restart the command to get a fresh launch file after expiry or to open a new browser session.

Use the browser on the same computer as the command. The browser reads the local server, which reads authorized defender status and receipts. Keep the listener on loopback and keep the launch file and browser profile under the operator's control. An operator session keeps the last hour of completed five-minute traffic windows it observes in memory. Scrub the timeline to compare reported Worker traffic across those windows. Unmeasured intervals remain unknown. The session discards a Worker’s retained windows when its enrollment loses verification or changes. Known hold expiries prompt a scoped status read to collect the closing receipt. Closing the browser tab leaves the foreground command running. Press `Ctrl+C` to close the server and remove its temporary launch directory.

## Open recorded evidence offline

Save the JSON output from `resist-seeds doctor --manifest "$state/approved.json" --out "$state/health.json"`. Add `--include-usage` to record available ledger usage. The doctor contacts the defender. A receipt can describe an incomplete check even when the doctor exits with a nonzero status. The `view` command below reads local files, writes a private HTML file and exits. Open that output directly in your browser. It works offline without a server or credentials. [Doctor guide](../doctor/README.md)

```sh
resist-seeds view --doctor "$state/health.json" \
  --manifest "$state/approved.json" \
  --discovery "$state/review/inventory.json" \
  --metrics "$state/metrics-first.json" \
  --metrics "$state/metrics-second.json" \
  --out "$state/defence.html"
```

Only `--doctor` and `--out` are required. When supplied, the manifest filters the displayed doctor targets and checks a metrics receipt's manifest reference when present. Use discovery, manifest and metrics from the same defender identity.

The generated HTML embeds a frame derived from the supplied doctor, manifest, discovery, metrics and isolated exercise evidence. It uses the recorded view and opens offline without an API connection or credentials. The recorded view does not add Cloudflare country origins.

To include traffic, collect private JSON before running the doctor check. Run `resist-seeds metrics --manifest "$state/approved.json" --out "$state/metrics-first.json"` for the latest completed five-minute Worker window. Save successive windows under different filenames. Pass up to 288 `--metrics` files covering the 24 hours leading up to the doctor check. Windows outside that span are omitted. A missing row leaves that Worker's request volume unknown. Totals sum only the targets with reported values and retain the window bounds and sampling flag.

### Make a company-scoped recording

For a company-scoped handoff, use the company's approved single-Worker grant and its separate `TARGET_STATUS_TOKEN` to collect a target-only receipt. This example assumes `company_script` holds the exact approved Worker name and that the status token is available through the company's secret manager. Render just that receipt and share the resulting file through the private channel for that company. [Company status-reader procedure](../doctor/README.md#shared-account)

```sh
resist-seeds doctor --manifest "$state/company-grant.json" \
  --script "$company_script" --status-reader --include-usage \
  --out "$state/company-health.json"
resist-seeds view --doctor "$state/company-health.json" \
  --out "$state/company-defence.html"
```

### Attach an isolated exercise

Use `--isolated FILE` with a verified hosted exercise receipt carrying linked outcome receipts. The view marks the exercise as isolated and exposes the recorded hold, expiry, limited requests and repairs when evidenced. Those outcomes apply to that exercise. Keep the original evidence JSON and rendered HTML private. The HTML embeds the scoped projection and can be inspected by anyone with the file.

## Read saved evidence

- **Defence** opens at the latest available evidence with labels, orbits and signals visible. The 3D field places enrolled Workers by script name and overlays observed activity. Drag to orbit, use the zoom controls, pinch or hold `Ctrl` or `Command` while scrolling to zoom, and select a label or marker to inspect its Worker. The field controls also reset the camera, expand the field, pause motion and toggle layers. The renderer uses Canvas 2D when WebGL 2 is unavailable and respects the browser's reduced-motion setting. Use **Seeds** or application search to inspect Workers by keyboard or while the field is hidden.
- **Activity** lists retained, scoped receipts and supports search, channel filtering and sort order. Alerts, active holds, actually limited requests and repaired responses have distinct evidence. A feed gap means earlier receipts may be missing. The evidence timeline lets you scrub or play available times in UTC and return to the latest evidence. In replay, readiness still describes the displayed frame's check time. Use the freshness labels and the [readiness definitions](../doctor/README.md) when interpreting the display.
- **Usage** opens at 24h and offers 1h and 7d controls. Read the evidence source and exact time bounds. Use **Earlier observed** for usage saved with a doctor receipt. Ledger observations supply available guard, detector and model counters, model latency and received tokens. Older doctor receipts can leave usage unknown. Measured Worker invocation windows are a separate traffic source. The USD model estimate uses recorded token quantities and applicable rates. Worker and Durable Object billing can remain unknown. Supply `--rates FILE` with private JSON to override exact model rates or add optional USD estimate budgets. [Usage and cost guide](usage/README.md)

## Stop or remove the local view

End a live manifest, manager or Cloudflare session with `Ctrl+C`. Remove local recordings and reader copies according to your retention policy. If you installed the CLI globally from the release archive, remove it with `npm uninstall -g resist-seeds`. For an unpacked copy, remove that local install directory after preserving any receipts you need. Closing a manifest or manager view leaves its deployed defender operating. To retire the defender, restore the origin first and follow the [recovery and removal procedure](../README.md#stop-recover-and-re-approve).
