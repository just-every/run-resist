# Release the Resist dashboard

Run these commands from the seed repository with its pinned Node version.

```sh
npm ci
npm run build
npm run check:deployment-spec
npm run delivery:artifact
```

The artifact command needs a fresh `delivery-artifact/` directory. Its schema-2 manifest and raw modules contain the dashboard Worker, the adapter and its release fence. The first-party producer here comes from [Muslin at d212952](https://github.com/just-every/run-muslin/tree/d2129527ac5c2f71e88eef5f2884592c99a636e1/scripts/delivery/base). Its MIT notice is in [the producer directory](../../../delivery/base/LICENSE). The project descriptor pins the setup form by digest. After reviewing a release or settings change, use `npm run delivery:spec` to regenerate the descriptor, committed deployment specification and managed workflow.

Run Edit Run applies the D1 migrations, binds a private installation origin and runs the collector once a minute after the owner claim. Installation settings need the designated owner email, a persistent session secret, and a one-time owner setup code. The registered project's native first-claim form is at `/signin`. Retain the one-time code entered in the installation’s production settings, then use it at the installation's sign-in page. Base creates the configured owner and session in one transaction and durably closes the bootstrap endpoint. Enroll the owner's key in the signed-in dashboard. The registered path verifies closure against the durable owner record. A Business-managed import can instead use the broker's version-bound bootstrap and its post-claim publication to retire the temporary binding.

Supply the dedicated account's separate Cloudflare inventory and analytics readers, account ID and exact Worker roster in encrypted production settings. A roster larger than 4096 UTF-8 bytes uses the split fields from the [collector binding utility](../../../../seeds/site/collector/bindings.mjs). Clear superseded single or multipart roster fields together. Optional defender-manager readers grant access to the enrolled defenders' receipts. Consult the [reader setup](../../../../seeds/site/deploy/readers.md) before saving them. Verify provider target identities and any tenant isolation before connecting real readers.

`/startup` checks the D1 release fence. An owner can start and claim a private installation with no providers. Its startup response reports `collector: awaiting_configuration`, the schedule makes no provider requests and measurement health remains 503. An incomplete or inconsistent set of reader settings fails startup. A fully configured scope reports `collector: configured`. `/auth/setup-status` returns 409 before the claim, 200 for an active matching owner and 503 for missing authority. `/frame` requires the owner's session. A broker preview withholds the provider settings, disables collection and hides stored production frames. `/health` returns 200 only for a fresh qualifying measurement. Verify its timestamp, site revision and the signed-in dashboard's roster before recording operational coverage. An installed dashboard does not enroll a defender.

Keep every applied migration under its original name and digest. A new build, put-back or change to broker-bound readers/roster uses a fresh operation UUID and reviewed site and adapter hashes in `generations.mjs`. Append the corresponding activation SQL. Its predecessor check fences retired runtimes and preserves the owner's existing database and claim. Keep the original schema intact and review forward schema changes explicitly. The ordinary owner deployment can instead replace its installation-scoped encrypted reader connection via the native activation command. The D1 activation triggers fence old reads in flight; a stale or invalid connection returns to the private, unconfigured state.

The project-profile workflow calls the pinned trusted RER builder. Its attestation and the release cutter's publisher signature belong to those respective services. Publication also requires the admitted repository and publisher, a verified source revision, the approved license, and authorized hosting. A locally built artifact is unsigned.
