import {randomUUID} from 'node:crypto';
import {need} from './grant.mjs';

const installation = 'eclipse_site_install';
export async function ensureSchema(cf, record, sql, initialize, formerDigest) {
  const query = (sql, params) => cf.query(record.databaseId, sql, params);
  const tables = await query("SELECT name FROM sqlite_schema WHERE type='table' AND name=?", [installation]);
  if (tables?.length === 0 && initialize) {
    // Execute the pinned Base and collector SQL with their internal triggers
    // intact. D1 accepts a complete semicolon-separated SQL batch.
    await query(sql + '\nCREATE TABLE ' + installation + ' (singleton INTEGER PRIMARY KEY CHECK(singleton=1), grant_digest TEXT NOT NULL, schema_digest TEXT NOT NULL, writer TEXT, lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0);\n' +
      "INSERT INTO " + installation + " (singleton,grant_digest,schema_digest,writer) VALUES(1,'" + record.grantDigest + "','" + record.schemaDigest + "',NULL);");
  }
  const rows = await query('SELECT grant_digest,schema_digest FROM ' + installation + ' WHERE singleton=1');
  need(rows?.length === 1 && [record.grantDigest, formerDigest].includes(rows[0].grant_digest) && rows[0].schema_digest === record.schemaDigest,
    'The dedicated D1 schema and grant receipt do not match.');
}

// Cloudflare has no deployment compare-and-swap. Cooperating publishers
// fence themselves in this installation's own D1 before they touch a version.
export async function withWriter(cf, record, run) {
  const lease = randomUUID();
  const rows = await cf.query(record.databaseId, 'UPDATE ' + installation +
    ' SET writer=?,lease=?,lease_until=unixepoch()+900 WHERE singleton=1' +
    ' AND (lease IS NULL OR lease_until < unixepoch()) RETURNING writer', [record.operation, lease]);
  need(rows?.length === 1, 'Another site publisher holds the D1 lock. Resume its latest private stage after it exits.');
  async function renew() {
    const rows = await cf.query(record.databaseId, 'UPDATE ' + installation +
      ' SET lease_until=unixepoch()+900 WHERE singleton=1 AND lease=? AND lease_until>=unixepoch() RETURNING writer', [lease]);
    need(rows?.length === 1, 'Site deployment lost its writer lease. Resume using its signed stage.');
  }
  try {
    return await run(renew);
  } finally {
    // A refused or interrupted candidate must not deadlock a healthy release.
    // Any resume must still prove its signed stage and exact serving version.
    await cf.query(record.databaseId, 'UPDATE ' + installation +
      ' SET writer=NULL,lease=NULL,lease_until=0 WHERE singleton=1 AND lease=?', [lease]);
  }
}

export async function activate(cf, record, formerDigest) {
  if (formerDigest) {
    const rows = await cf.query(record.databaseId, 'UPDATE ' + installation +
      ' SET grant_digest=? WHERE singleton=1 AND grant_digest IN (?,?) AND schema_digest=? AND writer=? RETURNING grant_digest',
      [record.grantDigest, formerDigest, record.grantDigest, record.schemaDigest, record.operation]);
    need(rows?.[0]?.grant_digest === record.grantDigest, 'Could not transfer the same installation to its newly approved roster.');
  }
  await cf.query(record.databaseId, 'INSERT INTO eclipse_collector_release(singleton,operation,revision) VALUES(1,?,?)' +
    ' ON CONFLICT(singleton) DO UPDATE SET operation=excluded.operation,revision=excluded.revision', [record.operation,record.revision]);
}

export async function activeCollector(cf, record) {
  const rows = await cf.query(record.databaseId, 'SELECT operation,revision FROM eclipse_collector_release WHERE singleton=1');
  need(rows?.length === 1 && rows[0].operation === record.operation && rows[0].revision === record.revision,
    'Collector activation differs from the recorded publication.');
}
