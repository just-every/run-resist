// Three narrow mouths open into the same inclined orbital disk. The two
// Hermite spans meet the disk's actual position AND velocity, so individual
// requests can be followed continuously through the confluence.
import {steps} from './silk-geometry.mjs';

export const mouths = [
  {x: 32, y: -180, shoulder: .145, bend: -92, slope: 2100, tint: ['#30368e','#5351c1','#7975eb','#b5aeff']},
  {x: 55, y: -29, shoulder: .160, bend: -105, slope: -920, tint: ['#194887','#2a69b7','#438ee6','#96d0ff']},
  {x: 30, y: 152, shoulder: .171, bend: -2, slope: -1790, tint: ['#3c287d','#5940ab','#8061db','#caadff']},
];
export const sourceTints = mouths.map(mouth => mouth.tint);

function disk(t,sheet,v,phase,rimWeight) {
  const q=1-t, a=-2.94+sheet*.27+v*.26;
  const turn=a+t*(7.65+sheet*.23);
  const radius=(.79+sheet*.13+v*.17)*(1-t**2.3)**.80;
  const cos=Math.cos(turn), sin=Math.sin(turn);
  // The outbound limb cuts across the backside before escaping to its seed.
  const x=t**2.8+.435*radius*(cos-Math.cos(a));
  const breadth=(sin*150-cos*61)*radius+(v*24+(sheet-1)*11+Math.sin(phase)*1.8)*q;
  // A pitched opening between the near and far limbs. Stretch the inner
  // turns along the disk's two axes; the outer silhouette stays continuous.
  if(rimWeight===0) return [x,breadth,cos*radius,v*19*q];
  const dx=x-.43, dy=breadth+dx*171+14;
  const bend=Math.exp(-((dx/.29)**2+(dy/82)**2))*Math.sin(Math.PI*t);
  const lens=.63*bend*rimWeight;
  const rim=59*bend*rimWeight*Math.tanh((t-.34)*12);
  return [x+dx*lens,breadth*(1+lens)+rim,cos*radius,v*16*q];
}

function hermite(a,b,da,db,u,span) {
  const v=1-u;
  return (1+2*u)*v*v*a+u*u*(3-2*u)*b+span*u*v*(v*da-u*db);
}

export function orbitalGeometry(sheet,orbit,v,phase,rimWeight) {
  const mouth=mouths[sheet], neck=.095, join=.235;
  const points=new Float32Array((steps+1)*4);
  const landing=disk(join,orbit,v,phase,rimWeight);
  const before=disk(join-.0001,orbit,v,phase,rimWeight), after=disk(join+.0001,orbit,v,phase,rimWeight);
  const slope=after.map((n,i)=>(n-before[i])/.0002);
  const start=[0,mouth.y,0,mouth.x];
  const shoulder=[mouth.shoulder,mouth.bend+v*(14+sheet*3),.33*v,5*v];
  const entrySlope=[1.52,[50,-80,145][sheet],0,0];
  const shoulderSlope=[1.62,mouth.slope,0,0];
  for(let j=0;j<=steps;j++) {
    const t=j/steps, k=j*4;
    if(t>=join) {
      points.set(disk(t,orbit,v,phase,rimWeight),k);
      continue;
    }
    const first=t<neck, span=first ? neck : join-neck;
    const u=(first ? t : t-neck)/span;
    for(let i=0;i<4;i++) points[k+i]=first
      ? hermite(start[i],shoulder[i],entrySlope[i],shoulderSlope[i],u,span)
      : hermite(shoulder[i],landing[i],shoulderSlope[i],slope[i],u,span);
  }
  return points;
}
