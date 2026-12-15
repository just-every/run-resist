import {el} from '../../dom.mjs';

const nearTouch = 23;

export function originProbe(figure, layer, onCountry, onPreview) {
  const flag = el('span', 'ec-inlet-flag');
  const name = el('strong');
  const counts = el('div', 'ec-probe-counts');
  const traffic = el('span');
  const workers = el('span');
  const blocks = el('div', 'ec-probe-blocks');
  counts.append(traffic, workers);
  const action = el('button', 'ec-probe-action');
  action.type = 'button';
  const copy = el('div', '', el('div', 'ec-probe-name', flag, name), counts, blocks);
  copy.setAttribute('aria-hidden', 'true');
  const card = el('div', 'ec-origin-probe', copy, action);
  card.hidden = true;
  figure.append(card);

  let points = new Map(), measured = false;
  let hover = null, focused = null, touch = null, shown = null;
  let leaveTimer, lastPointer = '';
  const listeners = new AbortController();

  function render() {
    const code = touch ?? hover ?? focused;
    const port = points.get(code);
    card.hidden = !port;
    const next = port?.button.dataset.country ?? null;
    if (next !== shown) {
      points.get(shown)?.button.removeAttribute('data-preview');
      shown = next;
      port?.button.setAttribute('data-preview', '');
      onPreview(next);
    }
    if (!port) return;
    const {button, reading} = port;
    flag.textContent = reading.flag;
    name.textContent = reading.name;
    traffic.textContent = reading.traffic;
    workers.hidden = !reading.workers;
    workers.textContent = reading.workers;
    blocks.hidden = !reading.blocks;
    blocks.textContent = reading.blocks;
    card.style.setProperty('--probe-light', button.style.getPropertyValue('--inlet-light'));
    action.hidden = !touch || !measured;
    const selected = button.getAttribute('aria-pressed') === 'true';
    action.textContent = selected ? 'Clear filter' : 'Filter origin';
    action.setAttribute('aria-label', (selected ? 'Clear filter for ' : 'Filter by ') + reading.name);

    const field = figure.getBoundingClientRect();
    const anchor = button.getBoundingClientRect();
    const x = anchor.left + anchor.width / 2 - field.left;
    const y = anchor.top + anchor.height / 2 - field.top;
    const width = card.offsetWidth, height = card.offsetHeight;
    const right = field.width * .52 - width;
    const left = Math.max(8, Math.min(x + 16, right));
    const caption = button.querySelector('.ec-inlet-label').getClientRects()[0];
    const adjacent = caption && left + field.left < caption.right && left + width + field.left > caption.left;
    const below = Math.max(y + 16, adjacent ? caption.bottom - field.top + 6 : 0);
    const top = left < x + 11 || adjacent
      ? below + height + 8 <= field.height ? below : y - height - 16
      : y - height / 2;
    card.style.top = Math.max(43, Math.min(top, field.height - height - 8)) + 'px';
    card.style.left = left + 'px';
  }

  function from(target) {
    return target instanceof Element ? target.closest('.ec-inlet')?.dataset.country ?? null : null;
  }

  function near(x, y) {
    let closest = null, limit = nearTouch ** 2;
    for (const [code, {button}] of points) {
      const box = button.getBoundingClientRect();
      const distance = (x - box.left - box.width / 2) ** 2 + (y - box.top - box.height / 2) ** 2;
      if (distance < limit) {closest = code; limit = distance;}
    }
    return closest;
  }

  function activate(code) {
    if (!measured || !code) return;
    if (touch) {
      points.get(code)?.button.focus({preventScroll: true});
      touch = focused = null;
      render();
    }
    onCountry(code);
  }

  figure.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return;
    if (card.contains(event.target)) {clearTimeout(leaveTimer); return;}
    const code = from(event.target);
    if (!code || code === hover) return;
    clearTimeout(leaveTimer);
    hover = code;
    touch = null;
    render();
  });
  figure.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch' || !hover) return;
    if (from(event.relatedTarget) === hover || card.contains(event.relatedTarget)) return;
    if (from(event.target) !== hover && !card.contains(event.target)) return;
    leaveTimer = setTimeout(() => {hover = null; render();}, 140);
  });
  layer.addEventListener('focusin', event => {
    const code = from(event.target);
    if (!code || !event.target.matches(':focus-visible')) return;
    focused = code;
    hover = touch = null;
    clearTimeout(leaveTimer);
    render();
  });
  figure.addEventListener('focusout', event => {
    if (from(event.target) === focused) focused = null;
    if (touch && !figure.contains(event.relatedTarget)) touch = null;
    render();
  });

  document.addEventListener('pointerdown', event => {
    lastPointer = event.pointerType;
    if (!figure.contains(event.target) && touch) {touch = null; render();}
  }, {capture: true, signal: listeners.signal});
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || card.hidden) return;
    touch = hover = focused = null;
    render();
  }, {signal: listeners.signal});
  figure.addEventListener('click', event => {
    if (event.target === action) {activate(touch); return;}
    const direct = from(event.target);
    const tapped = (event.pointerType || (event.detail && lastPointer)) === 'touch';
    if (!tapped) {if (direct) activate(direct); return;}
    if (!direct && event.target !== figure && !layer.contains(event.target)) {touch = null; render(); return;}
    const code = event.target.closest('.ec-inlet-label') ? direct : near(event.clientX, event.clientY) ?? direct;
    if (code && touch === code) {activate(code); return;}
    touched(code);
  });

  function touched(code) {
    points.get(code)?.button.focus({preventScroll: true});
    touch = code;
    hover = focused = null;
    clearTimeout(leaveTimer);
    render();
  }

  return {
    update(next, analytics) {
      points = next;
      measured = analytics;
      if (!points.has(hover)) hover = null;
      if (!points.has(focused)) focused = null;
      if (!points.has(touch)) touch = null;
      render();
    },
    dispose() {
      listeners.abort();
      clearTimeout(leaveTimer);
    },
  };
}
