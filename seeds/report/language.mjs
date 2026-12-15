const reasons = {
  'unknown': ['Unrecognized check result', 'status'],
  'identity-mismatch': ['Defender or Worker identity did not match', 'identity'],
  'account-unconfirmed': ['Account status could not be verified', 'status'],
  'access-denied': ['Status read was denied', 'identity'],
  'target-not-found': ['Worker status was unavailable at the selected defender', 'identity'],
  'status-unavailable': ['Status reply was unavailable', 'status'],
  'request-throttled': ['Status service throttled the requests', 'requests'],
  'request-deadline': ['Status read window ended before this Worker was reached', 'requests'],
  'request-budget-exhausted': ['Request budget ended before this Worker was reached', 'requests'],
  'schedule-stale': ['Scheduled run was stale at the time of the check', 'schedule'],
  'schedule-overdue': ['Scheduled run was overdue at the time of the check', 'schedule'],
  'schedule-never-received': ['No scheduled run was recorded', 'schedule'],
  'account-status-stale': ['Account status was stale', 'schedule'],
  'controller-cycle-missing': ['Controller cycle was missing', 'schedule'],
  'controller-cycle-stale': ['Controller cycle was stale', 'schedule'],
  'controller-cycle-incomplete': ['Controller cycle had yet to complete', 'schedule'],
  'controller-deliveries-unconfirmed': ['Controller did not confirm all expected deliveries', 'schedule'],
  'latest-controller-check-failed': ['Latest controller check failed', 'schedule'],
  'controller-enrollment-mismatch': ['Controller roster differed from the selected Workers', 'inventory'],
  'inventory-unconfirmed': ['Current account inventory was unconfirmed', 'inventory'],
  'periodic-source-unconfirmed': ['Current periodic metrics window was unconfirmed', 'periodic'],
  'enrollment-missing': ['Worker enrollment was missing', 'inventory'],
  'enrollment-drift': ['Worker enrollment differed from the settings used for this check', 'inventory'],
  'target-check-missing-or-stale': ['Worker check generation was missing or stale', 'schedule'],
  'target-delivery-unconfirmed': ['Worker did not confirm delivery for the check generation', 'schedule'],
  'inventory-unverified': ['Worker inventory was unverified', 'inventory'],
  'inventory-unavailable': ['Worker inventory was unavailable', 'inventory'],
  'inventory-awaiting-check': ['Worker inventory was waiting for reconciliation', 'schedule'],
  'inventory-unknown': ['Worker inventory status was unknown', 'inventory'],
  'periodic-acceptance-unconfirmed': ['Periodic metrics acceptance was unconfirmed', 'periodic'],
  'periodic-received': ['Periodic metrics acceptance was unconfirmed', 'periodic'],
  'periodic-unavailable': ['Periodic metrics were unavailable', 'periodic'],
  'periodic-unknown': ['Periodic metrics status was unknown', 'periodic'],
  'live-status-incomplete': ['Pause, hold or detector status was incomplete', 'status'],
  'enforce-mode-required': ['Requested enforcement check requires approved enforce mode', 'inventory'],
  'deployment-drift': ['Serving version or deployment differed from the approved pins', 'inventory'],
  'deployment-unavailable': ['Serving deployment status was unavailable', 'inventory'],
  'pins-missing': ['Approved serving deployment pins were missing', 'inventory'],
  'deployment-unconfirmed': ['Enrollment or serving deployment match was unconfirmed for this cycle', 'inventory'],
  'lease-missing-or-expired': ['Enforcement lease was missing, expired or invalid', 'schedule'],
  'paused': ['Worker was paused at check time', 'pause'],
  'admission-unconfirmed': ['At least one enrolled host lacked recent admission under the current lease', 'admission'],
  'admission-evidence-insufficient': ['Admission evidence was incomplete or unavailable. Enforcement is not confirmed.', 'admission'],
  'edge-transport-missing': ['Edge transport receipt was missing', 'delivery'],
  'edge-transport-stale': ['Edge transport receipt was stale', 'delivery'],
  'edge-accepted-missing': ['Edge detector acceptance was unrecorded', 'delivery'],
  'edge-accepted-stale': ['Edge detector acceptance was stale', 'delivery'],
  'edge-watermarks-diverged': ['Edge delivery and detector times diverged', 'delivery'],
  'edge-unknown': ['Edge delivery status was unknown', 'delivery'],
  'live-evidence-missing': ['Neither edge nor Tail had recent accepted observations', 'delivery'],
  'recent-detector-drops': ['Detector recently discarded observations', 'pressure'],
  'perimeter-partial': ['Perimeter data was partial', 'perimeter'],
  'perimeter-unavailable': ['Perimeter data was unavailable', 'perimeter'],
  'perimeter-pending': ['Perimeter rollup was pending', 'perimeter'],
  'perimeter-unknown': ['Perimeter status was unknown', 'perimeter'],
  'missing-script': ['Worker was absent from current inventory', 'inventory'],
  'revision-drift': ['Worker revision changed', 'inventory'],
  'host-drift': ['Worker host assignments changed', 'inventory'],
  'host-quarantined': ['Inventory quarantined an expected hostname', 'inventory'],
  'invalid-assignment': ['Inventory could not verify the recorded assignment', 'inventory'],
  'account-mismatch': ['Inventory returned a different account', 'identity'],
  'route-unavailable': ['Provider route information was unavailable', 'delivery'],
  'route-ambiguous': ['Provider route ownership or precedence was ambiguous', 'delivery']
};

