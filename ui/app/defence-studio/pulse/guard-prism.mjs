import {blush, corona, contour, sheet, spectrum, stroke} from './guard-material.mjs';

const silhouette = [[-32,813],[92,770],[196,740],[271,697],[347,686],[532,612]];
export function prismProfile(y) {
  let i = 1;
  while (i < silhouette.length - 1 && y > silhouette[i][0]) i++;
  const [ay, ax] = silhouette[i - 1], [by, bx] = silhouette[i];
  return [ax + (bx - ax) * (y - ay) / (by - ay), 79, 0];
}

// Flat faces share vertices. One short diagonal turns each pane into a bevel;
// the second optical plane sits behind the etched front edge.
const unitHex = [[0,-1],[1,-.5],[1,.5],[0,1],[-1,.5],[-1,-.5]];
const glass = ['#757ec852','#6264bc58','#797acb49','#7087d35b','#5962aa48','#9d9fe655'];
function cellHeat(gate, y, d) {
  let energy = gate.charge(y) * Math.exp(-d / 36) * .87;
  for (const hit of gate.waves) {
    const gap = Math.abs(Math.hypot(y - hit.y, d) - hit.age * 114);
    if (gap < 28) energy = Math.max(energy, hit.wave * (1 - gap / 28));
  }
  return Math.min(1, energy * 2.05);
}

export function drawPrism(ctx, gate) {
  const {surface, small} = gate;
  const slab = spectrum(ctx, [[0,'#5465c85c'],[.3,'#8094cb5c'],[.64,'#676aab4a'],[1,'#a2a3d169']]);
  sheet(ctx, y => surface(y), y => surface(y, 1), slab);
  sheet(ctx, y => surface(y, .79), y => surface(y, 1), '#32396369');
  stroke(ctx, contour(surface, .95), '#a2bcf781', 1.7);
  stroke(ctx, contour(surface, 1), '#ccd3f8a6', 1.1);

  ctx.save();
  sheet(ctx, y => surface(y, .09), y => surface(y, .86), '#8588ce13');
  ctx.clip();
  const rx = small ? 12 : 10.5, ry = small ? 19 : 16;
  const rows = Math.ceil(555 / (ry * 1.5));
  for (let row = -2; row < rows; row++) {
    for (let col = -1; col < 5; col++) {
      const u = (col * 2 + (row & 1)) * rx + 12;
      if (u + rx < 6 || u - rx > 70) continue;
      const y = row * ry * 1.5 + u * .43;
      const verts = unitHex.map(([dx, dy]) => {
        const v = y + dy * ry + dx * rx * .43;
        return [surface(v, (u + dx * rx) / 79), v];
      });
      const hash = Math.abs(row * 7 + col * 17 + row * col);
      const illuminated = cellHeat(gate, y, u);
      ctx.beginPath();
      ctx.moveTo(...verts[5]);
      for (const pt of verts) ctx.lineTo(...pt);
      ctx.fillStyle = glass[hash % glass.length];
      ctx.fill();
      ctx.strokeStyle = '#aab7f19c';
      ctx.lineWidth = small ? 1.24 : .84;
      ctx.stroke();
      if (illuminated > .025) {
        ctx.fillStyle = 'rgba(255,57,119,' + illuminated * .91 + ')';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,213,221,' + Math.min(1, illuminated * 1.5) + ')';
        ctx.lineWidth = .8 + illuminated * 1.7;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(...verts[5]); ctx.lineTo(...verts[0]); ctx.lineTo(...verts[1]);
      ctx.lineTo(surface(y, u / 79) + 2, y + 1); ctx.closePath();
      ctx.fillStyle = illuminated > .26 ? 'rgba(255,210,218,' + illuminated * .75 + ')' : hash % 4 === 0 ? '#e4e9ff35' : '#c2ccff1d';
      ctx.fill();
    }
  }
  ctx.restore();
  const front = contour(surface);
  stroke(ctx, front, '#777dda40', 7);
  stroke(ctx, front, '#c5c6ffed', small ? 2.5 : 1.7);
  stroke(ctx, contour(surface, .085), '#e1ebffd0', small ? 1.9 : 1.18);
  stroke(ctx, contour(surface, .865), '#d1ccffc0', 1.4);
  // Section breaks continue through the polished nose and rear bevel.
  const ends = new Path2D();
  for (let y = -28; y < 536; y += 48) {
    ends.moveTo(surface(y), y); ends.lineTo(surface(y + 4, .09), y + 4);
    ends.moveTo(surface(y + 30,.865), y + 30); ends.lineTo(surface(y + 36,1), y + 36);
  }
  stroke(ctx, ends, '#d8ddffc9', 1.3);
  corona(ctx, gate, 34, 27);
  blush(ctx, gate, small ? 4 : 3.1);
}
