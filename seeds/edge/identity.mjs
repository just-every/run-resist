const encoder = new TextEncoder();
const signingKeys = new WeakMap();
const workerAddress = '[2a06:98c0:3600::103]';

// Only the public Cloudflare fetch ingress can call this adapter. A private
// service binding can manufacture both Request.cf and headers.
export function ingressAddress(request) {
  const colo = request.cf?.colo;
  if (typeof colo !== 'string' || !/^[A-Z]{3}$/.test(colo) || request.headers.has('cf-worker')) return;
  const ip = request.headers.get('cf-connecting-ip');
  if (!ip || ip.length > 45) return;
  if (ip.includes(':')) {
    if (!/^[a-fA-F0-9:.]+$/.test(ip)) return;
    try {
      const address = new URL('http://[' + ip + ']/').hostname;
      if (address !== workerAddress) return address;
    } catch {
      // Invalid IPv6 has no attributable actor.
    }
    return;
  }
  const octets = ip.split('.');
  if (octets.length !== 4 || octets.some(s => !/^(?:0|[1-9]\d{0,2})$/.test(s) || +s > 255)) return;
  // Cloudflare can replace a visitor IP with a hashed Class E pseudo IPv4.
  if (+octets[0] < 240) return ip;
}

export async function scopeKey(env, script, host, method, path, actor) {
  const secret = env.IP_KEY;
  if (typeof secret !== 'string' || secret.length < 32 || secret.length > 1024) {
    throw new Error('Invalid signing binding');
  }
  let cached = signingKeys.get(env);
  if (cached?.secret !== secret) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    cached = { secret, key };
    signingKeys.set(env, cached);
  }
  const material = JSON.stringify(['seed-edge-v1', script, host, method, path, actor]);
  const mac = await crypto.subtle.sign('HMAC', cached.key, encoder.encode(material));
  return Array.from(new Uint8Array(mac), byte => byte.toString(16).padStart(2, '0')).join('');
}
