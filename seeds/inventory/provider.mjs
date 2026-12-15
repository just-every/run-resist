const API = "https://api.cloudflare.com/client/v4";

export const accountPattern = /^[a-f0-9]{32}$/;
export const scriptPattern = /^[a-zA-Z0-9_-]{1,255}$/;
export const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const dnsLabelPattern = new RegExp(labelPattern, "i");

export function normalizeDnsLabel(value) {
  return typeof value === "string" && dnsLabelPattern.test(value) ? value.toLowerCase() : undefined;
}

export function hostname(value) {
  return typeof value === "string" && value.length <= 253 && value.includes(".") &&
    value.split(".").every(label => labelPattern.test(label));
}

export function canonicalTimestamp(value) {
  const match = typeof value === "string" &&
    /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(value);
  if (!match) return undefined;
  const [, date, time, fraction = "", offset] = match;
  const second = date + "T" + time;
  const local = new Date(second + "Z");
  // Date normalizes impossible dates such as February 30 and times such as 24:00.
  if (!Number.isFinite(local.getTime()) || local.toISOString().slice(0, 19) !== second) return undefined;
  const utc = new Date(second + offset.toUpperCase());
  if (utc.getUTCFullYear() < 0 || utc.getUTCFullYear() > 9999) return undefined;
  // Date handles the offset at whole-second precision. Keep all significant fractional digits.
  let end = fraction.length;
  while (end > 3 && fraction[end - 1] === "0") end--;
  const digits = fraction.slice(0, end).padEnd(3, "0");
  return utc.toISOString().slice(0, 19) + "." + digits + "Z";
}

export function timestamp(value) {
  return canonicalTimestamp(value) !== undefined;
}

export function requireInventory(condition, source) {
  if (!condition) throw new Error(`Incomplete Cloudflare inventory: ${source}`);
}

export function client(token, fetcher) {
  return async (source, path, query = {}, absentCode) => {
    const url = new URL(API + path);
    url.search = new URLSearchParams(query).toString();
    let response;
    try {
      response = await fetcher(url.toString(), {
        method: "GET",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new Error(`Cloudflare inventory request failed: ${source}`);
    }
    if (!response.ok && !(absentCode && response.status === 404)) {
      throw new Error(`Cloudflare inventory request failed: ${source} (HTTP ${response.status})`);
    }
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error(`Invalid Cloudflare inventory response: ${source}`);
    }
    if (response.status === 404 && body?.success === false &&
        body.errors?.length === 1 && body.errors[0]?.code === absentCode) return null;
    requireInventory(response.ok && body?.success === true &&
      (body.errors == null || (Array.isArray(body.errors) && body.errors.length === 0)), source);
    return body;
  };
}

export async function pages(get, { source, path, perPage = 100, query = {}, singlePage = false }) {
  const read = page => get(source, path, { ...query, per_page: perPage, page });
  let body = await read(1);
  if (singlePage && body.result_info == null) {
    requireInventory(Array.isArray(body.result), source);
    return body.result;
  }
  const total = body.result_info?.total_count;
  const size = body.result_info?.per_page;
  requireInventory(Number.isSafeInteger(total) && total >= 0 && Number.isInteger(size) && size > 0 &&
    size <= perPage, source);
  const lastPage = Math.max(1, Math.ceil(total / size));
  const rows = [];
  for (let page = 1; page <= lastPage; page += 1) {
    if (page > 1) body = await read(page);
    const { result, result_info: info } = body;
    const expected = Math.min(size, total - (page - 1) * size);
    requireInventory(Array.isArray(result) && result.length === expected && info?.page === page &&
      info.per_page === size && info.total_count === total && info.count === expected &&
      (info.total_pages === undefined || info.total_pages === lastPage ||
       (total === 0 && info.total_pages === 0)), source);
    rows.push(...result);
  }
  return rows;
}

export function indexRows(rows, key, source) {
  const index = new Map();
  for (const row of rows) {
    const id = key(row);
    requireInventory(typeof id === "string" && !index.has(id), source);
    index.set(id, row);
  }
  return index;
}
