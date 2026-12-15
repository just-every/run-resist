// At startup, attribution uses the current verified hostname attachment.
// A change seen during renewal starts a new interval for the new owner.
export function rememberScope(targets, previous, observedAt) {
  const scripts = new Map();
  const hosts = new Map();
  for (const target of targets) {
    const {script, seed, boundRevision, workerId} = target;
    const lastScript = previous?.scripts.get(script);
    const continuous = lastScript?.seed === seed && lastScript.workerId === workerId;
    const assignedAt = continuous ? lastScript.since : previous ? observedAt : 0;
    const since = boundRevision ? Math.max(assignedAt, Date.parse(boundRevision)) : assignedAt;
    scripts.set(script, {seed, since, ...(workerId && {workerId})});
    for (const host of target.hosts) {
      const prior = previous?.hosts.get(host);
      const same = prior?.script === script && prior.seed === seed;
      const attachedAt = same ? prior.since : previous ? observedAt : 0;
      hosts.set(host, {script, seed, since:Math.max(since, attachedAt)});
    }
  }
  return {hosts, scripts};
}

export function countryScope(scope, owners, start) {
  const targets = [];
  let pendingHosts = 0;
  for (const {script, hosts} of scope.targets) {
    const eligible = hosts.filter(host => owners.hosts.get(host).since <= start);
    pendingHosts += hosts.length - eligible.length;
    if (eligible.length) targets.push({script, hosts:eligible});
  }
  return {targets, pendingHosts};
}
