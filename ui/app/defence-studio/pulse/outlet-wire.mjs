import {H,W,mix,unit} from './field.mjs';
import {entryAmount,orbitPoint} from './outlet-orbit.mjs';

const masks=new WeakMap();

export function seedClearance(boxes,now) {
  const moving=boxes.some(box=>entryAmount(box.entry,now)>0);
  let mask=!moving && masks.get(boxes);
  if (mask) return mask;
  mask=new Path2D();
  mask.rect(-10,-10,W+20,H+20);
  for (const box of boxes) {
    const shift=entryAmount(box.entry,now);
    mask.rect(box.left-1+shift*(box.entry?.dx ?? 0),box.top-2+shift*(box.entry?.dy ?? 0),
      box.right-box.left+2,box.bottom-box.top+4);
  }
  if (!moving) masks.set(boxes,mask);
  return mask;
}

export function paintOrbitWire(ctx,route,traced) {
  if (!route.link) return;
  const {end,worker,emphasis,link}=route;
  const depth=end.depth??0;
  const light=unit(Math.log1p(worker.signal.passed)/5.1);
  const opacity=traced ? .93 : (.29+.43*light)/(1+depth*.26);
  const width=traced ? 1.7 : 1.12-depth*.14;
  ctx.beginPath();
  for (let j=0;j<=link.count;j++) {
    const [x,y]=orbitPoint(route,j/link.count,0);
    if (j) ctx.lineTo(x,y); else ctx.moveTo(x,y);
  }
  ctx.lineWidth=width+2.3;
  ctx.strokeStyle='#0e1328';
  ctx.globalAlpha=Math.min(.62,opacity*emphasis);
  ctx.stroke();
  ctx.lineWidth=width;
  ctx.globalAlpha=Math.min(1,opacity*emphasis);
  ctx.strokeStyle=traced ? '#d2eaff' : '#a4aff1';
  ctx.stroke();
  // A neutral contact remains legible on a quiet route. Only transit lights
  // carry outcome colours.
  const [x,y]=orbitPoint(route,1,0);
  ctx.beginPath();
  ctx.arc(x,y,traced ? 2.15 : mix(1.15,1.85,light)/(1+depth*.12),0,Math.PI*2);
  ctx.fillStyle=traced ? '#f4f1ff' : '#d1d6ff';
  ctx.fill();
}
