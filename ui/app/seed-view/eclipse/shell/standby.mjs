import './standby.css';
import {el,icon} from '../../dom.mjs';

const message = {
  waiting: ['Waiting for a reading', 'The dashboard opens automatically once the scheduled collector saves a verified reading. You can leave this tab open.'],
  unavailable: ['Evidence temporarily unavailable', 'Resist could not load a verified reading. It will check again automatically.'],
  ended: ['Session ended', 'Sign in again with your owner key or from your Run Edit Run Business.'],
};

export function hostedStandby() {
  const title = el('h1','ecl-standby-heading');
  title.id = 'ecl-standby-heading';
  const detail = el('p','ecl-standby-detail');
  const signin = Object.assign(el('a','ecl-standby-signin','Open sign-in',icon('arrow')),{href:'/signin',hidden:true});
  const copy = el('div','ecl-standby-copy',el('p','ecl-kicker','Private console'),title,detail,signin);
  const orb = el('div','ecl-standby-art',el('div','ecl-standby-orb'));
  orb.setAttribute('aria-hidden','true');
  const node = el('main','ecl-main ecl-blocked ecl-standby',copy,orb);
  node.setAttribute('aria-labelledby',title.id);
  return {node, set(state) {
    if (!state || node.dataset.state === state) return;
    node.dataset.state = state;
    [title.textContent,detail.textContent] = message[state];
    signin.hidden = state !== 'ended';
  }};
}
