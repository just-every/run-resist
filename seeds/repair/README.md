# Approved seed security updates

A separate Node process can apply a prepared security change for one enrolled seed and one vulnerable revision. The operator associates a reviewed repair commit with repeated origin denials on this target. The defender must report a current deterministic action with eight or more uninterrupted denials, corroborated by the active action and original edge alert in the target ledger. The operator decides in advance which fix is appropriate for that signal. A denial alone cannot diagnose a particular vulnerability.

## Deploy a prepared Cloudflare Worker version

The external Node 22 runner can publish a previously tested security update directly to an owned seed Worker. Use this path for seeds whose HTTPS `/health` returns HTTP 200 and JSON containing `status: "ok"`, `ok: true`, and `deployment.versionId` from the Cloudflare version metadata binding. Choose an exact production host in the defender's enforce enrollment. The runner sends an unauthenticated request to that fixed path and requires the expected version before and after publication.

Upload and test the candidate version in advance through the owner's release process. Record its full version UUID. After staging, confirm the defender's revision, current deployment and single 100% serving version. Serialize **all** publication for this Worker from initialization through verification or incident reconciliation. Pause competing CI releases and exclude dashboard, Wrangler, and other runner writes. Use one persistent journal and one active runner for this grant. Cloudflare's create-deployment API exposes no documented compare-and-swap field for the previous deployment. An uncoordinated publisher can race the final read. Use this path only when the owner controls every writer. [Create Worker Deployment](https://developers.cloudflare.com/api/workers/deployments/methods/create/)

Create a private grant file with exactly these fields.

| Field | Approved value |
| --- | --- |
| `version`, `approved`, `effect` | `1`, `true`, `"cloudflare-version"` |
| `accountId`, `service`, `adminHost` | Exact Cloudflare account ID, defender name and its workers.dev hostname |
| `script`, `revision` | Exact enrolled seed Worker script and enrolled inventory timestamp |
| `deploymentId`, `activeVersion` | Current deployment UUID and its single 100% serving version UUID |
| `preparedVersion`, `tested` | Full UUID of the newer tested version of the same Worker and explicit boolean `true` |
| `exclusiveWriter` | `true` after the owner has reserved publication as described above |
| `healthHost` | Enrolled seed hostname serving the version-bearing health check |
| `validFrom`, `expiresAt` | Start (inclusive) and end (exclusive) of publication permission, in Unix milliseconds |

