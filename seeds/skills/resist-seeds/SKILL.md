---
name: resist-seeds
description: Install or operate Resist for a business’s deployed Cloudflare Workers. Use for Run Edit Run seed coverage, release changes, real-time defence alerts, temporary holds and recovery.
---

# Operate Resist for a business

Use the company’s existing hosting account, release process and standing authority. Keep the detector running at the provider so it can respond while the manager is offline. An account operator owns the defender. A company sharing that account receives only its own deployment receipts and scoped status and alerts. Install `REPAIR_FEED_KEY` on the defender and load the same key for the issuer before using `manager-grant`. The manager uses `manager-watch` with the resulting short-lived, single-enrollment reader. See `seeds/alerts/README.md` at the package root.

Run `resist-seeds --help` from the installed distribution. In a source release the equivalent is `node seeds/bin.mjs --help`. Read the release’s `OPERATIONS.md` for the `rer` entry points. Use the relevant command’s help before passing private inputs. Keep configuration, receipts and cursor state outside source control, in an owner-only directory. Put credentials in the approved secret manager.

## Install or refresh

- Reconcile the operating company’s successful release receipts using `fleet`. Select the account, service and receipt sources. For an independent deployment, use exact script names confirmed by its owner. Add `--route-host HOST` for existing exact `HOST/*` Worker Routes without a scheme. Check coverage of companion Workers, aliases and alternate traffic paths.
- Read the holds in `report.json`. A Worker name is insufficient to establish ownership. Verify the selected company, account, service, mode and host set before recording approval under standing policy. Begin new registrations in observation. Keep uncertain targets visible to the account operator. Do not give a shared account’s full inventory to a company manager.
- For a saved observation proposal use `validate --discovery` with the matching inventory. Offline results leave serving pins unverified. Rehearse with `deploy`. Publication needs `--apply`, a separate deployment credential and exact approved scope. Check the result independently. Reconcile an uncertain write with the provider before doing anything that could repeat it. Retain the previous deployment receipt for updates.
- Connect an exact route over a verified Worker Custom Domain or have the app’s release owner install the inline adapter. Preserve existing routes. Use a named binding where supported or the documented HTTPS mode with its own per-script secret. For inline promotion, release the admission-enabled wrapper while the defender observes. The `producer` command needs a separately approved enforce grant pinned to the currently serving app to build that wrapper. After the app release, obtain a fresh fleet proposal, pin the actual serving release, approve it and update the defender using its previous deployment receipt. Verify normal application behavior and recent admission on each authorized hostname after both sides are enabled. Tail observes events after execution. See `seeds/producer/README.md` and `seeds/INSTALL.md` for the full sequence.
- After a deployment or rollback, reconcile the new owner receipt. A standing release policy may follow a replacement on the exact agreed scope. A changed owner, identity, host set or failed verification needs reconciliation. Avoid removing a routed host from a live policy before restoring its origin.

## Run the service

Use `doctor` after setup, a release, an alert or any suspected monitoring interruption. Distinguish scheduled inventory, recent activity, actual ingress delivery and permission to act. Quiet traffic and missing metric rows are inconclusive. Watch the authenticated alert feed from a saved cursor and preserve the next cursor only after successful processing. When history has a gap, reconcile current holds and deployment state first.

Use `resist-seeds view --reader "$state/manager-reader"` to inspect live evidence for one Worker using the reader directory issued for that business. Open the printed private launch file on the same computer and use `Ctrl+C` to end the local session. Keep account credentials and other businesses' evidence with the account operator. For a company-scoped offline handoff, use its approved single-Worker manifest and separate `TARGET_STATUS_TOKEN` with `doctor --script SCRIPT --status-reader --include-usage`, then render the resulting receipt with `view --doctor`. Read the recorded check time and scope before reporting coverage. [Defence view guide](../../view/README.md)

Resist can limit a particular stream of rejected operations and tighten a cookie response’s cache policy. A temporary hold can affect visitors sharing an address and operation. Check affected and unaffected traffic, receipt, expiry and restored behavior. An aggregate spike or incident description supplies no authority to edit code. Use the separately authorized repair workflow only for its pinned release and verify the resulting deployment and service health.

For an unwanted effect, release its action ID or pause the target. Verify normal service at the origin. Detach a route using its saved custody receipt or restore the app’s earlier entrypoint through its release process. Resume against the current approved enrollment only after a successful check. Report what was protected, what changed, the observed result, remaining gaps and the next operator action.

For the hosted Resist dashboard, deploy a dedicated Worker and D1 for the verified Business owner. Follow the [paired Business installation guide](business-site.md) to check its first sample, register the app and open it through the owner’s Claim page or Tools.
