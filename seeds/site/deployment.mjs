export function deploymentIdentity(env) {
  const {RER_DEPLOY_SOURCE:sourceSha, RER_DEPLOY_FINGERPRINT:fingerprint, RER_VERSION} = env;
  const versionId = RER_VERSION?.id;
  if (!/^[a-f0-9]{40}$/.test(sourceSha) || !/^[a-f0-9]{64}$/.test(fingerprint) ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(versionId)) return null;
  return {sourceSha,fingerprint,versionId};
}
