import { createPigmentMicrotexture } from '../../orbital/pigment-microtexture.mjs';
import { estateOpticalDepth, estateOpticalMultiplier } from '../../orbital/estate-optics.mjs';
import { exteriorPattern } from '../../orbital/exterior-pattern.mjs';
import { clamp } from '../../orbital/painted-cloud-density.mjs';
import { estateField, TAU } from './estate.mjs';

export const COLS = 136,
  ROWS = 86,
  STRIDE = 8;
export const GRID = COLS + 1;
export const SHELL_SCALE = 0.868;
// Stage the folded volume within its independent orbital registers. Both the
// particles and real target anchors use this same physical orientation.
export function pose(x, y, z, multiple) {
  if (!multiple) return [x, y, z];
  const horizontal = 0.776 * x + 0.631 * z,
    depth = -0.631 * x + 0.776 * z;
  return [horizontal, 0.994 * y + 0.11 * depth, -0.11 * y + 0.994 * depth];
}
let originalPaint;

function radius(x, y, z, influence) {
  const bend = Math.sin(2.9 * x - 1.7 * z + 0.75 * Math.sin(3.5 * y + z));
  const eddy =
    0.5 * Math.sin(3.1 * y + 1.6 * z + 1.65 * bend) +
    0.28 * Math.sin(3.5 * x - 2.7 * z + 1.6 * y + 0.87 * Math.sin(3.4 * z + y)) +
    0.15 * Math.sin(5.2 * z + 2.1 * x - 2.9 * y + 2 * bend) +
    0.07 * Math.cos(8.1 * x + 4.2 * z + 4.5 * y);
  const ribbon = y + 0.33 * bend + 0.19 * Math.sin(3.6 * z + 1.75 * x) - 0.13;
  const crest = Math.exp(-32 * ribbon * ribbon);
  const groove = Math.exp(-43 * (ribbon + 0.22) ** 2);
  const lobes =
    0.071 * Math.cos(5.9 * x + 1.3 * z + 1.4 * Math.sin(3.2 * y)) * Math.cos(5.1 * y - 2.7 * z) +
    0.048 * Math.sin(6.1 * z + 3 * x + 1.7 * Math.sin(3.9 * y));
  const lowerLobe = 0.085 * Math.exp(-3 * ((x - 0.5) ** 2 + (y + 0.67) ** 2 + (z - 0.12) ** 2));
  return 0.986 + 0.088 * eddy + 0.075 * crest - 0.041 * groove + 0.055 * influence + lowerLobe * 0.68 + lobes;
}

export function surfaceAtlas(members) {
  originalPaint ??= createPigmentMicrotexture({ seed: 6076 });
  const local = estateField(members),
    traffic = estateField(members, 'traffic');
  const spread = clamp(Math.log2(members.length) / 7.5);
  const grid = new Float32Array((COLS + 1) * (ROWS + 1) * STRIDE);
  const paint = new Float32Array(4);
  for (let j = 0; j <= ROWS; j++) {
    const v = j / ROWS,
      lat = (v - 0.5) * Math.PI,
      y = Math.sin(lat),
      span = Math.cos(lat);
    for (let i = 0; i <= COLS; i++) {
      const u = i / COLS,
        lon = u * TAU,
        x = Math.cos(lon) * span,
        z = Math.sin(lon) * span;
      const mass = local(u, v),
        activity = traffic(u, v);
      const relief =
        (radius(x, y, z, mass) + 0.21 * activity) * (0.83 + 0.17 * spread) +
        (1 - spread) * (0.12 * Math.sin(4.2 * x + 1.7 * z - 2.1 * y) + 0.17 * mass);
      const px = 3.4 * x + 0.48 * Math.sin(2.8 * z),
        py = 3.4 * y + 0.5 * z;
      originalPaint.sample(px, py, paint);
      const meso = originalPaint.sampleMeso(px, py);
      const optics = estateOpticalDepth(0.36 + 0.45 * mass, estateOpticalMultiplier(0.28, paint[0], meso));
      const noise = exteriorPattern({ x: px * 1.5, y: py * 1.5, radius: relief * 3 }, 6076);
      const offset = (j * GRID + i) * STRIDE;
      grid[offset] = relief + noise.radialDrift * 0.24;
      grid[offset + 1] = clamp(0.65 * paint[0] + 0.3 * meso + 0.1 * noise.opacity, 0.2, 2);
      grid[offset + 2] = optics;
      grid[offset + 3] = noise.opacity;
      grid[offset + 4] = paint[1];
      grid[offset + 5] = paint[2];
      grid[offset + 6] = paint[3];
      grid[offset + 7] = activity;
    }
  }
  return grid;
}

export function location(u, v) {
  const gx = u * COLS,
    gy = v * ROWS,
    col = Math.min(Math.floor(gx), COLS - 1),
    row = Math.min(Math.floor(gy), ROWS - 1);
  const base = (row * GRID + col) * STRIDE;
  return { base, fx: gx - col, fy: gy - row };
}
export function mixSample(grid, { base, fx, fy }, field) {
  const n = base + field,
    end = n + GRID * STRIDE;
  return (
    (grid[n] + (grid[n + STRIDE] - grid[n]) * fx) * (1 - fy) +
    (grid[end] + (grid[end + STRIDE] - grid[end]) * fx) * fy
  );
}
export function point(x, y, z, r, multiple) {
  return pose((1.035 * x + 0.075 * y) * r, (1.038 * y + 0.025 * z) * r, 0.93 * z * r, multiple);
}
