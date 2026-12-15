import './shell/eclipse.css';
import './shell/operations.css';
import {activityTable,seedsTable} from '../collections.mjs';
import {button,el,icon,stamp} from '../dom.mjs';
import {evidence} from '../evidence.mjs';
import {inspector} from '../inspector.mjs';
import {mountUsage} from '../usage/index.mjs';
import {eclipseField} from './field.mjs';
import {originExplorer,originModel} from './origins.mjs';
import {consoleHeader,eclipseMast,routeTitle} from './shell/chrome.mjs';
import {focusInspector,stageReadout} from './shell/detail.mjs';
import {analyticsDirectory} from './shell/directory.mjs';
import {accessDeadline,accessProblem,isTime,readerPolling,viewStatus} from './shell/feed.mjs';
import {historyControls} from './shell/history.mjs';
import {activeWindow,atCursor,scopeLabel} from './shell/measure.mjs';
import {mountIntegrity} from './shell/integrity.mjs';
import {hostedStandby} from './shell/standby.mjs';
import {fieldToolbar} from './shell/toolbar.mjs';

function hostedEvidenceState(frame) {
  if (frame?.defender) return null;
  if (frame?.feed?.state === 'connecting') return 'waiting';
  if (frame?.feed?.state === 'unavailable' && !isTime(frame.origins?.inventoryAt)) return 'unavailable';
  return null;
}

