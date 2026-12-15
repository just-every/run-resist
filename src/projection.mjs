import { projectCoverage } from './coverage.mjs';
import { projectEnvironment, producerDelivery } from './graph.mjs';
import { retentionContract } from './retention.mjs';
import { ValidationError } from './errors.mjs';

export const DEFAULT_PROJECTION_CONFIGURATION = Object.freeze({ maxEvents: 10_000 });

export function loadProjectionConfiguration(input = undefined) {
  if (input === undefined) return DEFAULT_PROJECTION_CONFIGURATION;
  if (!isPlainObject(input) || Object.keys(input).some((key) => key !== 'maxEvents')
    || !Number.isInteger(input.maxEvents) || input.maxEvents < 1 || input.maxEvents > 10_000) {
    throw new ValidationError('projection.maxEvents must be an integer from 1 to 10000.');
  }
  return Object.freeze({ maxEvents: input.maxEvents });
}

export function projectStoredEnvironment({ store, environment, producers = [], surfaces = [], projection = DEFAULT_PROJECTION_CONFIGURATION, retention, now = Date.now(), staleAfterMs } = {}) {
  if (!store || typeof store.projectWindow !== 'function' || typeof store.producerHistory !== 'function') throw new ValidationError('store projection and producer history are required.');
  const { records, window } = store.projectWindow({ environment, limit: projection.maxEvents });
  const producerHistory = store.producerHistory({ environment });
  const graph = projectEnvironment(records, { environment, now, staleAfterMs });
  return Object.freeze({
    ...graph,
    window,
    producerDelivery: producerDelivery(records, producers, { environment, now, staleAfterMs, producerHistory }),
    coverage: projectCoverage({ records, producers, surfaces, producerHistory, environment, now, staleAfterMs: staleAfterMs ?? 300_000 }),
    retention: retentionContract(retention),
  });
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
