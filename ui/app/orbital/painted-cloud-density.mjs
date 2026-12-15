import { sourceCloud480x500, sourceCloud480x500Meta } from './painted-cloud-data.mjs';

export const SOURCE_CLOUD = Object.freeze({
  width: sourceCloud480x500Meta.width,
  height: sourceCloud480x500Meta.height,
  bytes: sourceCloud480x500Meta.bytes,
  cellArea: (750 / sourceCloud480x500Meta.width) * (780 / sourceCloud480x500Meta.height),
});

export function clamp(value, minimum = 0, maximum = 1) {
  return Math.max(minimum, Math.min(maximum, value));
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function rawOptics(red, green, blue, amplitude) {
  // RGB is measured after compositing over white. Recover the pigment and the
  // coverage that reproduce it: S = (1 - A) * white + A * pigment.
  const coverage = clamp(1 - Math.min(red, green, blue) / 255);
  const safeCoverage = Math.max(coverage, 1e-5);
  return {
    coverage,
    tau: -Math.log(Math.max(1 - coverage, 1e-5)),
    pigment: [
      clamp((red / 255 - (1 - coverage)) / safeCoverage),
      clamp((green / 255 - (1 - coverage)) / safeCoverage),
      clamp((blue / 255 - (1 - coverage)) / safeCoverage),
    ],
    amplitude: clamp(amplitude / 255),
  };
}

function zeroPaddedBoxBlur(source, width, height, radius) {
  const horizontal = new Float32Array(source.length);
  const output = new Float32Array(source.length);
  const span = radius * 2 + 1;
  const prefix = new Float64Array(Math.max(width, height) + 1);
  for (let y = 0; y < height; y += 1) {
    prefix[0] = 0;
    for (let x = 0; x < width; x += 1) prefix[x + 1] = prefix[x] + source[y * width + x];
    for (let x = 0; x < width; x += 1) {
      const from = Math.max(0, x - radius);
      const to = Math.min(width, x + radius + 1);
      horizontal[y * width + x] = (prefix[to] - prefix[from]) / span;
    }
  }
  for (let x = 0; x < width; x += 1) {
    prefix[0] = 0;
    for (let y = 0; y < height; y += 1) prefix[y + 1] = prefix[y] + horizontal[y * width + x];
    for (let y = 0; y < height; y += 1) {
      const from = Math.max(0, y - radius);
      const to = Math.min(height, y + radius + 1);
      output[y * width + x] = (prefix[to] - prefix[from]) / span;
    }
  }
  return output;
}

function createSupportMatte() {
  const { width, height } = SOURCE_CLOUD;
  const opticalMass = new Float32Array(width * height);
  for (let index = 0; index < opticalMass.length; index += 1) {
    const at = index * 4;
    const optics = rawOptics(sourceCloud480x500[at], sourceCloud480x500[at + 1], sourceCloud480x500[at + 2], sourceCloud480x500[at + 3]);
    // Amplitude separates connected cloud pigment from nearly uniform paper
    // texture without requiring a geometric boundary assumption.
    opticalMass[index] = optics.coverage * (.2 + optics.amplitude * .8);
  }
  // This broad, zero-padded source support preserves lower/right mass and
  // irregular wisps while tapering the numerical crop itself. A small amount
  // of local excess retains narrow connected tendrils without restoring lines.
  const local = zeroPaddedBoxBlur(opticalMass, width, height, 4);
  const broad = zeroPaddedBoxBlur(opticalMass, width, height, 16);
  const support = new Float32Array(opticalMass.length);
  for (let index = 0; index < support.length; index += 1) {
    const signal = broad[index] + Math.max(0, local[index] - broad[index]) * .16;
    support[index] = smoothstep(.004, .018, signal);
  }
  return support;
}

let supportMatte;
function supportAt(x, y) {
  if (!supportMatte) supportMatte = createSupportMatte();
  const { width, height } = SOURCE_CLOUD;
  const left = clamp(Math.floor(x), 0, width - 1);
  const top = clamp(Math.floor(y), 0, height - 1);
  const right = Math.min(width - 1, left + 1);
  const bottom = Math.min(height - 1, top + 1);
  const horizontal = x - left;
  const vertical = y - top;
  const upper = supportMatte[top * width + left] * (1 - horizontal) + supportMatte[top * width + right] * horizontal;
  const lower = supportMatte[bottom * width + left] * (1 - horizontal) + supportMatte[bottom * width + right] * horizontal;
  return upper * (1 - vertical) + lower * vertical;
}

export function recoverWhiteCompositeOptics(red, green, blue, amplitude, x, y) {
  const optics = rawOptics(red, green, blue, amplitude);
  const support = Number.isFinite(x) && Number.isFinite(y) ? supportAt(x, y) : 1;
  // The 2D source-support matte only thins faint atmosphere. It leaves the
  // dense core, its pigment, and source-derived depth untouched.
  const lowDensity = 1 - smoothstep(.045, .19, optics.coverage);
  const coverage = optics.coverage * (1 - (1 - support) * lowDensity);
  return {
    ...optics,
    coverage,
    tau: -Math.log(Math.max(1 - coverage, 1e-5)),
    weight: Math.sqrt(coverage) * (.75 + .25 * optics.amplitude),
  };
}

export function sampleCloud(x, y) {
  const { width, height } = SOURCE_CLOUD;
  const left = clamp(Math.floor(x), 0, width - 1);
  const top = clamp(Math.floor(y), 0, height - 1);
  const right = Math.min(width - 1, left + 1);
  const bottom = Math.min(height - 1, top + 1);
  const horizontal = x - left;
  const vertical = y - top;
  const channel = (offset) => {
    const upper = sourceCloud480x500[(top * width + left) * 4 + offset] * (1 - horizontal)
      + sourceCloud480x500[(top * width + right) * 4 + offset] * horizontal;
    const lower = sourceCloud480x500[(bottom * width + left) * 4 + offset] * (1 - horizontal)
      + sourceCloud480x500[(bottom * width + right) * 4 + offset] * horizontal;
    return upper * (1 - vertical) + lower * vertical;
  };
  return { red: channel(0), green: channel(1), blue: channel(2), amplitude: channel(3) };
}

function sourceWeight(index) {
  const at = index * 4;
  const x = index % SOURCE_CLOUD.width;
  const y = Math.floor(index / SOURCE_CLOUD.width);
  return recoverWhiteCompositeOptics(
    sourceCloud480x500[at], sourceCloud480x500[at + 1], sourceCloud480x500[at + 2], sourceCloud480x500[at + 3], x, y,
  ).weight;
}

export function createDensityLookup() {
  const table = new Float64Array(SOURCE_CLOUD.width * SOURCE_CLOUD.height);
  let total = 0;
  for (let index = 0; index < table.length; index += 1) {
    total += sourceWeight(index);
    table[index] = total;
  }
  return { table, total, weightAt: sourceWeight };
}

export function findDensityCell(table, target) {
  let low = 0;
  let high = table.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (table[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}
