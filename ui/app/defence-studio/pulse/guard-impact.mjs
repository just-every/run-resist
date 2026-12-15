import {bearingOf} from '../data/signals.mjs';
import {AXIS} from './field.mjs';
import {loadEclipse, sampleEclipse} from './guard-eclipse-packets.mjs';

// A short packet is one mechanical impulse. Its onset and contact belong to
// an actual blocked request. More arrivals compress the same patch of material.
const lifetime = 1.55;
const interval = .42;
export const firstY = -32;
export const spacing = 4;
export const samples = 143;

export function guardY(bearing, small) {
  return AXIS + (bearing / Math.PI - 1) * (small ? 106 : 128);
}

function packets(routes, reflected, time, small, variant) {
  const eclipse = variant === 'eclipse';
  const tracks = new Map();
  for (const event of reflected) {
    const age = time - event.at;
    if (!(age >= 0 && age < lifetime) || event.blocked === false) continue;
    let track = tracks.get(event.script);
    if (!track) {
      // Zoom limits the drawn routes, but the guard still takes hits across
      // the estate. Every simulation request carries its real catalogue seed.
      let y = routes.get(event.script)?.y;
      if (!Number.isFinite(y)) {
        if (!event.seed) continue;
        y = guardY(bearingOf(event.seed), small);
      }
      track = {y, intervals: new Map()};
      tracks.set(event.script, track);
    }
    const intervalId = Math.floor(event.at / interval);
    let packet = track.intervals.get(intervalId);
    if (!packet) {
      packet = {y: track.y, first: event.at, last: event.at, count: 0, rising: 0, releasing: Infinity};
      track.intervals.set(intervalId, packet);
    }
    packet.first = Math.min(packet.first, event.at);
    packet.last = Math.max(packet.last, event.at);
    if (eclipse) loadEclipse(packet, age, lifetime);
    else packet.count++;
  }
  const result = [];
  for (const track of tracks.values()) for (const [bin, packet] of track.intervals) {
    if (eclipse) {
      result.push(sampleEclipse(packet, time, bin * interval, lifetime));
      continue;
    }
    const age = time - packet.first;
    const release = time - packet.last;
    const strength = 1 - .52 * Math.exp(-(packet.count - 1) / 28);
    const fade = Math.max(0, 1 - age / lifetime);
    result.push({y: packet.y, age, strength, wave: strength * fade * fade,
      pressure: strength * Math.exp(-release * 8) * Math.min(1, (lifetime - release) * 8)});
  }
  // The same events may arrive through a clipped route view or a replay
  // query. Sum their float-sized deformations in a fixed spatial order.
  if (eclipse) result.sort((a, b) => a.y - b.y || b.age - a.age);
  return result;
}

function bell(u) {
  if (Math.abs(u) >= 1) return 0;
  const p = 1 - u * u;
  return p * p;
}

// Three constitutive responses to the same incident. The veil transmits a
// tension wave, the prism hinges on panel joints, and atmospheric compression
// travels as a broad pressure front on a much stiffer planetary limb.
function aurora(hit, y, bend, heat, i, displacement) {
  const gap = Math.abs(y - hit.y);
  const crest = hit.age * 96;
  const contact = hit.pressure * bell(gap / 61);
  const wake = hit.wave * bell((gap - crest) / (33 + hit.age * 6));
  const recoil = hit.wave * bell((gap - crest + 33) / 30);
  bend[i] += displacement * (contact * 18 + wake * 6 - recoil * 4.5);
  heat[i] += hit.pressure * bell(gap / 32) + wake * .32;
}

function hinge(hit, y) {
  const gap = Math.abs(y - hit.y);
  return hit.pressure * Math.max(0, 1 - gap / 45) * 15
    + hit.wave * bell((gap - hit.age * 110) / 26) * 2.5;
}

function prism(hit, y, bend, heat, i, displacement) {
  const row = Math.floor((y - 4) / 24) * 24 + 4;
  const a = hinge(hit, row);
  bend[i] += displacement * (a + (hinge(hit, row + 24) - a) * ((y - row) / 24));
  const gap = Math.abs(y - hit.y);
  heat[i] += hit.pressure * bell(gap / 30) + hit.wave * bell((gap - hit.age * 110) / 24) * .21;
}

function eclipse(hit, y, bend, heat, i, displacement) {
  const gap = Math.abs(y - hit.y);
  const pressure = hit.pressure * bell(gap / 85);
  const front = hit.wave * bell((gap - hit.age * 118) / 41);
  bend[i] += displacement * (pressure * 12 + front * 3.8);
  heat[i] += hit.pressure * bell(gap / 35) + front * .17;
}

const deformations = {aurora, prism, eclipse};

export function impactPackets(routes, reflected, time, off, scope, small, variant) {
  let impacts = [];
  if (!off && scope === 'sim') impacts = packets(routes, reflected, time, small, variant);
  if (!off && scope === 'lamp') {
    for (const {worker, y} of routes.values()) {
      const impact = worker.signal?.impact;
      if (impact > 0) impacts.push({y, age: 0, wave: 0, strength: 0, pressure: impact});
    }
  }
  return impacts;
}

export function response(impacts, variant, first = 0, last = samples - 1) {
  const bend = new Float32Array(samples), heat = new Float32Array(samples);
  const deform = deformations[variant];
  const attack = variant === 'prism' ? 58 : 44;
  for (const hit of impacts) {
    // A collision can light the edge immediately. The patch takes a short
    // interval to accelerate, keeping the contacting position continuous.
    const displacement = variant !== 'eclipse' && hit.strength > 0 ? -Math.expm1(-hit.age * attack) : 1;
    const radius = Math.max(90, hit.age * 118 + 58);
    const start = Math.max(first, Math.floor((hit.y - radius - firstY) / spacing));
    const end = Math.min(last, Math.ceil((hit.y + radius - firstY) / spacing));
    for (let i = start; i <= end; i++) deform(hit, i * spacing + firstY, bend, heat, i, displacement);
  }
  for (let i = first; i <= last; i++) {
    bend[i] = 30 * Math.tanh(bend[i] / 30);
    heat[i] = Math.tanh(heat[i]);
  }
  if (last - first < samples - 1) return {bend, heat};
  // Show the strongest separated wave fronts. All impulses, including weaker
  // neighbours in the same area, are already in the deformation field.
  const waves = [];
  for (const hit of impacts.sort((a, b) => b.wave - a.wave)) {
    if (hit.wave < .007 || waves.length >= 9) break;
    if (!waves.some(p => Math.abs(p.y - hit.y) < 20 && Math.abs(p.age - hit.age) < .22)) waves.push(hit);
  }
  const contacts = [];
  for (const hit of impacts.sort((a, b) => b.pressure - a.pressure)) {
    if (hit.pressure < .006 || contacts.length >= 5) break;
    if (!contacts.some(p => Math.abs(p.y - hit.y) < 25)) contacts.push(hit);
  }
  return {bend, heat, waves, contacts};
}

export function sample(values, y) {
  const u = Math.max(0, Math.min(samples - 1.001, (y - firstY) / spacing));
  const i = Math.floor(u);
  return values[i] + (values[i + 1] - values[i]) * (u - i);
}
