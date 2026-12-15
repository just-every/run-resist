// Coordinates are baked once per filament. The live projection adds measured
// load, the estate's flow clock and the position of this seed's gate contact.
import {mix} from './field.mjs';

export const steps = 42;
const heights = [204,170,182], sweeps = [-160,-113,83], crests = [.33,.43,.51];

function aurora(t, q, sheet, v, phase, p, i) {
  const warp = Math.sin(t*6.8 - .65 + sheet*1.65);
  const twist = 8.5*t + sheet*1.7 + v*2.5 + warp*.23;
  const cloth = (Math.sin(twist) + v*.63) * heights[sheet] * (.74 + .26*warp);
  const ridge = sweeps[sheet]*Math.exp(-(((t-crests[sheet])/.25)**2));
  const center = ridge + (sheet===1 ? -1 : 1)*(92*Math.sin(t*8.6+sheet*1.1)+22*Math.cos(t*14+sheet));
  p[i]=t;
  p[i+1]=(cloth+center+Math.sin(t*12+phase)*2.8)*q**.7;
  p[i+2]=Math.sin(t*8+sheet+v*.8)*q**.65;
  p[i+3]=Math.sin(t*9+sheet)*v*22*q;
}

const prismKnots = [0,.19,.39,.60,.79,1];
const rails = [
  [-207,-195,-77,-77,-7,0],
  [22,18,-105,-105,-30,0],
  [219,165,165,48,48,0],
];
function prism(t,q,sheet,v,phase,p,i) {
  // Banks of filaments refract at common facets; the slightly staggered
  // corners separate the ribbons in perspective as they approach the face.
  const u = t**1.24;
  const s = u + (.042*v + .008*Math.sin(phase))*Math.sin(Math.PI*u);
  let k = 0;
  while(k<4 && s>prismKnots[k+1]) k++;
  const travel=(s-prismKnots[k])/(prismKnots[k+1]-prismKnots[k]);
  const channel=mix(rails[sheet][k],rails[sheet][k+1],travel);
  const swell=(.56+.44*Math.cos((s*2.4+sheet*.35)*Math.PI)**2);
  p[i]=u;
  p[i+1]=channel + v*(68-sheet*4)*q**.60*swell;
  p[i+2]=(.2+.2*v)*q;
  p[i+3]=v*26*q + 3*Math.sin(phase)*q;
}

function eclipse(t,q,sheet,v,phase,p,i) {
  // The near and far sides of the tilted disk pass in front of one another.
  // Shrinking orbital radius picks up the streams and carries them to the limb.
  const a=-2.94+sheet*.27+v*.26;
  const turn=a+t*(7.65+sheet*.23);
  const radial=(.79+sheet*.13+v*.17)*(1-t**2.3)**.80;
  const orbitX=Math.cos(turn), orbitY=Math.sin(turn);
  p[i]=t**2.8 + .435*radial*(orbitX-Math.cos(a));
  p[i+1]=(orbitY*150-orbitX*61)*radial + (v*24+(sheet-1)*11+Math.sin(phase)*1.3)*q;
  p[i+2]=orbitX*radial;
  p[i+3]=v*19*q;
}

const shapes = {aurora,prism,eclipse};
export function geometry(variant,sheet,v,phase) {
  const points=new Float32Array((steps+1)*4);
  const form=shapes[variant];
  for(let j=0;j<=steps;j++) {
    const t=j/steps;
    form(t,1-t,sheet,v,phase,points,j*4);
  }
  return points;
}

const cool = {
  aurora: [
    ['#174cf0','#2767ff','#4189ff','#91c9ff'],
    ['#1265c6','#128ddc','#26c9f1','#8de9ff'],
    ['#2422bd','#3446ef','#536dff','#a0a6ff'],
  ],
  prism: [
    ['#066cba','#0d9cda','#15c8e6','#8ef5ff'],
    ['#153dc2','#2465fa','#428fff','#a7ccff'],
    ['#2630bb','#4a59ec','#588eff','#96cbff'],
  ],
  eclipse: [
    ['#3324a3','#4c3ad3','#6954f6','#a398ff'],
    ['#1b31a1','#344ac7','#526af2','#9daaff'],
    ['#1442a6','#2062cf','#3384ed','#75c2ff'],
  ],
};
const warm = {
  blocked: ['#ed2859','#fb356a','#ff5180','#ff9bac'],
  leaked: ['#c0891a','#df9d28','#f5b43a','#ffd270'],
};

export function ink(variant,outcome,sheet,ordinal) {
  const colors=outcome==='benign' ? cool[variant][sheet] : warm[outcome];
  return {ink:colors[ordinal%11===0 ? 3 : ordinal%3],glint:colors[3]};
}
