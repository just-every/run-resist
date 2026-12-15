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

Use the current approved Business grant, active session, signed policy and fresh managed bridge from the trusted
handover. Run from the verified Resist checkout. Use the absolute, private `.rer/deploy/<environment>.json` receipt
for this dashboard and each approved sibling. Reconcile current signed selections, paired releases and policy adoption
against the last confirmed company record. Never omit a held, missing or ambiguous app to make the command pass.

**Preview before every write, including setup and daily renewal.** Repeat `--target` for the complete approved list
of up to 32 siblings. Do not include Resist itself. This first command reads only.

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" --dashboard "$dashboard_receipt" \
  --target "$target_seed=$target_receipt"
```

Read the private `roster` result. It describes the stored enrollment relative to this exact proposal. The response
does not name the previous apps or return their readings when they differ.

| Result | Manager decision |
| --- | --- |
| `state: empty` | Confirm first setup. If `retired` is true, a withdrawal was recorded. Require a confirmed decision to resume. |
| `state: match` | The active list and deployment pins agree. Check signed policy and expiry before renewal. |
| `state: different`, `sameMembers: true` | Every seed and Worker script still agrees. Verify the new release, authority or elapsed lease before re-enrollment. |
| `state: different`, `sameMembers: false` | Reconcile membership against the full private record. Where current receipts allow, preview that previous list and confirm `sameMembers` first. If any prior member or intended change is uncertain, stop without writing. |

`observation.status: not_enrolled` can mean either an empty or a different roster, including expired enrollment.
It never authorizes a replacement. If current authority cannot be verified, the command can refuse the preview itself.

**Apply the reviewed list.** Use the exact preview arguments and pass its private `roster.revision` as
`reviewed_revision`. This comparison is bound to the dashboard, proposed releases, stored connection and authority.
It never grants permission. Keep it out of public logs, source control and durable company notes.

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" --dashboard "$dashboard_receipt" \
  --target "$target_seed=$target_receipt" \
  --apply --if-roster "$reviewed_revision"
```

For an approved removal or Worker script replacement, append `--prior-member "$prior_seed=$prior_script"` once
for **every** member of the previous roster, including retained members. Use the Worker name from the previous
verified receipt, without a URL. The command checks the entire set without revealing the missing entries.
An addition that retains every old member or a release update on the same script needs no prior-member arguments.
Never disconnect to work around a conflict. An unguarded target apply is limited to first setup or an active exact match.

**Check the write and repeat.** Expect `roster.state: match` and the full target count. For an immediate repeat, replace
`reviewed_revision` with the successful apply's **returned** revision, omit any `--prior-member` arguments, and run
the same guarded apply. Expect `action: unchanged` and `changed: false`. On any conflict, uncertain write, changed
selection or unexpected result, stop. Reconcile the private record and current releases, then review a fresh preview.
Never substitute a new revision and retry automatically.

**Read back coverage.** After the scheduled check, rerun the read-only preview. Only `observation.status: current`
returns target readings. Confirm `matched` for each approved release. Investigate `changed`, `unavailable` or `unverified`,
and report `waiting`, `stale` or `not_enrolled` as missing coverage. A successful apply alone does not establish a
current reading. This manager read requires neither owner sign-in nor dashboard frame access.

**Withdraw promptly.** For one withdrawn app, use the reviewed removal above. For a confirmed whole-Business opt-out
or last withdrawal, preview the disconnect below with the still-approved grant, active session and exact paired
dashboard receipt. No sibling receipts, prior-member arguments or current policy are needed for this reduction.

```sh
rer business run --grant "$grant" -- node seeds/managed/command.mjs \
  --session "$session" --dashboard "$dashboard_receipt" --disconnect
```

Use only this disconnect preview's revision. Repeat with `--disconnect --apply --if-roster "$reviewed_revision"`
and verify `state: empty` with `retired: true` on readback. Explicit withdrawal during setup also invalidates any
earlier empty preview. A disconnect returns no observation. An opt-out alone does not reach the dashboard. Checks
may continue until disconnect, adopted Stop or pause, signed policy expiry or the 36-hour lease ends.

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

After all setup helpers return, give the manager the verified checkout and private receipts. In the company's existing
`record/tools/resist.md`, retain the complete last verified seed and Worker script pairs, absolute receipt paths,
signed release identities, enrollment expiry, last observation and withdrawal procedure. Schedule the next pass in
`record/manager-jobs.md`. Keep comparison values transient and the record private.

On every daily pass and after a deployment, rollback, pairing or policy change, recheck the handover, current policy,
receipts and entire approved roster. [Preview, reconcile, apply with the reviewed revision and check the result](#enroll-managed-app-status).
Renew before the 36-hour limit or any shorter signed policy deadline. A signed Stop or policy expiry suspends checks.
Alert on missing coverage. If there are no eligible siblings, record the gap and revisit. Preserve the last verified
list when evidence is ambiguous. Clear it only for an explicit confirmed withdrawal.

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
