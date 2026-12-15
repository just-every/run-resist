import { sourceCloud480x500 } from './painted-cloud-data.mjs';
import { clamp } from './painted-cloud-density.mjs';
import { getPigmentSourceFields } from './pigment-source-fields.mjs';

const DEFAULT_WORLD_SPAN = 8.5;
const DETAIL_GAIN = .72;
const MAX_LOG_DETAIL = 1.25;
const MESO_GAIN = .8;
const MAX_MESO_LOG = .8;

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash(value, salt = 0) {
  let mixed = (value ^ salt) >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x7feb352d) >>> 0;
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0x846ca68b) >>> 0;
  mixed ^= mixed >>> 16;
  return (mixed >>> 0) / 0x100000000;
}

function bilinear(values, width, height, x, y, channels = 1, offset = 0) {
  const horizontal = clamp(x, 0, width - 1);
  const vertical = clamp(y, 0, height - 1);
  const left = Math.floor(horizontal);
  const top = Math.floor(vertical);
  const right = Math.min(left + 1, width - 1);
  const bottom = Math.min(top + 1, height - 1);
  const xFraction = horizontal - left;
  const yFraction = vertical - top;
  const topBase = top * width * channels + offset;
  const bottomBase = bottom * width * channels + offset;
  const upper = values[topBase + left * channels] * (1 - xFraction)
    + values[topBase + right * channels] * xFraction;
  const lower = values[bottomBase + left * channels] * (1 - xFraction)
    + values[bottomBase + right * channels] * xFraction;
  return upper * (1 - yFraction) + lower * yFraction;
}

function signedMultiplier(value, gain, maximum) {
  return Math.exp(clamp(value * gain, -maximum, maximum));
}

/**
 * Builds static source-derived paint for the factual estate. Fine detail and
 * the separate 31–96px signed meso band share a deterministic local mapping;
 * the caller decides where topology is allowed to apply the meso variation.
 */
