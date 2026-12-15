import { ValidationError } from './errors.mjs';

const SYMBOLIC_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]*$/;
export const MAX_FILTER_LIMIT = 100_000;

export function assertExactObject(value, name, allowedKeys) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${name} must be an object.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new ValidationError(`${name} must be a plain object.`);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !allowedKeys.has(key)) throw new ValidationError(`${name} contains an unsupported field.`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor?.get || descriptor?.set || !descriptor?.enumerable) {
      throw new ValidationError(`${name} must contain enumerable data fields only.`);
    }
  }
}

export function assertSymbolic(value, name, maxLength = 192) {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || !SYMBOLIC_PATTERN.test(value)) {
    throw new ValidationError(`${name} must be a bounded symbolic string.`);
  }
  return value;
}

export function assertCanonicalTimestamp(value, name) {
  if (typeof value !== 'string' || value.length !== 24) {
    throw new ValidationError(`${name} must be a canonical ISO-8601 UTC timestamp.`);
  }
  const epoch = Date.parse(value);
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString() !== value) {
    throw new ValidationError(`${name} must be a canonical ISO-8601 UTC timestamp.`);
  }
  return value;
}

export function normalizeAppendOptions(options) {
  if (options === undefined) return { ingestedAt: new Date().toISOString() };
  assertExactObject(options, 'append options', new Set(['ingestedAt']));
  return {
    ingestedAt: Object.hasOwn(options, 'ingestedAt')
      ? assertCanonicalTimestamp(options.ingestedAt, 'ingestedAt')
      : new Date().toISOString(),
  };
}

export function normalizeListOptions(options) {
  if (options === undefined) return { environment: undefined, limit: 1_000 };
  assertExactObject(options, 'list options', new Set(['environment', 'limit']));
  const environment = Object.hasOwn(options, 'environment')
    ? assertSymbolic(options.environment, 'environment', 128)
    : undefined;
  const limit = Object.hasOwn(options, 'limit') ? options.limit : 1_000;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_FILTER_LIMIT) {
    throw new ValidationError(`limit must be an integer from 1 to ${MAX_FILTER_LIMIT}.`);
  }
  return { environment, limit };
}
