import { circle, ring } from './marks.mjs';
function humanName(script) {
  const suffixes = [
    ['-production--site', ' · Site'],
    ['-production--demo', ' · Demo'],
    ['-demo-test--demo', ' · Test'],
  ];
  const suffix = suffixes.find(([key]) => script.endsWith(key));
  const base = suffix ? script.slice(0, -suffix[0].length) : script;
  return (
    base
      .replace(/-rer([0-9a-f]{10,})$/i, (_, digest) => ' · ' + digest.slice(0, 4))
      .replaceAll('--', ' · ')
      .replaceAll('-', ' ')
      .replace(/^./u, (c) => c.toUpperCase()) + (suffix?.[1] ?? '')
  );
}

const SLOTS = [
  [-0.17, 0.65],
  [0.52, 0.16],
  [-0.56, 0.02],
  [0.16, -0.61],
  [0.66, -0.44],
];
function chooseLabels(members, camera, selected, hover, small, previous) {
  const labels = [],
    used = new Set();

  const count = small ? 3 : 5;
  for (const [cx, cy] of small
    ? [
        [-0.16, -0.54],
        [0.49, 0.08],
        [-0.29, 0.57],
      ]
    : SLOTS) {
    if (labels.length >= count) break;
    let winner = null,
      best = -Infinity;
    for (const m of members) {
      if (used.has(m.script)) continue;
      if (m.screen.x < 3 || m.screen.x > camera.width - 3 || m.screen.y < 3 || m.screen.y > camera.height - 3)
        continue;
      const dx = (m.screen.x - camera.cx) / camera.radius,
        dy = (m.screen.y - camera.cy) / camera.radius;
      const distance = Math.hypot(dx - cx, dy - cy);
      const nearest = labels.length
        ? Math.min(...labels.map((o) => Math.hypot(o.screen.x - m.screen.x, o.screen.y - m.screen.y) / camera.radius))
        : 1;
      const score =
        -distance * 2.2 +
        Math.min(nearest, 0.65) * 1.35 +
        Math.min(0.55, m.rank * 0.4) +
        (m.traffic > 0 ? 0.66 : 0) +
        (previous.has(m.script) ? 0.13 : 0) +
        m.screen.z * 0.4 -
        (m.screen.z < -0.1 ? 1.8 : 0);
      if (score > best) {
        winner = m;
        best = score;
      }
    }
    if (winner) {
      labels.push(winner);
      used.add(winner.script);
    }
  }
  for (const script of [selected, hover]) {
    if (!script || labels.some((m) => m.script === script)) continue;
    const m = members.find((m) => m.script === script);
    if (m) labels.splice(Math.max(0, labels.length - (script === hover && selected ? 2 : 1)), 1, m);
  }
  return labels;
}

function place(m, w, height, rects, camera) {
  const x = m.screen.x,
    y = m.screen.y;
  const maxX = Math.max(4, camera.width - w - 4),
    maxY = Math.max(4, camera.height - height - 4);
  const biases = x > camera.cx ? [1, -1] : [-1, 1];
  let best = null,
    min = Infinity;
  for (const dy of [-14, 12, -35, 32, -62, 62, -90, 90])
    for (const side of biases) {
      const left = Math.max(4, Math.min(maxX, x + (side > 0 ? 11 : -w - 11)));
      const top = Math.max(4, Math.min(maxY, Math.max(4, Math.min(maxY, y)) + dy - height * 0.5));
      const rect = { left, top, right: left + w, bottom: top + height };
      if (collides(rect)) continue;
      const d = Math.hypot(left + w / 2 - x, top + height / 2 - y);
      const cost = d + Math.abs(dy) * 0.3 + (side === biases[0] ? 0 : 4);
      if (cost < min) {
        best = rect;
        min = cost;
      }
    }
  if (best) return best;
  // When the user selects an offscreen worker at high zoom, several leaders
  // can converge on the same edge. Search the remaining rows for a free slot.
  for (let top = 4; top <= maxY; top += height + 5) {
    for (const left of [4, maxX, (maxX + 4) / 2]) {
      const rect = { left, top, right: left + w, bottom: top + height };
      if (collides(rect)) continue;
      const distance = Math.hypot(left + w / 2 - x, top + height / 2 - y);
      if (distance < min) {
        min = distance;
        best = rect;
      }
    }
  }
  return best;
  function collides(rect) {
    return rects.some(
      (r) => rect.left < r.right + 5 && rect.right > r.left - 5 && rect.top < r.bottom + 4 && rect.bottom > r.top - 4,
    );
  }
}
export function labelLayer(layer, onSelect, onHover) {
  const buttons = new Map();
  const measurements = new WeakMap();
  function build(m) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rs-plot-label';
    const name = document.createElement('span');
    name.textContent = humanName(m.script);
    button.append(name);
    button.title = m.script;
    button.setAttribute('aria-label', 'Inspect ' + m.script);
    button.addEventListener('click', () => onSelect(m.script));
    button.addEventListener('pointerenter', () => onHover(m.script));
    button.addEventListener('pointerleave', () => onHover(null));
    layer.append(button);
    buttons.set(m.script, button);
    return button;
  }
  return (ctx, camera, members, selected, hover, small) => {
    const labels = chooseLabels(members, camera, selected, hover, small, buttons);
    const keep = new Set(labels.map((m) => m.script));
    for (const [name, button] of buttons)
      if (!keep.has(name)) {
        button.remove();
        buttons.delete(name);
      }
    const rects = [];
    for (const m of labels) {
      const button = buttons.get(m.script) ?? build(m);
      button.classList.toggle('is-current', m.script === selected);
      button.classList.toggle('is-held', m.holds > 0);
      button.classList.toggle('is-ready', m.seed.ready?.enforce === true && m.seed.mode === 'enforce');
      const pressed = String(m.script === selected);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      let measured = measurements.get(button);
      if (!measured || measured.fieldWidth !== camera.width) {
        measured = { width: button.offsetWidth, height: button.offsetHeight, fieldWidth: camera.width };
        measurements.set(button, measured);
      }
      const rect = place(m, measured.width, measured.height, rects, camera);
      if (!rect) {
        button.remove();
        buttons.delete(m.script);
        continue;
      }
      rects.push(rect);
      const x = Math.round(rect.left),
        y = Math.round(rect.top);
      if (measured.x !== x || measured.y !== y) {
        button.style.setProperty('transform', `translate(${x}px,${y}px)`);
        measured.x = x;
        measured.y = y;
      }
      const p = m.screen,
        ex = Math.max(rect.left + 6, Math.min(p.x, rect.right - 6)),
        ey = (rect.top + rect.bottom) / 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ex, ey);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#f8f7f395';
      ctx.stroke();
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = '#4168a9';
      ctx.stroke();
      ring(ctx, p.x, p.y, 4.25, '#effaff', 1.15);
      circle(ctx, p.x, p.y, 2.4, m.holds > 0 ? '#ee8d4f' : '#48beff');
    }
  };
}
