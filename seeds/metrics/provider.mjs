const API = "https://api.cloudflare.com/client/v4/graphql";
const MINUTE = 60_000;
const WINDOW = 5 * MINUTE;
const SETTLE = 3 * MINUTE;
const BATCH_SIZE = 100;
const CONCURRENCY = 4;

export const PAGE_LIMIT = 5_000;
export const isScopeId = (value) => typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
export const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
export const isDimension = (value) => typeof value === "string" && /^[a-z][a-z0-9_-]{0,63}$/i.test(value);
export const isScript = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,255}$/.test(value);
export const isHost = (value) =>
  typeof value === "string" && value.length <= 253 && value.includes(".") &&
  value.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));

export function scope(id, values, valid) {
  if (!isScopeId(id) ||
      !Array.isArray(values) || values.length === 0 || new Set(values).size !== values.length ||
      !Array.from(values).every(valid)) {
    throw new Error("Invalid Cloudflare analytics scope");
  }
}

export function completedWindow(now) {
  if (!Number.isSafeInteger(now) || now < WINDOW + SETTLE || now > 253_402_300_799_999) {
    throw new Error("Invalid Cloudflare analytics time");
  }
  // Recent buckets can be understated while Cloudflare finishes aggregation.
  const end = Math.floor((now - SETTLE) / WINDOW) * WINDOW;
  return { start: end - WINDOW, end, observedAt: now };
}

export function requireToken(token) {
  if (typeof token !== "string" || !token.trim()) throw new Error("Missing Cloudflare analytics credential");
}

export async function providerResponse({ fetcher, token, query, variables, window }) {
  requireToken(token);
  let response;
  try {
    response = await fetcher(API, {
      method: "POST",
      // Workers supports manual redirects. The non-2xx check below refuses
      // every redirect, so credentials never follow a new destination.
      redirect: "manual",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({
        query,
        variables: { ...variables, from: new Date(window.start).toISOString(), to: new Date(window.end).toISOString() },
      }),
    });
  } catch {
    throw new Error("Cloudflare analytics request failed");
  }
  if (!response?.ok) {
    if (response?.status === 429) throw new Error("Cloudflare analytics rate limit");
    throw new Error("Cloudflare analytics HTTP error");
  }
  try {
    return await response.json();
  } catch {
    throw new Error("Invalid Cloudflare analytics JSON");
  }
}

export async function providerRows({ fetcher, token, query, variables, window, level, id, field }) {
  const body = await providerResponse({ fetcher, token, query, variables, window });
  if (body?.errors != null && (!Array.isArray(body.errors) || body.errors.length)) {
    throw new Error("Cloudflare analytics returned GraphQL errors");
  }
  const scoped = body?.data?.viewer?.[level];
  const idField = level === "accounts" ? "accountTag" : "zoneTag";
  const rows = scoped?.[0]?.[field];
  if (!Array.isArray(scoped) || scoped.length !== 1 || scoped[0]?.[idField] !== id || !Array.isArray(rows)) {
    throw new Error("Incomplete Cloudflare analytics results");
  }
  if (rows.length >= PAGE_LIMIT) throw new Error("Truncated Cloudflare analytics results");
  return rows;
}

export function bucket(value, window) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/.test(value)) return NaN;
  const minute = Date.parse(value);
  return minute >= window.start && minute < window.end ? minute : NaN;
}

export function sampledInterval(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 1;
}

export async function queryBatches(names, query, batchSize = BATCH_SIZE) {
  const groups = [];
  for (let i = 0; i < names.length; i += batchSize) groups.push(names.slice(i, i + batchSize));
  const chunks = [];
  for (let i = 0; i < groups.length; i += CONCURRENCY) {
    chunks.push(...await Promise.all(groups.slice(i, i + CONCURRENCY).map(query)));
  }
  return chunks.flat();
}
