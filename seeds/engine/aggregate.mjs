import {acceptEvent, timestamp} from './storage.mjs';
import {notify} from './response.mjs';

const minute = 60_000;
const maxCount = 0x7fffffff;
const count = (value) => Number.isSafeInteger(value) && value >= 0 && value <= maxCount;
const opaqueId = /^(?:[a-f0-9]{64}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/;

function periodic(db, event) {
  const {start, end, requests, errors, denials} = event;
  const samples = db.rows("SELECT * FROM windows WHERE source='periodic' ORDER BY end DESC LIMIT 6");
  if (samples.length && start < samples[0].end) return;
  const normals = samples
    .filter((r) => r.end >= start - 90 * minute)
    .map((r) => r.requests / (r.end - r.start))
    .sort((a, b) => a - b);
  const medianRate = normals[Math.floor(normals.length / 2)];
  const surge = normals.length >= 3 && requests >= 100 && requests / (end - start) > 4 * medianRate;
  db.run("INSERT INTO windows VALUES('periodic',?,?,?,?,?)", start, end, requests, errors, denials);
  db.run(
    "DELETE FROM windows WHERE source='periodic' AND start NOT IN (SELECT start FROM windows WHERE source='periodic' ORDER BY end DESC LIMIT 12)",
  );
  return {requests, errors, denials, spanMs: end - start, surge};
}

function tail(db, now, event) {
  // Bucket by the trusted provider's event time. Keep tail and analytics independent.
  const bucket = Math.floor(event.end / 5_000) * 5_000;
  db.run(
    `INSERT INTO windows VALUES('tail',?,?,?,?,?)
    ON CONFLICT(source,start) DO UPDATE SET end=MAX(end,excluded.end),
    requests=requests+excluded.requests,errors=errors+excluded.errors,denials=denials+excluded.denials`,
    bucket,
    event.end,
    event.requests,
    event.errors,
    event.denials,
  );
  const sample = db.one(
    `SELECT SUM(requests) AS requests,SUM(errors) AS errors,SUM(denials) AS denials,
    MAX(end)-MIN(start) AS spanMs FROM windows WHERE source='tail' AND start>=?`,
    now - minute,
  );
  if (count(sample.requests)) return sample;
}

export function observe(db, state, event) {
  const {start, end, source, now, eventId, requests, errors, denials} = event;
  if (
    !['tail', 'periodic'].includes(source) ||
    !timestamp(start) ||
    !timestamp(end) ||
    start > end ||
    end > now ||
    ![requests, errors, denials].every(count) ||
    errors > requests ||
    denials > requests ||
    typeof eventId !== 'string' ||
    !opaqueId.test(eventId)
  )
    return {};
  const isTail = source === 'tail';
  if (
    end <= now - (isTail ? minute : 15 * minute) ||
    end - start > (isTail ? minute : 10 * minute) ||
    (!isTail && end <= start)
  )
    return {};
  if (acceptEvent(db, source, eventId, now, now + (isTail ? minute : 15 * minute)) !== 'accepted') return {};
  const sample = isTail ? tail(db, now, event) : periodic(db, event);
  if (!sample) return {};
  db.usage?.observe(event);
  db.run(
    isTail
      ? 'UPDATE identity SET tailAt=MAX(COALESCE(tailAt,0),?)'
      : 'UPDATE identity SET periodicAt=MAX(COALESCE(periodicAt,0),?)',
    end,
  );
  let kind;
  if (sample.errors >= 5 && sample.errors >= sample.requests * 0.1) kind = 'errors';
  else if (sample.denials >= 8 && sample.denials >= sample.requests * 0.5) kind = 'denials';
  else if (sample.surge) kind = 'surge';
  else return {};
  if (db.one('SELECT 1 FROM alerts WHERE source=? AND kind=? AND at>? LIMIT 1', source, kind, now - minute)) return {};
  return notify(
    db,
    now,
    {
      kind,
      source,
      requests: sample.requests,
      denials: sample.denials,
      errors: sample.errors,
      successes: 0,
      spanMs: sample.spanMs,
      eligible: false,
    },
    null,
    !state.paused,
  );
}
