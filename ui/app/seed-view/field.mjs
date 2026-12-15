import {button,clock,day,el,icon,stamp} from './dom.mjs';
import {eventName} from './evidence.mjs';
import {mountSpace} from './space/index.mjs';

function fieldKey() {
  const entries = [
    ['diamond changed','Release changed'],['diamond matched','Release matched'],
    ['alert','Alert observed'],['model','Model assessment'],
    ['hold','Hold applied'],['limited','Request limited'],
    ['ended','Hold ended'],['repair','Response repaired'],
  ];
  const list = el('ul','field-key-marks',entries.map(([tone,label]) =>
    el('li','',el('i','key-mark '+tone),label)));
  return el('section','field-key',el('h3','eyebrow','Reading the field'),
    el('p','','Related Workers cluster in the blue field. Light shows its folds. Traffic shapes their density, and a warm contour marks an active hold.'),
    el('p','','Each orbit dot is a Worker. More measured requests enlarge the dot. Selection also enlarges it. Open a label for its evidence.'),
    el('h4','eyebrow','Recorded signals'),list);
}

export function perimeterField(onSeed,onTime) {
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  const node = el('section','visual');
  node.setAttribute('aria-label','Interactive defence perimeter');
  const art = el('div','art');
  const scene = mountSpace(art,{onSelect:onSeed});
  const readMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let motion = !readMotion.matches, visible = true, frame, events = [], stops = [], position = null, timer = null, selected = null;
  const layers = {labels:true,orbits:true,signals:true};
  const tools = el('div','field-tools');
  const toggleMotion = button('field-button','Pause field motion',() => {motion = !motion; draw();},icon('pause'));
  readMotion.addEventListener('change',e => {motion = !e.matches; draw();},{signal});
  const layerButton = button('field-button','Field layers',() => showLayers(layerMenu.hidden),icon('layers'));
  const layerMenu = el('div','layer-menu');
  layerMenu.id = 'field-layers';
  layerButton.setAttribute('aria-controls',layerMenu.id);
  layerButton.setAttribute('aria-expanded','false');
  layerMenu.hidden = true;
  const layerControls = el('div','layer-controls');
  layerControls.setAttribute('role','group');
  layerControls.setAttribute('aria-label','Visible field layers');
  for (const [key,label] of Object.entries({labels:'Seed labels',orbits:'Orbits',signals:'Signals'})) {
    const input = Object.assign(el('input'),{type:'checkbox',checked:true});
    input.onchange = () => {layers[key] = input.checked; drawScene();};
    layerControls.append(el('label','',input,label));
  }
  layerMenu.append(layerControls,fieldKey());
  function fitLayers() {
    if (layerMenu.hidden) return;
    const r = layerButton.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 16;
    const above = r.top - 16;
    const opensAbove = below < 255 && above > below;
    layerMenu.classList.toggle('opens-above',opensAbove);
    layerMenu.style.setProperty('--key-available',Math.max(64,opensAbove ? above : below)+'px');
  }
  function showLayers(open) {
    layerMenu.hidden = !open;
    layerButton.setAttribute('aria-expanded',String(open));
    if (open) fitLayers();
  }
  window.addEventListener('resize',fitLayers,{signal});
  document.addEventListener('scroll',fitLayers,{capture:true,passive:true,signal});
  const expand = button('field-button','Expand perimeter',async () => {
    if (document.fullscreenElement === node) await document.exitFullscreen();
    else if (node.classList.contains('field-expanded')) node.classList.remove('field-expanded');
    else {
      try {await node.requestFullscreen();} catch {node.classList.add('field-expanded');}
    }
    updateExpand();
  },icon('expand'));
  function updateExpand() {
    const expanded = !!document.fullscreenElement || node.classList.contains('field-expanded');
    const label = expanded ? 'Exit expanded perimeter' : 'Expand perimeter';
    expand.setAttribute('aria-label',label); expand.title = label;
    expand.replaceChildren(icon(expanded ? 'collapse' : 'expand'));
  }
  document.addEventListener('fullscreenchange',updateExpand,{signal});
  document.addEventListener('keydown',e => {
    if (e.key === 'Escape') {
      if (!layerMenu.hidden) {showLayers(false); layerButton.focus(); return;}
      if (node.classList.contains('field-expanded')) {node.classList.remove('field-expanded'); updateExpand(); expand.focus();}
    }
  },{signal});
  document.addEventListener('pointerdown',e => {
    if (!layerMenu.hidden && !layerMenu.contains(e.target) && !layerButton.contains(e.target)) showLayers(false);
  },{signal});
  tools.addEventListener('focusout',e => {
    if (!layerMenu.hidden && !layerMenu.contains(e.relatedTarget) && e.relatedTarget !== layerButton) showLayers(false);
  });
  tools.append(toggleMotion,layerButton,layerMenu,expand);
  const zoom = el('div','zoom-tools',
    button('field-button','Zoom out',() => scene.zoom(1/1.15),icon('minus')),
    button('field-button','Reset camera',() => scene.reset(),icon('aperture')),
    button('field-button','Zoom in',() => scene.zoom(1.15),icon('plus')));
  const timeLabel = el('strong');
  const caption = el('span','tape-detail');
  const play = button('play-button','Play recorded timeline',() => {
    if (timer !== null) {stop(); draw(); return;}
    if (position === null || position >= stops.length-1) position = 0;
    timer = setInterval(() => {
      if (position+1 >= stops.length-1) {position = null; stop();}
      else position++;
      changeTime();
    },1500);
    changeTime();
  },icon('play'));
  const range = Object.assign(el('input','time-range'),{type:'range',min:'0',step:'1'});
  range.setAttribute('aria-label','Recorded evidence timeline');
  range.oninput = () => {stop(); const i = Number(range.value); position = i < stops.length-1 ? i : null; changeTime();};
  const latest = button('field-button','Return to latest evidence',() => {stop(); position = null; changeTime();},icon('last'));
  const tape = el('div','tape',el('div','tape-top',el('span','eyebrow','Evidence timeline'),caption),
    el('div','playback',play,range,latest,el('div','tape-clock',timeLabel,el('small','','UTC'))));
  node.append(el('div','field-body',art,tools,zoom),tape);
  function stop() {clearInterval(timer); timer = null;}
  function at() {return position === null ? frame?.asOf : stops[position];}
  function drawScene() {
    if (!frame || !visible) return;
    const time = at();
    const seeds = frame.targets.map(target => {
      if (position === null) return {...target, requests:target.traffic?.requests,errors:target.traffic?.errors};
      const history = target.trafficHistory ?? [target.traffic];
      const traffic = history.findLast(row => Number.isFinite(row?.end) && row.end <= time) ?? null;
      const checked = Number.isFinite(target.checkedAt) && target.checkedAt <= time;
      return {...target, traffic, requests:traffic?.requests, errors:traffic?.errors,
        ready:checked ? target.ready : null, holds:checked ? target.holds : null, paused:checked ? target.paused : null};
    });
    scene.update({seeds,
      events:events.filter(e => e.at <= at()), selected, at:at(), motion:motion && visible && !document.hidden,layers});
  }
  function draw() {
    if (!frame) return;
    const time = at(), index = position ?? stops.length-1;
    const playing = timer !== null;
    play.replaceChildren(icon(playing ? 'pause' : 'play'));
    const label = playing ? 'Pause recorded timeline' : 'Play recorded timeline';
    play.setAttribute('aria-label',label); play.title = label;
    play.disabled = range.disabled = stops.length < 2;
    latest.disabled = position === null;
    range.max = String(Math.max(0,stops.length-1)); range.value = String(Math.max(0,index));
    range.setAttribute('aria-valuetext',stamp(time));
    timeLabel.textContent = clock(time); timeLabel.title = stamp(time);
    const current = events.find(e => e.at === time);
    caption.textContent = position === null ? day(time) : (current ? eventName(current) + ' · ' : '') + day(time);
    toggleMotion.replaceChildren(icon(motion ? 'pause' : 'play'));
    toggleMotion.setAttribute('aria-label',motion ? 'Pause field motion' : 'Resume field motion');
    toggleMotion.title = toggleMotion.getAttribute('aria-label');
    drawScene();
  }
  function changeTime() {draw(); onTime(position === null ? null : at());}
  document.addEventListener('visibilitychange',() => {
    if (document.hidden && timer !== null) stop();
    draw();
  },{signal});
  return {node, get cursor() {return position === null ? null : at();}, update(next,rows,reset = false) {
    const previous = reset ? null : position === null ? null : at();
    if (reset) {stop(); selected = null; position = null; scene.reset();}
    frame = next; events = rows;
    stops = [...new Set([next.asOf,...rows.map(r => r.at)].filter(t => Number.isFinite(t) && t <= next.asOf))].sort((a,b) => a-b);
    if (previous !== null && stops.length) {
      const index = stops.findLastIndex(t => t <= previous);
      position = Math.max(0,index);
    }
    draw();
  },select(script) {selected = script; drawScene();},
    setVisible(show) {
      if (!show && visible && frame) {const keep = motion; motion = false; drawScene(); motion = keep; stop();}
      visible = show;
      if (show) draw();
    },dispose() {
      lifecycle.abort();
      stop();
      scene.dispose();
    }};
}
