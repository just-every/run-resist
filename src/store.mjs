import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

import { entityKey, validateStoredObservation } from './contracts.mjs';
import { ConflictError, StorageError, ValidationError } from './errors.mjs';
import { assertRevision, freezeInvestigation, normalizeInvestigationInput } from './investigation-contract.mjs';
import { initialiseStorage } from './storage-schema.mjs';
import {
  assertCanonicalTimestamp,
  assertExactObject,
  assertSymbolic,
  normalizeAppendOptions,
  normalizeListOptions,
} from './store-validation.mjs';

function freezeRecord(observation, ingestedAt) {
  return Object.freeze({ ...observation, ingestedAt });
}

function parseRecord(row) {
  let observation;
  try {
    observation = JSON.parse(row.payload);
  } catch (cause) {
    throw new StorageError('Stored observation payload is invalid.', { cause });
  }
  try {
    return freezeRecord(validateStoredObservation(observation), assertCanonicalTimestamp(row.ingested_at, 'ingestedAt'));
  } catch (cause) {
    if (cause instanceof StorageError) throw cause;
    throw new StorageError('Stored observation violates the storage contract.', { cause });
  }
}

function parseInvestigation(row) {
  let record;
  try {
    record = JSON.parse(row.payload);
  } catch (cause) {
    throw new StorageError('Stored investigation payload is invalid.', { cause });
  }
  try {
    return freezeInvestigation({
      ...normalizeInvestigationInput(record),
      revision: assertRevision(row.revision, 'stored revision'),
      createdAt: assertCanonicalTimestamp(row.created_at, 'createdAt'),
      updatedAt: assertCanonicalTimestamp(row.updated_at, 'updatedAt'),
    });
  } catch (cause) {
    if (cause instanceof StorageError) throw cause;
    throw new StorageError('Stored investigation violates the storage contract.', { cause });
  }
}

function parseDisposition(row) {
  let record;
  try {
    record = JSON.parse(row.payload);
  } catch (cause) {
    throw new StorageError('Stored operator disposition payload is invalid.', { cause });
  }
  try {
    assertExactObject(record, 'stored operator disposition', new Set(['id', 'environment', 'investigationId', 'investigationRevision', 'receiptId', 'kind', 'note', 'actor', 'createdAt']));
    if (record.kind !== 'acknowledge' && record.kind !== 'defer') throw new ValidationError('Stored operator disposition kind is invalid.');
    if (record.actor !== 'local-operator') throw new ValidationError('Stored operator disposition actor is invalid.');
    if (typeof record.note !== 'string' || record.note.length > 1_000) throw new ValidationError('Stored operator disposition note is invalid.');
    return Object.freeze({
      id: assertSymbolic(record.id, 'stored operator disposition id'),
      environment: assertSymbolic(record.environment, 'stored operator disposition environment', 128),
      investigationId: assertSymbolic(record.investigationId, 'stored operator disposition investigationId'),
      investigationRevision: assertRevision(record.investigationRevision, 'stored operator disposition investigationRevision'),
      receiptId: assertSymbolic(record.receiptId, 'stored operator disposition receiptId'),
      kind: record.kind, note: record.note, actor: record.actor,
      createdAt: assertCanonicalTimestamp(record.createdAt, 'stored operator disposition createdAt'),
    });
  } catch (cause) {
    if (cause instanceof StorageError) throw cause;
    throw new StorageError('Stored operator disposition violates the storage contract.', { cause });
  }
}

function ensurePathPermissions(path) {
  if (path === ':memory:') throw new ValidationError('ObservationStore requires a durable filesystem path.');
  if (typeof path !== 'string' || path.length === 0 || path.startsWith('file:')) {
    throw new ValidationError('ObservationStore path must be a filesystem path.');
  }
  const absolutePath = resolve(path);
  const directory = dirname(absolutePath);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return absolutePath;
}

function restrictPermissions(path) {
  for (const candidate of [path, `${path}-wal`, `${path}-shm`]) {
    if (existsSync(candidate)) chmodSync(candidate, 0o600);
  }
}

