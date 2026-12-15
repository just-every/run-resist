import {button,clock,day,el,eyebrow,facts,human,icon,link,note,number} from './dom.mjs';
import {eventDetail,eventName,eventScope,eventTone} from './evidence.mjs';

const metric = (label,value) => el('div','stat',el('strong',Number.isFinite(value) ? '' : 'stat-unknown',number(value)),el('span','',label));
const symbols = {action:'aperture',repair:'check',coverage:'branch',alert:'alert',incident:'alert',model:'layers',check:'check',traffic:'pulse'};
function replayReceipt(rows,at,checkedAt,onEvent,onCoverage) {
  const row = rows.find(event => event.at === at);
  const name = row?.kind === 'guard-limit' ? 'Request limited' : row ? eventName(row) : 'Evidence cursor';
  let measurement = row ? eventDetail(row) : '';
  if (row?.kind === 'guard-limit') measurement = [Number.isFinite(row.status) ? 'HTTP '+row.status : null,
    Number.isFinite(row.limited) ? number(row.limited)+(row.limited === 1 ? ' request limited' : ' requests limited') : null].filter(Boolean).join(' · ');
  if (row?.type === 'model' && Number.isFinite(row.elapsedMs)) {
    measurement = [row.model ? human(row.model) : null,number(row.elapsedMs)+' ms'].filter(Boolean).join(' · ');
  }
  return el('div','replay-receipt',eyebrow('Replay · '+clock(at)+' UTC'),
    el('strong','replay-event',row ? el('i','dot '+eventTone(row)) : null,name),
    measurement && measurement !== name ? note(measurement) : null,
    row ? button('text-button coverage-detail','Inspect replay receipt',() => onEvent(row),
      'Inspect receipt',icon('arrow')) : null,
    el('div','replay-check',el('small','','Last check · '+clock(checkedAt)+' UTC'),
      button('text-button','Inspect coverage',onCoverage,'Inspect coverage',icon('arrow'))));
}

