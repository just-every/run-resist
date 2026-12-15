import {el as element} from '../../dom.mjs';
import {countryFlag} from '../origins/countries.mjs';
import {layoutInlets} from './inlet-layout.mjs';
import {originProbe} from './origin-probe.mjs';
import {labelInlet} from './routes.mjs';

export {element};

const number = new Intl.NumberFormat('en', {maximumFractionDigits: 2});

function unitLabel(count, unit) {
  return count === 1 ? unit.replace(/s$/u, '') : unit;
}

function quantity(count, unit) {
  return number.format(count) + ' ' + unitLabel(count, unit);
}

function readSource(source, model) {
  const exact = source.blocked, partial = source.knownBlocked;
  const complete = model.measured && Number.isFinite(exact);
  const lowerBound = model.measured && Number.isFinite(partial) && partial > 0;
  const blocks = complete ? quantity(exact, 'Cloudflare blocks') : lowerBound ?
    'At least ' + quantity(partial, 'Cloudflare blocks') : '';
  return {name: source.name, flag: countryFlag(source.code), traffic: quantity(source.count, model.unit),
    workers: Number.isFinite(source.workers) ? quantity(source.workers, 'Workers') : '', blocks};
}

function inlet(code) {
  const button = element('button', 'ec-inlet');
  button.type = 'button';
  button.dataset.country = code;
  const flag = element('span', 'ec-inlet-flag', countryFlag(code));
  const name = element('strong'), amount = element('span'), unit = element('span','ec-inlet-unit');
  const copy = element('span', 'ec-inlet-label', flag,
    element('span', 'ec-inlet-copy', name, element('small', '', amount, unit)));
  copy.setAttribute('aria-hidden', 'true');
  button.append(copy);
  return {button, name, amount, unit, caption: copy};
}

export function fieldLabels(figure, onCountry, onPreview = () => {}) {
  const originsName = element('span');
  const originCue = element('span', 'ec-origin-cue', 'Window totals');
  const exterior = element('div', 'ec-zone ec-exterior');
  exterior.append(originsName, originCue);
  const boundary = element('div', 'ec-zone ec-boundary', 'Edge boundary');
  const interior = element('div', 'ec-zone pl-interior');
  const inletLayer = element('div', 'ec-inlets');
  inletLayer.setAttribute('role', 'group');
  const empty = element('p', 'ec-empty');
  empty.hidden = true;
  const blocks = element('div', 'ec-blocks');
  const edgeCount = element('span'), unknown = element('small');
  blocks.append(edgeCount, unknown);
  blocks.hidden = true;
  const description = element('figcaption', 'ec-description');
  figure.prepend(description);
  figure.append(exterior, boundary, interior, inletLayer, empty, blocks);
  const probe = originProbe(figure, inletLayer, onCountry, onPreview);
  let ports = new Map();

  return {
    dispose: probe.dispose,
    update(model, readings) {
      originsName.textContent = model.measured ? (model.stale ? 'Stale origins' : 'Measured origins') :
        (model.stale ? 'Stale traffic' : 'Worker traffic');
      originCue.textContent = model.stale ? 'Snapshot' : 'Window totals';
      figure.toggleAttribute('data-stale', model.stale);
      inletLayer.setAttribute('aria-label', model.measured ? 'Origin filters' : 'Worker traffic sources');
      blocks.hidden = !readings.blocks && !readings.unknown;
      edgeCount.hidden = !readings.blocks;
      edgeCount.textContent = readings.blocks ? quantity(readings.blocks, 'Cloudflare blocks') : '';
      unknown.hidden = !readings.unknown;
      unknown.textContent = readings.unknown ? 'Outcome unknown · ' + number.format(readings.unknown) : '';
      const flowDescription = model.measured ? 'Threads beyond the edge show hostname attribution to Workers on this page. ' :
        'Threads inside the field lead to Workers on this page. ';
      description.textContent = 'Inlet totals and incoming threads cover the filtered window. ' +
        flowDescription + 'Moving light illustrates aggregate volume. ' +
        (readings.blocks ? 'Coral reflected threads illustrate ' + quantity(readings.blocks, 'Cloudflare blocks') + '. ' : '') +
        (readings.unknown ? quantity(readings.unknown, 'edge requests') + ' with an unknown Cloudflare outcome end at the edge.' : '');

      const next = new Map();
      const visible = readings.sources.filter(source => source.count > 0);
      const active = document.activeElement;
      const previousIndex = [...inletLayer.children].indexOf(active);
      for (const source of visible) {
        const port = ports.get(source.code) ?? inlet(source.code);
        const reading = readSource(source, model);
        port.reading = reading;
        port.pinnedTop = source.mouth.lead === 1;
        const {button, name, amount, unit} = port;
        name.textContent = reading.name;
        amount.textContent = number.format(source.count);
        unit.textContent = ' ' + unitLabel(source.count, model.unit);
        button.setAttribute('aria-label', model.measured ? reading.name : reading.name + ', ' + reading.traffic);
        const detail = [model.measured ? reading.traffic : '', reading.workers, reading.blocks].filter(Boolean).join(', ');
        if (detail) button.setAttribute('aria-description', detail);
        else button.removeAttribute('aria-description');
        if (model.measured) button.setAttribute('aria-pressed', String(source.code === model.country));
        else button.removeAttribute('aria-pressed');
        button.dataset.featured = source.featured;
        labelInlet(button, source);
        next.set(source.code, port);
      }
      // Reposition other buttons around the focused source, so ranking updates
      // preserve native focus and keep the current user's reading on screen.
      let following = null;
      for (const {button} of [...next.values()].reverse()) {
        if (button !== active && (button.parentNode !== inletLayer || button.nextSibling !== following)) {
          inletLayer.insertBefore(button, following);
        }
        following = button;
      }
      for (const [key, port] of ports) if (!next.has(key)) port.button.remove();
      ports = next;
      inletLayer.hidden = !visible.length;
      layoutInlets(inletLayer, ports, [exterior, boundary, interior, blocks]);
      probe.update(ports, model.measured);
      if (previousIndex !== -1 && !active.isConnected) {
        const replacement = inletLayer.children[Math.min(previousIndex, inletLayer.children.length - 1)];
        if (replacement) replacement.focus({preventScroll: true});
        else {figure.tabIndex = -1; figure.focus({preventScroll: true});}
      }
      empty.hidden = readings.total > 0;
      if (!empty.hidden) {
        const worker = model.workers.find(item => item.script === model.selected);
        empty.textContent = model.measured && worker?.observable === false ? 'No verified hostname for this Worker' :
          model.originState === 'loading' ? 'Waiting for origin data' :
          model.originState === 'unavailable' ? 'Origin data unavailable' :
          !model.workers.length ? 'No Workers in this view' :
          model.measured && model.total === null ? 'Origin availability unknown' :
          model.country || model.selected ? 'No traffic for this filter' :
          ['ready', 'partial', 'stale'].includes(model.originState) ? 'No measured traffic in this window' :
          'No traffic reading for this window';
      }
    },
  };
}
