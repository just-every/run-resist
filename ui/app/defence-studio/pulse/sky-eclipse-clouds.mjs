import {grain, H, W} from './field.mjs';
import {formDustCurls, rollDustCurls} from './sky-eclipse-dust-curls.mjs';
import {dustVolumes, rollDust} from './sky-eclipse-dust.mjs';

// Two oblique arms frame the traffic. Work in local coordinates along each
// sheet so a single dust fault can run through several pockets of emission.
export const crown = x => 158 - .30*x - 24 * Math.sin(x/134+.4) + 12 * Math.sin(x/60+.9);
export const shoal = x => 558 - .18*x + 25 * Math.sin(x/120+.65);
const bell = x => Math.exp(-x * x);
const clamp = n => Math.max(0, Math.min(1, n));
const random = grain(196581);
const knots = Float32Array.from({length: 65536}, () => random() - .5);

function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  const a = (j & 255) << 8, b = ((j + 1) & 255) << 8;
  const left = i & 255, right = (i + 1) & 255;
  const u = x - i, v = y - j;
  const s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  const top = knots[a + left] + (knots[a + right] - knots[a + left]) * s;
  const bottom = knots[b + left] + (knots[b + right] - knots[b + left]) * s;
  return top + (bottom - top) * t;
}

// Rotated octaves avoid a rectangular lattice in the billows. Domain warping
// precedes extinction so the bright ionization rim tracks the same dust fault.
function fractal(x, y) {
  return noise(x, y) + .50 * noise(1.81*x + .94*y + 73, 1.81*y - .94*x + 21) +
    .24 * noise(3.69*x - 1.87*y - 8, 3.69*y + 1.87*x + 39) +
    .12 * noise(6.15*x + 5.41*y + 6, 6.15*y - 5.41*x + 54);
}

// Extend beyond the aperture so clouds that roll back into frame carry the
// same density field and fine structure as those in the original exposure.
const margin = 112;
const bounds = {x:-margin,y:-margin,width:W+margin*2,height:H+margin*2};
let atmosphere;
function develop() {
  const width = 992, height = 504;
  const far = new OffscreenCanvas(width,height);
  // The dynamic textures only cover the two visible arms, outside the seeds.
  const cropWidth = Math.ceil(width * (980 + margin) / bounds.width);
  const body = new OffscreenCanvas(cropWidth,height), rim = new OffscreenCanvas(cropWidth,height);
  const back = far.getContext('2d', {alpha:false});
  const volume = body.getContext('2d'), front = rim.getContext('2d');
  const bed = back.createImageData(width,height);
  const bank = volume.createImageData(cropWidth,height), veil = front.createImageData(cropWidth,height);
  const base = bed.data, gas = bank.data, dust = veil.data;
  const dither = grain(13198);
  for (let c = 0; c < width; c++) {
    const x = (c + .5) / width * (W + 2*margin) - margin;
    const high = crown(x), low = shoal(x);
    const reach = 1 - clamp((x - 620) / 355);
    const upper = (.27 + .69*bell((x-264)/210) + .20*bell((x-35)/88)) * reach;
    const lower = (.07 + .71*bell((x-576)/155)) * reach;
    const space = .48 + .46*bell((x-210)/606);
    for (let r = 0; r < height; r++) {
      const i = 4 * (r * width + c);
      const y = (r + .5) / height * (H + 2*margin) - margin;
      const unresolved = (dither() - .5) * 1.9;
      base[i] = 4 + 3*space + unresolved;
      base[i+1] = 6 + 3*space + unresolved;
      base[i+2] = 13 + 7*space + unresolved;
      base[i+3] = 255;
      if (c >= cropWidth) continue;
      const j = 4*(r*cropWidth+c);
      const south = y > (high + low) * .5;
      const d = south ? low - y : y - high;
      if (Math.abs(d) > 225) continue;
      const strength = south ? lower : upper;
      const seed = south ? 61 : 0;
      const warp = fractal(x / 88 + 27 + seed, y / 81 + 14);
      const bend = fractal(x / 43 + seed + warp, y / 29 - 53 + warp);
      const v = d + 51 * warp + 18 * bend;
      const eddy = fractal(x / 73 + seed + warp * 2, v / 37 + 19);
      const fine = fractal(x / 26 + eddy * 1.8, v / 11 + warp * 2 + 42);
      const rill = noise(x/12 + 2*fine, v/3.7 + 2.8*eddy + 16);
      // Distant integrated starlight sits behind a nearer cold absorbing sheet.
      const haze = strength * bell((v+3)/96) * (.43 + .55 * eddy);
      const broad = strength * (bell((v+22)/46) + .44*bell((v-41)/29)) * clamp(.53 + eddy*1.01 + fine*.43);
      const circulation = 11*Math.sin(x/52 + seed) + 6*Math.sin(x/25 + .7);
      const fault = v - circulation + 17*eddy + 11*fine;
      const dustWidth = 7 + 14 * clamp(eddy + .45);
      const shadow = bell(fault/dustWidth);
      const warm = south ? .95 : .10 + .66*bell((x-308)/85);
      const ice = south ? 0 : bell((x-158)/132);
      const scatter = broad * (1 - .62*shadow) * (1 + .33*rill);
      // The deepest layer carries broad illumination. Resolved cloud bodies
      // carry most of the light and can pass in front of the distant stars.
      base[i] += haze*(18+23*warm) + scatter*(15+12*warm);
      base[i+1] += haze*23 + scatter*(17+4*ice);
      base[i+2] += haze*50 + scatter*(32-6*warm);
      const density = clamp(.87*scatter+.15*haze);
      gas[j] = 83+61*warm+12*fine;
      gas[j+1] = 95+18*ice-5*warm+11*fine;
      gas[j+2] = 154+8*ice-14*warm+13*fine;
      gas[j+3] = 255*density;
      // A sharp windward lip fades into cloud behind it. Broken secondary
      // folds share the warp but emerge only in denser parts of the sheet.
      const edge = bell((fault+dustWidth+3)/9) + .55*bell((fault-dustWidth-12)/13);
      const lace = bell((v-19)/46) * bell((eddy+.42*fine-.11 + .085*rill)/.055);
      const fractures = bell((fault+1.9*dustWidth+8*fine)/4.2) * clamp(.45+1.9*rill+.7*fine);
      const emission = strength * clamp(.61 + eddy*1.35 + .60*fine) * (edge + .75*lace + .65*fractures);
      const extinction = shadow * (.56 + .55*clamp(eddy+.46)) * strength;
      const a = clamp(.85*emission + .91*extinction);
      const lit = Math.min(1,.85 * emission / Math.max(a,.001));
      dust[j] = 7 + lit*(126+49*warm) + unresolved;
      dust[j+1] = 9 + lit*(135+20*ice-9*warm) + unresolved;
      dust[j+2] = 19 + lit*(183-22*warm) + unresolved;
      dust[j+3] = a*255;
    }
  }
  back.putImageData(bed,0,0);
  volume.putImageData(bank,0,0);
  front.putImageData(veil,0,0);
  const crop = {...bounds,width:cropWidth/width*bounds.width};
  return {far, volumes:dustVolumes(body,rim,crop,crown,shoal), curls:formDustCurls(fractal)};
}

export function paintEclipseClouds(ctx, foreground, angle = 0) {
  atmosphere ??= develop();
  if (foreground) {
    rollDust(ctx,atmosphere.volumes,angle);
    rollDustCurls(ctx,atmosphere.curls,angle);
  } else ctx.drawImage(atmosphere.far,bounds.x,bounds.y,bounds.width,bounds.height);
}
