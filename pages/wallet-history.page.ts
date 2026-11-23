import { expect, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { screenshotAfterSettle, waitForPageSettled } from '../utils/page-settle';
import { silentScreenshot } from '../utils/screenshot';

const RECEIPT_LOADER_SELECTORS = [
  '.spinner-border',
  '.spinner-grow',
  '.vld-overlay',
  '[class*="loading-overlay"]',
  '.pace-active',
  '.v-progress-circular',
  '[class*="page-loader"]',
];

export class WalletHistoryPage {
  constructor(private readonly page: Page) {}

  private async firstVisible(locators: Locator[]): Promise<Locator> {
    for (const locator of locators) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) return first;
      await first.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
      if (await first.isVisible().catch(() => false)) return first;
    }
    throw new Error('Wallet History navigation element is not visible.');
  }

  /** Expand Wallets parent if Wallet History is hidden in a collapsed submenu. */
  private async ensureWalletsSubmenuOpen(): Promise<void> {
    const historyTitle = this.page
      .locator('.main-menu span.menu-title')
      .filter({ hasText: /^wallet history$/i })
      .first();
    if (await historyTitle.isVisible().catch(() => false)) return;

    const wallets = await this.firstVisible([
      this.page.getByRole('link', { name: /^wallets$/i }),
      this.page.locator('a:has(.menu-title:text("Wallets"))'),
      this.page.locator('li.nav-item.has-sub a:has-text("Wallets")'),
      this.page.locator('.main-menu span.menu-title').filter({ hasText: /^wallets$/i }),
    ]);
    await wallets.click();
    await historyTitle.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
  }

  async waitForWalletHistoryPageLoaded(): Promise<void> {
    await waitForPageSettled(this.page, { requireAppCard: true, timeoutMs: 15000 });

    await this.page
      .locator('div.content-body .card.mb-0, div.app-content .card.mb-0')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 });

    await this.page
      .locator('div.content-body .card.mb-0 table tbody tr, div.content-body table tbody tr')
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .catch(() => undefined);

    await this.page
      .getByRole('button', { name: /receipt/i })
      .first()
      .waitFor({ state: 'visible', timeout: 20000 })
      .catch(() => undefined);

    await waitForPageSettled(this.page, { requireAppCard: true, settleMs: 400 });
  }

  /** Click Wallet History from the current page (no dashboard reset). */
  async openWalletHistory(): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await this.ensureWalletsSubmenuOpen();

    const link = await this.firstVisible([
      this.page.getByRole('link', { name: /^wallet history$/i }),
      this.page.locator('.main-menu span.menu-title').filter({ hasText: /^wallet history$/i }),
      this.page.locator('a[href="/wallet/history"], a[href*="wallet/history"]'),
      this.page.locator('a:has-text("Wallet History")'),
    ]);
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await this.waitForWalletHistoryPageLoaded();
  }

  async screenshotLoadedPage(): Promise<Buffer | undefined> {
    return screenshotAfterSettle(this.page, { requireAppCard: true, settleMs: 300 });
  }

  async waitForReceiptDownloadLoaderGone(timeoutMs = 30_000): Promise<void> {
    await expect
      .poll(
        async () => {
          for (const selector of RECEIPT_LOADER_SELECTORS) {
            const loader = this.page.locator(selector).first();
            if (await loader.isVisible().catch(() => false)) return false;
          }
          return true;
        },
        { timeout: timeoutMs, intervals: [200, 400, 600] },
      )
      .toBeTruthy();
  }

  async clickReceiptAndSave(saveDir: string): Promise<{ screenshot?: Buffer; savedPath: string }> {
    const receiptBtn = this.page.getByRole('button', { name: /receipt/i }).first();

    await receiptBtn.waitFor({ state: 'visible', timeout: 10000 });
    await receiptBtn.scrollIntoViewIfNeeded();

    const downloadPromise = this.page.waitForEvent('download', { timeout: 30_000 });
    await receiptBtn.click();

    const [download] = await Promise.all([downloadPromise, this.waitForReceiptDownloadLoaderGone()]);

    await this.page.waitForTimeout(700);
    const screenshot = await silentScreenshot(this.page);

    const filename = download.suggestedFilename() || `receipt-${Date.now()}.pdf`;
    fs.mkdirSync(saveDir, { recursive: true });
    const savedPath = path.join(saveDir, filename);
    await download.saveAs(savedPath);

    return { screenshot, savedPath };
  }
}
