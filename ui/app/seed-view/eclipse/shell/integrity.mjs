import './integrity.css';
import {marks} from '../../../defence-studio/marks/index.mjs';
import {el,icon,stamp} from '../../dom.mjs';
import {consoleHeader} from './chrome.mjs';
import {isTime,readerPolling} from './feed.mjs';
import {hostedStandby} from './standby.mjs';

const findings = {
  changed:['Changed','Compare the current release with the approved deployment before updating the record.'],
  unavailable:['Unavailable','Resist could not reach the app or read its health check. Check the app and its connection.'],
  unverified:['Unverified','The app did not return a complete, verifiable deployment identity. Review its deployment record.'],
  matched:['Matched','The version, source revision and fingerprint match the approved deployment.'],
};

const states = {
  waiting:['First check pending','The app list is configured. Results appear after the first scheduled check.'],
  inactive:['Checks inactive','Ask your Business manager to confirm the pairing, approved apps and permission to check deployments.'],
  stale:['Checks expired','The last results are too old to use. Check the scheduled job and the Business authorization.'],
  unavailable:['Checks unavailable','Resist could not load the current results. It will check again automatically.'],
};

function appRow({script,seed,state}) {
  const mark = Object.hasOwn(marks,seed) && marks[seed];
  const image = mark ? Object.assign(el('img'),{src:mark.src,alt:''}) : icon('layers');
  const [label,detail] = findings[state];
  const name = el('span','ecl-app-name',el('strong','',mark?.name || seed),el('small','',script));
  const status = el('span','ecl-app-state',icon(state === 'matched' ? 'check' : 'alert'),label);
  const summary = el('summary','',el('span','ecl-app-mark',image),name,status,icon('next'));
  const row = el('details','ecl-app-row',summary,el('p','',detail));
  row.dataset.state = state;
  row.dataset.script = script;
  return row;
}

function deploymentView() {
  const summary = el('p','ecl-check-summary');
  summary.setAttribute('role','status');
  const stampLine = el('p','ecl-check-time');
  const hero = el('div','ecl-check-hero',el('div','',el('p','ecl-kicker','Private console'),
    el('h1','ecl-standby-heading','Deployment checks'),summary,stampLine),el('div','ecl-standby-orb'));
  const rows = el('section','ecl-apps');
  rows.setAttribute('aria-label','App deployments');
  const note = el('p','ecl-check-note','Resist compares each app with its approved deployment. These checks do not measure traffic or block requests.');
  const node = el('main','ecl-main ecl-checks',hero,rows,note);
  let signature;
  function update(state,checkedAt,targets) {
    stampLine.textContent = isTime(checkedAt) ? 'Last check · ' + stamp(checkedAt) : '';
    const next = JSON.stringify([state,targets]);
    if (next === signature) return;
    signature = next;
    if (state !== 'current') {
      summary.textContent = states[state][0];
      rows.replaceChildren(el('p','ecl-check-help',states[state][1]));
      return;
    }
    const attention = targets.filter(target => target.state !== 'matched').length;
    const total = targets.length;
    summary.textContent = (total === 1 ? '1 app' : total + ' apps') + ' · ' +
      (attention ? attention + (attention === 1 ? ' needs attention' : ' need attention') :
        total === 1 ? 'Matched' : 'All matched');
    const order = Object.keys(findings);
    const sorted = [...targets].sort((a,b) => order.indexOf(a.state)-order.indexOf(b.state) || a.script.localeCompare(b.script));
    const selected = document.activeElement?.closest('.ecl-app-row')?.dataset.script;
    const open = new Set(Array.from(rows.querySelectorAll('details[open]'),row => row.dataset.script));
    const items = sorted.map(target => Object.assign(appRow(target),{open:open.has(target.script)}));
    rows.replaceChildren(...items);
    if (selected) items.find(item => item.dataset.script === selected)?.firstElementChild.focus({preventScroll:true});
  }
  return {node,update};
}

export function mountIntegrity(root,initial) {
  const header = consoleHeader([],{hosted:true,businessName:root.dataset.business});
  delete root.dataset.business;
  const view = deploymentView();
  const footer = el('footer','ecl-footer','Resist · Private console');
  root.replaceChildren(header.node,view.node,footer);
  let expiry, deadline, wallDeadline, last, ended = false;
  function show(state,checkedAt = null,targets = []) {
    clearTimeout(expiry);
    deadline = null;
    last = checkedAt;
    const current = state === 'current';
    header.integrity({label:current ? 'Checked' : states[state][0],tone:current || state === 'waiting' ? 'blue' : 'amber'});
    view.update(state,checkedAt,targets);
  }
  function expire() {
    if (deadline !== null && (performance.now() >= deadline || Date.now() >= wallDeadline)) show('stale',last);
  }
  function receive(reading,start) {
    const {status,servedAt,checkedAt,validUntil,targets} = reading;
    if (ended) return;
    if (!['current','waiting','inactive','stale'].includes(status)) return show('unavailable');
    if (status !== 'current') return show(status,checkedAt);
    if (!isTime(checkedAt) || !isTime(servedAt) || checkedAt > servedAt || !isTime(validUntil) ||
      !Array.isArray(targets) || !targets.length || !targets.every(item => typeof item?.script === 'string' &&
        typeof item.seed === 'string' && Object.hasOwn(findings,item.state))) return show('unavailable');
    const remaining = Math.min(validUntil,checkedAt + 180_000) - servedAt - (performance.now() - start);
    if (remaining <= 0) return show('stale',checkedAt);
    show('current',checkedAt,targets);
    deadline = performance.now() + remaining;
    wallDeadline = Date.now() + remaining;
    expiry = setTimeout(() => show('stale',checkedAt),remaining);
  }
  receive(initial,performance.getEntriesByType('navigation')[0]?.requestStart ?? 0);
  const reader = readerPolling('deployment-integrity',{
    hosted:true,onFrame:receive,onFailure:() => show('unavailable'),
    onWaiting:() => {show('inactive'); location.reload();},
    onEnd() {
      ended = true;
      show('inactive');
      const standby = hostedStandby(root.dataset.hosting);
      standby.set('ended');
      header.integrity({label:'Session ended',tone:'amber'},true);
      root.replaceChildren(header.node,standby.node,footer);
    },
  });
  window.addEventListener('offline',() => {if (!ended) show('unavailable');});
  window.addEventListener('online',reader.read);
  window.addEventListener('focus',expire);
  document.addEventListener('visibilitychange',() => {
    expire();
    if (!document.hidden) void reader.read();
  });
  window.addEventListener('pagehide',event => {
    if (ended) return;
    show('unavailable');
    if (event.persisted) reader.pause();
    else {reader.dispose(); header.dispose();}
  });
  window.addEventListener('pageshow',event => {if (event.persisted && !ended) reader.resume();});
}
