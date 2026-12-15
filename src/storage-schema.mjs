export function initialiseStorage(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS observations (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      environment TEXT NOT NULL,
      producer_id TEXT,
      observed_at TEXT,
      payload TEXT NOT NULL,
      ingested_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS producer_checkpoints (
      producer_id TEXT PRIMARY KEY,
      cursor TEXT NOT NULL,
      feed_fingerprint TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investigations (
      id TEXT PRIMARY KEY,
      environment TEXT NOT NULL,
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS investigations_environment_updated
      ON investigations(environment, updated_at, id);

    CREATE TABLE IF NOT EXISTS investigation_revisions (
      investigation_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      PRIMARY KEY (investigation_id, revision),
      FOREIGN KEY (investigation_id) REFERENCES investigations(id) ON DELETE RESTRICT
    );
    CREATE TABLE IF NOT EXISTS operator_dispositions (
      id TEXT PRIMARY KEY,
      environment TEXT NOT NULL,
      investigation_id TEXT NOT NULL,
      receipt_id TEXT NOT NULL UNIQUE,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (investigation_id) REFERENCES investigations(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS operator_dispositions_investigation
      ON operator_dispositions(environment, investigation_id, created_at, id);
    CREATE TABLE IF NOT EXISTS durable_ingress_imports (
      source_endpoint TEXT NOT NULL,
      producer_id TEXT NOT NULL,
      source_sequence INTEGER NOT NULL,
      evidence_id TEXT NOT NULL UNIQUE,
      source_received_at TEXT NOT NULL,
      local_imported_at TEXT NOT NULL,
      PRIMARY KEY (source_endpoint, producer_id, source_sequence),
      FOREIGN KEY (evidence_id) REFERENCES observations(id) ON DELETE RESTRICT
    );
  `);
  const columns = new Set(db.prepare('PRAGMA table_info(observations)').all().map((column) => column.name));
  if (!columns.has('producer_id')) {
    db.exec('ALTER TABLE observations ADD COLUMN producer_id TEXT');
    db.exec("UPDATE observations SET producer_id = json_extract(payload, '$.producerId') WHERE producer_id IS NULL");
  }
  if (!columns.has('observed_at')) {
    db.exec('ALTER TABLE observations ADD COLUMN observed_at TEXT');
    db.exec("UPDATE observations SET observed_at = json_extract(payload, '$.observedAt') WHERE observed_at IS NULL");
  }
  const checkpointColumns = new Set(db.prepare('PRAGMA table_info(producer_checkpoints)').all().map((column) => column.name));
  if (!checkpointColumns.has('feed_fingerprint')) db.exec('ALTER TABLE producer_checkpoints ADD COLUMN feed_fingerprint TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS observations_environment_sequence
      ON observations(environment, sequence);
    CREATE INDEX IF NOT EXISTS observations_environment_producer_ingested
      ON observations(environment, producer_id, ingested_at, sequence);
  `);
}
