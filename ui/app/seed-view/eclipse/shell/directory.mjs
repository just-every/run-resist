import {button,el,human,icon,number} from '../../dom.mjs';
import {deployedWorkers} from './detail.mjs';
import {count} from './measure.mjs';

const columns = ['Worker / seed','Category','Country coverage','Edge requests'];

export function analyticsDirectory(onSeed) {
  const input = Object.assign(el('input'),{type:'search',placeholder:'Find a Worker…'});
  input.setAttribute('aria-label','Filter Workers');
  const search = el('label','search ecl-directory-search',icon('search'),input);
  const total = el('span','ecl-directory-count');
  const body = el('tbody');
  const table = el('table','',el('thead','',el('tr','',columns.map(value => el('th','',value)))),body);
  const wrap = el('div','table-wrap',table);
  const empty = el('p','subtle');
  const more = button('ecl-small-button','Show more Workers',() => {limit += 50; render();});
  const node = el('section','activity ecl-directory',el('div','activity-head',search,total),wrap,empty,
    el('div','table-footer',more));
  let frame, requests = new Map(), available = false, limit = 50;
  function render() {
    const query = input.value.toLowerCase().trim();
    const targets = frame?.targets ?? [];
    const shown = targets.filter(target => [target.script,target.name,target.seed,target.category].some(value =>
      typeof value === 'string' && value.toLowerCase().includes(query))).sort((a,b) =>
      (a.name ?? a.script).localeCompare(b.name ?? b.script) || a.script.localeCompare(b.script));
    const before = body.contains(document.activeElement) ? document.activeElement.dataset.worker : null;
    const controls = new Map();
    body.replaceChildren(...shown.slice(0,limit).map(target => {
      const name = target.name ?? target.seed ?? target.script;
      const pick = button('row-link','Focus ' + name,() => onSeed(target.script),
        el('span','worker-id',name,name !== target.script ? el('small','',target.script) : null),icon('arrow'));
      pick.dataset.worker = target.script;
      controls.set(target.script,pick);
      const coverage = target.observable === true ? 'Available' : target.observable === false ? 'Unavailable' : 'Unknown';
      const value = requests.get(target.script) ?? (available && target.observable === true ? 0 : null);
      return el('tr','',el('td','',pick),el('td','',human(target.category)),el('td','',coverage),
        el('td','',count(value)));
    }));
    if (before) (controls.get(before) ?? input).focus({preventScroll:true});
    wrap.hidden = !shown.length;
    empty.hidden = !!shown.length;
    empty.textContent = query ? 'No Workers match this search.' : 'No attributed Workers are available in this reader.';
    more.parentElement.hidden = shown.length <= limit;
    const deployed = frame ? deployedWorkers(frame) : null;
    total.textContent = number(shown.length) + (shown.length === 1 ? ' Worker' : ' Workers') +
      (Number.isFinite(deployed) && deployed !== shown.length ? ' · ' + number(deployed) + ' deployed' : '');
  }
  input.addEventListener('input',() => {limit = 50; render();});
  return {
    node,
    update(next) {
      frame = next;
      requests = new Map();
      const origins = next.origins;
      available = origins?.state === 'ready' || origins?.state === 'partial';
      if (available) {
        for (const row of origins.rows ?? []) requests.set(row.script,(requests.get(row.script) ?? 0) + row.count);
      }
      render();
    },
    clear() {input.value = ''; limit = 50;},
  };
}
