import { assertAccountHost, assertScript } from '../../cli/grant.mjs';
import { readPrivateJson } from '../../cli/private-files.mjs';
import { readInventory } from '../../inventory.mjs';
import { classifier } from '../../inventory/classify.mjs';
import { workersDevHost } from '../../inventory/surfaces.mjs';
import { ownerTargets } from '../../view/cloudflare/inventory.mjs';
import { need } from '../deploy/grant.mjs';

const classify = classifier();

export async function readSelection(accountId, assignments = [], file) {
  const selected = ownerTargets(file === undefined ? undefined : await readPrivateJson(file), accountId);
  for (const assignment of assignments) {
    const [script, seed, extra] = assignment.split('=');
    need(seed && extra === undefined, 'Supply each --target as an exact WORKER=SEED assignment.');
    assertScript(script);
    need(!selected.has(script), 'Select each Worker only once.');
    selected.set(script, { seed });
  }
  return selected;
}

export async function verifySelection(identity, selected, token, fetcher) {
  const { accountId, service } = identity;
  const identities = new Map();
  const inventory = await readInventory({ accountId, token, fetcher }, (script, workerId) => {
    if (selected.has(script)) identities.set(script, workerId);
  });
  const adminHost = workersDevHost(service, inventory.workersSubdomain);
  assertAccountHost({ ...identity, adminHost }, inventory);
  const deployed = new Map(inventory.scripts.map(row => [row.script, row]));
  const targets = [...selected].map(([script, owner]) => {
    const row = deployed.get(script);
    const workerId = identities.get(script);
    need(row && workerId, 'A selected Worker did not match an active deployment.');
    need((!owner.workerId || owner.workerId === workerId) && (!owner.revision || owner.revision === row.revision),
      'A selected Worker differs from the identity or revision in its private binding.');
    need(row.hosts.every(host => {
      const { seed } = classify(script, [host]);
      return !seed || seed === owner.seed;
    }), 'A selected seed conflicts with a verified canonical Worker domain.');
    // Keep an existing revision-limited assignment limited to that release.
    return { script, seed: owner.seed, ...(owner.revision ? { revision: owner.revision } : { workerId }) };
  });
  return { origin: 'https://' + adminHost, bindings: { accountId, targets } };
}
