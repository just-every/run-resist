import {isAbsolute} from 'node:path';
import {parseArgs} from 'node:util';
import {Pending, requireInput} from '../activation/state.mjs';
import {enroll} from './enroll.mjs';
import {identifier, maxTargets} from './scope.mjs';

const help = `Use the paired manager's current managed Cloudflare bridge and Business session.
rer business run --grant <id> -- node seeds/managed/command.mjs --session <id> \\
  --dashboard <absolute Resist owner receipt> --target <seed>=<absolute sibling owner receipt> \\
  [--apply [--if-roster <revision> [--prior-member <seed>=<script>]]]

Use each installation's private .rer/deploy/<environment>.json. Repeat --target
for up to ${maxTargets} selected, paired siblings. Preview the complete approved
list without --apply. Private roster.state is empty, match or different.
sameMembers compares all seed and script pairs. retired marks prior withdrawal.
Confirm the full scope before --apply --if-roster <revision>. To remove or
replace a script repeat --prior-member for every previously recorded member.
If membership is uncertain make no change. Keep review values private.
For a repeat use the revision returned by the successful write. On conflict
stop for fresh review. Never retry automatically. Replacing or restarting an
enrollment requires review. Use --disconnect instead of targets to preview
withdrawal, then --apply --if-roster <revision> to clear it.
Renew daily and after changes. The list expires within 36 hours. Stop and
expired signed policy suspend checks. Check observation.status for not_enrolled,
waiting, stale or current. Only a current sample includes each app's state.
Only deployment identity and liveness are checked. No traffic readings or blocking.`;

function parse() {
  const {values,tokens} = parseArgs({tokens:true,options:{session:{type:'string'},dashboard:{type:'string'},
    target:{type:'string',multiple:true},'prior-member':{type:'string',multiple:true},
    apply:{type:'boolean'},disconnect:{type:'boolean'},'if-roster':{type:'string'}}});
  const single = tokens.filter(t => !['target','prior-member'].includes(t.name)).map(t => t.name);
  requireInput(single.length === new Set(single).size,help);
  const {session,dashboard,apply = false,disconnect = false} = values;
  const ifRoster = values['if-roster'];
  requireInput(ifRoster === undefined || apply && /^[0-9a-f]{64}$/.test(ifRoster),help);
  const priorMembers = values['prior-member'] ?? [];
  requireInput(!priorMembers.length || ifRoster && !disconnect && priorMembers.length <= maxTargets &&
    new Set(priorMembers).size === priorMembers.length && priorMembers.every(item => {
      const [seed,script,...extra] = item.split('=');
      return !extra.length && identifier.test(seed) && script && /^[a-z0-9-]{1,63}$/.test(script);
    }),help);
  const targets = (values.target ?? []).map(arg => {
    const at = arg.indexOf('=');
    return {seed:arg.slice(0,at),path:arg.slice(at+1)};
  }).sort((a,b) => a.seed.localeCompare(b.seed));
  const names = new Set(['resist',...targets.map(t => t.seed)]);
  requireInput(session?.trim() && dashboard && isAbsolute(dashboard) &&
    (disconnect ? !targets.length : targets.length > 0 && targets.length <= maxTargets) &&
    names.size === targets.length + 1 && targets.every(t => identifier.test(t.seed) && isAbsolute(t.path)),help);
  return {session,dashboard,targets,apply,disconnect,ifRoster,priorMembers};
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
