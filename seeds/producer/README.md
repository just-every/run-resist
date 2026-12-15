# Add the inline HTTPS guard to a Run Edit Run release

The producer creates a bundle that wraps an existing compiled Worker entry. It uses the selected target’s approved hostnames and mode. The original entry remains a module in the release, with its named exports re-exported by the wrapper. The command uses the Wrangler dependency installed with Resist and can run offline.

## Prepare the candidate

Build the seed normally in a fresh release staging directory outside Git. Set `CANDIDATE` to the build staging root and `grant` to the approved manifest for this wrapper build. For the first build, use the approved observe manifest used by the defender. Select the original main module name from the seed’s artifact configuration. The default is `rer-entry.js`. For a different main, pass its relative module name with `--main`. Run these commands from the unpacked Resist package. An installed CLI also accepts `resist-seeds` in place of `node seeds/bin.mjs`.

~~~sh
node seeds/bin.mjs producer --manifest "$grant" --script "$script" --out "$CANDIDATE/resist-input"
~~~

The output directory must be fresh. It contains resist-inline.js and producer.json with the artifact inputs. The generated Worker has the routing scope needed to contact the defender. The HTTPS signing credential comes from the application’s runtime secret binding.

On the operator machine with the defender’s IP_KEY available, derive the separate application secret and provision it as RESIST_TOKEN through the owning release’s secret manager.

~~~sh
node seeds/bin.mjs https-token --manifest "$grant" --script "$script" --out "$state/seed-https.token"
~~~

The build only needs the manifest and generated module. Give the scoped token to the application runtime. Keep the defender master and operator credentials in their existing locations.

## Feed the stock RER artifact generator

Apply the emitted options when creating the next candidate, using the original app entry and its module declarations on every wrapper build. Keep the original entry declaration in `additionalModules` if it was declared there. The wrapper imports that module by its artifact name. Each candidate adds one `resist-inline.js` declaration with a path relative to the candidate root.

~~~js
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const staging = 'resist-input';
const wrapper = JSON.parse(await readFile(join(root, staging, 'producer.json'), 'utf8'));
const {specInputs, additionalModules = []} = currentArtifactOptions;
const wrapperSecrets = wrapper.optionalSecretNames.filter(name => !specInputs.secretNames?.includes(name));

const artifactOptions = {
  ...currentArtifactOptions,
  mainModule: wrapper.mainModule,
  additionalModules: [
    ...additionalModules,
    ...wrapper.additionalModules.map(entry => ({...entry, path: staging + '/' + entry.path})),
  ],
  specInputs: {
    ...specInputs,
    optionalSecretNames: [...new Set([...(specInputs.optionalSecretNames ?? []), ...wrapperSecrets])],
  },
};
~~~

If your release adapter passes options directly to the core `produceArtifact`, pass `artifactOptions` with its usual `root` and `output`. For a configuration-driven adapter such as Lamp's, derive `currentArtifactOptions` from the packaging configuration's `artifact` field. Put `artifactOptions` back in that field and pass the updated configuration to `produceSeedArtifact`. This preserves the seed's configured artifact filename and the rest of its packaging configuration.

Ensure the owning application’s authored Worker configuration includes global_fetch_strictly_public, which the stock generator reads into the deployment specification. Keep all existing flags. Review the file identified by the new candidate’s mainModule, confirm requiredCompatibilityFlags are present in its deploymentSpec, and inspect the original module, assets, migrations, and bindings in the candidate. Continue through the normal RER release and attestation workflow with the fresh candidate. [Cloudflare compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public)

## Turn on both sides

### Verify the observe wrapper

1. Release the observe wrapper on the app's existing hostnames. Use one guard per hostname. If a defender route already wraps the host, coordinate the switch to inline at release.
2. Collect the app's new owner receipt and refresh the defender with a fresh `fleet` proposal in `observe` mode. Apply the approved grant with the prior defender deployment receipt. Wait for the controller to verify the new serving release. [Defender update procedure](../INSTALL.md#update-the-defender-after-an-app-release-or-a-mode-change)
3. Make a benign request through each enrolled hostname and confirm normal public behavior, recent edge delivery and detector acceptance. Check the effective flag and secret binding in the running app. [Health checks](../doctor/README.md)

### Promote the app, then the defender

1. Reconcile the currently serving observe wrapper with `fleet`, using the last installed defender grant as `--previous` and the current app receipt. Copy the fresh proposal into a private draft with `"approved": false`. Set the chosen app to `"mode": "enforce"`. Run `pin`, review its current serving pins and record `"approved": true` in a separate private copy. The producer needs this approved manifest to build the enforcing wrapper. Use its path as `grant` in the candidate command above and keep the observing grant deployed on the defender.
2. Release the new wrapper through the app's usual release workflow and check normal public behavior. The wrapper begins asking for admission while the defender is still observing. The existing HTTPS credential can stay in place while the account, defender identity and target script stay the same.
3. Collect the new app receipt and run `fleet` again using the installed observe grant as `--previous`. In this fresh draft set the authorized target to `enforce`. Run `pin` against the now-serving enforcing wrapper, review and approve the result, and apply it to the defender with the last verified defender receipt. [Defender update procedure](../INSTALL.md#update-the-defender-after-an-app-release-or-a-mode-change)
4. After a fresh controller check, visit a benign guarded path on each enrolled hostname. Confirm the public responses and run `doctor` against the newly installed grant to verify recent admission evidence for every enforcing hostname. [Health checks](../doctor/README.md)

To stop enforcement promptly, pause the target on the defender. To remove the integration, release the original entry as main through RER and remove the scoped application secret. [Inline HTTPS behavior and configuration](../edge/README.md)
