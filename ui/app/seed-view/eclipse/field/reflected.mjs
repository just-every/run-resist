import {grain, hash, H, mix, TAU, unit} from '../../../defence-studio/pulse/field.mjs';
import {waveArc} from '../../../defence-studio/pulse/guard-material.mjs';
import {sample} from '../../../defence-studio/pulse/rebound-flight.mjs';
import {bloom, filament} from '../../../defence-studio/pulse/rebound-optics.mjs';

export function exteriorOf(gate) {
  const path = new Path2D();
  path.moveTo(-12, -12);
  for (let y = -12; y <= H + 12; y += 2) path.lineTo(gate.surface(y), y);
  path.lineTo(-12, H + 12);
  path.closePath();
  return path;
}

export function reflectionAtlas({routes, blocks}, gate) {
  const rays = [], junctions = new Map();
  for (const route of routes) {
    if (!route.blocked) continue;
    const {x, y, count, source: {code}} = route;
    const density = unit(Math.log1p(count) / 5);
    const random = grain(hash('reflected/' + code + '/' + route.key));
    const span = 1 + Math.min(5, Math.floor(72 * count / blocks));
    for (let i = 0; i < span; i++) {
      const side = (i + hash(code)) % 2 === 0 ? -1 : 1;
      const grain = random(), energy = random();
      const travel = 102 + 116 * density + 76 * grain;
      // Continuous optical arcs follow the loaded limb and then turn away
      // into the exterior. This uses neither receipt times nor a flight clock.
      const ray = {code, x, y, travel, energy, variant: 'eclipse',
        orbit: side * travel * (.50 + .43 * grain),
        lift: travel * (.125 + .16 * energy), phase: random(), density};
      ray.path = new Path2D();
      ray.path.moveTo(x, y);
      for (let j = 1; j <= 18; j++) ray.path.lineTo(...sample(ray, gate, j/18));
      ray.end = sample(ray, gate, 1);
      rays.push(ray);
    }
    const patch = junctions.get(y) ?? {x, y, count: 0, sources: new Map(), phase: random()};
    patch.count += count;
    patch.sources.set(code, (patch.sources.get(code) ?? 0) + count);
    junctions.set(y, patch);
  }
  rays.sort((a, b) => b.density - a.density);
  return {rays, junctions: [...junctions.values()].sort((a, b) => b.count - a.count)};
}

export function paintReflections(ctx, scene, time = null) {
  const {gate, exterior, rays, junctions, preview} = scene;
  if (!rays.length) return;
  ctx.save();
  ctx.clip(exterior);
  ctx.globalCompositeOperation = 'screen';
  ctx.lineCap = 'round';
  for (const [i, ray] of rays.entries()) {
    const {code, x, y, end, density, phase} = ray;
    const gain = preview === null || preview === code ? 1 : .68;
    if (time === null) {
      const color = ctx.createLinearGradient(x, y, ...end);
      color.addColorStop(0, '#ffb6a9dc');
      color.addColorStop(.20, '#f76679b8');
      color.addColorStop(.63, '#ed4a6d73');
      color.addColorStop(1, '#ec4c6e00');
      ctx.globalAlpha = gain * (.21 + .49 * density);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1 + 1.24 * density;
      ctx.stroke(ray.path);
      continue;
    }
    if (i > 64 && preview !== code) continue;
    const t = (time * (.43 + .09 * ray.energy) + phase) % 1;
    const age = t * (1.30 - .30 * t);
    const start = Math.max(0, age - (.11 + density * .14));
    const fade = Math.sin(Math.PI * age) ** .71;
    const head = sample(ray, gate, age);
    const tail = sample(ray, gate, start);
    const middle = sample(ray, gate, mix(start, age, .54));
    ctx.fillStyle = ray.energy > .5 ? '#ff93a3' : '#f56b80';
    ctx.globalAlpha = gain * fade * (.33 + .42 * density);
    filament(ctx, tail, middle, head, .84 + 1.36 * density);
    bloom(ctx, head, 3.5 + density * 5.6, gain * fade * (.31 + density * .44));
  }
  for (const [i, {x, y, count, phase, sources}] of junctions.entries()) {
    const share = (sources.get(preview) ?? 0) / count;
    if (time !== null && i > 20 && share === 0) continue;
    const gain = preview === null ? 1 : .68 + .32 * share;
    const density = unit(Math.log1p(count) / 5);
    const glow = time === null ? .59 : .58 + .21 * Math.cos(TAU * (time * .51 + phase));
    bloom(ctx, [x - 1.5, y], 7.5 + 20 * density, gain * glow * (.44 + .53 * density));
    if (time === null) continue;
    for (const offset of [0, .5]) {
      const age = (time * .46 + phase + offset) % 1;
      const radius = 6 + age * (32 + 72 * density);
      const opacity = Math.sin(Math.PI * age) ** 1.4 * (.14 + .56 * density);
      ctx.globalAlpha = gain * opacity;
      waveArc(ctx, gate, {y}, radius, .46, 0, 1.58, 4.70, '#ef769d', 1.2 + density * 1.3);
    }
  }
  ctx.restore();
}
