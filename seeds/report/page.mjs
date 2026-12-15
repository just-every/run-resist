import { createHash } from 'node:crypto';
import { interaction } from './interaction.mjs';
import { badge, escapeHtml, facts, label, note, notes, number, recovery, when } from './language.mjs';
import { style } from './styles.mjs';
import { workers } from './worker-list.mjs';

const hash = value => createHash('sha256').update(value).digest('base64');
const ratio = (value, total) => `${number(value)} <span> / ${number(total)}</span>`;
const measured = (value, covered) => covered ? number(value) : 'Unknown';
const stateTone = state => ['recent', 'received', 'completed'].includes(state) ? 'good' : 'attention';

function statusCard(receipt) {
  const { account, ok, required, totals } = receipt;
  const result = ok ? 'Required checks met' : 'Needs attention';
  return `<aside class="readiness ${ok ? 'ready' : 'attention'}" aria-labelledby="readiness-title">
    <p class="eyebrow readiness-kicker"><span class="dot" aria-hidden="true"></span> Readiness at check time</p>
    <h2 id="readiness-title">${result}</h2>
    ${account ? facts([
      ['Last scheduled run', when(account.schedule.lastScheduledAt)],
      ['Schedule at check', label(account.schedule.state)],
      ['Status reads', `${number(totals.received)} of ${number(totals.targets)} Workers returned status`],
      ...(totals.enforceTargets ? [['Enforce Workers not confirmed on every host', number(totals.admissionIncomplete)]] : [])
    ]) : facts([
      ['Status', totals.received ? 'Worker status received' : 'Worker status unavailable'],
      ['Required check', label(required === 'manifest' ? receipt.targets[0].required : required)],
      ['Read scope', 'Single Worker'],
      ...(receipt.targets[0].mode === 'enforce' ? [['Host admission', receipt.targets[0].telemetry.admission.state === 'complete' ?
        'Confirmed for every enrolled host' : 'Insufficient for enforcing']] : [])
    ])}
  </aside>`;
}

function metric(name, value, description) {
  return `<div><dt>${name}</dt><dd class="metric-value">${value}</dd><dd class="metric-note">${description}</dd></div>`;
}

function metrics(receipt) {
  const { totals } = receipt;
  const total = totals.targets;
  if (receipt.scope === 'target') {
    const [row] = receipt.targets;
    const inventory = row.inventory === 'matched' ? 'Matched' : label(row.inventory);
    const edge = row.telemetry?.edge.state === 'recently-accepted';
    const pause = row.paused === true ? 'Paused' : row.paused === false ? 'Unpaused' : 'Unknown';
    return `<dl class="metrics four" aria-label="Worker coverage and effects">
      ${metric('Inventory', inventory, 'Worker inventory verification')}
      ${metric('Edge signals', edge ? 'Recent' : 'Unconfirmed', edge ? 'Detector accepted a recent signal' : 'No recent signal recorded')}
      ${metric('Active holds', number(row.holds), 'Reported at check time')}
      ${metric('Pause', pause, 'Operator pause status')}
    </dl>`;
  }
  const unread = total - totals.received;
  return `<dl class="metrics" aria-label="Coverage and effects">
    ${metric('Inventory matched', ratio(totals.verified, total), 'Matched in Worker status')}
    ${metric('Recent edge signals', ratio(totals.edgeAccepted, total), totals.edgeAccepted === total ?
      'Recent signal for every Worker' : `No recent signal for ${number(total - totals.edgeAccepted)}`)}
    ${metric('Workers to review', ratio(totals.attention, total), unread ? `Status unread for ${number(unread)}` :
      totals.attention ? 'One or more required checks have gaps' : 'All Workers met their required checks')}
    ${metric('Active holds', measured(totals.activeHolds, totals.holdStatusKnown), `Status known for ${number(totals.holdStatusKnown)} of ${number(total)}`)}
    ${metric('Paused Workers', measured(totals.paused, totals.pauseStatusKnown), `Status known for ${number(totals.pauseStatusKnown)} of ${number(total)}`)}
  </dl>`;
}

