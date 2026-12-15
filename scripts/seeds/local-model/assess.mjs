import {assess} from '../../../seeds/model.mjs';
import {createLocalAI} from './binding.mjs';

const binding = createLocalAI(process.argv[2]);
let text = '';
try {
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    text += chunk;
    if (text.length > 512) throw new Error('oversize');
  }
  console.log(JSON.stringify(await assess(binding, JSON.parse(text))));
} catch {
  console.error('local-assessment-failed');
  process.exitCode = 1;
}
