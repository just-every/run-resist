import { ValidationError } from './errors.mjs';

export { ValidationError };

export const OBSERVATION_SCHEMA_VERSION = 'resist/observation/v1';

export const ENTITY_KINDS = Object.freeze([
  'workload',
  'session',
  'credential',
  'deployment',
  'resource',
  'destination',
]);

export const OBSERVATION_RELATIONS = Object.freeze([
  'uses',
  'can_access',
  'issued',
  'deployed',
  'depends_on',
  'accessed',
]);

export const PROVENANCE_TYPES = Object.freeze([
  'application',
  'control-plane',
  'boundary',
]);

const ENTITY_KIND_SET = new Set(ENTITY_KINDS);
const RELATION_SET = new Set(OBSERVATION_RELATIONS);
const PROVENANCE_SET = new Set(PROVENANCE_TYPES);
const SYMBOLIC_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
const MAX_IDENTIFIER_LENGTH = 192;
const MAX_CONFIG_TOKEN_LENGTH = 128;
const MAX_DURATION_MS = 2_147_483_647;

function fail(path, requirement) {
  throw new ValidationError(`${path} ${requirement}.`);
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertPlainObject(value, path) {
  if (!isPlainObject(value)) fail(path, 'must be a plain object');

  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') fail(path, 'must not contain symbol properties');
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor?.get || descriptor?.set || !descriptor?.enumerable) {
      fail(path, 'must contain enumerable data properties only');
    }
  }
}

function assertExactKeys(value, path, required, optional = []) {
  assertPlainObject(value, path);
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  for (const key of keys) {
    if (!allowed.has(key)) fail(`${path}.${key}`, 'is not permitted');
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) fail(`${path}.${key}`, 'is required');
  }
}

function assertSymbolic(value, path, maxLength = MAX_IDENTIFIER_LENGTH) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    fail(path, `must be a symbolic string of 1 to ${maxLength} characters`);
  }
  if (!SYMBOLIC_PATTERN.test(value)) {
    fail(path, 'must use only letters, digits, dot, underscore, colon, at-sign, or hyphen');
  }
  return value;
}

function assertCanonicalIsoTimestamp(value, path) {
  if (typeof value !== 'string' || value.length !== 24) {
    fail(path, 'must be a canonical ISO-8601 UTC timestamp');
  }
  const epoch = Date.parse(value);
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString() !== value) {
    fail(path, 'must be a canonical ISO-8601 UTC timestamp');
  }
  return value;
}

function assertEnum(value, path, values) {
  if (typeof value !== 'string' || !values.has(value)) {
    fail(path, 'has an unsupported value');
  }
  return value;
}

function normaliseEntity(value, path) {
  assertExactKeys(value, path, ['kind', 'namespace', 'id']);
  return {
    kind: assertEnum(value.kind, `${path}.kind`, ENTITY_KIND_SET),
    namespace: assertSymbolic(value.namespace, `${path}.namespace`, MAX_CONFIG_TOKEN_LENGTH),
    id: assertSymbolic(value.id, `${path}.id`),
  };
}

function normaliseAttributes(value) {
  assertExactKeys(value, 'attributes', [], ['operation', 'status', 'durationMs']);
  const attributes = {};
  if (Object.hasOwn(value, 'operation')) {
    attributes.operation = assertSymbolic(value.operation, 'attributes.operation', MAX_CONFIG_TOKEN_LENGTH);
  }
  if (Object.hasOwn(value, 'status')) {
    if (typeof value.status === 'number') {
      if (!Number.isInteger(value.status) || value.status < 100 || value.status > 599) {
        fail('attributes.status', 'must be a symbolic status or HTTP status integer from 100 to 599');
      }
      attributes.status = value.status;
    } else {
      attributes.status = assertSymbolic(value.status, 'attributes.status', MAX_CONFIG_TOKEN_LENGTH);
    }
  }
  if (Object.hasOwn(value, 'durationMs')) {
    if (!Number.isInteger(value.durationMs) || value.durationMs < 0 || value.durationMs > MAX_DURATION_MS) {
      fail('attributes.durationMs', `must be an integer from 0 to ${MAX_DURATION_MS}`);
    }
    attributes.durationMs = value.durationMs;
  }
  return attributes;
}

function normaliseNamespaceList(value, path) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 128) {
    fail(path, 'must be a non-empty array of at most 128 namespaces');
  }
  const namespaces = value.map((namespace, index) =>
    assertSymbolic(namespace, `${path}[${index}]`, MAX_CONFIG_TOKEN_LENGTH),
  );
  if (new Set(namespaces).size !== namespaces.length) fail(path, 'must not contain duplicates');
  return namespaces;
}

/**
 * Validates the configured authenticated workload identity. The secret is not
 * returned or copied into an observation.
 */
