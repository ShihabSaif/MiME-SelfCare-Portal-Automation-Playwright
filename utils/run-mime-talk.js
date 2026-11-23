/**
 * MiME Talk-only services run (skips Internet / Bundle / TV / Kothon).
 */
const { spawnSync } = require('node:child_process');

process.env.SERVICES_ONLY_MIME_TALK = process.env.SERVICES_ONLY_MIME_TALK || '1';

const result = spawnSync(
  'npx',
  ['playwright', 'test', 'tests/services.spec.ts', '--project=services', '--workers=1', '--headed'],
  { stdio: 'inherit', shell: true, env: process.env },
);
process.exit(result.status ?? 1);
