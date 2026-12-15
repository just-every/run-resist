// Optical depth runs across this strip. Its rows follow the same compressed
// surface as a request, so light stays inside the glass as the edge yields.
const textureWidth = 144, textureHeight = 750, fieldHeight = 500;
let film;

function gaussian(x) {
  return Math.exp(-x * x);
}

function filmTexture() {
  if (film) return film;
  film = document.createElement('canvas');
  film.width = textureWidth;
  film.height = textureHeight;
  const ctx = film.getContext('2d');
  const image = ctx.createImageData(textureWidth, textureHeight);
  for (let row = 0; row < textureHeight; row++) {
    const y = (row + .5) * fieldHeight / textureHeight;
    const latitude = (y - 257) / 257;
    const polar = latitude * latitude;
    const violet = .5 + .5 * Math.sin(y * .011 - .45);
    const tide = Math.sin(y * .016 - .38);
    const fold = .42 + .15 * tide + .07 * Math.sin(y * .042 + .65);
    const flare = .5 + .45 * Math.sin(y * .022 - .73);
    const curl = Math.sin(y * .033 + 1.16 * Math.sin(y * .014));
    for (let column = 0; column < textureWidth; column++) {
      const d = (column + .5) / textureWidth;
      const rim = Math.exp(-d * 13);
      const outer = gaussian((d - .154) / .065);
      const inner = gaussian((d - .71) / .175);
      // Two smoothly varying film thicknesses bend the interference fringes
      // into elongated pools. Their bright edges are the focused caustics.
      const v = d - fold;
      const optical = v * (18 + 5 * Math.sin(y * .014 + d * 4)) + 1.2 * Math.sin(8 * d + y * .014);
      const fringe = .5 + .5 * Math.cos(optical * 2.45);
      const fine = .5 + .5 * Math.cos(optical * 7 + curl * 2 + Math.sin(y * .043 + 13 * d));
      const pool = gaussian(v / .19);
      const caustic = pool * (.20 + .59 * fringe ** 3 + .32 * fine ** 7) * (.68 + .52 * flare);
      const silver = (.22 + .66 * polar) * rim + outer * (.20 + .24 * flare);
      const ice = caustic * (1 - .62 * violet) + .40 * outer;
      const plum = inner * (.29 + .29 * violet) + caustic * (.18 + .8 * violet);
      const edge = gaussian((d - .919) / .032) * (.32 + .4 * polar);
      const i = 4 * (row * textureWidth + column);
      image.data[i] = 29 + 181 * silver + 100 * ice + 143 * plum + 88 * edge;
      image.data[i + 1] = 35 + 181 * silver + 217 * ice + 68 * plum + 86 * edge;
      image.data[i + 2] = 71 + 152 * silver + 166 * ice + 184 * plum + 112 * edge;
      image.data[i + 3] = Math.min(235, 65 + 100 * rim + 95 * outer + 145 * caustic + 80 * plum + 87 * edge);
    }
  }
  ctx.putImageData(image, 0, 0);
  return film;
}

export function refractiveFilm(ctx, gate) {
  const atlas = filmTexture();
  const transform = ctx.getTransform();
  const scaleY = Math.abs(transform.d), scaleX = Math.abs(transform.a);
  const height = Math.round(fieldHeight * scaleY);
  const band = Math.max(1, Math.round(12 * scaleY));
  let front = gate.surface(0), width = gate.surface(0, 1) - front;
  for (let py = 0; py < height; py += band) {
    const pixels = Math.min(band, height - py);
    const farY = (py + pixels) / scaleY;
    const farWidth = gate.surface(farY, 1) - gate.surface(farY);
    // Under compression the near and far laminas can have very different
    // slopes. Subdivide only until their change is under one physical pixel.
    const strips = Math.min(pixels, Math.max(1, Math.ceil(Math.abs(farWidth - width) * scaleX)));
    let row = py;
    for (let i = 1; i <= strips; i++) {
      const nextRow = py + Math.round(i * pixels / strips);
      const y = row / scaleY, end = nextRow / scaleY, h = end - y;
      const far = gate.surface(end), nextWidth = gate.surface(end, 1) - far;
      const span = (width + nextWidth) * .5;
      const left = front + (width - span) * .5;
      const right = far + (nextWidth - span) * .5;
      // Anchor the caustic at mid-depth. The strips meet on a physical
      // pixel at fractional DPR and never introduce alpha-compositing seams.
      ctx.save();
      ctx.transform(1, 0, (right - left) / h, 1, left, y);
      ctx.drawImage(atlas, 0, y * textureHeight / fieldHeight, textureWidth, h * textureHeight / fieldHeight,
        0, 0, span, h);
      ctx.restore();
      row = nextRow;
      front = far;
      width = nextWidth;
    }
  }
}
