import {button,el,facts,human,icon,number,stamp} from '../../dom.mjs';
import {eventName} from '../../evidence.mjs';
import {isTime} from './feed.mjs';

const readStates = ['connected','partial','unavailable','expired'];
const holdLabels = {active:'Hold applied',expired:'Hold expired',released:'Hold released'};

function receipt(row) {
  const label = row.type === 'action' ? holdLabels[row.receipt] ?? human(row.receipt) : eventName(row);
  const context = row.source ?? row.origin;
  return el('li','ecl-defender-event',el('div','',el('strong','',label),context ? el('small','',human(context)) : null),
    Object.assign(el('time','',stamp(row.at)),{dateTime:new Date(row.at).toISOString()}));
}

function targetDetails(target) {
  const events = target.events.filter(row => isTime(row.at)).sort((a,b) => b.at - a.at);
  return el('section','ecl-defender-worker',el('h3','',target.script),
    facts([['Enrollment',human(target.mode)],['Paused',target.paused ? 'Yes' : 'No'],
      ['Worker checked',stamp(target.checkedAt)],['Status valid until',stamp(target.validUntil)]]),
    el('h4','ecl-kicker','Recent receipts'),
    events.length ? el('ul','ecl-defender-events',events.map(receipt)) : el('p','subtle','No recent receipts.'),
    target.gap ? el('p','ecl-defender-gap','Earlier receipts may be missing.') : null);
}

function headline(reading) {
  if (!reading.targets.length) return reading.state === 'expired' ? 'Resist reading expired' : 'Resist reader unavailable';
  const has = check => reading.targets.some(target => target.events.some(check));
  const repair = has(row => row.type === 'repair' && row.outcome === 'repaired');
  const hold = has(row => row.type === 'action' && ['active','released','expired'].includes(row.receipt));
  if (repair && hold) return 'Resist actions recorded';
  if (repair) return 'Resist repair recorded';
  if (hold) return 'Resist hold recorded';
  return 'Resist status only';
}

export function defenderReader() {
  const label = el('span');
  const trigger = button('ecl-defender-trigger','Inspect Resist defender evidence',show,label,icon('next'));
  label.id = 'resist-defender-status';
  trigger.setAttribute('aria-describedby',label.id);
  trigger.hidden = true;
  trigger.setAttribute('aria-haspopup','dialog');
  const heading = el('h2','inspect-title','Defender evidence');
  heading.id = 'resist-defender-title';
  const body = el('div','inspect-body');
  const dialog = el('dialog','inspect ecl-defender');
  dialog.id = 'resist-defender-evidence';
  dialog.setAttribute('aria-labelledby',heading.id);
  trigger.setAttribute('aria-controls',dialog.id);
  const close = button('round-button','Close defender evidence',() => dialog.close(),icon('close'));
  dialog.append(el('div','inspect-head',el('div','',el('p','ecl-kicker','Resist manager readers'),heading),close),body);
  document.body.append(dialog);
  dialog.addEventListener('close',() => {if (!dialog.open) body.replaceChildren();});
  let reading, timer;

  function draw() {
    trigger.hidden = !reading;
    if (!reading) {
      if (dialog.open) {
        dialog.close();
        document.querySelector('.ecl-brand')?.focus({preventScroll:true});
      }
      body.replaceChildren();
      label.textContent = '';
      return;
    }
    label.textContent = headline(reading);
    if (!dialog.open) return;
    const count = reading.targets.length;
    const detail = reading.state === 'expired' ? 'The last verified reading expired.' :
      reading.state === 'unavailable' ? 'A current defender reading is unavailable.' :
        reading.state === 'partial' ? 'Some readers have no current status.' : '';
    const amount = reading.configured > 1 ? number(count) + ' of ' + number(reading.configured) + ' Workers reporting' :
      count === 1 ? '1 Worker reporting' : 'No Workers reporting';
    body.replaceChildren(el('div','ecl-defender-summary',el('strong','',amount),
      el('p','subtle','Collector checked ' + stamp(reading.checkedAt)),detail ? el('p','subtle',detail) : null),
      ...reading.targets.map(targetDetails));
  }

  function expire() {
    clearTimeout(timer);
    if (!reading?.targets.length) return;
    const wall = Date.now(), monotonic = performance.now();
    const remaining = target => Math.min(target.wallDeadline - wall,target.timerDeadline - monotonic);
    const valid = reading.targets.filter(target => remaining(target) > 0);
    if (valid.length !== reading.targets.length) {
      reading = {...reading,targets:valid,state:valid.length ? 'partial' : 'expired'};
      draw();
    }
    if (valid.length) {
      timer = setTimeout(expire,Math.min(2_147_483_647,...valid.map(remaining)));
    }
  }

  function show() {
    expire();
    if (!reading) return;
    dialog.showModal();
    draw();
    close.focus({preventScroll:true});
  }

  function update(frame,requestStart = performance.now()) {
    const data = frame?.defender;
    reading = null;
    if (data && readStates.includes(data.state)) {
      const roster = new Set(frame.targets.map(target => target.script));
      const wall = Date.now(), monotonic = performance.now();
      const targets = isTime(data.servedAt) && Array.isArray(data.targets) && ['connected','partial'].includes(data.state) ? data.targets.filter(target =>
        roster.has(target.script) && isTime(target.validUntil) && isTime(target.checkedAt) &&
        ['observe','enforce'].includes(target.mode) && typeof target.paused === 'boolean' && Array.isArray(target.events)).map(target => {
          // Allow at most the server's remaining validity, including transit.
          // Either monotonic elapsed time or a wall-clock jump can end the read.
          const timerDeadline = requestStart + (target.validUntil - data.servedAt);
          return {...target,timerDeadline,wallDeadline:wall + (timerDeadline - monotonic)};
        }) : [];
      const state = data.state === 'connected' && !targets.length ? 'unavailable' : data.state;
      reading = {state,configured:data.configured,checkedAt:data.checkedAt,targets};
    }
    // Keep leased identities and receipts only in this expiring reader. The
    // Cloudflare field can continue displaying its cached aggregates.
    if (data) delete frame.defender;
    expire();
    draw();
  }
  return {trigger,update,expire,dispose() {update(null); dialog.remove();}};
}
