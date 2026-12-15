import {equalMac, ingressPrefix, proofScheme, readText, signDelivery, signReceipt} from './https-protocol.mjs';

export function httpsLedger(token, scope) {
  async function send(operation, data) {
    const timeout = operation === 'record' ? 3000 : 200;
    const signal = AbortSignal.timeout(timeout);
    const path = ingressPrefix + scope.script + '/' + operation;
    const body = JSON.stringify({script: scope.script, ...data});
    const at = Date.now();
    const nonce = crypto.randomUUID();
    const mac = await signDelivery(token, scope, path, body, {at, nonce});
    const response = await fetch('https://' + scope.adminHost + path, {
      method: 'POST', redirect: 'manual', signal,
      headers: {authorization: proofScheme + ' ' + at + '.' + nonce + '.' + mac, 'content-type': 'application/json'},
      body,
    });
    const expectedStatus = operation === 'record' ? 204 : 200;
    if (response.status !== expectedStatus) {
      if (response.body) response.body.cancel().catch(() => {});
      throw new Error('HTTPS ingress unavailable');
    }
    const content = expectedStatus === 204 ? '' : await readText(response, 256, timeout);
    const expected = await signReceipt(token, mac, expectedStatus, content);
    if (!equalMac(expected, response.headers.get('resist-ingress-receipt'))) throw new Error('Invalid ingress receipt');
    if (expectedStatus === 200) return JSON.parse(content);
  }
  return {
    admit: data => send('admit', data),
    repairGrant: data => send('repairGrant', data),
    record: data => send('record', data),
  };
}
