# Operate Resist

Resist uses Node 22.20.0 and pnpm 10.12.4. From the source checkout, use the packaged rer command after installing frozen dependencies.

```sh
pnpm install --frozen-lockfile
pnpm exec rer check --profile first-party
pnpm exec rer describe
pnpm exec rer setup --non-interactive --owner-email owner@example.com
pnpm exec rer dev --foreground
```

Open the loopback URL printed by `rer dev` and select **Sign in**. First setup creates a private `data/resist-owner-key.json` for this local installation. Enter its `key` at the native sign-in page. Keep the file and the owner key private. The local app uses persisted D1 and starts with an unconnected collector. A successfully running server can show no readings until there is a real scoped data source.

Use `rer dev --stop` to stop a managed development server. After changing source, run `rer build` before starting dev again. Use `rer preview` to build and serve the production Worker locally. Use `rer preview --stop` to stop that server. `rer reset --yes` removes generated local settings and data. Confirm the inventory before resetting a working installation.

```sh
pnpm exec rer build
pnpm exec playwright install chromium
pnpm exec rer verify
```

The same Verify workflow runs on branch pushes, pull requests and `v*` tags. It runs the first-party contract, builds and checks the deployment specification, exercises product journeys, serves the production Worker locally and checks D1 statements. Its CI checkout has read-only access. The workflow performs no live deployment.

## Data custody

Use `rer export --output FILE` in the source checkout and `rer import --input FILE` in an empty destination checkout. Use an absolute path for an archive stored outside the checkout. Stop local servers before transfer. Keep archives and keys in private storage outside Git. The local archive preserves collected D1 data. The destination creates its own native owner and private settings with `rer setup` after the restore. Owner credentials, sessions and the serving release marker stay with their installation.

## Deploy in a Run Edit Run Business

Use the current Business handover and policy. Select its approved Cloudflare grant and the environment from that
handover. The standard path is the normal `rer deploy` owner adapter inside the grant-scoped Business wrapper; do not
use a hard-coded `production` environment or supply a direct Cloudflare token.

Create private files outside Git with `umask 077`. Put only `OWNER_EMAIL` in the answers file and in the application
environment file. Before running the managed commands, fetch the live managed Cloudflare bridge from the trusted
Platform origin in the current handover. Set its absolute path as `BRIDGE` and in `NODE_OPTIONS`, and set
`RER_MANAGED_CLOUDFLARE_ORIGIN` to that Platform origin in the shell. Do not put these shell settings in `--env-file` or
use a private relay helper or cached bridge. Do not add account-wide Cloudflare reader tokens or shared-estate credentials
to the Business Worker.

```sh
umask 077
state=$(mktemp -d)
BRIDGE="$state/managed-cloudflare.mjs"
curl --fail --silent --show-error \
  "$platform_origin/agents/managed-cloudflare.mjs" --output "$BRIDGE"
export BRIDGE
export RER_MANAGED_CLOUDFLARE_ORIGIN="$platform_origin"
export NODE_OPTIONS="--import=$BRIDGE"
```

```sh
rer business call read_handover --json
rer business call read_policy --json
rer business call business.profile.read --json
rer business installations list --json

rer business run --grant "$grant" -- rer deploy \
  --environment "$environment" --non-interactive \
  --answers "$answers" --env-file "$envfile"
```

Before listing installations, report the deployed tool to the current Business session with a `tools` entry containing the
actual version, origin and check time, plus `name: "Resist"`, `product: "Resist"`, `answered: true`, `open: false` and
`sign_in_path: "/signin"`. Then read the installed app ID with `rer business installations list --json`. Use
`rer business tools` to inspect the current `app.pair` arguments and pair that app. Write the returned
`trust_env_file.content` exactly to a separate private mode-0600 file. Apply those five trust settings to the existing
Worker under the same grant, environment and managed transport shell settings:

```sh
rer business run --grant "$grant" -- rer deploy \
  --environment "$environment" --pair --env-file "$trust"
```

Call `app.verify_owner` for the paired app with its published arguments. The owner opens Resist through Business
**Open**, which mints the native one-use sign-in claim. See the [managed Business onboarding guide](docs/ONBOARDING.md)
for verification and existing app updates.

### Enroll managed app status

For approved current Business apps, link signed deployment receipts to the same dashboard. This managed workflow
compares release identity every minute and reports `matched`, `changed`, `unavailable` or `unverified`. It requires the
current approved Business grant, an active session and policy, paired owner receipts, and signed fresh app releases. Use
absolute receipt paths and the trusted Platform bridge loaded above. Keep it and shared-account credentials out of the
application environment. First preview the full approved roster, repeating `--target` for every eligible sibling.

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" --dashboard "$dashboard_receipt" \
  --target "$target_seed=$target_receipt"
