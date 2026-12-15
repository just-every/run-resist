import {isAbsolute} from 'node:path';
import {parseArgs} from 'node:util';
import {Pending, requireInput} from '../activation/state.mjs';
import {enroll} from './enroll.mjs';
import {identifier, maxTargets} from './scope.mjs';

const help = `Use the paired manager's current managed Cloudflare bridge and Business session.
rer business run --grant <id> -- node seeds/managed/command.mjs --session <id> \\
  --dashboard <absolute Resist owner receipt> --target <seed>=<absolute sibling owner receipt> [--apply]

Use each installation's private .rer/deploy/<environment>.json. Repeat --target
for up to ${maxTargets} selected, paired siblings. Omit --apply to verify and report
without writing. Check observation.status for not_enrolled, waiting, stale or
current. Only a current sample includes each app's state.
--apply replaces the full list. Repeat on daily passes and after deploying a
changed release. The list expires within 36 hours. Stop and expired signed
policy suspend checks. Use --disconnect --apply instead of targets to clear it.
Only deployment identity and liveness are checked. No traffic readings or blocking.`;

function parse() {
  const {values,tokens} = parseArgs({tokens:true,options:{session:{type:'string'},dashboard:{type:'string'},
    target:{type:'string',multiple:true},apply:{type:'boolean'},disconnect:{type:'boolean'}}});
  const single = tokens.filter(t => t.name !== 'target').map(t => t.name);
  requireInput(single.length === new Set(single).size,help);
  const {session,dashboard,apply = false,disconnect = false} = values;
  const targets = (values.target ?? []).map(arg => {
    const at = arg.indexOf('=');
    return {seed:arg.slice(0,at),path:arg.slice(at+1)};
  }).sort((a,b) => a.seed.localeCompare(b.seed));
  const names = new Set(['resist',...targets.map(t => t.seed)]);
  requireInput(session?.trim() && dashboard && isAbsolute(dashboard) &&
    (disconnect ? !targets.length : targets.length > 0 && targets.length <= maxTargets) &&
    names.size === targets.length + 1 && targets.every(t => identifier.test(t.seed) && isAbsolute(t.path)),help);
  return {session,dashboard,targets,apply,disconnect};
}

if (process.argv.length === 3 && process.argv[2] === '--help') console.log(help);
else {
  let options;
  try {
    options = parse();
    console.log(JSON.stringify(await enroll(options)));
  } catch (error) {
    console.error(error instanceof Pending ? error.message : !options ? help :
      'Enrollment could not be confirmed. Check the current Business grant, owner receipts and dashboard release.');
    process.exitCode = 1;
  }
}
