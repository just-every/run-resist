# Activate and renew observation

Run this in the checkout that owns the deployed dashboard, after each successful application release or rollback and on every manager pass. Serialize the whole release and reconciliation for one company. Use a private directory per installation. This command updates the existing dashboard only. It can publish a dedicated observing defender. It never changes an application's route, code, mode or Tail configuration.

Read the [Business handover](business-site.md), profile, installations and current company policy. Use the signed release already selected in the fresh catalogue. If Resist was removed, held, opted out, superseded or has no verified publisher signature, stop activation and renewal. Confirm the connected account is dedicated to this Business, the owner and session are active, and the policy covers observation, publication and rotating read access. The grant must belong to this executor and account and include both Workers and D1 write permission. This command requires a dedicated account. On shared hosting leave defender activation pending until the deployment supports tenant-scoped inventory, analytics and publication. Never put shared account readers into a Business Worker.

1. Keep the normal signed release checkout and its healthy `rer deploy` owner state. Confirm the exact environment, immutable dashboard Worker ID from provider inventory, D1, owner claim, sign-in and collector migration. For a Business deployment, finish pairing and owner verification on that same Worker. Confirm that its Business settings and signed policy have been adopted and are current. Leave the policy relay running so they can be refreshed. Retain the original session secret in private custody. Do not apply the separate site installer over this Worker. For a dashboard created with `resist-seeds site`, keep its original approved site manifest and signed receipt.
2. Select only this Business's deployed apps under current authority. Match the installation listing and release to the exact Worker name, project, environment, component and HTTPS origin. Collect the completed, healthy owner receipts and verify live single serving versions. A tool report, prefix or account alone is insufficient. If there are no eligible Workers, keep the dashboard available and resume after the first eligible release.
3. Prepare a [bindings-scoped site grant](../../site/deploy/README.md) for that exact existing installation using the immutable Worker IDs and seed assignments. Set `businessId` from the paired profile. Do not include `readerDigest` or separately set `RESIST_READERS`. Review the [defender fleet proposal and standing approval](../../fleet/README.md) for the identical set. Every target must be pinned and in `observe` mode. Use the canonical owner receipt paths. A newly added or removed app, reassignment, host change, skipped release or rollback requires a reviewed reconciliation.
4. Record the following private configuration only within actual approval. Use absolute paths. Set `approved` to true only after confirming authority for the exact grants, dedicated defender publication, reader issuance, renewal and same-site update. Use the positive `seq` from `read_policy` for `policySeq` only once a policy is in force. A policy with a pending revision can have a positive sequence. The command requires autonomous permission for access, security settings, live changes and sensitive reads. If a relevant policy needs approval or a usage limit, leave the pass pending for review. This allows only manager reader digest updates to this site and the standing fleet's approved release progression. Keep the approvals and state outside Git, with files mode 0600 and directories mode 0700. The native owner receipt may stay in its original checkout.

```json
{
  "version": 1,
  "approved": false,
  "action": "observe-and-renew",
  "company": "company-label",
  "accountId": "<Cloudflare account ID>",
  "business": {"id":"<Business ID>", "grant":"<grant ID>", "policySeq":1},
  "site": "/private/resist/site.json",
  "defender": "/private/resist/observe.json",
  "standing": "/private/resist/standing.json",
  "dashboard": {
    "type": "rer",
    "receipt": "/checkout/.rer/deploy/production.json",
    "environment": "production",
    "workerId": "<immutable dashboard Worker ID>"
  }
}
```

Only for a site previously published by the separate signed site installer, use `"dashboard":{"type":"site","receipt":"/private/resist/site-receipt.json"}`. For an already deployed defender also supply top-level `defenderReceipt` pointing to its matching verified custody receipt. Preserve these initial documents. The signed private checkpoint tracks later forward releases. If the grant or policy changes, review the new authority and update only `business.grant` and `business.policySeq` for this same Business and installation. A changed policy, executor or grant renews the readers. The complete manager reader package must fit the dashboard’s 4,096-byte limit. Reconcile the roster under fresh approval if it does not fit.

Use the approved secret store to load distinct dashboard `INVENTORY_TOKEN`, `ANALYTICS_TOKEN`, stable `SESSION_SECRET`, defender `DEFENDER_INVENTORY_TOKEN`, `DEFENDER_ANALYTICS_TOKEN`, stable `ADMIN_KEY`, `IP_KEY` and `REPAIR_FEED_KEY`. Each runtime needs Workers metadata or scripts read, Zone Read, account Analytics Read and the required zone analytics or route reads for the approved hosts. Check [defender permissions](../../INSTALL.md) before publication. A deployment lease is a separate credential. Never substitute it for runtime access. The native owner site can start without collector settings. For a site with existing collector settings, wait for a scheduled sample using those exact credentials and the compact normalized binding JSON. Resolve any mismatch through the owning release.

```sh
umask 077
rer business run --grant "$grant" -- node seeds/activation/run.mjs \
  --config "$config" --state "$state" --business-session "$session"
```

For an independent account operator use `"business":null`, omit `businessId` from the site grant, and supply that account's `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` directly to the command without the Business wrapper or session option. Do not switch a Business installation to operator mode.

## Verify and maintain

- A pending result exits nonzero with the next check. After publication allow the next scheduled defender cycle, then the site's own collection and analytics window. Repeat the same command with the same state. Investigate missing authority or a failed read. Never substitute an unapproved script or create a replacement site. After a failed registration, retry with the same checkpoint. The command checks the Business inventory and reports only the existing site. After a defender upload with interrupted verification, the next pass uses the signed upload to verify it without publishing again.
- `enrolled` counts verified defender enrollments. `observing` also requires the fresh scheduled doctor checks, matching serving pins and complete delivery. `noRow` is a successful read without traffic evidence. `reporting` confirms a fresh private dashboard frame containing each approved observing target. `registered` confirms the Business readback. `realTime` counts targets with the stronger live source evidence. None of these authorizes or demonstrates enforcement.
- The ordinary owner release reads an authenticated encrypted D1 connection bound to the deployed generation, owner, session secret, origin and serving version. Its connection carries scoped readers and, only for an unconfigured site, the approved collector credentials. A paired site suspends these reads when the local Business policy is paused, changes or expires. An opt-out stops renewal on the next manager pass. It does not revoke provider credentials. The signed site installer uses a forward publication with the new reader digest. Manager readers last a day. Run at least every few hours to renew before the final six hours elapse. A changed enrollment or lost verification lease also needs fresh readers. Each replacement starts its journal at issuance. `journalResumedAt` warns of a possible history gap.
- On departure or withdrawal, stop renewal. With a still-active, authorized grant and session, use the same command with `--disconnect` to retire this connection. The existing native deployment needs only the site session secret, the grant's deployment credential and the original private approval files and checkpoint. An independently signed site still needs its approved collector readers and current roster for a forward publication. If the roster has departed, retire the provider credentials and reconcile its signed site grant under site recovery. Revoke provider readers and retire the defender separately under current authority. Independently held reader copies expire at their issuer deadlines. With an ended lease or stopped Business do not perform a write. Arrange revocation through the account custodian.
- Keep signed custody and the latest checkpoint together. After interruption, confirm no publisher is active before removing a stale `pass.lock`. Inspect [defender recovery](../../deploy/README.md) or [site recovery](../../site/deploy/README.md) for uncertain writes. Preserve the exact signed stages, grants and previous release. Do not delete the checkpoint to force an upload.
