import {TAU} from './field.mjs';
import {paintEclipseClouds} from './sky-eclipse-clouds.mjs';
import {driftEclipseStars, paintEclipseStars} from './sky-eclipse-stars.mjs';

let scatteredLight;
function illumination(ctx, gate) {
  if (!gate?.contacts.length) return;
  if (!scatteredLight) {
    scatteredLight = new OffscreenCanvas(96,96);
    const stamp = scatteredLight.getContext('2d');
    const light = stamp.createRadialGradient(48,48,0,48,48,48);
    light.addColorStop(0,'#bfcaff65');
    light.addColorStop(.33,'#9ba9eb30');
    light.addColorStop(.68,'#7a8ac610');
    light.addColorStop(1,'#65719700');
    stamp.fillStyle = light;
    stamp.fillRect(0,0,96,96);
  }
  ctx.save();
  for (const {y,pressure} of gate.contacts) {
    const x = gate.surface(y);
    ctx.globalAlpha = .43 * gate.charge(y) * pressure;
    ctx.drawImage(scatteredLight,x-114,y-58,126,116);
  }
  ctx.restore();
}

export function paintEclipse(ctx, small) {
  paintEclipseClouds(ctx,false);
  paintEclipseStars(ctx,small);
}

export function shimmerEclipse(ctx, time, small, gate) {
  const angle = (((time % 32) + 32) % 32) * TAU / 32;
  paintEclipseClouds(ctx,true,angle);
  driftEclipseStars(ctx,small,angle,gate);
  illumination(ctx,gate);
}
