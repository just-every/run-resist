import {AXIS, H, unit, W} from '../../../defence-studio/pulse/field.mjs';
import {createGuard} from '../../../defence-studio/pulse/guard.mjs';
import {glow} from '../../../defence-studio/pulse/membrane.mjs';
import {seedClearance} from '../../../defence-studio/pulse/outlet-wire.mjs';
import {paintEclipse, shimmerEclipse} from '../../../defence-studio/pulse/sky-eclipse.mjs';
import {level, weaveRoutes} from './routes.mjs';
import {exteriorOf, paintReflections, reflectionAtlas} from './reflected.mjs';

function prominence(code, preview) {
  return preview === null ? 1 : code === preview ? 1.4 : .65;
}

function drawInlets(ctx, {sources, total, small, preview}) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const aspect = small ? 2.3 : 1;
  const crowding = 1 - .38 * unit((sources.length - 24) / 80);
  for (const {code, count, ink, mouth} of sources) {
    if (!count) continue;
    const rank = .56 * level(count) + .44 * Math.sqrt(count / total);
    const selected = code === preview;
    const scale = crowding + .34 * rank + (selected ? .30 : 0);
    const {x, y: dy} = mouth, y = AXIS + dy;
    const color = alpha => 'rgba(' + ink.rgb + ',' + alpha + ')';
    ctx.globalAlpha = unit((.58 + .41 * rank) * prominence(code, preview));
    glow(ctx, x, y, (9 + 12 * rank) * scale * aspect, (5 + 6 * rank) * scale, [
      [0, color(.78)], [.24, color(.36)], [.51, color(.10)], [1, color(0)],
    ]);
    glow(ctx, x, y, (7 + 8 * rank) * scale * aspect, 1.25 + .37 * rank, [
      [0, '#f5edff'], [.24, color(.83)], [1, color(0)],
    ]);
    glow(ctx, x, y, 1.25 * aspect, (3.2 + 2.4 * rank) * scale, [
      [0, '#fff8ff'], [.29, ink.light], [1, color(0)],
    ]);
    glow(ctx, x, y, 2.55 * scale * aspect, 2.55 * scale, [[0, '#fffaff'], [.34, '#fff8ff'], [1, color(0)]]);
    const radius = (4.5 + 1.8 * rank) * scale;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * aspect, radius, 0, .35, 2.72);
    ctx.moveTo(x + Math.cos(3.56) * radius * aspect, y + Math.sin(3.56) * radius);
    ctx.ellipse(x, y, radius * aspect, radius, 0, 3.56, 5.89);
    ctx.strokeStyle = ink.light;
    ctx.lineWidth = small ? 1.1 : .68;
    ctx.globalAlpha = unit((.37 + .18 * rank) * prominence(code, preview) * crowding);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFabric(ctx, scene) {
  const {threads, links, clearance, preview} = scene;
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (clearance) ctx.clip(clearance, 'evenodd');
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const {path, count} of links.values()) {
    ctx.strokeStyle = '#789ccc';
    ctx.globalAlpha = (.25 + level(count) * .27) * (preview === null ? 1 : .72);
    ctx.lineWidth = .82 + level(count) * 1.32;
    ctx.stroke(path);
  }
  ctx.globalCompositeOperation = 'screen';
  for (const exterior of [true, false]) {
    ctx.save();
    if (exterior) ctx.clip(scene.exterior);
    for (const thread of threads) {
      if (thread.exterior !== exterior) continue;
      const {path, alpha, width, ink, light, code} = thread;
      const gain = prominence(code, preview), selected = preview === code;
      ctx.strokeStyle = selected ? light : ink;
      ctx.lineWidth = selected ? width * 1.14 : width;
      ctx.globalAlpha = unit(alpha * gain);
      ctx.stroke(path);
      if (width > 1.14 || selected) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = width * (selected ? 5.6 : 4.2);
        ctx.globalAlpha = alpha * gain * (selected ? .24 : .10);
        ctx.stroke(path);
      }
      if (thread.lead) {
        const {path, from, end} = thread.lead;
        const sheen = ctx.createLinearGradient(...from, ...end);
        sheen.addColorStop(0, light + 'dc');
        sheen.addColorStop(.46, light + '68');
        sheen.addColorStop(1, light + '00');
        ctx.strokeStyle = sheen;
        ctx.lineWidth = .90 + width * .46;
        ctx.globalAlpha = unit((.40 + alpha * .51) * gain);
        ctx.stroke(path);
      }
    }
    ctx.restore();
  }
  ctx.restore();
  paintReflections(ctx, scene);
  drawInlets(ctx, scene);
}

