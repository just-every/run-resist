import { isCount, isDimension, sampledInterval } from "../../../metrics/provider.mjs";
import { COUNTRY_CODES } from "./codes.mjs";

const MINUTE = 60_000;
const minuteOf = (timestamp) => Math.floor(timestamp / MINUTE) * MINUTE;
const locationKey = (host, countryCode, timestamp) => JSON.stringify([host, countryCode, timestamp]);

function eventTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return NaN;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || !new Date(timestamp).toISOString().startsWith(value.slice(0, 19))) {
    return NaN;
  }
  return timestamp;
}

function normalizedCountry(code) {
  if (code === null) return null;
  if (typeof code === "string" && /^(?:[a-z0-9]{2})?$/i.test(code)) return code.toUpperCase();
}

export function recentGroups(groups, hosts, { start, end }) {
  const seen = new Set();
  let previous = end;
  return groups.map((group) => {
    const { clientRequestHTTPHost: host, clientCountryName, datetime } = group?.dimensions ?? {};
    const countryCode = normalizedCountry(clientCountryName);
    const timestamp = eventTime(datetime);
    if (!hosts.has(host) || countryCode === undefined || !isCount(group?.count) || group.count === 0) {
      throw new Error("Invalid Cloudflare country observation");
    }
    if (!(timestamp >= start && timestamp < end && timestamp <= previous)) {
      throw new Error("Invalid Cloudflare country observation time");
    }
    const key = locationKey(host, countryCode, timestamp);
    if (seen.has(key)) throw new Error("Duplicate Cloudflare country observation");
    seen.add(key);
    previous = timestamp;
    return { host, countryCode, timestamp };
  });
}

export function countryRows(groups, recent, hosts, { start, end }) {
  const seen = new Set();
  const totals = new Map();
  const firstMinute = minuteOf(start);
  const exactTimes = new Map();
  for (const { host, countryCode, timestamp } of recent) {
    const key = locationKey(host, countryCode, minuteOf(timestamp));
    exactTimes.set(key, Math.max(exactTimes.get(key) ?? 0, timestamp));
  }
  let sampled = false;

  for (const group of groups) {
    const {
      clientRequestHTTPHost: host, clientCountryName: code, securityAction: action, datetimeMinute,
    } = group?.dimensions ?? {};
    const script = hosts.get(host);
    const minute = eventTime(datetimeMinute);
    const countryCode = normalizedCountry(code);
    const sampleInterval = group?.avg?.sampleInterval;
    const count = group?.count;
    if (!script || minute % MINUTE !== 0 || minute < firstMinute || minute >= end ||
        countryCode === undefined ||
        (action !== null && !isDimension(action)) || !isCount(count) || !sampledInterval(sampleInterval)) {
      throw new Error("Invalid Cloudflare country group");
    }

    const dimensionKey = JSON.stringify([host, countryCode, action, minute]);
    if (seen.has(dimensionKey)) throw new Error("Duplicate Cloudflare country group");
    seen.add(dimensionKey);
    if (!count) continue;

    const country = COUNTRY_CODES.has(countryCode) ? countryCode : null;
    const rowKey = JSON.stringify([script, country]);
    // The two queries can sample differently. Refine a positive minute group
    // only when the finer observation agrees on hostname, country and minute.
    const exact = exactTimes.get(locationKey(host, countryCode, minute));
    const lastSeen = exact ?? Math.max(minute, start);
    const lastSeenPrecision = exact === undefined ? "minute" : "second";
    const row = totals.get(rowKey) ?? {
      script, country, count: 0, blockedKnown: true, knownBlocked: 0, lastSeen, lastSeenPrecision,
    };
    // Cloudflare's count already accounts for sampling. Its explicit block
    // action measures blocks even when a request never reached the Worker.
    row.count += count;
    if (action === null) row.blockedKnown = false;
    if (action === "block") row.knownBlocked += count;
    if (!isCount(row.count)) throw new Error("Invalid Cloudflare country total");
    if (lastSeen > row.lastSeen || (lastSeen === row.lastSeen && lastSeenPrecision === "second")) {
      row.lastSeen = lastSeen;
      row.lastSeenPrecision = lastSeenPrecision;
    }
    totals.set(rowKey, row);
    sampled ||= sampleInterval > 1;
  }

  const rows = [...totals.values()]
    .map(({ blockedKnown, knownBlocked, ...row }) => ({
      ...row, blocked: blockedKnown ? knownBlocked : null,
      ...(!blockedKnown && knownBlocked > 0 ? { knownBlocked } : {}),
    }))
    .sort((a, b) => a.script.localeCompare(b.script) || (a.country ?? "").localeCompare(b.country ?? ""));
  return { rows, sampled };
}
