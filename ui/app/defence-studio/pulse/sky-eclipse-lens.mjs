export function drawGrazingStar(ctx, star, x, y, sx, sy, gate) {
  const {sprite, radius} = star;
  const py = y / sy;
  const active = gate?.scope === 'sim' && !gate.off;
  const heat = active ? gate.charge(py) : 0;
  const gap = heat > 0 ? gate.surface(py) - x/sx : 0;
  // Approach and leave the transparent exterior skirt continuously. Sources
  // behind the material or out beyond its atmosphere keep their normal PSF.
  const depth = Math.max(0, 1 - Math.abs(gap-30)/70);
  const response = heat * depth * Math.min(1,Math.max(0,(gap-4)/12));
  if (response <= .002) {
    ctx.drawImage(sprite,x-radius,y-radius);
    return;
  }

  // Project the local tangent into device space before stretching the point
  // spread. A phone's strongly anisotropic world projection rotates it too.
  const tx = (gate.surface(py+2) - gate.surface(py-2)) * .25 * sx;
  const length = Math.hypot(tx,sy);
  const ax = tx / length, ay = sy / length;
  const aperture = star.scale;
  const shift = 3.4 * aperture * response;
  ctx.save();
  ctx.translate(x + ay*shift, y - ax*shift);
  ctx.transform(ax,ay,-ay,ax,0,0);
  const brightness = ctx.globalAlpha;
  const shear = 1 + 2.6*response;
  // Blue and violet take slightly different paths through the compressed
  // film. Keep the original photosphere between its narrow dispersed images.
  const split = response * 2.8 * aperture;
  ctx.globalAlpha = brightness * response * .70;
  ctx.drawImage(star.violet, -radius*shear-split*.65, -radius+split, sprite.width*shear, sprite.height);
  ctx.globalAlpha = brightness * response * .83;
  ctx.drawImage(star.ice, -radius*shear+split*.65, -radius-split, sprite.width*shear, sprite.height);
  ctx.globalAlpha = brightness;
  ctx.scale(1+.80*response,1-.16*response);
  // Preserve the star's fixed diffraction orientation at the zero-heat limit.
  ctx.transform(ax,-ay,ay,ax,0,0);
  ctx.drawImage(sprite,-radius,-radius);
  ctx.restore();
}

export function spectralImages(sprite) {
  function tint(color) {
    const image = new OffscreenCanvas(sprite.width,sprite.height);
    const artist = image.getContext('2d');
    artist.drawImage(sprite,0,0);
    artist.globalCompositeOperation = 'source-in';
    artist.fillStyle = color;
    artist.fillRect(0,0,image.width,image.height);
    return image;
  }
  return {violet:tint('#b4a6ff'),ice:tint('#abf2ff')};
}
