import {blush, corona, contour, sheet, spectrum, stroke, waveArc} from './guard-material.mjs';

export function auroraProfile(y) {
  return [790 - .326 * y + 18 * Math.sin(y / 72 - .9) + 9 * Math.sin(y / 147),
    69 + 15 * Math.cos(y / 91 - .5), 17 * Math.sin(y / 61 - .7)];
}

// The two free edges of each veil turn independently. Where their projection
// crosses, the translucent pleat turns over and shows the opposite face.
const folds = [
  [.68, .15, 1.6, '#6559d341', '#c7a5ffc0'],
  [.51, .21, 3.7, '#734be453', '#b9a1ffd1'],
  [.36, .24, 1.4, '#4889a75c', '#a1efe1d5'],
  [.25, .20, 4.1, '#9771ed68', '#e0c0ffd3'],
  [.16, .14, .2, '#7c8de756', '#cfcaffbd'],
];

export function drawAurora(ctx, gate) {
  const {surface, small, waves} = gate;
  const horizon = contour(surface);
  const body = spectrum(ctx, [[0,'#7472bf48'],[.23,'#8b76df25'],[.43,'#7489cf55'],[.66,'#6f65d835'],[1,'#8788d84b']]);
  sheet(ctx, y => surface(y), y => surface(y, 1), body);
  stroke(ctx, contour(surface, 1), '#a49adc65', small ? 1.65 : 1);

  for (const [center, swing, phase, tint, rim] of folds) {
    const left = y => center + swing * Math.sin(y / 76 + phase) + .025 * Math.cos(y / 32 - phase);
    const right = y => center + .09 + swing * Math.sin(y / 108 - phase);
    const face = spectrum(ctx, [[0,tint],[.23,tint.slice(0,7) + '20'],[.48,tint],[.76,tint.slice(0,7) + '34'],[1,tint]]);
    sheet(ctx, y => surface(y, left(y)), y => surface(y, right(y)), face);
    const rolled = (y, t) => surface(y, left(y) * (1 - t) + right(y) * t);
    stroke(ctx, contour(y => rolled(y, 0)), rim, small ? 2.1 : 1.35);
    const strands = small ? 3 : 7;
    for (let i = 1; i <= strands; i++) {
      const t = (i / (strands + 1)) ** 1.36;
      stroke(ctx, contour(y => rolled(y, t)), i % 3 === 0 ? '#cbc3ff53' : '#c8baff29', small ? 1.1 : .69);
    }
  }

  // The impulse also illuminates the edges of the twisted sheets inside the
  // membrane. This caustic remains visible behind the crowded incoming field.
  for (const hit of gate.contacts) {
    const power = Math.sqrt(hit.pressure), radius = 28 + 17 * power;
    const caustic = ctx.createLinearGradient(0, hit.y - radius, 0, hit.y + radius);
    caustic.addColorStop(0, '#f178bd00');
    caustic.addColorStop(.28, 'rgba(255,127,183,' + power * .52 + ')');
    caustic.addColorStop(.5, 'rgba(255,221,234,' + power + ')');
    caustic.addColorStop(.72, 'rgba(244,145,210,' + power * .55 + ')');
    caustic.addColorStop(1, '#ca94ed00');
    for (const [center, swing, phase] of folds.slice(1)) {
      const lit = y => surface(y, center + swing * Math.sin(y / 76 + phase) + .025 * Math.cos(y / 32 - phase));
      const edge = contour(lit, 0, hit.y - radius, hit.y + radius, 4);
      stroke(ctx, edge, caustic, small ? 3.9 : 3.1);
    }
  }

  // Fine tension lines fan differently across the weave as the surface bends.
  const weft = new Path2D();
  for (let y = -60; y < 545; y += small ? 14 : 8) {
    const lift = 35 * Math.sin(y / 91 + .8);
    weft.moveTo(surface(y, .045), y);
    weft.quadraticCurveTo(surface(y, .44), y + lift * 1.2, surface(y + lift, .93), y + lift);
  }
  stroke(ctx, weft, '#dfd3ff29', small ? 1 : .65);
  stroke(ctx, horizon, '#aea7ff20', 9);
  stroke(ctx, horizon, '#b196fa8c', 3.2);
  stroke(ctx, horizon, '#e6daffe0', small ? 2.1 : 1.35);
  for (const hit of waves) {
    const radius = 4 + hit.age * 99;
    // Opposite crests fan out across the gauze, refracting into slower
    // overlapping sheets. The youngest crest gathers almost white at the fold.
    for (const side of [-1, 1]) {
      const lip = new Path2D();
      for (let j = 0; j <= 16; j++) {
        const d = j / 16, y = hit.y + side * radius * (1 - d * .66) + 9 * Math.sin(d * Math.PI);
        const x = surface(y, d * .87);
        if (j) lip.lineTo(x, y);
        else lip.moveTo(x, y);
      }
      const light = Math.sqrt(hit.wave);
      stroke(ctx, lip, 'rgba(252,83,163,' + light * .28 + ')', small ? 6 : 4.8);
      stroke(ctx, lip, 'rgba(255,170,203,' + light * .95 + ')', small ? 2 : 1.6);
    }
    waveArc(ctx, gate, hit, radius, .24, .12, -1.42, 1.56, 'rgba(255,184,206,' + Math.sqrt(hit.wave) * .81 + ')', small ? 2.4 : 1.5);
    waveArc(ctx, gate, hit, radius, .13, .28, -1.48, 1.42, 'rgba(214,186,255,' + Math.sqrt(hit.wave) * .65 + ')', small ? 1.8 : 1.04);
  }
  corona(ctx, gate, 46, 34);
  blush(ctx, gate, small ? 3.7 : 3.1);
}
