// Only internal constant signal names are passed here. Never report the
// original exception: transport errors can contain URLs or binding details.
const gaps = new Map();
export function gap(signal, count = 1) {
  const now = Date.now();
  const last = gaps.get(signal);
  if (last && now - last.at < 30_000) {
    last.count += count;
    return;
  }
  console.warn({ event: 'seed_defence_gap', signal, count: count + (last?.count ?? 0) });
  gaps.set(signal, { at: now, count: 0 });
}

export async function within(operation, milliseconds) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Delivery deadline')), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
