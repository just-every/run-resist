import {auroraProfile, drawAurora} from './guard-aurora.mjs';
import {drawEclipse, eclipseProfile} from './guard-eclipse.mjs';
import {drawPrism, prismProfile} from './guard-prism.mjs';
import {firstY, impactPackets, response, sample, samples, spacing} from './guard-impact.mjs';

const materials = {
  aurora: [auroraProfile, drawAurora, 1, .75],
  prism: [prismProfile, drawPrism, .72, .93],
  eclipse: [eclipseProfile, drawEclipse, .63, .98],
};

// Cache the unloaded profiles. A draw, an incident trajectory and its returned
// path all ask the very same interpolated surface for the point of contact.
const profiles = Object.fromEntries(Object.entries(materials).map(([variant, [profile]]) => {
  const rows = Array.from({length: samples}, (_, i) => profile(firstY + i * spacing));
  return [variant, [0, 1, 2].map(column => Float32Array.from(rows, row => row[column]))];
}));

// A rebound needs the stiffness at its own collision time. Evaluate only the
// knots straddling that point, using the same solver and float rounding as draw.
export function guardContact({variant = 'aurora', routes, time, off = false, small = false, reflected = [], scope = 'sim'}, y) {
  const impacts = impactPackets(routes, reflected, time, off, scope, small, variant);
  const base = profiles[variant][0], flexibility = materials[variant][2];
  let first, last, knots;
  function surface(py) {
    const u = Math.max(0, Math.min(samples - 1.001, (py - firstY) / spacing));
    const lo = Math.floor(u);
    if (!knots || lo < first || lo + 1 > last) {
      first = Math.max(0, lo - 1);
      last = Math.min(samples - 1, lo + 2);
      knots = response(impacts, variant, first, last).bend;
      for (let i = first; i <= last; i++) knots[i] = base[i] + knots[i] * flexibility;
    }
    return knots[lo] + (knots[lo + 1] - knots[lo]) * (u - lo);
  }
  return {x: surface(y), slope: (surface(y + 1) - surface(y - 1)) * .5, surface};
}

export function createGuard({variant = 'aurora', routes, time, off = false, small = false, reflected = [], scope = 'sim', aggregateLoad}) {
  const [base, thickness, twist] = profiles[variant];
  const [, drawMaterial, flexibility, compression] = materials[variant];
  const impacts = aggregateLoad?.map(({y, pressure}) => ({y, pressure, age: 0, strength: 0, wave: 0}))
    ?? impactPackets(routes, reflected, time, off, scope, small, variant);
  const {bend, heat, waves, contacts} = response(impacts, variant);
  const front = new Float32Array(samples), width = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    front[i] = base[i] + bend[i] * flexibility;
    width[i] = thickness[i] - bend[i] * flexibility * compression;
  }
  function surface(y, depth = 0) {
    const x = sample(front, y);
    if (depth === 0) return x;
    return x + depth * (sample(width, y) + (1 - depth) * sample(twist, y));
  }
  function restSurface(y, depth = 0) {
    return sample(base, y) + depth * (sample(thickness, y) + (1 - depth) * sample(twist, y));
  }
  const gate = {
    surface, restSurface, charge: y => sample(heat, y), waves, contacts, small, time, scope, off,
    draw(ctx) {
      ctx.save();
      ctx.globalAlpha *= off ? .29 : scope === 'account' ? .47 : scope === 'lamp' ? .74 : 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineCap = 'butt';
      ctx.lineJoin = variant === 'prism' ? 'miter' : 'round';
      drawMaterial(ctx, gate);
      ctx.restore();
    },
  };
  return gate;
}
