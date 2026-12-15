import { clamp } from '../../orbital/painted-cloud-density.mjs';

export function bindGestures(viewport, { hit, onSelect, setHover, rotate, lean, zoom, reset, schedule }, opts) {
  let pointer = null,
    previousPinch = 0;
  const fingers = new Map();
  function position(e) {
    const rect = viewport.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function pinchDistance() {
    const [a, b] = fingers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
  viewport.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target.closest('button') || e.button !== 0) return;
      const point = position(e);
      fingers.set(e.pointerId, point);
      viewport.setPointerCapture(e.pointerId);
      if (fingers.size === 1) {
        pointer = { id: e.pointerId, start: point, last: point, dragged: false };
        setHover(null);
        lean(0, 0);
      } else if (fingers.size === 2) {
        previousPinch = pinchDistance();
        pointer.dragged = true;
      }
    },
    opts,
  );
  viewport.addEventListener(
    'pointermove',
    (e) => {
      if (e.target.closest('button') && !fingers.has(e.pointerId)) return;
      const p = position(e);
      if (fingers.has(e.pointerId)) {
        fingers.set(e.pointerId, p);
        if (fingers.size >= 2) {
          const distance = pinchDistance();
          if (previousPinch > 0) zoom(distance / previousPinch);
          previousPinch = distance;
          return;
        }
        if (!pointer || pointer.id !== e.pointerId) return;
        const dx = p.x - pointer.last.x,
          dy = p.y - pointer.last.y;
        if (Math.hypot(p.x - pointer.start.x, p.y - pointer.start.y) > 3) pointer.dragged = true;
        if (pointer.dragged) {
          viewport.dataset.dragging = 'true';
          rotate(dx * 0.009, dy * 0.008);
        }
        pointer.last = p;
        return;
      }
      if (e.pointerType === 'mouse') {
        const target = hit(p);
        setHover(target?.script ?? null);
        if (viewport.title !== (target?.title ?? '')) viewport.title = target?.title ?? '';
        if (!target) lean((p.x / viewport.clientWidth - 0.5) * 0.085, (p.y / viewport.clientHeight - 0.5) * 0.058);
      }
    },
    opts,
  );
  function release(e) {
    if (!fingers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && pointer?.id === e.pointerId && !pointer.dragged) {
      const id = hit(position(e), e.pointerType === 'touch' ? 9 : 1);
      if (id) onSelect(id.script);
    }
    if (fingers.size === 1) {
      const [id, p] = fingers.entries().next().value;
      pointer = { id, start: p, last: p, dragged: true };
    } else if (!fingers.size) {
      pointer = null;
      previousPinch = 0;
      delete viewport.dataset.dragging;
      schedule();
    }
  }
  viewport.addEventListener('pointerup', release, opts);
  viewport.addEventListener('pointercancel', release, opts);
  viewport.addEventListener(
    'pointerleave',
    () => {
      if (!pointer) {
        setHover(null);
        lean(0, 0);
        schedule();
      }
    },
    opts,
  );
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY, -60, 60) * 0.014));
    },
    { ...opts, passive: false },
  );
  viewport.addEventListener(
    'dblclick',
    (e) => {
      if (!e.target.closest('button')) reset();
    },
    opts,
  );
  viewport.tabIndex = 0;
  viewport.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight ArrowUp ArrowDown Home + -');
  viewport.addEventListener(
    'keydown',
    (e) => {
      if (e.target !== viewport) return;
      const turns = { ArrowLeft: [-0.17, 0], ArrowRight: [0.17, 0], ArrowUp: [0, -0.14], ArrowDown: [0, 0.14] };
      if (turns[e.key]) rotate(...turns[e.key]);
      else if (e.key === '+' || e.key === '=') zoom(1.15);
      else if (e.key === '-') zoom(1 / 1.15);
      else if (e.key === 'Home') reset();
      else return;
      e.preventDefault();
    },
    opts,
  );
  return { dragging: () => fingers.size > 0 };
}
