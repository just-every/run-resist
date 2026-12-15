import {TAU} from './field.mjs';

export function resolveGlow(power, tint, aperture, grazing) {
  const size = power*aperture;
  const radius = Math.ceil(17*size)+1;
  function expose(paint) {
    const sprite = new OffscreenCanvas(2*radius+1,2*radius+1);
    const ctx = sprite.getContext('2d');
    ctx.translate(radius,radius);
    ctx.scale(size,size);
    paint(ctx);
    return sprite;
  }
  function rays(ctx) {
    ctx.rotate(-.105);
    ctx.fillStyle = tint+'ce';
    for (const [rx,ry] of [[13,.72],[.66,9.9]]) {
      ctx.beginPath();
      ctx.moveTo(-rx,0);
      ctx.lineTo(0,-ry);
      ctx.lineTo(rx,0);
      ctx.lineTo(0,ry);
      ctx.closePath();
      ctx.fill();
    }
  }
  const sprite = expose(ctx => {
    const halo = ctx.createRadialGradient(0,0,0,0,0,16);
    halo.addColorStop(0,tint+'ee');
    halo.addColorStop(.10,tint+'9d');
    halo.addColorStop(.25,tint+'3d');
    halo.addColorStop(.53,tint+'10');
    halo.addColorStop(1,tint+'00');
    ctx.fillStyle = halo;
    ctx.fillRect(-16,-16,32,32);
    ctx.fillStyle = '#fff9f4';
    ctx.beginPath();
    ctx.arc(0,0,1.15,0,TAU);
    ctx.fill();
    if (grazing) rays(ctx);
  });
  return {sprite,radius,scale:aperture,rays:grazing ? null : expose(rays)};
}
