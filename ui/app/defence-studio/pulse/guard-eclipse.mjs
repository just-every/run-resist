import {blush, corona, contour, spectrum, stroke} from './guard-material.mjs';
import {refractiveFilm} from './guard-eclipse-film.mjs';
import {impactRings} from './guard-eclipse-impact.mjs';

export function eclipseProfile(y) {
  const latitude = y - 257;
  const radial = Math.sqrt(Math.max(1, 304 ** 2 - latitude * latitude));
  return [684 + 304 - radial - latitude * .066, 46 + 29 * (304 / radial - .7), 0];
}

function atmosphere(ctx) {
  ctx.save();
  ctx.transform(1, 0, -.066, 1, 257 * .066, 0);
  const air = ctx.createRadialGradient(988, 257, 240, 988, 257, 353);
  for (const [t, ink] of [[0,'#6e79cc00'],[.43,'#a5b3ff13'],[.53,'#adb8ff46'],
    [.575,'#d0deff75'],[.61,'#91aaff50'],[.72,'#7b8fd121'],[1,'#6477be00']]) air.addColorStop(t,ink);
  ctx.fillStyle = air;
  ctx.fillRect(627, -24, 330, 550);
  ctx.restore();
}

function glancingLight(ctx, gate, phase) {
  // A standing optical fringe drifts over the surface as the angle of
  // incidence changes. Broad, continuous arcs keep this separate from hits.
  const rim = spectrum(ctx, [[0,'#c9f0ffff'],[.23,'#a6d5f8b0'],[.50,'#afbddb65'],
    [.68,'#a8baffb0'],[.88,'#e6dafff2'],[1,'#c7d9ffcc']]);
  const limb = contour(gate.surface);
  stroke(ctx, limb, '#8b9dff35', 11);
  stroke(ctx, limb, '#c0cfff63', 5.2);
  stroke(ctx, limb, '#eff6fff5', gate.small ? 3.2 : 2.1);
  stroke(ctx, contour(gate.surface, .085), rim, gate.small ? 2.1 : 1.32);
  stroke(ctx, contour(gate.surface, .225), '#a5bded96', gate.small ? 1.55 : .95);
  stroke(ctx, contour(gate.surface, .66), '#aeb2d746', 1.1);
  stroke(ctx, contour(gate.surface, .91), '#b7bee497', 1.15);
  stroke(ctx, contour(gate.surface, 1), '#c9c9e578', 1);
  // The grazing highlight splits into two wavelengths on the rear surface.
  const inks = [
    spectrum(ctx, [[0,'#c5f7ffb4'],[.23,'#93e5ff97'],[.47,'#899be32e'],[.65,'#9eaeff67'],[.86,'#def4ffc0'],[1,'#95e1ffac']]),
    spectrum(ctx, [[0,'#b29bf986'],[.29,'#adbaf369'],[.49,'#8b82c12c'],[.76,'#c2a5fa9d'],[1,'#e8c6f897']]),
  ];
  for (let i = 0; i < 2; i++) {
    const path = contour(y => {
      const d = .405 + i * .106 + .122 * Math.sin(y * .017 + .47 * Math.sin(phase) + i * .5)
        + .047 * Math.sin(y * .041 - .61 * Math.cos(phase) + i * .56);
      return gate.surface(y, d);
    }, 0, -10, 510, 4);
    stroke(ctx, path, inks[i], gate.small ? 2.1 : 1.43);
  }
}

export function drawEclipse(ctx, gate) {
  const aggregate = gate.scope === 'aggregate';
  const phase = (gate.scope === 'sim' && !gate.off || aggregate) ? (gate.time % 32) * Math.PI / 16 : 0;
  atmosphere(ctx);
  refractiveFilm(ctx, gate);
  glancingLight(ctx, gate, phase);
  stroke(ctx, contour(gate.surface, -.28, -16, 195), '#b2c7fa65', gate.small ? 1.65 : 1);
  stroke(ctx, contour(gate.surface, -.22, 305, 517), '#b4a4e855', gate.small ? 1.65 : 1);
  if (!aggregate) {
    impactRings(ctx, gate);
    corona(ctx, gate, 56, 44);
    blush(ctx, gate, gate.small ? 4.4 : 3.4);
  } else {
    for (const {y, pressure} of gate.contacts) {
      const band = ctx.createLinearGradient(0, y - 37, 0, y + 37);
      band.addColorStop(0, '#c2d9ff00');
      band.addColorStop(.5, 'rgba(197,223,255,' + pressure + ')');
      band.addColorStop(1, '#c2d9ff00');
      const rim = contour(gate.surface, .28, y - 37, y + 37, 4);
      stroke(ctx, rim, band, gate.small ? 8.4 : 6.8);
      stroke(ctx, rim, band, gate.small ? 2.5 : 1.7);
    }
  }
}
