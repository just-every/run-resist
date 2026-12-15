# Resist

Resist checks the apps a Business has deployed and shows the results in a private dashboard. A separate Worker
defender can detect unusual traffic and apply approved controls to specific apps.

## Choose what to install

| Launch | What it does | Where to start |
| --- | --- | --- |
| Run Edit Run Business | Compares each approved app’s live deployment details with its signed release every minute. | [Business setup and onboarding](docs/ONBOARDING.md) |
| Independent Cloudflare account | Collects traffic and edge activity for Workers the account owner authorizes. | [Dashboard installation](seeds/site/deploy/README.md) |
| Scoped defender | Observes selected Workers, raises alerts and can apply bounded controls when authorized and connected. | [Defender installation](seeds/INSTALL.md) |

Installing the dashboard leaves customer traffic unchanged. Traffic controls require a separate defender release,
an approved policy and a verified connection for each app.

## Set up a Business

1. Follow the [operations guide](OPERATIONS.md). The Business manager runs `rer business run --grant … -- rer deploy`
   with the current grant to provision the dashboard Worker and its D1 database. For an existing Business, reuse its
   deployment receipt, environment and database.
2. Pair the app with the returned trust settings. The owner can then choose **Open** in Business to sign in.
3. [Enroll the approved apps](docs/ONBOARDING.md#enroll-managed-app-status) using their signed release receipts.
   Review the complete list before every apply. Use the private revision from the preview to protect the write
   and the returned revision to protect a repeat. If the prior membership is unclear, leave the installation unchanged.
   The dashboard checks deployment identity without receiving account-wide Cloudflare credentials.
4. After the first scheduled check, run the read-only preview again. Only a `current` observation
   includes app results. A `matched` app reported the identifiers expected for its signed release. Investigate
   `changed`, `unavailable` or `unverified` results. The check does not measure traffic or prove that requests were blocked.

Add the [daily manager duty](docs/ONBOARDING.md#daily-manager-duty) to the company’s runbook. Reconcile the full
roster after setup, deployment, rollback and pairing, and on each daily pass. Signed policy expiry or a signed Stop
suspends checks. Remove withdrawn apps promptly. Without renewal, the roster expires within 36 hours.

## Verify coverage

Use the [acceptance guide](ACCEPTANCE.md) to check owner access, current readings and evidence for each enabled
control. The [product contract](CONTRACT.md) describes what each installation can establish. The
[defender guide](seeds/README.md) covers observation sources, alerts, traffic wiring and recovery.

## Development

The checkout pins Node.js 22.20.0 and pnpm 10.12.4. See [operations](OPERATIONS.md) for setup, development, verification
and deployment. Run `pnpm run resist-seeds --help` for the scoped defender commands. Keep grants, credentials and
deployment receipts private.
