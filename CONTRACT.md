# Resist contract

## Product target

Resist gives a Cloudflare account owner a private view of scheduled traffic readings, gives a Run Edit Run Business a private comparison of deployed apps with their signed releases, and offers a separate Worker service for observing and applying explicitly scoped request controls. It is for a company already running apps on Cloudflare Workers that needs an account-owned dashboard and wants the option of independently reviewing and wiring limited protection for selected apps. Its first buyer is the US-based founder or platform operator responsible for one or more customer-facing Workers; this release does not set a product price.

| Field | Detail |
| --- | --- |
| Category | Cloudflare Worker traffic visibility and scoped request defense. |
| Incumbents a buyer switches from | Cloudflare Workers Metrics and Analytics, Cloudflare Security Analytics, and customer-built account dashboards and Worker rules. These remain available alongside Resist; Resist does not replace Cloudflare's control plane. |
| Also beat | Cloudflare Workers Observability and Custom Dashboards, plus customer-built combinations of logs, Tail Workers, and request handlers. |
| First buyer | US small software business with production Workers and a Cloudflare account; founder or platform operator. Product price is not set in this release. |

Cloudflare's own [Workers metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/), [Security Analytics](https://developers.cloudflare.com/waf/analytics/security-analytics/), and [Custom Dashboards](https://developers.cloudflare.com/analytics/custom-dashboards/) define the provider-native alternatives. These pages describe Cloudflare products, not Resist compatibility or proof of Resist coverage.

**Primary journey:** a Run Edit Run Business deploys the private Resist dashboard and D1 through its current grant and `rer deploy`, pairs the app for native owner sign-in, then enrolls the full approved roster of signed app releases in managed status; a Cloudflare account owner may separately install a direct site grant for scheduled traffic readings, while each defender remains separately deployed and authorized.

## Core

### Private dashboard

#### SITE-001 — Dedicated owner dashboard

**Requirement.** A Run Edit Run Business can use its current Business grant with `rer deploy` to publish its private Resist dashboard in a dedicated Worker with its own D1 database and native owner setup, then pair the Business app. A separate Cloudflare `--site` grant is an optional independent hosting path, not a prerequisite for the managed Business dashboard or status enrollment.

**Acceptance.**

1. The managed deployment has verified Worker and D1 identities, an HTTPS origin, a claimed native owner, and an owner-only session.
2. Signed-out public routes do not disclose private traffic readings. A signed-out request to the private data frame is refused.
3. The paired Business owner receives the native sign-in path for the deployed dashboard. The managed app remains in its Business deployment inventory after verification.

#### SITE-002 — Scoped scheduled readings

**Requirement.** A direct account-owner site grant can collect scheduled Cloudflare traffic aggregates for its configured scope. A bindings scope contains only explicitly verified Worker identities. An account scope is for the account operator and includes only the eligible deployments defined by the installed release. Separately, managed Business enrollment reports the signed release identity of its approved app roster without placing account-wide readers in the Business Worker.

**Acceptance.**

1. A direct site owner can identify the current scope, Worker roster, reading interval, data source, freshness and visible coverage gaps.
2. Scheduled collection can continue while the owner's browser is closed; missing or delayed readings remain distinguishable from a zero count.
3. Managed Business status compares signed app-release receipts every minute for the full approved roster and reports `matched`, `changed`, `unavailable` or `unverified`; its health-only enrollment expires within 36 hours, renews daily and stops when signed policy expires. It does not provide Cloudflare analytics, request enforcement or Tail observation.
   The paired manager can compare the proposed and stored rosters privately and condition each write on the reviewed
   revision. A different enrollment cannot be replaced by an unguarded target apply. Dropping or replacing a Worker
   requires the complete prior membership. An explicit whole-Business withdrawal remains available separately.
4. Provider sampling, attribution limits, absent data and unsupported sources remain visible as uncertainty. The dashboard does not claim complete request capture or application health.

### Scoped defender

#### DEF-001 — Verified enrollment

**Requirement.** An operator can prepare a private defender grant for exact Cloudflare account and Worker identities, optional exact host routes, service identity and mode. The release process checks provider metadata and the current serving version before deployment.

