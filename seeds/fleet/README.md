# Reconcile a Business fleet

Run `resist-seeds fleet` in the account owner's release job or as an on-demand inventory check. The only provider credential it uses is `INVENTORY_TOKEN`. Run one reconciliation per Cloudflare account and defender service. Each run creates a new private output directory outside Git. Separate companies sharing a defender need one account-level grant covering all enrolled companies.

```sh
umask 077
resist-seeds fleet --account "$account" --service "$service" --company "$company" \
  --receipt "$checkout/.rer/deploy" --script "$additional_worker" --out "$state/initial"
```

Use any combination of owner receipts, repeated exact `--script` names, and a Run Edit Run `--catalogue-file` containing the owning `repos` array. Use repeated `--receipt` for private receipt sets, individual owner files, or each checkout’s `.rer/deploy` directory. The command reads one directory level, so supply `.rer/deploy` itself. For a grouped export with `companies[].setupAlias/records` or `businesses[].setupAlias/targets`, repeat `--company` to combine selected owners. Flat lists and raw deploy directories require one explicit owner. A raw owner state can be read from its checkout. Directory discovery reads regular JSON files one level deep. Hook pointer files, archives, unassigned Workers and held owner records stay visible in the inventory or report.

Add `--route-host HOST` for each exact existing Worker Route to inspect. Previous hosts are also checked. Discovery resolves active Custom Domains and verified workers.dev aliases directly. Only remaining eligible hostnames require a zone route lookup.

- `inventory.json` is the account discovery receipt, including catalogue coverage, verified host associations, undeployed Workers and quarantined domains.
- `report.json` lists owner receipt results, previous targets, confirmed targets, new and released Workers, unassigned scripts and holds. A disappearing Worker appears with any reassigned hostnames' new scripts. Review these as possible renames. A new name always starts as a new scope. For dated grouped exports, an older incomplete attempt can be superseded by a provider-confirmed, affirmative owner and health receipt for the exact same company, account, script, project, environment and component. Its report entry retains the original failure, both timestamps and the verifying release IDs. Ambiguous ownership or chronology remains held.
- `grant.json` pins checked targets to their current provider revision, deployment and single 100% serving version. New targets use observe mode. An ordinary run leaves the grant unapproved. A held first inventory can still produce a partial unapproved proposal for confirmed targets. With `--previous`, any hold suppresses the entire replacement grant and the report retains every prior target and hostname. Resolve a host removal and any existing route before retiring coverage.
- A nonzero exit stops the release hook. Check stderr and the hold report for invalid consent inputs, account/service mismatch or incomplete account inventory. A complete discovery also produces the inventory receipt.

## Authorize release following

Start with the full pinned fleet proposal, review its exact scope and record initial consent by setting `approved` to `true` in a private copy. An owner who chooses enforcement verifies the intended wiring and the pinned release for each such target before approving that mode. Deploy that baseline and retain its verified deployment receipt. Keep the approved grant and deployment receipt together.

The optional standing file authorizes future releases for that same complete target set in one company. Name each script's exact canonical file path, owner project, environment, component, receipt origin hostname, enrolled hosts and mode. Use `null` as `receiptHost` for an owner record without an origin. The account, service and admin host must match the prior approved grant. Every prior target, including observe entries, requires both serving pins. The standing file and previous manifest are mode 0600 or stricter, outside Git.

```json
{
  "version": 1,
  "approved": true,
  "accountId": "11111111111111111111111111111111",
  "service": "example-defender",
  "adminHost": "example-defender.example.workers.dev",
  "company": "example-shop",
  "targets": [
    {
      "script": "orders-production",
      "mode": "observe",
      "hosts": ["orders-production.example.workers.dev"],
      "receipt": "/srv/example-shop/orders/.rer/deploy/production.json",
      "project": "example/orders",
      "environment": "production",
      "component": "app",
      "receiptHost": "orders-production.example.workers.dev"
    }
  ]
}
```

