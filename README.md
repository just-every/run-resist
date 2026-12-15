# Resist

Resist provides a private Cloudflare dashboard, a managed Business view of signed app release status, and a separately
installed scoped Worker defender. The dashboard and defender are different services: hosting the dashboard does not put
it in a request path or enable protection.

## Choose what to install

| Launch | What it does | Where to start |
| --- | --- | --- |
| Standard Run Edit Run Business | The current Business grant wraps `rer deploy` to manage a private dashboard Worker and D1, then pairs the app for native owner sign-in. Managed enrollment reports the current status of signed app releases in that same dashboard. | [Business setup and onboarding](docs/ONBOARDING.md) |
| Independent Cloudflare account | An account owner can publish a separately managed dashboard Worker and D1 from an explicit site grant and collect its approved Cloudflare aggregate readings. | [Independent dashboard installation](seeds/site/deploy/README.md) |
| Scoped defender | A separate Worker checks only the Workers and serving versions in its approved grant. It can observe, alert and, when explicitly configured and connected, apply bounded request-path controls. | [Defender installation](seeds/INSTALL.md) |

Run Edit Run managers: add the [managed status and daily reconciliation duty](docs/ONBOARDING.md#daily-manager-duty) to the company's existing runbook.

The dashboard is a private read surface. A managed Business view reports signed app-release status; an independent account-owner site can collect Cloudflare readings. Neither inspects or changes application requests, enforces a policy or installs the defender. Resist protection requires its own defender release and a separately reviewed connection for each app.

## Start with a fresh installation

Use the [operations guide](OPERATIONS.md) for install and release commands. In the standard Business path, `rer business run --grant … -- rer deploy` provisions the private Resist Worker and D1 through the managed owner-deployment adapter. The Business app is paired with the returned trust settings, and its owner uses Business **Open** to claim native sign-in. The managed status workflow links signed current app-release receipts to this same dashboard and reports whether each approved deployment is matched, changed, unavailable or unverified. It needs no Cloudflare account credentials in the Worker and does not claim aggregate traffic analytics. Shared-account estate credentials do not go into the Business Worker, and a second custom dashboard is not needed for this managed status view.

An enrollment is not a current check: use its read-only result after the scheduled sample. Only `current` includes target states, and only `matched` confirms a target's signed release identity.

For an existing Business, use the same managed dashboard and update it with the current handover grant and environment. Reconcile the full approved roster and verify status after every helper returns, deployment, rollback or pairing, and each daily pass; keep current paired receipts and standing authorization. For Cloudflare aggregate readings, use an independent account-owner site grant. For a scoped defender, follow its separate grant-based installation and verification. The dashboard does not sit in app traffic or enforce policy.

## What to verify

Treat each deployment as its own system. Check the managed dashboard's owner and D1 identity, paired installation and full approved roster. Managed status reports release identity, not traffic analytics. For an independent account-owner dashboard, verify scheduled reading freshness and provider sampling or coverage gaps. For a defender, check enrolled Workers, serving-version pins, active observation source, target health and evidence for each enabled control. A successful build or upload alone does not prove live monitoring or protection.

Read [ACCEPTANCE.md](ACCEPTANCE.md) for the per-installation evidence to collect, [CONTRACT.md](CONTRACT.md) for product scope and boundaries, and [OPERATIONS.md](OPERATIONS.md) for commands and recovery. The detailed [defender guide](seeds/README.md) explains coverage sources, alerts, traffic wiring and their limits.

## Development

The source checkout pins Node.js 22.20.0 and pnpm 10.12.4. Use the [operations guide](OPERATIONS.md) for setup, local verification and the standard grant-scoped `rer business run --grant … -- rer deploy` path. For the advanced scoped defender CLI, run `pnpm run resist-seeds --help` and follow [defender installation](seeds/INSTALL.md); keep its manifest, credentials and receipts private.
