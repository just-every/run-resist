#!/usr/bin/env node
import {mkdtemp, rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {observe} from './defender.mjs';
import {authorize, register} from './business.mjs';
import {inputs} from './policy.mjs';
import {readers} from './readers.mjs';
import {dashboard} from './site.mjs';
import {Pending, requireInput, step, withState} from './state.mjs';

const help = 'node seeds/activation/run.mjs --config FILE --state DIR [--business-session SESSION] [--disconnect]\n' +
  'Reconcile an approved observing defender and its existing private dashboard. See seeds/skills/resist-seeds/activation.md.';

export async function runActivation(argv, env = process.env) {
  const result = {state:'pending', enrolled:0, observing:0, reporting:false, enforcement:false};
  try {
    const string = {type:'string'};
    const {values, tokens} = parseArgs({args:argv, tokens:true, options:{
      config:string, state:string, 'business-session':string, disconnect:{type:'boolean'},
    }});
    requireInput(values.config && values.state && tokens.length === new Set(tokens.map(t => t.name)).size, help);
    const ctx = await step('Check the approved site roster, pinned observation grant, standing scope and independent credentials.',
      () => inputs(values.config, values['business-session'], env, values.disconnect));
    await authorize(ctx);
    return await withState(values.state, ctx.scope, ctx.siteAccess.SESSION_SECRET, async journal => {
      journal.out = await mkdtemp(join(journal.state, 'pass-'));
      journal.result = result;
      try {
        const apply = await step('Verify the existing dashboard receipt, Worker, D1, active owner and both runtime readers for Workers, zones and analytics.',
          () => dashboard(ctx, journal, values.disconnect));
        if (values.disconnect) {
          requireInput(journal.data.readers, 'Restore this installation’s existing activation checkpoint before disconnecting.');
          await authorize(ctx);
          await apply(null);
          journal.data.disconnected = true;
          await journal.save();
          return {...result, state:'disconnected', next:'Retire displaced provider credentials. Existing reader copies expire at the issuer deadline.'};
        }
        requireInput(!journal.data.disconnected, 'This connection was retired. Reconcile its custody and current authority before a new activation.');
        const observed = await step('Reconcile deployment receipts, live inventory, schedules, defender custody and standing fleet authority.',
          () => observe(ctx, journal));
        const raw = await step('Check manager issuance, scoped status and the current defender verification lease.',
          () => readers(ctx, journal, observed));
        await authorize(ctx);
        requireInput(await observed.check() && observed.targets.every(t => t.validUntil > Date.now()),
          'Refresh app release receipts and defender verification before connecting readers.');
        const release = await step('Check the private site update stages and the encrypted connection readback.', () => apply(raw, observed));
        requireInput(await observed.check() && observed.targets.every(t => t.validUntil > Date.now()),
          'Recheck app release receipts and defender verification before reporting.');
        result.reporting = true;
        await register(ctx, release);
        return {...result, state:'observing', registered:Boolean(ctx.config.business), expires:journal.data.readers.expires,
          ...(journal.data.journalBoundary && {journalResumedAt:journal.data.journalBoundary})};
      } finally {
        await rmdir(journal.out).catch(() => {}); // Preserve publication and reader evidence.
      }
    });
  } catch (error) {
    return {...result, next:error instanceof Pending ? error.message : 'Check the private state directory and command options. ' + help};
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length === 3 && process.argv[2] === '--help') console.log(help);
  else {
    const result = await runActivation(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if (result.state === 'pending') process.exitCode = 1;
  }
}
