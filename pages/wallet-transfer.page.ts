import { expect, type Locator, type Page } from '@playwright/test';
import { screenshotAfterSettle, waitForPageSettled } from '../utils/page-settle';

export class WalletTransferPage {
  constructor(private readonly page: Page) {}

  private async firstVisible(locators: Locator[]): Promise<Locator> {
    for (const locator of locators) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) return first;
      await first.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
      if (await first.isVisible().catch(() => false)) return first;
    }
    throw new Error('Wallet Transfer navigation element is not visible.');
  }

  /** Expand Wallets parent if Wallet Transfer is hidden in a collapsed submenu. */
  private async ensureWalletsSubmenuOpen(): Promise<void> {
    const transferTitle = this.page
      .locator('.main-menu span.menu-title')
      .filter({ hasText: /^wallet transfer$/i })
      .first();
    if (await transferTitle.isVisible().catch(() => false)) return;

    const wallets = await this.firstVisible([
      this.page.getByRole('link', { name: /^wallets$/i }),
      this.page.locator('a:has(.menu-title:text("Wallets"))'),
      this.page.locator('li.nav-item.has-sub a:has-text("Wallets")'),
      this.page.locator('.main-menu span.menu-title').filter({ hasText: /^wallets$/i }),
    ]);
    await wallets.click();
    await transferTitle.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
  }

  async openWalletTransfer(): Promise<void> {
    await waitForPageSettled(this.page);
    await this.ensureWalletsSubmenuOpen();
    const link = await this.firstVisible([
      this.page.getByRole('link', { name: /wallet transfer/i }),
      this.page.locator('a[href="/wallet/transfer"]'),
      this.page.locator('a:has-text("Wallet Transfer")'),
      this.page.locator('.main-menu span.menu-title').filter({ hasText: /^wallet transfer$/i }),
    ]);
    await link.scrollIntoViewIfNeeded();
    await link.click();
  }

  async waitForWalletTransferPageLoaded(): Promise<void> {
    await waitForPageSettled(this.page, {
      urlPattern: /\/wallet\/transfer/i,
      settleMs: 300,
    });
    await expect(this.page.locator('body')).toContainText(/wallet transfer/i, { timeout: 8000 });
  }

  async screenshot(): Promise<Buffer | undefined> {
    return screenshotAfterSettle(this.page);
  }
}
