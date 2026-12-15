const single = 'OWNER_BINDINGS';
const countKey = 'OWNER_BINDINGS_COUNT';
const partBytes = 4096;
const maxParts = 32;
const utf8 = new TextEncoder();

export function bindingEntries(env) {
  return Object.keys(env).filter(key => key === single || key.startsWith(single + '_'))
    .sort().map(key => [key, env[key]]);
}

export function bindingSecrets(bindings) {
  if (bindings === undefined) return {};
  const text = JSON.stringify(bindings);
  const size = utf8.encode(text).length;
  if (size <= partBytes) return {[single]:text};
  if (size > maxParts * partBytes) throw new Error('Owner bindings exceed the installation capacity.');

  const parts = [];
  let part = '', bytes = 0;
  for (const scalar of text) {
    const width = utf8.encode(scalar).length;
    if (bytes + width > partBytes) {
      parts.push(part);
      part = '';
      bytes = 0;
    }
    part += scalar;
    bytes += width;
  }
  parts.push(part);
  if (parts.length > maxParts) throw new Error('Owner bindings exceed the installation capacity.');
  return {...Object.fromEntries(parts.map((body, i) => [single + '_' + i, body])),
    [countKey]:String(parts.length)};
}

function validatePart(value) {
  if (typeof value !== 'string' || !value.length || utf8.encode(value).length > partBytes ||
      !value.isWellFormed()) throw new Error('Invalid owner binding secret.');
  return value;
}

export function readBindingSecrets(env) {
  const entries = bindingEntries(env);
  if (!entries.length) return undefined;
  if (entries.length === 1 && entries[0][0] === single) return validatePart(entries[0][1]);
  const count = Number(env[countKey]);
  if (!Number.isInteger(count) || count < 2 || count > maxParts || String(count) !== env[countKey] ||
      entries.length !== count + 1 || Object.hasOwn(env,single)) throw new Error('Incomplete owner binding secrets.');
  const parts = [];
  for (let i = 0; i < count; i++) parts.push(validatePart(env[single + '_' + i]));
  return parts.join('');
}