export const recovery = {
  holds: ['Check active traffic holds', 'Read fresh target status and verify origin health. The authorized operator can release an individual hold or pause the affected Worker. Verify public health again afterward.'],
  pause: ['Review paused Workers', 'Confirm why the Worker was paused and verify normal origin health. Before any authorized resume, confirm the current manifest, serving deployment and delivery again.'],
  identity: ['Confirm scope and read access', 'Match the approved manifest and exact target to the deployed defender. Verify the intended account reader or single-Worker status reader, then run doctor again.'],
  inventory: ['Reconcile inventory and serving versions', 'Verify Worker ownership, exact hosts and the current serving deployment. Follow the owner’s review process for manifest changes, then repeat the checks.'],
  schedule: ['Check the scheduled controller', 'Verify the deployed cron and the latest controller cycle. Review missing deliveries and leases after a complete scheduled run.'],
  admission: ['Verify admission on each host', 'Check that the serving inline wrapper requests admission or the enrolled same-host route is active. Visit each enrolled hostname after the serving check and run doctor again.'],
  delivery: ['Verify observation delivery', 'Check the exact edge route or inline binding and the Tail producer settings with the Worker owner. Confirm acceptance using approved test traffic and a fresh receipt.'],
  periodic: ['Check aggregate metrics coverage', 'Review the completed analytics window and analytics read access. Confirm delivery on the next cycle and account for missing rows or sampling.'],
  perimeter: ['Check perimeter coverage', 'Verify the intended hostnames, owned zones and security analytics access. Check the next completed window for coverage.'],
  pressure: ['Check detector and response capacity', 'Review the affected Worker’s recent status and budgets for discarded observations, model calls or holds. Confirm coverage again after the pressure clears.'],
  requests: ['Complete the status reads', 'Review the request budget and throttling. Repeat the check after the service recovers and compare the remaining Worker results.'],
  status: ['Read fresh status', 'Check the defender’s status using the approved read scope, then generate a fresh doctor receipt.']
};

const labels = {
  unknown: 'Unknown', matched: 'Matched', recent: 'Recent', overdue: 'Overdue', stale: 'Stale',
  'never-received': 'No run recorded', delivering: 'Delivering', completed: 'Completed',
  observe: 'Observe', enforce: 'Enforce', 'real-time': 'Real-time', manifest: 'Selected modes',
  received: 'Received', 'no-row': 'No analytics row', unavailable: 'Unavailable', pending: 'Pending',
  partial: 'Partial', unverified: 'Unverified', 'awaiting-check': 'Awaiting check',
  'no-verified-zones': 'No verified zones', 'no-enrolled-scripts': 'No enrolled Workers', 'no-zone': 'No verified zone',
  'recently-accepted': 'Recent signal accepted', 'transport-missing': 'Delivery unconfirmed', 'transport-stale': 'Delivery stale',
  'accepted-missing': 'Acceptance unconfirmed', 'accepted-stale': 'Acceptance stale',
  'watermarks-diverged': 'Delivery and acceptance diverged', accepted: 'Accepted',
  'acceptance-unconfirmed': 'Acceptance unconfirmed', drift: 'Drift detected', missing: 'Missing',
  'admission-confirmed': 'Admission confirmed', 'admission-incomplete': 'Admission incomplete',
  'admission-insufficient': 'Admission insufficient for enforcing',
  'observe-only': 'Observe only', 'deployment-drift': 'Deployment drift',
  'deployment-unavailable': 'Deployment unavailable', 'pins-missing': 'Serving pins missing',
  'inventory-unverified': 'Inventory unverified', 'deployment-unconfirmed': 'Deployment unconfirmed'
};

export const label = key => Object.hasOwn(labels, key) ? labels[key] : labels.unknown;
export const note = key => Object.hasOwn(reasons, key) ? reasons[key] : reasons.unknown;

export function knownNotes(value) {
  return Array.isArray(value) ? [...new Set(value.map(key =>
    typeof key === 'string' && Object.hasOwn(reasons, key) ? key : 'unknown'))] : [];
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = value => String(value).replace(/[&<>"']/g, character => entities[character]);
const dateFormat = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23', timeZoneName: 'short'
});
const numberFormat = new Intl.NumberFormat('en-US');
export const number = value => value == null ? 'Unknown' : numberFormat.format(value);

export function when(value) {
  if (value == null) return 'Unknown';
  const iso = new Date(value).toISOString();
  return `<time datetime="${iso}">${escapeHtml(dateFormat.format(value))}</time>`;
}

export function badge(text, tone = 'muted') {
  return `<span class="badge badge-${tone}">${escapeHtml(text)}</span>`;
}

export function facts(rows) {
  return `<dl class="facts">${rows.map(([name, value]) =>
    `<div><dt>${escapeHtml(name)}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

export function notes(keys) {
  return `<ul class="notes">${keys.map(key => `<li>${escapeHtml(note(key)[0])}</li>`).join('')}</ul>`;
}
