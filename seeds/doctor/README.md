# Defender health checks

Run `doctor` against the **approved manifest used to deploy the defender**. Take the operator credential from the deployment's secret manager and pass it in the environment. Use a new output filename in a private directory outside Git. The receipt is created with mode `0600` and an existing file is protected from overwrite.

```sh
resist-seeds doctor --manifest "$grant" --out "$private/health-$(date -u +%Y%m%dT%H%M%SZ).json"
```

| Requirement | Passing condition |
| --- | --- |
| `manifest` (default) | Each script passes the requirement matching its approved mode. |
| `observe` | The current controller and scheduled inventory/metrics reads are healthy, enrollment matches and the controller completed delivery to the script. For a pinned target, the controller and live ledger must confirm that the exact approved deployment and version are serving. An unpinned observe enrollment uses its revision and hostname assignments. All modes require a current, unexpired ledger delivery bound to the exact approved enrollment. In an account check the account roster and target endpoint must agree on its generation, verification timestamp and lease. Older status responses that omit the confirmed ledger generation or the enrollment proof require a fresh check on an updated defender. A returned periodic row must be accepted by its detector. A successful query with no row is recorded as `no-row`. |
| `enforce` | The `observe` requirements plus enforce mode, an unexpired lease, an unpaused ledger, recently accepted Edge evidence, a recent admission call under that lease on every enrolled hostname and no recent detector drops. |
| `real-time` | Enforce scripts pass `enforce`. Observe scripts pass `observe` and show recently accepted Edge or Tail evidence without recent detector drops. |

Use `--require observe` during rollout while generating or waiting for representative traffic. For normal monitoring, use the default requirement or `--require real-time` when each observe script is expected to have a live source. A pinned observe enrollment receives a lease only after a single serving version and its deployment match both approved pins. A missing provider readback or drift ends the manager’s read access on the next check. After verification is restored, the operator can issue a fresh manager reader. Accepted Edge evidence confirms recent guard-to-detector delivery at script scope. Tail receipts confirm observation after execution. The checker reads status without generating traffic. The receipts cover only requests that reached the guard. A quiet script produces no live proof, so an expected live source without traffic remains unconfirmed.

An enforce-mode inline wrapper asks for admission before the origin runs. An observe-mode wrapper continues sending background records even when its defender is promoted. For inline promotion, release the enforce-mode wrapper while the defender still observes, pin the serving app release, then approve and deploy the enforce grant. After a fresh controller check, visit a normal guarded path on every enrolled hostname and run doctor. A same-host route uses the defender’s own enrolled mode.

The ledger coalesces admission timestamps for each authorized host over 30 seconds, storing the host’s enrollment slot and grant identifiers. Authenticated target status pairs the most recent timestamp with its enrolled hostname. Each new controller grant and each pause clears this evidence. Doctor requires a call from the past five minutes under the same grant generation and expiry, after serving verification. In the private receipt, `telemetry.admission.confirmedHosts` counts proven hosts and `unconfirmedHostPositions` lists one-based positions in the script’s manifest `hosts` array. A missing admission field on an older defender leaves enforcement unconfirmed. The evidence shows the ledger processed an admission call for the host. It cannot establish that the caller received the result within its deadline, obeyed it, or guarded every path. A credential holder can also submit a call for its enrolled host. Check real public behavior when validating an installation.

The Edge and Tail entries show the last transport receipt and last accepted detector event separately. Both must be in the past five minutes and agree within 90 seconds to count as recently accepted. Transport receipts are coalesced, and the producer event can precede its delivery. Periodic row acceptance uses the detector's completed-window watermark. Perimeter states describe the latest rollup for eligible owned zones. `no-zone`, `no-row`, `partial` and `pending` remain explicit, and the report keeps perimeter availability separate from script readiness. The receipt includes pause state, active hold counts and recent detector, model and hold budget pressure. It contains no actor data, credentials, action or alert IDs, raw activity, serving pins or enrolled hostnames.

The account check first verifies the exact defender identity with `GET /v1/status`, then reads each approved script once with `GET /v1/status/ID` at bounded concurrency. The doctor uses the provider readback recorded by the latest controller cycle and performs no direct provider queries. A post-cycle release can change the serving version before the next cycle sees it. Use a fresh receipt after the next scheduled cycle when verifying a release. A provider throttle or a controller generation change during the read can leave a target unconfirmed.

The default HTTP request budget is one account request plus one request per manifest target, with no retries. `--request-budget N` caps those requests across the entire check, reading enforce targets first. A controller identity failure stops target reads. Skipped targets are recorded as unconfirmed. Standard output is one compact JSON summary with the receipt path. Exit `0` means the requested level passed, `1` means the report contains unmet requirements, and `2` means a command, credential setup or private file error prevented a report.

## Shared account

A company with a single enrolled script can use an approved manifest containing just that exact enrollment and its `TARGET_STATUS_TOKEN`. The credential only reads that company's target. See the status token derivation in the [source repair guide](../repair/README.md).

```sh
resist-seeds doctor --manifest "$company_grant" --out "$private/company-health.json" \
  --script "$company_script" --status-reader
```

The scoped receipt checks the target's live ledger, enrollment and latest controller delivery to that target. Account schedule and cycle completion stay unknown, and the receipt contains no other targets or account totals. Exit status in this mode applies only to the selected script.

## Record usage for an offline view

Add `--include-usage` to an account check or a single-company check to save hourly counters from the verified targets already read by doctor. For a company on a shared account, use its single-target grant and status token.

```sh
resist-seeds doctor --manifest "$company_grant" --out "$private/company-usage.json" \
  --script "$company_script" --status-reader --include-usage
resist-seeds view --doctor "$private/company-usage.json" --out "$private/company-view.html"
```

The second command works offline without credentials. Open the HTML file locally to inspect recorded agent calls, token receipts and estimated model costs. Keep both files private. For an account-wide recording, run the first command with the full approved grant and `ADMIN_KEY`, omitting `--script` and `--status-reader`.

Each usage entry names an approved script, the ledger read time, the runtime model and up to 168 UTC hours of counters. Doctor includes it only when the enrollment matches and a fresh controller delivery confirms the serving lease. An unpinned observe target uses its verified observation lease. Denied reads, stale or mismatched enrollments, missing meters and unsupported packets leave the target’s usage unknown. The viewer preserves partial coverage when only some targets or token receipts are available. A quiet, verified meter can report zero calls. See the [usage and cost guide](../view/usage/README.md).
