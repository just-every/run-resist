import {el,eyebrow,facts,human,note,number,stamp} from './dom.mjs';

function group(title, rows) {return el('section','inspect-section',eyebrow(title),facts(rows));}
export function coverageContent(frame) {
  const s = frame.summary, account = frame.account, inventory = frame.inventory;
  const visible = s?.targets ?? frame.targets.length;
  const rows = [
    ['Workers in scope',number(visible)],['Status received',number(s?.received)],
    ['Observation ready',number(s?.observationReady)],['Real-time ready',number(s?.realTimeReady)],['Enforcement ready',number(s?.enforcementReady)],
    ['Active holds',number(s?.activeHolds)],['Reporting hold status',number(s?.holdStatusKnown) + ' / '+number(visible)],
  ];
  const history = Object.entries({holdsApplied:'Holds applied',limitedRequests:'Requests limited',repairs:'Responses repaired',observedResponses:'Responses observed',alerts:'Alerts'})
    .map(([k,label]) => [label,number(s?.history?.[k]) + (Number.isFinite(s?.historyCoverage?.[k]) ? ' · '+number(s.historyCoverage[k])+' reporting' : '')]);
  const sections = [note('Readiness checked ' + stamp(frame.asOf) + '.'),
    group('Worker readiness',rows),Object.values(s?.history ?? {}).some(Number.isFinite) ? group('Intervention receipts',history) : el('section','inspect-section',eyebrow('Intervention receipts'),note('This check contains no intervention history.'))];
  if (inventory) sections.push(group('Inventory coverage',[
    ['Workers listed',number(inventory.listed)],['Workers outside this view',number(inventory.outsideSelected)],
    ['Catalogue seed families',number(inventory.catalogueSeeds)],['Catalogue Worker surfaces',number(inventory.catalogueWorkers)],
    ['Workers without assignments',number(s?.coverage?.unassigned)],['Unclassified Workers',number(s?.coverage?.unclassified)],
    ['Inventory observed',stamp(inventory.asOf)],
  ]));
  if (account) {
    sections.push(group('Account health',[
      ['Identity',human(account.identity)],['Schedule',human(account.schedule?.state)],
      ['Last scheduled check',stamp(account.schedule?.lastScheduledAt)],['Controller cycle',human(account.cycle?.state)],
      ['Periodic metrics',human(account.sources?.periodic?.state)],['Perimeter source',human(account.sources?.perimeter?.state)],
    ]));
    const notes = [...new Set([...(account.reasons ?? []),...(account.warnings ?? [])])];
    if (notes.length) sections.push(el('section','inspect-section',eyebrow('Reported gaps'),el('ul','reason-list',notes.map(n => el('li','',human(n))))));
  } else sections.push(note('Account-wide checks are outside this reader’s scope.'));
  return sections;
}
export function hostedContent(receipt) {
  if (!receipt) return [note('No hosted receipt in this view.')];
  return [
    note('Outcomes from the isolated hosted canary run.'),
    group('Recorded outcomes',[['Holds applied',number(receipt.holdsApplied)],['Requests limited',number(receipt.limitedRequests)],
      ['Origin denials',number(receipt.originDenials)],['Holds expired',number(receipt.expired)],['Responses repaired',number(receipt.repairs)],
      ['Responses observed',number(receipt.observedResponses)],['Lease duration',Number.isFinite(receipt.leaseMs) ? number(receipt.leaseMs/1000)+' seconds' : 'Unknown']]),
    group('Session record',[['Started',stamp(receipt.startedAt)],['Completed',stamp(receipt.completedAt)],['Checked',stamp(receipt.checkedAt)],
      ['Canary removed',receipt.removed === true ? 'Confirmed' : 'Unconfirmed'],['Grant revoked',receipt.grantRevoked === true ? 'Confirmed' : 'Unconfirmed']]),
  ];
}
