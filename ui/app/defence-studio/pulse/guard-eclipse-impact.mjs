import {contour, stroke, waveArc} from './guard-material.mjs';

const strata = [[.21,.07],[.50,.17],[.87,.29]];

// Birefringence under stress splits a transmitted wave into a violet fringe
// and a silver-blue crest. Optical travel time increases through the glass.
// A crest that reaches the rear interface continues along it, never past it.
function stressFringe(ctx, gate, hit) {
  const age = hit.age - .035;
  if (age <= 0 || age >= 1.12) return;
  const reached = Math.min(.95, age / .46);
  const strength = Math.sqrt(hit.wave) * Math.min(1, age * 15) * Math.min(1, (1.12 - age) * 3);
  const count = Math.max(5, Math.ceil(reached * 24));
  const glow = new Path2D(), lip = new Path2D();
  // Reparameterise toward the tip where the emerging front turns sharply.
  for (const sign of [-1, 1]) {
    for (let j = 0; j <= count; j++) {
      const depth = .035 + reached * Math.sin(j / count * Math.PI * .5);
      const ray = (depth - .035) * .46;
      const dy = Math.sqrt(Math.max(0, age * age - ray * ray)) * 109;
      const y = hit.y + sign * dy;
      const x = gate.surface(y, depth);
      if (j) {glow.lineTo(x, y); lip.lineTo(x, y + sign * (1 + depth * 2.1));}
      else {glow.moveTo(x, y); lip.moveTo(x, y + sign);}
    }
  }
  stroke(ctx, glow, 'rgba(139,146,255,' + strength * .30 + ')', gate.small ? 8 : 6.2);
  stroke(ctx, glow, 'rgba(163,222,255,' + strength * .90 + ')', gate.small ? 2.8 : 1.95);
  stroke(ctx, lip, 'rgba(229,170,255,' + strength * .78 + ')', gate.small ? 1.8 : 1.12);
}

function transmittedCrests(ctx, gate, hit) {
  // The shock reaches each optical interface after a different travel time.
  // After crossing it, two crests run away along the tangent in opposite directions.
  for (const [depth, arrival] of strata) {
    const age = hit.age - arrival;
    if (age <= 0 || age > .86) continue;
    const strength = Math.sqrt(hit.wave) * Math.min(1, age * 17) * (1 - age / .86);
    const span = 8 + 12 * strength;
    for (const sign of [-1, 1]) {
      const y = hit.y + sign * age * (94 - depth * 24);
      const band = ctx.createLinearGradient(0, y - span, 0, y + span);
      band.addColorStop(0, '#bdc8ff00');
      band.addColorStop(.5, 'rgba(220,222,255,' + strength * .88 + ')');
      band.addColorStop(1, '#a1ccff00');
      const edge = contour(gate.surface, depth, y - span, y + span, 5);
      stroke(ctx, edge, band, gate.small ? 4.7 : 3.5);
    }
  }
}

export function impactRings(ctx, gate) {
  const {waves, small} = gate;
  for (const hit of waves) {
    stressFringe(ctx, gate, hit);
    const r = 3 + hit.age * 118;
    const energy = Math.sqrt(hit.wave);
    waveArc(ctx, gate, hit, r, .47, .085, 1.53, 4.74, 'rgba(255,94,124,' + energy * .41 + ')', small ? 7.5 : 6.8);
    waveArc(ctx, gate, hit, r, .47, .085, 1.53, 4.74, 'rgba(255,173,186,' + energy + ')', small ? 3.2 : 2.45);
    waveArc(ctx, gate, hit, r, .47, .085, -1.52, 1.54, 'rgba(241,211,255,' + energy + ')', small ? 2.7 : 1.8);
    waveArc(ctx, gate, hit, r, .38, .035, 1.54, 4.74, 'rgba(252,137,160,' + energy * .92 + ')', small ? 2.6 : 1.75);
    waveArc(ctx, gate, hit, r, .29, .035, -1.54, 1.56, 'rgba(220,212,255,' + energy * .92 + ')', small ? 2.3 : 1.36);
    if (r > 14) waveArc(ctx, gate, hit, r * .83, .39, .035, 1.94, 4.46, 'rgba(238,166,200,' + hit.wave * .58 + ')', small ? 1.8 : .98);
    transmittedCrests(ctx, gate, hit);
  }
}
