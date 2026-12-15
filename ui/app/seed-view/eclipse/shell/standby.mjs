import './standby.css';
import {el,icon} from '../../dom.mjs';

const setup = {
  local: ['This local preview has no Cloudflare connection. Traffic readings require a deployed site.',
    'How to connect Cloudflare', 'In Run Edit Run Business, deploy Resist with approved read access and the Workers you want to see. Open the private site returned by deployment.'],
  business: ['Traffic collection is off. Connect approved app deployments or configure Cloudflare traffic readings.',
    'Set up traffic readings', 'In Run Edit Run Business, add the authorized account, inventory and analytics readers and the exact Worker list to Resist. Redeploy the same site and check for a fresh reading.'],
  independent: ['This dashboard has no approved Cloudflare traffic source.',
    'Set up traffic readings', 'Ask the account operator to review the site grant, authorize Cloudflare readers and select the Workers to display. Redeploy the site and verify the first reading.'],
};

function trafficMessage(state,hosting) {
  if (state === 'off') {
    const [body,label,help] = setup[hosting];
    const traffic = el('details','ecl-setup',el('summary','',label),el('p','',help));
    if (hosting !== 'business') return ['Traffic collection is off',body,traffic];
    const checks = el('details','ecl-setup',el('summary','','Check app deployments'),
      el('p','','Ask your Business manager to connect approved app deployment records to Resist. These checks work without traffic readers.'));
    return ['Set up Resist',body,el('div','',checks,traffic)];
  }
  if (state === 'ended') return ['Session ended',hosting === 'business' ?
    'Sign in again with your owner key or from your Run Edit Run Business.' : 'Sign in again with your owner key.',
    Object.assign(el('a','ecl-standby-signin','Open sign-in',icon('arrow')),{href:'/signin'})];
  if (state === 'unavailable') return ['Reading unavailable',
    'Resist could not load a verified traffic reading. It will check again automatically.'];
  return ['Waiting for a reading',
    'The collector is configured. This view opens automatically when a verified traffic reading arrives.'];
}

export function hostedStandby(hosting) {
  const title = el('h1','ecl-standby-heading');
  title.id = 'ecl-standby-heading';
  const detail = el('p','ecl-standby-detail');
  const action = el('div');
  const copy = el('div','ecl-standby-copy',el('p','ecl-kicker','Private console'),title,detail,action);
  const orb = el('div','ecl-standby-art',el('div','ecl-standby-orb'));
  orb.setAttribute('aria-hidden','true');
  const node = el('main','ecl-main ecl-blocked ecl-standby',copy,orb);
  node.setAttribute('aria-labelledby',title.id);
  return {node, set(state) {
    if (!state || node.dataset.state === state) return;
    node.dataset.state = state;
    const [heading,body,control] = trafficMessage(state,hosting);
    title.textContent = heading;
    detail.textContent = body;
    action.replaceChildren(...(control ? [control] : []));
  }};
}