export function overviewRails({onEvent,onCoverage,onHosted,onRecord}) {
  const banner = el('div','eyebrow scope-stamp');
  const date = el('p','hero-date');
  const title = el('h1','hero-title','Defence ',el('br'),'perimeter',el('span','title-dot','.'));
  const lead = el('section','hero-intro',banner,title,date);
  const applications = el('section','applications');
  const recent = el('section','recent');
  const recordings = el('section','recordings');
  const left = el('aside','left',applications,recent);
  const latest = el('div','latest-check');
  const health = el('section','health',latest);
  const usageSlot = el('div','compact-usage');
  const right = el('aside','right',health,usageSlot,recordings);
  function update({frame,rows,at,connection,catalog,recordIndex}) {
    const {summary:s,targets} = frame;
    const recording = recordIndex !== null ? catalog[recordIndex] : null;
    const isolated = !!recording;
    const manager = frame.scope === 'manager' || frame.source === 'manager';
    const state = at ? 'Replay' : connection.label;
    const scope = isolated ? 'Isolated recording' : manager ? 'Manager scope' : frame.scope === 'account' ? 'Account perimeter' : 'Target perimeter';
    banner.replaceChildren(el('i','dot ' + (at ? 'blue' : connection.tone)),scope);
    date.textContent = (isolated && recording ? recording.label : day(frame.asOf)) + ' · ' + state;
    const states = [...new Set(targets.map(t => t.mode))];
    let headline = 'Unverified';
    if (targets.length && targets.every(t => t.paused === true)) headline = 'Paused';
    else if (states.length === 1 && states[0] === 'observe') headline = 'Observe only';
    else if (s?.enforcementReady > 0) headline = 'Enforce ready';
    else if (states.length && states.includes('enforce')) headline = 'Enrolled';
    else if (isolated) headline = 'Isolated run';
    const checkLabel = ['Stale','Disconnected','Feed gap'].includes(connection.label) ? 'Last check · '+clock(frame.asOf)+' UTC' : frame.source === 'recorded' ? 'Recorded readiness check' : 'Enrollment & readiness';
    applications.replaceChildren(eyebrow(at !== null ? 'Applications · last check' : 'Applications'),el('div','stats',metric(s?.received === 1 ? 'Worker checked' : 'Workers checked',s?.received),
      ...(Number.isFinite(frame.inventory?.catalogueSeeds) ? [metric('Seed families',frame.inventory.catalogueSeeds)] : [metric('Observe ready',s?.observationReady)]),metric('Enforce ready',s?.enforcementReady)),link('Browse seeds','seeds'));
    const seen = new Set();
    const highlights = rows.filter(row => {
      const key = row.script ? row.script + (targets.length === 1 ? '/' + row.kind + '/' + (row.receipt ?? '') : '') : row.kind;
      if (seen.has(key) || seen.size >= 3) return false;
      seen.add(key); return true;
    });
    recent.replaceChildren(eyebrow('Recent activity'),...highlights.map(row =>
      button('recent-row',eventName(row) + ' · ' + eventScope(row),() => onEvent(row),
        el('span','event-mark '+eventTone(row),icon(symbols[row.type] ?? 'pulse')),
        el('span','event-copy',el('strong','',eventScope(row)),el('small','',eventName(row))),
        el('time','',clock(row.at).slice(0,5)))) ,
      highlights.length ? link('All activity','activity') : note('No receipts at this time.'));
    const checks = [['Real-time ready',number(s?.realTimeReady)],['Active holds',number(s?.activeHolds)]];
    if (Number.isFinite(s?.holdStatusKnown) && s.holdStatusKnown < targets.length) checks.push(['Hold reporting',number(s.holdStatusKnown)+' / '+number(targets.length)]);
    const coverage = s?.coverage;
    for (const [key,label] of [['holdsApplied','Holds applied'],['limitedRequests','Requests limited'],['repairs','Responses repaired']]) {
      if (s?.history?.[key] > 0) {
        const partial = s.historyCoverage?.[key] < targets.length;
        checks.push([label,number(s.history[key]) + (partial ? ' · partial' : '')]);
      }
    }
    if (Number.isFinite(coverage?.unassigned) && (!isolated || coverage.unassigned > 0)) checks.push(['Unassigned Workers',number(coverage.unassigned)]);
    if (isolated && frame.isolated?.kind === 'hosted-canary') {
      checks.push(['Requests limited',number(frame.isolated.limitedRequests)],['Holds expired',number(frame.isolated.expired)],['Responses repaired',number(frame.isolated.repairs)]);
    }
    latest.replaceChildren(eyebrow('Defence state'),el('strong','health-state',el('i','state-ring'),headline),
      note(manager ? 'Manager evidence · one Worker' : checkLabel),facts(checks),
      button('text-button coverage-detail','Inspect coverage',onCoverage,'Inspect coverage',icon('arrow')));
    const replaying = Number.isFinite(at);
    latest.inert = replaying;
    latest.setAttribute('aria-hidden',String(replaying));
    health.replaceChildren(latest,...(replaying ? [replayReceipt(rows,at,frame.asOf,onEvent,onCoverage)] : []));
    recordings.hidden = isolated || !(catalog.length || frame.isolated);
    if (!recordings.hidden) {
      const sessions = catalog.map((item,index) => button('record-button','Open ' + item.label,() => onRecord(index),
        el('span','record-icon',icon('play')),el('strong','',item.label),icon('next')));
      if (frame.isolated) sessions.push(button('record-button','Open isolated hosted canary',onHosted,
        el('span','record-icon',icon('aperture')),el('strong','','Hosted canary'),icon('next')));
      recordings.replaceChildren(eyebrow('Recorded sessions'),...sessions);
    }
  }
  return {lead,left,right,usageSlot,update};
}
