# Give a Business manager live alerts for one Worker

The defender operator issues a reader for one script in the approved installation manifest. On a shared RunEditRun account, confirm the Business owns that script using its deployment receipts before issuing the reader. The manager receives a private directory and can check the script’s status or watch its alerts with Node 22 and the Resist Seeds CLI.

## Issue the reader

Install the defender with a separate high-entropy `REPAIR_FEED_KEY` and load the same secret into the operator’s environment. The operator needs the approved defender manifest and a recent successful defender inventory check. For an enforcing enrollment, that check must confirm the exact active version and deployment. An unpinned observation enrollment uses the current inventory revision and host check. A grant that specifies serving pins requires a verified serving receipt.

From the defence directory, select one script and a new output directory outside Git. The examples use a one-day lifetime. `--ttl-seconds` accepts one second through seven days and defaults to one day.

```sh
node seeds/cli.mjs manager-grant --manifest /private/operator/approved.json \
  --script orders --out /private/operator/orders-reader --ttl-seconds 86400
```

Issuance contacts the enrolled defender over HTTPS with a derived credential. It establishes the replay boundary at the script ledger. The command prints the directory, script, and expiry. Give the manager the resulting directory through your private credential-sharing channel. It contains `grant.json` for the selected enrollment and `reader.key` for its manager endpoints. Keep the directory owned by the reader’s OS user with mode 0700 and each file mode 0600. The account issuer key stays with the operator.

## Read and watch

```sh
node seeds/cli.mjs manager-status --reader /private/business/orders-reader
node seeds/cli.mjs manager-alerts --reader /private/business/orders-reader
node seeds/cli.mjs manager-watch --reader /private/business/orders-reader
```

A standalone installation uses `resist-seeds` in place of `node seeds/cli.mjs`. The manager commands take their credential from the directory. Status returns the script, mode, pause state, last verified generation (`checkedAt`), inventory lease deadline (`validUntil`), and manager credential deadline (`expires`). Times are Unix milliseconds. A valid inventory receipt records the defender’s most recent check. Delivery and admission of individual requests have their own evidence.

The watch polls every two seconds and prints one JSON receipt per line. Receipts identify the target’s alert kind and source, action transitions, or outgoing shared-cache-cookie repair outcomes. A page contains up to 64 receipts. The script retains the latest 256 manager receipts and supports up to 32 current reader grants. The projection excludes request addresses, subject identifiers, traffic counts and account events.

Save a returned cursor to resume after that receipt. Supply it to `manager-alerts` or `manager-watch` with `--after CURSOR`. The cursor belongs to that reader. A missing retained prefix reports `retention`. Presenting an unavailable or foreign cursor reports `cursor-unavailable`. Both responses resume at the oldest eligible retained receipt. Individual reads and watch pages require the current script enrollment and verification lease. A new reader begins at its own issuance boundary.

Each credential expires automatically. A checked removal or change of the approved enrollment invalidates the registration, including when the original enrollment is later restored. Rotating the issuer key invalidates its credentials. A failed verification or expired inventory lease ends the reader registration. After the operator restores verification, issue a new package. The manager credential authorizes two GET endpoints on the approved defender hostname, `/v1/manager/<script>/status` and `/v1/manager/<script>/alerts`.
