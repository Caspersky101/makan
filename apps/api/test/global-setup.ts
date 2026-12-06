import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Migrate and seed the TEST database (marked environment=test) before the suite. */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgres://makan:makan@localhost:5432/makan_test';
  process.env.TEST_DATABASE_URL = url;
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const env = { ...process.env, DATABASE_URL: url, DEMO_LISTINGS: '1200' };
  const run = (cmd: string) => execSync(cmd, { cwd: root, env, stdio: 'pipe' });
  run('pnpm --filter @makan/db migrate');
  run('pnpm --filter @makan/db set-env test');
  run('pnpm --filter @makan/reference-data seed');
  run('pnpm --filter @makan/demo-data seed');
}