export function mountEclipse(root,initial,{hosted = false,unavailable = false} = {}) {
  document.documentElement.dataset.eclipse = '';
  if (hosted && initial?.source === 'deployment-integrity') return mountIntegrity(root,initial);
  const unconfigured = hosted && root.dataset.collector !== 'true' && initial === null;
  const {source,scope} = initial ?? {source:'analytics',scope:'account'};
  const emptyFrame = () => ({version:1,source,scope,targets:[],asOf:null,feed:{state:'unavailable'}});
  const analytics = source === 'analytics';
  const manager = source === 'manager';
  const routes = analytics ? ['defence','seeds'] : ['defence','activity','seeds','usage'];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  const initialState = hosted ? hostedEvidenceState(initial) : null;
  let estate = initial && !initialState ? initial : emptyFrame(), frame = estate, displayed = estate;
  let recording = null, selected = null, country = null, cursor = null;
  let waiting = initial === null || initialState !== null;
  let failed = waiting && (unavailable || initialState === 'unavailable');
  let locked = false, ended = false, motion = !reduced.matches;
  let route, status, leaseTimer;
  let managerReaderExpiry = estate.targets[0]?.readerExpiresAt ?? null;
  let managerDeadline = manager ? accessDeadline(initial) : null;

  const go = name => {if (location.hash !== '#' + name) location.hash = name;};
  const header = consoleHeader(routes,{
    onSeed:script => focusWorker(script,true),onRecording:switchRecording,onHosted:() => receipts?.hosted(),hosted,analytics,
    businessName:root.dataset.business,
  });
  delete root.dataset.business;
  header.defender?.update(estate,performance.getEntriesByType('navigation')[0]?.requestStart ?? 0);
  const mast = eclipseMast();
  const stage = el('section','ecl-stage');
  stage.setAttribute('aria-label','Resist signal field');
  const tools = fieldToolbar(stage,{analytics,onMotion:() => {motion = !motion; updateField();}});
  const fieldHost = el('div','ecl-field-host');
  let field;
  function useField() {
    return field ??= eclipseField(fieldHost,{
      onSeed:script => focusWorker(script === selected ? null : script),
      onCountry:code => focusCountry(code),
    });
  }
  const deck = el('div','ecl-deck');
  const originHost = el('section','ecl-origin-host');
  originHost.setAttribute('aria-label','Country evidence');
  const explorer = analytics ? originExplorer(originHost,{onCountry:code => focusCountry(code)}) : null;
  const receipts = analytics ? null : inspector(script => {
    if (script) {selected = script; updateField();}
  });
  const openCoverage = () => {
    if (!analytics) {receipts.coverage(); return;}
    focus.openCoverage();
  };
  const focus = focusInspector({onInspect:script => receipts?.seed(script),onCoverage:openCoverage});
  const readout = stageReadout({
    onCoverage:openCoverage,
    onClearCountry:() => {focusCountry(null); tools.node.querySelector('summary').focus();},
    onClearSeed:() => {focusWorker(null); readout.focus.querySelector('.ecl-small-button').focus();},
    onDirectory:() => go('seeds'),
    onCountries:() => void reachCountries(),
  });
  const history = analytics ? null : historyControls(at => {cursor = at; render(false);});
  stage.append(el('div','ecl-stage-bar',readout.focus,tools.node),fieldHost,readout.note);
  const wide = matchMedia('(min-width: 900px)');
  function placeMetrics() {
    const full = document.fullscreenElement === stage;
    header.placeStatus(full ? readout.note : null);
    const inMast = wide.matches && !full;
    if (inMast && readout.footprint.parentElement !== mast.readings) mast.readings.prepend(readout.footprint);
    else if (!inMast && readout.footprint.parentElement !== stage) stage.insertBefore(readout.footprint,readout.note);
  }
  placeMetrics();
  wide.addEventListener('change',placeMetrics,{signal});
  document.addEventListener('fullscreenchange',placeMetrics,{signal});
  if (history) stage.append(history.node);
  const ledger = analytics ? null : activityTable({onEvent:row => receipts.event(row)});
  const recent = analytics ? null : activityTable({preview:true,onEvent:row => receipts.event(row)});
  const compactSlot = analytics ? null : el('div','ecl-compact-usage');
  const usageSlot = analytics ? null : el('div','full-usage');
  deck.append(analytics ? originHost : el('div','ecl-operations-deck',recent.node,compactSlot),focus.node);
  const back = button('ecl-text-button ecl-back','Return to current scope',() => switchRecording(null),
    icon('arrow'),'Return to current scope');
  const defence = el('main','ecl-main ecl-defence',back,mast.node,stage,deck);
  const directory = analytics ? analyticsDirectory(script => focusWorker(script,true)) : seedsTable(script => receipts.seed(script));
  const pageHeading = el('h1','page-title');
  const pageCaption = el('p','ecl-kicker');
  const other = el('main','ecl-main detail-page',el('div','page-heading',pageCaption,pageHeading),directory.node,ledger?.node,usageSlot);
  const blockedHeader = el('p','ecl-kicker');
  const blockedTitle = el('h1','page-title','Evidence unavailable');
  const blockedText = el('p','ecl-blocked-text');
  const standby = hosted ? hostedStandby(root.dataset.hosting) : null;
  const blocked = standby?.node ?? el('main','ecl-main ecl-blocked',blockedHeader,blockedTitle,blockedText);
  for (const node of [defence,other,blocked]) node.tabIndex = -1;
  const footerTime = el('span');
  const footer = el('footer','ecl-footer',el('span','','Resist · Private console'),footerTime);
  root.replaceChildren(header.node,defence,other,blocked,footer);

  const usage = analytics ? [] : [
    mountUsage(compactSlot,{frame,compact:true,onOpen:() => go('usage')}),
    mountUsage(usageSlot,{frame}),
  ];

  function focusWorker(script, navigate = false) {
    selected = frame.targets.some(target => target.script === script) ? script : null;
    if (navigate && route !== 'defence') {
      go('defence');
      requestAnimationFrame(() => defence.focus({preventScroll:true}));
    }
    updateField();
  }

  async function reachCountries() {
    if (document.fullscreenElement === stage) await document.exitFullscreen().catch(() => {});
    originHost.tabIndex = -1;
    originHost.focus({preventScroll:true});
    originHost.scrollIntoView({block:'nearest'});
  }

  function focusCountry(code) {
    if (!analytics) return;
    country = country === code ? null : code;
    updateField();
  }

  function switchRecording(index) {
    if (index !== null && !estate.recordings?.[index]?.frame) return;
    recording = index === null ? null : estate.recordings[index];
    frame = recording?.frame ?? estate;
    selected = country = cursor = null;
    history?.stop();
    receipts?.close();
    go('defence');
    render();
  }

  function displayPage() {
    const hash = location.hash.slice(1);
    const next = routes.includes(hash) ? hash : 'defence';
    const changed = route !== next;
    route = next;
    const concealed = locked || waiting;
    defence.hidden = concealed || route !== 'defence';
    other.hidden = concealed || route === 'defence';
    blocked.hidden = !concealed;
    if (standby) standby.set(ended ? 'ended' : waiting ? failed ? 'unavailable' : unconfigured ? 'off' : 'waiting' : null);
    else if (waiting) {
      blockedHeader.textContent = 'Private reader';
      blockedTitle.textContent = failed ? 'Evidence unavailable' : 'Waiting for evidence';
      blockedText.textContent = failed ? 'Resist could not read the stored evidence. It will check again.' :
        'Resist will open when its scheduled collector stores a reading.';
    }
    back.hidden = recording === null;
    directory.node.hidden = route !== 'seeds';
    if (ledger) ledger.node.hidden = route !== 'activity';
    if (usageSlot) usageSlot.hidden = route !== 'usage';
    pageHeading.textContent = routeTitle[route] ?? '';
    pageCaption.textContent = recording?.label ?? scopeLabel(frame);
    header.update(estate,displayed,route,concealed);
    field?.setVisible(!defence.hidden && !document.hidden);
    if (defence.hidden || document.hidden) {tools.deactivate(); history?.stop();}
    if (changed) window.scrollTo({top:0,behavior:'instant'});
  }

  const feedStatus = () => unconfigured && waiting && !failed ?
    {label:'Collection off',tone:'blue',stale:true} : viewStatus(frame,{failed,locked,ended,waiting,replay:cursor !== null});

  function updateField() {
    const target = displayed.targets.find(item => item.script === selected);
    const feed = feedStatus();
    const model = originModel(displayed,{selected,country,motion:motion && !document.hidden && !feed.stale,stale:feed.stale});
    const origins = displayed.origins;
    const originState = origins?.state === 'partial' && origins.covered === 0 ? 'unavailable' : origins?.state ?? null;
    const staleOrigins = feed.stale && ['ready','partial'].includes(originState);
    if (!locked && !waiting) useField().update({...model,originState:staleOrigins ? 'stale' : originState,
      recording:recording !== null || cursor !== null});
    tools.update(motion);
    explorer?.update(model);
    focus.update(displayed,model,target);
    readout.update(displayed,model,target,feed);
    mast.update(displayed,activeWindow(displayed,target),recording?.label ?? (cursor !== null ? 'Evidence history' : null));
    tickStatus();
  }

  function tickStatus() {
    status = feedStatus();
    const checkedAt = failed || locked || waiting || recording || cursor !== null ? null : frame.feed?.checkedAt ?? frame.asOf;
    header.status(status,checkedAt,ended);
    footerTime.textContent = locked || waiting ? '' : 'Frame read · ' + stamp(frame.asOf);
    mast.tick();
  }

  function render(newFrame = true) {
    const active = document.activeElement;
    const area = active?.closest('main,.ecl-header');
    const label = active?.getAttribute('aria-label');
    const sharedFocus = !locked && area && label && active instanceof HTMLButtonElement;
    if (!frame.targets.some(target => target.script === selected)) selected = null;
    const all = analytics ? [] : evidence(frame);
    if (history && newFrame) cursor = history.update(frame,all,cursor);
    displayed = atCursor(frame,cursor);
    const rows = cursor === null ? all : all.filter(row => row.at <= cursor);
    ledger?.update(rows);
    recent?.update(rows);
    receipts?.update(displayed,rows);
    if (newFrame) {
      directory.update(analytics ? frame : frame.targets);
      usage.forEach(item => item.update(locked ? null : frame,{isolated:!!recording || !!frame.replay}));
    }
    updateField();
    displayPage();
    if (sharedFocus && !active.isConnected) {
      const next = [...area.querySelectorAll('button[aria-label]')].find(button =>
        button.getAttribute('aria-label') === label && button.getClientRects().length);
      next?.focus({preventScroll:true});
    }
  }

  function clearEvidence() {
    header.defender?.update(null);
    receipts?.purge();
    field?.dispose();
    field = null;
    directory.clear?.();
    const countrySearch = hosted ? originHost.querySelector('input[type="search"]') : null;
    if (countrySearch) countrySearch.value = '';
    selected = country = cursor = recording = null;
    estate = frame = emptyFrame();
  }

  function lock(text,terminal = false) {
    waiting = false;
    locked = true;
    ended = terminal;
    clearTimeout(leaseTimer);
    clearEvidence();
    blockedHeader.textContent = terminal ? 'Private read session' : 'Manager reader';
    blockedTitle.textContent = terminal && hosted ? 'Session ended' : 'Evidence unavailable';
    blockedText.textContent = text;
    render();
  }

  function waitForFrame(couldNotRead = false) {
    if (waiting && failed === couldNotRead) return;
    waiting = true;
    failed = couldNotRead;
    clearEvidence();
    render();
  }

  function received(next,requestStart) {
    const nextState = hosted ? hostedEvidenceState(next) : null;
    if (nextState) {waitForFrame(nextState === 'unavailable'); return;}
    header.defender?.update(next,requestStart);
    const stableAnalytics = analytics && !failed && !locked && !waiting &&
      JSON.stringify([frame.scopeMode,frame.origins,frame.targets]) === JSON.stringify([next.scopeMode,next.origins,next.targets]);
    waiting = false;
    failed = false;
    if (manager) {
      const denied = accessProblem(next);
      if (denied) {lock(denied); return;}
      const readerExpiresAt = next.targets[0]?.readerExpiresAt;
      if (isTime(readerExpiresAt)) managerReaderExpiry = isTime(managerReaderExpiry) ?
        Math.min(managerReaderExpiry,readerExpiresAt) : readerExpiresAt;
      if (isTime(next.targets[0]?.validUntil)) managerDeadline = accessDeadline(next,managerReaderExpiry);
      else {
        if (isTime(managerReaderExpiry)) managerDeadline = isTime(managerDeadline) ?
          Math.min(managerDeadline,managerReaderExpiry) : managerReaderExpiry;
        if (locked && isTime(managerDeadline)) return;
      }
      if (expireManager()) return;
    }
    locked = false;
    if (manager) armManager();
    estate = next;
    if (!recording) frame = next;
    if (stableAnalytics) {
      displayed = frame;
      tick();
    } else render();
  }

  function disconnected() {
    if (hosted) {waitForFrame(true); return;}
    failed = true;
    header.defender?.update(null);
    if (manager) lock('The local manager reader disconnected. Waiting for an authorized read.');
    else updateField();
  }

  function expireManager() {
    const now = Date.now();
    if (isTime(managerReaderExpiry) && managerReaderExpiry <= now) {
      lock('The manager reader has expired. Open a newly issued reader.');
      return true;
    }
    if (isTime(managerDeadline) && managerDeadline <= now) {
      lock('The manager grant has expired. Waiting for a fresh authorized read.');
      return true;
    }
    return false;
  }

  function armManager() {
    clearTimeout(leaseTimer);
    if (!isTime(managerDeadline)) return;
    const wait = Math.min(2_147_483_647,Math.max(managerDeadline - Date.now(),0));
    leaseTimer = setTimeout(() => {
      if (!ended && !locked && !expireManager()) armManager();
    },wait);
  }

  function tick() {
    if (ended || manager && !locked && expireManager()) return;
    const previous = status;
    tickStatus();
    if (previous?.label !== status.label || previous?.stale !== status.stale) updateField();
  }

  if (manager && accessProblem(initial)) lock(accessProblem(initial));
  else {
    if (manager) armManager();
    render();
  }
  const reader = readerPolling(source,{
    hosted,onFrame:received,onWaiting:() => waitForFrame(),onFailure:disconnected,
    onEnd:() => {
      clearInterval(clock);
      lock(hosted ? 'Sign in again with your owner key or from your Run Edit Run Business.' :
        'This reader session has ended. Open a new session from the command line.',true);
    },
  });
  const clock = setInterval(tick,1000);
  reduced.addEventListener('change',event => {if (!ended) {motion = !event.matches; updateField();}},{signal});
  window.addEventListener('hashchange',() => {if (!ended) displayPage();},{signal});
  window.addEventListener('focus',() => {header.defender?.expire(); tick();},{signal});
  window.addEventListener('online',() => void reader.read(),{signal});
  window.addEventListener('offline',() => {if (!ended) disconnected();},{signal});
  document.addEventListener('visibilitychange',() => {
    if (ended) return;
    header.defender?.expire();
    tick();
    displayPage();
    updateField();
    if (!document.hidden) void reader.read();
  },{signal});
  window.addEventListener('pagehide',event => {
    if (event.persisted) {
      if (hosted && !ended) {reader.pause(); waitForFrame();}
      if (manager && !ended) lock('Rechecking the manager reader.');
      return;
    }
    clearInterval(clock);
    clearTimeout(leaseTimer);
    lifecycle.abort();
    reader.dispose();
    field?.dispose();
    explorer?.dispose();
    receipts?.dispose();
    history?.stop();
    tools.dispose();
    header.dispose();
    usage.forEach(item => item.dispose());
  },{signal});
  window.addEventListener('pageshow',event => {
    if (event.persisted && !ended) reader.resume();
  },{signal});
}
