// Separate the two arms into overlapping volumes. Each cut retains its original
// fault and emission contours, with transparent ends so neighboring folds slip
// past each other without exposing the rectangular source.
const spacing = 134;
const span = 2 * spacing;

function cut(source, x, y, width, height, bounds) {
  const sx = source.width / bounds.width, sy = source.height / bounds.height;
  const w = Math.ceil(width*sx), h = Math.ceil(height*sy);
  const image = new OffscreenCanvas(w,h);
  const ctx = image.getContext('2d');
  ctx.drawImage(source,(x-bounds.x)*sx,(y-bounds.y)*sy,width*sx,height*sy,0,0,w,h);
  const ends = ctx.createLinearGradient(0,0,w,0);
  for (let i = 0; i <= 16; i++) {
    const weight = Math.sin(i*Math.PI/16)**2;
    ends.addColorStop(i/16,'rgba(255,255,255,'+weight+')');
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = ends;
  ctx.fillRect(0,0,w,h);
  return image;
}

export function dustVolumes(body, rim, bounds, crown, shoal) {
  const volumes = [];
  for (const south of [false,true]) {
    for (let x = south ? 58 : -28; x <= 940; x += spacing) {
      const y = south ? shoal(x) : crown(x);
      const height = 326;
      const left = x-span/2, top = y-height/2;
      const slope = south ? -.19 : -.31;
      const phase = x/(south ? 106 : 126)+(south ? 2.14 : -.58);
      volumes.push({x,y,slope,phase,south,height,
        body:cut(body,left,top,span,height,bounds),rim:cut(rim,left,top,span,height,bounds)});
    }
  }
  return volumes;
}

const layers = [
  {image:'body', phase:0, travel:19, ripple:4, lift:8, bob:2, roll:.078, twist:.03, stretch:.08, glow:.14, lightPhase:0},
  {image:'rim', phase:.83, travel:36, ripple:11, lift:15, bob:6, roll:.19, twist:.07, stretch:.14, glow:.18, lightPhase:-.52},
];

export function rollDust(ctx, volumes, angle) {
  for (const layer of layers) {
    for (const bank of volumes) {
      const {x,y,slope,phase,south,height} = bank;
      // The spiral arms face one another. Roll material through their inclined
      // cross sections: a lit edge widens as it turns to face us, disappears
      // into its own dust on the far side, and uncovers a slower layer below.
      const sign = south ? -1 : 1;
      const turn = angle+phase+layer.phase;
      const across = Math.sin(turn), depth = Math.cos(turn);
      const curl = Math.sin(2*angle-phase*.83);
      const drift = layer.travel*across + layer.ripple*curl;
      const lift = layer.lift*depth + layer.bob*Math.cos(2*angle+phase);
      const twist = sign*(layer.roll*across + layer.twist*curl);
      const stretch = 1+layer.stretch*depth;
      ctx.save();
      ctx.translate(x+drift,y+slope*drift+sign*lift);
      ctx.rotate(twist);
      ctx.scale(1/stretch,stretch);
      ctx.globalAlpha = 1-layer.glow + layer.glow*Math.cos(turn+layer.lightPhase);
      ctx.drawImage(bank[layer.image],-span/2,-height/2,span,height);
      ctx.restore();
    }
  }
}
