// Route admitted traffic through the measured clearances between the seed ranks.
// The same arc-length samples carry the wire, its traffic bands and each request.
import {H, hash, mix, unit} from './field.mjs';

const corridors = new WeakMap();
const ease = t => t*t*(3-2*t);

function clear(a,b,boxes) {
  const span=b.x-a.x;
  for (const box of boxes) {
    if (box.right<=a.x || box.left>=b.x) continue;
    const first=mix(a.y,b.y,ease(unit((box.left-a.x)/span)));
    const last=mix(a.y,b.y,ease(unit((box.right-a.x)/span)));
    if (Math.max(first,last)>box.top && Math.min(first,last)<box.bottom) return false;
  }
  return true;
}

function passage(start,end,boxes,depth) {
  if (!depth && clear(start,end,boxes)) return [start,end];
  // A distant mark fans towards its own latitude as it leaves the shield.
  // Following this preferred arc shares the available inter-rank clearances
  // without pulling every route towards the closest corner of the same mark.
  const span=(end.x-start.x)/(1+depth*.43);
  const latitude=x=>mix(start.y,end.y,ease(unit((x-start.x)/span)));
  const points=[start,end];
  for (const {left,right,top,bottom} of boxes) {
    for (const x of [left,right]) for (const y of [top,bottom]) {
      if (x>start.x && x<end.x && y>16 && y<H-18) points.push({x,y});
    }
  }
  if (depth) for (const t of [.32,.63,.87]) {
    const x=start.x+t*span;
    points.push({x,y:latitude(x)});
  }
  points.sort((a,b)=>a.x-b.x);
  start.cost=0;
  for (let i=1;i<points.length;i++) {
    const b=points[i];
    b.cost=Infinity;
    for (let j=0;j<i;j++) {
      const a=points[j], dx=b.x-a.x, dy=b.y-a.y;
      const deviation=Math.abs(mix(a.y,b.y,.15625)-latitude(a.x+dx*.25))
        +Math.abs(mix(a.y,b.y,.84375)-latitude(a.x+dx*.75));
      if (dx<1) continue;
      const travel=a.cost+Math.hypot(dx,dy)+dy*dy/(dx+12)*.24+deviation*dx*.014+17;
      if (travel>=b.cost) continue;
      // At tightly packed ranks a foreground caption can cover the approach
      // to a mark. Any unobscured path takes priority over one behind a label.
      const cost=travel+(clear(a,b,boxes) ? 0 : 1e5);
      if (cost>=b.cost) continue;
      b.cost=cost;
      b.previous=a;
    }
  }
  const stops=[end];
  for (let at=end.previous;at;at=at.previous) stops.unshift(at);
  return stops;
}

function sample(stops) {
  const points=[{...stops[0],length:0}];
  for (let i=1;i<stops.length;i++) {
    const a=stops[i-1], b=stops[i];
    const steps=Math.max(3,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/7));
    for (let j=1;j<=steps;j++) {
      const t=j/steps, x=mix(a.x,b.x,t), y=mix(a.y,b.y,ease(t));
      const last=points.at(-1);
      points.push({x,y,length:last.length+Math.hypot(x-last.x,y-last.y)});
    }
  }
  const length=points.at(-1).length, count=Math.max(16,Math.ceil(length/6));
  const xy=new Float32Array((count+1)*2);
  let j=1;
  for (let i=0;i<=count;i++) {
    const position=length*i/count;
    while (j<points.length-1 && points[j].length<position) j++;
    const a=points[j-1], b=points[j], t=(position-a.length)/(b.length-a.length || 1);
    xy[i*2]=mix(a.x,b.x,t);
    xy[i*2+1]=mix(a.y,b.y,t);
  }
  // Round the approach to each aperture at a constant physical radius.
  // Using arc-length neighbours avoids a hinge where a steep approach meets
  // a much longer, near-horizontal span. Both contact positions stay exact.
  const smooth=xy.slice();
  for (let i=1;i<count;i++) {
    const radius=Math.min(4,i,count-i);
    let sx=0,sy=0,weight=0;
    for (let k=-radius;k<=radius;k++) {
      const w=radius+1-Math.abs(k), j=(i+k)*2;
      sx+=xy[j]*w;sy+=xy[j+1]*w;weight+=w;
    }
    smooth[i*2]=sx/weight;smooth[i*2+1]=sy/weight;
  }
  return {xy:smooth,count,length};
}

export function orbitLink(route) {
  const {end,gate,y,worker}=route;
  if (!end.named || !end.obstacles) return null;
  let links=corridors.get(end.obstacles);
  if (!links) {links=new Map();corridors.set(end.obstacles,links);}
  let link=links.get(worker.script);
  if (link) return link;
  const start={x:gate.restSurface(y),y}, finish={x:end.x-4,y:end.y};
  const clearance=7+(hash(worker.script)%17)*.60;
  const boxes=end.obstacles.filter(box=>box.script!==worker.script && box.left<finish.x && box.right>start.x)
    .map(box=>({left:box.left-6,right:box.right+6,top:box.top-clearance,bottom:box.bottom+clearance}));
  link=sample(passage(start,finish,boxes,end.depth));
  links.set(worker.script,link);
  return link;
}

export function entryAmount(entry,now) {
  if (!entry) return 0;
  return (1-unit((now-entry.at)/entry.duration))**3;
}

export function orbitPoint(route,t,offset=0) {
  const {link,gate}=route;
  if (!link) {
    // Invisible destinations leave a short, distinct wake along the local
    // outward normal. They never collect at a fictitious aggregate seed.
    const dist=t*145;
    const slope=(gate.surface(route.y+2)-gate.surface(route.y-2))*.25;
    return [route.x+dist,route.y-slope*dist*.79];
  }
  const {xy,count,length}=link;
  const u=unit(t)*count, i=Math.min(count-1,Math.floor(u))*2;
  const f=u-i/2, travel=t*length;
  const aperture=unit(1-travel/54);
  const shift=(route.arrival || 0)*t*t;
  const x=mix(xy[i],xy[i+2],f)+(route.x-xy[0])*aperture*aperture+shift*(route.end.entry?.dx ?? 0);
  const y=mix(xy[i+1],xy[i+3],f)+offset*Math.sin(Math.PI*t)+shift*(route.end.entry?.dy ?? 0);
  return [Math.max(gate.surface(y)+Math.min(2,travel*.16),x),y];
}

export function outletVisibility(route,t) {
  if (route.end.visible!==false) return 1;
  return 1-ease(unit((t-.11)/.24));
}
