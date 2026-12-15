import { PAGE_LIMIT, providerResponse } from "../../../metrics/provider.mjs";
import { recentGroups } from "./groups.mjs";

const DATASET = "httpRequestsAdaptiveGroups";
const RECENT_LIMIT = 64;
const FILTER = `filter: {
  clientRequestHTTPHost_in: $hosts, datetime_geq: $from, datetime_lt: $to, requestSource: "eyeball"
}`;
const QUERY = `query SeedOriginCountries($account: string, $hosts: [string!], $from: Time, $to: Time) {
  viewer { accounts(filter: { accountTag: $account }) {
    accountTag
    ${DATASET}(limit: ${PAGE_LIMIT}, ${FILTER}) {
      count
      avg { sampleInterval }
      dimensions { clientRequestHTTPHost clientCountryName securityAction datetimeMinute }
    }
    latest: ${DATASET}(
      limit: ${RECENT_LIMIT},
      orderBy: [datetime_DESC, clientRequestHTTPHost_ASC, clientCountryName_ASC],
      ${FILTER}
    ) {
      count
      dimensions { datetime clientRequestHTTPHost clientCountryName }
    }
  } }
}`;

export async function readCountryGroups(hosts, { accountId, token, window, fetcher }) {
  const body = await providerResponse({
    fetcher, token, window, query: QUERY, variables: { account: accountId, hosts },
  });
  if (body?.errors != null && (!Array.isArray(body.errors) || body.errors.length)) {
    throw new Error("Cloudflare analytics returned GraphQL errors");
  }
  const accounts = body?.data?.viewer?.accounts;
  const account = accounts?.[0];
  const groups = account?.[DATASET];
  const newest = account?.latest;
  if (!Array.isArray(accounts) || accounts.length !== 1 || account?.accountTag !== accountId ||
      !Array.isArray(groups) || !Array.isArray(newest) || newest.length > RECENT_LIMIT) {
    throw new Error("Incomplete Cloudflare analytics results");
  }
  if (groups.length >= PAGE_LIMIT) return null;

  const approved = new Set(hosts);
  if (groups.some((group) => !approved.has(group?.dimensions?.clientRequestHTTPHost))) {
    throw new Error("Invalid Cloudflare country group");
  }
  const recent = recentGroups(newest, approved, window);
  const latest = recent[0]?.timestamp ?? null;
  const hasRequests = groups.some((group) => group?.count > 0);
  if (hasRequests !== (latest !== null)) {
    throw new Error("Incomplete Cloudflare analytics results");
  }
  return { groups, recent, latest };
}
