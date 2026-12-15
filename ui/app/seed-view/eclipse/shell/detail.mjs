import {button,el,facts,human,icon,number,stamp} from '../../dom.mjs';
import {activeWindow,count,coverageLabel,measureAge,windowLabel} from './measure.mjs';

import {countryName} from '../origins/countries.mjs';

function isUnlocated(code) {
  return code !== null && code !== undefined && code !== '' &&
    (code === 'ZZ' || countryName(code) === 'Unknown location');
}

export function deployedWorkers(frame) {
  if (frame.scopeMode === 'bindings') return null;
  const origins = frame.origins;
  return origins?.deployed ?? frame.targets.length + (origins?.unclassified ?? 0);
}

function readingDescription(frame,status,window) {
  const analytics = frame.source === 'analytics';
  if (status.stale && status.label === 'Disconnected') return 'Reader disconnected';
  if (!analytics) {
    if (!Number.isFinite(window.requests)) return 'No measured Worker traffic';
    return window.sampled === true ? 'Sampled Worker telemetry' : 'Worker telemetry';
  }
  if (window.state === 'loading' || status.label === 'Connecting') return 'Waiting for first reading';
  if (window.state === 'unavailable' || !window.state || window.covered === 0) return 'Country readings unavailable';
  if (status.stale || window.state === 'stale') return 'Last available reading';
  const sampling = window.sampled === true ? 'Sampled' : window.sampled === false ? 'Unsampled' : 'Sampling unknown';
  return window.state === 'partial' ? sampling + ' · partial coverage' : sampling;
}

function totalInFocus(model, analytics, target, window) {
  if (!analytics) return window.requests ?? target?.traffic?.requests ?? null;
  if (!model.measured || window.covered === 0 || target?.observable === false || model.total === null) return null;
  if (target && target.observable !== true && !model.rows.length) return null;
  return model.rows.reduce((sum,row) => sum + row.count,0);
}

function metric() {
  const label = el('dt','ecl-kicker');
  const value = el('dd','ecl-stat-value');
  const info = el('p','ecl-stat-note');
  return {node:el('div','ecl-stat',el('dl','',label,value),info),set(name,val,sub) {
    label.textContent = name;
    value.textContent = val;
    value.dataset.unknown = String(val === '—' || val === 'Unknown');
    info.textContent = sub;
  }};
}

