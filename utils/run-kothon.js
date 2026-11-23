/**
 * Kothon-only services run (skips MiME Internet / Bundle / TV / Talk).
 * Set SERVICES_KOTHON_SEARCH_ONLY=0 to also run Bulk Onboard / Dropdown flows.
 */
const { spawnSync } = require('node:child_process');

process.env.SERVICES_ONLY_KOTHON = process.env.SERVICES_ONLY_KOTHON || '1';
process.env.SERVICES_KOTHON_SEARCH_ONLY = process.env.SERVICES_KOTHON_SEARCH_ONLY || '1';

const result = spawnSync(
  'npx',
  ['playwright', 'test', 'tests/services.spec.ts', '--project=services', '--workers=1', '--headed'],
  { stdio: 'inherit', shell: true, env: process.env },
);
process.exit(result.status ?? 1);