The company release process owns each receipt file and its parent directory. Keep the standing policy under separate owner control. Use a canonical, regular file owned by the executing user with mode 0600 or stricter. Standing runs read those paths directly. A supplied `--receipt` list must match them exactly. Each file needs one current record per bound target. A concurrent owner lock or a file replacement during reconciliation produces a hold. Configure one serialized release job per account/service for the full seed release, reconciliation and defender update.

The supported standing inputs are the producer's completed `rer-deploy-owner-state` with successful health, or a current single-company flat record or array. Each flat record must include `scope`, full `accountId`, `accountAlias`, `worker`, `project`, `environment`, `component`, `publicHost` (or null), `providerDeploymentId`, `providerVersionId`, and true values for `ownerWorkerCreated`, `hasProviderReceipt` and `healthAtReceipt`. The flat record must explicitly supply both `component` and `publicHost` even for an app with a null origin. For native owner state, `<environment>.json` identifies the app and `<environment>.page.json` identifies its companion page. A hook’s `.rer/deploy/environments/<environment>/state.json` also identifies its app. Supply that nested file directly. Other custom owner filenames require an explicit `component` of `app` or `page` in the owner state or its receipt. Supplied component fields must agree with each other and with any recognized filename. Mismatched page filenames and site records cannot supply app ownership. The native receipt supplies the origin. The alias is `cf-` followed by the first 12 hexadecimal characters of SHA-256 of the account ID. The owning pipeline should atomically replace the flat set after successful release and provider readback. A lean companion state without affirmative health can be proposed for review. Its owner can provide a complete flat release receipt once its own post-deploy checks succeed. A page also requires a confirmed parent app for the same project and environment. Grouped and historical exports are supported for the account operator's review workflow.

Standing reconciliation rechecks every target against fresh account inventory, serving identity, receipt and hosts. A changed target requires a newer provider revision, the immediately succeeding deployment, and the immediately succeeding Worker version. The current and prior deployments must each serve their corresponding single version at 100%. A skipped release, mixed deployment, older version used again, missing receipt, unexpected extra Worker in the release set or changed scope holds the entire update. The previous grant remains the recovery reference. Resolve a hold with the owning team, then establish a freshly reviewed baseline for subsequent runs. [Deployment list](https://developers.cloudflare.com/api/workers/deployments/methods/list/) · [Version list](https://developers.cloudflare.com/api/workers/legacy/scripts/versions/methods/list/)

## Run after each owner release

This example uses a private `$state/current` text file containing the absolute path to the last verified release directory, with `fleet/grant.json` and `deploy/receipt.json` beneath it. Set it once for the initial deployment. Run this hook after a successful `rer deploy`, with the owner's release lock held and the separate deployment credentials available to the deploy step. An inventory-only schedule can run the fleet command independently.

```sh
set -eu
umask 077
previous=$(cat "$state/current")
run=$(mktemp -d "$state/release.XXXXXXXX")
resist-seeds fleet --account "$account" --service "$service" --company "$company" \
  --previous "$previous/fleet/grant.json" --standing "$state/standing.json" --out "$run/fleet"

if node -e 'const r = require(process.argv[1]); process.exit(r.changes.every(x => x.change === "unchanged") ? 0 : 1)' "$run/fleet/report.json"
then
  exit 0
fi

resist-seeds deploy --manifest "$run/fleet/grant.json" --out "$run/deploy" --apply \
  --previous "$previous/deploy/receipt.json"
printf '%s\n' "$run" > "$run/current.next"
mv "$run/current.next" "$state/current"
```

Keep each attempt and its output. If an upload succeeds and verification fails, recover using the deploy command's recorded upload and original manifest before advancing the checkpoint. For a multi-company service, use recurring full-account proposals with grouped owner evidence and review the combined grant. Standing follow offers unattended release updates for a single company's complete service scope.