**Acceptance.**

1. A proposed grant identifies its selected scripts, hosts, modes and source configuration; an inventory conflict, missing identity or stale serving version prevents a verified proposal.
2. Workers discovered outside the selected grant are not enrolled or authorized for changes.
3. A successful deployment returns a custody receipt that can be used to identify and verify the same defender installation on its next release.

#### DEF-002 — Observation and incident evidence

**Requirement.** The defender collects the supported Cloudflare aggregate, perimeter, edge, inline or Tail observations configured for each enrolled Worker. It records minimized incident and coverage receipts for the operator.

**Acceptance.**

1. The operator can inspect current account and per-Worker health, the latest completed collection, configured source status, receipt freshness, alert feed and missing intervals.
2. Evidence identifies the enrolled Worker and its relevant release or observation context without storing raw request bodies, headers, paths or addresses in its minimized ledger.
3. A periodic aggregate, incident, service fault or cross-Worker timing correlation alone never proves a common attack or authorizes a traffic effect.

#### DEF-003 — Bounded request-path controls

**Requirement.** On a verified and explicitly configured path, an authorized defender grant can apply the release's bounded controls to qualifying observed responses. Supported controls include a short hold scoped to a specific enrolled Worker, hostname, method, path and client network address, and a cache-privacy adjustment when an eligible response explicitly permits shared caching.

**Acceptance.**

1. Each effect is evaluated against a current enrollment, serving identity, configured host and required source evidence; missing or stale authority prevents the effect.
2. A hold affects only its recorded scope and duration. A hold or cache change has a corresponding response receipt that the operator can read and release or reconcile.
3. The application retains its normal behavior outside the verified path and conditions. When admission or attribution is unavailable, the defender does not claim that the request was protected.

#### DEF-004 — Pause, release and restore

**Requirement.** The operator can pause an enrolled Worker to stop new effects, release a specific active hold, recheck current enrollment, and detach a route the defender owns using its recorded custody receipt.

**Acceptance.**

1. A pause stops new traffic effects for that target and returns its current state; it does not silently remove an in-path route.
2. Releasing a hold identifies the selected action and Worker. Route detach verifies the recorded route identity and reports whether the baseline was restored.
3. Updated or rolled-back app releases require fresh inventory, serving-version pins and coverage checks before the changed path is relied on.

## Agent surface

Agents operate Resist for a named account operator or Business role using the managed Business `rer deploy` and pairing path, managed app-status enrollment, the direct account-owner installer and the scoped defender CLI. The company's own policy determines what an agent may execute, what a person may review, and what is off. The contract does not assign a fixed disposition to any tool or risk class.

| Tool | Job | Core clauses served | Risk classes it can carry |
| --- | --- | --- | --- |
| `rer business run --grant "$grant" -- rer deploy` | Provision or update the standard private Business dashboard through the owner-deployment adapter, including its D1 and native owner setup. `app.pair` and `rer deploy --pair` connect the app to Business. | SITE-001 | standard, external, access, security, destructive |
| `rer setup`, `rer build`, `rer verify` | Prepare local setup, build the production Worker, run the declared product journeys and inspect its local deployment specification. | SITE-001, SITE-002 | standard, security |
| `rer business run --grant "$grant" -- node seeds/managed/command.mjs ...` | Preview the complete approved Business roster. Use `--apply --if-roster` to enroll or renew signed releases, adding every `--prior-member` on removal or replacement. For a confirmed withdrawal, preview `--disconnect` and clear with its reviewed revision under the current grant, session and dashboard receipt. | SITE-002 | standard, external, access, security |
| `rer business run --grant "$grant" -- node seeds/activation/run.mjs ...` | Optional direct-account workflow: with its approved grants, receipts, runtime readers, prior site custody and standing scope, reconcile that account's site and publish or renew its observing defender. It does not change application routes, code, mode or Tail configuration. | SITE-002, DEF-001, DEF-002 | standard, external, access, security, destructive |
| `node seeds/rer/release.mjs setup`, `build`, `deploy` | Prepare and operate the optional independent dashboard grant or scoped defender using exact Cloudflare inventory, approved grant and custody receipts. | SITE-001, SITE-002, DEF-001, DEF-002 | standard, external, access, security, destructive |
| `pnpm run resist-seeds -- validate`, `status`, `alerts`, `watch`, `doctor`, `view` | Validate a selected defender scope and inspect its health, receipts, alerts and coverage. | DEF-001, DEF-002, DEF-003 | standard, external, sensitive |
| `pnpm run resist-seeds -- pause`, `release`, `wiring` | Pause or release an identified effect, or plan, attach and detach a verified route. | DEF-003, DEF-004 | external, security, destructive, live |

