import { sourceCloud480x500 } from './painted-cloud-data.mjs';
import { SOURCE_CLOUD, clamp } from './painted-cloud-density.mjs';

function boxBlur(source, width, height, radius) {
  const horizontal = new Float32Array(source.length);
  const output = new Float32Array(source.length);
  const prefix = new Float64Array(Math.max(width, height) + 1);
  for (let y = 0; y < height; y += 1) {
    prefix[0] = 0;
    for (let x = 0; x < width; x += 1) prefix[x + 1] = prefix[x] + source[y * width + x];
    for (let x = 0; x < width; x += 1) {
      const from = Math.max(0, x - radius);
      const to = Math.min(width, x + radius + 1);
      horizontal[y * width + x] = (prefix[to] - prefix[from]) / (to - from);
    }
  }
  for (let x = 0; x < width; x += 1) {
    prefix[0] = 0;
    for (let y = 0; y < height; y += 1) prefix[y + 1] = prefix[y] + horizontal[y * width + x];
    for (let y = 0; y < height; y += 1) {
      const from = Math.max(0, y - radius);
      const to = Math.min(height, y + radius + 1);
      output[y * width + x] = (prefix[to] - prefix[from]) / (to - from);
    }
  }
  return output;
}

let cached;

/**
 * Separates the reference optical field into detail smaller than 31 source
 * pixels and a signed 31–96px meso band. Those residual fields exclude the
 * broader source silhouette, so callers can transport local paint without
 * importing the original composition as live topology. `faintSupport` is
 * deliberately broad source structure and must remain an attenuation-only
 * input behind the faint-topology optical gate.
 */
export function getPigmentSourceFields() {
  if (cached) return cached;
  const { width, height } = SOURCE_CLOUD;
  const cells = width * height;
  const logOptical = new Float32Array(cells);
  const diffuseOptical = new Float32Array(cells);
  for (let index = 0; index < cells; index += 1) {
    const at = index * 4;
    const red = sourceCloud480x500[at];
    const green = sourceCloud480x500[at + 1];
    const blue = sourceCloud480x500[at + 2];
    const amplitude = sourceCloud480x500[at + 3] / 255;
    const coverage = clamp(1 - Math.min(red, green, blue) / 255);
    const tau = -Math.log(Math.max(1 - coverage, 1e-5));
    logOptical[index] = Math.log(.006 + tau * (.32 + amplitude * .68));
    diffuseOptical[index] = coverage * (.2 + amplitude * .8);
  }
  const blur31 = boxBlur(logOptical, width, height, 31);
  const blur96 = boxBlur(logOptical, width, height, 96);
  const detail = new Float32Array(cells);
  const meso = new Float32Array(cells);
  for (let index = 0; index < cells; index += 1) {
    detail[index] = logOptical[index] - blur31[index];
    meso[index] = blur31[index] - blur96[index];
  }
  const diffuse = boxBlur(diffuseOptical, width, height, 9);
  // This is intentionally low-pass. It is used only to attenuate the faint
  // factual halo; topology continues to establish the cloud body and cores.
  const faintSupport = boxBlur(diffuseOptical, width, height, 31);
  cached = Object.freeze({
    width,
    height,
    detail,
    meso,
    diffuse,
    faintSupport,
    bytes: detail.byteLength + meso.byteLength + diffuse.byteLength + faintSupport.byteLength,
  });
  return cached;
}
