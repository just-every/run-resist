import { ValidationError } from './errors.mjs';

export const DEFAULT_RETENTION_POLICY = Object.freeze({
  mode: 'append-only',
  rawEvidence: 'retain',
  pendingConsumerEvidence: 'retain',
  investigationEvidence: 'retain',
  historicalDrillArtifacts: 'untouched',
  deletion: 'not-implemented',
  safeCompaction: Object.freeze({
    available: false,
    requiresCheckpoint: true,
    requiresAcknowledgedConsumerWatermarks: true,
    requiresInvestigationReferenceCheck: true,
  }),
});

export function loadRetentionConfiguration(input = undefined) {
  if (input === undefined) return DEFAULT_RETENTION_POLICY;
  if (!isPlainObject(input) || Object.keys(input).some((key) => key !== 'mode') || input.mode !== 'append-only') {
    throw new ValidationError('retention only supports explicit append-only mode; compaction is not implemented.');
  }
  return DEFAULT_RETENTION_POLICY;
}

export function retentionContract(policy = DEFAULT_RETENTION_POLICY) {
  if (policy !== DEFAULT_RETENTION_POLICY && policy.mode !== 'append-only') throw new ValidationError('retention policy is invalid.');
  return DEFAULT_RETENTION_POLICY;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