/**
 * A durable, single-host SQLite store. It uses WAL and SQLite's busy timeout
 * for cooperating processes on one filesystem; it is not a multi-host store.
 */
export class ObservationStore {
  #db;
  #path;
  #closed = false;

  constructor(path) {
    this.#path = ensurePathPermissions(path);
    try {
      this.#db = new DatabaseSync(this.#path);
      initialiseStorage(this.#db);
      restrictPermissions(this.#path);
    } catch (cause) {
      this.#db?.close();
      throw new StorageError('Unable to initialise the observation store.', { cause });
    }
  }

  append(observation, options = undefined) {
    this.#assertOpen();
    const safeObservation = validateStoredObservation(observation);
    const { ingestedAt } = normalizeAppendOptions(options);
    const payload = JSON.stringify(safeObservation);

    return this.#inTransaction(() => {
      const existing = this.#db.prepare('SELECT payload, ingested_at FROM observations WHERE id = ?').get(safeObservation.id);
      if (existing) {
        if (existing.payload === payload) return Object.freeze({ duplicate: true, record: parseRecord(existing) });
        throw new ConflictError('Observation id already exists with different content.', { id: safeObservation.id });
      }

      this.#db.prepare(
        'INSERT INTO observations (id, environment, producer_id, observed_at, payload, ingested_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(safeObservation.id, safeObservation.environment, safeObservation.producerId, safeObservation.observedAt, payload, ingestedAt);
      return Object.freeze({ duplicate: false, record: freezeRecord(safeObservation, ingestedAt) });
    });
  }

