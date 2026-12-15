import {decisionSchema, validateDecision, validatePacket} from './model/contract.mjs';

export {validateDecision, validatePacket};
export const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const tokenFields = [['prompt_tokens', 'input'], ['completion_tokens', 'output'], ['total_tokens', 'total']];

const instructions = [
  'You assess a short service-health window. The counts describe requests, not people. Copy the packet id.',
  'Choose the reason that best describes the counts, then the corresponding action.',
  'repeated-rejections: a sustained run of denials with no successes or errors. If eligible, choose throttle for a brief slowdown of this group.',
  'service-fault: a substantial share of many requests ended in errors. Escalate this to the on-call operator.',
  'unusual-volume: a significant surge may merit escalation. mixed-traffic or too-little-evidence: observe until there is clear evidence.',
  'A lone denial gives too little evidence. eligible=false only rules out throttle, and still permits escalation.',
].join(' ');

export function modelInput(packet) {
  const p = validatePacket(packet);
  return {
    messages: [
      {role: 'system', content: instructions},
      {role: 'user', content: JSON.stringify(p)},
    ],
    response_format: {type: 'json_schema', json_schema: decisionSchema(p)},
    max_tokens: 128,
    temperature: 0,
  };
}

export async function assess(ai, packet, meter) {
  const p = validatePacket(packet);
  const input = modelInput(p);
  let output;
  meter?.started();
  try {
    output = await ai.run(MODEL, input);
  } catch {
    throw new Error('model-unavailable');
  }
  // A provider may report billable tokens even when its decision is invalid.
  // Read only the documented synchronous Workers AI receipt fields.
  if (meter) {
    const usage = Object.getOwnPropertyDescriptor(output ?? {}, 'usage')?.value;
    if (usage && typeof usage === 'object') {
      const tokens = {};
      for (const [field, side] of tokenFields) {
        const quantity = Object.getOwnPropertyDescriptor(usage, field)?.value;
        if (Number.isSafeInteger(quantity) && quantity >= 0) {
          tokens[side + 'Tokens'] = quantity;
          tokens[side + 'Receipts'] = 1;
        }
      }
      if (Object.keys(tokens).length) meter.received(tokens);
    }
  }
  return validateDecision(p, output?.response);
}