function drawCurrent(ctx, scene, time) {
  const {currents, previewLead, clearance, preview} = scene;
  const threads = previewLead ? [...currents, previewLead] : currents;
  ctx.save();
  if (clearance) ctx.clip(clearance, 'evenodd');
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'screen';
  // Dash offsets animate an optical texture along the measured channels.
  // Dash positions and spacing encode neither events nor elapsed transit time.
  for (const exterior of [true, false]) {
    ctx.save();
    if (exterior) ctx.clip(scene.exterior);
    for (const thread of threads) {
      const {pathAt, alpha, width, ink, light, phase, speed, spacing, code} = thread;
      if (thread.exterior !== exterior) continue;
      const gain = prominence(code, preview);
      const tide = Math.sin(time * (1.11 + .003 * speed) + phase);
      const path = pathAt ? pathAt(tide * 7.8) : thread.path;
      ctx.lineDashOffset = phase - time * speed * 1.75 + 12 * tide;
      ctx.setLineDash([15 + 6 * width, spacing]);
      ctx.strokeStyle = ink;
      ctx.globalAlpha = alpha * gain * (.54 + .22 * tide);
      ctx.lineWidth = width * (2.12 + .26 * tide);
      ctx.stroke(path);
      ctx.setLineDash([3.5 + width * 2.6, spacing + 11.5 + width * 3.4]);
      ctx.strokeStyle = light;
      ctx.globalAlpha = Math.min(.95, alpha * gain * (1.44 + .35 * tide));
      ctx.lineWidth = Math.max(1.08, width);
      ctx.stroke(path);
    }
    ctx.restore();
  }
  ctx.restore();
  paintReflections(ctx, scene, time);
}

export function eclipseArtwork(plate, canvas) {
  const raster = document.createElement('canvas');
  const base = plate.getContext('2d', {alpha: false});
  const sky = canvas.getContext('2d');
  const fabric = raster.getContext('2d');
  let small = false, scene, preview = null;
  return {
    fit(w, h, compact) {
      small = compact;
      for (const ctx of [base, sky, fabric]) {
        ctx.canvas.width = w;
        ctx.canvas.height = h;
        ctx.setTransform(w/W, 0, 0, h/H, 0, 0);
      }
      paintEclipse(base, small);
    },
    prepare(readings, obstacles) {
      const gate = createGuard({variant: 'eclipse', scope: 'aggregate', time: 0, small,
        aggregateLoad: readings.aggregateLoad});
      const clearance = obstacles?.length ? seedClearance(obstacles, performance.now()) : null;
      const weave = weaveRoutes(readings, gate, small);
      const reflection = reflectionAtlas(readings, gate);
      if (!readings.sources.some(source => source.code === preview && source.count)) preview = null;
      const currents = weave.threads.filter(thread => thread.shimmer);
      const extraLeads = new Map(weave.threads.filter(thread => thread.lead && !thread.shimmer)
        .map(thread => [thread.code, thread]));
      scene = {...weave, ...reflection, gate, clearance, small, preview, sources: readings.sources,
        total: readings.total, currents, extraLeads, previewLead: extraLeads.get(preview), exterior: exteriorOf(gate)};
      drawFabric(fabric, scene);
    },
    preview(code) {
      if (!scene) return false;
      const next = scene.sources.some(source => source.code === code && source.count) ? code : null;
      if (next === preview) return false;
      preview = scene.preview = next;
      scene.previewLead = scene.extraLeads.get(next);
      drawFabric(fabric, scene);
      return true;
    },
    paint(time) {
      if (!scene) return;
      const {gate} = scene;
      gate.time = time;
      sky.clearRect(0, 0, W, H);
      shimmerEclipse(sky, time, small, gate);
      sky.drawImage(raster, 0, 0, W, H);
      drawCurrent(sky, scene, time);
      gate.draw(sky);
    },
    dispose() {
      scene = null;
      for (const layer of [plate, canvas, raster]) layer.width = layer.height = 1;
    },
  };
}