  list(options = undefined) {
    this.#assertOpen();
    const { environment, limit } = normalizeListOptions(options);
    try {
      const rows = environment === undefined
        ? this.#db.prepare('SELECT payload, ingested_at FROM observations ORDER BY sequence ASC LIMIT ?').all(limit)
        : this.#db.prepare(
          'SELECT payload, ingested_at FROM observations WHERE environment = ? ORDER BY sequence ASC LIMIT ?',
        ).all(environment, limit);
      return Object.freeze(rows.map(parseRecord));
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to list observations.');
    }
  }

  get(id) {
    this.#assertOpen();
    const safeId = assertSymbolic(id, 'id');
    try {
      const row = this.#db.prepare('SELECT payload, ingested_at FROM observations WHERE id = ?').get(safeId);
      return row ? parseRecord(row) : undefined;
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to get observation.');
    }
  }

  /** Stable ingestion cursor; event timestamps never decide what the watcher has seen. */
  scan({ environment, after = 0, through, limit = 100 } = {}) {
    this.#assertOpen();
    assertSymbolic(environment, 'environment', 128);
    if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 10_000) {
      throw new ValidationError('Invalid observation cursor or page size.');
    }
    const highWater = this.#db.prepare('SELECT COALESCE(MAX(sequence), 0) AS value FROM observations WHERE environment = ?').get(environment).value;
    const until = through ?? highWater;
    if (!Number.isSafeInteger(until) || until < after || until > highWater) throw new ValidationError('Invalid observation high water mark.');
    const rows = this.#db.prepare('SELECT sequence, payload, ingested_at FROM observations WHERE environment = ? AND sequence > ? AND sequence <= ? ORDER BY sequence LIMIT ?')
      .all(environment, after, until, limit);
    return { highWater: until, records: rows.map((row) => ({ sequence: row.sequence, observation: parseRecord(row) })) };
  }

  /** A bounded newest-first evidence view for durable narrative context. */
  scanRecent({ environment, through, limit = 120 } = {}) {
    this.#assertOpen();
    assertSymbolic(environment, 'environment', 128);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new ValidationError('Invalid recent observation window size.');
    const highWater = this.#db.prepare('SELECT COALESCE(MAX(sequence), 0) AS value FROM observations WHERE environment = ?').get(environment).value;
    const until = through ?? highWater;
    if (!Number.isSafeInteger(until) || until < 0 || until > highWater) throw new ValidationError('Invalid recent observation high water mark.');
    const count = this.#db.prepare('SELECT COUNT(*) AS value FROM observations WHERE environment = ? AND sequence <= ?').get(environment, until).value;
    const rows = this.#db.prepare('SELECT sequence, payload, ingested_at FROM observations WHERE environment = ? AND sequence <= ? ORDER BY sequence DESC LIMIT ?').all(environment, until, limit).reverse();
    return Object.freeze({ highWater: until, records: Object.freeze(rows.map((row) => Object.freeze({ sequence: row.sequence, observation: parseRecord(row) }))), truncated: Number(count) > rows.length, total: Number(count) });
  }

  /**
   * A bounded newest-first environment window for an operator view. Raw rows
   * remain append-only; `truncated` means older evidence exists outside this
   * projection, not that it was deleted or successfully consumed.
   */
  projectWindow({ environment, limit = 10_000 } = {}) {
    this.#assertOpen();
    assertSymbolic(environment, 'environment', 128);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) throw new ValidationError('Invalid projection window size.');
    try {
      const summary = this.#db.prepare('SELECT COUNT(*) AS count, COALESCE(MAX(sequence), 0) AS through_sequence FROM observations WHERE environment = ?').get(environment);
      const descending = this.#db.prepare('SELECT sequence, payload, ingested_at FROM observations WHERE environment = ? ORDER BY sequence DESC LIMIT ?').all(environment, limit);
      const rows = descending.reverse();
      return Object.freeze({
        records: Object.freeze(rows.map(parseRecord)),
        window: Object.freeze({
          afterSequence: rows.length === 0 ? summary.through_sequence : rows[0].sequence - 1,
          throughSequence: summary.through_sequence,
          returned: rows.length,
          lifetimeObservationCount: summary.count,
          truncated: summary.count > rows.length,
        }),
      });
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to project observation window.');
    }
  }

  /** Lifetime producer delivery facts are intentionally independent of the bounded graph window. */
  producerHistory({ environment } = {}) {
    this.#assertOpen();
    assertSymbolic(environment, 'environment', 128);
    try {
      const rows = this.#db.prepare(
        'SELECT producer_id, COUNT(*) AS observation_count, MAX(ingested_at) AS last_ingested_at FROM observations WHERE environment = ? GROUP BY producer_id ORDER BY producer_id ASC',
      ).all(environment);
      const latest = this.#db.prepare(
        'SELECT observed_at, ingested_at FROM observations WHERE environment = ? AND producer_id = ? ORDER BY ingested_at DESC, sequence DESC LIMIT 1',
      );
      return Object.freeze(rows.map((row) => {
        const latestRecord = latest.get(environment, row.producer_id);
        return Object.freeze({
          producerId: assertSymbolic(row.producer_id, 'stored producerId', 128),
          observationCount: Number(row.observation_count),
          lastIngestedAt: assertCanonicalTimestamp(row.last_ingested_at, 'stored lastIngestedAt'),
          lastObservedAt: assertCanonicalTimestamp(latestRecord.observed_at, 'stored lastObservedAt'),
        });
      }));
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to read producer history.');
    }
  }

  getProducerCheckpoint(producerId, options = undefined) {
    this.#assertOpen();
    const id = assertSymbolic(producerId, 'producerId', 128);
    const feedFingerprint = normalizeCheckpointOptions(options);
    try {
      const row = this.#db.prepare('SELECT cursor, feed_fingerprint, updated_at FROM producer_checkpoints WHERE producer_id = ?').get(id);
      if (!row) return undefined;
      if (feedFingerprint !== undefined && row.feed_fingerprint !== feedFingerprint) {
        throw new ConflictError('Producer checkpoint belongs to a different immutable feed.', { producerId: id });
      }
      return Object.freeze({ producerId: id, cursor: assertCheckpointCursor(row.cursor), updatedAt: assertCanonicalTimestamp(row.updated_at, 'updatedAt'),
        ...(row.feed_fingerprint === null ? {} : { feedFingerprint: assertCheckpointFingerprint(row.feed_fingerprint) }) });
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to read producer checkpoint.');
    }
  }

  putProducerCheckpoint({ producerId, cursor, feedFingerprint, updatedAt = new Date().toISOString() } = {}) {
    this.#assertOpen();
    const id = assertSymbolic(producerId, 'producerId', 128);
    const safeCursor = assertCheckpointCursor(cursor);
    const safeFeedFingerprint = feedFingerprint === undefined ? undefined : assertCheckpointFingerprint(feedFingerprint);
    const safeUpdatedAt = assertCanonicalTimestamp(updatedAt, 'updatedAt');
    return this.#inTransaction(() => {
      const existing = this.#db.prepare('SELECT feed_fingerprint FROM producer_checkpoints WHERE producer_id = ?').get(id);
      if (existing) {
        if (safeFeedFingerprint !== undefined && existing.feed_fingerprint !== safeFeedFingerprint) {
          throw new ConflictError('Producer checkpoint belongs to a different immutable feed.', { producerId: id });
        }
        if (safeFeedFingerprint === undefined && existing.feed_fingerprint !== null) {
          throw new ConflictError('Producer checkpoint requires its immutable feed fingerprint.', { producerId: id });
        }
        this.#db.prepare('UPDATE producer_checkpoints SET cursor = ?, updated_at = ? WHERE producer_id = ?').run(safeCursor, safeUpdatedAt, id);
      } else {
        this.#db.prepare('INSERT INTO producer_checkpoints (producer_id, cursor, feed_fingerprint, updated_at) VALUES (?, ?, ?, ?)')
          .run(id, safeCursor, safeFeedFingerprint ?? null, safeUpdatedAt);
      }
      return Object.freeze({ producerId: id, cursor: safeCursor, updatedAt: safeUpdatedAt,
        ...(safeFeedFingerprint === undefined ? {} : { feedFingerprint: safeFeedFingerprint }) });
    });
  }

  putInvestigation(record, expectedRevision) {
    this.#assertOpen();
    const safeRecord = normalizeInvestigationInput(record);
    const safeExpectedRevision = assertRevision(expectedRevision, 'expectedRevision');

    return this.#inTransaction(() => {
      this.#validateInvestigationReferences(safeRecord);
      const existing = this.#db.prepare(
        'SELECT revision, environment, payload, created_at, updated_at FROM investigations WHERE id = ?',
      ).get(safeRecord.id);

      if (existing) {
        const actualRevision = assertRevision(existing.revision, 'stored revision');
        if (existing.environment !== safeRecord.environment) {
          throw new ConflictError('Investigation id is already bound to another environment.', {
            id: safeRecord.id,
            expectedRevision: safeExpectedRevision,
            actualRevision,
          });
        }
        if (safeExpectedRevision !== actualRevision) {
          throw new ConflictError('Investigation revision does not match.', {
            id: safeRecord.id,
            expectedRevision: safeExpectedRevision,
            actualRevision,
          });
        }
        const createdAt = assertCanonicalTimestamp(existing.created_at, 'stored createdAt');
        const updatedAt = new Date().toISOString();
        const saved = freezeInvestigation({
          ...safeRecord,
          revision: actualRevision + 1,
          createdAt,
          updatedAt,
        });
        const payload = JSON.stringify(safeRecord);
        this.#db.prepare(
          'UPDATE investigations SET revision = ?, payload = ?, updated_at = ? WHERE id = ? AND revision = ?',
        ).run(saved.revision, payload, updatedAt, safeRecord.id, actualRevision);
        this.#db.prepare(
          'INSERT INTO investigation_revisions (investigation_id, revision, payload, captured_at) VALUES (?, ?, ?, ?)',
        ).run(saved.id, saved.revision, JSON.stringify(saved), updatedAt);
        return saved;
      }

      if (safeExpectedRevision !== 0) {
        throw new ConflictError('Investigation does not exist at the expected revision.', {
          id: safeRecord.id,
          expectedRevision: safeExpectedRevision,
          actualRevision: null,
        });
      }
      const createdAt = new Date().toISOString();
      const saved = freezeInvestigation({
        ...safeRecord,
        revision: 1,
        createdAt,
        updatedAt: createdAt,
      });
      this.#db.prepare(
        'INSERT INTO investigations (id, environment, revision, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(saved.id, saved.environment, saved.revision, JSON.stringify(safeRecord), saved.createdAt, saved.updatedAt);
      this.#db.prepare(
        'INSERT INTO investigation_revisions (investigation_id, revision, payload, captured_at) VALUES (?, ?, ?, ?)',
      ).run(saved.id, saved.revision, JSON.stringify(saved), saved.updatedAt);
      return saved;
    });
  }

  getInvestigation(id) {
    this.#assertOpen();
    const safeId = assertSymbolic(id, 'id');
    try {
      const row = this.#db.prepare(
        'SELECT revision, payload, created_at, updated_at FROM investigations WHERE id = ?',
      ).get(safeId);
      return row ? parseInvestigation(row) : undefined;
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to get investigation.');
    }
  }

  listInvestigations(options = undefined) {
    this.#assertOpen();
    if (options === undefined) options = {};
    assertExactObject(options, 'investigation list options', new Set(['environment']));
    const environment = Object.hasOwn(options, 'environment')
      ? assertSymbolic(options.environment, 'environment', 128)
      : undefined;
    try {
      const rows = environment === undefined
        ? this.#db.prepare(
          'SELECT revision, payload, created_at, updated_at FROM investigations ORDER BY created_at ASC, id ASC',
        ).all()
        : this.#db.prepare(
          'SELECT revision, payload, created_at, updated_at FROM investigations WHERE environment = ? ORDER BY created_at ASC, id ASC',
        ).all(environment);
      return Object.freeze(rows.map(parseInvestigation));
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to list investigations.');
    }
  }

  recordOperatorDisposition(input) {
    this.#assertOpen();
    assertExactObject(input, 'operator disposition', new Set(['environment', 'investigationId', 'receiptId', 'kind', 'note', 'expectedRevision']));
    const environment = assertSymbolic(input.environment, 'operator disposition environment', 128);
    const investigationId = assertSymbolic(input.investigationId, 'operator disposition investigationId');
    const receiptId = assertSymbolic(input.receiptId, 'operator disposition receiptId');
    const expectedRevision = assertRevision(input.expectedRevision, 'operator disposition expectedRevision');
    if (input.kind !== 'acknowledge' && input.kind !== 'defer') throw new ValidationError('operator disposition kind must be acknowledge or defer.');
    if (typeof input.note !== 'string' || input.note.length > 1_000) throw new ValidationError('operator disposition note must be a string of at most 1000 characters.');

    return this.#inTransaction(() => {
      const investigation = this.#db.prepare('SELECT environment, revision FROM investigations WHERE id = ?').get(investigationId);
      if (!investigation || investigation.environment !== environment) throw new ValidationError('operator disposition investigation does not belong to the environment.');
      const actualRevision = assertRevision(investigation.revision, 'stored investigation revision');
      if (actualRevision !== expectedRevision) {
        throw new ConflictError('Investigation revision does not match.', { investigationId, expectedRevision, actualRevision });
      }
      const existing = this.#db.prepare('SELECT payload FROM operator_dispositions WHERE receipt_id = ?').get(receiptId);
      if (existing) throw new ConflictError('A disposition is already recorded for this proposal receipt.', { receiptId });
      const record = Object.freeze({
        id: `disposition-${randomUUID()}`, environment, investigationId, investigationRevision: actualRevision, receiptId,
        kind: input.kind, note: input.note, actor: 'local-operator', createdAt: new Date().toISOString(),
      });
      this.#db.prepare('INSERT INTO operator_dispositions(id, environment, investigation_id, receipt_id, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(record.id, environment, investigationId, receiptId, JSON.stringify(record), record.createdAt);
      return record;
    });
  }

  listOperatorDispositions({ environment, investigationId } = {}) {
    this.#assertOpen();
    const safeEnvironment = assertSymbolic(environment, 'operator disposition environment', 128);
    const safeInvestigationId = assertSymbolic(investigationId, 'operator disposition investigationId');
    try {
      const rows = this.#db.prepare('SELECT payload FROM operator_dispositions WHERE environment = ? AND investigation_id = ? ORDER BY created_at ASC, id ASC')
        .all(safeEnvironment, safeInvestigationId);
      return Object.freeze(rows.map(parseDisposition));
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to list operator dispositions.');
    }
  }

  recordDurableIngressImport(input) {
    this.#assertOpen();
    assertExactObject(input, 'durable ingress import', new Set(['sourceEndpoint', 'producerId', 'sourceSequence', 'evidenceId', 'sourceReceivedAt', 'localImportedAt']));
    const sourceEndpoint = normalizeIngressEndpoint(input.sourceEndpoint);
    const producerId = assertSymbolic(input.producerId, 'durable ingress import producerId', 128);
    if (!Number.isSafeInteger(input.sourceSequence) || input.sourceSequence < 1) throw new ValidationError('durable ingress import sourceSequence must be a positive integer.');
    const evidenceId = assertSymbolic(input.evidenceId, 'durable ingress import evidenceId');
    const sourceReceivedAt = assertCanonicalTimestamp(input.sourceReceivedAt, 'durable ingress import sourceReceivedAt');
    const localImportedAt = assertCanonicalTimestamp(input.localImportedAt, 'durable ingress import localImportedAt');
    return this.#inTransaction(() => {
      const evidence = this.#db.prepare('SELECT producer_id FROM observations WHERE id = ?').get(evidenceId);
      if (!evidence || evidence.producer_id !== producerId) throw new ValidationError('durable ingress import must reference a matching stored observation.');
      const existing = this.#db.prepare('SELECT evidence_id, source_received_at, local_imported_at FROM durable_ingress_imports WHERE source_endpoint = ? AND producer_id = ? AND source_sequence = ?')
        .get(sourceEndpoint, producerId, input.sourceSequence);
      if (existing) {
        if (existing.evidence_id === evidenceId && existing.source_received_at === sourceReceivedAt) {
          return Object.freeze({ duplicate: true, sourceEndpoint, producerId, sourceSequence: input.sourceSequence, evidenceId, sourceReceivedAt, localImportedAt: assertCanonicalTimestamp(existing.local_imported_at, 'stored durable ingress localImportedAt') });
        }
        throw new ConflictError('Durable ingress source sequence already maps to different evidence.', { sourceEndpoint, producerId, sourceSequence: input.sourceSequence });
      }
      try {
        this.#db.prepare('INSERT INTO durable_ingress_imports(source_endpoint, producer_id, source_sequence, evidence_id, source_received_at, local_imported_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(sourceEndpoint, producerId, input.sourceSequence, evidenceId, sourceReceivedAt, localImportedAt);
      } catch (cause) {
        throw new ConflictError('Stored evidence is already mapped from another durable ingress sequence.', { evidenceId, cause });
      }
      return Object.freeze({ duplicate: false, sourceEndpoint, producerId, sourceSequence: input.sourceSequence, evidenceId, sourceReceivedAt, localImportedAt });
    });
  }

  getDurableIngressImport({ sourceEndpoint, producerId, sourceSequence } = {}) {
    this.#assertOpen();
    const endpoint = normalizeIngressEndpoint(sourceEndpoint);
    const safeProducerId = assertSymbolic(producerId, 'durable ingress import producerId', 128);
    if (!Number.isSafeInteger(sourceSequence) || sourceSequence < 1) throw new ValidationError('durable ingress import sourceSequence must be a positive integer.');
    try {
      const row = this.#db.prepare('SELECT evidence_id, source_received_at, local_imported_at FROM durable_ingress_imports WHERE source_endpoint = ? AND producer_id = ? AND source_sequence = ?')
        .get(endpoint, safeProducerId, sourceSequence);
      return row ? Object.freeze({ sourceEndpoint: endpoint, producerId: safeProducerId, sourceSequence, evidenceId: assertSymbolic(row.evidence_id, 'stored durable ingress evidenceId'), sourceReceivedAt: assertCanonicalTimestamp(row.source_received_at, 'stored durable ingress sourceReceivedAt'), localImportedAt: assertCanonicalTimestamp(row.local_imported_at, 'stored durable ingress localImportedAt') }) : undefined;
    } catch (cause) { throw this.#wrapStorageError(cause, 'Unable to read durable ingress import.'); }
  }

  close() {
    if (this.#closed) return;
    this.#db.close();
    this.#closed = true;
    restrictPermissions(this.#path);
  }

  #validateInvestigationReferences(record) {
    const observationById = new Map();
    for (const evidenceId of record.evidenceIds) {
      const row = this.#db.prepare('SELECT payload, ingested_at FROM observations WHERE id = ?').get(evidenceId);
      if (!row) throw new ValidationError(`investigation.evidenceIds references unknown observation ${evidenceId}.`);
      const evidence = parseRecord(row);
      if (evidence.environment !== record.environment) {
        throw new ValidationError(`investigation.evidenceIds references an observation outside environment ${record.environment}.`);
      }
      observationById.set(evidenceId, evidence);
    }

    const permissibleNodeKeys = new Set();
    for (const evidence of observationById.values()) {
      permissibleNodeKeys.add(entityKey(record.environment, evidence.subject));
      permissibleNodeKeys.add(entityKey(record.environment, evidence.object));
    }
    for (const nodeKey of record.nodeKeys) {
      if (!permissibleNodeKeys.has(nodeKey)) {
        throw new ValidationError('investigation.nodeKeys must refer to subject or object nodes in its evidence.');
      }
    }
  }

  #inTransaction(work) {
    try {
      this.#db.exec('BEGIN IMMEDIATE');
      try {
        const result = work();
        this.#db.exec('COMMIT');
        restrictPermissions(this.#path);
        return result;
      } catch (cause) {
        try {
          this.#db.exec('ROLLBACK');
        } catch {
          // The transaction may have been rejected before it started.
        }
        throw cause;
      }
    } catch (cause) {
      throw this.#wrapStorageError(cause, 'Unable to persist the observation store.');
    }
  }

  #assertOpen() {
    if (this.#closed) throw new StorageError('ObservationStore is closed.');
  }

  #wrapStorageError(cause, message) {
    if (cause instanceof ValidationError || cause instanceof ConflictError || cause instanceof StorageError) return cause;
    return new StorageError(message, { cause });
  }
}

function assertCheckpointCursor(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 4_096) throw new ValidationError('checkpoint cursor must be a bounded opaque string.');
  return value;
}

function assertCheckpointFingerprint(value) {
  return assertSymbolic(value, 'feedFingerprint', 192);
}

function normalizeCheckpointOptions(options) {
  if (options === undefined) return undefined;
  assertExactObject(options, 'checkpoint options', new Set(['feedFingerprint']));
  if (!Object.hasOwn(options, 'feedFingerprint')) throw new ValidationError('checkpoint options require feedFingerprint.');
  return assertCheckpointFingerprint(options.feedFingerprint);
}

function normalizeIngressEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2_048) throw new ValidationError('durable ingress sourceEndpoint must be an HTTPS URL.');
  let url;
  try { url = new URL(value); } catch { throw new ValidationError('durable ingress sourceEndpoint must be an HTTPS URL.'); }
  if (url.protocol !== 'https:' || !url.hostname || url.pathname !== '/v1/observations' || url.search || url.hash || url.username || url.password) {
    throw new ValidationError('durable ingress sourceEndpoint must use HTTPS and exact /v1/observations path.');
  }
  return url.toString();
}
