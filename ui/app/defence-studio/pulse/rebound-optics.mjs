let flare;
export function bloom(ctx, point, radius, alpha) {
  if (!flare) {
    flare = document.createElement('canvas');
    flare.width = flare.height = 36;
    const light = flare.getContext('2d');
    const gradient = light.createRadialGradient(18,18,0,18,18,18);
    gradient.addColorStop(0,'#fff0e8');
    gradient.addColorStop(.14,'#ffd1c7dd');
    gradient.addColorStop(.32,'#ff7b8d9b');
    gradient.addColorStop(.61,'#ff496838');
    gradient.addColorStop(1,'#ff345c00');
    light.fillStyle = gradient;
    light.fillRect(0,0,36,36);
  }
  ctx.globalAlpha = alpha;
  ctx.drawImage(flare, point[0]-radius, point[1]-radius, radius*2, radius*2);
}

// The tail comes to a point. Its shoulders and tip carry the light, so cohorts
// spread into independent, directional strokes instead of depositing a surface.
export function streak(ctx, tail, shoulder, head, width) {
  const dx = head[0] - tail[0], dy = head[1] - tail[1];
  const scale = width / (Math.hypot(dx, dy) || 1);
  const nx = -dy * scale, ny = dx * scale;
  ctx.beginPath();
  ctx.moveTo(tail[0], tail[1]);
  ctx.lineTo(shoulder[0] + nx, shoulder[1] + ny);
  ctx.lineTo(head[0], head[1]);
  ctx.lineTo(shoulder[0] - nx, shoulder[1] - ny);
  ctx.closePath();
  ctx.fill();
}

// The magnetic and orbital wakes taper along a continuous curved centreline.
export function filament(ctx, tail, mid, head, width) {
  const dx = head[0] - tail[0], dy = head[1] - tail[1];
  const scale = width * 2 / (Math.hypot(dx, dy) || 1);
  const cx = 2 * mid[0] - (tail[0] + head[0]) * .5;
  const cy = 2 * mid[1] - (tail[1] + head[1]) * .5;
  ctx.beginPath();
  ctx.moveTo(tail[0], tail[1]);
  ctx.quadraticCurveTo(cx - dy * scale, cy + dx * scale, head[0], head[1]);
  ctx.quadraticCurveTo(cx + dy * scale, cy - dx * scale, tail[0], tail[1]);
  ctx.fill();
}

export function chevron(ctx, back, head, radius) {
  const dx = head[0] - back[0], dy = head[1] - back[1];
  const scale = radius / (Math.hypot(dx, dy) || 1);
  const ux = dx * scale, uy = dy * scale;
  // The same open chevron seen on ingress now faces the reflected velocity.
  const x = head[0] - 2 * ux, y = head[1] - 2 * uy;
  ctx.beginPath();
  ctx.moveTo(x - uy, y + ux);
  ctx.lineTo(head[0], head[1]);
  ctx.lineTo(x + uy, y - ux);
  ctx.lineTo(x + ux * .91, y + uy * .91);
  ctx.closePath();
  ctx.fill();
}
