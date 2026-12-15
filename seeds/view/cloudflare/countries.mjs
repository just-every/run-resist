import { isHost, isScopeId, isScript, queryBatches } from "../../metrics/provider.mjs";
import { countryRows } from "./http/groups.mjs";
import { readCountryGroups } from "./http/query.mjs";

const SPLIT_BATCHES = 4;

export async function readCountries({ accountId, token, targets, start, end, fetcher = fetch }) {
  if (!isScopeId(accountId) || !Array.isArray(targets)) {
    throw new Error("Invalid Cloudflare country scope");
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || start >= end || end > 253_402_300_799_000) {
    throw new Error("Invalid Cloudflare country window");
  }

  const hosts = new Map();
  const scripts = new Set();
  for (const target of targets) {
    const { script, hosts: approvedHosts } = target ?? {};
    if (!isScript(script) || scripts.has(script) || !Array.isArray(approvedHosts)) {
      throw new Error("Invalid Cloudflare country target");
    }
    scripts.add(script);
    for (const host of approvedHosts) {
      if (!isHost(host) || hosts.has(host)) throw new Error("Invalid Cloudflare country hostname");
      hosts.set(host, script);
    }
  }

  // Cloudflare truncates Time filters and returns edge event timestamps at
  // whole-second resolution. Ceiling both bounds preserves [start, end).
  const window = {
    start: Math.ceil(start / 1_000) * 1_000,
    end: Math.ceil(end / 1_000) * 1_000,
  };
  if (!hosts.size || window.start === window.end) return { rows: [], sampled: false, latest: null };

  const names = [...hosts.keys()];
  const read = (batch) => readCountryGroups(batch, { accountId, token, window, fetcher });
  const initial = await read(names);
  let batches = [initial];
  if (!initial && names.length > 1) {
    // Retry a capped query only once, with disjoint hostname batches over
    // the same time bounds. A still-capped batch cannot certify coverage.
    batches = await queryBatches(names, read, Math.ceil(names.length / SPLIT_BATCHES));
  }
  if (batches.some((batch) => batch === null)) throw new Error("Truncated Cloudflare analytics results");

  const groups = batches.flatMap((batch) => batch.groups);
  const recent = batches.flatMap((batch) => batch.recent);
  const { rows, sampled } = countryRows(groups, recent, hosts, window);
  const newest = Math.max(...batches.map((batch) => batch.latest ?? -1));
  if (rows.some(({ lastSeen }) => lastSeen > newest)) {
    throw new Error("Incomplete Cloudflare analytics results");
  }
  return { rows, sampled, latest: newest === -1 ? null : newest };
}