The default managed deployment and advanced commands are documented in [OPERATIONS.md](OPERATIONS.md) and [`seeds/INSTALL.md`](seeds/INSTALL.md). Every tool consumes the company's current policy and the named person's role. An agent does not widen its own authority, act outside that role, solve a CAPTCHA, or enter a person's password or second factor.

## Later

No later capabilities are committed in this release. Provider and product boundaries are listed below.

## Boundaries

- Dashboard and defender are separate deployments, credentials, state, scopes and update paths. Hosting the dashboard does not enable protection or put Resist in an app's request path.
- Managed Business enrollment reports signed deployment integrity only; Cloudflare aggregate analytics use a separate account-owner site scope. Shared-account estate credentials do not go in a Business Worker.
- Resist is for Cloudflare Workers and their supported Cloudflare observation/control surfaces. It is not a general-purpose SIEM, full WAF, endpoint sensor, cloud-independent control plane or guarantee against attacks.
- Provider aggregates can be sampled or delayed. Tail observes after execution; scheduled metrics are periodic. Direct aliases, previews, non-HTTP events, unmapped apps, unassigned Workers and platform asset paths can fall outside a selected coverage source.
- A configured enforce mode has narrowly bounded effects and requires exact live identity, host and source evidence. A clean status probe, model decision, periodic signal, build, upload or registration does not prove comprehensive protection.
- Existing app services remain in place until their owner separately changes routes or releases an inline integration under the applicable company authority.

## Homepage claims

| README claim | Clauses |
| --- | --- |
| "Private dashboard" in a dedicated Worker and D1 with native owner sign-in | SITE-001 |
| "scheduled Cloudflare readings" for approved Workers | SITE-002 |
| "separately installed, scoped Worker defender" | DEF-001, DEF-002 |
| controls are bounded and require a separate release and verified connection | DEF-003, DEF-004 |
| build or upload alone does not prove live collection or protection | SITE-002, DEF-002, DEF-003 |

## Status

Judged from the code and tests at commit `c81a08ccdb64653d3186d78f8ddfce41521878cd` (15 December 2026).

| Clause | Title | Kind | Status | Evidence | Gap |
| --- | --- | --- | --- | --- | --- |
| SITE-001 | Dedicated owner dashboard | published | partial | `seeds/site.mjs`, `seeds/site/auth/signin.mjs` | Live hosting, owner handoff and continuing D1 operation must be verified for each Business installation. |
| SITE-002 | Scoped scheduled readings | published | partial | `seeds/site/collector.mjs`, `seeds/managed/enroll.mjs`, `test/managed-integrity.test.mjs`, `test/managed-roster.test.mjs` | A managed check requires a current roster and policy. Cloudflare readings require approved readers and fresh provider data. |
| DEF-001 | Verified enrollment | published | partial | `seeds/fleet.mjs`, `seeds/cli/grant.mjs` | Each target account and serving identity must be rechecked at deployment. |
| DEF-002 | Observation and incident evidence | published | partial | `seeds/metrics.mjs`, `seeds/runtime/coverage-watch.mjs` | Source freshness and target coverage must be verified against the live installation. |
| DEF-003 | Bounded request-path controls | published | partial | `seeds/engine/response.mjs`, `seeds/engine/edge.mjs` | An effect is established only for a live verified path and the exact scope in its active grant. |
| DEF-004 | Pause, release and restore | published | partial | `seeds/wiring.mjs`, `seeds/wiring/teardown.mjs` | Recovery remains specific to the route, origin and custody receipt of each installation. |
