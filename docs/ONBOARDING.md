# Start with Resist

The standard Run Edit Run Business installation is a private Resist dashboard Worker with its own D1 database and native
owner sign-in. Deploy it with `rer deploy` through the current Business grant, then pair the installed app with the
Business. The dashboard is a read surface: it does not inspect app requests, enforce policies or install the separate
defender.

## Standard: managed Business dashboard

### Read the current Business handover

Use the Business's current handover and policy. Select its approved Cloudflare grant and use the environment named in that
handover. Do not substitute a generic `production` environment or a direct account token. Keep the handover, grant and
session data private.

```sh
rer business call read_handover --json
rer business call read_policy --json
rer business call business.profile.read --json
rer business installations list --json
```

Create private answer and environment files outside the checkout. Use the verified owner email from this handover in
both files; the answers file must contain no other settings:

```json
{"OWNER_EMAIL":"owner@example.com"}
```

Set the private environment file to `OWNER_EMAIL` only. The stock paired Business CLI commands below supply the approved
grant to deployment. Do not add Cloudflare estate credentials, account-wide reader tokens, `ACCOUNT_ID`, `OWNER_BINDINGS`
or `RESIST_READERS` to the Business Worker's environment.

Before the Business commands, read the trusted Platform origin from the current handover and fetch its live managed
Cloudflare bridge. Use an absolute private `BRIDGE` path; keep it in the shell environment, not the app's `--env-file`.
Use the current Platform resource, not a private relay helper or a cached bridge:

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

Keep `platform_origin` equal to the trusted Platform origin in this handover. The values above apply to both deploy
commands and the managed status command below; they are transport settings, not app credentials.

### Deploy and pair

Use the same approved grant and handover environment for the deployment. The Business wrapper provides the scoped
Cloudflare lease to the normal `rer deploy` owner adapter:

```sh
umask 077
rer business run --grant "$grant" -- rer deploy \
  --environment "$environment" --non-interactive \
  --answers "$answers" --env-file "$envfile"
```

Before listing installations, report the deployed tool in the current Business session. Include a `tools` entry with the
actual deployed version, origin and check time, plus `name: "Resist"`, `product: "Resist"`, `answered: true`,
`open: false` and `sign_in_path: "/signin"`. Then use `rer business installations list --json` to read the registered
app ID. Ask the Business `app.pair` tool to pair that app. Read its current arguments with `rer business tools`; call it
with a private args file and keep the returned `trust_env_file.content` private. Write that content exactly to a separate
mode-0600 environment file. Do not add owner or account-reader credentials to this trust file. Apply the returned trust
settings to the existing deployment under the same approved grant and environment:

```sh
rer business run --grant "$grant" -- rer deploy \
  --environment "$environment" --pair --env-file "$trust"
```

Call `app.verify_owner` for the paired app using its published tool arguments. After verification, the Business **Open**
action gives the owner a one-use native sign-in claim. The owner completes sign-in in their own browser; a manager does not
enter the owner's password or second factor. Verify the expected Business app record, deployed Worker and D1 identities,
pairing and owner access using [ACCEPTANCE.md](../ACCEPTANCE.md).

The managed install can be ready before app status is enrolled. Use the following workflow to connect signed deployment
receipts for approved Business apps to this same dashboard. It compares release identity once per minute and reports
`matched`, `changed`, `unavailable` or `unverified`. It does not need Cloudflare provider credentials in the dashboard,
does not create a second site, and does not provide Cloudflare analytics, request enforcement or Tail observation.

### Enroll managed app status

Use the current approved Business grant, active session and policy. The dashboard receipt and every target receipt must
be absolute paths to paired, signed, fresh `rer deploy` releases for this same Business. Run after successful app
deployments and on each manager pass:

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" \
  --dashboard "$dashboard_receipt" \
  --target "$target_seed=$target_receipt" \
  --apply
