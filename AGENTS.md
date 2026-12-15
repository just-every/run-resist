# Resist agent instructions

Read [CONTRACT.md](CONTRACT.md) for product scope, [OPERATIONS.md](OPERATIONS.md) for the supported Run Edit Run
commands, and [onboarding](docs/ONBOARDING.md) before setting up or updating an installation. Keep the private dashboard
and scoped defender as separate services with separate scope, credentials, receipts and acceptance evidence.

## Standard Business setup

For a Run Edit Run Business, read the current handover, policy, profile and installation inventory. Use its current
approved Cloudflare grant and environment. Follow [OPERATIONS.md](OPERATIONS.md): the standard path is
`rer business run --grant "$grant" -- rer deploy`, which invokes the managed owner adapter to create or update the
private dashboard Worker and D1. Fetch the live managed Cloudflare bridge from the trusted Platform origin in the current
handover and set its absolute path as `BRIDGE`; use `RER_MANAGED_CLOUDFLARE_ORIGIN` and `NODE_OPTIONS="--import=$BRIDGE"`
in the shell as documented there. Do not substitute a private relay helper or cached bridge.

The private answers and app environment contain only the owner's `OWNER_EMAIL`. After deployment, report the Resist tool
in the current Business session, read its app ID from `installations.list`, pair it with `app.pair`, and deploy the
returned `trust_env_file.content` with `rer deploy --pair` under the same grant. Verify with `app.verify_owner`; the owner
uses Business **Open** to claim native sign-in.

The standard Business Worker must not receive shared-account estate credentials or account-wide reader tokens. Use
`seeds/managed/command.mjs` to enroll the current signed app releases in the same dashboard. This health-only view reports
`matched`, `changed`, `unavailable` or `unverified`; it does not collect analytics, enforce requests or inspect Tail
events. A separate direct account-owner site grant handles configured Cloudflare aggregates.

The dashboard is a private read surface. It does not inspect application requests, enforce policy, or enable the separate
defender. A Business's current policy and standing deployment authority govern provider writes. Do not expand the reader
scope, choose an unowned Worker, reuse an unrelated resource, or invent an owner, Business identity or receipt.

## Existing Business or installation

Start with the current deployment inventory and records. Confirm who owns each app, the Worker and serving version, the
Cloudflare account, current dashboard identity, and any existing route. Keep app routes and services in place. Update the
same managed dashboard through the current Business grant and environment; preserve its Worker/D1 identity and repeat
the pairing and owner verification steps. Never put shared-account readers in the Business Worker's environment.

Setup helpers must leave the ongoing manager duty in the company's existing runbook. After all setup helpers return, every deployment,
rollback or pairing, and each daily manager pass, reconcile the full approved roster and verify every managed status.
Recheck policy, signed receipts and expiry; alert on missing coverage. The health-only enrollment lasts no more than 36
hours and renews daily, subject to any shorter signed policy. If a release is held or a receipt is missing or ambiguous,
keep the last verified roster and resolve it explicitly. Do not remove a target automatically.

Keep the full previous seed and Worker name pairs with the verified private receipts. On every pass follow the
[managed command sequence](docs/ONBOARDING.md#enroll-managed-app-status). Preview the complete proposed set first.
Review `roster.state`, `sameMembers` and `retired`, even when `observation.status` is `not_enrolled`. Never write on
uncertain membership. Use `--apply --if-roster` with that preview's private revision. Removing or replacing any
script also needs `--prior-member seed=script` for every previous member. Guard an immediate repeat with the revision
from the successful apply. On conflict stop for fresh review and never retry automatically. Keep revisions out of logs.

For a confirmed Business withdrawal or opt-out, preview `--disconnect` and then use `--disconnect --apply --if-roster`
with the disconnect preview's revision, current approved grant, active session and exact paired dashboard receipt.
An opt-out alone does not clear the Worker connection. Disconnect promptly. No sibling receipts or current policy
are needed for this reduction.

## Independent account setup

An account owner may choose the optional advanced standalone workflows in [OPERATIONS.md](OPERATIONS.md). Use the
`--site` grant and direct account credentials only for an independently hosted dashboard that the account owner
controls, or the defender manifest for the separate defender. Keep setup files, grants, credentials and receipts in
private storage outside Git. Do not treat an account-wide dashboard scope as the roster for a Business in a shared
account. The separate [activation guide](seeds/skills/resist-seeds/activation.md) applies only to its dedicated direct
account workflow; it does not replace managed Business enrollment.

## Defender operation

For each enrolled Worker, verify the provider identity, current serving version, host list, observation mode, source
freshness and required permissions. Start new wiring in observation mode and verify the real app path before relying on
its receipts. Read [ACCEPTANCE.md](ACCEPTANCE.md) for the evidence required for each installation.

Only apply traffic controls within the company's current policy, the named person's role and the exact live grant. The
defender's observed mode, a dashboard reading or an alert does not by itself authorize enforcement. Preserve the existing
app route and release process unless the authorized scope includes the specific wiring or app release. After an app
release or rollback, refresh and verify the defender's identity pins and source coverage before relying on it.

## Updates and recovery

For a managed Business dashboard update, use the current deployment inputs and last verified output; verify provider
identity, owner, pairing, full roster and post-update managed statuses. For a direct account-owner site update, verify its
scheduled collection and readings. For a defender update, refresh inventory and serving-version pins,
then check health and observations for each configured path. Preserve prior verified receipts and follow the documented
recovery path if a provider write is uncertain. A build, upload, registration or local check alone does not verify a live
system.

Keep private readings, provider credentials, owner keys, one-use links, customer data and private grants out of public
reports and source control.
