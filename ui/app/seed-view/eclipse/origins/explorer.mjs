import {countryFlag, countryName} from './countries.mjs';

const number = new Intl.NumberFormat('en', {maximumFractionDigits: 2});
const percent = new Intl.NumberFormat('en', {maximumFractionDigits: 1});

function formatPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value > 0 && value < 0.1) return {visible: '<0.1', spoken: 'less than 0.1'};
  if (value > 99.9 && value < 100) return {visible: '>99.9', spoken: 'more than 99.9'};
  const formatted = percent.format(value);
  return {visible: formatted, spoken: formatted};
}

function quantity(value, singular, plural = singular + 's') {
  return shortCount(value) + ' ' + (value === 1 ? singular : plural);
}

function unitQuantity(value, unit) {
  return quantity(value, unit.endsWith('s') ? unit.slice(0, -1) : unit, unit);
}

function cloudflareBlocks(value, {known = false, spoken = false} = {}) {
  const prefix = known ? spoken ? 'at least ' : '≥' : '';
  return prefix + quantity(value, (known ? 'known ' : '') + 'Cloudflare block', (known ? 'known ' : '') + 'Cloudflare blocks');
}

function element(tag, className, text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function shortCount(value) {
  return typeof value === 'number' && Number.isFinite(value) ? number.format(value) : '—';
}

function lastSeenLabel(value, accuracy) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const precise = accuracy === 'second';
  const prefix = precise ? 'Last observed ' : accuracy === 'minute' ? 'Observed in minute ' : 'Observed around minute ';
  return prefix + date.toLocaleString(undefined, {dateStyle: 'medium', timeStyle: precise ? 'medium' : 'short'});
}

function isUnlocated(country) {
  return country?.code === 'ZZ' || countryName(country?.code) === 'Unknown location';
}

