import {fresh, maxAge} from './https-protocol.mjs';

// Owned by a single script's Durable Object. Its writes and the target operation
// are synchronous in the same turn, including across concurrent Worker isolates.
export class DeliveryWindow {
  constructor(storage) {
    this.sql = storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS https_delivery (nonce TEXT PRIMARY KEY, expires INTEGER)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS https_delivery_expiry ON https_delivery(expires)');
  }

  claim(at, nonce) {
    const now = Date.now();
    if (!fresh(at, now)) return 403;
    this.sql.exec('DELETE FROM https_delivery WHERE expires <= ?', now);
    if (this.sql.exec('SELECT 1 FROM https_delivery WHERE nonce=?', nonce).toArray().length) return 409;
    if (this.sql.exec('SELECT COUNT(*) AS n FROM https_delivery').one().n >= 8192) return 503;
    this.sql.exec('INSERT INTO https_delivery VALUES(?,?)', nonce, at + maxAge);
    return 200;
  }
}
