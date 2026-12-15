import {DatabaseSync} from 'node:sqlite';
import {open,lstat} from 'node:fs/promises';
import {dirname} from 'node:path';
import {privatePath} from '../cli/private-files.mjs';

export async function journal(file, grant, initialize, readOnly = false) {
  const path = await privatePath(file);
  const parent = await lstat(dirname(path));
  if (parent.uid !== process.getuid() || parent.mode & 0o077) throw Error('Repair state requires a private directory');
  if (initialize) await (await open(path,'wx',0o600)).close();
  const stat = await lstat(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid() || stat.mode & 0o077)
    throw Error('Repair state requires an owned private regular file');
  const db = new DatabaseSync(path,{readOnly});
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    if (initialize) {
      db.exec('CREATE TABLE repair (id INTEGER PRIMARY KEY CHECK(id=1), grant TEXT, cursor INTEGER, state TEXT, run INTEGER, alert TEXT, lastHold TEXT)');
      db.prepare("INSERT INTO repair VALUES (1,?,?,'watching',NULL,NULL,NULL)").run(JSON.stringify(grant),initialize.cursor);
    }
    const row = db.prepare('SELECT * FROM repair').get();
    if (row?.grant !== JSON.stringify(grant)) throw Error('Repair grant changed');
    if (!readOnly && !Object.hasOwn(row,'lastHold')) {
      // Earlier journals have the same one-shot claim. Preserve it when adding hold diagnostics.
      db.exec('BEGIN IMMEDIATE');
      if (!db.prepare("SELECT 1 FROM pragma_table_info('repair') WHERE name='lastHold'").get())
        db.exec('ALTER TABLE repair ADD COLUMN lastHold TEXT');
      db.exec('COMMIT');
    }
    return {
      read() {
        const {state,cursor,run,alert,lastHold} = db.prepare('SELECT * FROM repair').get();
        return {state,cursor,run,alert,...(state === 'watching' && lastHold ? JSON.parse(lastHold) : {})};
      },
      advance: cursor => db.prepare('UPDATE repair SET cursor=MAX(cursor,?)').run(cursor),
      hold: (cursor,held,heldReason) => db.prepare(
        "UPDATE repair SET cursor=?,lastHold=? WHERE state='watching' AND cursor<=?"
      ).run(cursor,JSON.stringify({held,heldReason,heldCursor:cursor}),cursor),
      // Committed before the only external write. A lost response or process
      // exit leaves an explicit uncertainty that blocks all automatic replays.
      claim: (alert,cursor) => db.prepare(
        "UPDATE repair SET state='dispatch-unknown',alert=?,cursor=? WHERE state='watching' AND cursor<?"
      ).run(alert,cursor,cursor).changes === 1,
      stopWatching: reason => db.prepare("UPDATE repair SET state=? WHERE state='watching'").run(reason),
      withheld: () => db.prepare("UPDATE repair SET state='authorization-ended' WHERE state='dispatch-unknown'").run(),
      sent: run => db.prepare("UPDATE repair SET state='running',run=? WHERE state='dispatch-unknown'").run(run),
      finish: state => db.prepare("UPDATE repair SET state=? WHERE state='running'").run(state),
      close: () => db.close()
    };
  } catch (error) { db.close(); throw error; }
}
