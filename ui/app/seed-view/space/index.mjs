import { estates, eventSignals } from './estate.mjs';
import { createPigment } from './pigment.mjs';
import { camera } from './projection.mjs';
import { makeRenderer } from './raster.mjs';
import { drawTraces } from './traces.mjs';
import { labelLayer } from './labels.mjs';
import { bindGestures } from './gestures.mjs';
import './space.css';

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const newCanvas = () => document.createElement('canvas');
const DEFAULT_LAYERS = { labels: true, orbits: true, signals: true };

export function mountSpace(container, { onSelect = () => {}, onHover = () => {} } = {}) {
  const viewport = document.createElement('div');
  viewport.className = 'rs-plot';
  viewport.setAttribute(
    'aria-description',
    'Drag or use the arrow keys to turn the estate. Each surface mark represents an enrolled worker. Longer blue orbital marks indicate more requests in the measured window. Coverage diamonds show recorded release changes and matches.',
  );
  viewport.setAttribute('role', 'group');
  viewport.setAttribute('aria-label', 'Three-dimensional enrolled worker estate');
  const back = newCanvas(),
    front = newCanvas(),
    labelPlane = document.createElement('div');
  let surface = newCanvas(),
    renderer = null;
  labelPlane.className = 'rs-plot-labels';
  viewport.append(back, surface, front, labelPlane);
  container.append(viewport);
  const background = back.getContext('2d'),
    foreground = front.getContext('2d');
  const clean = new AbortController(),
    opts = { signal: clean.signal };
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const touch = window.matchMedia('(pointer: coarse)');
  let width = 0,
    height = 0,
    ratio = 1,
    compact = false,
    visible = true,
    disposed = false,
    raf = 0,
    lastTime = 0;
  let members = [],
    signals = new Map(),
    selected = null,
    hover = null,
    layers = DEFAULT_LAYERS,
    motion = true;
  let lastShape = null,
    lastFrame = null,
    pendingShape = true,
    geometry = { values: new Float32Array(), ranges: [] };
  let angle = 0,
    pitch = 0,
    scale = 1,
    wantAngle = 0,
    wantPitch = 0,
    wantScale = 1,
    leanX = 0,
    leanY = 0;
  let picks = [],
    needsPaint = true,
    idleTimer = 0,
    orbitClock = 0,
    orbitTime = 0;
  const labels = labelLayer(labelPlane, onSelect, setHover);

  function setHover(name) {
    if (hover === name) return;
    hover = name;
    onHover(name);
    schedule();
  }
  function schedule(paint = false) {
    clearTimeout(idleTimer);
    idleTimer = 0;
    needsPaint ||= paint;
    if (!raf && !disposed && visible && !document.hidden && width > 0 && height > 0)
      raf = requestAnimationFrame(frame);
  }
  function size() {
    const rect = viewport.getBoundingClientRect();
    const nextWidth = Math.round(rect.width),
      nextHeight = Math.round(rect.height);
    const nextCompact = nextWidth < 475;
    const dpr = clamp(window.devicePixelRatio || 1, 1, renderer?.kind === 'raster' ? 1.25 : 1.85);
    if (width === nextWidth && height === nextHeight && dpr === ratio) return;
    if (nextCompact !== compact) pendingShape = true;
    width = nextWidth;
    height = nextHeight;
    ratio = dpr;
    compact = nextCompact;
    for (const canvas of [back, surface, front]) {
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
    }
    background.setTransform(ratio, 0, 0, ratio, 0, 0);
    foreground.setTransform(ratio, 0, 0, ratio, 0, 0);
    schedule(true);
  }
  function useRaster() {
    renderer?.dispose();
    const replacement = newCanvas();
    replacement.width = surface.width;
    replacement.height = surface.height;
    surface.replaceWith(replacement);
    surface = replacement;
    renderer = makeRenderer(surface, true);
    renderer.upload(geometry);
    viewport.dataset.renderer = renderer.kind;
    size();
    schedule(true);
  }
  function frame(time) {
    raf = 0;
    if (disposed || !visible || document.hidden) return;
    if (!renderer) {
      try {
        renderer = makeRenderer(surface);
      } catch {
        useRaster();
      }
      viewport.dataset.renderer = renderer.kind;
      surface.addEventListener(
        'webglcontextlost',
        (e) => {
          e.preventDefault();
          useRaster();
        },
        opts,
      );
      size();
    }
    if (pendingShape) {
      geometry = createPigment(members, compact);
      renderer.upload(geometry);
      pendingShape = false;
      needsPaint = true;
    }
    const targetAngle = wantAngle + leanX,
      targetPitch = wantPitch + leanY;
    const animating = motion && !preference.matches && renderer.kind !== 'raster';
    const blend = animating ? 1 - Math.exp(-Math.min(50, Math.max(12, time - lastTime)) / 43) : 1;
    const unsettled =
      Math.abs(angle - targetAngle) + Math.abs(pitch - targetPitch) + Math.abs(scale - wantScale) > 0.0008;
    if (unsettled) {
      angle += (targetAngle - angle) * blend;
      pitch += (targetPitch - pitch) * blend;
      scale += (wantScale - scale) * blend;
      needsPaint = true;
    }
    lastTime = time;
    const resting = animating && members.length > 0 && !gestures.dragging() && !hover;
    if (resting && orbitTime) orbitClock += Math.min(400, time - orbitTime);
    orbitTime = resting ? time : 0;
    // Motion changes the actual viewing angle. With the camera at rest the
    // timer advances slowly, giving a quiet sense of depth without a 60 Hz loop.
    const orbitYaw = Math.sin(orbitClock * 0.00021) * 0.088;
    const orbitPitch = Math.sin(orbitClock * 0.00014) * 0.047;
    const view = camera(width, height, angle + orbitYaw, pitch + orbitPitch, scale, compact);
    view.lightPhase = orbitClock * 0.0009;
    if (needsPaint) {
      for (const t of geometry.ranges) t.depth = view.depth(t.x, t.y, t.z);
      geometry.ranges.sort((a, b) => a.depth - b.depth);
      renderer.draw(view, geometry, ratio);
      needsPaint = false;
    }
    picks = drawTraces(background, foreground, view, members, signals, selected, hover, layers);
    labels(foreground, view, layers.labels ? members : [], selected, hover, compact);
    if (unsettled && animating) schedule();
    else if (resting)
      idleTimer = setTimeout(() => schedule(true), Math.max(renderer.idleInterval, compact ? 180 : 0));
  }
  function hit(p, tolerance = 0) {
    let winner = null,
      best = Infinity;
    for (const target of picks) {
      const distance = Math.hypot(p.x - target.x, p.y - target.y);
      if (distance <= target.r + tolerance && (distance < best || (target.title && distance === best))) {
        best = distance;
        winner = target;
      }
    }
    return winner;
  }
  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    wantScale = clamp(wantScale * factor, 0.61, 2.6);
    schedule();
  }
  function reset() {
    wantAngle = wantPitch = leanX = leanY = orbitClock = orbitTime = 0;
    wantScale = 1;
    schedule(true);
  }
  const gestures = bindGestures(
    viewport,
    {
      hit,
      onSelect,
      setHover,
      zoom,
      reset,
      schedule,
      rotate(dx, dy) {
        wantAngle += dx;
        wantPitch = clamp(wantPitch + dy, -1.35, 1.35);
        schedule();
      },
      lean(dx, dy) {
        if ((dx || dy) && (!motion || preference.matches || renderer?.kind !== 'webgl2')) return;
        leanX = dx;
        leanY = dy;
        schedule();
      },
    },
    opts,
  );
  const resized = new ResizeObserver(size);
  resized.observe(viewport);
  function visibility() {
    if (!visible || document.hidden) {
      cancelAnimationFrame(raf);
      clearTimeout(idleTimer);
      idleTimer = 0;
      raf = 0;
      orbitTime = 0;
    } else schedule(true);
  }
  const intersection = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    visibility();
  });
  intersection.observe(viewport);
  document.addEventListener('visibilitychange', visibility, opts);
  preference.addEventListener('change', () => schedule(true), opts);
  size();
  return {
    update({ seeds = [], events = [], selected: choice = null, at, motion: active = true, layers: shown = {} } = {}) {
      const nextSignals = eventSignals(events, at),
        next = estates(seeds, at, nextSignals);
      const shape = next
        .map((m) => [m.script, m.seed.seed, m.lane, Math.round(m.load * 16), !!m.holds].join('/'))
        .join('|');
      const stamp = JSON.stringify([
        shape,
        choice,
        active,
        shown,
        [...nextSignals].map(([k, v]) => [k, ...Object.values(v).map((e) => e.id)]),
        next.map((m) => [m.holds, m.issue, m.seed.mode, m.seed.ready?.enforce, m.traffic]),
      ]);
      if (lastFrame === stamp) return;
      if (shape !== lastShape) {
        pendingShape = true;
        lastShape = shape;
      } else if (!pendingShape)
        next.forEach((m, i) => {
          m.position = members[i].position;
        });
      members = next;
      signals = nextSignals;
      selected = choice;
      motion = active;
      layers = { ...DEFAULT_LAYERS, ...shown };
      if (!active || preference.matches) leanX = leanY = 0;
      if (!lastFrame && active && !preference.matches && !touch.matches) {
        angle = -0.08;
        pitch = 0.028;
      }
      lastFrame = stamp;
      schedule();
    },
    zoom,
    reset,
    dispose() {
      disposed = true;
      clean.abort();
      clearTimeout(idleTimer);
      cancelAnimationFrame(raf);
      resized.disconnect();
      intersection.disconnect();
      renderer?.dispose();
      viewport.remove();
      members = [];
      geometry = { values: new Float32Array(), ranges: [] };
      picks = [];
    },
  };
}
