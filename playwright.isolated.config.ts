import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config();

const authFile = 'playwright/.auth/user.json';
const desktopChrome = { ...devices['Desktop Chrome'] };

/**
 * Run a single section spec without other suite projects.
 * Requires a saved session at playwright/.auth/user.json (run login once first).
 *
 * Examples:
 *   npx playwright test tests/64-my-profile.spec.ts -c playwright.isolated.config.ts --project=my-profile-only --workers=1 --headed
 *   npx playwright test tests/65-my-profile-v2.spec.ts -c playwright.isolated.config.ts --project=my-profile-v2-only --workers=1 --headed
 */
export default defineConfig({
  testDir: './tests',
  globalTeardown: require.resolve('./utils/global-teardown'),
  fullyParallel: false,
  workers: 1,
  reporter: [['html', { open: 'never' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'off',
    headless: false,
    actionTimeout: 20000,
    navigationTimeout: 30000,
  },
  projects: [
    {
      name: 'my-profile-only',
      testMatch: /64-my-profile\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
    },
    {
      name: 'my-profile-v2-only',
      testMatch: /65-my-profile-v2\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
    },
    {
      name: 'wallet-transfer-only',
      testMatch: /60-wallet-transfer\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
    },
    {
      name: 'recharge-wallet-ssl-only',
      testMatch: /recharge-wallet-ssl\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
    },
  ],
});
