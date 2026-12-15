# Install the scoped Resist defender for Cloudflare Workers

In the standard Run Edit Run Business path, the current Business grant wraps `rer deploy` to provision and pair the private Resist dashboard and D1. The managed status command links signed app-release receipts to that same dashboard and checks the complete approved roster. It reports release identity, not Cloudflare analytics, request enforcement or Tail coverage, and it does not put provider credentials in the Business Worker. This guide covers optional direct account-owner grants: an independently hosted Cloudflare analytics dashboard in [site installation](site/deploy/README.md), and the separate scoped defender below. A second custom dashboard is not required for managed Business app-status checks.

Install a separate seed defender in the Cloudflare account that hosts your apps when you need Resist protection. It watches enrolled Workers, keeps a private incident history, and can intervene on a verified request path. It runs on Cloudflare while your computer and build agents are offline. You can operate it yourself or assign it to the agent managing your business.

The dashboard is a private read surface; it does not sit in the request path or enforce policy. The defender requires its own grant, release, source wiring and verification. [Choose a launch model and verify a fresh or existing installation](../docs/ONBOARDING.md). If you use Run Edit Run, the [operations guide](../OPERATIONS.md) describes the standard managed Business path and the separate direct account-owner paths.

## Try it on your account

Use the edition's pinned Node.js 22.20.0 and pnpm 10.12.4 on Linux or macOS. From the checkout, install with `pnpm install --frozen-lockfile`. For the standard Business-hosted dashboard and managed app status, use the grant-scoped workflow in the root [operations guide](../OPERATIONS.md). The commands below are for direct account-owner grants; independent dashboard installation uses that account's credentials and Resist's native owner sign-in.

```sh
pnpm run resist-seeds --help
node seeds/bin.mjs --help
umask 077
state=$(mktemp -d "$HOME/resist.XXXXXXXX")
```

## Optionally read a Cloudflare account locally

The local viewer is available for short-lived read-only inspections from your computer. Supply a 32-character lowercase hexadecimal Cloudflare account ID and load `INVENTORY_TOKEN` and `ANALYTICS_TOKEN` through your secret manager.

```sh
node seeds/bin.mjs view --cloudflare "$account_id"
```

`INVENTORY_TOKEN` needs Workers Metadata Read-Only or Workers Scripts Read on the selected account and Zone Read for its zones. `ANALYTICS_TOKEN` needs Account Analytics Read. The command reads provider inventory and analytics and opens a loopback session for the duration of the command. [Account view, owner bindings and coverage](view/README.md)

## Install the defender

Choose a Cloudflare account with workers.dev enabled, an unused service name for the defender and one Worker you operate. Set `account` to the account ID, `service` to the defender name and `script` to the exact Worker name. Use a secret manager to supply `INVENTORY_TOKEN`, scoped to read the account's Worker metadata and its zones.

```sh
node seeds/bin.mjs fleet --account "$account" --service "$service" \
  --script "$script" --out "$state/review"
grant="$state/review/grant.json"
node seeds/bin.mjs deploy --manifest "$grant" \
  --discovery "$state/review/inventory.json" --out "$state/rehearsal"
```

This reads provider metadata and compiles a Worker locally. Review `review/report.json` for missing or changed deployments and `review/grant.json` for the exact hosts. All outputs are private. An empty selection, a conflict or an unverified identity calls for reconciliation with the release owner.

For an existing Worker Route, include zone route read access and add `--route-host HOST` to `fleet` for each hostname served by an exact `HOST/*` mapping without a scheme. Check the report for conflicting routes. If a hostname is served only through a wildcard, a narrower path or a scheme-specific pattern, enroll by exact script name and omit that hostname. Scheduled observation can run without an enrolled hostname.

For a business with multiple apps, use the company's deployment receipts in place of individual script names. Repeat `--receipt` for each input. The company label identifies the owner of these records. A new script discovered elsewhere in the account has no permission to change traffic.

```sh
node seeds/bin.mjs fleet --account "$account" --service "$service" \
  --company "$company" --receipt "$owner_receipt" --out "$state/business"
```

## Install observation

Review the exact scope under your operating policy. Keep the first deployment in `observe` mode. Set `approved="$state/approved.json"`, copy the reviewed grant to that path, and record `"approved": true` there after authorization. Keep each prior grant and deployment receipt.

Supply `INVENTORY_TOKEN`, a separate `ANALYTICS_TOKEN` for account and enrolled zone analytics, and independent `ADMIN_KEY` and `IP_KEY` secrets when deploying. Use 32 random bytes encoded as hex for each of those two keys. If business managers need scoped readers, also deploy a separate high-entropy `REPAIR_FEED_KEY`. You can add it later through a defender update. Preserve the keys for future updates and supply a scoped `CLOUDFLARE_API_TOKEN` only to the deployment operation. The account must support Workers AI, SQLite Durable Objects and Cron Triggers. Check permissions, usage limits and billing before enabling them.

```sh
node seeds/bin.mjs deploy --manifest "$approved" --apply --out "$state/first"
```

The deployer checks the live serving identity, publishes the defender, and checks its operator endpoint. Preserve `first/receipt.json` to update the same instance. For an interrupted operation, check the recovery procedure in `seeds/deploy/README.md` before retrying. A successful upload alone proves neither continuous observation nor protection.

Set `admin` to the exact `adminHost` in the approved grant. With `ADMIN_KEY` in the environment, use `status` to check for a recent scheduled check and a completed delivery cycle. `doctor` returns a nonzero exit status when required evidence is missing. If it writes a health receipt, `report` can explain an incomplete check.

