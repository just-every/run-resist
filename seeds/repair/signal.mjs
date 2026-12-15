// Shared with the optional release workflow. Only the defender's authenticated
// target ledger can corroborate an active, deterministic, scoped origin signal.
export const uuid = v => typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);

export function eligibleEvent(event, grant, now) {
  return event.type === 'action' && event.script === grant.script && event.receipt === 'active' &&
    event.origin === 'deterministic' && uuid(event.id) && uuid(event.alertId) &&
    Number.isSafeInteger(event.at) && event.at === event.started && event.at <= now &&
    now-event.at < 120_000 && Number.isSafeInteger(event.expires) && event.expires > now;
}

export function currentEnrollment(status, grant, now) {
  const {coverage,enrollment,serving} = status;
  const matchesPins = row => typeof grant.deploymentId === 'string' && typeof grant.activeVersion === 'string' &&
    row?.deploymentId === grant.deploymentId && row?.activeVersion === grant.activeVersion;
  if (status.accountId !== grant.accountId || status.service !== grant.service ||
      !matchesPins(enrollment) || serving?.state !== 'matched' || !matchesPins(serving) ||
      !Number.isSafeInteger(serving.checkedAt) || serving.checkedAt > now || serving.checkedAt < coverage?.checkedAt ||
      !matchesPins(coverage?.lastDelivery?.serving) || coverage.lastDelivery.serving.state !== 'matched' ||
      coverage.lastDelivery.serving.checkedAt !== serving.checkedAt ||
      status.script !== grant.script || status.revision !== grant.revision || status.mode !== 'enforce' ||
      status.paused !== false || !Number.isSafeInteger(status.validUntil) || status.validUntil <= now ||
      status.validUntil > now + 900_000 || enrollment?.script !== grant.script ||
      enrollment.revision !== grant.revision || enrollment.mode !== 'enforce' ||
      coverage?.script !== grant.script || coverage.inventory !== 'listed' || coverage.verification !== 'matched' ||
      coverage.enrollment !== 'enforce' || !Array.isArray(coverage.issues) || coverage.issues.length ||
      (!Number.isSafeInteger(coverage.checkedAt) || coverage.checkedAt <= 0 || coverage.checkedAt > now) ||
      coverage.lastDelivery?.delivered !== true || coverage.lastDelivery.generation !== coverage.checkedAt ||
      (grant.effect === 'cloudflare-version' && (now - coverage.checkedAt >= 900_000 ||
        !Array.isArray(enrollment.hosts) || !enrollment.hosts.includes(grant.healthHost)))) return false;
  return true;
}

export function corroborated(status, grant, actionId, alertId, now) {
  if (!currentEnrollment(status,grant,now) || !Array.isArray(status.active) || !Array.isArray(status.alerts)) return false;
  const actions = status.active.filter(row => row.id === actionId && row.alertId === alertId);
  const alerts = status.alerts.filter(row => row.id === alertId && row.actionId === actionId);
  if (actions.length !== 1 || alerts.length !== 1) return false;
  const [action] = actions, [alert] = alerts;
  return action.origin === 'deterministic' && action.receipt === 'active' && action.expires > now &&
    action.expires <= status.validUntil && Number.isSafeInteger(action.at) && action.at <= now &&
    (grant.effect !== 'cloudflare-version' || action.at >= grant.validFrom) &&
    now-action.at < 120_000 && alert.at === action.at && alert.source === 'edge' &&
    alert.kind === 'denials' && alert.eligible === true && alert.receipt === 'active' &&
    Number.isSafeInteger(alert.requests) && alert.requests >= 8 && alert.requests === alert.denials &&
    alert.errors === 0 && alert.successes === 0 && alert.spanMs >= 1000;
}