export function stageReadout({onCoverage,onClearSeed,onClearCountry,onDirectory,onCountries}) {
  const metrics = [metric(),metric(),metric(),metric()];
  const noteText = el('p');
  const footprint = el('div','ecl-metrics',metrics.map(item => item.node));
  const seedText = el('span');
  const countryText = el('span');
  const seed = button('ecl-chip','Clear Worker focus',onClearSeed,seedText,icon('close'));
  const country = button('ecl-chip','Clear country or location focus',onClearCountry,countryText,icon('close'));
  const scope = el('span','ecl-scope-copy');
  const choose = button('ecl-small-button','Find a Worker',onDirectory,'Find a Worker',icon('arrow'));
  const focus = el('div','ecl-scope-row',scope,seed,country,choose);
  const coverage = button('ecl-text-button','Inspect coverage',onCoverage,'Coverage details',icon('arrow'));
  const countries = button('ecl-text-button','Explore all countries',onCountries,'All countries',icon('arrow'));
  const actions = el('div','ecl-readout-actions',coverage,countries);
  const note = el('div','ecl-reading-note',noteText,actions);
  return {
    footprint,focus,note,
    update(frame,model,target,status) {
      const analytics = frame.source === 'analytics';
      const window = activeWindow(frame,target);
      const families = new Set(frame.targets.map(item => item.seed).filter(Boolean)).size;
      scope.textContent = target ? 'Worker focus' : analytics ?
        number(families) + ' seed families · ' + number(frame.targets.length) + ' deployments' : 'All visible Workers';
      footprint.dataset.analytics = String(analytics);
      metrics[3].node.hidden = !analytics;
      countries.hidden = !analytics;
      seed.hidden = !target;
      const seedName = target?.name ?? target?.seed ?? target?.script ?? '';
      seedText.textContent = seedName;
      seed.title = target ? 'Clear focus · ' + target.script : 'Clear Worker focus';
      country.hidden = !model.country;
      countryText.textContent = model.countries?.find(row => row.code === model.country)?.name ?? countryName(model.country);
      const total = totalInFocus(model,analytics,target,window);
      const label = readingDescription(frame,status,window);
      metrics[0].set(analytics ? 'Edge requests' : 'Worker requests',count(total),label);
      if (analytics) {
        const located = new Set(model.rows.filter(row => !isUnlocated(row.country)).map(row => row.country)).size;
        const workers = new Set(model.rows.map(row => row.script)).size;
        const unknown = model.rows.filter(row => isUnlocated(row.country)).reduce((sum,row) => sum + row.count,0);
        metrics[1].set('Edge blocks',count(blockTotal(model)), 'Cloudflare firewall');
        metrics[2].set('Countries',model.measured && total !== null ? count(located) : '—',
          unknown > 0 ? number(unknown) + ' requests without a location' :
            total === null ? 'Country data unavailable' : 'Across ' + number(workers) + (workers === 1 ? ' active Worker' : ' active Workers'));
        metrics[3].set('Country coverage',coverageLabel(window.covered,frame.targets.length),
          Number.isFinite(window.hosts) ? window.pendingHosts > 0 ?
            number(window.hosts) + ' hostnames · ' + number(window.pendingHosts) + ' pending' :
            number(window.hosts) + ' verified hostnames' : 'Scoped Worker deployments');
      } else {
        const summary = frame.summary;
        metrics[1].set('Worker status',coverageLabel(summary?.received,frame.targets.length),'Checks received');
        metrics[2].set(frame.historyAt != null ? 'Current active holds' : 'Active holds',count(summary?.activeHolds),Number.isFinite(summary?.holdStatusKnown) ?
          coverageLabel(summary.holdStatusKnown,frame.targets.length) + ' Workers reporting' : 'Hold reporting unavailable');
      }
      noteText.textContent = analytics ? Number.isFinite(window.start) ?
        'Provisional edge counts for verified hostnames.' : label :
        frame.feed?.gap ? 'Earlier receipts may be missing.' : 'Evidence is scoped to this private reader.';
    },
  };
}

function blockTotal(model) {
  return model.rows.length && model.rows.every(row => Number.isFinite(row.blocked)) ?
    model.rows.reduce((sum,row) => sum + row.blocked,0) : null;
}

function statusValue(target) {
  if (target.observable === true) return 'Country source available';
  if (target.observable === false) return 'No country source';
  return 'Coverage unconfirmed';
}

function coverageFacts(frame) {
  const window = frame.origins ?? {};
  const bindings = frame.scopeMode === 'bindings';
  return [
    ['Scoped Workers with country coverage',coverageLabel(window.covered,frame.targets.length)],
    ['Verified hostnames',count(window.hosts)],
    ...(window.pendingHosts > 0 ? [['Hostnames awaiting a full window',number(window.pendingHosts)]] : []),
    ['Custom domains',count(window.customHosts)],
    ['Verified workers.dev hostnames',count(window.workersDevHosts)],
    ...(bindings ? [['Workers in scope',count(frame.targets.length)]] :
      [['Account deployments',count(deployedWorkers(frame))],['Unclassified Workers',count(window.unclassified)]]),
    ...(window.unmatchedBindings > 0 ? [['Owner bindings to review',number(window.unmatchedBindings)]] : []),
    ['Inventory read',stamp(window.inventoryAt)],
    ['Analytics read',stamp(window.observedAt)],['Latest reported bucket',stamp(window.latest)],
  ];
}

