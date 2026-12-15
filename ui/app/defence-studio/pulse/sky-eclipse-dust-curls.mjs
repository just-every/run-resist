// Density cuts through small rotating pockets of gas. Twist the coordinates
// of a ragged cloud front around its core; there is no drawn spiral path.
const pockets = [
  [99, 111, 62, .51, -.34, 1, .68, .06],
  [262, 47, 75, .66, -.55, 1, 1.16, .37],
  [413, 3, 46, .48, -.31, 2, 4.65, .23],
  [577, 449, 72, .68, -.56, 1, 4.23, .86],
];
const bell = x => Math.exp(-x*x);

function cloudCut(fractal, seed, plum) {
  const size = 125;
  const image = new OffscreenCanvas(size,size);
  const ctx = image.getContext('2d');
  const field = ctx.createImageData(size,size), pixels = field.data;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i+.5)*2/size-1, v = (j+.5)*2/size-1;
      const rr = u*u+v*v;
      if (rr >= 1) continue;
      const wake = fractal(2.8*u+seed,2.4*v+37);
      const turn = (2.35+.47*Math.sin(seed)+.80*wake)*Math.exp(-2.3*rr);
      const a = u*Math.cos(turn)-v*Math.sin(turn);
      const b = u*Math.sin(turn)+v*Math.cos(turn);
      const back = fractal(1.9*a+seed,2.7*b-13);
      const grain = fractal(6.5*a+2*back+7,9.5*b+back+seed);
      const distance = b+.34*a-.11+.63*back+.19*grain;
      const rim = bell((distance+.145+.028*grain)/.055);
      const edge = bell((distance-.18-.02*grain)/.083);
      const filaments = bell((distance+.30)/.15)*bell((back+.38*grain+.12)/.095);
      const fold = bell(distance/.13);
      const taper = (1-rr)**1.85;
      const gaps = Math.max(0,.52+.94*wake+1.02*grain);
      const light = taper*((rim+.46*edge+.71*filaments)*gaps +
        .34*bell((distance+.20)/.24)*Math.max(0,.4+back));
      const shadow = taper*fold*(.39+.37*back);
      const alpha = Math.min(1,light+shadow);
      const value = light/Math.max(.001,alpha);
      const k = 4*(j*size+i);
      pixels[k] = 8+value*(137+41*plum);
      pixels[k+1] = 12+value*(154-24*plum);
      pixels[k+2] = 24+value*(195-15*plum);
      pixels[k+3] = alpha*255;
    }
  }
  ctx.putImageData(field,0,0);
  return image;
}

export function formDustCurls(fractal) {
  return pockets.map(([x,y,radius,inclination,tilt,turns,phase,plum],i) => ({
    x,y,radius,inclination,tilt,turns,phase,plate:cloudCut(fractal,i*31+12,plum),
  }));
}

export function rollDustCurls(ctx, curls, angle) {
  for (const {x,y,radius,inclination,tilt,turns,phase,plate} of curls) {
    const turn = angle*turns+phase;
    const dx = 17*Math.sin(angle+phase);
    ctx.save();
    ctx.translate(x+dx,y+tilt*dx+7*Math.cos(angle+phase));
    ctx.rotate(tilt);
    ctx.scale(1.10,inclination);
    ctx.rotate(turn);
    ctx.globalAlpha = .69+.14*Math.cos(turn-.4);
    ctx.drawImage(plate,-radius,-radius,2*radius,2*radius);
    ctx.restore();
  }
}
