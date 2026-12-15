import { circle, ring } from './marks.mjs';
import { TAU } from './estate.mjs';
import { drawReceipts } from './receipts.mjs';

const ORBITS = [
  { size: 1.43, tilt: 1.16, roll: 0.13 },
  { size: 1.37, tilt: 0.96, roll: -0.77 },
  { size: 1.32, tilt: 0.98, roll: 1.03 },
];
function orbitalPoint(lane, angle) {
  const { size, tilt, roll } = ORBITS[lane];
  const x = Math.cos(angle) * size,
    y = Math.sin(angle) * Math.cos(tilt) * size;
  return [
    x * Math.cos(roll) - y * Math.sin(roll),
    x * Math.sin(roll) + y * Math.cos(roll),
    Math.sin(angle) * Math.sin(tilt) * size,
  ];
}
const paths = ORBITS.map((_, lane) => Array.from({ length: 161 }, (_, i) => orbitalPoint(lane, (TAU * i) / 160)));
function trace(ctx, points, front, lane) {
  ctx.beginPath();
  let connected = false;
  for (const p of points) {
    if (p.z >= 0 !== front) {
      connected = false;
      continue;
    }
    if (connected) ctx.lineTo(p.x, p.y);
    else ctx.moveTo(p.x, p.y);
    connected = true;
  }
  ctx.lineWidth = front ? 0.71 : 0.62;
  ctx.strokeStyle = front ? 'rgba(47,103,220,.32)' : 'rgba(49,95,203,.35)';
  ctx.setLineDash(lane === 2 ? [1, 3.2] : []);
  ctx.stroke();
  ctx.setLineDash([]);
}
// One continuous register mark for the measured window. Its angular length
// encodes this worker's invocation count. The changing light follows the
// observer's motion and does not represent a sequence of individual events.
function trafficStroke(camera, ctx, m) {
  const span = 0.005 + 0.059 * Math.asinh(m.traffic / 28);
  const start = m.orbitAngle - span;
  const first = camera.project(...orbitalPoint(m.lane, start));
  const last = camera.project(...orbitalPoint(m.lane, m.orbitAngle));
  const ink = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
  for (const t of [0, 0.5, 1]) {
    const sheen = 0.5 + 0.5 * Math.cos(camera.lightPhase + t * 3.2 + m.orbitAngle);
    ink.addColorStop(t, 'rgba(25,111,237,' + (0.18 + 0.36 * sheen + 0.2 * t) + ')');
  }
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < 9; i++) {
    const q = camera.project(...orbitalPoint(m.lane, start + (span * i) / 9));
    ctx.lineTo(q.x, q.y);
  }
  ctx.lineTo(last.x, last.y);
  ctx.lineWidth = 0.58 + 0.8 * Math.min(1, m.traffic / 900);
  ctx.strokeStyle = ink;
  ctx.stroke();
}
function signalPin(ctx, p, kind) {
  const color = kind === 'repair' ? '#179985' : '#e67c36';
  ring(ctx, p.x, p.y, 7.5, kind === 'repair' ? '#21998248' : '#ff904655', 0.8);
  ring(ctx, p.x, p.y, 4.5, '#fff9ed', 1.5);
  circle(ctx, p.x, p.y, 3.5, color);
}
export function drawTraces(back, front, camera, members, signals, selected, hover, layers) {
  const pick = [];
  for (const ctx of [back, front]) ctx.clearRect(0, 0, camera.width, camera.height);
  if (!members.length) return pick;
  for (let i = 0; layers.orbits && i < paths.length; i++) {
    const path = paths[i].map((p) => camera.project(...p));
    trace(back, path, false, i);
    trace(front, path, true, i);
  }
  for (const m of members) {
    const p = camera.project(...orbitalPoint(m.lane, m.orbitAngle));
    const ctx = p.z < 0 ? back : front;
    const important = m.script === selected || m.script === hover;
    const measured = m.traffic > 0;
    if (layers.orbits && layers.signals && measured) trafficStroke(camera, ctx, m);
    const title = Number.isFinite(m.traffic)
      ? m.script + ' · ' + m.traffic.toLocaleString() + ' requests in measured window'
      : m.script;
    const weight = important ? 3 : measured ? 1.15 + 1.35 * m.load : 0.67;
    if (layers.orbits) circle(ctx, p.x, p.y, weight, important ? '#0e519f' : measured ? '#315cd6' : '#7898e58c');
    if (layers.orbits && (important || (m.issue && members.length < 12)))
      ring(ctx, p.x, p.y, weight + 2.5, m.issue ? '#cc802e' : '#3463d5', 0.8);
    if (layers.signals && m.holds > 0) signalPin(ctx, p, 'action');
    // Zero or absent traffic has no signal mark. Each visible event pin is at
    // the coordinate of a retained receipt, including during a recorded scrub.
    if (layers.orbits && (p.z >= 0 || p.x < camera.cx - camera.radius || p.x > camera.cx + camera.radius))
      pick.push({ ...p, script: m.script, r: weight + 3, title });
    const s = camera.project(...m.position);
    m.screen = s;
    if (layers.signals)
      drawReceipts(front, camera, m, signals.get(m.script), members.length === 1, orbitalPoint, pick);
    if (s.z > -0.1 || important || members.length === 1) {
      const marker = important ? 3.1 : measured ? 1.6 : 0.84;
      circle(front, s.x, s.y, marker, important ? '#fff' : measured ? '#b6e8ffed' : '#d4e5ff9e');
      if (measured || important) ring(front, s.x, s.y, marker + 1.9, important ? '#59c4ff' : '#b4e4ff96', 0.7);
      pick.push({ ...s, script: m.script, r: important ? 12 : measured ? 6.5 : 3.5, title });
    }
  }
  return pick;
}
