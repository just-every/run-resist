const packetFields = ['id', 'kind', 'source', 'requests', 'denials', 'errors', 'successes', 'spanMs', 'eligible'];
const decisionFields = ['id', 'action', 'reason'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const reasons = ['repeated-rejections', 'service-fault', 'mixed-traffic', 'too-little-evidence', 'unusual-volume'];

// Project data fields before serialization. Accessors, toJSON, symbols and
// unexpected fields cannot become a second input channel.
function fields(input, names, error) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Reflect.ownKeys(input).length !== names.length) throw new TypeError(error);
  const values = {};
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(input, name);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) throw new TypeError(error);
    values[name] = descriptor.value;
  }
  return Object.freeze(values);
}

function integer(value, max) {
  return Number.isSafeInteger(value) && value >= 0 && value <= max;
}

export function validatePacket(input) {
  const p = fields(input, packetFields, 'invalid-model-packet');
  if (typeof p.id !== 'string' || p.id.length !== 36 || !uuid.test(p.id) ||
      !['denials', 'rate', 'errors', 'surge'].includes(p.kind) ||
      !['edge', 'tail', 'periodic'].includes(p.source) ||
      !integer(p.requests, 0x7fffffff) || !integer(p.spanMs, 86_400_000) ||
      ![p.errors, p.denials, p.successes].every(n => integer(n, p.requests)) ||
      typeof p.eligible !== 'boolean') throw new TypeError('invalid-model-packet');
  if (p.eligible && (p.source !== 'edge' || !['denials', 'rate'].includes(p.kind) ||
      p.requests < 2 || p.requests !== p.denials || p.successes !== 0 || p.errors !== 0)) {
    throw new TypeError('invalid-model-eligibility');
  }
  return p;
}

function allowedActions(p) {
  return p.eligible ? ['observe', 'escalate', 'throttle'] : ['observe', 'escalate'];
}

export function decisionSchema(p) {
  return {
    type: 'object',
    properties: {
      reason: {type: 'string', enum: [...reasons]},
      action: {type: 'string', enum: allowedActions(p)},
      id: {type: 'string', enum: [p.id]},
    },
    required: [...decisionFields],
    additionalProperties: false,
  };
}

export function validateDecision(packet, input) {
  const p = validatePacket(packet);
  const d = fields(input, decisionFields, 'invalid-model-decision');
  if (d.id !== p.id || !allowedActions(p).includes(d.action) || !reasons.includes(d.reason) ||
      (d.action === 'throttle' && d.reason !== 'repeated-rejections')) {
    throw new TypeError('invalid-model-decision');
  }
  return d;
}
