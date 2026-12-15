CREATE TABLE IF NOT EXISTS eclipse_collector_release (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  operation TEXT NOT NULL,
  revision TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eclipse_collector (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  authority TEXT NOT NULL,
  operation TEXT NOT NULL,
  revision TEXT NOT NULL,
  tick INTEGER NOT NULL,
  ticket TEXT NOT NULL,
  history_key TEXT,
  frame_key TEXT,
  inventory_at INTEGER,
  checked_at INTEGER,
  ready INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS eclipse_collector_parts (
  document TEXT NOT NULL,
  part INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (document, part)
) WITHOUT ROWID;
