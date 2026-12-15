// Describe the evidence in this reader. A grant, a healthy feed and an edge
// block each answer different questions from a defender action receipt.
export function readerEvidence(frame, cursor = null) {
  if (frame.source === 'analytics') return {source:'Cloudflare',mode:'Monitoring only'};

  const source = frame.replay ? 'Isolated replay' : ({
    manager:'Resist manager',operator:'Resist defender',recorded:'Defender snapshot',
  })[frame.source] ?? 'Private reader';
  const events = frame.events ?? [];
  const has = predicate => events.some(row => (cursor === null || row.at <= cursor) && predicate(row));
  // Present-day counters do not describe an earlier position on the timeline.
  const summary = cursor === null ? frame.summary : null;
  let mode = 'No action confirmed';
  if (summary?.history?.limitedRequests > 0 || has(row => row.type === 'action' &&
    (row.limited > 0 || row.kind === 'guard-limit' && row.receipt === 'limited'))) mode = 'Rate limit recorded';
  else if (summary?.history?.repairs > 0 || has(row => row.type === 'repair' && row.outcome === 'repaired')) mode = 'Repair recorded';
  else if (summary?.activeHolds > 0 || summary?.history?.holdsApplied > 0 ||
    has(row => row.type === 'action' && row.kind === 'hold' && ['active','released','expired'].includes(row.receipt))) mode = 'Hold recorded';
  return {source,mode};
}
