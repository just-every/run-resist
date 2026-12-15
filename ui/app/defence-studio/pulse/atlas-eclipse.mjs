import './atlas-eclipse.css';
import {H,W} from './field.mjs';
import {positions,projection,projectBounds} from './seed-orbits.mjs';
import {seedNavigation} from './seed-navigation.mjs';
import {seedPort,seedTooltip,updateSeed} from './seed-port.mjs';

const anchors=['beam','orbit','stump','mango'];
function order(a,b) {
  const key=w=>w.seed ?? w.script;
  const rank=w=>{const i=anchors.indexOf(key(w));return i<0 ? anchors.length : i;};
  return rank(a)-rank(b) || key(a).localeCompare(key(b)) || a.script.localeCompare(b.script);
}

function liveOrder(workers) {
  const priority=['production-site','production-demo','test-demo'];
  const rank=worker=>priority.includes(worker.category) ? priority.indexOf(worker.category) : priority.length;
  const primary=[], additional=[], families=new Set();
  for (const worker of [...workers].sort((a,b)=>Number(b.priority)-Number(a.priority) ||
    (a.seed && a.seed===b.seed ? rank(a)-rank(b) : 0) || order(a,b))) {
    if (worker.seed && families.has(worker.seed)) additional.push(worker);
    else primary.push(worker);
    if (worker.seed) families.add(worker.seed);
  }
  return [...primary,...additional];
}

