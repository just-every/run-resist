import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { commandAdapter as createCommandAdapter } from '@runeditrun/rer/adapter';
import { ownerDeploy } from '@runeditrun/rer/deploy';
import { localInstaller } from '@runeditrun/rer/local-installer';
import { localPortability } from '@runeditrun/rer/portability';
import { selectLocalState } from '@runeditrun/rer/local/state';
import { claimLocalOwner, ownerKeyPath } from './owner.mjs';

const database = 'resist';
const build = [process.execPath, ['scripts/checks/build.mjs']];
const migrate = ['pnpm', ['exec', 'wrangler', 'd1', 'migrations', 'apply', database, '--local',
  '--persist-to', '.wrangler/state', '--config', 'wrangler.jsonc'], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    CLOUDFLARE_CF_FETCH_ENABLED: 'false',
  },
}];

const runtime = ({ vars, origin, runtimePort }) => [process.execPath, ['scripts/installer/runtime.mjs'], {
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TMPDIR: process.env.TMPDIR,
    RER_RUNTIME_PORT: String(runtimePort ?? new URL(origin).port),
    OWNER_EMAIL: vars.OWNER_EMAIL,
    SESSION_SECRET: vars.SESSION_SECRET,
    SETUP_TOKEN: vars.SETUP_TOKEN,
    SITE_ORIGIN: origin,
  },
}];

const lifecycle = localInstaller({
  node: '22.20.0',
  guard: ({ root }) => selectLocalState(root),
  secrets: { keepExisting: true, originKey: 'SITE_ORIGIN' },
  build,
  migrate,
  prepareData: build,
  start: runtime,
  owner: claimLocalOwner,
  signIn: { returnTo: '/signin' },
});

// Local setup writes the native owner key under checkout custody. Hosted deploy
// uses the shared HTTP bootstrap and retires its temporary setup token.
const hostedHooks = {
  ...lifecycle.hooks,
  owner: { path: '/auth/bootstrap', tokenKey: 'SETUP_TOKEN' },
};

export const commandAdapter = createCommandAdapter(lifecycle, {
  hooks: hostedHooks,
  product: 'Resist',
  ownerBootstrap: true,
  setup: { manifestFile: 'rer-setup.json' },
  input: { names: { email: 'OWNER_EMAIL', name: 'displayName' } },
  settings: ['.dev.vars', '.dev.vars.previous', ownerKeyPath],
  generatedOutputs: ['scripts/seeds/site/site.mjs', 'scripts/seeds/site/schema.sql'],
  localOnlyKeys: ['RESIST_LOCAL'],
  scheduled: false,
  dev: runtime,
  preview: runtime,
  publicPages: ['/signin'],
  verify: [process.execPath, ['scripts/checks/verify.mjs']],
  deploy: ownerDeploy('deploy.json', { ...lifecycle, hooks: hostedHooks }),
  mailOffSignIn: 'rer signin',
  portability: localPortability({
    database,
    policy: {
      product: 'just-every/run-resist',
      excludeTables: ['eclipse_collector_release'],
      requiredConfiguration: ['OWNER_EMAIL', 'SESSION_SECRET', 'SITE_ORIGIN'],
    },
    transient: ['local settings, owner key and sessions'],
  }),
  localPrerequisites: async ({ root }) => access(join(root, 'dist/server/site.mjs')).then(() => true, () => ({
    field: 'site build',
    found: 'missing',
    expected: 'built',
  })),
});
