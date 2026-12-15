const period = 5 * 60_000;

// Only a confirmed multi-zone signal from one completed analytics window is
// eligible. Build the public record afresh to keep provider dimensions private.
export function perimeterWindow({ start, end, affectedZones, requests, sampled }, now) {
  if (
    !Number.isSafeInteger(start) || start < 0 || start % period !== 0 ||
    !Number.isSafeInteger(end) || end !== start + period || end > now ||
    !Number.isSafeInteger(affectedZones) || affectedZones < 2 ||
    !Number.isSafeInteger(requests) || requests < affectedZones ||
    typeof sampled !== 'boolean'
  ) throw new TypeError('Invalid perimeter observation');
  return { start, end, affectedZones, requests, sampled };
}
