import fs from 'node:fs';
import path from 'node:path';
import { test as base, type BrowserContext, type Page } from '@playwright/test';

const authFile = path.join(process.cwd(), 'playwright/.auth/user.json');

type WorkerFixtures = {
  /** One browser context (one Chrome window) for the whole worker. */
  sharedContext: BrowserContext;
};

/**
 * Reuses a single Chrome window / context across all tests in this worker.
 * Use for the from-wallet-transfer project so specs run one-by-one without relaunching.
 */
export const test = base.extend<{}, WorkerFixtures>({
  sharedContext: [
    async ({ browser }, use) => {
      const options: Parameters<typeof browser.newContext>[0] = {
        viewport: { width: 1280, height: 720 },
      };
      if (fs.existsSync(authFile)) {
        options.storageState = authFile;
      }
      const context = await browser.newContext(options);
      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],

  // Reuse the worker context — do not open a new window per test.
  context: async ({ sharedContext }, use) => {
    await use(sharedContext);
  },

  page: async ({ sharedContext }, use) => {
    const pages = sharedContext.pages();
    const page: Page = pages[0] ?? (await sharedContext.newPage());
    await use(page);
    // Keep the page open for the next spec in this worker.
  },
});

export { expect } from '@playwright/test';
