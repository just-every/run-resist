import {button, clock, day, el, human, icon, link, note, number, ready, stamp, words} from './dom.mjs';
import {eventDetail, eventName, eventScope, eventTone} from './evidence.mjs';

function table(headings, label) {
  const head = el('thead','',el('tr','',headings.map(heading => el('th','',heading))));
  const body = el('tbody');
  const wrap = el('div','table-wrap',el('table','',head,body));
  wrap.setAttribute('aria-label',label);
  return {body,wrap};
}
function select(label, options) {
  const field = el('select','table-select',options.map(([value,text]) => Object.assign(el('option','',text),{value})));
  field.setAttribute('aria-label',label);
  return field;
}
function searchField(label) {
  const input = el('input');
  input.type = 'search';
  input.placeholder = label + '…';
  input.setAttribute('aria-label',label);
  return {input,node:el('label','search table-search',icon('search'),input)};
}
const cell = content => el('td','',content);

export function activityTable({preview = false, onEvent}) {
  const {body,wrap} = table(['Time (UTC)','Application','Event','Evidence','Channel'], 'Activity records');
  const {input,node:search} = searchField('Search events');
  const type = select('Filter by event channel',[['','All channels']]);
  const order = select('Sort events',[['new','Newest first'],['old','Oldest first']]);
  const empty = note('');
  const more = button('text-button','Show more events',() => {limit += 40; draw();});
  const foot = el('div','table-footer',more);
  const title = el('h2','eyebrow',preview ? 'Incidents & activity' : 'Event ledger');
  const header = el('div','activity-head',title,search,el('div','filters',type,order));
  const node = el('section','activity event-ledger',header,wrap,empty,foot);
  let records = [], limit = 40;
  function draw() {
    const q = input.value.trim().toLowerCase();
    const rows = records.filter(row => (!type.value || row.type === type.value) &&
      [row.script,eventName(row),eventDetail(row),row.type].some(str => String(str ?? '').toLowerCase().includes(q)));
    if (order.value === 'old') rows.reverse();
    const shown = rows.slice(0,preview ? 5 : limit);
    body.replaceChildren(...shown.map(row => {
      const time = el('time','time-cell',clock(row.at),el('small','',day(row.at)));
      time.title = stamp(row.at);
      if (Number.isFinite(row.at)) time.dateTime = new Date(row.at).toISOString();
      const buttonName = eventName(row);
      const action = button('row-link',buttonName + ' · ' + eventScope(row),() => onEvent(row),buttonName);
      const tr = el('tr','',cell(time),cell(el('span','app-name',el('i','ring'),eventScope(row))),cell(action),
        cell(el('span','event-details',eventDetail(row))),cell(el('span','channel',el('i','dot '+eventTone(row)),human(row.type))));
      tr.addEventListener('click',event => {if (!event.target.closest('button')) onEvent(row);});
      return tr;
    }));
    wrap.hidden = !shown.length;
    empty.hidden = !!shown.length;
    empty.textContent = records.length ? 'No events match these filters.' : 'No activity receipts at this time.';
    if (preview) foot.replaceChildren(link('Open activity','activity'));
    else more.hidden = rows.length <= limit;
    foot.hidden = preview ? false : more.hidden;
  }
  input.oninput = draw;
  type.onchange = draw;
  order.onchange = draw;
  return {node, update(rows) {
    records = rows;
    const types = [...new Set(rows.map(row => row.type))].sort();
    const selected = type.value;
    type.replaceChildren(Object.assign(el('option','','All channels'),{value:''}),...types.map(value =>
      Object.assign(el('option','',human(value)),{value})));
    type.value = types.includes(selected) ? selected : '';
    draw();
  }};
}
export function seedsTable(onSeed) {
  const {body,wrap} = table(['Worker / seed','Enrollment','Observation','Real-time','Enforcement','Requests'], 'Enrolled seeds');
  const {input,node:search} = searchField('Find a seed');
  const filter = select('Filter enrollment',[['','All modes'],['observe','Observe'],['enforce','Enforce']]);
  const finders = {
    'Enforcement ready':t => t.ready?.enforce === true,
    'Real-time ready':t => t.ready?.realTime === true,
    'Coverage gaps':t => t.reasons?.some(r => r !== 'manager-scope') || t.inventoryIssues?.length > 0 || t.telemetry?.admission?.unconfirmedHostPositions?.length > 0,
    'Unknown readiness':t => ['observe','realTime','enforce'].some(key => t.ready?.[key] == null),
    'Used AI in 24h':t => t.agentUsage?.calls > 0,
  };
  const readiness = select('Find Workers by evidence',[['','All evidence'],...Object.keys(finders).map(name => [name,name])]);
  const total = el('span','count-caption');
  const more = button('text-button','Show more seeds',() => {limit += 50; draw();});
  const message = note('');
  const node = el('section','activity seed-ledger',el('div','activity-head',el('h2','eyebrow','Seed inventory'),search,el('div','seed-filters',filter,readiness),total),wrap,message,el('div','table-footer',more));
  let records = [], limit = 50;
  function draw() {
    const query = input.value.trim().toLowerCase();
    const rows = records.filter(t => matchesWorker(t,query) && (!filter.value || t.mode === filter.value) && (!readiness.value || finders[readiness.value](t)));
    total.textContent = number(rows.length) + (rows.length === 1 ? ' Worker' : ' Workers');
    body.replaceChildren(...rows.slice(0,limit).map(t => {
      const pick = button('row-link', 'Inspect ' + t.script,() => onSeed(t.script),el('i','ring'),el('span','worker-id',t.script,t.seed ? el('small','',t.seed + (t.surface ? ' · '+human(t.surface) : '')) : null));
      const tr = el('tr','',cell(pick),cell(human(t.mode)),cell(ready(t.ready?.observe)),cell(ready(t.ready?.realTime)),cell(ready(t.ready?.enforce)),cell(number(t.traffic?.requests)));
      tr.addEventListener('click',event => {if (!event.target.closest('button')) onSeed(t.script);});
      return tr;
    }));
    wrap.hidden = !rows.length;
    more.parentElement.hidden = limit >= rows.length;
    message.hidden = !!rows.length;
    message.textContent = records.length ? 'No Workers match these filters.' : 'No Workers in this scope.';
  }
  input.oninput = draw;
  filter.onchange = readiness.onchange = draw;
  return {node,update(targets) {records = [...targets].sort((a,b) => a.script.localeCompare(b.script)); draw();}};
}
function matchesWorker(target,query) {
  return [target.script,target.seed,target.surface,target.category,target.name].some(value =>
    typeof value === 'string' && (value.toLowerCase().includes(query) || words(value).toLowerCase().includes(query)));
}
export function mountSearch(container,onSeed) {
  const {input,node} = searchField('Search applications');
  node.className = 'search global-search';
  input.autocomplete = 'off';
  const results = el('div','search-results');
  results.id = 'seed-search-results';
  results.hidden = true;
  input.setAttribute('aria-controls',results.id);
  input.setAttribute('aria-expanded','false');
  container.append(node,results);
  let targets = [];
  function close() {results.hidden = true; input.setAttribute('aria-expanded','false');}
  function pick(script) {close(); input.value = ''; onSeed(script);}
  function draw() {
    const query = input.value.toLowerCase().trim();
    if (!query) {close(); return;}
    const rows = targets.filter(t => matchesWorker(t,query)).slice(0,12);
    results.replaceChildren(...rows.map(t => button('search-result','Inspect '+t.script,() => pick(t.script),
      el('i','ring'),el('span','',t.script),el('small','',human(t.mode ?? t.category)))));
    if (!rows.length) results.append(note('No matching applications.'));
    results.hidden = false; input.setAttribute('aria-expanded','true');
  }
  input.oninput = draw;
  input.onfocus = draw;
  container.addEventListener('keydown',event => {
    if (event.key === 'Escape') {input.focus(); close(); return;}
    const hits = [...results.querySelectorAll('button')];
    if (results.hidden || !hits.length) return;
    const index = hits.indexOf(document.activeElement);
    if (['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? index+1 : index-1;
      hits[(next+hits.length)%hits.length].focus();
    } else if (event.key === 'Enter' && document.activeElement === input) {
      event.preventDefault(); hits[0].click();
    }
  });
  container.addEventListener('focusout',event => {if (!container.contains(event.relatedTarget)) close();});
  function update(values) {
    targets = values;
    if (!results.hidden && document.activeElement === input) draw();
  }
  update.clear = () => {targets = []; input.value = ''; results.replaceChildren(); close();};
  return update;
}
