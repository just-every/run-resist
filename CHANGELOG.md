# Resist changes

## 0.4.1

The first owner can claim a new dashboard from its `/signin` page in Chromium. The 0.4.0 page told the browser to hide its address, so the browser sent the form with `Origin: null` and the app refused the correct setup code with 404. The page now sends its origin, without a path. The app still refuses the form from any other address, and the setup code still works once.

The deployment checks screen draws every app mark for its light badge. Uptime, Lamp, Oncall, Pencil and Auth had switched to pale dark-mode colors there. The Resist mark is available as `public/brand/mark.svg`.

### Update from 0.4.0

Migration `0009_activate.sql` moves the dashboard from the 0.4.0 release to this one. It adds no tables and keeps the owner, sessions, settings and policy. Between the migration and the new Worker, the dashboard answers 503. Afterwards, managed deployment checks are inactive until the manager [previews and applies the approved app list](docs/ONBOARDING.md#enroll-managed-app-status) with the new deployment receipt. An independent account owner with a standard `rer deploy` dashboard renews its reader connection with the [activation command](seeds/skills/resist-seeds/activation.md). The scoped defender is unchanged and needs no release.

### Return to 0.4.0

Keep the database and migration 0009. Put the previous Worker version back, then run this statement on the dashboard's D1 database. Until it runs, 0.4.0 answers 503.

```sql
UPDATE eclipse_collector_release
SET operation='0be8023a-0f53-4f97-9128-8e1eee741b15',
    revision='bd48f10cda709152a218ba88aaa72e6ed1fc6c477d15608d5d317c3deb339ffd'
WHERE singleton=1 AND operation='455cef0f-ba24-4052-9942-18f7c367c8fc';
```

Apply the approved app list again. To move forward later, serve 0.4.1 and run the reverse statement. Migration 0009 does not run twice.

```sql
UPDATE eclipse_collector_release
SET operation='455cef0f-ba24-4052-9942-18f7c367c8fc',
    revision='6cc3d1385847c13c561dde475c6f34c246e8384c126b8693d9a1de7589e2649e'
WHERE singleton=1 AND operation='0be8023a-0f53-4f97-9128-8e1eee741b15';
```

The browser claim fault returns with 0.4.0. An owner who has already claimed the dashboard is not affected.

## 0.4.0

An independent account owner can use a site grant to collect Cloudflare traffic and edge readings for the approved scope. The dashboard identifies the observation window and shows when a reading is unavailable. Managed Run Edit Run Business status is a separate view of signed app-release identity, not traffic analytics.

The managed Business deployment uses the current grant with `rer deploy`, pairs the app for native owner sign-in, and can enroll the complete approved roster of signed app-release receipts in the same dashboard. Managed status reports `matched`, `changed`, `unavailable` or `unverified` once per minute. It has a maximum 36-hour lease with daily renewal and no provider credentials in the Business Worker.

For managed health status, keep a daily manager duty in the company's existing runbook. Reconcile the full roster, refresh after deployments, rollbacks and pairing, check expiry and policy, and alert on missing coverage. Guard each apply and repeat with the last reviewed private roster revision. A stale review fails without replacing the stored roster. Removing or replacing a Worker requires confirmation of the complete previous membership. Confirmed whole-Business withdrawal or opt-out requires an explicit disconnect.

The managed status view does not collect Cloudflare analytics, inspect Tail events or enforce requests. A separate scoped defender is required for request-path observation or control. Customer enforcement is not enabled by dashboard deployment; any effect needs its own authorized defender grant and verified connection.

Both paths require a native owner session for private dashboard data. A Run Edit Run Business owner opens the paired app through Business **Open**. The direct account-owner site uses its own account credentials, scope and recovery receipt.
