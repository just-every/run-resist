import { ValidationError } from './errors.mjs';

const SYMBOLIC = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;

export function loadSurfaceInventory(input = []) {
  if (!Array.isArray(input)) throw new ValidationError('surfaces must be an array.');
  const ids = new Set();
  const producerBindings = new Set();
  return Object.freeze(input.map((surface, index) => {
    if (!isPlainObject(surface) || Object.keys(surface).some((key) => !['id', 'environment', 'product', 'requiredProducerId', 'requiredProvenance'].includes(key))) {
      throw new ValidationError(`surfaces[${index}] has an unsupported field.`);
    }
    for (const key of ['id', 'environment', 'product', 'requiredProducerId']) {
      if (!isSymbolic(surface[key])) throw new ValidationError(`surfaces[${index}].${key} must be a bounded symbolic string.`);
    }
    if (Object.hasOwn(surface, 'requiredProvenance') && !['application', 'control-plane', 'boundary'].includes(surface.requiredProvenance)) {
      throw new ValidationError(`surfaces[${index}].requiredProvenance must name a supported provenance.`);
    }
    if (ids.has(surface.id)) throw new ValidationError('surface ids must be unique.');
    const producerBinding = `${surface.environment}\u0000${surface.requiredProducerId}`;
    if (producerBindings.has(producerBinding)) {
      throw new ValidationError('each declared surface must have its own required producer; surface coverage cannot infer a discriminator from unrelated producer events.');
    }
    ids.add(surface.id);
    producerBindings.add(producerBinding);
    return Object.freeze({ ...surface });
  }));
}

export function projectCoverage({ records, producers, surfaces, producerHistory, environment, now = Date.now(), staleAfterMs = 300_000 }) {
  if (!Array.isArray(records) || !Array.isArray(producers) || !Array.isArray(surfaces)) throw new ValidationError('coverage inputs must be arrays.');
  if (!isSymbolic(environment)) throw new ValidationError('environment must be a bounded symbolic string.');
  if (!Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(staleAfterMs) || staleAfterMs < 1) throw new ValidationError('coverage clock is invalid.');
  assertSurfaceProducerBindings(surfaces);
  const evidence = indexProducerEvidence(records, producerHistory, environment);
  const configured = new Map(producers.filter((producer) => producer.environment === environment).map((producer) => [producer.id, producer]));
  return Object.freeze(surfaces.filter((surface) => surface.environment === environment).map((surface) => {
    const producer = configured.get(surface.requiredProducerId);
    if (!producer) return unknown(surface, 'MISSING_PRODUCER');
    if (producer.product !== surface.product) return unknown(surface, 'PRODUCER_PRODUCT_MISMATCH');
    if (surface.requiredProvenance !== undefined && producer.provenance !== surface.requiredProvenance) {
      return unknown(surface, 'PRODUCER_PROVENANCE_MISMATCH');
    }
    const summary = evidence.get(producer.id);
    if (!summary) return unknown(surface, 'NEVER_SEEN');
    const ageMs = Math.max(0, now - Date.parse(summary.lastIngestedAt));
    const evidenceInProjectionWindow = summary.windowObservationCount > 0;
    if (ageMs > staleAfterMs) return unknown(surface, 'STALE_PRODUCER', { ageMs, lastIngestedAt: summary.lastIngestedAt, observationCount: summary.observationCount, evidenceInProjectionWindow });
    return Object.freeze({
      surfaceId: surface.id, environment, product: surface.product, requiredProvenance: surface.requiredProvenance ?? null,
      requiredProducerId: surface.requiredProducerId, status: 'WATCHED',
      observationCount: summary.observationCount, lastIngestedAt: summary.lastIngestedAt, ageMs,
      evidenceInProjectionWindow,
    });
  }));
}

function unknown(surface, reason, extra = {}) {
  return Object.freeze({
    surfaceId: surface.id, environment: surface.environment, product: surface.product, requiredProvenance: surface.requiredProvenance ?? null,
    requiredProducerId: surface.requiredProducerId, status: 'UNKNOWN',
    missingProducerId: surface.requiredProducerId, reason,
    observationCount: extra.observationCount ?? 0,
    lastIngestedAt: extra.lastIngestedAt ?? null, ageMs: extra.ageMs ?? null,
    evidenceInProjectionWindow: extra.evidenceInProjectionWindow ?? false,
  });
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function isSymbolic(value) { return typeof value === 'string' && value.length > 0 && value.length <= 128 && SYMBOLIC.test(value); }

export function indexProducerEvidence(records, producerHistory, environment) {
  const inWindow = new Map();
  for (const record of records) {
    if (record.environment !== environment) continue;
    const existing = inWindow.get(record.producerId) ?? { windowObservationCount: 0, lastIngestedAt: record.ingestedAt, lastObservedAt: record.observedAt };
    existing.windowObservationCount += 1;
    if (Date.parse(record.ingestedAt) > Date.parse(existing.lastIngestedAt)) {
      existing.lastIngestedAt = record.ingestedAt;
      existing.lastObservedAt = record.observedAt;
    }
    inWindow.set(record.producerId, existing);
  }
  if (producerHistory === undefined) {
    return new Map([...inWindow].map(([producerId, summary]) => [producerId, { ...summary, observationCount: summary.windowObservationCount }]));
  }
  if (!Array.isArray(producerHistory)) throw new ValidationError('producerHistory must be an array.');
  const lifetime = new Map();
  for (const summary of producerHistory) {
    if (!isPlainObject(summary) || !isSymbolic(summary.producerId) || !Number.isSafeInteger(summary.observationCount) || summary.observationCount < 1
      || typeof summary.lastIngestedAt !== 'string' || !Number.isFinite(Date.parse(summary.lastIngestedAt))
      || typeof summary.lastObservedAt !== 'string' || !Number.isFinite(Date.parse(summary.lastObservedAt))) {
      throw new ValidationError('producerHistory contains an invalid producer summary.');
    }
    const windowSummary = inWindow.get(summary.producerId);
    lifetime.set(summary.producerId, {
      observationCount: summary.observationCount,
      lastIngestedAt: summary.lastIngestedAt,
      lastObservedAt: summary.lastObservedAt,
      windowObservationCount: windowSummary?.windowObservationCount ?? 0,
    });
  }
  return lifetime;
}

function assertSurfaceProducerBindings(surfaces) {
  const bindings = new Set();
  for (const surface of surfaces) {
    const binding = `${surface.environment}\u0000${surface.requiredProducerId}`;
    if (bindings.has(binding)) throw new ValidationError('each declared surface must have its own required producer; surface coverage cannot infer a discriminator from unrelated producer events.');
    bindings.add(binding);
  }
}
