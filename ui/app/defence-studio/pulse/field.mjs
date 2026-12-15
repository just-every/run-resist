// World coordinates deliberately preserve the editorial projection at narrow sizes.
export const W = 1200;
export const H = 500;
export const AXIS = 272;
export const TAU = 2 * Math.PI;
export const unit = value => Math.max(0, Math.min(1, value));
export const mix = (a, b, fraction) => a + (b - a) * fraction;
export const seedKey = worker => worker.seed ?? worker.script;

export function grain(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

export function hash(key) {
  let value = 2166136261;
  for (let i = 0; i < key.length; i++) value = Math.imul(value ^ key.charCodeAt(i), 16777619);
  return (value ^ value >>> 16) >>> 0;
}

export function portHeight(index, small, single) {
  if (single) return .48;
  return (small ? [.235, .43, .625, .82] : [.235, .425, .615, .805])[index];
}

export function plottedY(y) {
  // The incoming loops can enter through the exterior edge. Their crests stay
  // inside the plate as the formation grows or a pressured pathway folds.
  if (y < 45) return 45 + 34 * Math.tanh((y - 45) / 34);
  if (y > H - 40) return H - 40 + 32 * Math.tanh((y - H + 40) / 32);
  return y;
}
