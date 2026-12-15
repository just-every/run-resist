const number = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US',{notation:'compact',maximumSignificantDigits:2});
const text = (el,value) => {if (el.textContent !== value) el.textContent = value;};
const attr = (el,name,value) => {if (el.getAttribute(name)!==value) el.setAttribute(name,value);};

function workerCaption(port,count,unit,rate) {
  if (port.exact?.parentNode!==port.rate) {
    port.exact=document.createElement('span');
    port.compact=document.createElement('span');
    port.exact.className='pl-reading-exact';
    port.compact.className='pl-reading-compact';
    port.rate.replaceChildren(port.exact,port.compact);
  }
  const shortened=Number.isFinite(count) ? (count>=1000 ? compact : number).format(count)+' '+
    (unit==='invocation' || unit==='invocations' ? 'invoc.' : unit) : 'No reading';
  text(port.exact,Number.isFinite(count) && rate.length<=14 ? rate : shortened);
  text(port.compact,shortened);
}

export function seedPort(worker, pick) {
  const button = document.createElement('button'), mark = document.createElement('span');
  const caption = document.createElement('span'), name = document.createElement('strong'), rate = document.createElement('small');
  button.className='pl-seed';button.type='button';
  button.dataset.seed=worker.seed ?? '';button.dataset.script=worker.script;
  mark.className='pl-seed-mark';
  if (worker.logo) {
    const image=document.createElement('img');
    image.src=worker.logo;image.alt='';image.draggable=false;
    mark.append(image);
  } else {
    mark.classList.add('pl-unmarked');
    mark.textContent=worker.name.slice(0,2);
  }
  caption.className='pl-seed-caption';name.textContent=worker.name;
  caption.append(name,rate);button.append(mark,caption);
  button.addEventListener('click',()=>pick(button.dataset.script));
  return {button,mark,caption,name,rate};
}

export function updateSeed(port,worker,state,byScript=false) {
  const {sim}=state;
  const selected=state.selected===worker.script;
  const target=sim?.target?.script===worker.script;
  const trace=Boolean(sim?.tracing || sim?.following || state.isolated);
  const unit=state.unit ? (worker.requests===1 ? state.unit.replace(/s$/u,'') : state.unit) : 'invocations';
  const rate=sim ? number.format(worker.signal.passed)+' passed/s' :
    state.scope==='lamp' ? 'Isolated Worker' : Number.isFinite(worker.requests) ? number.format(worker.requests)+' '+unit : 'No window reading';
  if (byScript && !sim && state.scope!=='lamp') workerCaption(port,worker.requests,unit,rate);
  else text(port.rate,rate);
  const action=sim ? 'Trace ' : byScript ? 'Focus Worker ' : 'Focus ';
  const title=action+worker.name+' · '+worker.script+' · '+rate;
  if (port.button.title!==title) port.button.title=title;
  attr(port.button,'aria-label',action+worker.name+' · '+worker.script);
  attr(port.button,'aria-pressed',String(selected && (!sim || trace)));
  attr(port.button,'aria-description',(target ? 'Simulation target. ' : '')+rate);
  attr(port.button,'data-target',String(target));
  attr(port.button,'data-focused',String(selected && Boolean(sim?.explicitSelection)));
  attr(port.button,'data-quiet',String(trace && !selected));
  attr(port.button,'data-reading',rate);
}

export function seedTooltip(figure,host,byScript=false) {
  const tip = document.createElement('div'), name = document.createElement('b'), detail = document.createElement('small');
  tip.className='pl-seed-tip';tip.setAttribute('aria-hidden','true');tip.hidden=true;
  const script=byScript ? document.createElement('small') : null;
  if (script) {script.className='pl-worker-script';tip.append(name,script,detail);}
  else tip.append(name,detail);
  figure.append(tip);
  let active=null;
  function show(button) {
    if (!button) {active=null;tip.hidden=true;return;}
    active=button;
    text(name,button.querySelector('strong').textContent);text(detail,button.dataset.reading);
    if (script) text(script,button.dataset.script);
    tip.hidden=false;
    const plate=figure.getBoundingClientRect(), mark=button.getBoundingClientRect();
    const x=mark.left-plate.left+mark.width/2;
    tip.style.left=Math.max(4,Math.min(plate.width-tip.offsetWidth-6,x-tip.offsetWidth/2))+'px';
    tip.style.top=(mark.top-plate.top-tip.offsetHeight-7)+'px';
  }
  const controller=new AbortController(), options={signal:controller.signal};
  host.addEventListener('pointerover',event=>{if(event.pointerType!=='touch')show(event.target.closest('.pl-seed'));},options);
  host.addEventListener('pointerout',event=>{
    if (!event.relatedTarget || !active?.contains(event.relatedTarget)) show(null);
  },options);
  host.addEventListener('click',event=>show(event.target.closest('.pl-seed')),options);
  host.addEventListener('focusin',event=>show(event.target.closest('.pl-seed')),options);
  host.addEventListener('focusout',()=>show(null),options);
  return {clear(){show(null);},refresh(){if(active)text(detail,active.dataset.reading);},
    dispose(){controller.abort();tip.remove();}};
}
