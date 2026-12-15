export const MINUTE = 60_000;
export const TICK = 5 * MINUTE;
export const GRANT_LIFETIME = 3 * TICK;
export const SOURCE_DEADLINE = 25_000;

// A slow inference may finish at its provider. Its late result has no decision path.
export async function deadline(work, ms) {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Deadline exceeded')), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export function checkedFetch() {
  const signal = AbortSignal.timeout(SOURCE_DEADLINE);
  const waiting = [];
  let active = 0;
  return async (input, options = {}) => {
    if (active >= 4) await new Promise(resolve => waiting.push(resolve));
    else active++;
    const controller = new AbortController();
    for (const limit of [signal, options.signal]) {
      if (limit?.aborted) controller.abort();
      else limit?.addEventListener('abort', () => controller.abort(), {once: true});
    }
    try {
      return await fetch(input, {...options, signal: controller.signal});
    } finally {
      if (waiting.length) waiting.shift()();
      else active--;
    }
  };
}
