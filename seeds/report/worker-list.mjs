import { badge, escapeHtml, facts, label, notes, number, when } from './language.mjs';

const eligibility = value => value === null ? badge('Unknown') :
  value ? badge('Ready at check', 'good') : badge('Unconfirmed', 'attention');

function liveDetails(name, source) {
  return `<section>
    <h3>${name} delivery</h3>
    ${facts([
      ['Evidence', label(source.state)],
      ['Transport receipt', when(source.transportAt)],
      ['Detector accepted', when(source.acceptedAt)]
    ])}
  </section>`;
}

function evidence(row) {
  const { edge, tail, periodic, perimeter, dropped, lastDropAt, pressure, admission } = row.telemetry;
  const activePressure = [
    [pressure.detector, 'Detector drops'],
    [pressure.model, 'Model budget'],
    [pressure.holds, 'Hold budget']
  ].filter(([active]) => active).map(([, name]) => name);
  const pause = row.paused === null ? badge('Unknown') :
    row.paused ? badge('Paused', 'attention') : badge('Unpaused');
  const sampling = periodic.sampled === null ? 'Unknown' : periodic.sampled ? 'Sampled' : 'Reported unsampled';
  const admissionFacts = row.mode === 'enforce' ? [
    ['Host admission', badge(admission.state === 'complete' ? label('admission-confirmed') :
      admission.state === 'incomplete' ? label('admission-incomplete') : label('admission-insufficient'),
    admission.state === 'complete' ? 'good' : 'attention')],
    ['Confirmed hosts', admission.state === 'insufficient' ? 'Unknown' : `${number(admission.confirmedHosts)} of ${number(admission.totalHosts)}`],
    ['Missing one-based manifest host positions', admission.state === 'insufficient' ? 'Unknown' :
      admission.unconfirmedHostPositions.length ? admission.unconfirmedHostPositions.join(', ') : 'None']
  ] : [];
  return `<div class="worker-detail-grid">
    <section>
      <h3>Enrollment &amp; readiness</h3>
      ${facts([
        ['Enrollment', label(row.enrollment)],
        ['Inventory', label(row.inventory)],
        ['Serving deployment', label(row.serving)],
        ['Check generation', when(row.checkGeneration)],
        ...admissionFacts,
        ['Observation', eligibility(row.ready.observe)],
        ['Enforcement', row.mode === 'enforce' ? eligibility(row.ready.enforce) : badge('Observe only')],
        ['Real-time', eligibility(row.ready.realTime)]
      ])}
    </section>
    <section>
      <h3>Traffic effects</h3>
      ${facts([
        ['Pause', pause],
        ['Active holds', number(row.holds)],
        ['Enforcement lease ends', when(row.validUntil)],
        ['Detector drops recorded', number(dropped)],
        ['Last drop', when(lastDropAt)],
        ['Recent capacity signals', activePressure.length ? activePressure.join(', ') :
          Object.values(pressure).every(value => value === false) ? 'None reported' : 'Unknown']
      ])}
    </section>
    ${liveDetails('Edge', edge)}
    ${liveDetails('Tail', tail)}
    <section>
      <h3>Periodic metrics</h3>
      ${facts([
        ['Evidence', label(periodic.state)],
        ['Transport receipt', when(periodic.transportAt)],
        ['Accepted window end', when(periodic.acceptedThrough)],
        ['Sampling', sampling]
      ])}
    </section>
    <section>
      <h3>Perimeter analytics</h3>
      ${facts([['Evidence', label(perimeter)]])}
    </section>
  </div>`;
}

function workerDetails(row) {
  return `<div class="worker-body">
    <p class="required-check">Required check <strong>${label(row.required)}</strong></p>
    ${row.reasons.length ? `<div class="worker-notes"><h3>Checks requiring attention</h3>${notes(row.reasons)}</div>` : ''}
    ${row.inventoryIssues?.length ? `<div class="worker-notes"><h3>Inventory findings</h3>${notes(row.inventoryIssues)}</div>` : ''}
    ${row.status === 'received' ? evidence(row) :
      '<p class="quiet">Current inventory, delivery, holds and pause status are unknown for this Worker.</p>'}
  </div>`;
}

function targetFacets(row) {
  const facets = [];
  if (row.reasons.length) facets.push('attention');
  if (row.status !== 'received') facets.push('unread');
  if (row.inventory === 'matched') facets.push('verified');
  if (row.paused) facets.push('paused');
  if (row.holds > 0) facets.push('holds');
  if (Object.values(row.telemetry?.pressure ?? {}).includes(true)) facets.push('pressure');
  if (row.mode === 'enforce' && row.telemetry?.admission.state !== 'complete') facets.push('admission-incomplete');
  facets.push(row.telemetry?.edge.state === 'recently-accepted' ? 'edge-recent' : 'edge-unconfirmed');
  facets.push(row.telemetry?.tail.state === 'recently-accepted' ? 'tail-recent' : 'tail-unconfirmed');
  if (row.telemetry?.periodic.state === 'no-row') facets.push('no-row');
  return facets.join(' ');
}

