# Deploy one account defender

Choose a dedicated service name in the Cloudflare account. Enable its workers.dev subdomain and confirm access to Workers AI, SQLite Durable Objects and cron triggers. Install the package's pinned dependencies. The CLI runs its installed Wrangler with Node. Publication supports Linux and macOS.

```sh
resist-seeds deploy --manifest "$state/proposal.json" --discovery "$state/inventory.json" --out "$state/rehearsal"
resist-seeds deploy --manifest "$state/approved.json" --out "$state/release-1" --apply
resist-seeds deploy --manifest "$state/updated-approved.json" --previous "$state/release-1/receipt.json" \
  --out "$state/release-2" --apply
```

From the checkout or unpacked package root, use `node seeds/bin.mjs deploy` in place of `resist-seeds deploy`. Use `--help` to print the command syntax. The input manifest and optional receipts must be private regular files with mode 0600 or stricter outside Git. Each invocation needs a fresh output directory under an existing private parent.

## Rehearsal

The default and explicit `--dry-run` both compile the Worker and record Wrangler's bundle size. An unapproved grant must be entirely observe-only. Its plan and generated README identify the rehearsal. The owner reviews exact targets, revisions, hosts, modes and any required serving pins, then records approval in a private manifest. The command never edits the input.

An observe-only dry run can use `--discovery` for offline comparison against a saved inventory. Without that flag the command checks current account inventory with `INVENTORY_TOKEN`. Online validation checks every supplied version and deployment pin against the single serving version, including pins carried by observe-only fleet grants. Enforce targets require both pins and a live check. An offline observe-only plan reports `pinVerification: unknown-offline` when the grant has pins. A plan with no supplied pins reports `no-pins`. Output includes `plan.json`, `worker/wrangler.json`, the compiled policy and `worker/dry-run/`.

## Publication credentials

Supply these separately through your local environment or secret manager. The CLI checks the values are distinct.

| Environment name | Scope and use |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Caller-side deployment credential for the selected account. The initial create needs Workers Scripts Write or Workers Admin with creation permission. Updates need permission to upload that Worker, publish it and configure its triggers and bindings. |
| `INVENTORY_TOKEN` | Account Workers and zone read permissions used for independent release checks and the defender's inventory. Include route-read access where the approved grant needs route proofs. |
| `ANALYTICS_TOKEN` | Account Analytics Read and Zone Analytics Read for the enrolled zones. |
| `ADMIN_KEY` | High-entropy bearer for operator checks and HMAC authentication of private release receipts, 32–2040 printable non-space ASCII characters. Retain the same admin key to authenticate earlier receipts and check key continuity. |
| `IP_KEY` | Independent HMAC master, 32–1024 printable non-space ASCII characters. Preserve it across updates for existing per-script bindings. |
| `REPAIR_FEED_KEY` | Optional separate reader key, 32–2040 characters. Continue supplying the same key on updates once enabled. |

Only the deployment token enters Wrangler's environment. The CLI supplies the Worker secrets as JSON to `--secrets-file` through an unlinked file descriptor, isolates Wrangler's home and config, disables its disk logs and telemetry, and suppresses its output. The signed receipt carries identity, policy, verification data and account-bound HMAC commitments to the ingress key and any enabled feed key. Updates compare those commitments before publication. Retain it in private custody. [Worker permissions](https://developers.cloudflare.com/workers/authorization/workers/) · [Uploading Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Apply, update and verify

`--apply` requires an approved grant. After a successful dry run it re-reads the inventory, checks every target and rechecks enforce pins. On first use it reserves a new Worker through Cloudflare's create endpoint and checks the immutable ID before publishing. A name occupied by a deployed or undeployed Worker is refused. [Create Worker](https://developers.cloudflare.com/api/workers/methods/create/) · [Get Worker](https://developers.cloudflare.com/api/workers/methods/get/)

An update requires the previous authenticated receipt, the same account, service, workers.dev hostname and immutable Worker ID, and the recorded single serving deployment, version and cron configuration. If a host disappears or changes producer, the CLI checks the defender's provider references and attached route patterns. Detach overlapping routes and relevant bindings through their owning release first. Deployment manages the defender Worker, its workers.dev settings and five-minute cron. Use the wiring commands separately for target routes, inline bindings and Tail.

Serialize every release for an account and service through one publisher, including dashboard and CI changes. Keep this exclusive window through the final readback. Two hosts can use the same prior receipt and both pass preflight. Wrangler addresses the final upload by service name, and the deployment API exposes no conditional write for an expected previous version. The CLI checks custody immediately before publication and again after publication. [Create Worker Deployment](https://developers.cloudflare.com/api/workers/deployments/methods/create/)

After upload, the CLI checks the immutable Worker and workers.dev association, reads back the configured cron, matches Wrangler's reported version with the single version serving 100%, checks that public status returns 401, runs the authenticated operator check and reads status. It matches the account, service, hostname, selected script modes and the runtime digest of the complete approved policy (including revisions, hosts and deployment pins), then rechecks the serving deployment. A verified release returns its new `receipt.json` and any operational gaps. Schedule, source, delivery and traffic coverage can still be incomplete. Inspect `resist-seeds status` for details.

## Interrupted or uncertain releases

| Last durable record | What to do |
| --- | --- |
| `plan.json` | Compilation finished. Check command output for any later error. |
| `attempt.json` | A reservation or publication might have reached Cloudflare. Check account audit history, immutable ID, versions, serving deployment, cron and workers.dev settings before a further write. |
| `reservation.json` | Cloudflare confirmed creation of this immutable Worker. Publication can still have an unknown outcome. Preserve the reservation and inspect the provider history. |
| `uploaded.json` | Wrangler reported a specific version. To finish independent checks use the same approved grant, a fresh directory, `--apply` and `--previous /path/to/uploaded.json`. This path requires the original grant including its observation timestamp and uses only INVENTORY_TOKEN and ADMIN_KEY. It reads back the recorded version and exact runtime policy. Subsequent target drift or unavailable inventory appears in the recovered custody receipt as a coverage gap. A later publication requires a separately approved grant that passes fresh checks. |
| `verification-gap.json` | The file identifies the failed verification stage, with the recorded Worker ID and version. Retry verification with the associated uploaded receipt. |
| `receipt.json` | Independently verified. Retain this file for the next update. |

An error after reservation can leave an undeployed Worker. An upload or trigger error can leave a changed serving version. The CLI performs no provider deletion, automatic rollback or blind re-publication. Use a verified receipt for ordinary updates and coordinate any audit-based recovery or credential rotation with the account owner.
