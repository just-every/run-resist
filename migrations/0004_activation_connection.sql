-- A standard owner deployment can connect or retire its per-installation
-- readers without rewriting its release. The encrypted connection's authority
-- fences collectors already in flight when the owner changes those readers.
CREATE TABLE IF NOT EXISTS resist_activation (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  connection TEXT NOT NULL CHECK (json_valid(connection))
);

CREATE TRIGGER resist_activation_insert_fence
BEFORE INSERT ON eclipse_collector
WHEN EXISTS (
  SELECT 1 FROM resist_activation
  WHERE singleton = 1 AND json_extract(connection, '$.authority') IS NOT NEW.authority
)
BEGIN
  SELECT RAISE(ABORT, 'collector authority changed');
END;

CREATE TRIGGER resist_activation_update_fence
BEFORE UPDATE ON eclipse_collector
WHEN EXISTS (
  SELECT 1 FROM resist_activation
  WHERE singleton = 1 AND json_extract(connection, '$.authority') IS NOT NEW.authority
)
BEGIN
  SELECT RAISE(ABORT, 'collector authority changed');
END;
