import { expect, type Locator, type Page } from '@playwright/test';
import {
  screenshotAfterSettle,
  waitForOverlaysGone,
  waitForPageSettled,
} from '../utils/page-settle';

export class MyProfileV2Page {
  constructor(private readonly page: Page) {}

  /** Top-right navbar user menu toggle (confirmed class: dropdown-user-link). */
  private avatarToggle(): Locator {
    return this.page
      .locator('a.dropdown-user-link, a.nav-link.dropdown-toggle.dropdown-user-link')
      .filter({ visible: true })
      .first();
  }

  private userDropdownMenu(): Locator {
    return this.page
      .locator('ul.dropdown-menu.show')
      .filter({ hasText: /my profile/i })
      .filter({ visible: true })
      .first();
  }

  /** Clicks the top-right avatar and waits for the dropdown (3 options). */
  async openUserDropdown(): Promise<void> {
    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 10000 });
    const loader = this.page.locator('.custom-image-loader').first();
    const loaderShown = await loader
      .waitFor({ state: 'visible', timeout: 400 })
      .then(() => true)
      .catch(() => false);
    if (loaderShown) {
      await loader.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
    }
    await waitForOverlaysGone(this.page, 10000);

    const toggle = this.avatarToggle();
    await expect(toggle).toBeVisible({ timeout: 20000 });
    await toggle.scrollIntoViewIfNeeded();
    await toggle.click({ timeout: 15000 });
    await expect(this.userDropdownMenu()).toBeVisible({ timeout: 10000 });
    await this.page.waitForTimeout(150);
  }

  async expectUserDropdownWithThreeOptions(): Promise<void> {
    const items = this.userDropdownMenu().locator('a.dropdown-item');
    await expect(items).toHaveCount(3, { timeout: 10000 });
  }

  async clickDropdownMyProfile(): Promise<void> {
    await this.userDropdownMenu()
      .locator('a.dropdown-item')
      .filter({ hasText: /^my profile$/i })
      .first()
      .click({ timeout: 15000 });
    await waitForPageSettled(this.page);
  }

  async clickDropdownChangePassword(): Promise<void> {
    await this.userDropdownMenu()
      .locator('a.dropdown-item')
      .filter({ hasText: /^change password$/i })
      .first()
      .click({ timeout: 15000 });
    await waitForPageSettled(this.page);
  }

  async expectProfileDetailsPage(): Promise<void> {
    await expect(this.page.locator('body')).toContainText(/details|profile/i, { timeout: 20000 });
    await waitForPageSettled(this.page);
  }

  async expectChangePasswordPage(): Promise<void> {
    await expect(this.page.getByPlaceholder('Old Password', { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(this.page.getByPlaceholder('New Password', { exact: true })).toBeVisible();
    await expect(this.page.getByPlaceholder('Confirm Password', { exact: true })).toBeVisible();
    await this.page.waitForTimeout(200);
  }

  async screenshot(): Promise<Buffer | undefined> {
    return screenshotAfterSettle(this.page);
  }
}