export function createPigmentMicrotexture({ seed = 0, worldSpan = DEFAULT_WORLD_SPAN } = {}) {
  if (!Number.isFinite(worldSpan) || worldSpan < 8 || worldSpan > 14) throw new RangeError('pigment microtexture world span must be from 8 to 14');
  const fields = getPigmentSourceFields();
  const basePigment = Object.freeze([.17, .31, .77]);
  const feather = (x, y) => 1 - smoothstep(4.7, 5.8, Math.hypot(x, y));
  const offsetX = (hash(seed, 0x85ebca6b) - .5) * .05;
  const offsetY = (hash(seed, 0xc2b2ae35) - .5) * .05;
  const flipX = hash(seed, 0x9e3779b9) > .5 ? -1 : 1;
  const flipY = hash(seed, 0x27d4eb2d) > .5 ? -1 : 1;
  const sourceXFor = (x) => clamp(.5 + x * flipX / worldSpan + offsetX, .06, .94) * (fields.width - 1);
  const sourceYFor = (y) => clamp(.5 - y * flipY / worldSpan + offsetY, .06, .94) * (fields.height - 1);
  const detailConfidenceAt = (sourceX, sourceY) => smoothstep(
    .014,
    .072,
    bilinear(fields.diffuse, fields.width, fields.height, sourceX, sourceY),
  );
  const normalizerSize = 96;
  let detailTotal = 0;
  let mesoTotal = 0;
  for (let row = 0; row < normalizerSize; row += 1) {
    for (let column = 0; column < normalizerSize; column += 1) {
      const x = ((column + .5) / normalizerSize - .5) * 6.6;
      const y = (.5 - (row + .5) / normalizerSize) * 6.6;
      const sourceX = sourceXFor(x);
      const sourceY = sourceYFor(y);
      const detail = bilinear(fields.detail, fields.width, fields.height, sourceX, sourceY);
      const confidence = detailConfidenceAt(sourceX, sourceY);
      detailTotal += 1 + (signedMultiplier(detail, DETAIL_GAIN, MAX_LOG_DETAIL) - 1) * confidence;
      const meso = bilinear(fields.meso, fields.width, fields.height, sourceX, sourceY);
      mesoTotal += signedMultiplier(meso, MESO_GAIN, MAX_MESO_LOG);
    }
  }
  const detailMean = detailTotal / (normalizerSize * normalizerSize);
  const mesoMean = mesoTotal / (normalizerSize * normalizerSize);

  function sampleMeso(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 1;
    const meso = bilinear(fields.meso, fields.width, fields.height, sourceXFor(x), sourceYFor(y));
    return signedMultiplier(meso, MESO_GAIN, MAX_MESO_LOG) / mesoMean;
  }

  function sampleFaintSupport(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 1;
    const support = bilinear(fields.faintSupport, fields.width, fields.height, sourceXFor(x), sourceYFor(y));
    // The floor retains a sparse exterior veil while actual low-pass source
    // deposits determine where that veil opens into white space. The optical
    // gate applies this only to faint topology.
    return .12 + .88 * smoothstep(.004, .018, support);
  }

  function sample(x, y, out) {
    if (!out || out.length < 4) throw new TypeError('pigment microtexture requires a four-channel output buffer');
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      out[0] = 1; out[1] = basePigment[0]; out[2] = basePigment[1]; out[3] = basePigment[2];
      return out;
    }
    const sourceX = sourceXFor(x);
    const sourceY = sourceYFor(y);
    const diffuseConfidence = detailConfidenceAt(sourceX, sourceY);
    const detail = bilinear(fields.detail, fields.width, fields.height, sourceX, sourceY);
    const edge = feather(x, y);
    const opticalMultiplier = 1 + (signedMultiplier(detail, DETAIL_GAIN, MAX_LOG_DETAIL) - 1) * diffuseConfidence;
    out[0] = 1 + (opticalMultiplier / detailMean - 1) * edge;
    const red = bilinear(sourceCloud480x500, fields.width, fields.height, sourceX, sourceY, 4, 0);
    const green = bilinear(sourceCloud480x500, fields.width, fields.height, sourceX, sourceY, 4, 1);
    const blue = bilinear(sourceCloud480x500, fields.width, fields.height, sourceX, sourceY, 4, 2);
    const coverage = clamp(1 - Math.min(red, green, blue) / 255);
    const amplitude = bilinear(sourceCloud480x500, fields.width, fields.height, sourceX, sourceY, 4, 3) / 255;
    const sourceConfidence = smoothstep(.025, .30, coverage) * (.45 + amplitude * .55);
    const colourMix = (.025 + diffuseConfidence * sourceConfidence * .855) * edge;
    const safeCoverage = Math.max(coverage, 1e-5);
    const paper = 1 - coverage;
    const sourceRed = clamp((red / 255 - paper) / safeCoverage);
    const sourceGreen = clamp((green / 255 - paper) / safeCoverage);
    const sourceBlue = clamp((blue / 255 - paper) / safeCoverage);
    out[1] = basePigment[0] + (sourceRed - basePigment[0]) * colourMix;
    out[2] = basePigment[1] + (sourceGreen - basePigment[1]) * colourMix;
    out[3] = basePigment[2] + (sourceBlue - basePigment[2]) * colourMix;
    return out;
  }

  return Object.freeze({
    sample,
    sampleMeso,
    sampleFaintSupport,
    metrics: Object.freeze({
      cells: fields.width * fields.height,
      bytes: fields.bytes,
      detailBytes: fields.bytes,
      sourceBytes: fields.width * fields.height * 4,
      worldSpan,
      multiplier: Object.freeze({ minimum: Math.exp(-MAX_LOG_DETAIL) / detailMean, maximum: Math.exp(MAX_LOG_DETAIL) / detailMean, mean: detailMean }),
      mesoMultiplier: Object.freeze({ minimum: Math.exp(-MAX_MESO_LOG) / mesoMean, maximum: Math.exp(MAX_MESO_LOG) / mesoMean, mean: mesoMean }),
      sampling: 'source-derived-complete-log-detail-and-signed-meso-transport',
    }),
  });
}