```sh
node seeds/bin.mjs status --manifest "$approved" --admin-host "$admin"
node seeds/bin.mjs doctor --manifest "$approved" --out "$state/health.json"
node seeds/bin.mjs report --doctor "$state/health.json" --out "$state/coverage.html"
```

Open the local HTML file to see the coverage of each app. To stream current alerts, run `node seeds/bin.mjs watch --manifest "$approved" --admin-host "$admin"`. The hosted monitor keeps running when the client disconnects.

For the interactive view, run `node seeds/bin.mjs view --manifest "$approved"` and open the private launch file it prints. Run `node seeds/bin.mjs view --doctor "$state/health.json" --out "$state/defence.html"` to inspect the health receipt offline. [Defence view guide](view/README.md)

## Turn on real-time defence

Choose a path for each app. Keep an existing application's route intact.

| How traffic arrives | How to connect it |
| --- | --- |
| A Worker Custom Domain with no conflicting route | Plan and verify a reversible same-host route with `wiring`. Keep the custody receipt. |
| A verified Worker Route or workers.dev | Bundle the inline adapter into the app’s ordinary release. Use a named service binding or signed HTTPS with a script-specific secret. |
| A producer with only Tail support | Check producer attribution after delivery. Tail supplies observations after execution. |

Start by connecting the real-time source in observation mode. See `seeds/README.md` for route registration, named bindings and Tail. For signed HTTPS see `seeds/edge/README.md`. If the app uses the Run Edit Run artifact generator, `seeds/producer/README.md` shows how to build the wrapper for each mode. After an inline or Tail release, collect the new owner receipt, follow the update steps below and keep the target in `observe` for this first check.

Once the controller confirms the release, visit a benign guarded path on each enrolled hostname. With `ADMIN_KEY`, check the script's recent edge or Tail receipt and detector timestamp. If every enrolled app is expected to have a live source, also run the account-wide check. Use a fresh output filename each time.

```sh
node seeds/bin.mjs target --manifest "$approved" --admin-host "$admin" --script "$script"
node seeds/bin.mjs doctor --manifest "$approved" --require real-time --out "$state/live.json"
```

For inline enforcement, release the enforcing wrapper while the defender is still observing. Check normal public behavior and collect the resulting owner receipt before changing the defender. A same-host route uses the defender’s mode directly. Tail delivers observations after execution and cannot ask for admission.

Resist can apply a short hold to a stream of rejected writes or requests already being rate-limited. The scope includes the network address, hostname, method and path. People sharing that scope can share a hold. It can also make cookie-setting responses private when the origin explicitly permits shared caching. Traffic volume, service faults and cross-domain correlations can trigger alerts. The model only receives limited counters, timing and opaque case metadata.

## Update the defender after an app release or a mode change

Set `previous_receipt` to the last verified defender `receipt.json`. For your first update this is `$state/first/receipt.json`. Keep `approved` set to the grant used for that defender release. With `INVENTORY_TOKEN`, rerun `fleet` to get a fresh revision and serving pins. This example is for one explicitly enrolled script. Repeat the full selection of scripts, route hosts or company receipts for a fleet, using the current owner receipts.

```sh
run=$(mktemp -d "$state/release.XXXXXXXX")
node seeds/bin.mjs fleet --account "$account" --service "$service" \
  --script "$script" --previous "$approved" --out "$run/fleet"
```

Review `$run/fleet/report.json`. For promotion, copy `$run/fleet/grant.json` to `$run/enforcement-draft.json`, keep `"approved": false` and set the authorized targets to `"mode": "enforce"`. Run `pin` with `INVENTORY_TOKEN` to recheck their current revision and single serving version. For an observation-only update, use the new fleet proposal directly.

```sh
node seeds/bin.mjs pin --manifest "$run/enforcement-draft.json" --out "$run/pinned.json"
```

After authorization, copy the reviewed proposal or pinned grant to `$run/approved.json` and record `"approved": true` in that copy. Apply it with the deployment credentials and previous custody receipt. When the deployer produces a verified receipt, use this new approved grant and receipt for future operations.

```sh
node seeds/bin.mjs deploy --manifest "$run/approved.json" --apply \
  --previous "$previous_receipt" --out "$run/defender" &&
  approved="$run/approved.json" previous_receipt="$run/defender/receipt.json"
```

For enforcement, wait for the next completed controller check, then visit a benign guarded path on every enrolled hostname. Check the public responses and run `node seeds/bin.mjs doctor --manifest "$approved" --out "$run/enforcement.json"` with `ADMIN_KEY`. The default checks each target according to its mode and requires fresh admission on every enforce hostname under the current lease. Repeat the release review and verification after a release or rollback.

## Have a business agent run it

Give the operator the skill in `seeds/skills/resist-seeds/SKILL.md` and the access appropriate to its business. In a shared account, issue short-lived manager readers as described in `seeds/alerts/README.md` for each approved Worker so each business can check status and watch its own alerts. Keep the account administrator key with the account operator. Use `seeds/fleet/README.md` for a release hook and standing authority over already identified apps. Recheck the owner’s new deployment receipts after a release or rollback. See `seeds/doctor/README.md` for evidence and readiness levels.

Use `pause` to stop new effects on one script, or `release` for one action. Verify normal service before detaching an owned route or restoring the previous app entrypoint. A separate release runner can promote a pre-authorized, immutable security update. Its authority, verification and rollback are independent of traffic controls. See `seeds/repair/README.md` for that optional workflow.