export function originExplorer(host, {onCountry = () => {}} = {}) {
  const section = element('section', 'eclipse-origin-explorer');
  section.setAttribute('aria-label', 'Country origins');

  const heading = element('div', 'eclipse-origin-heading');
  const title = element('h2', '', 'Origins by country');
  const summary = element('p', 'eclipse-origin-summary');
  heading.append(title, summary);

  const controls = element('div', 'eclipse-origin-controls');
  const searchWrap = element('label', 'eclipse-origin-search');
  const searchLabel = element('span', 'eclipse-origin-sr-only', 'Search countries and unlocated requests');
  const search = element('input');
  search.type = 'search';
  search.placeholder = 'Find a country or unlocated reading';
  search.autocomplete = 'off';
  search.spellcheck = false;
  searchWrap.append(searchLabel, search);
  const clearSearch = element('button', 'eclipse-origin-clear-search', 'Clear');
  clearSearch.type = 'button';
  clearSearch.hidden = true;
  clearSearch.addEventListener('click', () => {
    search.value = '';
    search.dispatchEvent(new Event('input', {bubbles: true}));
    search.focus();
  });
  controls.append(searchWrap, clearSearch);

  const selectedNote = element('div', 'eclipse-origin-focus');
  const listRegion = element('div', 'eclipse-origin-list-region');
  const list = element('div', 'eclipse-origin-list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Country and unlocated readings');
  const live = element('p', 'eclipse-origin-live');
  live.setAttribute('aria-live', 'polite');
  listRegion.append(list, live);
  section.append(heading, controls, selectedNote, listRegion);
  host.replaceChildren(section);

  let current = {countries: [], total: null, country: null, stale: false, unit: 'requests'};
  const selectCountry = code => onCountry(current.country === code ? null : code);

  function renderList() {
    const query = search.value.trim().toLocaleLowerCase();
    const visible = current.countries.filter(item => !query ||
      item.name.toLocaleLowerCase().includes(query) || item.code.toLowerCase().includes(query));
    list.replaceChildren();
    clearSearch.hidden = !search.value;
    if (!current.countries.length) {
      const empty = element('p', 'eclipse-origin-empty', current.total === 0
        ? 'No country origins in this window.'
        : 'Country origin readings are unavailable.');
      list.append(empty);
      live.textContent = '';
      return;
    }
    if (!visible.length) {
      list.append(element('p', 'eclipse-origin-empty', 'No country or unlocated reading matches “' + search.value.trim() + '”.'));
      live.textContent = 'No matching country or unlocated reading.';
      return;
    }

    for (const country of visible) {
      const row = element('button', 'eclipse-origin-row');
      row.type = 'button';
      const active = current.country === country.code;
      row.setAttribute('aria-pressed', String(active));
      row.dataset.country = country.code;
      const left = element('span', 'eclipse-origin-country');
      const flag = element('span', 'eclipse-origin-flag', countryFlag(country.code));
      flag.setAttribute('aria-hidden', 'true');
      const label = element('span', 'eclipse-origin-name', country.name);
      left.append(flag, label);
      const workers = element('span', 'eclipse-origin-workers', country.workers + (country.workers === 1 ? ' Worker' : ' Workers'));
      const meta = element('span', 'eclipse-origin-meta');
      meta.append(workers);
      if (typeof country.blocked === 'number' && country.blocked > 0) {
        meta.append(element('span', 'eclipse-origin-blocked', cloudflareBlocks(country.blocked)));
      } else if (typeof country.knownBlocked === 'number' && country.knownBlocked > 0) {
        meta.append(element('span', 'eclipse-origin-blocked', cloudflareBlocks(country.knownBlocked, {known: true})));
      }
      const totalCount = element('span', 'eclipse-origin-count', shortCount(country.count));
      const share = typeof current.total === 'number' && current.total > 0
        ? country.count / current.total * 100
        : null;
      const shareText = share === null ? null : formatPercent(share);
      const shareNode = element('span', 'eclipse-origin-share', shareText === null ? '' : shareText.visible + '%');
      const blockedLabel = typeof country.blocked === 'number' && country.blocked > 0
        ? cloudflareBlocks(country.blocked, {spoken: true})
        : typeof country.knownBlocked === 'number' && country.knownBlocked > 0
          ? cloudflareBlocks(country.knownBlocked, {known: true, spoken: true})
          : '';
      const focusLabel = active ? 'clear focus' : isUnlocated(country) ? 'focus unlocated requests' : 'focus country';
      row.setAttribute('aria-label', [country.name, unitQuantity(country.count, current.unit),
        country.workers + (country.workers === 1 ? ' Worker' : ' Workers'),
        shareText === null ? '' : shareText.spoken + ' percent', blockedLabel,
        focusLabel].filter(Boolean).join(', '));
      const track = element('span', 'eclipse-origin-track');
      const fill = element('span', 'eclipse-origin-fill');
      fill.style.setProperty('--origin-share', Math.min(100, Math.max(0, share ?? 0)) + '%');
      track.append(fill);
      row.append(left, meta, totalCount, shareNode, track);
      const observed = lastSeenLabel(country.lastSeen, country.lastSeenPrecision);
      if (observed) row.title = observed;
      row.addEventListener('click', () => selectCountry(country.code));
      list.append(row);
    }
    const visibleCountries = visible.filter(item => !isUnlocated(item)).length;
    const unlocated = visible.find(isUnlocated);
    const shownCountries = visibleCountries + (visibleCountries === 1 ? ' country shown' : ' countries shown');
    const shownUnlocated = unlocated ? unitQuantity(unlocated.count, current.unit) + ' without a location' : '';
    live.textContent = [shownCountries, shownUnlocated].filter(Boolean).join('; ') + '.';
  }

  function render() {
    const countries = Array.isArray(current.countries) ? current.countries : [];
    current.countries = countries;
    const total = current.total;
    const totalText = typeof total === 'number' ? unitQuantity(total, current.unit) : '—';
    const countryCount = countries.filter(item => !isUnlocated(item)).length;
    const unlocated = countries.find(isUnlocated);
    const countryText = countryCount + (countryCount === 1 ? ' country' : ' countries');
    const unlocatedText = unlocated ? unitQuantity(unlocated.count, current.unit) + ' without a location' : '';
    const stateText = current.stale ? ' · stale snapshot' : '';
    summary.textContent = [countryText, unlocatedText, totalText].filter(Boolean).join(' · ') + stateText;
    section.dataset.stale = String(Boolean(current.stale));
    section.dataset.motion = String(Boolean(current.motion));
    selectedNote.replaceChildren();
    if (current.country) {
      const focused = countries.find(item => item.code === current.country);
      const name = focused?.name ?? countryName(current.country);
      selectedNote.append(element('span', 'eclipse-origin-focus-label', 'Focused · ' + name));
      if (!focused) selectedNote.append(element('span', 'eclipse-origin-focus-empty', 'No matching origins in this window'));
    }
    if (current.country) {
      const clear = element('button', 'eclipse-origin-unfocus', 'Clear focus');
      clear.type = 'button';
      clear.addEventListener('click', () => onCountry(null));
      selectedNote.append(clear);
    }
    renderList();
  }

  search.addEventListener('input', renderList);

  return {
    update(model) {
      current = {
        countries: Array.isArray(model?.countries) ? model.countries : [],
        total: typeof model?.total === 'number' && Number.isFinite(model.total) ? model.total : null,
        country: model?.country ?? null,
        stale: Boolean(model?.stale),
        motion: Boolean(model?.motion),
        unit: typeof model?.unit === 'string' ? model.unit : 'requests',
      };
      render();
    },
    dispose() {
      if (section.parentNode === host) section.remove();
    },
  };
}
