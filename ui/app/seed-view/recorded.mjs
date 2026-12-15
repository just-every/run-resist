import {button,day,el,icon,stamp} from './dom.mjs';
import {activityTable,mountSearch,seedsTable} from './collections.mjs';
import {evidence} from './evidence.mjs';
import {readerEvidence} from './provenance.mjs';
import {perimeterField} from './field.mjs';
import {inspector} from './inspector.mjs';
import {overviewRails} from './overview.mjs';
import {mountUsage} from './usage/index.mjs';

export function mountRecording(root,estate) {
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  let frame = estate, recordIndex = null, cursor = null, route = '';
  let records = [], visibleRecords = [];
  const routes = ['defence','activity','seeds','usage'];
  const recordedStatus = {label:'Recorded',tone:'blue'};
  const label = x => x[0].toUpperCase() + x.slice(1);
  const navigate = name => {location.hash = name;};
  const detail = inspector(script => field.select(script));
  const preview = activityTable({preview:true,onEvent:row => detail.event(row)});
  const ledger = activityTable({onEvent:row => detail.event(row)});
  const directory = seedsTable(script => detail.seed(script));
  const field = perimeterField(script => detail.seed(script),time => {cursor = time; refreshActivity(); refreshStatus();});
  const rails = overviewRails({onCoverage:() => detail.coverage(),onHosted:() => detail.hosted(),onEvent:row => detail.event(row),onRecord:index => switchScope(index)});
  const searchHost = el('div','header-search');
  const search = mountSearch(searchHost,script => detail.seed(script));
  const brand = el('a','brand','RESIST',el('b','brand-dot'));
  brand.href = '#defence'; brand.setAttribute('aria-label','Resist home');
  const navLinks = routes.map(name => Object.assign(el('a','',label(name)),{href:'#'+name}));
  const nav = el('nav','primary-nav',navLinks); nav.setAttribute('aria-label','Main navigation');
  const feedLabel = el('small');
  const modeLabel = el('strong');
  const state = el('div','feed-state recorded-status',el('i','dot blue'),el('span','',modeLabel,feedLabel));
  const scopeBack = el('button','return-estate','Return to estate');
  scopeBack.onclick = () => switchScope(null);
  const sessionSummary = el('summary','session-summary',state);
  sessionSummary.setAttribute('aria-label','View session sources');
  const sessionMenu = el('div','session-menu');
  const sources = el('details','session-picker',sessionSummary,sessionMenu);
  const header = el('header','topbar',brand,searchHost,nav,sources);
  document.addEventListener('pointerdown',e => {if (!sources.contains(e.target)) sources.open = false;},{signal});
  sources.addEventListener('keydown',e => {if (e.key === 'Escape') {sources.open = false; sessionSummary.focus();}});
  function displaySources() {
    const recordings = estate.recordings ?? [];
    const choose = (name, action, sub) => button('session-option',name,() => {sources.open = false; action();},
      el('strong','',name),el('small','',sub));
    sessionMenu.replaceChildren(el('p','eyebrow','Session sources'),
      choose('Current scope',() => switchScope(null),'Recorded estate'),
      ...recordings.map((item,i) => choose(item.label,() => switchScope(i),'Isolated replay')),
      estate.isolated ? choose('Hosted canary',() => {if (recordIndex !== null) switchScope(null); detail.hosted();},'Isolated outcome receipt') : '');
  }
  const overview = el('div','dashboard',rails.lead,field.node,rails.left,rails.right);
  const defencePage = el('main','defence-page',overview,preview.node);
  const routeContext = el('div','route-context',scopeBack);
  const routeHeading = el('h1','page-title');
  const routeCaption = el('p','page-caption');
  const usageSlot = el('div','full-usage');
  const otherPage = el('main','detail-page',el('div','page-heading',el('div','',routeCaption,routeHeading)),ledger.node,directory.node,usageSlot);
  const footer = el('footer','console-footer',el('span','footer-brand','RESIST'),el('span','','Defence console'),el('span','footer-time'));
  root.replaceChildren(header,routeContext,defencePage,otherPage,footer);
  const options = {frame,isolated:false,onOpen:() => navigate('usage')};
  const compactUsage = mountUsage(rails.usageSlot,{...options,compact:true});
  const fullUsage = mountUsage(usageSlot,options);
  function switchScope(index) {
    if (index !== null && !estate.recordings?.[index]?.frame) return;
    recordIndex = index;
    frame = index === null ? estate : estate.recordings[index].frame;
    cursor = null; detail.close();
    if (route !== 'defence') navigate('defence');
    renderFrame(true);
  }
  function refreshRails() {
    rails.update({frame,rows:visibleRecords,at:cursor,connection:recordedStatus,catalog:estate.recordings ?? [],recordIndex});
  }
  function refreshActivity() {
    visibleRecords = cursor === null ? records : records.filter(row => row.at <= cursor);
    preview.update(visibleRecords);
    ledger.update(visibleRecords);
    detail.update(frame,visibleRecords);
    refreshRails();
  }
  function refreshStatus() {
    const caption = cursor === null ? recordedStatus.label : 'Replay';
    const reading = readerEvidence(frame,cursor);
    state.dataset.status = caption;
    modeLabel.textContent = reading.mode;
    feedLabel.textContent = reading.source + ' · ' + caption;
    state.title = 'Frame as of ' + stamp(frame.asOf);
    footer.lastElementChild.textContent = 'Frame · ' + stamp(frame.asOf);
  }
  function renderFrame(reset = false) {
    records = evidence(frame);
    field.update(frame,records,reset);
    cursor = field.cursor;
    refreshActivity();
    search(frame.targets);
    directory.update(frame.targets);
    const isolated = recordIndex !== null || !!frame.replay;
    compactUsage.update(frame,{isolated});
    fullUsage.update(frame,{isolated});
    displaySources(); refreshStatus(); showPage();
  }
  function showPage() {
    const name = location.hash.slice(1);
    const next = routes.includes(name) ? name : 'defence';
    const changed = route !== next;
    route = next;
    navLinks.forEach((a,i) => {
      if (routes[i] === next) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
    defencePage.hidden = route !== 'defence';
    otherPage.hidden = route === 'defence';
    routeContext.hidden = recordIndex === null;
    ledger.node.hidden = route !== 'activity';
    directory.node.hidden = route !== 'seeds';
    usageSlot.hidden = route !== 'usage';
    routeHeading.textContent = {activity:'Activity ledger',seeds:'Seed directory',usage:'Usage & cost'}[route] ?? '';
    routeCaption.textContent = (recordIndex !== null ? estate.recordings[recordIndex].label : label(frame.scope ?? 'Target') + ' scope') + ' · ' + day(frame.asOf);
    field.setVisible(!defencePage.hidden);
    if (changed) window.scrollTo({top:0,behavior:'instant'});
  }
  window.addEventListener('hashchange',showPage,{signal});
  renderFrame(true);
  window.addEventListener('pagehide',e => {
    if (e.persisted) return;
    lifecycle.abort();
    field.dispose(); detail.dispose(); compactUsage.dispose(); fullUsage.dispose();
  },{signal});
}
