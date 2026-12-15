# Connect a defender to the private Resist site

A short-lived manager reader lets the signed-in site owner see an enrolled Worker's checked mode, pause state and scoped alert, action and repair receipts. Cloudflare continues to supply request counts. A current mode alone does not establish that a request was blocked.

## Prepare the private setting

If an enrolled hostname is served solely through a Worker Route, the existing inventory reader needs read access to Workers Routes on that zone. Resist checks the exact hostname against the approved Worker's identity and revision. It omits the defender reading when the route is ambiguous or cannot be verified. A matching route alone does not establish the source of traffic counts.

Obtain one private `manager-grant` directory per selected script from the defender operator. Verify the grant's account and script against the site's roster. Obtain the immutable 32-character lowercase Worker ID of the **defender service** named in that grant from the operator's verified deployment record. The monitored script and the dashboard each have their own, different IDs. [Issue and maintain manager readers](../../alerts/README.md)

From the unpacked distribution root (or the checkout's `defence` directory), set `reader_dir` to the received directory, `defender_worker_id` to the confirmed ID, and `reader_file` to a fresh file in an owned mode-0700 directory outside Git. Additional readers can be supplied as further directory/ID pairs. All must belong to the same account, with one reader per target. The whole setting fits in one 4096-byte Worker secret.

```sh
umask 077
node --input-type=module - "$reader_file" "$reader_dir" "$defender_worker_id" <<'JS'
import {createHash} from 'node:crypto';
import {lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {readPrivateJson, readPrivateText, writePrivateText} from './seeds/cli/private-files.mjs';
import {parseReaders} from './seeds/site/collector/readers.mjs';
const [out, ...pairs] = process.argv.slice(2);
if (!pairs.length || pairs.length % 2) throw Error('Supply a directory and defender ID for each reader.');
const readers = [];
for (let i = 0; i < pairs.length; i += 2) {
  const dir = pairs[i];
  const stat = await lstat(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077))
    throw Error('Use an owned reader directory with mode 0700.');
  const grant = await readPrivateJson(join(dir, 'grant.json'));
  const key = (await readPrivateText(join(dir, 'reader.key'))).trim();
  readers.push({grant, key, workerId:pairs[i + 1]});
}
const raw = JSON.stringify(readers);
parseReaders(raw, readers[0].grant.accountId);
await writePrivateText(out, raw);
console.log(createHash('sha256').update(raw).digest('hex'));
JS
```

The command prints only the SHA-256 digest and saves the exact JSON privately with mode 0600. Keep the raw file, manager keys and defender operator credentials out of logs, manifests and browser URLs. Only the scoped reader package belongs in the setting.

## Publish, rotate or disconnect

**Run Edit Run production settings.** In the installation's encrypted production settings, set **Defender manager readers (optional JSON)** (`RESIST_READERS`) to the private file's exact contents using your authorized settings channel. Save and publish a new production generation. Leaving it unset keeps Cloudflare-only monitoring. Preview withholds the reader. To rotate, save the new private value. To disconnect, use the installation owner’s settings client to send `{"RESIST_READERS":""}` to `PUT /api/delivery/installations/<installation-id>/secrets/production`, then publish a forward generation. A blank password box on the release form retains its saved value.

**Private site CLI, including paired Business.** Put the printed lowercase digest in the reviewed site grant's top-level `readerDigest` field. Keep only the digest in that grant. The installing process must supply the matching exact private string as `RESIST_READERS` on each apply. The following wraps the usual site apply in a private shell with tracing off. Keep the applicable paired Business and existing-installation options on that command.

```sh
(
  set +x
  RESIST_READERS=$(cat "$reader_file") || exit 1
  export RESIST_READERS
  node seeds/bin.mjs site --apply --manifest "$site_grant" --out "$fresh_output" "$@"
)
```

Use the same grant and signed receipt for read-only verification. Verification needs no manager key. For rotation, issue a new reader package, rebuild the private file, and approve a new site grant with its digest. To disconnect, remove `readerDigest` from the new grant and unset `RESIST_READERS`. For either change, apply with `--previous-manifest` pointing to the former approved grant and `--previous` pointing to the current signed receipt. [Update the existing site](README.md#update-or-recover-a-deployment)

Open the private site as its owner after a fresh collection and check the intended Worker's defender reading. The reader expires at the issuer's deadline and loses access when its enrollment or verification lease ceases to match. Disconnecting the site removes its binding. Any separately held copies follow the issuer's expiry and revocation rules.
