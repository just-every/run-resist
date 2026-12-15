import { readFile } from 'node:fs/promises';

const kinds = new Set(['seed', 'edition']);
const knownRoles = new Set(['held', 'parked', 'retired']);
const surfaces = ['production-demo', 'production-site', 'test-demo'];
const hostPattern = /^(?:(demo\.test|demo|www)\.)?run-([a-z0-9-]+)\.com$/;

export async function readCatalogue(path) {
  let catalogue;
  try {
    catalogue = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('The owning catalogue could not be read as JSON.');
  }
  const repos = catalogue?.repos;
  if (!Array.isArray(repos)) throw new Error('The owning catalogue must have a repos array.');
  const current = new Set();
  const archived = new Map();
  for (const row of repos) {
    if (!row || !kinds.has(row.kind) || typeof row.path !== 'string') continue;
    const match = /^seeds\/(_archive\/)?([a-z0-9-]+)(?:\/[^/]+)*$/.exec(row.path);
    if (!match) continue;
    const [, archive, slug] = match;
    if (!archive) current.add(slug);
    else archived.set(slug, knownRoles.has(row.role) ? row.role : 'archived');
  }
  if (!current.size) throw new Error('The owning catalogue has no current seed or edition paths.');
  for (const slug of current) {
    if (archived.has(slug)) throw new Error('The owning catalogue has a seed in both lifecycle groups.');
  }
  return { current: [...current].sort(), archived: [...archived.entries()].sort() };
}

export function catalogueCoverage(catalogue, scripts) {
  if (!catalogue) return null;
  const matches = new Map(catalogue.current.map(seed => [seed, []]));
  const archived = new Map(catalogue.archived.map(([seed, role]) => [seed, { seed, role, liveHosts: [] }]));
  for (const row of scripts) {
    for (const host of row.hosts) {
      const match = hostPattern.exec(host);
      if (!match) continue;
      const [, prefix, seed] = match;
      const surface = prefix === 'demo.test' ? 'test-demo' : prefix === 'demo' ? 'production-demo' : 'production-site';
      const finding = { script: row.script, host, surface };
      if (archived.has(seed)) archived.get(seed).liveHosts.push(finding);
      if (matches.has(seed)) matches.get(seed).push(finding);
    }
  }
  const scriptsById = new Map(scripts.map(row => [row.script, row]));
  return {
    current: [...matches].map(([seed, hosts]) => ({
      seed,
      hosts,
      associatedCustomHosts: [...new Set(hosts.map(row => row.script))].flatMap(script =>
        scriptsById.get(script).hosts.map(host => ({ script, host }))),
      missingSurfaces: surfaces.filter(surface => !hosts.some(host => host.surface === surface))
    })),
    archived: [...archived.values()]
  };
}
