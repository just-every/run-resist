import {button,el,icon} from '../../dom.mjs';

export function fieldToolbar(stage,{onMotion,analytics}) {
  const motionText = el('span');
  const motionIcon = el('span','ecl-button-glyph');
  const motion = button('ecl-small-button','Field motion',onMotion,motionIcon,motionText);
  const expand = button('ecl-small-button ecl-expand','Expand Resist field',toggleFull,icon('expand'));
  const help = el('details','ecl-field-help',
    el('summary','ecl-small-button','Field key'),
    el('div','ecl-help-popover',
      el('p','',analytics ?
        'Incoming threads cover the filtered window. Paths toward Workers on this page show hostname attribution. Delivery remains unverified.' :
        'Incoming threads cover the filtered window. The paths show aggregate Worker invocations.'),
      analytics ? el('p','','Each measured country has its own inlet; unlocated requests stay under Unknown location. The busiest one or two keep their flag, name, and count visible; focus, hover, or touch any inlet for its Worker and Cloudflare block details.') : null,
      el('p','',analytics ? 'Coral reflections show measured Cloudflare blocks. Moving light illustrates aggregate traffic.' :
        'Moving light illustrates aggregate Worker traffic.')));
  const node = el('div','ecl-tools',help,motion,expand);
  let expanded = false;
  function paintFull() {
    expanded = document.fullscreenElement === stage;
    const label = expanded ? 'Exit expanded field' : 'Expand Resist field';
    expand.setAttribute('aria-label',label);
    expand.title = label;
    expand.replaceChildren(icon(expanded ? 'collapse' : 'expand'));
  }
  async function toggleFull() {
    try {
      if (expanded) await document.exitFullscreen();
      else await stage.requestFullscreen();
    } catch {
      expand.hidden = true;
    }
  }
  function closeHelp(event) {
    if (event.type === 'keydown' && event.key !== 'Escape') return;
    if (!help.open || event.type === 'pointerdown' && help.contains(event.target)) return;
    help.open = false;
    if (event.type === 'keydown') help.firstElementChild.focus();
  }
  document.addEventListener('fullscreenchange',paintFull);
  document.addEventListener('pointerdown',closeHelp);
  help.addEventListener('keydown',closeHelp);
  return {
    node,
    update(on) {
      motion.setAttribute('aria-pressed',String(on));
      motionIcon.replaceChildren(icon(on ? 'pause' : 'play'));
      motionText.textContent = on ? 'Motion on' : 'Motion off';
      expand.hidden = !document.fullscreenEnabled;
    },
    deactivate() {
      help.open = false;
      if (expanded) void document.exitFullscreen().catch(() => {});
    },
    dispose() {
      document.removeEventListener('fullscreenchange',paintFull);
      document.removeEventListener('pointerdown',closeHelp);
      this.deactivate();
    },
  };
}
