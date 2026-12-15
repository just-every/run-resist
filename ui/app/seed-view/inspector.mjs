import {button,el,eyebrow,facts,human,icon,note,number,ready,stamp} from './dom.mjs';
import {coverageContent,hostedContent} from './estate-inspection.mjs';
import {eventName,eventScope} from './evidence.mjs';

function section(title, ...children) {return el('section','inspect-section',eyebrow(title),children);}
const historyFields = {holdsApplied:'Holds applied',limitedRequests:'Requests limited',repairs:'Responses repaired',observedResponses:'Responses observed',alerts:'Alerts',released:'Holds released',expired:'Holds expired'};
function rowsFrom(obj, fields) {
  return Object.entries(fields).filter(([key]) => obj?.[key] != null).map(([key,label]) => {
    const value = obj[key];
    return [label,typeof value === 'number' ? number(value) : human(value)];
  });
}
function hostCoverage(target) {
  const adm = target.telemetry?.admission;
  if (!adm || !Array.isArray(adm.unconfirmedHostPositions)) return note(target.mode === 'observe' ?
    'Observation enrollment does not verify an enforcing host.' : 'Host admission evidence is unavailable.');
  const missing = adm.unconfirmedHostPositions;
  const nodes = [facts([['Confirmed hosts', number(adm.confirmedHosts)],['Unconfirmed hosts', number(missing.length)]])];
  if (missing.length) nodes.push(note('Unconfirmed host positions: ' + missing.map(n => '#' + n).join(', ') + '.'));
  return nodes;
}
function targetContent(t,frame,records,onEvent) {
  const tel = t.telemetry ?? {};
  const history = rowsFrom(t.history,historyFields);
  const usage = t.agentUsage;
  const usageRows = usage ? [
    ['Model calls',number(usage.calls)],['Accepted decisions',number(usage.acceptedDecisions)],
    ['Model failures',number(usage.failures)],['Budget skips',number(usage.budgetSkips)],
    ['Average model latency',Number.isFinite(usage.averageModelLatencyMs) ? number(usage.averageModelLatencyMs)+' ms' : 'Unknown'],
    ['Input tokens',number(usage.inputTokens)],['Output tokens',number(usage.outputTokens)],
    ['Gross model estimate',Number.isFinite(usage.estimateUsd) ? new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6}).format(usage.estimateUsd) : 'Unknown'],
    ['Estimate basis',human(usage.estimateStatus)],['Meter coverage',human(usage.coverage)],
  ] : null;
  const gaps = [...new Set([...(t.reasons ?? []),...(t.inventoryIssues ?? [])])];
  const receipts = records.filter(row => row.script === t.script).slice(0,8);
  const rows = [...(t.seed ? [['Catalogue seed',t.seed]] : []),...(t.surface ? [['Surface',human(t.surface)]] : []),...(t.category ? [['Category',human(t.category)]] : []),['Enrollment',human(t.mode)],['Check receipt',human(t.status)],['Observation',ready(t.ready?.observe)],
    ['Real-time telemetry',ready(t.ready?.realTime)],['Enforcement',ready(t.ready?.enforce)],['Inventory',human(t.inventory)],['Serving deployment',human(t.serving)],
    ['Active holds',number(t.holds)],['Paused',t.paused == null ? 'Unknown' : t.paused ? 'Yes' : 'No']];
  return [
    note('Target evidence as of ' + stamp(t.checkedAt ?? frame.asOf) + '.'),
    section('Readiness',facts(rows)),
    section('Host coverage',hostCoverage(t),gaps.length ? el('ul','reason-list',gaps.map(g => el('li','',human(g)))) : null),
    section('Telemetry',facts([['Periodic observation',human(tel.periodic?.state)],['Edge',human(tel.edge?.state)],
      ['Tail',human(tel.tail?.state)],['Perimeter',human(tel.perimeter)],['Grant valid until',t.validUntil > 0 ? stamp(t.validUntil) : 'Unknown']])),
    section('Worker traffic',facts([['Measurement',human(t.traffic?.state)],['Requests',number(t.traffic?.requests)],['Errors',number(t.traffic?.errors)]]),
      Number.isFinite(t.traffic?.start) ? note(stamp(t.traffic.start) + ' to ' + stamp(t.traffic.end)) : null),
    section('Agent usage · 24h',usageRows ? facts(usageRows) : note('No Worker-level model meter is available for this window.'),
      usageRows ? note(stamp(usage.from) + ' to ' + stamp(usage.to)) : null),
    history.length ? section('Recorded outcomes',facts(history)) : null,
    receipts.length ? section('Related receipts',receipts.map(row => button('inspect-event',eventName(row),() => onEvent(row),
      el('span','',eventName(row)),el('small','',stamp(row.at)),icon('next')))) : null,
  ];
}
function eventContent(row,frame,onSeed) {
  const fields = rowsFrom(row,{type:'Channel',source:'Source',origin:'Decision origin',receipt:'Receipt',outcome:'Outcome',model:'Model result',
    count:'Recorded count',requests:'Requests',reportedTargets:'Reporting Workers',noRowTargets:'Workers without a row',errors:'Errors',denials:'Origin denials',limited:'Requests limited',elapsedMs:'Elapsed milliseconds',reason:'Assessment basis',status:'HTTP status'});
  if (row.type === 'model' && (row.kind === 'model-started' || row.kind === 'model-completed')) fields.push(['Model',human(row.provider ?? frame.replay?.provider) + ' · on-device']);
  return [section('Event evidence',facts([['Scope',eventScope(row)],['Recorded at',stamp(row.at)],...fields,
    ...(Number.isFinite(row.start) ? [['Window opened',stamp(row.start)]] : [])])),
    frame.targets?.some(t => t.script === row.script) ? button('inspect-target','Inspect seed '+row.script,() => onSeed(row.script),'Inspect seed',icon('arrow')) : null];
}
export function inspector(onSelect) {
  const title = el('h2','inspect-title');
  title.id = 'evidence-title';
  const overline = el('p','eyebrow');
  const content = el('div','inspect-body');
  const dialog = el('dialog','inspect');
  dialog.setAttribute('aria-labelledby',title.id);
  const close = button('round-button','Close evidence',() => dialog.close(),icon('close'));
  dialog.append(el('div','inspect-head',el('div','',overline,title),close),content);
  document.body.append(dialog);
  dialog.onclick = e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  };
  let frame, records, current, opener;
  dialog.addEventListener('close',() => {
    // The close event can arrive after the user has focused their next control.
    const active = document.activeElement;
    if (dialog.open || (active && active !== document.body && active !== document.documentElement &&
        !dialog.contains(active) && active.getClientRects().length)) return;
    if (!opener || opener.isConnected && opener.getClientRects().length) return;
    const label = opener.getAttribute('aria-label');
    const replacement = [...document.querySelectorAll('button[aria-label]')].find(node =>
      label && node.getAttribute('aria-label') === label && node.getClientRects().length);
    (replacement ?? document.querySelector('.primary-nav [aria-current]'))?.focus({preventScroll:true});
  });
  function show(kind,key,refresh = false) {
    current = {kind,key};
    const target = kind === 'target' && frame.targets?.find(t => t.script === key);
    const row = kind === 'event' && records.find(entry => entry.id === key);
    const general = kind === 'coverage' || kind === 'hosted';
    if (!general && !target && !row) { if(dialog.open) dialog.close(); return; }
    if (!refresh) onSelect(target?.script ?? row?.script ?? null);
    const scroll = dialog.scrollTop;
    const focused = document.activeElement;
    overline.textContent = kind === 'hosted' ? 'Isolated recording' : kind === 'coverage' ? 'Defence state' : target ? 'Worker inspection' : 'Activity receipt';
    title.textContent = kind === 'hosted' ? 'Hosted canary' : kind === 'coverage' ? 'Coverage evidence' : target?.script ?? eventName(row);
    const body = kind === 'hosted' ? hostedContent(frame.isolated) : kind === 'coverage' ? coverageContent(frame) : target ? targetContent(target,frame,records,entry => show('event',entry.id)) : eventContent(row,frame,script => show('target',script));
    content.replaceChildren(...body.filter(Boolean));
    if (!dialog.open) {opener = document.activeElement; dialog.showModal();}
    if (refresh) {
      if (focused && !focused.isConnected) {
        const label = focused.getAttribute('aria-label');
        const replacement = [...content.querySelectorAll('button')].find(b => label && b.getAttribute('aria-label') === label);
        (replacement ?? close).focus({preventScroll:true});
      }
      dialog.scrollTop = scroll;
    } else {dialog.scrollTop = 0; close.focus({preventScroll:true});}
  }
  return {coverage:() => show('coverage'),hosted:() => show('hosted'),seed:script => show('target',script),event:row => show('event',row.id),
    close() {if (dialog.open) dialog.close();},
    purge() {
      if (dialog.open) dialog.close();
      current = opener = frame = records = null;
      title.textContent = overline.textContent = '';
      content.replaceChildren();
    },
    dispose() {dialog.remove();},
    update(data,rows) {
      frame = data; records = rows;
      if (dialog.open && current) show(current.kind,current.key,true);
    }};
}