Place the grant in an owned mode 0700 directory outside a Git checkout, with mode 0600. Supply the defender's read-only `REPAIR_FEED_KEY` and a distinct `REPAIR_CLOUDFLARE_TOKEN` only on the external runner. Scope the token to this account and Worker with Individual Workers Editor where available. A legacy Workers Scripts Write token has broader authority, so isolate the account if using it. Set the token's expiry to match the grant. [Deployment token permissions](https://developers.cloudflare.com/api/workers/deployments/methods/create/)

```sh
node seeds/bin.mjs repair init /private/repair/grant.json /private/repair/state.sqlite
node seeds/bin.mjs repair watch /private/repair/grant.json /private/repair/state.sqlite
node seeds/bin.mjs repair status /private/repair/grant.json /private/repair/state.sqlite
```

Initialize within the grant window while the seed is healthy. This performs reads and records the current end of the defender feed. Run `watch` under supervision with that same journal. For a qualifying deterministic hold, the runner checks both version identities, verifies the live deployment and checks the authenticated current action, enrollment and host immediately before claiming the journal. It then requests 100% traffic on the prepared version. The receipt's `run` field contains the deployment UUID for this provider. The runner checks that exact deployment is serving, probes health for the new version, then checks the deployment again. `deployment-verified` records those observations from this runner's location. Propagation across Cloudflare locations can take additional time. [Get Worker Version](https://developers.cloudflare.com/api/workers/versions/methods/get/) · [Read the active deployment](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/#find-the-commit-for-a-deployed-version) · [Versions and deployments](https://developers.cloudflare.com/workers/versions-and-deployments/)

While the runner is watching, `status` includes the most recent held decision, its `heldReason` and the `heldCursor` that it consumed. A paused target and stale enrollment have distinct reasons. After a claim, status shows the publication outcome. During a provider request, another process can briefly observe `dispatch-unknown` and exit unsuccessfully because the journal reserves the only write before sending it. Let the active runner finish and inspect `status` again. If the runner exited with the state still `dispatch-unknown`, reconcile the provider record before taking further action.

A pre-publication provider mismatch or failed provider read stops the grant with `preflight-unverified`. On an interrupted write or malformed acknowledgement, the durable state is `dispatch-unknown`. On a failed post-release check it is `verification-unknown`. The CLI exits unsuccessfully for these outcomes. Route its exit to the owner's incident channel, inspect the provider's current deployment and the version-bearing health response, and retain the journal. The grant is consumed. Rollback requires a separate owner decision. Cloudflare rollback creates another deployment, and resource or Durable Object lifecycle changes can make the old version unusable. [Cloudflare rollback limits](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/#limits)

After a verified deployment, update the defender's enrollment through the normal consent and pinning flow so it recognizes the new production revision, deployment and version. This runner's authority covers the single Worker release.

## Source publication

Install `security-update.yml` at `.github/workflows/security-update.yml` in the approved repository. Install `promote.mjs` and `signal.mjs` at `.github/resist/` there. The workflow must exist on the default branch. Prepare a reviewed, tested fix descending from the current release branch. Publish it as an immutable GitHub release on a lightweight tag pointing directly to that exact commit. Use names containing letters, digits, underscores and hyphens for the branch and tag. Reserve the repair tag name against branch creation. [GitHub immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)

Set the protected `security-repair` environment to admit only the approved release tag. Give it the single-script defender credential `REPAIR_STATUS_TOKEN` and the environment variable `RESIST_REPAIR_GRANT` with the approved JSON below. The source workflow uses its job's repository contents permission to fast-forward the approved branch and reads back its head. Git branch protections still apply. This publishes deployable source. GitHub generally suppresses push-triggered Actions for writes made with the job's built-in token. [GitHub workflow triggers](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)

## GitHub runner grant

The private grant JSON has exactly these fields.

| Field | Approved value |
| --- | --- |
| `version`, `approved` | Integer `1` and boolean `true` |
| `accountId`, `service`, `adminHost` | Defender account ID, service name and exact service.workers-subdomain.workers.dev hostname |
| `script`, `revision` | Enrolled provider script and exact inventory modification timestamp |
| `deploymentId`, `activeVersion` | Exact provider deployment and its single 100% serving version, both lowercase UUIDs |
| `repository`, `repositoryId` | Lowercase owner/repository and positive integer GitHub repository ID |
| `workflowId`, `workflowFile` | Positive integer workflow ID and filename beneath .github/workflows |
| `tag`, `commit` | Immutable release tag and exact 40-character fix commit |
| `branch`, `base` | Release branch and its approved 40-character old commit |
| `effect` | `source` for the supplied workflow or `deployment` for an independently reviewed deployment workflow |

Store the grant outside a Git checkout with mode 0600. Use a persistent state file inside an owned mode 0700 directory outside Git. On the runner supply `REPAIR_FEED_KEY` and a separate `REPAIR_ACTIONS_TOKEN` scoped to the one release repository, with Actions write and Contents read. GitHub grants Actions permissions per repository. Use a dedicated repository or restrict the credentials and authorities of its other workflows accordingly. The runner uses the documented GitHub.com API version 2026-03-10 and requires its direct dispatch run-ID receipt. [GitHub workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)

From the standalone package root, derive the release job's credential into a new private file. The environment receives only that file's contents as its `REPAIR_STATUS_TOKEN` secret. The master `REPAIR_FEED_KEY` stays with the runner. The derived credential can read only its approved script's status. The command prints a success receipt and creates the file mode 0600 outside Git.

```sh
node seeds/bin.mjs repair status-token /private/repair/grant.json /private/repair/seed-status.key
```

Initialize the durable state and start monitoring.

```sh
node seeds/bin.mjs repair init /private/repair/grant.json /private/repair/state.sqlite
node seeds/bin.mjs repair watch /private/repair/grant.json /private/repair/state.sqlite
```

Initialization starts at the current end of the feed. Use `once` to poll once and `status` to inspect the durable local receipt without a token. Resume using the original state file after process or machine restarts. Each grant is single use. Keep one active runner per journal. A concurrent status read can observe `dispatch-unknown` between the durable claim and receipt of the provider's reply. After a completed source update the runner independently reads the GitHub branch SHA. A failed job, mismatched receipt, or unknown dispatch outcome holds further writes. Reconcile the provider run and destination before issuing a new grant. Read failures can be retried against the same journal.

## Deployment workflow contract

An existing target-specific release workflow can implement the same dispatch contract with `effect` set to `deployment`. Its nine required string inputs are `target`, `expected_revision`, `expected_deployment`, `expected_version`, `action_id`, `alert_id`, `expected_base`, `approved_commit` and `release_branch`. Only the two validated opaque IDs come from an event. The remaining values come from the private approval. The scheduler checks the currently serving deployment and version, published tag, commit, repository ID, workflow ID and path, and old branch head before submitting.

At execution time the trusted workflow must verify its independent protected-environment approval and exact GitHub context, read the active action, associated alert, account/service identity and exact serving deployment and version again through GET /v1/status/<script>, and apply the single pinned update through its existing release authority. Require the provider's expected prior deployment identity and verify the resulting deployed identity and health. Use the shared `corroborated` guard to check pause, enrollment, matched inventory, grant expiry and current evidence immediately before the change. The action lease is short (currently 30 seconds). A queue delay can legitimately hold the update. Separate systems cannot make a defender pause and the provider mutation one atomic operation.

Report verification in a successful job called `Security update` with a successful step called `Verify security update`. The runner verifies the exact run ID, workflow identity, repository, head commit, tag, first attempt, job and step. The deployment result is a workflow-attested receipt. The supplied source template additionally verifies the destination Git ref from the runner. Native RunEditRun broker publication currently requires an owner session and a previously accepted release identity. Provisioning a dedicated deployment authority remains installation-specific.
