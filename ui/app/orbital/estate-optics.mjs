const OPTICAL_GAIN = 1.02;
const STRUCTURAL_EXPONENT = .84;
const MESO_CORE_START = .18;
const MESO_CORE_END = .42;
const FAINT_SUPPORT_END = .20;

function clamp(value, minimum = 0, maximum = 1) {
  return Math.max(minimum, Math.min(maximum, value));
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Preserve dense returned-anchor cores while transporting the signed meso
 * field through faint and mid-density topology. This factor is shared by the
 * importance CDF and final splat opacity.
 */
export function estateMesoGate(structuralMass) {
  if (!Number.isFinite(structuralMass)) throw new TypeError('estate meso gate requires finite structural mass');
  return 1 - smoothstep(MESO_CORE_START, MESO_CORE_END, Math.max(0, structuralMass));
}

export function estateFaintSupportGate(structuralMass) {
  if (!Number.isFinite(structuralMass)) throw new TypeError('estate faint support gate requires finite structural mass');
  return 1 - smoothstep(.06, FAINT_SUPPORT_END, Math.max(0, structuralMass));
}

export function estateOpticalMultiplier(structuralMass, fineMultiplier, mesoMultiplier = 1, faintSupport = 1) {
  if (![structuralMass, fineMultiplier, mesoMultiplier, faintSupport].every(Number.isFinite)) {
    throw new TypeError('estate optical multiplier requires finite structural mass and pigment multipliers');
  }
  const meso = Math.max(0, mesoMultiplier);
  const support = clamp(faintSupport);
  const mesoAdjusted = Math.max(0, fineMultiplier) * (1 + (meso - 1) * estateMesoGate(structuralMass));
  return mesoAdjusted * (1 + (support - 1) * estateFaintSupportGate(structuralMass));
}

/**
 * The estate's single cached optical field. Structural mass supplies the
 * factual low-frequency body; the sampled multiplier supplies source-derived
 * local paint. Both CDF placement and per-particle opacity must derive from
 * this exact scalar to preserve normalized coverage.
 */
export function estateOpticalDepth(structuralMass, opticalMultiplier) {
  if (!Number.isFinite(structuralMass) || !Number.isFinite(opticalMultiplier)) {
    throw new TypeError('estate optical depth requires finite structural mass and optical multiplier');
  }
  return OPTICAL_GAIN * Math.max(0, structuralMass) ** STRUCTURAL_EXPONENT * Math.max(0, opticalMultiplier);
}

/** Source-like importance shares samples with faint wisps while retaining stronger dense deposits. */
export function estateOpticalImportance(opticalDepth) {
  if (!Number.isFinite(opticalDepth)) throw new TypeError('estate optical importance requires a finite optical depth');
  return Math.sqrt(1 - Math.exp(-Math.max(0, opticalDepth)));
}

export const ESTATE_OPTICS = Object.freeze({
  gain: OPTICAL_GAIN,
  structuralExponent: STRUCTURAL_EXPONENT,
  mesoCoreStart: MESO_CORE_START,
  mesoCoreEnd: MESO_CORE_END,
  faintSupportEnd: FAINT_SUPPORT_END,
});
