// Each collision starts from zero compression, peaks after 34 ms, then rings
// down. Simultaneous requests illuminate the same material patch.
const attack = .034;
const tail = .18;

function ramp(fraction) {
  const t = Math.max(0, Math.min(1, fraction));
  return t * t * (3 - 2 * t);
}

export function loadEclipse(packet, age, lifetime) {
  // The occupancy of an individual arrival grows and vanishes continuously.
  // Most requests are between the two short ramps and contribute exactly one.
  packet.count += age < attack ? ramp(age / attack) :
    age > lifetime - tail ? ramp((lifetime - age) / tail) : 1;

  // The pressure pulse is unimodal. Only the oldest rising and youngest
  // releasing arrivals can be its maximum, however many share this packet.
  if (age < attack) packet.rising = Math.max(packet.rising, age);
  else packet.releasing = Math.min(packet.releasing, age);
}

export function sampleEclipse(packet, time, binStart, lifetime) {
  const age = time - packet.first;
  const gain = 1 - .52 * Math.exp(-Math.max(0, packet.count - 1) / 28);
  const rise = ramp(packet.rising / attack);
  const release = packet.releasing < lifetime ?
    Math.exp(-8 * (packet.releasing - attack)) * ramp((lifetime - packet.releasing) / tail) : 0;
  const pressure = gain * Math.max(rise, release);

  // A coherent front travels from the first *actual* collision. Bring this
  // wave to rest before that timestamp can leave the rolling event window.
  // Later arrivals retain their own full pressure tails after the front ends.
  const coherent = ramp((lifetime - (time - binStart)) / tail);
  const strength = gain * Math.min(1, packet.count);
  const wave = strength * (1 - age / lifetime) ** 2 * coherent;
  return {y: packet.y, age, strength, pressure, wave};
}
