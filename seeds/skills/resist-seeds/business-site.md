# Open Resist from a Run Edit Run Business

The manager can install Resist in the Business’s own Cloudflare account and register it as a private app. The Business owner can use its native sign-in to see traffic for the Workers in the approved site grant.

## Deploy from the paired computer

Read the current handover and policy through the paired device. Use the session ID assigned by the harness throughout the pass. The manager owns the report. A specialist returns its verified receipt to that manager.

```sh
rer business call read_handover --json
rer business call read_policy --json
rer business call business.profile.read --json
rer business installations list --json
```

Proceed under the Business’s deployment authority when `stopped` is false. Take `grant` from the approved Cloudflare grant in that handover. Copy `profile.business_id` from the paired profile into the manifest’s `businessId`. Match the grant’s `account_id` and the verified `owner_email` to that manifest. Check the owner’s instructions for each binding, Worker and database. Reuse a previously verified Resist installation at the same address. If another app uses that address or Resist is already registered elsewhere, reconcile the inventory before deployment or registration.

Use a dedicated Worker and D1 with `scopeMode` set to `bindings` and owner-approved targets. The Business’s own deployment administrators control its Worker code and can access the data available to that code. Install persistent inventory and analytics readers authorized only for that Business’s account. A shared hosting or fleet operator keeps its estate credentials in its own account. Its account-wide installation has no Business handoff.

From the standalone release, use separate new private output directories outside Git and follow the site grant format in OPERATIONS.md. Load the installer’s private reader credentials and stable session secret through the Business’s approved secret manager. The paired command supplies the short-lived deployment credential. Run plain `rer` from the paired computer and use the harness’s usual command guard.

```sh
umask 077
rer build -- --site "$manifest" --out "$build_dir"
rer business run --grant "$grant" -- rer deploy -- --site "$manifest" --out "$apply_dir" --apply \
  --business-session "$session" --business-grant "$grant"
```

The outer command obtains a short-lived Cloudflare credential for the selected Business. The installer checks that grant, the assigned active session, the verified owner, Business ID and app inventory before changing Cloudflare. For an existing installation, supply its previous private receipt as directed by the installer.

If this installation fulfils an outside-software choice, add `--requested-for "$choice"` using the exact `wanted[].words` from the current handover. Omit it for ordinary installations. The installer checks the choice before publication and again before reporting. Business can move an older app when another address declares the same choice. Its agent inventory omits the choice words on existing apps. If another agent-reported app outside the catalogue could be moved, the installer refuses the association. The owner can check the existing assignment in Business Setup. For an ordinary Resist installation, omit `--requested-for` and leave the setup choice unresolved. For a specific outside choice, use its existing installation if already assigned or complete the authorized reconciliation in Business before rerunning. An agent cannot read the owner’s full session inventory through its paired credentials.

A healthy publication checks provider custody, the native owner, cron, signed-out routes and a recent sample. The installer rechecks the pairing, submits one working report, then reads `installations.list` to verify the address, version and check time. `business.state` equal to `registered` confirms the app readback. `business.session_state` stays `working`. Use the returned `business.app` ID for `rer business call installation.status --app "$app" --json`. The output also gives the signed receipt path.

## Resume an installation

When the first sample is still propagating, paired apply polls public health every eight seconds, for up to three minutes from the start of the site command. Each probe has a five-second deadline. An `awaiting-sample` result gives the signed uploaded receipt. If registration was interrupted after verification, use the signed verified receipt instead. Check the current Business inventory and session before retrying an uncertain response.

Run the following command with the current approved manifest, a fresh private output directory and the same site session secret. Include the original `--requested-for "$choice"` when it still matches the active outside choice.

```sh
rer business run --grant "$grant" -- rer deploy -- --site "$manifest" --out "$verify_dir" \
  --verify --previous "$receipt" --business-session "$session" --business-grant "$grant"
```

This command rechecks the current Worker identity and version, D1, collector, roster, claimed owner and public routes without uploading or changing Cloudflare. A fresh healthy result and current pairing are required before the Business report. An empty roster yields no registration. To change the roster on apply, supply the previous receipt and `--previous-manifest` for the approved old scope. The independent operator can verify without Business registration using ordinary account credentials and `--verify --previous` in a fresh output directory.

The scheduled harness closes its session when the work is finished. Omit `tools` on that report to retain the session’s reported apps, or supply every app that session is keeping. Business Tools shows an address once a finished or stopped session retains it.

## Open the app as its owner

While the manager is working, the signed-in owner can open the returned `business.claim_path` in their Business. For an ordinary private installation the Claim page has an **Open Resist** button immediately. The app details header links directly to the site’s public sign-in page. On the Business **Overview**, look under **Your tools** for **Open Resist** when available. After the manager finishes, the direct Tools page at `/business/<business-id>/tools` lists the app under **Set up by your agent**.

An outside setup choice has an additional platform check. For a private dashboard, Business requires a separately verified self-host owner origin before it enables **Open** on the Claim or Tools page. Registering the app and checking its native owner do not create that platform verification. Treat the returned outside app as registered until that owner verification is present. This installer does not report a public customer opening or a completed owner sign-in.

The owner-only action posts to `/api/business/:businessId/tools/open`. Business resolves the Worker and its D1 using its Cloudflare connection, writes a fresh one-use grant for the claimed owner, then sends the browser to the native sign-in confirmation. Confirm there to reach the dashboard. Reading the dashboard or its data frame requires a valid claimed-owner session. The report carries the public `/signin` path.
