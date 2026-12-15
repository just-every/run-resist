export function spectrum(ctx, stops) {
  const gradient = ctx.createLinearGradient(0, 0, 0, 500);
  for (const [fraction, color] of stops) gradient.addColorStop(fraction, color);
  return gradient;
}

export function stroke(ctx, path, ink, width) {
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

export function contour(surface, depth = 0, from = -16, to = 516, stride = 7) {
  const path = new Path2D();
  path.moveTo(surface(from, depth), from);
  for (let y = from + stride; y < to; y += stride) path.lineTo(surface(y, depth), y);
  path.lineTo(surface(to, depth), to);
  return path;
}

export function sheet(ctx, front, back, ink, stride = 7) {
  ctx.beginPath();
  ctx.moveTo(front(-24), -24);
  for (let y = -24 + stride; y < 524; y += stride) ctx.lineTo(front(y), y);
  ctx.lineTo(front(524), 524);
  ctx.lineTo(back(524), 524);
  for (let y = 524 - stride; y > -24; y -= stride) ctx.lineTo(back(y), y);
  ctx.lineTo(back(-24), -24);
  ctx.closePath();
  ctx.fillStyle = ink;
  ctx.fill();
}

export function blush(ctx, gate, span) {
  const {surface, charge} = gate;
  // Draw only loaded sections of the actual contact edge.
  for (let y = -4; y < 506; y += 5) {
    const heat = charge(y + 2.5);
    if (heat < .045) continue;
    ctx.beginPath();
    ctx.moveTo(surface(y), y);
    ctx.lineTo(surface(y + 5), y + 5);
    ctx.strokeStyle = 'rgba(255,121,152,' + heat * .85 + ')';
    ctx.lineWidth = span * (.55 + heat);
    ctx.stroke();
  }
}

// Project a circular wave onto the curved material. Its narrow axis passes
// through the front contact, while its long axis follows the local tangent.
export function waveArc(ctx, gate, hit, radius, aspect, depth, start, end, ink, width) {
  ctx.beginPath();
  const offset = gate.surface(hit.y, depth) - gate.restSurface(hit.y, depth);
  for (let i = 0; i <= 48; i++) {
    const angle = start + (end - start) * i / 48;
    const y = hit.y + radius * Math.sin(angle);
    const x = gate.restSurface(y, depth) + offset + radius * aspect * Math.cos(angle);
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.stroke();
}

// Light from compression only. Size and intensity recede with the measured
// contact; the material has no pilot light in a gap between requests.
export function corona(ctx, gate, width, height) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const hit of gate.contacts) {
    const power = Math.sqrt(hit.pressure);
    ctx.save();
    ctx.translate(gate.surface(hit.y), hit.y);
    ctx.scale(width * (.52 + power * .48), height * (.52 + power * .48));
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, 'rgba(255,232,235,' + power + ')');
    light.addColorStop(.085, 'rgba(255,199,219,' + power * .98 + ')');
    light.addColorStop(.23, 'rgba(255,89,148,' + power * .84 + ')');
    light.addColorStop(.52, 'rgba(242,56,127,' + power * .34 + ')');
    light.addColorStop(.79, 'rgba(201,57,152,' + power * .13 + ')');
    light.addColorStop(1, 'rgba(174,42,149,0)');
    ctx.fillStyle = light;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  ctx.restore();
}
