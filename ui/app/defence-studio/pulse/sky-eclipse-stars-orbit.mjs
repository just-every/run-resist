import {grain, H, TAU, unit, W} from './field.mjs';

// Position is in the sky at rest. Depth is inverse distance. The little pair
// at the crown travels together; its separation survives the camera orbit.
const landmarks = [
  [86,159,.60,1,.63], [241,78,1.25,0,1.18], [249,72,.45,3,1.18],
  [460,55,.90,1,.76], [608,109,.60,0,.31], [165,432,.74,1,1.29],
  [413,452,1.05,3,.89], [565,406,.62,0,.47], [830,394,.47,2,.32],
];
// These stars sit close enough to the atmosphere for their point-spread
// functions to resolve the dispersion of a compressed patch of the shield.
const grazing = [
  [661,214,.78,0,.37], [674,393,.76,3,.61], [679,248,.80,1,.27],
  [691,169,.89,1,.52], [745,93,.83,1,.33], [692,357,.77,1,.47],
];

export const tints = ['#dce7ff', '#bfd0ff', '#c5ddf4', '#e9d7c6', '#bab4e4'];

export function starsInView(small) {
  const rng = grain(293871);
  const stars = [];
  function source(x,y,depth,power,color,kind) {
    const phase = TAU*rng();
    const cycle = 3 + Math.floor(7*rng());
    return {x,y,depth,power,color,kind,phase,cycle};
  }
  for (let i=0; i<(small ? 550 : 1150); i++) {
    // Overscan lets nearby sources enter the aperture as the observer moves.
    const x = (rng()*1.28-.14)*W;
    const y = (rng()*1.28-.14)*H;
    const inside = unit((x-685)/245);
    if (rng() < .78*inside) continue;
    const depth = .10 + 1.52*rng()**2;
    const power = .17 + .63*rng()**3 + .11*depth;
    stars.push(source(x,y,depth,power,Math.floor(rng()*tints.length),'point'));
  }
  const glints = grain(32461);
  for (const [rows,kind] of [[landmarks,'beacon'],[grazing,'limb']]) {
    for (const [x,y,power,color,depth] of rows) {
      stars.push({x,y,depth,power,color,kind,phase:TAU*glints(),cycle:3+Math.floor(7*glints())});
    }
  }
  return stars;
}

export function cameraOrbit(angle) {
  // A dolly rounds a tilted ellipse while the view tracks a distant point.
  // Near and remote strata cross in projection, and changing camera distance
  // opens then closes their angular separation across the focal plane.
  const x = 76*Math.sin(angle-.23) + 12*Math.sin(2*angle+.52);
  const y = 38*Math.cos(angle+.38) - 7*Math.sin(2*angle-.35);
  const z = .079*Math.cos(angle-.62) + .024*Math.sin(2*angle+.28);
  const roll = .031*Math.sin(angle+.59) - .010*Math.cos(2*angle);
  return {x,y,z,cos:Math.cos(roll),sin:Math.sin(roll)};
}

export function projectStar(star, orbit, position) {
  const depth = star.depth;
  const scale = 1 / (1 - depth*orbit.z);
  const px = (star.x-345 + orbit.x*(depth-.28))*scale;
  const py = (star.y-235 + orbit.y*(depth-.28))*scale;
  position.x = 345 + px*orbit.cos - py*orbit.sin;
  position.y = 235 + px*orbit.sin + py*orbit.cos;
}
