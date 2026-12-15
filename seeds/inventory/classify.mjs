const seedDomain = /^(?:(www|demo|demo\.test)\.)?run-([a-z0-9]+(?:-[a-z0-9]+)*)\.com$/;
const installName = /^(?:rer-[a-f0-9]{16}-(?:preview|prod)-.+|.+-rerb[a-f0-9]{20,}(?:-.+)?)$/;
const possibleFixture = /(?:^|[-_])(?:proof|probe|qualification|cleanup)(?:[-_]|$)|^(?:stage-test-|sd-live-|rer-gone-)/;

export function classifier({ catalogueSlugs, businessScripts = [], infrastructureScripts = [] } = {}) {
  const seeds = catalogueSlugs === undefined ? undefined : new Set(catalogueSlugs);
  const business = new Set(businessScripts);
  const infrastructure = new Set(infrastructureScripts);
  return (script, hosts) => {
    if (business.has(script) && infrastructure.has(script)) {
      return { category: "candidate", classificationBasis: "conflicting-explicit-labels" };
    }
    if (business.has(script)) return { category: "business", classificationBasis: "explicit-business-label" };
    if (infrastructure.has(script)) {
      return { category: "infrastructure", classificationBasis: "explicit-infrastructure-label" };
    }

    const matches = new Map();
    for (const host of hosts) {
      const match = seedDomain.exec(host);
      if (!match || (seeds && !seeds.has(match[2]))) continue;
      const surface = match[1] === "demo.test" ? "test-demo" :
        match[1] === "demo" ? "production-demo" : "production-site";
      matches.set(`${match[2]}/${surface}`, { seed: match[2], surface });
    }
    if (matches.size === 1) {
      const [{ seed, surface }] = matches.values();
      return {
        category: surface === "production-site" ? "site" : "demo",
        classificationBasis: seeds ? "catalogue-custom-domain" : "custom-domain-pattern",
        seed,
        surface,
      };
    }
    if (installName.test(script)) return { category: "install", classificationBasis: "generated-name-pattern" };
    if (hosts.length || possibleFixture.test(script)) {
      return { category: "candidate", classificationBasis: hosts.length ? "custom-domain" : "possible-fixture-name" };
    }
    return { category: "unknown", classificationBasis: "provider-inventory-only" };
  };
}
