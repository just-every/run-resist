import {countryScope} from '../../view/cloudflare/monitor/hosts.mjs';
import {edgeWindow} from '../../view/cloudflare/monitor/project.mjs';

export function ownedWindow(scope, owners, now) {
  const rolling = edgeWindow(now);
  let first = Infinity;
  for (const host of owners.hosts.values()) first = Math.min(first, host.since);
  // Provider filters have second precision. Round up so even the first partial
  // second preceding verified ownership stays outside the query.
  const start = Math.max(rolling.start, Math.ceil(first / 1000) * 1000);
  const shortened = start > rolling.start && start < rolling.end;
  // Once any host covers the full interval it retains it. A new assignment
  // cannot shrink the window or discard measurements for mature peers.
  const window = shortened ? {start, end:rolling.end} : rolling;
  const edge = countryScope(scope, owners, window.start);
  return {window, edge:{...edge, shortened, waiting: first !== Infinity && start >= rolling.end}};
}
