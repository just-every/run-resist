import { entityKey } from './contracts.mjs';
import { indexProducerEvidence } from './coverage.mjs';

// A relationship is an evidenced assertion, not proof of a common attacker.
export function projectEnvironment(records, { environment, now = Date.now(), staleAfterMs = 300_000 } = {}) {
  if (!environment) throw new Error('An environment is required for a graph projection');
  const nodes = new Map();
  const edges = new Map();
  const observations = records.filter((record) => record.environment === environment);
  for (const record of observations) {
    const subjectKey = entityKey(environment, record.subject);
    const objectKey = entityKey(environment, record.object);
    for (const [key, entity] of [[subjectKey, record.subject], [objectKey, record.object]]) {
      if (!nodes.has(key)) nodes.set(key, { key, environment, ...entity });
    }
    const key = JSON.stringify([subjectKey, record.relation, objectKey, record.producerId, record.provenance]);
    let edge = edges.get(key);
    if (!edge) {
      edge = {
        key, subjectKey, relation: record.relation, objectKey,
        producerId: record.producerId, provenance: record.provenance,
        evidenceIds: [], products: [], observedAt: record.observedAt, ingestedAt: record.ingestedAt,
      };
      edges.set(key, edge);
    }
    edge.evidenceIds.push(record.id);
    if (!edge.products.includes(record.product)) edge.products.push(record.product);
    if (Date.parse(record.observedAt) > Date.parse(edge.observedAt)) edge.observedAt = record.observedAt;
    if (Date.parse(record.ingestedAt) > Date.parse(edge.ingestedAt)) edge.ingestedAt = record.ingestedAt;
  }
  const projectedEdges = [...edges.values()].map((edge) => ({
    ...edge,
    ageMs: Math.max(0, now - Date.parse(edge.observedAt)),
    observedToIngestedMs: Date.parse(edge.ingestedAt) - Date.parse(edge.observedAt),
    stale: now - Date.parse(edge.observedAt) > staleAfterMs,
  }));
  return {
    environment,
    generatedAt: new Date(now).toISOString(),
    observationCount: observations.length,
    nodes: [...nodes.values()],
    edges: projectedEdges,
    sharedDependencies: sharedDependencies(projectedEdges),
    interpretation: 'Relationships preserve producer claims and provenance; sharing a resource is not evidence of a shared attacker.',
  };
}

function sharedDependencies(edges) {
  const resources = new Map();
  for (const edge of edges) {
    if (!['uses', 'depends_on', 'can_access', 'accessed'].includes(edge.relation)) continue;
    let entry = resources.get(edge.objectKey);
    if (!entry) {
      entry = { objectKey: edge.objectKey, subjectKeys: new Set(), products: new Set(), evidenceIds: new Set(), allEvidenceStale: true };
      resources.set(edge.objectKey, entry);
    }
    entry.subjectKeys.add(edge.subjectKey);
    edge.products.forEach((product) => entry.products.add(product));
    edge.evidenceIds.forEach((id) => entry.evidenceIds.add(id));
    entry.allEvidenceStale &&= edge.stale;
  }
  return [...resources.values()].filter((entry) => entry.products.size > 1).map((entry) => ({
    ...entry, subjectKeys: [...entry.subjectKeys], products: [...entry.products], evidenceIds: [...entry.evidenceIds],
  }));
}

export function producerDelivery(records, producers, { environment, now = Date.now(), staleAfterMs = 300_000, producerHistory } = {}) {
  const evidence = indexProducerEvidence(records, producerHistory, environment);
  return producers.filter((producer) => producer.environment === environment).map((producer) => {
    const summary = evidence.get(producer.id);
    const ageMs = summary ? Math.max(0, now - Date.parse(summary.lastIngestedAt)) : null;
    return {
      producerId: producer.id, environment, product: producer.product, provenance: producer.provenance,
      status: summary ? ageMs > staleAfterMs ? 'STALE' : 'RECEIVING' : 'UNKNOWN',
      deliveryState: summary ? ageMs > staleAfterMs ? 'STALE' : 'RECEIVING' : 'NEVER_SEEN',
      observationCount: summary?.observationCount ?? 0, lastIngestedAt: summary?.lastIngestedAt ?? null, ageMs,
      evidenceInProjectionWindow: (summary?.windowObservationCount ?? 0) > 0,
      observedToIngestedMs: summary ? Date.parse(summary.lastIngestedAt) - Date.parse(summary.lastObservedAt) : null,
      limitation: 'Delivery of configured structured observations only; uninstrumented operations remain UNKNOWN.',
    };
  });
}