function analyticsFacts(frame,model,target) {
  const window = activeWindow(frame,target);
  const reading = totalInFocus(model,true,target,window);
  const rows = [];
  if (target) rows.push(['Worker',target.script],['Catalogue seed',target.seed || 'Unassigned'],
    ['Category',human(target.category)],['Country source',statusValue(target)]);
  rows.push(['Edge requests',count(reading)],['Window',windowLabel(window)],['Cloudflare blocks',count(blockTotal(model))]);
  if (model.country && reading !== null) rows.push(['Workers with traffic',number(new Set(model.rows.map(row => row.script)).size)]);
  if (target && Number.isFinite(target.measured)) rows.push(
    ['Worker invocations',number(target.measured)],
    ['Invocation window',windowLabel(target.measurement ?? {})],
    ['Invocation sampling',target.measurement?.sampled === false ? 'Unsampled' :
      target.measurement?.sampled === true ? 'Sampled' : 'Unknown'],
  );
  return rows;
}

function defenceFacts(frame,target) {
  if (!target) {
    return [
      ['Workers in scope',number(frame.targets.length)],['Status received',count(frame.summary?.received)],
      ['Observation ready',count(frame.summary?.observationReady)],['Enforcement ready',count(frame.summary?.enforcementReady)],
      ['Frame checked',stamp(frame.asOf)],
    ];
  }
  return [
    ['Worker',target.script],['Enrollment',human(target.mode)],
    ['Readiness receipt',human(target.status)],['Grant valid until',stamp(target.validUntil)],
    ...(Number.isFinite(target.readerExpiresAt) ? [['Reader expires',stamp(target.readerExpiresAt)]] : []),
    ['Worker requests',count(target.traffic?.requests)],['Traffic window',windowLabel(target.traffic ?? {})],
  ];
}

export function focusInspector({onInspect,onCoverage}) {
  const heading = el('h2','ecl-detail-title');
  const caption = el('p','ecl-kicker','Selection');
  const context = el('p','ecl-detail-context');
  const list = el('div','ecl-detail-facts');
  const action = button('ecl-text-button','Open detailed evidence',() => {
    if (activeScript) onInspect(activeScript);
    else onCoverage();
  },'Open detailed evidence',icon('arrow'));
  const coverageSummary = el('summary','','Coverage & source');
  const coverageNote = el('p','ecl-coverage-note');
  const coverageList = el('div','ecl-coverage-facts');
  const coverage = el('details','ecl-coverage-detail',coverageSummary,coverageNote,coverageList);
  const node = el('aside','ecl-detail-card',caption,heading,context,list,action,coverage);
  node.tabIndex = -1;
  node.setAttribute('aria-label','Focused evidence');
  let activeScript = null;
  return {
    node,
    openCoverage() {
      coverage.open = true;
      coverageSummary.focus({preventScroll:true});
      coverageSummary.scrollIntoView({block:'nearest'});
    },
    update(frame,model,target) {
      activeScript = target?.script ?? null;
      const analytics = frame.source === 'analytics';
      const country = model.country ? countryName(model.country) : '';
      caption.textContent = target ? 'Worker inspection' : isUnlocated(model.country) ? 'Unlocated traffic' :
        country ? 'Country inspection' : analytics ? 'Coverage' : 'Defence state';
      const scope = analytics && frame.scopeMode !== 'bindings' ? 'Account scope' : 'Current scope';
      heading.textContent = target?.name ?? target?.seed ?? target?.script ?? (country || scope);
      context.textContent = target && country ? country : analytics ?
        target && Number.isFinite(target.measured) ? 'Worker invocations use separate analytics.' :
          !target && frame.origins?.inventoryAt ? 'Inventory read ' + measureAge(frame.origins.inventoryAt).toLowerCase() : '' :
        frame.historyAt != null ? 'Readiness describes the current check. Traffic describes the selected time.' :
          'Evidence from the scoped defender read.';
      context.hidden = !context.textContent;
      list.replaceChildren(facts(analytics ? analyticsFacts(frame,model,target) : defenceFacts(frame,target)));
      action.hidden = analytics;
      coverage.hidden = !analytics;
      if (analytics) {
        coverageNote.textContent = [frame.origins?.note,
          frame.origins?.unmatchedBindings > 0 ? 'Review unmatched owner bindings after deployment changes.' : null,
          'At startup, the lookback uses current hostname assignments and does not prove past ownership.',
        ].filter(Boolean).join(' ');
        coverageList.replaceChildren(facts(coverageFacts(frame)));
      }
    },
  };
}
