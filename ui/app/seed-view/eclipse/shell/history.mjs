import {button,el,icon,stamp} from '../../dom.mjs';
import {isTime} from './feed.mjs';
import {windowLabel} from './measure.mjs';

export function historyControls(onChange) {
  let stops = [], cursor = null, playTimer = null;
  const play = button('ecl-small-button','Play evidence history',() => {
    if (playTimer !== null) {stop(); return;}
    if (cursor === null || cursor === stops.at(-1)?.at) change(stops[0]?.at ?? null);
    playTimer = setInterval(() => {
      const next = stops.find(item => item.at > cursor);
      if (next) change(next.at);
      else {stop(); change(null);}
    },1500);
    draw();
  },icon('play'));
  const tape = Object.assign(el('input','ecl-history-range'),{type:'range',min:'0',step:'1'});
  tape.setAttribute('aria-label','Evidence history timeline');
  tape.addEventListener('input',() => {
    const next = stops[Number(tape.value)]?.at ?? null;
    stop();
    change(next);
  });
  const latest = button('ecl-small-button ecl-history-latest','Return to latest evidence',() => {
    stop(); change(null);
  },icon('last'),'Latest');
  const current = el('div','ecl-history-time');
  const node = el('div','ecl-history',el('div','ecl-history-label',el('span','ecl-kicker','Evidence timeline'),current),
    play,tape,latest);
  function change(at) {
    cursor = at;
    draw();
    onChange(at);
  }
  function draw() {
    node.hidden = !stops.length;
    const index = cursor === null ? stops.length : stops.findIndex(item => item.at === cursor);
    const selected = stops[index];
    tape.max = String(stops.length);
    tape.value = String(index);
    tape.setAttribute('aria-valuetext',selected ? stamp(selected.at) : 'Latest evidence');
    current.textContent = selected ? selected.label : 'Latest evidence';
    latest.disabled = !selected;
    const playing = playTimer !== null;
    const label = playing ? 'Pause evidence history' : 'Play evidence history';
    play.setAttribute('aria-label',label);
    play.title = label;
    play.replaceChildren(icon(playing ? 'pause' : 'play'));
  }
  function stop() {clearInterval(playTimer); playTimer = null; draw();}
  return {
    node,
    update(frame,rows,at) {
      const byTime = new Map(rows.filter(row => isTime(row.at) && row.at <= frame.asOf)
        .map(row => [row.at,{at:row.at,label:stamp(row.at)}]));
      for (const window of frame.traffic ?? []) {
        if (isTime(window.end) && window.end <= frame.asOf) byTime.set(window.end,{at:window.end,label:windowLabel(window)});
      }
      stops = [...byTime.values()].sort((a,b) => a.at - b.at);
      cursor = stops.some(item => item.at === at) ? at : null;
      if (!stops.length) stop();
      draw();
      return cursor;
    },
    stop,
  };
}