function accountSignals({ account, required, totals, requests }) {
  const { schedule, cycle, sources } = account;
  const sourceRow = (name, source) => [
    name, `${badge(label(source.state), stateTone(source.state))}<span class="fact-detail">${when(source.observedAt)}</span>`
  ];
  return `<section class="chapter" id="signals" aria-labelledby="signals-title">
    <div class="section-heading">
      <h2 id="signals-title">Coverage signals</h2>
      <p>A recent signal means the defender’s detector received an observation. Verify route and binding settings separately.</p>
    </div>
    <div class="signal-grid">
      <section class="panel">
        <h3>Controller &amp; analytics</h3>
        ${facts([
          ['Expected next run at check', when(schedule.nextExpectedAt)],
          ['Last operator run', when(schedule.lastOperatorAt)],
          ['Controller cycle', `${badge(label(cycle.state), stateTone(cycle.state))}<span class="fact-detail">${when(cycle.completedAt ?? cycle.generation)}</span>`],
          ['Controller deliveries', `${number(cycle.succeeded)} confirmed · ${number(cycle.failed)} failed · ${number(cycle.expected)} expected`],
          sourceRow('Inventory read', sources.inventory),
          sourceRow('Periodic metrics read', sources.periodic),
          ['Periodic window end', when(sources.periodic.end)],
          sourceRow('Perimeter rollup', sources.perimeter)
        ])}
      </section>
      <section class="panel">
        <h3>Delivery &amp; gaps</h3>
        ${facts([
          ['Required checks', label(required)],
          ['Workers ready for observation', number(totals.observationReady)],
          ['Workers ready for real-time checks', number(totals.realTimeReady)],
          ...(totals.enforceTargets ? [['Enforce Workers not confirmed on every host', number(totals.admissionIncomplete)]] : []),
          ['Recent Tail signals', `${number(totals.tailAccepted)} of ${number(totals.targets)}`],
          ['Periodic accepted / no row', `${number(totals.periodicAccepted)} / ${number(totals.periodicNoRow)}`],
          ['Enrolled outside this check', number(account.outsideManifest)],
          ['Inventory candidates unassigned', number(account.inventoryCandidatesUnassigned)],
          ['Inventory scripts unclassified', number(account.inventoryScriptsUnclassified)],
          ['Status requests', `${number(requests.account)} account · ${number(requests.targets)} Worker · ${number(requests.limit)} budget`]
        ])}
      </section>
    </div>
    ${account.reasons.length || account.warnings.length ? `<div class="signal-grid account-notes">
      ${account.reasons.length ? `<div class="panel flagged"><h3>Account checks requiring attention</h3>${notes(account.reasons)}</div>` : ''}
      ${account.warnings.length ? `<div class="panel flagged"><h3>Account coverage advisories</h3>${notes(account.warnings)}</div>` : ''}
    </div>` : ''}
    <p class="coverage-note">A quiet window or an absent analytics row can also reflect limited coverage. Retest after deployments, delivery changes or gaps.</p>
  </section>`;
}

function incidents(receipt) {
  const { totals } = receipt;
  return `<section class="chapter incident-chapter" id="incidents" aria-labelledby="incidents-title">
    <div class="section-heading">
      <h2 id="incidents-title">Incidents &amp; traffic effects</h2>
      <p>Current holds at check time and recent capacity signals. Incident history and per-request effects are outside this receipt.</p>
    </div>
    <div class="incident-summary">
      ${facts([
        ['Workers ready for enforcement checks', number(totals.enforcementReady)],
        ...(totals.enforceTargets ? [
          ['Workers with incomplete admission evidence', number(totals.admissionIncomplete)],
          ['Hosts with confirmed admission', totals.admissionKnownHosts ?
            `${number(totals.admissionConfirmedHosts)} of ${number(totals.admissionKnownHosts)} with known evidence` : 'Unknown'],
          ['Hosts missing admission', totals.admissionKnownHosts ? number(totals.admissionMissingHosts) : 'Unknown']
        ] : []),
        ['Workers with active holds', measured(totals.holdTargets, totals.holdStatusKnown)],
        ['Workers with recent capacity signals', measured(totals.pressure, totals.received)]
      ])}
      <p class="quiet">A lease, recent edge acceptance and the other enforce checks describe readiness at the snapshot. An active hold is a temporary traffic limit. Confirm its current state with fresh status and origin health before acting.</p>
    </div>
  </section>`;
}

