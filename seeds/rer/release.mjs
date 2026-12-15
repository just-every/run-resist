import { runEntry } from '../cli/process.mjs';

const siteFlag = /^--site(?==|$)/;
const defenderFlag = /^--manifest(?==|$)/;

async function main([operation, ...args]) {
  if (operation === 'setup') {
    const site = args.indexOf('--site');
    if (site === -1) return runEntry(new URL('../bin.mjs', import.meta.url), ['fleet', ...args]);
    args.splice(site, 1);
    return runEntry(new URL('../site/setup/command.mjs', import.meta.url), args);
  }
  if (!['build', 'deploy'].includes(operation)) throw new Error('Expected the rer setup, build or deploy operation.');
  if (!args.length || (args.length === 1 && ['--help', '-h'].includes(args[0]))) {
    const pairOptions = operation === 'deploy' ? ' [--business-session SESSION --business-grant GRANT [--requested-for WORDS]]' : '';
    const deployOptions = operation === 'deploy' ? ' [--apply]' : '';
    console.log([
      'Private Resist website',
      `  rer ${operation} -- --site PRIVATE_SITE_GRANT --out NEW_DIR${operation === 'deploy' ? ' [--apply | --verify --previous RECEIPT]' : ''}${pairOptions}`,
      'Scoped defender',
      `  rer ${operation} -- --manifest PRIVATE_DEFENDER_GRANT --out NEW_DIR${deployOptions}`,
      '',
      'See OPERATIONS.md for deployment and update options.'
    ].join('\n'));
    return 0;
  }

  const site = args.some(arg => siteFlag.test(arg));
  const defender = args.some(arg => defenderFlag.test(arg));
  if (site === defender) throw new Error('Choose the private Resist website with --site or the scoped defender with --manifest.');
  const entry = new URL(site ? '../site.mjs' : '../deploy.mjs', import.meta.url);
  const forwarded = site ? args.map(arg => arg.replace(siteFlag, '--manifest')) : args;
  if (operation === 'build' && !forwarded.includes('--dry-run')) forwarded.unshift('--dry-run');
  return runEntry(entry, forwarded);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
