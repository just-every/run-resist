# Installation acceptance

Use this checklist to evaluate an actual Resist installation. It is not a report that any account is deployed or that a
feature has been accepted. Keep provider readbacks, receipts and relevant command outputs with the installation owner;
do not publish credentials, tokens, owner keys, one-use links or private readings.

## Private dashboard

For the standard Run Edit Run Business deployment, the current grant-scoped `rer business run` invokes `rer deploy` to
manage the dashboard Worker and D1. Verify the deployed Worker and D1 against current provider state, and verify all of
the following:

1. The dashboard serves from the expected HTTPS origin with the intended dedicated Cloudflare Worker and D1 database.
2. The native owner identity is claimed, signed-out routes do not disclose private readings, and the owner can sign in.
3. The standard Business app appears in `installations.list`, its `app.pair` trust settings were deployed with
   `rer deploy --pair`, and `app.verify_owner` confirms the managed owner setup. The owner can open the app through
   Business **Open** and complete native sign-in.
4. For managed status, preview the full approved list with the paired command. Verify the stored state, membership and
   withdrawal history against the last private record. Guard the write with `--apply --if-roster` using this preview's
   revision. Confirm `match` and the target count. Guard an immediate repeat with the returned revision and verify
   `unchanged` with no write. In an isolated rehearsal, interleave a second approved change and verify that a stale
   preview or stale repeat fails without replacing it. Verify a removal needs the exact previous set of seed and script
   pairs. Never test conflicting writes on a customer's installation.
5. Read the manager-only observation after the scheduled sample. `not_enrolled`,
   `waiting` or `stale` is not current monitoring. Only an `observation.status` of `current` returns states for every
   target in the full approved roster. Of those states, only `matched` confirms signed release identity; `changed`,
   `unavailable` or `unverified` needs follow-up. The current session, grant, signed policy and enrollment expiry must be
   valid. This readback is not traffic analytics, request enforcement or Tail coverage and does not require owner sign-in.
6. An authorized owner session can see only the approved dashboard data. A signed-out request cannot read the private
   data frame.

The managed Business Worker receives the owner and pairing trust settings, not shared-account estate credentials or
account-wide reader tokens. Managed status requires no provider credentials in the dashboard. Direct account-level
readers belong only to an independent account owner's explicitly scoped installation. Cloudflare readings from that
direct site are aggregates, not a promise that every request or event is represented. An empty, delayed, sampled or
unsupported source is a visible coverage limitation, not evidence that traffic is absent or an app is healthy.

For an independent Cloudflare account-owner dashboard, also verify that its direct site grant, account, origin, scope,
credentials, Worker, D1 and schedule match the operator's approved installation record. The independent
[site installation guide](seeds/site/deploy/README.md) defines its reader setup and verification.

For a direct site that reads scoped defender receipts, verify that each reader maps to its approved Worker and that the
displayed status or receipt is current. These readings are informational; they do not deploy the defender or prove that
it is connected to application traffic.

## Scoped defender

Accept a defender release separately from the dashboard. Verify its own Cloudflare Worker, Durable Object and other
runtime state, service identity and deployment receipt. For every enrolled target, confirm that the exact provider Worker
identity, current serving version, host list, operating mode and source coverage match the reviewed grant.

For an initial observation rollout, confirm a recent scheduled check and fresh observations from each configured source.
Where live request coverage is expected, verify the actual route, inline or Tail connection and run an approved benign
request through that path. A successful check establishes only the tested path and time. Periodic data and Tail receipts
have different semantics; verify source status and freshness separately.

Before enabling enforcement, confirm that the active, explicitly authorized grant names the exact targets, serving
versions, hosts and `enforce` mode; that the required request source is live; and that a recovery path is available. Test
one benign guarded request, confirm expected application behavior, then verify the resulting defender receipt and serving
identity. Confirm only the behaviors enabled by that grant. Resist may apply a narrowly scoped temporary hold after
qualifying origin responses and may apply a privacy cache-header change when its explicit preconditions hold. These
controls do not establish comprehensive blocking or universal traffic coverage.

## Business handoff

For the standard managed deployment, retain the `rer deploy` result, the session's Resist tool entry, the app listed by
`installations.list`, the `app.pair` trust file and paired deploy result, and `app.verify_owner` readback. Verify the
expected Business deployment record, Worker and D1, then have the owner open Resist through Business **Open** and
complete native sign-in. If managed status is enrolled, retain the full seed and Worker pairs, signed receipts, enrollment
expiry and each reported status. Confirm the company's existing runbook has the daily manager duty. Do not treat this
status as traffic analytics or defender evidence. On confirmed withdrawal preview `--disconnect` using the still-approved
grant, active session and exact dashboard receipt. Verify `--disconnect --apply --if-roster` with this private revision
clears a previously enrolled list to `empty` with `retired` true. An opt-out alone does not clear the connection.

## Update and recovery

For every release, preserve the previous verified output and compare the new provider Worker version and storage identity
with the installation record. Verify the native owner, pairing, approved scope, managed app statuses and Business
deployment record when applicable. For a direct site roster update, inspect the full resulting roster and the next scheduled
reading. For a defender update,
re-read inventory and serving-version pins after the app release or rollback, and verify observations before relying on
the changed path.

If a check fails or is inconclusive, record what is missing and hold the affected operation at its last known verified
scope. Use the relevant [dashboard update and recovery guide](seeds/site/deploy/README.md#update-or-recover-a-deployment)
or [defender recovery guide](seeds/deploy/README.md#interrupted-or-uncertain-releases). An installation is not accepted solely
because `rer build`, a provider upload, a health endpoint or CI succeeded.