function recoverySection({ account, totals, targets }) {
  const keys = new Set();
  if (totals.activeHolds) keys.add('holds');
  if (totals.paused) keys.add('pause');
  for (const code of [...(account?.reasons ?? []), ...(account?.warnings ?? [])]) keys.add(note(code)[1]);
  for (const row of targets) {
    for (const code of [...row.reasons, ...(row.inventoryIssues ?? [])]) keys.add(note(code)[1]);
    if (row.mode === 'enforce' && row.telemetry?.admission.state !== 'complete') keys.add('admission');
  }
  if (totals.pressure) keys.add('pressure');
  if (account && (account.outsideManifest > 0 || account.inventoryCandidatesUnassigned > 0 ||
      account.inventoryScriptsUnclassified > 0)) keys.add('inventory');
  return `<section class="chapter" id="recovery" aria-labelledby="recovery-title">
    <div class="section-heading">
      <h2 id="recovery-title">Recovery</h2>
      <p>Use the approved operating scope and fresh status for any response. This offline report contains only the checks in the receipt.</p>
    </div>
    ${keys.size ? `<ol class="recovery">${[...keys].map(key => {
      const [title, detail] = recovery[key];
      return `<li><h3>${escapeHtml(title)}</h3><p>${escapeHtml(detail)}</p></li>`;
    }).join('')}</ol>` :
      '<p class="coverage-note">Repeat the check after deployments or changes to enrollment, routes, inline bindings or Tail delivery.</p>'}
  </section>`;
}

export function reportPage(receipt, context = '') {
  const { account, checkedAt, scope, targets } = receipt;
  const title = scope === 'target' ? escapeHtml(targets[0].script) : 'Coverage &amp; incidents';
  const scopeLabel = scope === 'target' ? 'Single Worker report' : 'Account report';
  const contentPolicy = `default-src 'none'; script-src 'sha256-${hash(interaction)}'; style-src 'sha256-${hash(style)}'; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta http-equiv="Content-Security-Policy" content="${contentPolicy}">
<title>Resist · ${title}</title>
<style>${style}</style>
</head>
<body>
<a class="skip" href="#main">Skip to report</a>
<header class="mast">
  <div class="wrap mast-content">
    <a class="brand" href="#main"><span aria-hidden="true" class="brand-mark"></span>Resist</a>
    <nav aria-label="Report sections">
      ${account ? '<a href="#signals">Coverage</a>' : ''}
      <a href="#workers">${account ? 'Workers' : 'Worker checks'}</a>
      <a href="#incidents">Incidents</a><a href="#recovery">Recovery</a>
    </nav>
    <span class="mast-label">Private report</span>
  </div>
</header>
<main id="main" class="wrap" tabindex="-1">
  <section class="hero" aria-labelledby="title">
    <div class="hero-intro">
      <p class="eyebrow">${scopeLabel} <span aria-hidden="true">·</span> Offline snapshot</p>
      <h1 id="title">${title}</h1>
      ${context ? `<p class="context">${escapeHtml(context)}</p>` : ''}
      <p class="lede">${account ?
        'Review verified inventory, delivery gaps and traffic effects for the selected Workers.' :
        'Coverage and traffic effects for one enrolled Worker. Account scheduling and other Workers are outside this read scope.'}</p>
      <p class="check-time">Readiness checked at <span id="checked-at">${when(checkedAt)}</span></p>
      <p class="snapshot-age" id="snapshot-age"></p>
    </div>
    ${statusCard(receipt)}
  </section>
  ${metrics(receipt)}
  ${account ? accountSignals(receipt) : ''}
  ${incidents(receipt)}
  ${workers(receipt)}
  ${recoverySection(receipt)}
</main>
<footer class="wrap footer">
  <span>Resist · Local doctor receipt</span>
  <span>Offline snapshot</span>
  <a href="#main">Back to top ↑</a>
</footer>
<script>${interaction}</script>
</body>
</html>
`;
}
