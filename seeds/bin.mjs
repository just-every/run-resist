#!/usr/bin/env node
import { help, parseCLI } from './cli/options.mjs';
import { runEntry } from './cli/process.mjs';

const commands = new Map([
  ['site', 'Build or deploy the private Resist website'],
  ['deploy', 'Plan, build and verify a defender deployment'],
  ['doctor', 'Check scoped account and defender readiness'],
  ['report', 'Render an offline readiness report'],
  ['view', 'Explore the live or recorded defence view'],
  ['fleet', 'Review defence across explicitly selected installations'],
  ['receipts', 'Verify owner-supplied deployment receipts'],
  ['wiring', 'Manage exact routes or plan Tail delivery'],
  ['producer', 'Build a signed HTTPS entrypoint for a seed release'],
  ['repair', 'Apply an approved source or Worker security release'],
  ['evidence', 'Import verified receipts into a local SQLite evidence graph']
]);
const helpFlags = ['--help', '-h'];

async function commandHelp(command) {
  if (command === 'receipts') {
    const { runReceiptImport } = await import('./receipts.mjs');
    const result = await runReceiptImport(['--help']);
    return result.help;
  }
  if (command === 'wiring') {
    const { runWiring } = await import('./wiring.mjs');
    const result = await runWiring(['--help']);
    return result.usage.replaceAll('node seeds/wiring.mjs', 'resist-seeds wiring');
  }
  if (command === 'repair') {
    return 'Usage\n  resist-seeds repair init|once|watch|status GRANT_FILE STATE_SQLITE\n' +
      '  resist-seeds repair status-token GRANT_FILE TOKEN_FILE';
  }
  if (command === 'evidence') {
    return 'Usage\n  resist-seeds evidence --discovery FILE --manifest FILE --metrics FILE --db FILE --out FILE\n\n' +
      'Import matching private receipts into SQLite and write its graph. Use private paths outside Git.';
  }
  if (!commands.has(command)) {
    parseCLI([command, '--help']);
    return help;
  }
}

async function main([command, ...args]) {
  if (!command || [...helpFlags, 'help'].includes(command)) {
    console.log(help);
    console.log('\nAdditional commands');
    for (const [name, description] of commands) console.log(`  ${name.padEnd(10)} ${description}`);
    console.log('\nRun resist-seeds <command> --help for command options.');
    return;
  }
  if (command === 'site' && args[0] === 'signin') {
    process.exitCode = await runEntry(new URL('site/auth/signin.mjs', import.meta.url), args.slice(1));
    return;
  }
  const wantsHelp = (args.length === 1 && helpFlags.includes(args[0])) || (!args.length && command === 'site');
  if (wantsHelp || !args.length && ['receipts', 'repair'].includes(command)) {
    const usage = await commandHelp(command);
    if (usage) return console.log(usage);
  }
  const dedicated = commands.has(command);
  const entry = new URL(dedicated ? `${command}.mjs` : 'cli.mjs', import.meta.url);
  const forwarded = dedicated ? (wantsHelp ? ['--help'] : args) : [command, ...args];
  process.exitCode = await runEntry(entry, forwarded);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
