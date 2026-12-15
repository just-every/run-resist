import {button,el,icon,stamp} from '../../dom.mjs';
import {mountSearch} from '../../collections.mjs';
import {defenderReader} from './defender.mjs';
import {readerEvidence} from '../../provenance.mjs';
import {measureAge,scopeLabel,windowLabel,windowStamp} from './measure.mjs';

const titles = {defence:'Defence',seeds:'Seeds',activity:'Activity',usage:'Usage'};
export const routeTitle = {activity:'Activity ledger',seeds:'Worker directory',usage:'Usage & cost'};

export function consoleHeader(routes,{onSeed,onRecording,onHosted,hosted,analytics,businessName}) {
  const brand = Object.assign(el('a','ecl-brand',el('span','ecl-brand-mark',icon('aperture')),'Resist'),{href:'#defence'});
  const links = routes.map(route => Object.assign(el('a','',titles[route]),{href:'#'+route}));
  const nav = el('nav','ecl-nav primary-nav',links);
  nav.setAttribute('aria-label','Main navigation');
  const searchHost = el('div','header-search ecl-search');
  const search = mountSearch(searchHost,onSeed);
  const searchInput = searchHost.querySelector('input');
  const fullPlaceholder = searchInput.placeholder;
  const compactHeader = matchMedia('(max-width: 640px)');
  const fitSearchPrompt = () => {searchInput.placeholder = compactHeader.matches ? 'Search' : fullPlaceholder;};
  fitSearchPrompt();
  compactHeader.addEventListener('change',fitSearchPrompt);
  const dot = el('i','ecl-status-dot');
  const label = el('span','ecl-status-label');
  const mode = el('strong','ecl-reader-mode');
  const source = el('span','ecl-reader-source');
  const defender = analytics ? defenderReader() : null;
  const feedLine = el('span','ecl-feed-line',dot,source,label);
  feedLine.setAttribute('role','status');
  const status = el('span','ecl-badge',mode,defender?.trigger,feedLine);
  const account = hosted ? accountMenu(businessName) : null;
  const state = el('div','ecl-connection',status,account);
  const sessionList = el('div','session-menu');
  const sources = el('details','ecl-sources session-picker',
    el('summary','session-summary',icon('layers'),el('span','','Sessions')),sessionList);
  sources.firstElementChild.setAttribute('aria-label','Sessions');
  function closeMenu(event) {
    if (event.type === 'keydown' && event.key !== 'Escape') return;
    for (const menu of [sources,account]) {
      if (!menu?.open || (event.type === 'pointerdown' && menu.contains(event.target))) continue;
      menu.open = false;
      if (event.type === 'keydown') menu.firstElementChild.focus();
    }
  }
  document.addEventListener('pointerdown',closeMenu);
  sources.addEventListener('keydown',closeMenu);
  account?.addEventListener('keydown',closeMenu);
  const skip = Object.assign(el('a','ecl-skip','Skip to content'),{href:'#ecl-main'});
  skip.addEventListener('click',event => {
    event.preventDefault();
    const main = node.parentElement?.querySelector('main:not([hidden])');
    main?.focus();
    main?.scrollIntoView({block:'start'});
  });
  const navigation = el('div','ecl-navigation',nav,searchHost);
  const node = el('header','ecl-header',skip,el('div','ecl-header-inner',brand,navigation,sources,state));
  let sessionSignature;
  return {
    node,defender,
    placeStatus(destination) {
      const host = destination ?? state;
      if (status.parentElement !== host) host.prepend(status);
    },
    status(feed,checkedAt,ended) {
      if (account) {
        account.hidden = ended;
        if (ended) {
          account.open = false;
          account.querySelector('.ecl-account-business')?.remove();
        }
      }
      if (label.textContent !== feed.label) {
        dot.dataset.tone = feed.tone;
        label.textContent = feed.label;
      }
      source.hidden = ended;
      mode.hidden = ended || Boolean(defender && !defender.trigger.hidden);
      status.title = Number.isFinite(checkedAt) ? 'Feed checked ' + stamp(checkedAt) : feed.label;
    },
    integrity(feed,ended) {
      skip.hidden = navigation.hidden = sources.hidden = true;
      mode.textContent = 'Deployments';
      this.status(feed,null,ended);
      source.hidden = true;
    },
    update(estate,frame,route,locked) {
      const reading = readerEvidence(frame,frame.historyAt);
      if (source.textContent !== reading.source) source.textContent = reading.source;
      const caption = locked ? 'Private reader' : reading.mode;
      if (mode.textContent !== caption) mode.textContent = caption;
      skip.hidden = navigation.hidden = locked;
      search(locked ? [] : frame.targets);
      if (locked) search.clear();
      links.forEach((link,index) => {
        if (routes[index] === route) link.setAttribute('aria-current','page');
        else link.removeAttribute('aria-current');
      });
      const recordings = locked ? [] : estate.recordings ?? [];
      const hosted = !locked && !!estate.isolated;
      sources.hidden = !recordings.length && !hosted;
      if (sources.hidden) sources.open = false;
      const signature = JSON.stringify([recordings.map(item => item.label),hosted]);
      if (signature === sessionSignature) return;
      sessionSignature = signature;
      function choice(name,action,sub) {
        return button('session-option',name,() => {sources.open = false; action();},
          el('strong','',name),el('small','',sub));
      }
      sessionList.replaceChildren(
        choice('Current scope',() => onRecording(null),'Private reader'),
        ...recordings.map((item,index) => choice(item.label,() => onRecording(index),'Isolated recording')),
        ...(hosted ? [choice('Hosted canary',onHosted,'Isolated outcome receipt')] : []),
      );
    },
    dispose() {
      document.removeEventListener('pointerdown',closeMenu);
      compactHeader.removeEventListener('change',fitSearchPrompt);
      defender?.dispose();
    },
  };
}