function targetFlags(row) {
  const tags = [];
  if (row.holds > 0) tags.push(badge(`${number(row.holds)} active ${row.holds === 1 ? 'hold' : 'holds'}`, 'attention'));
  if (row.paused) tags.push(badge('Paused', 'attention'));
  if (row.status !== 'received') tags.push(badge('Status unread', 'attention'));
  else if (row.reasons.length) tags.push(badge('Checks with gaps', 'attention'));
  else tags.push(badge('Required checks met', 'good'));
  if (row.mode === 'enforce' && row.telemetry.admission.state !== 'complete') {
    tags.push(badge('Admission insufficient for enforcing', 'attention'));
  }
  return tags.join('');
}

function liveLabel(row, source) {
  const accepted = row.telemetry?.[source].state === 'recently-accepted';
  const name = source === 'edge' ? 'Edge' : 'Tail';
  return badge(accepted ? `${name} signal recent` : `${name} signal unconfirmed`, accepted ? 'good' : 'muted');
}

function targetItem(row) {
  return `<details class="worker" data-mode="${row.mode}" data-facets="${targetFacets(row)}">
    <summary>
      <span class="worker-name"><strong>${escapeHtml(row.script)}</strong><span>${label(row.mode)}</span></span>
      <span class="worker-tags">${targetFlags(row)}</span>
      <span class="worker-tags">${liveLabel(row, 'edge')}${liveLabel(row, 'tail')}</span>
      <span aria-hidden="true" class="worker-disclosure"></span>
    </summary>
    ${workerDetails(row)}
  </details>`;
}

const facets = [
  ['attention', 'Checks with gaps'], ['unread', 'Status unread'], ['verified', 'Inventory matched'],
  ['admission-incomplete', 'Admission evidence insufficient'],
  ['paused', 'Paused'], ['holds', 'Active holds'], ['pressure', 'Capacity signals'],
  ['edge-recent', 'Recent edge signal'], ['edge-unconfirmed', 'Edge signal unconfirmed'],
  ['tail-recent', 'Recent Tail signal'], ['tail-unconfirmed', 'Tail signal unconfirmed'], ['no-row', 'No periodic row']
];

function filters() {
  return `<div class="filters" id="filters" hidden>
    <div class="field"><label for="search">Search Workers</label>
      <input id="search" type="search" placeholder="Name or check detail" autocomplete="off" spellcheck="false">
    </div>
    <div class="field"><label for="evidence-filter">Check or signal</label>
      <select id="evidence-filter"><option value="">All checks</option>
        ${facets.map(([value, title]) => `<option value="${value}">${title}</option>`).join('')}
      </select>
    </div>
    <div class="field"><label for="mode-filter">Selected mode</label>
      <select id="mode-filter"><option value="">All modes</option><option value="observe">Observe</option><option value="enforce">Enforce</option></select>
    </div>
    <button type="button" id="reset">Clear filters</button>
  </div>`;
}

function urgency(row) {
  if (row.holds > 0) return 0;
  if (row.paused) return 1;
  return row.reasons.length ? 2 : 3;
}

export function workers(receipt) {
  if (receipt.scope === 'target') {
    const [row] = receipt.targets;
    return `<section class="chapter" id="workers" aria-labelledby="workers-title">
      <div class="section-heading">
        <h2 id="workers-title">Worker checks</h2>
        <div class="worker-tags">${badge(label(row.mode))}${liveLabel(row, 'tail')}</div>
      </div>
      <div class="worker standalone">${workerDetails(row)}</div>
      <p class="coverage-note">A quiet window can reflect limited coverage. A recent signal confirms delivery to the detector for this Worker.</p>
    </section>`;
  }
  const entries = [...receipt.targets].sort((a, b) => urgency(a) - urgency(b) || a.script.localeCompare(b.script, 'en'));
  return `<section class="chapter" id="workers" aria-labelledby="workers-title">
    <div class="section-heading">
      <h2 id="workers-title">Workers</h2>
      <p>Open a Worker to see its evidence and checks.</p>
    </div>
    ${filters()}
    <p id="results" class="list-status" role="status">${number(entries.length)} Workers</p>
    <div class="worker-list">${entries.map(targetItem).join('')}</div>
    <p id="no-results" class="empty" hidden>No Workers match these filters.</p>
    <div class="pagination" id="pagination" hidden>
      <div class="field"><label for="page-size">Workers per page</label>
        <select id="page-size"><option>20</option><option>50</option><option>100</option><option value="all">All</option></select>
      </div>
      <div class="page-controls" aria-label="Worker pages">
        <button type="button" id="previous">Previous</button>
        <span id="page-label"></span>
        <button type="button" id="next">Next</button>
      </div>
    </div>
  </section>`;
}
