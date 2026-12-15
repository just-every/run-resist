import { lstat, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { privatePath } from '../cli/private-files.mjs';
import { requireFact } from './routes.mjs';

export async function openJournal(input, create) {
  const path = await privatePath(input);
  const parent = await lstat(dirname(path));
  requireFact(parent.isDirectory() && parent.uid === process.getuid() && !(parent.mode & 0o077),
    'Use an operator-owned private receipt directory (0700).');
  if (create) await (await open(path, 'wx', 0o600)).close();
  const stat = await lstat(path);
  requireFact(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid() && !(stat.mode & 0o077),
    'Use a private regular receipt database.');
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000');
    if (create) db.exec('CREATE TABLE receipts (phase TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)');
    const byPhase = db.prepare('SELECT data FROM receipts WHERE phase=?');
    const write = db.prepare('INSERT INTO receipts VALUES (?, ?, ?)');
    return {
      get: phase => JSON.parse(byPhase.get(phase)?.data ?? 'null'),
      record: (phase, data) => write.run(phase, Date.now(), JSON.stringify(data)),
      finishVerification: (phase, data) => db.prepare(
        "INSERT INTO receipts SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE phase IN ('attached','healthFailed','deleting'))"
      ).run(phase, Date.now(), JSON.stringify(data)).changes === 1,
      entries: () => db.prepare('SELECT phase, at FROM receipts ORDER BY rowid').all(),
      close: () => db.close(),
    };
  } catch (error) { db.close(); throw error; }
}
