function enhanceReport() {
  const get = id => document.getElementById(id);
  const age = get('snapshot-age');
  const elapsed = Date.now() - Date.parse(get('checked-at').querySelector('time').dateTime);
  const minutes = Math.floor(elapsed / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (elapsed < 0) age.textContent = 'Check time is ahead of this device’s clock.';
  else if (minutes < 1) age.textContent = 'Checked less than a minute before opening.';
  else {
    const unit = days ? 'day' : hours ? 'hour' : 'minute';
    const count = days || hours || minutes;
    age.textContent = `Snapshot opened ${count} ${unit}${count === 1 ? '' : 's'} after the check.`;
  }

  const search = get('search');
  if (!search) return;
  const evidence = get('evidence-filter');
  const mode = get('mode-filter');
  const pageSize = get('page-size');
  const controls = get('pagination');
  const previous = get('previous');
  const next = get('next');
  const results = get('results');
  const rows = Array.from(document.querySelectorAll('.worker-list details'), element => ({
    element, terms: element.textContent.toLowerCase().replace(/\s+/g, ' '),
    facets: element.dataset.facets.split(' '), mode: element.dataset.mode
  }));
  const format = new Intl.NumberFormat('en-US');
  let page = 1;

  function render() {
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const matching = rows.filter(row => (!mode.value || row.mode === mode.value) &&
      (!evidence.value || row.facets.includes(evidence.value)) && terms.every(term => row.terms.includes(term)));
    const size = pageSize.value === 'all' ? Math.max(1, matching.length) : Number(pageSize.value);
    const pages = Math.max(1, Math.ceil(matching.length / size));
    page = Math.min(page, pages);
    const start = (page - 1) * size;
    const visible = new Set(matching.slice(start, start + size));
    for (const row of rows) row.element.hidden = !visible.has(row);
    const total = format.format(rows.length);
    const end = format.format(start + visible.size);
    const range = visible.size === 1 ? end : `${format.format(start + 1)}–${end}`;
    const matches = `${format.format(matching.length)} ${matching.length === 1 ? 'Worker' : 'Workers'}`;
    results.textContent = matching.length ?
      `Showing ${range} of ${matches} (${total} selected)` :
      `0 matching Workers (${total} selected)`;
    get('no-results').hidden = matching.length !== 0;
    controls.hidden = !matching.length;
    previous.disabled = page === 1;
    next.disabled = page === pages;
    get('page-label').textContent = `Page ${page} of ${pages}`;
  }

  function firstPage() {
    page = 1;
    render();
  }

  search.addEventListener('input', firstPage);
  for (const select of [evidence, mode, pageSize]) select.addEventListener('change', firstPage);
  get('reset').addEventListener('click', () => {
    search.value = '';
    evidence.value = '';
    mode.value = '';
    firstPage();
    search.focus();
  });
  previous.addEventListener('click', () => { page--; render(); });
  next.addEventListener('click', () => { page++; render(); });
  get('filters').hidden = false;
  render();
}

export const interaction = `(${enhanceReport.toString()})();`;
