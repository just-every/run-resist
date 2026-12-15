import {readGrant} from '../../cli/grant.mjs';
import {accountPattern, canonicalTimestamp} from '../../inventory/provider.mjs';

const readKey = /^resist-manager-v1\.read\.([a-f0-9]{32})\.(\d{13})\.[a-f0-9]{64}$/;

export function readerIdentity(key) {
  const match = typeof key === 'string' && readKey.exec(key);
  return match && match[0] === key ? {nonce:match[1], expires:Number(match[2])} : null;
}

export function parseReaders(raw, accountId) {
  try {
    if (typeof raw !== 'string' || raw.length > 4096 || !raw.isWellFormed() ||
        new TextEncoder().encode(raw).length > 4096) throw new Error();
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries) || !entries.length) throw new Error();
    const seen = new Set();
    return entries.map(entry => {
      if (!entry || Object.keys(entry).length !== 3 || !Object.hasOwn(entry, 'grant') ||
          !Object.hasOwn(entry, 'key') || !Object.hasOwn(entry, 'workerId')) throw new Error();
      const {key, workerId} = entry;
      const grant = readGrant(entry.grant, {approved:true});
      const [target] = grant.targets;
      if (typeof workerId !== 'string' || !accountPattern.test(workerId) || !readerIdentity(key) ||
          grant.accountId !== accountId || grant.targets.length !== 1 ||
          !canonicalTimestamp(target.revision) || seen.has(target.script)) throw new Error();
      seen.add(target.script);
      return {grant, key, workerId};
    });
  } catch {
    throw new Error('Invalid Resist manager reader configuration.');
  }
}
