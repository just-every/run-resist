import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const revision = '45817843097be99608456667a26ea001f3cde1dc';
const base = new URL('../../../vendor/base/', import.meta.url);
const auth = new URL('modules/operator-auth/', base);

export async function loadAuthSource() {
  const [core, grants, license] = await Promise.all([
    readFile(new URL('accounts/schema/operator-auth.sql', auth), 'utf8'),
    readFile(new URL('accounts/schema/owner-signin.sql', auth), 'utf8'),
    readFile(new URL('LICENSE', base), 'utf8'),
  ]);
  return {
    alias: { '@rer/operator-auth': fileURLToPath(new URL('modules/operator-auth', base)) },
    schema: core + '\n' + grants,
    license: 'Run Edit Run Base ' + revision + '\n' + license,
  };
}