export function validateProducer(producer) {
  assertExactKeys(
    producer,
    'producer',
    ['id', 'environment', 'product', 'subjectNamespaces', 'objectNamespaces', 'provenance', 'secret'],
  );
  if (typeof producer.secret !== 'string' || producer.secret.length < 16 || producer.secret.length > 4_096) {
    fail('producer.secret', 'must be a configured secret string of 16 to 4096 characters');
  }

  return {
    id: assertSymbolic(producer.id, 'producer.id', MAX_CONFIG_TOKEN_LENGTH),
    environment: assertSymbolic(producer.environment, 'producer.environment', MAX_CONFIG_TOKEN_LENGTH),
    product: assertSymbolic(producer.product, 'producer.product', MAX_CONFIG_TOKEN_LENGTH),
    subjectNamespaces: normaliseNamespaceList(producer.subjectNamespaces, 'producer.subjectNamespaces'),
    objectNamespaces: normaliseNamespaceList(producer.objectNamespaces, 'producer.objectNamespaces'),
    provenance: assertEnum(producer.provenance, 'producer.provenance', PROVENANCE_SET),
    secret: producer.secret,
  };
}

function safeObservation(value, producer, { attestProducer }) {
  assertExactKeys(value, 'observation', [
    'schemaVersion',
    'id',
    'producerId',
    'environment',
    'product',
    'observedAt',
    'subject',
    'relation',
    'object',
    'provenance',
  ], ['attributes']);

  if (value.schemaVersion !== OBSERVATION_SCHEMA_VERSION) {
    fail('observation.schemaVersion', `must equal ${OBSERVATION_SCHEMA_VERSION}`);
  }

  const observation = {
    schemaVersion: OBSERVATION_SCHEMA_VERSION,
    id: assertSymbolic(value.id, 'observation.id'),
    producerId: assertSymbolic(value.producerId, 'observation.producerId', MAX_CONFIG_TOKEN_LENGTH),
    environment: assertSymbolic(value.environment, 'observation.environment', MAX_CONFIG_TOKEN_LENGTH),
    product: assertSymbolic(value.product, 'observation.product', MAX_CONFIG_TOKEN_LENGTH),
    observedAt: assertCanonicalIsoTimestamp(value.observedAt, 'observation.observedAt'),
    subject: normaliseEntity(value.subject, 'observation.subject'),
    relation: assertEnum(value.relation, 'observation.relation', RELATION_SET),
    object: normaliseEntity(value.object, 'observation.object'),
    provenance: assertEnum(value.provenance, 'observation.provenance', PROVENANCE_SET),
  };
  if (Object.hasOwn(value, 'attributes')) {
    observation.attributes = normaliseAttributes(value.attributes);
  }

  if (attestProducer) {
    if (observation.producerId !== producer.id) {
      fail('observation.producerId', 'must match the authenticated producer');
    }
    if (observation.environment !== producer.environment) {
      fail('observation.environment', 'must match the authenticated producer');
    }
    if (observation.product !== producer.product) {
      fail('observation.product', 'must match the authenticated producer');
    }
    if (observation.provenance !== producer.provenance) {
      fail('observation.provenance', 'must match the authenticated producer configuration');
    }
    if (!producer.subjectNamespaces.includes(observation.subject.namespace)) {
      fail('observation.subject.namespace', 'is not permitted for the authenticated producer');
    }
    if (!producer.objectNamespaces.includes(observation.object.namespace)) {
      fail('observation.object.namespace', 'is not permitted for the authenticated producer');
    }
  }

  return freezeObservation(observation);
}

function freezeObservation(observation) {
  Object.freeze(observation.subject);
  Object.freeze(observation.object);
  if (observation.attributes) Object.freeze(observation.attributes);
  return Object.freeze(observation);
}

/**
 * Validates a received observation against the authenticated producer's
 * configured identity and permitted namespaces. This anchor is evidence of
 * workload configuration, not independent proof of asserted graph identities.
 */
export function validateObservation(value, producer) {
  const configuredProducer = validateProducer(producer);
  return safeObservation(value, configuredProducer, { attestProducer: true });
}

/**
 * Internal storage validation. It preserves the strict payload schema but
 * cannot attest a producer configuration because ObservationStore does not own
 * producer secrets or configuration.
 */
export function validateStoredObservation(value) {
  return safeObservation(value, undefined, { attestProducer: false });
}

/** A deterministic, environment-scoped graph node identifier. */
export function entityKey(environment, entity) {
  const safeEnvironment = assertSymbolic(environment, 'environment', MAX_CONFIG_TOKEN_LENGTH);
  const safeEntity = normaliseEntity(entity, 'entity');
  return JSON.stringify([safeEnvironment, safeEntity.namespace, safeEntity.kind, safeEntity.id]);
}
