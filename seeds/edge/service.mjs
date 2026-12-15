import { WorkerEntrypoint } from 'cloudflare:workers';
import { ingressLedger, policy } from '../runtime/policy.mjs';
import { deriveIngressToken } from './token.mjs';

const encoder = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function unavailable() { throw new Error('Invalid seed ingress'); }

// Both ingress transports use this exact enrollment check and field projection.
export function projectIngress(operation, data) {
  if (!data || Object.getPrototypeOf(data) !== Object.prototype ||
      typeof data.script !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(data.script)) unavailable();
  const target = policy().target(data.script);
  if (!target || !target.hosts.includes(data.host) ||
      typeof data.key !== 'string' || !/^[0-9a-f]{64}$/.test(data.key)) unavailable();
  const recording = operation === 'record';
  const allowed = recording ? ['script', 'host', 'key', 'status', 'eventId', 'at', 'mutation'] : ['script', 'host', 'key'];
  const input = {host: data.host, key: data.key};
  if (recording && Object.hasOwn(data, 'incident')) {
    if (!['shared-cookie-observed', 'shared-cookie-repaired'].includes(data.incident)) unavailable();
    allowed.push('incident');
    input.incident = data.incident;
  }
  if (Object.keys(data).length !== allowed.length || !allowed.every(k => Object.hasOwn(data, k))) unavailable();
  if (recording) {
    if (typeof data.mutation !== 'boolean' || !Number.isInteger(data.status) || data.status < 100 || data.status > 599 ||
        typeof data.eventId !== 'string' || !uuid.test(data.eventId) || !Number.isSafeInteger(data.at) ||
        data.at <= 0 || data.at > Date.now() || data.at < Date.now() - 120_000) unavailable();
    Object.assign(input, {status: data.status, eventId: data.eventId, at: data.at, mutation: data.mutation});
  }
  return {target, input};
}

async function receive(env, token, operation, data) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) unavailable();
  const {target, input} = projectIngress(operation, data);
  const expected = await deriveIngressToken(env.IP_KEY, policy().accountId, target.script);
  if (!crypto.subtle.timingSafeEqual(encoder.encode(token), encoder.encode(expected))) unavailable();
  return ingressLedger(env, target)[operation](input);
}

export class SeedIngress extends WorkerEntrypoint {
  admit(token, data) { return receive(this.env, token, 'admit', data); }
  repairGrant(token, data) { return receive(this.env, token, 'repairGrant', data); }
  record(token, data) { return receive(this.env, token, 'record', data); }
}
