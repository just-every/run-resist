import { accountPattern, client, requireInventory, scriptPattern } from "./provider.mjs";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function readDeployment({ accountId, script, token, fetcher = fetch }) {
  if (typeof accountId !== "string" || !accountPattern.test(accountId) ||
      typeof script !== "string" || !scriptPattern.test(script) ||
      typeof token !== "string" || !token.trim()) {
    throw new Error("Cloudflare account, script and inventory token required");
  }
  const get = client(token, fetcher);
  const path = `/accounts/${accountId}/workers/scripts/${encodeURIComponent(script)}/deployments`;
  // Cloudflare lists the deployment currently serving traffic first.
  const { result, result_info: info } = await get("active Worker deployment", path, { page: 1, per_page: 1 });
  const deployments = result?.deployments;
  const firstPage = info == null || (typeof info === "object" && !Array.isArray(info) &&
    (info.page === undefined || info.page === 1) &&
    (info.per_page === undefined || info.per_page === 1) &&
    (info.count === undefined || info.count === 1));
  requireInventory(Array.isArray(deployments) && deployments.length === 1 && firstPage,
    "active deployment page");

  const deployment = deployments[0];
  const version = Array.isArray(deployment?.versions) && deployment.versions.length === 1 ?
    deployment.versions[0] : undefined;
  requireInventory(typeof deployment?.id === "string" && uuid.test(deployment.id) &&
    version?.percentage === 100 && typeof version.version_id === "string" && uuid.test(version.version_id),
    "single serving Worker version");
  return { activeVersion: version.version_id, deploymentId: deployment.id };
}
