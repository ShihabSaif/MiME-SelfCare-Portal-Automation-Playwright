/**
 * Full ordered suite. Clears SERVICES_ONLY_* focus flags so a prior
 * `npm run test:kothon` / `test:mime-talk` in the same shell cannot shrink Services.
 */
const { spawnSync } = require('node:child_process');

delete process.env.SERVICES_ONLY_KOTHON;
delete process.env.SERVICES_KOTHON_SEARCH_ONLY;
delete process.env.SERVICES_ONLY_MIME_TALK;

const result = spawnSync(
  'npx',
  ['playwright', 'test', '--workers=1', '--headed'],
  { stdio: 'inherit', shell: true, env: process.env },
);
process.exit(result.status ?? 1);
