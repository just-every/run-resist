const displayNames = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], {type: 'region', fallback: 'none'})
  : null;

export function countryCode(value) {
  if (value === null || value === undefined) return 'ZZ';
  const code = String(value).trim().toUpperCase();
  if (code === 'ZZ') return 'ZZ';
  if (!/^[A-Z]{2}$/.test(code)) return 'ZZ';
  // CLDR accepts this common alias; the ISO and flag code is GB.
  return code === 'UK' ? 'GB' : code;
}

export function countryName(value) {
  const code = countryCode(value);
  if (code === 'ZZ') return 'Unknown location';
  try {
    const name = displayNames?.of(code);
    if (typeof name === 'string' && name && name.toUpperCase() !== code && name !== 'Unknown Region') return name;
  } catch { /* Older runtimes may not recognize a region code. */ }
  return 'Unknown location';
}

export function countryFlag(value) {
  const code = countryCode(value);
  if (code === 'ZZ' || countryName(code) === 'Unknown location') return '◎';
  const points = [...code].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65);
  return String.fromCodePoint(...points);
}
