const clamp = (n,min,max) => Math.min(max,Math.max(min,n));

function arrow(label, direction, fn) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'pl-seed-step';
  button.dataset.step = direction;
  button.setAttribute('aria-label',label);
  button.title=label;
  button.addEventListener('click',fn);
  return button;
}

export function seedNavigation(figure, host, browse, destinations = 'seeds') {
  const nav = document.createElement('nav'), reading = document.createElement('span');
  nav.className = 'pl-seed-nav';
  reading.className = 'pl-seed-range';
  reading.setAttribute('aria-live','polite');
  reading.setAttribute('aria-atomic','true');
  const previous = arrow('Previous '+destinations,'previous',()=>turn(-1));
  const next = arrow('Next '+destinations,'next',()=>turn(1));
  if (destinations === 'Workers') nav.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End');
  nav.append(previous,reading,next);
  figure.append(nav);

  let page = 0, pages = 1, start, dragged = 0, wheel = 0, lastWheel = 0, latched = false;
  function go(to, focus = false) {
    const target = clamp(to,0,pages-1);
    if (target === page) return;
    browse(target);
    if (focus) host.querySelector('.pl-seed')?.focus({preventScroll:true});
  }
  function turn(by) {go(page+by);}
  function key(event) {
    if (!nav.contains(event.target) && !host.contains(event.target)) return;
    const target = {ArrowLeft:page-1,ArrowRight:page+1,Home:0,End:pages-1}[event.key];
    if (target === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    go(target,host.contains(event.target));
  }
  function overSeeds(event) {
    return host.contains(event.target) || nav.contains(event.target) ||
      (event.clientX-figure.getBoundingClientRect().left)/figure.clientWidth > .69;
  }
  function scroll(event) {
    if (!overSeeds(event) || pages < 2 || event.ctrlKey) return;
    const delta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.shiftKey ? event.deltaY : 0;
    if (!delta) return;
    if (event.timeStamp - lastWheel > 160) {wheel=0;latched=false;}
    lastWheel=event.timeStamp;
    wheel+=delta*(event.deltaMode===1 ? 16 : 1);
    event.preventDefault();
    if (latched || Math.abs(wheel)<32) return;
    turn(Math.sign(wheel));
    latched=true;
  }
  function down(event) {
    dragged=0;
    if (!event.isPrimary || event.button || nav.contains(event.target) || !overSeeds(event)) return;
    start={id:event.pointerId,x:event.clientX,y:event.clientY};
  }
  function up(event) {
    if (event.pointerId !== start?.id) return;
    const dx=event.clientX-start.x, dy=event.clientY-start.y;
    start=null;
    if (Math.abs(dx)<26 || Math.abs(dx)<Math.abs(dy)*1.25) return;
    dragged=event.timeStamp;
    turn(dx<0 ? 1 : -1);
  }
  function cancel() {start=null;}
  function swallowClick(event) {
    if (dragged && event.detail && event.timeStamp-dragged<220) {
      dragged=0;event.stopImmediatePropagation();event.preventDefault();
    }
  }
  const controller = new AbortController(), options = {signal:controller.signal};
  figure.addEventListener('keydown',key,options);
  figure.addEventListener('wheel',scroll,{...options,passive:false});
  figure.addEventListener('pointerdown',down,options);
  window.addEventListener('pointerup',up,options);
  window.addEventListener('pointercancel',cancel,options);
  figure.addEventListener('click',swallowClick,{...options,capture:true});
  return {
    update(index,plan,total,unit,title) {
      nav.setAttribute('aria-label','Browse '+title.toLowerCase());
      page=index;pages=plan.pages;nav.hidden=pages<=1;
      const from=1+index*plan.size, to=Math.min(total,from+plan.size-1);
      const text=from+'–'+to+' / '+total;
      if (reading.textContent!==text) {
        reading.textContent=text;
        reading.setAttribute('aria-label',unit+' '+from+' through '+to+' of '+total);
      }
      previous.setAttribute('aria-disabled',String(index===0));
      next.setAttribute('aria-disabled',String(index+1>=pages));
    },
    dispose() {controller.abort();nav.remove();},
  };
}
