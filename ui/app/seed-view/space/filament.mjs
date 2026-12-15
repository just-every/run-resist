// Follow an isocurve of a warped scalar field on the unit sphere. Sample
// positions live on the same physical surface as the named anchor coordinates.
export function stepStrand(state, step) {
  const { x, y, z } = state;
  const a = 3.15 * x + 1.7 * y + 0.86 * Math.sin(3.25 * z + 1.05 * y);
  const b = 3.85 * y - 2.0 * z + 1.08 * Math.sin(2.9 * x - 1.3 * z);
  const c = 3.12 * z + 2.3 * x - 0.8 * y;
  const A = Math.cos(a),
    B = 0.77 * Math.cos(b),
    C = 0.46 * Math.cos(c);
  const d = 0.86 * Math.cos(3.25 * z + 1.05 * y),
    e = 1.08 * Math.cos(2.9 * x - 1.3 * z);
  let gx = 3.15 * A + 2.9 * e * B + 2.3 * C;
  let gy = (1.7 + 1.05 * d) * A + 3.85 * B - 0.8 * C;
  let gz = 3.25 * d * A + (-2 - 1.3 * e) * B + 3.12 * C;
  const w1 = 11 * Math.exp(-13 * (1 - (-0.65 * x - 0.12 * y + 0.75 * z)));
  const w2 = 9 * Math.exp(-17 * (1 - (0.4 * x + 0.55 * y + 0.733 * z)));
  gx += -0.65 * w1 - 0.4 * w2;
  gy += -0.12 * w1 - 0.55 * w2;
  gz += 0.75 * w1 - 0.733 * w2;
  const tx = y * gz - z * gy,
    ty = z * gx - x * gz,
    tz = x * gy - y * gx;
  const gain = step / Math.max(0.8, Math.hypot(tx, ty, tz));
  const px = x + gain * tx,
    py = y + gain * ty,
    pz = z + gain * tz,
    inv = 1 / Math.hypot(px, py, pz);
  state.x = px * inv;
  state.y = py * inv;
  state.z = pz * inv;
}
