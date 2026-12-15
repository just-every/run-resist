import {drawGrazingStar, spectralImages} from './sky-eclipse-lens.mjs';
import {grain, H, TAU, unit, W} from './field.mjs';
import {crown, shoal} from './sky-eclipse-clouds.mjs';
import {cameraOrbit, projectStar, starsInView, tints} from './sky-eclipse-stars-orbit.mjs';
import {resolveGlow} from './sky-eclipse-stars-optics.mjs';

const clusters = [[234,80,35], [428,48,22], [562,446,29]];
const fields = new WeakMap();

export function paintEclipseStars(ctx, small) {
  ctx.save();
  ctx.resetTransform();
  const rng = grain(80895);
  const sx = ctx.canvas.width/W, sy = ctx.canvas.height/H;
  const aperture = Math.max(.85,Math.min(1.7,Math.sqrt(sx*sy)));
  const count = small ? 2450 : 4900;
  for (let i=0; i<count; i++) {
    let x = (rng()*1.04-.02)*W;
    let y = (rng()*1.10-.05)*H;
    if (i % 2 !== 0) {
      // Unresolved stars follow the distant arms of the nebula.
      const north = rng() < .69;
      const spread = (rng()+rng()+rng()-1.5)*42;
      const offset = rng()<.69 ? -25 : 34;
      y = north ? crown(x)+spread+offset : shoal(x)-spread-offset;
    }
    if (i % 9 === 0) {
      const [cx,cy,radius] = clusters[i/9 % clusters.length];
      const r = radius*Math.sqrt(-2*Math.log(1-rng())), a = TAU*rng();
      x = cx+r*Math.cos(a)*1.4;
      y = cy+r*Math.sin(a)*.68;
    }
    const inside = unit((x-704)/216);
    if (inside > 0 && rng() < inside*.78) continue;
    const energy = rng()**3;
    const size = aperture*(.39+.87*energy);
    ctx.fillStyle = tints[Math.floor(rng()*tints.length)];
    ctx.globalAlpha = (.20+energy*.52)*(1-.57*inside);
    ctx.fillRect(x*sx-size/2,y*sy-size/2,size,size);
  }
  ctx.restore();
}

function develop(width,height,small) {
  const aperture = Math.min(1.75,Math.max(.92,Math.sqrt(width/W*height/H)));
  const stars = starsInView(small);
  for (const star of stars) {
    if (star.kind === 'point') {
      star.size = aperture*(.59 + 1.21*star.power);
    } else {
      const limb = star.kind === 'limb';
      Object.assign(star,resolveGlow(star.power,tints[star.color],aperture,limb));
      if (limb) Object.assign(star,spectralImages(star.sprite));
    }
  }
  return {stars,width,height,small};
}

export function driftEclipseStars(ctx, small, angle, gate) {
  const {width,height} = ctx.canvas;
  let field = fields.get(ctx.canvas);
  if (!field || field.width !== width || field.height !== height || field.small !== small) {
    field = develop(width,height,small);
    fields.set(ctx.canvas,field);
  }
  const orbit = cameraOrbit(angle);
  const sx = width/W, sy = height/H;
  const pos = {x:0,y:0};
  ctx.save();
  ctx.resetTransform();
  for (const star of field.stars) {
    projectStar(star,orbit,pos);
    const x = pos.x*sx, y = pos.y*sy;
    if (x < -30 || x > width+30 || y < -30 || y > height+30) continue;
    const transmission = 1 - .74*unit((pos.x-680)/225);
    const pulse = Math.sin(star.phase + angle*star.cycle);
    if (star.kind === 'point') {
      ctx.globalAlpha = transmission*(.26+.67*star.power)*(.85+.15*pulse);
      ctx.fillStyle = tints[star.color];
      ctx.fillRect(x-star.size/2,y-star.size/2,star.size,star.size);
    } else {
      const flare = (.5+.5*pulse)*(.5+.5*Math.cos(star.phase*1.7 + angle*(star.cycle-1)));
      ctx.globalAlpha = transmission*(.79+.20*flare);
      if (star.kind === 'limb') {
        drawGrazingStar(ctx,star,x,y,sx,sy,gate);
      } else {
        ctx.drawImage(star.sprite,x-star.radius,y-star.radius);
        ctx.globalAlpha = transmission*(.36+.64*flare);
        ctx.drawImage(star.rays,x-star.radius,y-star.radius);
      }
    }
  }
  ctx.restore();
}