function accountMenu(businessName) {
  const ownerKey = Object.assign(el('a','ecl-account-action','Owner key'),{href:'/auth/owner-key'});
  const submit = Object.assign(el('button','ecl-account-action','Sign out'),{type:'submit',name:'signout',value:'1'});
  const signout = Object.assign(el('form','',submit),{method:'post',action:'/auth/signout'});
  return el('details','ecl-account session-picker',el('summary','session-summary','Account'),
    el('div','session-menu',businessName ? el('strong','ecl-account-business',businessName) : null,ownerKey,signout));
}

export function eclipseMast() {
  const scope = el('span');
  const title = el('h1','ecl-title');
  const time = el('strong','ecl-mast-time');
  const dated = el('span','ecl-mast-date');
  const readings = el('div','ecl-mast-readings',
    el('div','ecl-mast-window',el('span','ecl-kicker','Measurement window'),time,dated));
  const node = el('div','ecl-mast',el('div','ecl-mast-title',el('div','ecl-kicker ecl-breadcrumb',scope),title),readings);
  let current = {};
  return {
    node,readings,
    update(frame,window,replayLabel) {
      current = window;
      title.textContent = frame.source === 'analytics' ? 'Traffic' : 'Defence';
      scope.textContent = replayLabel ?? scopeLabel(frame);
      time.textContent = windowLabel(window);
      time.title = windowStamp(window);
      dated.hidden = !Number.isFinite(window.end);
      dated.title = Number.isFinite(window.latest) ? 'Latest bucket · ' + stamp(window.latest) : windowStamp(window);
    },
    tick() {
      dated.textContent = Number.isFinite(current.latest) ? 'Latest bucket · ' + measureAge(current.latest).toLowerCase() :
        Number.isFinite(current.end) ? 'Window ended ' + measureAge(current.end).toLowerCase() : '';
    },
  };
}
