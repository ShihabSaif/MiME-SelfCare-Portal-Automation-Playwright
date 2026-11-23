import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';

dotenv.config();

const authFile = 'playwright/.auth/user.json';
const desktopChrome = { ...devices['Desktop Chrome'] };

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  globalTeardown: require.resolve('./utils/global-teardown'),
  /* Continue remaining sections after a failure (screenshot + mark failed in flow report). */
  maxFailures: 0,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [['html', { open: 'never' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'off',
    headless: false,
    /* Fail soft steps quickly instead of retrying clicks until the full test timeout. */
    actionTimeout: 20000,
    navigationTimeout: 30000,
  },

  /*
   * Full-suite order. Each project opens its own Chrome window.
   * Failures are recorded in the flow report; suite continues to the next project.
   */
  projects: [
    {
      name: 'login',
      testMatch: /myportal-login\.spec\.ts/,
      use: { ...desktopChrome },
    },
    {
      name: 'services',
      testMatch: /services\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'recharge-wallet',
      testMatch: /recharge-wallet\.spec\.ts$/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'recharge-wallet-ssl',
      testMatch: /recharge-wallet-ssl\.spec\.ts$/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'wallet-transfer',
      testMatch: /60-wallet-transfer\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'wallet-history',
      testMatch: /61-wallet-history\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'inventory',
      testMatch: /62-inventory\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'complains',
      testMatch: /63-complains\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'my-profile',
      testMatch: /64-my-profile\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
    {
      name: 'my-profile-v2',
      testMatch: /65-my-profile-v2\.spec\.ts/,
      use: { ...desktopChrome, storageState: authFile },
      dependencies: ['login'],
    },
  ],
});
