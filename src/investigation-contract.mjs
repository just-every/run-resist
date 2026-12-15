import { ValidationError } from './errors.mjs';
import { assertExactObject, assertSymbolic } from './store-validation.mjs';

const MAX_INVESTIGATION_TITLE = 240;
const MAX_HYPOTHESIS_LENGTH = 4_000;
const MAX_EVIDENCE_IDS = 1_000;
const MAX_NODE_KEYS = 2_000;

export function normalizeInvestigationInput(value) {
  const fields = new Set(['id', 'environment', 'title', 'evidenceIds', 'status', 'hypothesis', 'nodeKeys']);
  assertExactObject(value, 'investigation', fields);
  for (const field of fields) {
    if (!Object.hasOwn(value, field)) throw new ValidationError(`investigation.${field} is required.`);
  }
  if (typeof value.title !== 'string' || value.title.length === 0 || value.title.length > MAX_INVESTIGATION_TITLE) {
    throw new ValidationError(`investigation.title must be a non-empty string of at most ${MAX_INVESTIGATION_TITLE} characters.`);
  }
  if (typeof value.hypothesis !== 'string' || value.hypothesis.length === 0 || value.hypothesis.length > MAX_HYPOTHESIS_LENGTH) {
    throw new ValidationError(`investigation.hypothesis must be a non-empty string of at most ${MAX_HYPOTHESIS_LENGTH} characters.`);
  }
  if (value.status !== 'open' && value.status !== 'closed') {
    throw new ValidationError('investigation.status must be open or closed.');
  }

  const evidenceIds = normalizeUniqueSymbolicArray(value.evidenceIds, 'investigation.evidenceIds', MAX_EVIDENCE_IDS);
  if (!Array.isArray(value.nodeKeys) || value.nodeKeys.length > MAX_NODE_KEYS) {
    throw new ValidationError(`investigation.nodeKeys must be an array of at most ${MAX_NODE_KEYS} node keys.`);
  }
  const nodeKeys = value.nodeKeys.map((nodeKey, index) => {
    if (typeof nodeKey !== 'string' || nodeKey.length === 0 || nodeKey.length > 1_024) {
      throw new ValidationError(`investigation.nodeKeys[${index}] must be a bounded node key string.`);
    }
    return nodeKey;
  });
  if (new Set(nodeKeys).size !== nodeKeys.length) {
    throw new ValidationError('investigation.nodeKeys must not contain duplicates.');
  }

  return {
    id: assertSymbolic(value.id, 'investigation.id'),
    environment: assertSymbolic(value.environment, 'investigation.environment', 128),
    title: value.title,
    evidenceIds,
    status: value.status,
    hypothesis: value.hypothesis,
    nodeKeys,
  };
}

export function assertRevision(value, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 2_147_483_647) {
    throw new ValidationError(`${name} must be a non-negative integer revision.`);
  }
  return value;
}

export function freezeInvestigation(record) {
  Object.freeze(record.evidenceIds);
  Object.freeze(record.nodeKeys);
  return Object.freeze(record);
}

function normalizeUniqueSymbolicArray(value, name, maxLength) {
  if (!Array.isArray(value) || value.length > maxLength) {
    throw new ValidationError(`${name} must be an array of at most ${maxLength} identifiers.`);
  }
  const values = value.map((entry, index) => assertSymbolic(entry, `${name}[${index}]`));
  if (new Set(values).size !== values.length) throw new ValidationError(`${name} must not contain duplicates.`);
  return values;
}
