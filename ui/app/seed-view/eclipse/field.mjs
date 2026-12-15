import './field/style.css';
import {marks} from '../../defence-studio/marks/index.mjs';
import {eclipseAtlas} from '../../defence-studio/pulse/atlas-eclipse.mjs';
import {eclipseArtwork} from './field/artwork.mjs';
import {element, fieldLabels} from './field/labels.mjs';
import {originMouths} from './field/mouths.mjs';
import {fieldReadings, routeReadings} from './field/routes.mjs';

export function eclipseField(host, {onSeed, onCountry}) {
  const figure = element('figure', 'pl-figure ec-field');
  const plate = element('canvas', 'ec-plate');
  const canvas = element('canvas', 'ec-canvas');
  for (const layer of [plate, canvas]) layer.setAttribute('aria-hidden', 'true');
  figure.append(plate, canvas);
  const artwork = eclipseArtwork(plate, canvas);
  const labels = fieldLabels(figure, onCountry, code => {
    if (artwork.preview(code)) artwork.paint(clock);
  });
  const seeds = element('div', 'ec-seeds');
  figure.append(seeds);
  host.append(figure);
  const atlas = eclipseAtlas(figure, seeds, onSeed, invalidate, {title: 'Workers', byScript: true});
  const placeMouths = originMouths();
  let model, modelKey = '', priority = new Map(), size = '', width = 0;
  let enabled = true, onScreen = true, disposed = false, dirty = false;
  let frame = 0, clock = 4.7, lastFrame = 0, lastPaint = 0;

  function active() {
    return enabled && onScreen && !disposed && !document.hidden && width > 0 && model?.motion && !model.stale;
  }

  function wake() {
    if (active()) {
      if (!frame) frame = requestAnimationFrame(tick);
    } else {
      cancelAnimationFrame(frame);
      frame = lastFrame = 0;
    }
  }

  function tick(at) {
    frame = 0;
    if (!active()) return;
    if (lastFrame) clock += Math.min(.10, (at - lastFrame) / 1000);
    lastFrame = at;
    if (at - lastPaint >= 32) {
      artwork.paint(clock);
      lastPaint = at;
    }
    wake();
  }

  function render() {
    if (!model || !width || disposed) return;
    const reading = new Map();
    if (model.originState !== 'unavailable' && model.originState !== 'loading') {
      for (const {script, count} of model.rows) {
        if (Number.isFinite(count) && count > 0) reading.set(script, (reading.get(script) ?? 0) + count);
      }
    }
    if (!model.selected) priority = reading;
    const workers = model.workers.map(worker => {
      const mark = worker.seed && Object.hasOwn(marks, worker.seed) ? marks[worker.seed] : null;
      return {...worker, name: mark?.name ?? worker.name, logo: mark?.src ?? null,
        priority: priority.get(worker.script) ?? 0};
    });
    const {addresses} = atlas.layout({...model, workers, isolated: Boolean(model.selected)});
    const mouths = placeMouths(model.countries, width < 620);
    const readings = fieldReadings(routeReadings(model, addresses, mouths));
    const obstacles = addresses.values().next().value?.obstacles;
    artwork.prepare(readings, obstacles);
    labels.update(model, readings);
    artwork.paint(clock);
    dirty = false;
    wake();
  }

  function invalidate() {
    dirty = true;
    fit();
  }

  function fit() {
    if (disposed) return;
    const bounds = canvas.getBoundingClientRect();
    width = bounds.width;
    if (!width || !bounds.height) {wake();return;}
    const ratio = Math.min(1.65, window.devicePixelRatio || 1);
    const w = Math.round(width * ratio), h = Math.round(bounds.height * ratio);
    const next = w + ':' + h;
    if (next !== size) {
      size = next;
      artwork.fit(w, h, width < 620);
      dirty = true;
    }
    if (dirty) render();
    else wake();
  }

  const resize = new ResizeObserver(fit);
  const intersection = new IntersectionObserver(entries => {
    onScreen = entries[0].isIntersecting;
    wake();
  });
  resize.observe(figure);
  intersection.observe(figure);
  document.addEventListener('visibilitychange', wake);
  fit();
  return {
    update(next) {
      const key = JSON.stringify(next);
      if (key === modelKey) {fit();return;}
      model = next;
      modelKey = key;
      invalidate();
    },
    setVisible(visible) {
      enabled = visible;
      if (visible) fit();
      else wake();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      wake();
      resize.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', wake);
      atlas.dispose();
      labels.dispose();
      artwork.dispose();
      figure.remove();
    },
  };
}
