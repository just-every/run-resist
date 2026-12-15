import {AXIS, grain, H, hash, TAU, unit, W} from '../../../defence-studio/pulse/field.mjs';
import {orbitLink, orbitPoint} from '../../../defence-studio/pulse/outlet-orbit.mjs';
import {incomingPath, orbitalShape} from './ingress.mjs';

const blockInk = {inks: ['#b63854', '#de4c65', '#f87681'], light: '#ffd1c5'};

export function routeReadings(model, addresses, mouths) {
  const workers = new Set(model.workers.map(worker => worker.script));
  const located = model.slots.filter(slot => slot.code !== 'ZZ');
  const featured = (located.length ? located : model.slots).slice(0, 2);
  const sources = model.slots.map(slot => ({...slot, ...mouths.get(slot.code),
    featured: featured.indexOf(slot) + 1, count: 0, pairs: new Map()}));
  const byCountry = new Map(sources.map(source => [source.code, source]));
  const suppress = model.originState === 'unavailable' || model.originState === 'loading';
  if (!suppress) for (const {country, script, count, blocked, knownBlocked} of model.rows) {
    const source = byCountry.get(country);
    if (!source || !workers.has(script) || !Number.isFinite(count) || count <= 0) continue;
    source.count += count;
    const pair = source.pairs.get(script) ?? {attributed: 0, unknown: 0, blocks: 0};
    const known = Number.isFinite(blocked);
    const blocks = Math.min(count, Math.max(0, known ? blocked : Number.isFinite(knownBlocked) ? knownBlocked : 0));
    pair.blocks += blocks;
    if (model.measured && !known) pair.unknown += count - blocks;
    else pair.attributed += count - blocks;
    source.pairs.set(script, pair);
  }
  const routes = [];
  let total = 0, blocks = 0, unknown = 0;
  for (const source of sources) {
    for (const [script, pair] of source.pairs) {
      const end = addresses.get(script);
      const y = 181 + 150 * hash(script) / 2 ** 32;
      const route = {source, worker: {script}, key: script, y, end};
      if (pair.attributed) routes.push({...route, count: pair.attributed});
      if (pair.unknown) routes.push({...route, count: pair.unknown, unknown: true});
      if (pair.blocks) routes.push({...route, count: pair.blocks, blocked: true});
      total += pair.attributed + pair.blocks + pair.unknown;
      blocks += pair.blocks;
      unknown += pair.unknown;
    }
  }
  return {sources, routes, total, blocks, unknown};
}

export function fieldReadings(readings) {
  const routes = [], offPage = new Map(), loads = new Map();
  const bandWidth = readings.sources.length > 50 ? 36 : 16;
  for (const route of readings.routes) {
    const {source, end, y, count, blocked, unknown} = route;
    loads.set(y, (loads.get(y) ?? 0) + count);
    if (end?.visible) {
      routes.push(route);
      continue;
    }
    // Off-page streams still reach the same part of the edge. Pool them by
    // inlet, outcome and latitude to bound the number of exterior filaments.
    // A pool has no Worker endpoint and preserves every contributing count.
    const band = Math.floor(y / bandWidth);
    const id = source.code + ':' + band + ':' + (blocked ? 'blocks' : unknown ? 'unknown' : 'requests');
    const pool = offPage.get(id) ?? {source, blocked, unknown, key: 'edge/' + band, count: 0, latitudeSum: 0};
    pool.count += count;
    pool.latitudeSum += y * count;
    offPage.set(id, pool);
  }
  for (const pool of offPage.values()) routes.push({...pool, y: pool.latitudeSum / pool.count});
  // One static load reading per contact position. Its smooth optical response
  // shows the concentration of the aggregate; it does not imply an incident.
  const aggregateLoad = [...loads].map(([y, count]) => ({y, pressure:
    Math.min(.48, .62 * Math.sqrt(count / readings.total)) * level(count)}));
  return {...readings, routes, aggregateLoad};
}

export function level(count) {
  return unit(Math.log1p(count) / 6.25);
}

function outlet(route, path, v) {
  for (let j = 1; j <= route.link.count; j++) path.lineTo(...orbitPoint(route, j / route.link.count, v));
}

export function weaveRoutes(readings, gate, compact) {
  const {routes, total} = readings;
  const threads = [];
  const links = new Map();
  const sourceThreads = new Set();
  let drifting = 0, animated = 0;
  for (const route of routes.toSorted((a, b) => b.count - a.count)) {
    const {source} = route;
    route.gate = gate;
    route.x = gate.surface(route.y);
    if (!route.blocked && !route.unknown && route.end?.visible) {
      route.link = orbitLink(route);
      let branch = links.get(route.worker.script);
      if (!branch && route.link) {
        const path = new Path2D();
        path.moveTo(route.x, route.y);
        outlet(route, path, 0);
        branch = {path, count: 0};
        links.set(route.worker.script, branch);
      }
      if (branch) branch.count += route.count;
    }
    const strength = level(route.count);
    const share = route.count / total;
    const random = grain(hash(source.code + '/' + route.key + (route.blocked ? '/blocks' : route.unknown ? '/unknown' : '')));
    const weight = Math.sqrt(share) * strength;
    // Large aggregates add texture at a bounded cost. Each route or exterior
    // pool contributes a thread even when its share of the window is small.
    const scarcity = unit(route.count / 8) ** .67;
    const lanes = 1 + Math.floor((routes.length <= 3 ? 86 : 70) * share * (.31 + .69 * strength) * scarcity);
    const continuations = 1 + Math.floor(7 * Math.sqrt(share));
    for (let lane = 0; lane < lanes; lane++) {
      const v = 2 * random() - 1;
      const orbit = random() < .52 ? source.orbit : Math.floor(random() * 3);
      const phase = random() * TAU, rimWeight = unit((v+.41)*2.6);
      const shape = orbitalShape(orbit, v, phase, rimWeight);
      const exits = route.link && lane < continuations;
      const lead = sourceThreads.has(source.code) ? null : {};
      if (lead) sourceThreads.add(source.code);
      const pathAt = (breath, highlight) => {
        const path = incomingPath(route, shape, breath, compact, highlight);
        if (exits) outlet(route, path, (source.orbit - 1) * 2.1 + v * 3.8);
        return path;
      };
      const path = pathAt(0, lead);
      const {inks, light} = route.blocked ? blockInk : source.ink;
      const ink = inks[Math.floor(random() * inks.length)];
      const focus = route.blocked ? 1.06 : route.link ? 1 : .75;
      const alpha = focus * (.15 + .40 * strength) * (.71 + random() * .29);
      const width = (.59 + strength * .53 + weight * .70) * (.72 + random() * .57);
      const receivesLight = lane === 0 || random() < .44;
      const shimmer = receivesLight && animated < 90;
      if (shimmer) animated++;
      const breathe = !route.blocked && shimmer && drifting < 17 && (lane === 0 || lane % 12 === 0);
      if (breathe) drifting++;
      threads.push({path, pathAt: breathe ? pathAt : null, exterior: !exits, alpha, width, ink, light, shimmer, lead,
        code: source.code,
        phase: random() * 181, speed: 113 + random() * 41, spacing: 91 - 40 * strength + random() * 129});
    }
  }
  return {threads, links};
}

export function labelInlet(button, source) {
  button.style.setProperty('--inlet-x', source.mouth.x / W * 100 + '%');
  button.style.setProperty('--inlet-y', (AXIS + source.mouth.y) / H * 100 + '%');
  button.style.setProperty('--inlet-light', source.ink.light);
}
