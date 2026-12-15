import { clamp } from '../../orbital/painted-cloud-density.mjs';
import { estateField, TAU } from './estate.mjs';
import { COLS, ROWS, STRIDE, GRID, SHELL_SCALE, surfaceAtlas, point, pose, location, mixSample } from './volume.mjs';
import { stepStrand } from './filament.mjs';
function randomStream() {
  let state = 8372561;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

export function createPigment(members, compact) {
  if (!members.length) return { values: new Float32Array(), ranges: [] };
  const held = members.filter((m) => m.holds > 0);
  const guardField = held.length ? estateField(held) : null;
  const grid = surfaceAtlas(members),
    multiple = members.length > 1;
  for (const m of members) {
    const sample = location(m.longitude / TAU, m.latitude / Math.PI + 0.5);
    m.position = point(m.x, m.y, m.z, mixSample(grid, sample, 0) * 1.01 * SHELL_SCALE, multiple);
  }
  const count = compact ? 115200 : 210240;
  const values = new Float32Array(count * STRIDE),
    random = randomStream(),
    ranges = [];
  // Each tile carries a real 3D bounding direction. A few dozen back-to-front
  // draws preserve optical layers even when the observer rotates a full turn.
  const bands = 6,
    sectors = 8,
    tileCount = count / (bands * sectors);
  for (let band = 0; band < bands; band++)
    for (let sector = 0; sector < sectors; sector++) {
      const tile = band * sectors + sector,
        start = tile * tileCount;
      const cy = ((band + 0.5) / bands) * 2 - 1,
        cr = Math.sqrt(1 - cy * cy),
        ca = ((sector + 0.5) / sectors) * TAU;
      const tileCentre = pose(Math.cos(ca) * cr, cy, Math.sin(ca) * cr, multiple);
      ranges.push({ start, count: tileCount, x: tileCentre[0], y: tileCentre[1], z: tileCentre[2] });
      const nThread = Math.floor(tileCount / 104) * 48 + Math.min(tileCount % 104, 48);
      let bodyIndex = start,
        threadIndex = start + tileCount - nThread;
      const strand = { x: 0, y: 0, z: 0, pigment: 0, lift: 0, step: 0 };
      for (let i = 0; i < tileCount; i++) {
        const k = i % 104;
        const thread = k < 48;
        let u = (sector + random()) / sectors,
          y = ((band + random()) / bands) * 2 - 1;
        let angle = u * TAU,
          ring = Math.sqrt(1 - y * y),
          x = Math.cos(angle) * ring,
          z = Math.sin(angle) * ring;
        if (k === 0)
          Object.assign(strand, {
            x,
            y,
            z,
            lift: 0.018 + 0.114 * random(),
            pigment: random(),
            step: 0.0057 + 0.0045 * random(),
          });
        if (thread) {
          stepStrand(strand, strand.step);
          x = strand.x;
          y = strand.y;
          z = strand.z;
          angle = Math.atan2(z, x);
          u = (angle / TAU + 1) % 1;
          ring = Math.sqrt(Math.max(0, 1 - y * y));
        }
        const v = Math.asin(y) / Math.PI + 0.5,
          sample = location(u, v);
        const n = sample.base,
          top = n + GRID * STRIDE,
          radiusHere = mixSample(grid, sample, 0);
        const paint = mixSample(grid, sample, 1),
          optical = mixSample(grid, sample, 2);
        const granular = mixSample(grid, sample, 3),
          influence = mixSample(grid, sample, 7);
        const du =
          (((grid[n + STRIDE] - grid[n]) * (1 - sample.fy) + (grid[top + STRIDE] - grid[top]) * sample.fy) * COLS) /
          TAU /
          Math.max(0.12, ring);
        const dv =
          (((grid[top] - grid[n]) * (1 - sample.fx) + (grid[top + STRIDE] - grid[n + STRIDE]) * sample.fx) * ROWS) /
          Math.PI;
        // Inverse tangent-space gradient of the displaced membrane.
        let nx = x + du * Math.sin(angle) + dv * y * Math.cos(angle);
        let ny = y - dv * ring;
        let nz = z - du * Math.cos(angle) + dv * y * Math.sin(angle);
        const length = Math.hypot(nx, ny, nz);
        nx /= length;
        ny /= length;
        nz /= length;
        const exposure = clamp((-0.43 * nx + 0.69 * ny + 0.57 * nz + 0.32) / 1.27);
        const crest = clamp((radiusHere - 0.8) * 2.5);
        const phase = random(),
          dust = random(),
          scale = random();
        const scatter = Math.log(1 / Math.max(0.00003, random()));
        const scatterSign = random() > 0.51 ? 1 : -1;
        // Most grains stay close to one folded surface, with a second finer
        // deposit and a sparse frayed veil. The projected overlaps form paint.
        const veil = phase > 0.855;
        const drift = veil
          ? (0.016 + Math.min(scatter, 4.1) * 0.083) * (0.6 + 0.31 * granular)
          : phase < 0.7
            ? scatter * 0.02 * scatterSign
            : -0.069 + scatter * 0.03;
        const angularDepth = multiple ? -0.631 * x + 0.776 * z : z;
        const stratum = thread
          ? strand.lift +
            0.016 * Math.sin((k / 48) * Math.PI * 2 + strand.pigment * 8) * (1 + 0.55 * granular) +
            0.004 * (dust - 0.5)
          : drift;
        const r = (radiusHere + stratum) * SHELL_SCALE;
        const [px, py, pz] = point(x, y, z, r, multiple);
        const sheen = clamp(0.72 * exposure + 0.15 * crest + 0.1 * paint + 0.05 * granular + 0.055 * dust - 0.13);
        const bend = Math.sin(2.9 * x - 1.7 * z + 0.75 * Math.sin(3.5 * y + z));
        const stream = y + 0.33 * bend + 0.19 * Math.sin(3.6 * z + 1.75 * x) - 0.13;
        const branch =
          0.82 * x + 0.32 * y + 0.24 * Math.sin(3.2 * z - 2.7 * y) + 0.15 * Math.sin(4.5 * y + 1.4 * z) - 0.26;
        const river = Math.exp(-stream * stream * 49) * (0.77 + 0.23 * granular);
        const tributary = 0.72 * Math.exp(-branch * branch * 66) * clamp(0.52 + 0.45 * z + 0.31 * y);
        const south = y + 0.36 + 0.31 * x + 0.19 * Math.sin(4.1 * x + 1.8 * z) + 0.09 * Math.sin(4.6 * y + z);
        const lowerFold = 0.77 * Math.exp(-south * south * 63) * clamp(0.49 + 0.48 * z + 0.15 * x);
        const seam = Math.max(river, tributary, lowerFold);
        const fill = clamp(0.77 * nx - 0.52 * ny + 0.31 * nz);
        const hot = clamp((sheen - 0.55) * 1.78 + seam * (0.55 + 0.26 * exposure) + 0.24 * fill);
        const edge = Math.max(0, 1 - Math.abs(nz));
        const rim = edge * edge * (0.6 + 0.4 * granular);
        const dark = clamp(0.12 + (sheen - 0.19) * 1.6 + seam * 0.25 + 0.24 * rim + 0.1 * fill);
        const fleck = veil ? 0.11 + 0.23 * scale + 0.11 * clamp(drift * 3) : 0;
        const at = (thread ? threadIndex++ : bodyIndex++) * STRIDE;
        values[at] = px;
        values[at + 1] = py;
        values[at + 2] = pz;
        values[at + 3] = clamp(0.014 + 0.022 * dark + 0.045 * hot + 0.11 * fleck + 0.04 * mixSample(grid, sample, 4));
        values[at + 4] = clamp(
          0.03 +
            0.132 * dark +
            0.66 * hot ** 1.8 +
            0.09 * rim +
            0.07 * fill +
            0.9 * fleck +
            0.025 * mixSample(grid, sample, 5),
        );
        values[at + 5] = clamp(
          0.258 + 0.61 * dark + 0.26 * hot + 0.16 * rim + 0.7 * fleck + 0.035 * mixSample(grid, sample, 6),
        );
        // Pigment deposited along the contour alternates between absorbing
        // indigo and scattered skylight. The measured local traffic field
        // intensifies that seed's deposit while leaving distant folds alone.
        if (thread) {
          const haze = clamp(0.13 + 0.48 * strand.pigment + 0.54 * influence + 0.41 * hot + 0.15 * exposure);
          const glint = clamp((haze - 0.38) * 2.18);
          values[at + 3] = 0.018 + 0.16 * glint + 0.06 * scale;
          values[at + 4] = 0.041 + 0.55 * glint + 0.14 * hot + 0.05 * scale;
          values[at + 5] = 0.34 + 0.58 * glint + 0.07 * scale;
        } else {
          values[at + 4] += (0.72 - values[at + 4]) * clamp(influence * 1.2) * (0.18 + 0.42 * paint);
          values[at + 5] += (1 - values[at + 5]) * clamp(influence * 1.3);
        }
        if (guardField) {
          // A verified active hold adds one warm contour to the local deposit.
          // Expiry and pause remove it. Retained receipts stay on their orbits.
          const strength = guardField(u, v);
          if (strength > 0.035) {
            const wash = clamp(
              0.21 * strength + 0.78 * Math.exp(-(((strength - 0.235) / 0.073) ** 2)) * (0.68 + 0.32 * paint),
            );
            values[at + 3] += (0.98 - values[at + 3]) * wash;
            values[at + 4] += (0.54 - values[at + 4]) * wash;
            values[at + 5] += (0.27 - values[at + 5]) * wash;
          }
        }
        const wash = phase < 0.29 && Math.abs(drift) < 0.055;
        const mist = veil && dust > 0.84 && drift < 0.22;
        values[at + 6] =
          (wash ? 0.47 : mist ? 0.14 : veil ? 0.74 : 1) *
          clamp((0.43 + 0.41 * optical + 0.08 * influence) * (0.82 + 0.25 * dust), 0.15, 0.93);
        values[at + 7] =
          (wash ? 2.27 + 0.92 * scale : mist ? 2.1 : 0.39 + 0.55 * scale ** 1.5) * (compact ? 1.27 : 1);
        if (thread) {
          const taper = 0.18 + 0.82 * Math.sin((Math.PI * (k + 0.5)) / 48) ** 0.77;
          const side = Math.abs(angularDepth);
          values[at + 6] =
            (0.34 + 0.37 * strand.pigment + 0.2 * influence) * taper * (0.4 + 0.6 * Math.min(1, side / 0.35));
          values[at + 7] = (0.44 + 0.38 * strand.pigment + 0.18 * scale) * (compact ? 1.33 : 1);
        }
      }
    }
  return { values, ranges };
}
