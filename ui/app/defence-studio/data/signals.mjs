export const turn = 2 * Math.PI;
export const unit = value => Math.min(1, Math.max(0, value));

export function grain(key) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ hash >>> 16, 0x7feb352d);
  hash = Math.imul(hash ^ hash >>> 15, 0x846ca68b);
  return ((hash ^ hash >>> 16) >>> 0) / 4294967296;
}

export const bearingOf = seed => grain(seed + '/bearing') * turn;
