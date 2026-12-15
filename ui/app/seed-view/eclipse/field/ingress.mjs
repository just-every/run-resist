import {AXIS, mix, plottedY} from '../../../defence-studio/pulse/field.mjs';
import {orbitalGeometry} from '../../../defence-studio/pulse/ingress-orbit.mjs';
import {steps} from '../../../defence-studio/pulse/silk-geometry.mjs';

// The disk is sampled after the original narrow feeder geometry ends. Each
// country supplies its own cubic, joined at the disk's position and tangent.
const first = Math.ceil(.235 * steps);

export function orbitalShape(orbit, v, phase, rimWeight) {
  return {points: orbitalGeometry(orbit, orbit, v, phase, rimWeight), phase, v, rimWeight};
}

function firstLight(from, a, b, to, t) {
  // Split the first cubic so the highlight follows the filament exactly.
  const pair = (u, v) => [mix(u[0], v[0], t), mix(u[1], v[1], t)];
  const ab = pair(a, b), control = pair(from, a), near = pair(control, ab);
  const end = pair(near, pair(ab, pair(b, to)));
  const path = new Path2D();
  path.moveTo(...from);
  path.bezierCurveTo(...control, ...near, ...end);
  return {path, from, end};
}

export function incomingPath(route, shape, breath, compact, lead) {
  const {gate, source: {mouth}, x, y} = route;
  const {points, phase, v, rimWeight} = shape;
  const samples = new Float64Array((steps + 1) * 2);
  const shift = (compact ? 148 : 130) + 27 * mouth.depth;
  let front = Infinity;
  for (let j = first; j < steps; j++) {
    const t = j / steps, k = j * 4;
    const taper = Math.sin(t * Math.PI);
    const depth = mix(t ** 1.65, t ** 4.2, rimWeight);
    const cy = plottedY(mix(AXIS, y, depth) + points[k + 1]
      + 13 * Math.sin(phase) * points[k + 2] * taper + v * 12 * taper + breath * taper ** 2);
    const near = gate.surface(cy);
    front = Math.min(front, near);
    samples[j * 2] = Math.min(near - Math.min(4, 30 * (1 - t)),
      mix(shift, x, points[k]) + points[k + 3] + breath * .84 * points[k + 2] * taper);
    samples[j * 2 + 1] = cy;
  }
  samples[steps * 2] = x;
  samples[steps * 2 + 1] = y;
  const sx = mouth.x, sy = AXIS + mouth.y;
  const i = first * 2, ex = samples[i], ey = samples[i + 1];
  // A forward difference at the join gives the first cubic the disk's tangent.
  const dx = (-3 * ex + 4 * samples[i + 2] - samples[i + 4]) * .5;
  const dy = (-3 * ey + 4 * samples[i + 3] - samples[i + 5]) * .5;
  const span = ex - sx;
  const sweep = (AXIS - sy) * (.42 + .14 * mouth.depth) + (ey - sy) * .17;
  const foldX = sx + span * (.32 + .08 * mouth.depth + .06 * v);
  const foldY = plottedY(sy + sweep + v * (18 + 9 * mouth.depth));
  const foldRise = (ey - sy) * .10 + v * 11;
  const departure = 5 * Math.tanh(sweep / 38) + v * 3.4;
  const neck = Math.min(2.3, span * .24 / Math.max(1, dx));
  const farX = ex - dx * neck, farY = ey - dy * neck;
  const ink = new Path2D();
  const a = [sx + span * .12, sy + departure];
  const b = [foldX - span * .16, foldY - foldRise];
  if (lead) Object.assign(lead, firstLight([sx, sy], a, b, [foldX, foldY], .38 + .08 * mouth.depth));
  ink.moveTo(sx, sy);
  ink.bezierCurveTo(...a, ...b, foldX, foldY);
  ink.bezierCurveTo(foldX + span * .16, foldY + foldRise, farX, farY, ex, ey);

  for (let j = first; j < steps; j++) {
    const k = j * 2;
    const nx = samples[k + 2], ny = samples[k + 3];
    if (j >= steps - 1 || nx >= front - 10) {
      ink.lineTo(nx, ny);
      continue;
    }
    const sx = samples[k], sy = samples[k + 1];
    const intoX = j === first ? dx / 3 : (nx - samples[k - 2]) / 6;
    const intoY = j === first ? dy / 3 : (ny - samples[k - 1]) / 6;
    const outX = nx - (samples[k + 4] - sx) / 6;
    const outY = ny - (samples[k + 5] - sy) / 6;
    if (Math.max(sx + intoX, outX) < front) ink.bezierCurveTo(sx + intoX, sy + intoY, outX, outY, nx, ny);
    else ink.lineTo(nx, ny);
  }
  return ink;
}
