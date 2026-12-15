import { parseArgs } from 'node:util';

const operator = ['manifest', 'admin-host'];
const target = [...operator, 'script'];
const commands = {
  discover: { required: ['account', 'service', 'out'], optional: ['admin-host', 'catalogue-file', 'route-host'] },
  propose: { required: ['discovery', 'out'], optional: ['catalogue', 'script', 'script-file'] },
  pin: { required: ['manifest', 'out'] },
  validate: { required: ['manifest', 'out'], optional: ['discovery'] },
  metrics: { required: ['manifest', 'out'] },
  build: { required: ['manifest', 'out'], optional: ['discovery'] },
  'inline-token': { required: ['manifest', 'script', 'out'] },
  'https-token': { required: ['manifest', 'script', 'out'] },
  'manager-grant': { required: ['manifest', 'script', 'out'], optional: ['ttl-seconds'] },
  'manager-status': { required: ['reader'] },
  'manager-alerts': { required: ['reader'], optional: ['after'] },
  'manager-watch': { required: ['reader'], optional: ['after'] },
  check: { required: operator },
  status: { required: operator },
  target: { required: target, optional: ['status-reader'] },
  pause: { required: target },
  resume: { required: target },
  release: { required: [...target, 'action-id'] },
  alerts: { required: operator, optional: ['after', 'wait'] },
  watch: { required: operator, optional: ['after'] }
};

const labels = {
  reader: 'DIRECTORY', 'ttl-seconds': 'SECONDS', account: 'ID', service: 'NAME', 'admin-host': 'HOST', out: 'PATH',
  'catalogue-file': 'PATH', discovery: 'FILE', script: 'ID', 'script-file': 'FILE',
  'route-host': 'HOST', manifest: 'FILE', 'action-id': 'ID', after: 'CURSOR', wait: 'SECONDS'
};

function usage(name, flag) {
  const label = labels[flag];
  if (flag === 'route-host' || (name === 'propose' && flag === 'script')) return `--${flag} ${label} ...`;
  return `--${flag}${label ? ' ' + label : ''}`;
}

export const help = [
  'Usage\n  resist-seeds <command> [options]',
  ...Object.entries(commands).map(([name, { required, optional = [] }]) => [
    `  ${name}`,
    ...required.map(flag => usage(name, flag)),
    ...optional.map(flag => `[${usage(name, flag)}]`)
  ].join(' ')),
  '',
  'Use a private directory outside Git for receipts, manifests, and builds.',
  'Environment variables',
  '  INVENTORY_TOKEN    Cloudflare account inventory reader',
  '  ANALYTICS_TOKEN    Cloudflare account analytics reader',
  '  REPAIR_FEED_KEY    Issuer key for manager-grant',
  '  ADMIN_KEY          Deployed defender operator bearer key',
  '  TARGET_STATUS_TOKEN  Per-script credential for target --status-reader',
  '  IP_KEY             Defender HMAC key for local inline token derivation'
].join('\n');

export function parseCLI(args) {
  const [command, ...argv] = args;
  if (!command || command === 'help' || command === '--help') return { command: 'help' };
  if (!Object.hasOwn(commands, command)) throw new Error('Unknown command. Run with --help.');
  if (argv.length === 1 && argv[0] === '--help') return { command: 'help' };
  const { required, optional = [] } = commands[command];
  const options = Object.fromEntries([...required, ...optional].map(name => [name, {
    type: labels[name] ? 'string' : 'boolean',
    multiple: name === 'route-host' || (command === 'propose' && name === 'script')
  }]));
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options, tokens: true });
  } catch {
    throw new Error(`Invalid options. Run ${command} --help.`);
  }
  const provided = new Set();
  for (const token of parsed.tokens) {
    if (token.kind !== 'option') continue;
    if (provided.has(token.name) && !options[token.name].multiple) throw new Error(`Duplicate --${token.name}.`);
    provided.add(token.name);
  }
  for (const name of required) {
    if (!parsed.values[name]) throw new Error(`Specify --${name}.`);
  }
  return { command, args: parsed.values };
}
