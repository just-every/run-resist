function clamp(value, minimum = 0, maximum = 1) {
  return Math.max(minimum, Math.min(maximum, value));
}

function smoothstep(from, to, value) {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

function hash(x, y, seed) {
  let value = (Math.imul(x, 0x45d9f3b) ^ Math.imul(y, 0x27d4eb2d) ^ seed) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d) >>> 0;
  value ^= value >>> 15;
  return (value >>> 0) / 0x100000000;
}

function valueNoise(x, y, seed) {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const horizontal = smoothstep(0, 1, x - left);
  const vertical = smoothstep(0, 1, y - top);
  const upper = hash(left, top, seed) * (1 - horizontal) + hash(left + 1, top, seed) * horizontal;
  const lower = hash(left, top + 1, seed) * (1 - horizontal) + hash(left + 1, top + 1, seed) * horizontal;
  return upper * (1 - vertical) + lower * vertical;
}

function fractal(x, y, seed) {
  let sum = 0;
  let amplitude = .58;
  let frequency = .46;
  for (let octave = 0; octave < 4; octave += 1) {
    sum += valueNoise(x * frequency, y * frequency, seed ^ Math.imul(octave + 1, 0x9e3779b9)) * amplitude;
    frequency *= 2.03;
    amplitude *= .52;
  }
  return sum / 1.189;
}

/**
 * Coherent, static pigment variation for the exterior context. It is an
 * abstract density field, never an activity, threat, or evidence classifier.
 */
export function exteriorPattern({ x, y, radius }, seed = 0) {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  const safeRadius = Number.isFinite(radius) ? radius : 0;
  const warpX = fractal(safeX + 13.1, safeY - 7.4, seed ^ 0x6d2b79f5) - .5;
  const warpY = fractal(safeX - 5.8, safeY + 11.7, seed ^ 0x4cf5ad43) - .5;
  const domainX = safeX + warpX * 1.15;
  const domainY = safeY + warpY * 1.15;
  const broad = fractal(domainX * .56, domainY * .56, seed ^ 0x1b873593);
  const polarAngle = Math.atan2(domainY, domainX);
  // Keep angular folds continuous across the negative-x axis. A raw atan2
  // value jumps from +PI to -PI there; its sine/cosine embedding does not.
  const polarX = Math.cos(polarAngle);
  const polarY = Math.sin(polarAngle);
  // A warped polar field makes broad, broken exterior folds instead of the
  // evenly filled ring that ordinary Cartesian billows produce.
  const folds = fractal(
    polarX * 2.6 + safeRadius * .22,
    polarY * 2.6 + safeRadius * .78,
    seed ^ 0x7f4a7c15,
  );
  const fine = fractal(domainX * 2.5, domainY * 2.5, seed ^ 0x85ebca6b);
  const mass = clamp(broad * .48 + folds * .39 + fine * .13);
  const concentrated = smoothstep(.39, .66, mass);
  return Object.freeze({
    // The low floor leaves a continuous outside world. Most optical mass moves
    // into connected broad folds, leaving genuinely thin valleys between them.
    opacity: .06 + concentrated * 2.06,
    radialDrift: (broad - .5) * .27 + (folds - .5) * .11,
  });
}
