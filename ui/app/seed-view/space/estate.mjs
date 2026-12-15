import { clamp } from '../../orbital/painted-cloud-density.mjs';

export const TAU = 2 * Math.PI;

export function hash(text) {
  let n = 2166136261;
  for (const chr of text) n = Math.imul(n ^ chr.charCodeAt(0), 16777619);
  n ^= n >>> 16;
  n = Math.imul(n, 0x7feb352d);
  return (n ^ (n >>> 15)) >>> 0;
}

function trafficAt(seed, at) {
  if (!Number.isFinite(at) || !seed.traffic?.end || seed.traffic.end <= at)
    return seed.requests ?? seed.traffic?.requests;
  let found = null;
  for (const row of seed.trafficHistory ?? []) {
    if (row.end <= at && (!found || row.end > found.end)) found = row;
  }
  return found?.requests ?? null;
}

export function estates(seeds, at, signals) {
  const members = new Map();
  for (const seed of seeds) if (seed?.script && !members.has(seed.script)) members.set(seed.script, seed);
  return [...members.values()]
    .sort((a, b) => a.script.localeCompare(b.script))
    .map((seed) => {
      const single = members.size === 1;
      const group = seed.seed || seed.script;
      const phase = hash(group + '/azimuth') / 2 ** 32;
      const spread = group === seed.script ? 0 : 0.032 * (hash(seed.script + '/offset') / 2 ** 31 - 1);
      const longitude = single ? 1.84 : ((phase + spread + 1) % 1) * TAU;
      const broadY = hash(group + '/latitude') / 2 ** 31 - 1;
      const offset = group === seed.script ? 0 : 0.11 * (hash(seed.script + '/surface') / 2 ** 31 - 1);
      const y = single ? 0.15 : clamp(broadY + offset, -0.993, 0.993);
      const latitude = Math.asin(y);
      const radius = Math.cos(latitude);
      const traffic = trafficAt(seed, at);
      const load = Number.isFinite(traffic) ? clamp(Math.log1p(traffic) / 15) : 0;
      const holdReceipt = signals?.get(seed.script)?.hold;
      const holds =
        Number.isFinite(at) && at < seed.checkedAt ? (holdReceipt?.receipt === 'active' ? 1 : 0) : (seed.holds ?? 0);
      const issue =
        seed.ready?.observe === false || seed.paused === true || (seed.errors ?? seed.traffic?.errors) > 0;
      const lane =
        seed.category === 'site'
          ? 0
          : seed.category === 'demo'
            ? 1
            : seed.category === 'install'
              ? 2
              : hash(seed.script + '/orbit') % 3;
      const orbitAngle = (hash(seed.script + '/phase') / 2 ** 32) * TAU;
      return {
        seed,
        script: seed.script,
        longitude,
        latitude,
        x: Math.cos(longitude) * radius,
        y,
        z: Math.sin(longitude) * radius,
        load,
        holds,
        issue,
        lane,
        orbitAngle,
        traffic,
        rank: holds * 10 + load * 2 + (seed.mode === 'enforce' ? 0.3 : 0),
      };
    });
}

// The same shell coordinate is used for a named target, its density contribution
// and its pick target. In a large estate each kernel adds local relief without
// turning the entire surface opaque. Missing traffic contributes no activity.
export function estateField(members, field = 'structure') {
  const weighted = members.map((m) => ({
    ...m,
    weight:
      field === 'traffic'
        ? 0.028 * Math.sqrt(Math.max(0, m.traffic ?? 0))
        : 0.18 + 0.95 * m.load + (m.holds ? 0.5 : 0),
  }));
  const cols = 48,
    rows = 30,
    values = new Float32Array((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    const lat = (j / rows - 0.5) * Math.PI;
    const y = Math.sin(lat),
      radius = Math.cos(lat);
    for (let i = 0; i <= cols; i++) {
      const lon = (i / cols) * TAU,
        x = Math.cos(lon) * radius,
        z = Math.sin(lon) * radius;
      let sum = 0;
      for (const m of weighted) {
        const dot = x * m.x + y * m.y + z * m.z;
        if (dot > 0.79) sum += ((dot - 0.79) / 0.21) ** 3 * m.weight;
      }
      values[j * (cols + 1) + i] = 1 - Math.exp(-sum);
    }
  }
  return (u, v) => {
    const a = u * cols,
      b = v * rows,
      left = Math.min(Math.floor(a), cols - 1),
      top = Math.min(Math.floor(b), rows - 1);
    const ix = top * (cols + 1) + left,
      fx = a - left,
      fy = b - top;
    return (
      (values[ix] * (1 - fx) + values[ix + 1] * fx) * (1 - fy) +
      (values[ix + cols + 1] * (1 - fx) + values[ix + cols + 2] * fx) * fy
    );
  };
}

export function eventSignals(events, at) {
  const result = new Map();
  for (const event of events) {
    if (!event.script || !Number.isFinite(event.at) || (Number.isFinite(at) && event.at > at)) continue;
    const memory = result.get(event.script) ?? {};
    if (!memory.latest || event.at > memory.latest.at) memory.latest = event;
    if (event.kind === 'release-changed' && (!memory.change || event.at > memory.change.at)) memory.change = event;
    let kind = null;
    if (event.type === 'coverage' && ['release-changed', 'release-matched'].includes(event.kind)) kind = 'release';
    else if (event.type === 'incident' || event.type === 'alert') kind = 'alert';
    else if (event.receipt === 'limited' || event.outcome === 'limited') kind = 'limited';
    else if (event.type === 'action' && event.kind === 'hold') kind = 'hold';
    else if (event.type === 'model') kind = 'model';
    else if (event.type === 'repair' && event.outcome === 'repaired') kind = 'repair';
    if (kind && (!memory[kind] || event.at > memory[kind].at)) memory[kind] = event;
    result.set(event.script, memory);
  }
  return result;
}