```

Repeat `--target` for every app in the full approved roster. Omit `--apply` for read-only verification. Normal enrollment
requires the same Business, current grant, active session and signed policy, paired owner receipts, and signed fresh app
releases. It stores private integrity status only; it does not collect Cloudflare analytics, enforce requests or install a
Tail source. The health-only enrollment is bounded to 36 hours; renew it on the daily manager pass, sooner if the signed
policy requires it, and after any app deployment or policy change. A Business Stop or expired signed policy suspends
checks.

Enrollment is not evidence that monitoring is current. Before enrollment, `observation.status` is `not_enrolled`; after
applying, run the same command without `--apply` to read the scheduled observation. Check `observation.status` for
`waiting`, `current` or `stale`, then inspect `observation.targets` when the status is `current`. Only a target state of
`matched` confirms the signed release identity; `changed`, `unavailable` and `unverified` need investigation. A command
action such as `verified` confirms the proposed operation, not receipt of a current sample. This is a manager-only
readback and does not require the owner to sign in or expose the private dashboard data frame.

On confirmed withdrawal or opt-out, reconcile the full approved roster on the next manager pass; the removed app is no
longer enrolled once that update is adopted. A signed Stop or pause suspends checks when the Worker adopts it. If the
whole Business withdraws, send a separate disconnect using the same approved Business grant, active session and exact
paired dashboard receipt. No sibling receipts or current policy are needed for this reduction:

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" --dashboard "$dashboard_receipt" \
  --disconnect --apply
```

An opt-out alone does not reach the dashboard. Reconcile or disconnect promptly; otherwise a prior status connection may
remain until a signed Stop or pause is adopted or its 36-hour lease expires.

For Cloudflare aggregate analytics, an account owner may separately configure a direct site installation using the
[site installation guide](../seeds/site/deploy/README.md) and credentials for an account they control. That direct account
owner path is separate from managed Business status. Never place shared-account or estate credentials in a Business
Worker.

## Existing Business

Start from the current installation listing and owner handover. Reuse the same managed dashboard Worker and D1, and run
the deployment and pairing steps above with the current grant and environment. Confirm the existing app identity before
updating it. Managed app status uses the same dashboard; an independent account-owner dashboard is only for that owner's
separate Cloudflare analytics scope.

After an app release or rollback, update its target receipt and run the managed status workflow with current authority.
Missing or stale grants, sessions, paired receipts or policy leave the live installation unchanged. This workflow updates
the same dashboard without changing app routes, code, mode or Tail configuration. A separate advanced direct-account
observation and defender workflow is documented in
[activation.md](../seeds/skills/resist-seeds/activation.md); it requires that account owner's own authority and custody.

## Daily manager duty

Record this workflow in the company's existing runbook, in `record/tools/resist.md` and the standing manager schedule in
`record/manager-jobs.md`. After all setup helpers return, hand the duty to the manager; after every deployment, rollback
or pairing, and on each daily manager pass, reconcile the complete approved app roster and verify each managed status.
Record the working directory, absolute private receipt paths, signed release identities, last observation and next due.
Recheck current policy, signed receipts and enrollment expiry; alert on missing coverage. If a release is held or a
receipt is missing or ambiguous, keep the last verified roster and resolve it explicitly. Do not remove a target
automatically because its state is unclear. A confirmed withdrawal is different: send the explicit `--disconnect --apply`
operation above because the opt-out itself does not clear the Worker connection.

## Independent Cloudflare account owner

An account owner who wants a separately hosted dashboard can use the advanced [site installation guide](../seeds/site/deploy/README.md).
That direct path uses its own site grant, account credentials, Worker, D1 and recovery receipt. Choose an account-wide or
bindings scope the operator controls. Do not use a shared hosting account's estate credentials to populate a Business
Worker.

The [scoped defender](../seeds/INSTALL.md) is another independent deployment. It has its own grant, credentials, identity,
source wiring and verification. Start in `observe` mode and verify the real app path before relying on it. Enforcement
requires a separate authorized defender release and reviewed connection; dashboard deployment or managed app-status
enrollment alone does not wire or enable protection.

## Updates and recovery

For a managed Business update, repeat the current grant and environment checks before `rer deploy`; preserve the last
verified deployment and pairing outputs. After pairing, call `app.verify_owner` again. For managed app status, run the
approved command and verify its integrity states. For direct account traffic collection, verify the scoped site's latest
reading and coverage. For a defender update,
refresh inventory and serving-version pins, then check health and observations for each configured path before relying
on it. Follow the dashboard or defender recovery guide when a provider write is uncertain.

For every check, record which Business or account, app, source, period and release it proves. Treat missing or sampled
periods as coverage gaps, not zero traffic or proof of health. Keep grants, environment files, credentials, receipts and
owner links private.
