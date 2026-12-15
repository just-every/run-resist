# Install and operate Resist

Resist is a private browser dashboard. A dedicated Cloudflare Worker attempts collection every minute and stores the latest reading and native owner authentication in its own D1 database. The site keeps collecting when the browser or operator's computer is closed. Installation requires a Cloudflare account with workers.dev, Workers, D1 and Cron Triggers. Opening the dashboard requires a browser and the site's owner session.

| Installation | Scope | Entry point |
| --- | --- | --- |
| Paired Run Edit Run Business | `bindings` limits the dashboard to the exact Workers verified as belonging to that Business in its own Cloudflare account. Each Business has a dedicated Worker and D1. | Open **Resist** in Business **Tools** after verification and registration. [Paired Business handoff](../../skills/resist-seeds/business-site.md) |
| Independent Cloudflare account operator | `account` explicitly includes eligible canonical `run-<slug>.com` deployments plus exact owner bindings in one account. Use `bindings` for only explicitly selected Workers. | The installer claims the native owner. Use the CLI to mint the first owner sign-in link. |

The dashboard serves its own workers.dev origin and reads provider aggregates. Deploy and verify the [seed defender](../../INSTALL.md#install-the-defender) separately for Resist detections, holds, repairs and protection. The [optional local viewer](../../view/README.md) also opens existing defence receipts or a short-lived manager reader.

## Prepare the release and grant

Run these commands from the checkout using Node 22.20.0 and npm 10 or later on Linux or macOS. Install dependencies with `npm ci`. The site command builds the Worker and combined schema from the original Resist and pinned Run Edit Run Base source in this checkout.

If you use Run Edit Run, the release's `OPERATIONS.md` shows how to draft the grant from provider inventory, build, deploy and preview locally.

```sh
npm ci
node seeds/bin.mjs site --help
umask 077
state=$(mktemp -d "$HOME/resist-site.XXXXXXXX")
site_grant="$state/site-grant.json"
```

Save a private, regular file at `$site_grant` with mode 0600 or stricter. Set the exact selected Cloudflare account ID, fresh Worker and D1 names, canonical HTTPS workers.dev origin and native owner's lowercase email. Use `https://<worker>.<account-subdomain>.workers.dev` with no trailing slash or path. The deployer matches this origin to provider metadata. This template uses placeholders. Replace them privately before running the commands.

```json
{
  "version": 1,
  "approved": false,
  "accountId": "ACCOUNT_ID",
  "service": "private-resist",
  "database": "private-resist-db",
  "origin": "https://private-resist.ACCOUNT_SUBDOMAIN.workers.dev",
  "ownerEmail": "owner@example.com",
  "scopeMode": "bindings",
  "bindings": {
    "accountId": "ACCOUNT_ID",
    "targets": [
      {"script": "EXACT_WORKER_NAME", "seed": "owned-seed", "workerId": "WORKER_PROVIDER_ID"}
    ]
  }
}
```

Use the same account ID in both places. Verify the script name and immutable provider ID against current metadata and the owner's release evidence. A `revision` binding may use the Worker's exact `updated_on` timestamp instead of `workerId`. It ceases to match after the next Worker release. A provider ID binding survives routine releases while the owning project and provider identity are the same. See the [binding schema](../../view/README.md#read-a-cloudflare-account).

`bindings` is the default and requires a binding even for an eligible canonical hostname. Include at least one verified target on first apply. For a paired Business, add the exact `businessId` from the paired profile using the [Business instructions](../../skills/resist-seeds/business-site.md). `account` includes the eligible canonical deployments even when `targets` is empty. Both modes exclude conflicting bindings. A shared hosting account's account-wide reading is for its account operator. Give each Business its own bindings-scoped installation.

## Supply credentials for apply

Load independent credentials into the applying process from your secret manager. Keep the grant, outputs and receipts under an operator-owned directory with mode 0700 outside Git. Keep secrets out of grant JSON, command arguments, shell history, recordings and reports.

| Credential | Use and minimum scope |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Deployment credential for the selected account with Workers Scripts Write and D1 Write. It stays with the operator. Read-only verification can use a separate account credential with Workers Scripts Read and D1 Read. |
| `INVENTORY_TOKEN` | Workers Metadata Read-Only or Workers Scripts Read in the selected account, plus Zone Read for its zones. Used during apply and by the scheduled Worker. |
| `ANALYTICS_TOKEN` | Account Analytics Read in the selected account. Used by the scheduled Worker. |
| `SESSION_SECRET` | Distinct high-entropy printable secret with 32–1024 non-space characters. Preserve it in the installation's secret manager for native auth, receipt verification and future updates. |

Account inventory credentials may read across the selected hosting account. Exact owner bindings limit what the collector selects and what the Business can see. Keep the backing provider credentials with the deploying operator. The deployment credential is separate from the Worker's runtime secrets. The first deployment claims the configured native owner with a temporary bootstrap credential. The final version carries the collector bindings and read credentials with bootstrap closed.

By default, Resist uses read-only Cloudflare analytics for traffic and edge blocks. A bindings-scoped installation can also read Resist detection and response receipts for its approved Workers. [Set up scoped Resist readers](./readers.md)

## Rehearse, publish and verify

Rehearse with the draft grant. The default writes `plan.json`, the Worker bundle and combined D1 schema to a fresh directory. It checks the schema locally. Review the selected scope, origin and dedicated resource names. For the standalone release this needs no provider credentials or provider calls.

```sh
node seeds/bin.mjs site --manifest "$site_grant" --out "$state/plan"
```

Apply only after the account operator approves the exact grant. Record `"approved": true` in it and keep the reviewed copy. Apply first checks the inventory, exact owner bindings, canonical origin and analytics dataset availability. It creates the dedicated Worker and D1, claims the owner and sets the one-minute schedule. The deployer checks the serving Worker and D1 identities, bundle digest, expected bindings, schedule, owner claim and signed-out page and frame responses.

The commands below show the independent account operator. For a Business-tagged grant, run apply under its paired Business lease with the active session and grant flags. The same flags on verification register the currently verified site. [Paired install and recovery](../../skills/resist-seeds/business-site.md)

```sh
node seeds/bin.mjs site --manifest "$site_grant" --apply --out "$state/first"
```

`awaiting-sample` indicates publication and initial checks have run. Verification needs a health reading collected after publication. If apply prints a verified result, retain its `receipt.json`. If it prints `awaiting-sample`, wait for the schedule and run read-only verification against the uploaded receipt. Supply `CLOUDFLARE_API_TOKEN`, `INVENTORY_TOKEN` and `SESSION_SECRET` for verification. Use fresh output directories and the newest uploaded receipt on repeat checks. Once the schedule starts running, the first eligible country read normally arrives within two scheduled minutes. Invocation-only coverage may take longer while a complete five-minute provider interval settles.

```sh
check=$(mktemp -d "$state/check.XXXXXXXX")
node seeds/bin.mjs site --manifest "$site_grant" --verify \
  --previous "$state/first/uploaded.json" --out "$check/result"
```

Set `origin` to the canonical origin in the approved grant. The signed-out `/` redirects to `/signin` and `/frame` returns 401. The public `/health` returns only `ready`, `checkedAt` in Unix milliseconds or null, and the deployed bundle `version` digest. It responds 503 while a qualifying reading is unavailable. The roster, traffic counts and country readings require the native owner session. Treat the receipt as evidence for that deployment and observed reading. Check the signed-in scope and the provider coverage indicators separately.

```sh
curl -sS "$origin/health"
curl -sS -o /dev/null -w '%{http_code}\n' "$origin/frame"
```

If readings stay unavailable, check the selected scope, active bindings, scheduled Worker runs and the reader tokens' account and analytics permissions. Review the visible UTC window, edge or invocation source, freshness and sampling. An empty or delayed window, unsupported attribution or provider error can leave gaps. See [how to read a Cloudflare account](../../view/README.md#read-a-cloudflare-account).

## Open the site and hand it over

Use the verified `receipt.json`, or the current `uploaded.json` while waiting for the first sample, from the exact approved grant. For an independent installation, run this from a private interactive terminal with `CLOUDFLARE_API_TOKEN` and `SESSION_SECRET` loaded. Set `current_receipt` to that file.

```sh
node seeds/bin.mjs site signin --manifest "$site_grant" --previous "$current_receipt"
```

For first apply from a private interactive terminal, add `--open-owner` to deliver the initial sign-in link there. On macOS, `site signin --open` can instead open the confirmation page in your default browser. The one-use link works for 15 minutes. Open it privately and choose **Confirm**. In the dashboard choose **Owner key** and keep the key in your password manager. For later visits open `/signin` on the canonical origin and choose **Sign in with your owner key**. Use **Sign out** to revoke the current session. If you lose the owner key, mint a new one-use link from the deploying operator's terminal and replace the saved owner key. The paired Business owner can open the tool from Business to obtain a fresh link. [Business handoff and verification](../../skills/resist-seeds/business-site.md)

Hand the site owner the verified origin and their sign-in instructions through the private operating channel. Keep the original grant, the latest verified receipt, prior verified releases for rollback and access to the site's secret manager with the deployment custodian. A routine Business report can carry the private tool address, build version and check time. Keep private readings, deployment records, owner keys and one-use links out of reports.

## Update or recover a deployment

For a routine update use the reviewed release, exact approved grant and current uploaded or verified receipt. Updates check the existing site and reuse its D1. Preserve the old receipt. For an uploaded release with incorrect or expired read credentials, load corrected credentials and use the same explicit apply operation to publish a fresh generation. Use `--verify` to recheck an uploaded release without publishing. Owner, installation identity and D1 schema changes require a separately reviewed procedure.

```sh
update=$(mktemp -d "$state/update.XXXXXXXX")
node seeds/bin.mjs site --manifest "$site_grant" --apply \
  --previous "$current_receipt" --out "$update/result"
```

To add, remove or repin Workers, review a new copy of the site grant. In `bindings` mode the list defines the full roster. In `account` mode it supplements the canonical Workers discovered in the operator's account. Keep the same scope mode, account, service, D1, origin, owner and Business ID, if set. Set `next_grant` to the new approved grant. The operation checks the current receipt against the prior grant and publishes the new roster on the existing installation.

Removing the last binding in `bindings` mode yields `empty-scope`. Keep its uploaded receipt for a later roster update. Removing the last supplemental binding in `account` mode keeps canonical Worker discovery active. For a paired installation, report the refreshed tool only after verification.

```sh
change=$(mktemp -d "$state/roster.XXXXXXXX")
node seeds/bin.mjs site --manifest "$next_grant" --apply \
  --previous-manifest "$site_grant" --previous "$current_receipt" --out "$change/result"
```

If apply was interrupted, retain the entire output directory. Resume from the latest signed `reserved.json`, `database.json`, `bootstrap.json`, `updating.json` or `published.json` with `--apply --previous`, the same grant and release, and a fresh output directory. For a roster change, repeat `--previous-manifest`. If the latest stage is `uploaded.json`, verify with the grant for the uploaded version. The CLI can recover from `attempt.json` only if it proves the matching tagged Worker reservation. It can recover a version upload when the serving version matches the signed operation and expected stage. If initial D1 creation or another provider write is uncertain, inspect Cloudflare operation history and the named resources before retrying. An abruptly killed process can retain the D1 writer lease for up to 15 minutes. Coordinate any dashboard or API publisher with the deployment custodian.

For rollback from a current uploaded or verified release, set `rollback_receipt` to an older verified receipt for the same grant, Worker and D1 schema. The command verifies that prior code and publishes it as a new version using the supplied current credentials and existing D1. Preserve and verify the new receipt.

```sh
recovery=$(mktemp -d "$state/recovery.XXXXXXXX")
node seeds/bin.mjs site --manifest "$site_grant" --apply \
  --previous "$current_receipt" --rollback "$rollback_receipt" --out "$recovery/result"
```