export function eclipseAtlas(figure,host,onPick,onBrowse,options={}) {
  const heading=figure.querySelector('.pl-interior'), original=heading ? [...heading.childNodes] : [];
  const headingName=document.createElement('span'), count=document.createElement('span');
  count.className='pl-seed-count';
  const tick=document.createElement('i');heading?.replaceChildren(tick,headingName,count);
  const previousRole=host.getAttribute('role'), previousLabel=host.getAttribute('aria-label');
  host.setAttribute('role','group');
  figure.dataset.seedAtlas='';
  const tip=seedTooltip(figure,host,options.byScript);
  let page=0, priorSize=0, enterUntil=0, country;
  let picked='', oldTarget='', oldRequest, wasIsolated=false;
  let roster='', geometry='', ordered=[], pins=new Map(), addresses=new Map();
  const browse=to=>{page=to;tip.clear();onBrowse();};
  const navigation=seedNavigation(figure,host,browse,options.byScript ? 'Workers' : 'seeds');
  const refit=()=>{geometry='';onBrowse();};
  document.fonts.addEventListener('loadingdone',refit);

  return {
    layout(state) {
      const width=host.clientWidth,height=host.clientHeight;
      const plan=projection(width,height,state.workers.length);
      const changedCountry=options.byScript && country!==state.country;
      if (changedCountry) {
        page=0;
        country=state.country;
      }
      const byScript=new Map(state.workers.map(w=>[w.script,w]));
      const keys=[...byScript.keys()].sort();
      const signature=options.byScript ? JSON.stringify(keys.map(script=>{
        const {name,seed,category}=byScript.get(script);
        return [script,name,seed,category];
      })) : keys.join('|');
      const changed=signature!==roster;
      const resized=priorSize && priorSize!==plan.size;
      const anchor=options.byScript && page && (changed || resized)
        ? ordered.slice(page*priorSize,(page+1)*priorSize).find(script=>byScript.has(script)) : null;
      if (options.byScript) {
        // Keep Worker positions while browsing or inspecting. Readings still come from the latest frame.
        const keepOrder=page>0 || state.isolated;
        if (!keepOrder || changed) {
          const ranked=liveOrder(state.workers).map(worker=>worker.script);
          if (keepOrder) {
            const known=new Set(ordered);
            ordered=[...ordered.filter(script=>byScript.has(script)),...ranked.filter(script=>!known.has(script))];
          } else ordered=ranked;
        }
      } else if (changed) {
        ordered=[...state.workers].sort(order).map(worker=>worker.script);
      }
      roster=signature;
      if (anchor) page=Math.floor(ordered.indexOf(anchor)/plan.size);
      else if (resized) page=Math.floor(page*priorSize/plan.size);
      priorSize=plan.size;
      // A changed trace (including a followed request) reveals its seed once.
      // Paging after that leaves the pinned route and the clock alone.
      const request=state.sim?.following?.id;
      const focus=!state.sim || state.sim.tracing || state.sim.following || state.sim.explicitSelection ? state.selected : '';
      const revealFocus=focus && (picked!==focus || changedCountry || ((state.sim || options.byScript && addresses.get(focus)?.visible) && changed) ||
        (request!==undefined && request!==oldRequest) || (state.isolated && !wasIsolated) ||
        (resized && addresses.get(focus)?.visible));
      if (revealFocus) {
        const index=ordered.indexOf(focus);
        if (index>=0) page=Math.floor(index/plan.size);
      }
      const explicit=state.sim?.explicitTarget ?? '';
      if (explicit && !revealFocus && (oldTarget!==explicit || (changed && !focus) || (resized && addresses.get(explicit)?.visible))) {
        const index=ordered.indexOf(explicit);
        if (index>=0) page=Math.floor(index/plan.size);
      }
      oldTarget=explicit;picked=focus;oldRequest=request;wasIsolated=Boolean(state.isolated);
      page=Math.max(0,Math.min(page,plan.pages-1));
      const start=page*plan.size, visible=ordered.slice(start,start+plan.size);
      const unit=options.byScript || state.workers.some(w=>!w.seed) ? 'Workers' : 'Seeds';
      const title=options.title ?? (state.scope==='lamp' ? 'Test worker' : state.scope==='account' ? 'Account seeds' :
        state.sim?.flow.defence==='off' ? 'Internal seeds' : 'Protected seeds');
      const readings=options.byScript ? [state.unit,state.selected,
        ...visible.map(script=>byScript.get(script).requests)].join(',') : '';
      const nextGeometry=[page,width,height,signature,title,readings,JSON.stringify(visible)].join(':');
      if (geometry!==nextGeometry) {
        const oldPage=host.dataset.seedPage;
        host.dataset.seedPage=String(page);
        figure.dataset.seedDensity=plan.compact ? 'compact' : width<780 ? 'medium' : 'wide';
        headingName.textContent=title;
        host.setAttribute('aria-label',options.byScript ? 'Worker routes' : title.replace(/seeds$/u,'seed')+' routes');
        count.textContent=String(options.byScript ? state.workers.length : state.families ?? state.workers.length);
        count.title=count.textContent+(options.byScript ? (count.textContent==='1' ? ' Worker' : ' Workers') :
          (count.textContent==='1' ? ' seed family' : ' seed families'));
        navigation.update(page,plan,ordered.length,unit,title);
        tip.clear();
        const slots=positions(plan,visible.length), livePins=new Map();
        const bySeed=options.byScript ? new Map() : new Map([...pins.values()].map(pin=>[pin.button.dataset.seed,pin]));
        for (let i=0;i<visible.length;i++) {
          const script=visible[i], worker=byScript.get(script), slot=slots[i];
          const prior=pins.get(script) ?? (worker.seed ? bySeed.get(worker.seed) : undefined);
          const same=prior && (!options.byScript || prior.name.textContent===worker.name && prior.button.dataset.seed===(worker.seed ?? ''));
          const pin=same ? prior : seedPort(worker,onPick);
          const {button}=pin;
          for (const anim of button.getAnimations()) anim.cancel();
          button.dataset.script=script;button.dataset.depth=String(slot.depth);
          button.style.setProperty('--seed-mark',slot.mark+'px');
          button.style.left=100*slot.cx/W+'%';button.style.top=100*slot.cy/H+'%';
          updateSeed(pin,worker,state,options.byScript);
          if (host.children[i]!==button) host.insertBefore(button,host.children[i] ?? null);
          livePins.set(script,pin);
        }
        const kept=new Set(livePins.values());
        for (const pin of pins.values()) if (!kept.has(pin)) pin.button.remove();
        pins=livePins;
        addresses=new Map();
        const origin=host.getBoundingClientRect(),obstacles=[];
        const direction=oldPage===undefined ? 0 : Math.sign(page-Number(oldPage));
        const animate=direction && (!options.byScript || state.motion!==false) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
        const at=performance.now(), duration=240;
        enterUntil=animate ? at+duration : 0;
        for (let i=0;i<visible.length;i++) {
          const script=visible[i],pin=pins.get(script),{depth,row}=slots[i];
          const mark=projectBounds(pin.mark,origin), rect={...mark};
          if (pin.caption.offsetWidth) {
            const label=projectBounds(pin.caption,origin);
            for (const edge of ['left','top']) rect[edge]=Math.min(rect[edge],label[edge]);
            for (const edge of ['right','bottom']) rect[edge]=Math.max(rect[edge],label[edge]);
          }
          const entry=animate ? {at,duration,dx:options.byScript ? 0 : direction*[31,20,12][depth],
            dy:options.byScript ? 0 : direction*(slots[i].cy/H-.5)*19/(1+depth)} : null;
          obstacles.push({...rect,script,depth,row,entry});
          addresses.set(script,{x:mark.left,y:(mark.top+mark.bottom)/2,named:true,visible:true,depth,row,entry,obstacles});
        }
        for (const script of ordered) if (!addresses.has(script)) {
          addresses.set(script,{x:W+12,y:H*.49,named:false,visible:false,depth:3,row:-1,obstacles});
        }
        if (animate) for (const [script,pin] of pins) {
          const {dx,dy}=addresses.get(script).entry;
          const animation=pin.button.animate([{translate:dx*width/W+'px '+dy*height/H+'px',opacity:.32},
            {translate:'0px 0px',opacity:1}],{duration,easing:'cubic-bezier(.3333,1,.6667,1)'});
          animation.startTime=at;
        }
        geometry=nextGeometry;
      } else {
        for (const [script,pin] of pins) updateSeed(pin,byScript.get(script),state,options.byScript);
        tip.refresh();
      }
      return {addresses,zoom:false,enterUntil};
    },
    dispose() {
      document.fonts.removeEventListener('loadingdone',refit);
      navigation.dispose();tip.dispose();host.replaceChildren();heading?.replaceChildren(...original);
      delete figure.dataset.seedAtlas;delete figure.dataset.seedDensity;delete host.dataset.seedPage;
      for (const [key,value] of [['role',previousRole],['aria-label',previousLabel]])
        if (value===null) host.removeAttribute(key);else host.setAttribute(key,value);
    },
  };
}
