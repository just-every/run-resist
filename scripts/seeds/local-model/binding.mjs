import {execFile} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {MODEL, modelInput} from '../../../seeds/model.mjs';

// Explicit development binding backed by a compiled Apple FoundationModels
// evaluator. No subprocess or local-model module is imported by the Worker.
export function createLocalAI(executable) {
  if (typeof executable !== 'string' || !isAbsolute(executable)) throw new TypeError('local-model-path-required');
  return {
    async run(model, input) {
      if (model !== MODEL) throw new Error('unknown-model');
      // Rebuild from validated scalars, even if the dev transport was handed
      // additional messages, a schema, or generation parameters by a caller.
      const content = input?.messages?.[1]?.content;
      if (typeof content !== 'string' || content.length > 512) throw new TypeError('invalid-local-packet');
      const request = modelInput(JSON.parse(content));
      const schema = request.response_format.json_schema.properties;
      const envelope = {
        instructions: request.messages[0].content,
        packet: request.messages[1].content,
        ids: schema.id.enum,
        actions: schema.action.enum,
        reasons: schema.reason.enum,
      };
      const result = await new Promise((resolve, reject) => {
        const process = execFile(executable, [], {timeout: 30_000, maxBuffer: 4096}, (error, stdout) => {
          if (error) reject(new Error('local-model-failed'));
          else resolve(stdout);
        });
        process.stdin.on('error', reject);
        process.stdin.end(JSON.stringify(envelope));
      });
      return {response: JSON.parse(result)};
    },
  };
}