```

Review `roster.state` even when the observation says `not_enrolled`. Check `retired` on an empty list before resuming
a withdrawn enrollment. An active `match` can renew. For `different`, `sameMembers` confirms whether the entire set
of seed and Worker names still agrees despite changed releases or an expired lease. Verify the previous list and all
approved changes against the company's private record. When uncertain, do not write.

Follow the [review and apply procedure](docs/ONBOARDING.md#enroll-managed-app-status). Add
`--apply --if-roster "$reviewed_revision"` using the private preview's `roster.revision`. To drop or replace a member,
also repeat `--prior-member "$prior_seed=$prior_script"` for each prior member. Confirm the new list matches.
On immediate repeat, use the successful apply's returned revision and omit the prior members. Expect `unchanged`.
Stop for fresh review on conflict. Never automatically retry or log comparison values publicly.

After enrollment, use a read-only run to check `observation.status`. It can be `not_enrolled`, `waiting`, `current`
or `stale`. Only `current` returns `observation.targets`. A target marked `matched` reported the expected release
identifiers at its last check. The health response has no independent signature. Treat `changed`, `unavailable` and `unverified` as requiring investigation.
A `verified` command action confirms the proposed operation, not receipt of a current sample. This manager-only readback
does not require owner sign-in or private dashboard-frame access.

The health-only enrollment is bounded to 36 hours and renews on the daily manager pass, subject to any shorter signed
policy. Record this standing duty in the company's existing `record/tools/resist.md` runbook and `record/manager-jobs.md`
schedule. After all setup helpers return, hand it to the manager; after each deployment, rollback or pairing, and on each
daily pass, reconcile the complete roster, verify every status and alert on missing coverage. Record the working
directory, full seed and Worker pairs, private receipt paths, signed releases, observation and next due. Recheck policy,
receipts and expiry. If a release is held or a receipt is missing or ambiguous, keep the last verified roster and resolve
it explicitly; do not remove a target automatically.

On confirmed per-app withdrawal or opt-out, reconcile the full roster; the target is removed when the update is adopted.
A signed Stop or pause suspends checks when the Worker adopts it. For whole-Business withdrawal, explicitly clear the
managed connection. The same approved Business grant, active session and exact paired dashboard receipt are required;
sibling receipts and current policy are not. An opt-out does not itself reach the dashboard, so clear the connection
promptly or checks can continue until policy suspension or the 36-hour lease expires:

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" --dashboard "$dashboard_receipt" \
  --disconnect
```

After confirming the withdrawal, repeat with `--disconnect --apply --if-roster "$reviewed_revision"` using this
disconnect preview's private revision. Verify `roster.state` is `empty` without applying again.

For Cloudflare aggregate analytics, use a direct account-owner site installation as described below.

## Independent Cloudflare account owner and defender

The [operator guide](seeds/README.md) covers the separate site and defender grants, account inventory, reports and read access. The [site installation guide](seeds/site/deploy/README.md) explains native site owner sign-in and fresh collector proof. Keep every grant, credentials file and receipt outside Git, with files mode 0600 and directories mode 0700.

An account owner who independently hosts a dashboard uses its own direct account grant and credentials, as described in the site guide. This path can collect its configured Cloudflare analytics; it is not the managed Business deployment or a prerequisite for managed app-status monitoring. Keep provider credentials with that account owner and never put shared-estate credentials in a Business Worker.

```sh
node seeds/rer/release.mjs setup --site --account "$account" --service "$site_service" \
  --database "$site_database" --owner-email "$owner_email" \
  --target "$worker=$seed" --out "$state/site-setup"
```

The command writes a private draft. Review the exact account, origin, target assignments and owner before recording approval. Keep the site grant and matching discovery evidence private. Use the native grant-scoped installer to generate a rehearsal and then apply the approved grant.

```sh
site_grant="$state/site-setup/site-grant.json"
node seeds/rer/release.mjs build --site "$site_grant" --out "$state/site-build"
node seeds/rer/release.mjs deploy --site "$site_grant" --apply --out "$state/site-install"
```

Keep the receipt from a verified installation. If the site is awaiting a sample, use the same site grant and the uploaded receipt with the native read-only verification command. An empty scope stays in standby. Use the native [Business installation guide](seeds/skills/resist-seeds/business-site.md) for paired registration.

```sh
node seeds/rer/release.mjs deploy --site "$site_grant" --verify \
  --previous "$uploaded_receipt" --out "$state/site-verify"
node resist-dev.mjs --site "$site_grant"
```

The scoped site preview uses a loopback TLS certificate, native sign-in and live read-only collection within the supplied grant. Follow the URL in the command output. The preview writes its owner key to a private file.

For the defender, make an independent account-scoped grant and review each target and its mode. Use the saved discovery receipt with the matching grant for offline observe-only rehearsal. Enforcement verification requires the current provider inventory. Use the native commands to rehearse or deploy the defender from its grant.

```sh
pnpm run resist-seeds fleet --account "$account" --service "$service" \
  --script "$script" --out "$state/setup"

grant="$state/setup/grant.json"
discovery="$state/setup/inventory.json"
node seeds/rer/release.mjs build --manifest "$grant" --discovery "$discovery" --out "$state/build"
node resist-dev.mjs --manifest "$grant"
pnpm run resist-seeds deploy --manifest "$approved_grant" --apply --out "$state/defender-install"
```

Preserve the verified receipt for updates and recovery. The native `resist-seeds` namespace also exposes `validate`, `view`, `doctor` and the remaining scoped defender operations. Use `pnpm run resist-seeds --help` to review their options.

## Source release

Use `rer release` with the intended repository, exact source ref and `Verify` workflow. The release gate checks verification for that SHA and inspects tracked source and history for publication. Prepare release outputs in a private path. Publication and deployment are separate commands.
