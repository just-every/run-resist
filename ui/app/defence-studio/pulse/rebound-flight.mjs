// Sample a reflected ray in the local normal/tangent frame. The final segment
// of the projected incoming fibre supplies both incidence and arrival speed.
import {unit} from './field.mjs';

function grain(id) {
  let n = Math.imul(id ^ id >>> 16, 0x21f0aaad);
  n = Math.imul(n ^ n >>> 15, 0x735a2d97);
  return ((n ^ n >>> 15) >>> 0) / 4294967296;
}

export function launch(mark, gate) {
  if (mark.route.collision) return mark.route.collision(mark);
  const {route, fiber} = mark;
  const path = fiber.path, end = path.length - 2;
  const dx = path[end] - path[end - 2], dy = path[end + 1] - path[end - 1];
  const slope = (gate.surface(route.y + 1) - gate.surface(route.y - 1)) * .5;
  return scatter(mark, route.x, slope, dx, dy);
}

export function scatter({r, route, fiber}, x, slope, dx, dy) {
  const inv = 1 / Math.hypot(1, slope);
  const tangent = dx * slope + dy, normal = dx - dy * slope;
  const roughness = grain(r.id + 137), energy = grain(r.id + 11357);
  const spin = grain(r.id + 5879), chip = grain(r.id + 8581);
  // Rough facets scatter a specular bounce without bunching at an angle limit.
  const incidence = Math.atan2(tangent, Math.abs(normal));
  const facet = 2 * roughness - 1;
  const angle = facet * 1.46 + .56 * incidence * (1 - facet * facet);
  const nx = Math.cos(angle), ty = Math.sin(angle);
  const speed = Math.hypot(dx, dy) * (fiber.path.length / 2 - 1) / (r.at - r.enter);
  const travel = (123 + .30 * Math.min(550, speed)) * (.76 + .71 * energy) * (r.exit - r.at);
  const vx = travel * (-nx + ty * slope) * inv;
  const vy = travel * (nx * slope + ty) * inv;
  // Which side a fragment peels towards belongs to its grain. A small
  // movement of the live surface must never flip a whole orbit over.
  const side = roughness >= .5 ? 1 : -1;
  return {
    variant: route.variant, x, y: route.y, vx, vy, travel,
    noise: r.noise, energy, spin, chip, side,
    curl: (spin * 2 - 1) * travel * .67,
    fracture: .24 + .28 * chip,
    orbit: vy * .21 + side * travel * (.20 + .81 * Math.abs(facet) + .24 * spin) * inv,
    // Eccentric orbits leave almost radially while grazing rays run along the limb.
    lift: travel * (.09 + .71 * (1 - facet * facet) ** 2)
  };
}

export function sample(f, gate, t) {
  const {variant, travel} = f;
  if (t <= 0) return [Math.min(f.x, gate.surface(f.y)), f.y];

  // Ejecta lose speed after impact; even the last ember keeps moving.
  t *= 1.43 - .43 * t;
  if (variant === 'eclipse') {
    // Tangential momentum carries an ember along the actual atmospheric limb.
    // Escape speed grows as the orbit gives way to free flight.
    const along = f.orbit * t * (1.29 - .29 * t);
    const y = f.y + along;
    const gap = f.lift * t + travel * (.41 + .65 * f.energy) * t * t;
    // The orbit straightens as it leaves the resting limb. Later impacts
    // on the guard have no pull on a detached particle.
    const limb = gate.restSurface ?? gate.surface;
    const reach = Math.max(25, Math.min(169, Math.abs((f.orbit > 0 ? 514 : -14) - f.y)));
    const latitude = f.y + reach * Math.tanh(along / reach);
    const x = limb(latitude) + (f.x - limb(f.y)) * (1 - t) * (1 - t) - gap;
    return [Math.min(x, gate.surface(y) - f.lift * .45 * t), y];
  }

  let x, y;
  if (variant === 'prism') {
    const after = Math.max(0, t - f.fracture * (1.43 - .43 * f.fracture));
    x = f.x + f.vx * t - travel * (.10 + .28 * f.spin) * after;
    y = f.y + f.vy * t + f.curl * .75 * after;
  } else {
    const drift = t * (1.18 - .18 * t);
    x = f.x + f.vx * drift - travel * (.09 + .18 * f.noise) * t * t;
    y = f.y + f.vy * drift + f.curl * t * t * (2.6 - 1.6 * t)
      + travel * (.06 + .22 * f.noise) * t * t * t;
  }
  // A convex gate or a neighbouring charge can bulge into the ballistic ray.
  // Even a grazing ray continues to separate from that part of the surface.
  return [Math.min(x, gate.surface(y) - travel * .22 * t), y];
}

export function rebound(mark, gate, t) {
  return sample(launch(mark, gate), gate, unit(t));
}
