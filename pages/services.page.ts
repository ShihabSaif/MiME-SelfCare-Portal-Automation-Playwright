import { expect, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  screenshotAfterSettle,
  waitForOverlaysGone,
  waitForPageSettled,
} from '../utils/page-settle';
import { silentScreenshot } from '../utils/screenshot';

export class ServicesPage {
  constructor(private readonly page: Page) {}
  private readonly settleMs = 600;

  private async firstVisible(locators: Locator[]): Promise<Locator> {
    // Quick pass: return the first already-visible candidate (no long waits).
    for (const locator of locators) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }
    // Short probe only — avoid burning 15s per fallback selector.
    for (const locator of locators) {
      const first = locator.first();
      await first.waitFor({ state: 'visible', timeout: 1500 }).catch(() => undefined);
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }
    throw new Error('Services navigation element is not visible.');
  }

  private async servicesTab(): Promise<Locator> {
    await waitForPageSettled(this.page);
    return this.firstVisible([
      this.page.getByRole('link', { name: /^services$/i }),
      this.page.getByRole('tab', { name: /services/i }),
      this.page.locator('a[href*="admin-dashboard"]'),
      this.page.locator('a:has(.menu-title:text("Services"))'),
      this.page.locator('a:has-text("Services")'),
    ]);
  }

  async openServices(): Promise<void> {
    const tab = await this.servicesTab();
    await tab.click();
    await waitForPageSettled(this.page);
  }

  async expectServicesVisible(): Promise<void> {
    const url = this.page.url().toLowerCase();
    if (url.includes('admin-dashboard') || url.includes('service')) {
      return;
    }
    await expect(this.page.locator('body')).toContainText(/services/i, { timeout: 20000 });
  }

  async openCategory(categoryName: string): Promise<void> {
    const tab = await this.firstVisible([
      this.page.getByRole('tab', { name: new RegExp(`^${escapeRegex(categoryName)}$`, 'i') }),
      this.page.getByRole('link', { name: new RegExp(`^${escapeRegex(categoryName)}$`, 'i') }),
      this.page.getByRole('button', { name: new RegExp(`^${escapeRegex(categoryName)}$`, 'i') }),
      this.page.locator(`a:has-text("${categoryName}")`),
      this.page.locator(`button:has-text("${categoryName}")`),
      this.page.locator(`.nav-link:has-text("${categoryName}")`),
    ]);

    await tab.click();
    await this.waitForCategoryTabReady(categoryName);
  }

  /**
   * After a service-category tab click: wait for content (and cube loader if it
   * actually appears). Avoids a fixed multi-second "wait for loader to show"
   * when fast tabs never show one.
   */
  async waitForCategoryTabReady(categoryName: string): Promise<void> {
    const loader = this.page.locator('.custom-image-loader').first();
    // Brief window only — if no loader in 400ms, content is likely already painting.
    const loaderShown = await loader
      .waitFor({ state: 'visible', timeout: 400 })
      .then(() => true)
      .catch(() => false);
    if (loaderShown) {
      await loader.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
    }
    await waitForOverlaysGone(this.page, 8000);

    const pane = this.servicesDashboardSection()
      .locator('.tab-pane.active, [role="tabpanel"]:not([hidden])')
      .first();
    const table = pane.locator('table, .table').first();
    const emptyState = this.page
      .getByText(new RegExp(`no\\s+.*${escapeRegex(categoryName)}.*found|no\\s+.+\\s+service[s]?\\s+found`, 'i'))
      .first();
    const summaryBtn = pane
      .getByRole('button', { name: /download summary excel|bulk onboard|bulk recharge/i })
      .first();

    await Promise.race([
      table.waitFor({ state: 'visible', timeout: 10000 }),
      emptyState.waitFor({ state: 'visible', timeout: 10000 }),
      summaryBtn.waitFor({ state: 'visible', timeout: 10000 }),
    ]).catch(() => undefined);

    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 5000, contentTimeoutMs: 1500 });
  }

  async expectCategoryActivated(categoryName: string): Promise<void> {
    const label = new RegExp(escapeRegex(categoryName), 'i');
    const activatedMarker = this.page.locator(
      [
        `.active:has-text("${categoryName}")`,
        `.router-link-active:has-text("${categoryName}")`,
        `.router-link-exact-active:has-text("${categoryName}")`,
        `[aria-selected="true"]:has-text("${categoryName}")`,
      ].join(', '),
    );

    if (!(await activatedMarker.first().isVisible().catch(() => false))) {
      await expect(this.page.locator('body')).toContainText(label, { timeout: 10000 });
    }
    // openCategory already waited for tab content — do not wait again here.
  }

  /** Services dashboard card (MiME Internet tab content). */
  private servicesDashboardSection(): Locator {
    return this.page.locator('section#dashboard-ecommerce');
  }

  /** Data row that has Info / Graph (avoids header row when tbody/rowgroup layout varies). */
  private firstMimeInternetServiceRow(): Locator {
    return this.servicesDashboardSection()
      .getByRole('row')
      .filter({ has: this.page.getByRole('button', { name: /^info$/i }) })
      .first();
  }

  async openMimeInternetTab(): Promise<void> {
    await this.openCategory('MiME Internet');
    await this.expectCategoryActivated('MiME Internet');
  }

  async clickResendPasswordFirstRow(): Promise<void> {
    const row = this.firstMimeInternetServiceRow();
    let btn = row.getByRole('button', { name: /resend password/i });
    if (!(await btn.isVisible().catch(() => false))) {
      btn = this.servicesDashboardSection().getByRole('button', { name: /resend password/i }).first();
    }
    await expect(btn).toBeVisible({ timeout: 20000 });
    await btn.click();
  }

  /** Confirm Resend dialog (Yes / No). */
  private confirmResendDialog(): Locator {
    return this.page
      .getByRole('dialog')
      .filter({ visible: true })
      .filter({ has: this.page.getByRole('button', { name: /^yes$/i }) })
      .filter({ has: this.page.getByRole('button', { name: /^no$/i }) })
      .last();
  }

  async expectConfirmResendModalVisible(): Promise<Locator> {
    const d = this.confirmResendDialog();
    await expect(d).toBeVisible({ timeout: 20000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
    return d;
  }

  async clickConfirmResendNo(modal: Locator): Promise<void> {
    await modal.getByRole('button', { name: /^no$/i }).click();
    await expect(modal).toBeHidden({ timeout: 15000 });
  }

  async clickConfirmResendYes(modal: Locator): Promise<void> {
    await modal.getByRole('button', { name: /^yes$/i }).click();
    await expect(modal).toBeHidden({ timeout: 20000 });
  }

  private async arePasswordResendLoadersGone(): Promise<boolean> {
    const spinners = this.page.locator('.spinner-border, .spinner-grow');
    const n = await spinners.count();
    for (let i = 0; i < n; i++) {
      if (await spinners.nth(i).isVisible().catch(() => false)) return false;
    }
    const progress = this.page.getByRole('progressbar');
    const pc = await progress.count();
    for (let i = 0; i < pc; i++) {
      if (await progress.nth(i).isVisible().catch(() => false)) return false;
    }
    return true;
  }

  /** After Confirm Resend → Yes: wait until loading spinners / progress UI are gone (then screenshot). */
  async waitForPasswordResendLoaderGone(): Promise<void> {
    await expect
      .poll(async () => this.arePasswordResendLoadersGone(), {
        timeout: 30_000,
        intervals: [150, 300, 450],
      })
      .toBeTruthy();
  }

  /** Close success toast if still open so row actions (Info / Graph) receive clicks. */
  async dismissPasswordResentToastIfPresent(): Promise<void> {
    const toast = this.page.locator('.Vue-Toastification__toast').first();
    if (!(await toast.isVisible().catch(() => false))) return;
    const close = toast
      .locator('.Vue-Toastification__close-button, button[aria-label="close" i], .close')
      .first();
    if (await close.isVisible().catch(() => false)) {
      await close.click().catch(() => undefined);
    }
    await expect(toast).toBeHidden({ timeout: 8000 }).catch(() => undefined);
    await this.page.waitForTimeout(350);
  }

  /** Scroll MiME Internet table row into view and clear blocking toasts before Info / Graph. */
  async prepareMimeInternetRowActions(): Promise<void> {
    await this.dismissPasswordResentToastIfPresent();
    const row = this.firstMimeInternetServiceRow();
    await row.scrollIntoViewIfNeeded().catch(() => undefined);
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    await this.page.waitForTimeout(250);
  }

  async clickFirstRowInfoButton(): Promise<void> {
    await this.prepareMimeInternetRowActions();
    const row = this.firstMimeInternetServiceRow();
    const btn = row.getByRole('button', { name: /^info$/i });
    await expect(btn).toBeVisible({ timeout: 20000 });
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
  }

  async clickFirstRowGraphButton(): Promise<void> {
    await this.prepareMimeInternetRowActions();
    const row = this.firstMimeInternetServiceRow();
    const btn = row.getByRole('button', { name: /^graph$/i });
    await expect(btn).toBeVisible({ timeout: 20000 });
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
  }

  /** Topmost visible Bootstrap/Vue modal. */
  async expectTopModalVisible(): Promise<Locator> {
    const dialog = this.page.getByRole('dialog').filter({ visible: true }).last();
    await expect(dialog).toBeVisible({ timeout: 20000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
    return dialog;
  }

  /** Graph / bandwidth modal (toolbar with Download + Upload). */
  graphBandwidthModal(): Locator {
    return this.page
      .getByRole('dialog')
      .filter({ visible: true })
      .filter({ has: this.page.getByRole('button', { name: /^download$/i }) })
      .filter({ has: this.page.getByRole('button', { name: /^upload$/i }) })
      .last();
  }

  async expectGraphBandwidthModalVisible(): Promise<Locator> {
    const modal = this.graphBandwidthModal();
    await expect(modal).toBeVisible({ timeout: 20000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
    return modal;
  }

  async closeModalWithHeaderCross(modal: Locator): Promise<void> {
    const closeBtn = modal.locator('header button.close, header [aria-label="Close"]').first();
    await expect(closeBtn).toBeVisible({ timeout: 10000 });
    await closeBtn.click();
    await expect(modal).toBeHidden({ timeout: 15000 });
  }

  async clickDownloadInGraphModal(modal: Locator): Promise<void> {
    await modal.getByRole('button', { name: /^download$/i }).click();
    await this.page.waitForTimeout(450);
  }

  async clickUploadInGraphModal(modal: Locator): Promise<void> {
    const upload = modal.getByRole('button', { name: /^upload$/i });
    const fcPromise = this.page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => undefined);
    await upload.click();
    const fc = await fcPromise;
    if (fc) await fc.setFiles([]).catch(() => undefined);
    await this.page.waitForTimeout(450);
  }

  /** Active Kothon tab content pane (contains the Bulk Onboard button). */
  private kothonActivePane(): Locator {
    return this.servicesDashboardSection().locator('.tab-pane.active').first();
  }

  /** Click a named button inside the active Kothon tab (with page-level fallbacks). */
  private async clickKothonActionButton(namePattern: RegExp): Promise<void> {
    const pane = this.kothonActivePane();
    let btn = pane.getByRole('button', { name: namePattern });
    if (!(await btn.first().isVisible().catch(() => false))) {
      btn = this.servicesDashboardSection().getByRole('button', { name: namePattern });
    }
    if (!(await btn.first().isVisible().catch(() => false))) {
      btn = this.page.getByRole('button', { name: namePattern });
    }
    const target = btn.first();
    await expect(target).toBeVisible({ timeout: 20000 });
    await target.scrollIntoViewIfNeeded();
    await target.click();
    await waitForPageSettled(this.page, { settleMs: 350 });
  }

  /** Click the "Bulk Onboard" button inside the active Kothon tab. */
  async clickKothonBulkOnboard(): Promise<void> {
    await this.clickKothonActionButton(/^bulk onboard$/i);
  }

  /** Click the "Bulk Recharge Upload" button inside the active Kothon tab. */
  async clickKothonBulkRechargeUpload(): Promise<void> {
    await this.clickKothonActionButton(/^bulk recharge upload$/i);
  }

  /** Active category pane (Kothon / MiME Talk / …) inside the Services dashboard. */
  private activeServicePane(): Locator {
    // Only `.tab-pane.active` — avoid `[role=tabpanel]:not([hidden])` which can
    // match an earlier empty panel via locator().first() document order.
    return this.servicesDashboardSection().locator('.tab-pane.active').first();
  }

  /** First list row with a checkbox in the active service pane (visible only). */
  firstSelectableServiceRow(): Locator {
    const pane = this.activeServicePane();
    return pane
      .locator('table tbody tr, .table tbody tr')
      .filter({ has: this.page.locator('input[type="checkbox"]') })
      .filter({ visible: true })
      .first();
  }

  /** Check the first selectable list row (required before page-level Bulk Recharge). */
  async selectFirstServiceListRow(): Promise<Buffer | undefined> {
    await waitForOverlaysGone(this.page, 5000);
    const pane = this.activeServicePane();
    await pane.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
    await pane
      .locator('table tbody tr input[type="checkbox"], .table tbody tr input[type="checkbox"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 })
      .catch(() => undefined);

    let row = this.firstSelectableServiceRow();
    if (!(await row.isVisible().catch(() => false))) {
      // Fallback: any visible checkbox row under the dashboard section that is
      // inside a displayed pane (offsetParent / visibility handled by Playwright).
      row = this.servicesDashboardSection()
        .locator('.tab-pane.active table tbody tr, .tab-pane.active .table tbody tr')
        .filter({ has: this.page.locator('input[type="checkbox"]') })
        .first();
    }
    await expect(row).toBeVisible({ timeout: 15000 });
    const checkbox = row.locator('input[type="checkbox"]').first();
    await checkbox.scrollIntoViewIfNeeded();
    await checkbox.check({ force: true });
    await expect(checkbox).toBeChecked({ timeout: 5000 });
    await waitForPageSettled(this.page, { settleMs: 200 });
    return silentScreenshot(this.page);
  }

  /**
   * Page-level orange "Bulk Recharge" (exact name — not "Bulk Recharge Upload").
   * Scoped to the active pane so Kothon / MiME Talk do not cross-click.
   */
  async clickPageBulkRecharge(): Promise<void> {
    const pane = this.activeServicePane();
    const target = pane.getByRole('button', { name: /^bulk recharge$/i }).first();
    await expect(target).toBeVisible({ timeout: 15000 });
    await target.scrollIntoViewIfNeeded();
    await target.click({ timeout: 10000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
  }

  /**
   * After page Bulk Recharge: either a confirm modal (MiME Talk) or a toast only (Kothon).
   * Returns which UI appeared so the caller can continue appropriately.
   */
  async waitForPageBulkRechargeUi(): Promise<{
    kind: 'modal' | 'toast' | 'none';
    modal?: Locator;
    feedback?: BulkOnboardUploadFeedback;
  }> {
    const confirmModal = this.page
      .getByRole('dialog')
      .filter({ visible: true })
      .filter({ has: this.page.getByRole('button', { name: /confirm recharge/i }) })
      .last();
    const toastSel =
      '#b-toaster-top-right .toast, #b-toaster-top-right .toast.show, .alert-success[role="alert"], .alert-danger[role="alert"]';

    const appeared = await Promise.race([
      confirmModal
        .waitFor({ state: 'visible', timeout: 12000 })
        .then(() => 'modal' as const)
        .catch(() => null),
      this.page
        .waitForSelector(toastSel, { state: 'visible', timeout: 12000 })
        .then(() => 'toast' as const)
        .catch(() => null),
    ]);

    if (appeared === 'modal' || (await confirmModal.isVisible().catch(() => false))) {
      await waitForPageSettled(this.page, { settleMs: 250 });
      return { kind: 'modal', modal: confirmModal };
    }

    if (appeared === 'toast') {
      const feedback = await this.waitForBulkOnboardUploadFeedback(this.page.locator('body'), {
        settleAfterMs: 400,
      });
      return { kind: 'toast', feedback };
    }

    return { kind: 'none' };
  }

  /** Page-level "Download Summary Excel" in the active service pane. */
  async clickDownloadSummaryExcel(): Promise<void> {
    const pane = this.activeServicePane();
    const target = pane.getByRole('button', { name: /download summary excel/i }).first();
    await expect(target).toBeVisible({ timeout: 15000 });
    await target.scrollIntoViewIfNeeded();
    await target.click({ timeout: 10000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
  }

  /** Download Summary modal (`#downloadSummaryModal`) — From/To dates + Download Excel. */
  downloadSummaryModal(): Locator {
    return this.page.locator('#downloadSummaryModal').filter({ visible: true }).first();
  }

  async expectDownloadSummaryModalVisible(): Promise<Locator> {
    let modal = this.downloadSummaryModal();
    if (!(await modal.isVisible().catch(() => false))) {
      modal = this.page
        .getByRole('dialog')
        .filter({ visible: true })
        .filter({ has: this.page.getByRole('button', { name: /download excel/i }) })
        .last();
    }
    await expect(modal).toBeVisible({ timeout: 15000 });
    await waitForPageSettled(this.page, { settleMs: 250 });
    return modal;
  }

  /**
   * Click "Download Excel" in the Download Summary modal, save the file under `saveDir`,
   * and return the saved path + toast feedback.
   */
  async downloadSummaryExcelAndSave(
    modal: Locator,
    saveDir: string,
  ): Promise<{ filePath?: string; feedback: BulkOnboardUploadFeedback }> {
    const downloadBtn = modal.getByRole('button', { name: /download excel/i }).first();
    await expect(downloadBtn).toBeVisible({ timeout: 10000 });
    await expect(downloadBtn).toBeEnabled({ timeout: 10000 });
    await this.waitForToastsGone(1500);

    const downloadPromise = this.page.waitForEvent('download', { timeout: 20000 });
    await downloadBtn.click({ timeout: 10000 });

    let filePath: string | undefined;
    const download = await downloadPromise.catch(() => null);
    if (download) {
      const suggested = download.suggestedFilename() || `summary_${Date.now()}.xlsx`;
      fs.mkdirSync(saveDir, { recursive: true });
      filePath = path.join(saveDir, suggested);
      await download.saveAs(filePath);
    }

    const feedback = await this.waitForBulkOnboardUploadFeedback(modal, { settleAfterMs: 400 });
    return { filePath, feedback };
  }

  /** Bulk Onboard modal — accessible name is "Bulk Onboarding". */
  bulkOnboardModal(): Locator {
    return this.page
      .getByRole('dialog', { name: /bulk onboarding/i })
      .filter({ visible: true })
      .last();
  }

  async expectBulkOnboardModalVisible(): Promise<Locator> {
    const modal = this.bulkOnboardModal();
    await expect(modal).toBeVisible({ timeout: 20000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
    return modal;
  }

  /**
   * Click a download link/button inside a modal and persist the file to `saveDir`.
   * Playwright captures the download via its API (not the OS save dialog).
   */
  private async clickModalDownloadAndSave(
    modal: Locator,
    linkNamePattern: RegExp,
    textFallbacks: string[],
    defaultFileName: string,
    saveDir: string,
  ): Promise<string> {
    let trigger = modal.getByRole('link', { name: linkNamePattern });
    if (!(await trigger.first().isVisible().catch(() => false))) {
      trigger = modal.getByRole('button', { name: linkNamePattern });
    }
    if (!(await trigger.first().isVisible().catch(() => false))) {
      const textSelector = textFallbacks
        .map((t) => `a:has-text("${t}"), button:has-text("${t}")`)
        .join(', ');
      trigger = modal.locator(textSelector);
    }
    const target = trigger.first();
    await expect(target).toBeVisible({ timeout: 15000 });
    await target.scrollIntoViewIfNeeded();

    const downloadPromise = this.page.waitForEvent('download', { timeout: 30000 });
    await target.click();
    const download = await downloadPromise;

    const suggested = download.suggestedFilename() || defaultFileName;
    fs.mkdirSync(saveDir, { recursive: true });
    const targetPath = path.join(saveDir, suggested);
    await download.saveAs(targetPath);
    await this.page.waitForTimeout(350);
    return targetPath;
  }

  /**
   * Click "Download Sample" inside the Bulk Onboard modal and persist the file
   * to `saveDir`. Returns the final saved file path.
   */
  async clickDownloadSampleAndSave(modal: Locator, saveDir: string): Promise<string> {
    return this.clickModalDownloadAndSave(
      modal,
      /download sample/i,
      ['Download Sample'],
      `BulkOnboarding_Sample-${Date.now()}.xlsx`,
      saveDir,
    );
  }

  /**
   * Click "Download Demo File" inside the Bulk Recharge Upload modal and persist
   * the file to `saveDir`. Returns the final saved file path.
   */
  async clickDownloadDemoFileAndSave(modal: Locator, saveDir: string): Promise<string> {
    return this.clickModalDownloadAndSave(
      modal,
      /download demo file/i,
      ['Download Demo File', 'Download Demo', 'Download Sample'],
      `BulkRecharge_Demo-${Date.now()}.xlsx`,
      saveDir,
    );
  }

  /**
   * Bulk Recharge Upload modal — accessible name is "Bulk Selection"
   * (opened by the purple "Bulk Recharge Upload" button on the Kothon tab).
   */
  bulkRechargeModal(): Locator {
    return this.page
      .getByRole('dialog', { name: /bulk selection/i })
      .filter({ visible: true })
      .last();
  }

  async expectBulkRechargeModalVisible(): Promise<Locator> {
    let modal = this.bulkRechargeModal();
    if (!(await modal.isVisible().catch(() => false))) {
      // Fallback: any visible dialog that exposes "Download Demo File".
      modal = this.page
        .getByRole('dialog')
        .filter({ has: this.page.getByRole('button', { name: /download demo file/i }) })
        .filter({ visible: true })
        .last();
      if (!(await modal.isVisible().catch(() => false))) {
        modal = this.page
          .getByRole('dialog')
          .filter({ hasText: /download demo file/i })
          .filter({ visible: true })
          .last();
      }
    }
    await expect(modal).toBeVisible({ timeout: 20000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
    return modal;
  }

  /** Matched mobile-number rows inside the Bulk Selection modal table. */
  bulkRechargeMatchedRows(modal: Locator): Locator {
    return modal.locator('table tbody tr').filter({
      has: this.page.getByRole('button', { name: /^delete$/i }),
    });
  }

  async expectBulkRechargeMatchedRowCount(modal: Locator, count: number): Promise<void> {
    await expect(this.bulkRechargeMatchedRows(modal)).toHaveCount(count, { timeout: 15000 });
  }

  /** Wait until Bootstrap-Vue / alert toasts are gone so the next step gets a fresh toast. */
  async waitForToastsGone(timeoutMs = 3000): Promise<void> {
    const toast = this.page.locator(
      '#b-toaster-top-right .toast.show, #b-toaster-top-right .toast, .alert-success[role="alert"], .alert-danger[role="alert"]',
    );
    const visible = await toast.first().isVisible().catch(() => false);
    if (!visible) return;

    // Dismiss if the toast exposes a close control — faster than waiting it out.
    const close = this.page
      .locator('#b-toaster-top-right .toast .close, #b-toaster-top-right .toast [aria-label="Close"]')
      .first();
    if (await close.isVisible().catch(() => false)) {
      await close.click({ timeout: 1000 }).catch(() => undefined);
    }
    await toast.first().waitFor({ state: 'hidden', timeout: timeoutMs }).catch(() => undefined);
  }

  /** Footer Cancel — closes the Bulk Selection modal after a match. */
  async clickBulkRechargeModalCancel(modal: Locator): Promise<void> {
    const cancel = modal.getByRole('button', { name: /^cancel$/i }).first();
    await expect(cancel).toBeVisible({ timeout: 10000 });
    await cancel.scrollIntoViewIfNeeded();
    await cancel.click({ timeout: 15000 });
    await expect(modal).toBeHidden({ timeout: 15000 });
    await this.waitForToastsGone();
    await waitForPageSettled(this.page, { settleMs: 300 });
  }

  /** Delete the first matched row in the Bulk Selection table. */
  async deleteFirstBulkRechargeMatchedRow(modal: Locator): Promise<void> {
    const rows = this.bulkRechargeMatchedRows(modal);
    await expect(rows.first()).toBeVisible({ timeout: 10000 });
    const firstDelete = rows.first().getByRole('button', { name: /^delete$/i }).first();
    await firstDelete.scrollIntoViewIfNeeded();
    await firstDelete.click({ timeout: 15000 });
    await waitForPageSettled(this.page, { settleMs: 350 });
  }

  /**
   * Footer orange "Bulk Recharge" inside the Bulk Selection modal
   * (not the page-level Bulk Recharge button).
   */
  async clickBulkRechargeModalSubmit(modal: Locator): Promise<Buffer | undefined> {
    await this.waitForToastsGone(2000);
    const submit = modal.getByRole('button', { name: /^bulk recharge$/i }).first();
    await expect(submit).toBeEnabled({ timeout: 15000 });
    await submit.scrollIntoViewIfNeeded();
    await submit.click({ timeout: 15000 });
    await waitForPageSettled(this.page, { settleMs: 250 });
    return silentScreenshot(this.page);
  }

  /** Wait for success/error toast after clicking modal Bulk Recharge. */
  async waitForBulkRechargeSubmitFeedback(modal: Locator): Promise<BulkOnboardUploadFeedback> {
    return this.waitForBulkOnboardUploadFeedback(modal);
  }

  /**
   * In the Bulk Onboarding modal, pick `filePath` like a user clicking Browse.
   * Returns a screenshot buffer taken immediately after the file is set so the
   * report captures the modal with the selected filename before anything changes.
   */
  async chooseBulkOnboardExcelViaBrowse(modal: Locator, filePath: string): Promise<Buffer | undefined> {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Bulk onboard Excel file not found: ${filePath}`);
    }

    const fileInput = modal.locator('input[type="file"]').first();
    await expect(fileInput).toBeAttached({ timeout: 15000 });

    const browseLabel = modal
      .locator('label.custom-file-label, label[data-browse="Browse"]')
      .first();
    await expect(browseLabel).toBeVisible({ timeout: 15000 });
    await browseLabel.scrollIntoViewIfNeeded();

    const fileChooserPromise = this.page.waitForEvent('filechooser', { timeout: 15000 });
    await browseLabel.click();
    const fileChooser = await fileChooserPromise.catch(() => undefined);
    if (fileChooser) {
      await fileChooser.setFiles(filePath);
    } else {
      await fileInput.setInputFiles(filePath);
    }

    // Brief pause for the modal UI to show the chosen filename, then capture immediately.
    await waitForPageSettled(this.page, { settleMs: 300 });
    return screenshotAfterSettle(this.page, { settleMs: 300 });
  }

  /**
   * Click the enabled Upload button in the Bulk Onboarding modal.
   * Returns a screenshot taken immediately after the click — before the
   * browser download bar or toaster can appear and obscure the view.
   */
  async clickBulkOnboardModalUpload(modal: Locator): Promise<Buffer | undefined> {
    const upload = modal.getByRole('button', { name: /^upload$/i });
    await expect(upload).toBeEnabled({ timeout: 15000 });
    await upload.scrollIntoViewIfNeeded();
    await upload.click();
    await waitForPageSettled(this.page, { settleMs: 350 });
    return silentScreenshot(this.page);
  }

  /**
   * After Bulk Onboard upload, waits for the Bootstrap-Vue toast using
   * event-driven DOM observation (waitForSelector) so it is caught the instant
   * it appears. The app uses #b-toaster-top-right with header.toast-header
   * ("Error ×" / "Success ×") and div.toast-body for the message.
   *
   * The browser's native download bar (from the sample-file download done
   * earlier) may cover the toast for ~3-4 s. Strategy:
   *   1. waitForSelector fires instantly when the toast hits the DOM → read
   *      status/message from the DOM while it is guaranteed present.
   *   2. Wait 3.5 s for the download bar to clear on its own.
   *   3. Take the screenshot — toast is still visible and fully unobscured.
   */
  /**
   * @param settleAfterMs Extra pause before screenshot. Use ~3000 only when a
   * Chrome download bar may cover the toast (Bulk Onboard sample upload).
   * Default is short — most submits have no download bar.
   */
  async waitForBulkOnboardUploadFeedback(
    modal: Locator,
    options?: { settleAfterMs?: number },
  ): Promise<BulkOnboardUploadFeedback> {
    const settleAfterMs = options?.settleAfterMs ?? 400;
    // Bootstrap-Vue toast container confirmed from app DOM
    const bvToastSelector = '#b-toaster-top-right .toast, #b-toaster-top-right .toast.show';
    const fallbackSelector = '.alert-success[role="alert"], .alert-danger[role="alert"]';
    const anySelector = `${bvToastSelector}, ${fallbackSelector}`;

    try {
      await this.page.waitForSelector(anySelector, { state: 'visible', timeout: 12000 });
    } catch {
      return {
        status: 'neutral',
        message: 'No toast/alert appeared after Bulk Onboard upload.',
        screenshot: undefined,
      };
    }

    // Read status/message from DOM while toast is present
    const feedback = await this.readBulkOnboardUploadFeedback(modal);

    if (settleAfterMs > 0) {
      await this.page.waitForTimeout(settleAfterMs);
    }

    const screenshot = await silentScreenshot(this.page);

    return {
      ...(feedback ?? { status: 'neutral' as const, message: 'Toast appeared but could not be classified.' }),
      screenshot: screenshot ?? undefined,
    };
  }

  /**
   * Reads the current toast/alert state from the DOM.
   * Checks Bootstrap-Vue toasts (#b-toaster-top-right) first, using the
   * header text ("Error" / "Success") confirmed from the live app DOM.
   *
   * NOTE: #b-toaster-top-right is a position:fixed portal with no intrinsic
   * dimensions so isVisible() on the container always returns false — we use
   * count() / isAttached() instead to detect whether toasts are present.
   */
  private async readBulkOnboardUploadFeedback(modal: Locator): Promise<BulkOnboardUploadFeedback | null> {
    // ── Bootstrap-Vue toasts (primary — confirmed from app DOM) ──────────────
    // The real structure: #b-toaster-top-right .b-toaster-slot > [id$="__toast_outer"] > div.toast
    // Use a broad selector that covers both the wrapper and the inner toast div.
    const toasts = this.page.locator('#b-toaster-top-right .toast');
    const count = await toasts.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const toast = toasts.nth(i);
      const headerText = (await toast.locator('header.toast-header').innerText().catch(() => '')).trim();
      const bodyText   = (await toast.locator('.toast-body').innerText().catch(() => '')).trim();
      // Walk up to the __toast_outer wrapper to check b-toast-danger / b-toast-success
      const outerCls   = (await toast.locator('..').getAttribute('class').catch(() => '')) ?? '';
      const toastCls   = (await toast.getAttribute('class').catch(() => '')) ?? '';
      const allCls     = `${outerCls} ${toastCls}`;
      const message    = bodyText || headerText;

      if (!message) continue;

      const isError =
        /error/i.test(headerText) ||
        /b-toast-danger|toast-danger|bg-danger/i.test(allCls);
      const isSuccess =
        /success/i.test(headerText) ||
        /b-toast-success|toast-success|bg-success/i.test(allCls);

      if (isError)   return { status: 'failed',  message, screenshot: undefined };
      if (isSuccess) return { status: 'success', message, screenshot: undefined };

      // Fallback: classify by message text
      const byText = classifyFeedbackText(message);
      if (byText) return { status: byText, message, screenshot: undefined };
    }

    // ── Modal inline alerts ──────────────────────────────────────────────────
    const modalDanger = modal.locator('.alert-danger, .invalid-feedback').filter({ visible: true }).first();
    if (await modalDanger.isVisible().catch(() => false)) {
      const text = (await modalDanger.innerText().catch(() => '')).trim();
      if (text) return { status: 'failed', message: text, screenshot: undefined };
    }

    const modalSuccess = modal.locator('.alert-success, .valid-feedback').filter({ visible: true }).first();
    if (await modalSuccess.isVisible().catch(() => false)) {
      const text = (await modalSuccess.innerText().catch(() => '')).trim();
      if (text) return { status: 'success', message: text, screenshot: undefined };
    }

    // ── Page-level Bootstrap alerts ─────────────────────────────────────────
    const pageDanger = this.page.locator('.alert-danger[role="alert"]').filter({ visible: true }).first();
    if (await pageDanger.isVisible().catch(() => false)) {
      const text = (await pageDanger.innerText().catch(() => '')).trim();
      if (text) return { status: 'failed', message: text, screenshot: undefined };
    }

    const pageSuccess = this.page.locator('.alert-success[role="alert"]').filter({ visible: true }).first();
    if (await pageSuccess.isVisible().catch(() => false)) {
      const text = (await pageSuccess.innerText().catch(() => '')).trim();
      if (text) return { status: 'success', message: text, screenshot: undefined };
    }

    return null;
  }

  // ── Kothon row Dropdown actions ───────────────────────────────────────────

  /** First data row in the Kothon list (has an Action Dropdown). */
  firstKothonServiceRow(): Locator {
    const section = this.servicesDashboardSection();
    return section
      .locator('table tbody tr, .table tbody tr, table tr')
      .filter({
        has: section.locator(
          'button:has-text("Dropdown"), a:has-text("Dropdown"), .btn:has-text("Dropdown"), [aria-haspopup="true"]',
        ),
      })
      .first();
  }

  private kothonRowDropdownToggle(row?: Locator): Locator {
    const scope = row ?? this.servicesDashboardSection();
    return scope
      .locator(
        'button:has-text("Dropdown"), a:has-text("Dropdown"), .dropdown-toggle:has-text("Dropdown"), button.dropdown-toggle, a.dropdown-toggle',
      )
      .filter({ visible: true })
      .first();
  }

  /**
   * Opened Kothon row-action menu. Prefer the menu that contains "Recharge"
   * so we don't pick up the unrelated "Per Page" dropdown.
   */
  kothonRowDropdownMenu(): Locator {
    return this.page
      .locator('ul.dropdown-menu.show, div.dropdown-menu.show, .dropdown-menu.show')
      .filter({ hasText: /recharge/i })
      .last();
  }

  async openKothonRowDropdown(row?: Locator): Promise<Buffer | undefined> {
    await waitForOverlaysGone(this.page, 5000);
    const tableReady = this.servicesDashboardSection().locator('table, .table').first();
    await tableReady.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);

    const toggle = this.kothonRowDropdownToggle(row);
    await expect(toggle).toBeVisible({ timeout: 15000 });
    await toggle.scrollIntoViewIfNeeded();

    // Re-open if the menu is already closed / collapsed.
    if (!(await this.kothonRowDropdownMenu().isVisible().catch(() => false))) {
      await toggle.click({ timeout: 10000 });
    }
    await expect(this.kothonRowDropdownMenu()).toBeVisible({ timeout: 8000 });
    await this.page.waitForTimeout(150);
    return silentScreenshot(this.page);
  }

  /** Normalize option name from string or /^Label$/i regex to a plain label. */
  private optionLabelText(optionName: string | RegExp): string {
    if (typeof optionName === 'string') return optionName.trim();
    return optionName.source
      .replace(/^\^/, '')
      .replace(/\$$/, '')
      .replace(/\\/g, '')
      .trim();
  }

  /**
   * Click a Kothon row-dropdown option. Menu items are `<a class="dropdown-item">`
   * with leading/trailing spaces around the label (and an SVG icon).
   */
  async clickKothonRowDropdownOption(optionName: string | RegExp): Promise<void> {
    const label = this.optionLabelText(optionName);
    if (!(await this.kothonRowDropdownMenu().isVisible().catch(() => false))) {
      await this.openKothonRowDropdown();
    }

    const item = this.page
      .locator('.dropdown-menu.show')
      .getByText(label, { exact: true })
      .first();
    await expect(item).toBeVisible({ timeout: 10000 });
    await item.click({ timeout: 10000 });
    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 4000, contentTimeoutMs: 1200 });
  }

  /** Open the row dropdown, screenshot, then click an option immediately. */
  async openKothonRowDropdownAndClick(
    optionName: string | RegExp,
  ): Promise<Buffer | undefined> {
    const shot = await this.openKothonRowDropdown();
    await this.clickKothonRowDropdownOption(optionName);
    return shot;
  }

  /** Named modal (Transfer Balance, Set Limit, history dialogs, etc.). */
  modalByTitle(titlePattern: RegExp): Locator {
    return this.page.getByRole('dialog', { name: titlePattern }).filter({ visible: true }).last();
  }

  async expectModalByTitle(titlePattern: RegExp): Promise<Locator> {
    let modal = this.modalByTitle(titlePattern);
    if (!(await modal.isVisible().catch(() => false))) {
      modal = this.page
        .getByRole('dialog')
        .filter({ visible: true })
        .filter({ hasText: titlePattern })
        .last();
    }
    await expect(modal).toBeVisible({ timeout: 15000 });
    await waitForOverlaysGone(this.page, 5000);
    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 4000, contentTimeoutMs: 1200 });
    return modal;
  }

  async clickModalCancel(modal: Locator): Promise<void> {
    const cancel = modal.getByRole('button', { name: /^cancel$/i }).first();
    if (await cancel.isVisible().catch(() => false)) {
      await cancel.click({ timeout: 15000 });
    } else {
      await this.closeModalWithHeaderCross(modal);
      return;
    }
    await expect(modal).toBeHidden({ timeout: 15000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
  }

  async ensureModalClosed(modal: Locator): Promise<void> {
    if (!(await modal.isVisible().catch(() => false))) return;
    await this.clickModalCancel(modal).catch(() => this.closeModalWithHeaderCross(modal));
    await expect(modal).toBeHidden({ timeout: 15000 }).catch(() => undefined);
  }

  private amountInputInModal(modal: Locator): Locator {
    return modal
      .getByLabel(/amount/i)
      .or(modal.getByPlaceholder(/amount/i))
      .or(modal.locator('input[name*="amount" i], input[id*="amount" i], input[type="number"]'))
      .first();
  }

  async fillModalAmount(modal: Locator, amount: string): Promise<void> {
    const input = this.amountInputInModal(modal);
    await expect(input).toBeVisible({ timeout: 10000 });
    await input.click({ timeout: 10000 });
    await input.fill('');
    await input.fill(amount);
    await waitForPageSettled(this.page, { settleMs: 200 });
  }

  async clickModalSubmit(modal: Locator): Promise<void> {
    const submit = modal.getByRole('button', { name: /^submit$/i }).first();
    await expect(submit).toBeVisible({ timeout: 10000 });
    await submit.click({ timeout: 15000 });
    await waitForPageSettled(this.page, { settleMs: 300 });
  }

  /**
   * Invalid amount feedback: prefers the under-field message (Transfer Balance),
   * otherwise the Bootstrap-Vue toast (Set Limit uses toast: "Limit must be a positive integer").
   * Modal is expected to stay open either way.
   */
  async expectAmountValidationVisible(modal: Locator): Promise<string> {
    await this.expectModalStillOpen(modal);

    const underField = modal.locator(
      '.invalid-feedback:not(:empty), .text-danger:not(:empty), small.text-danger:not(:empty)',
    );
    // Prefer non-empty under-field text when present and actually painted.
    const fieldCount = await underField.count().catch(() => 0);
    for (let i = 0; i < fieldCount; i++) {
      const loc = underField.nth(i);
      const text = ((await loc.innerText().catch(() => '')) || '').trim();
      const box = await loc.boundingBox().catch(() => null);
      if (text && box && box.height > 0) return text;
    }

    // Set Limit (and similar): validation arrives as a toast while modal stays open.
    try {
      await this.page.waitForSelector(
        '#b-toaster-top-right .toast, .alert-danger[role="alert"]',
        { state: 'visible', timeout: 5000 },
      );
    } catch {
      // Fall through — still try to read whatever is there.
    }
    const toast = await this.readBulkOnboardUploadFeedback(modal);
    if (toast?.message) return toast.message.trim();

    throw new Error('Expected under-field or toast validation after invalid amount submit.');
  }

  async expectModalStillOpen(modal: Locator): Promise<void> {
    await expect(modal).toBeVisible({ timeout: 5000 });
  }

  /**
   * Transfer Balance / Set Limit amount flow:
   * try -1 (validation), 0 (validation), then 10 (submit → toast).
   */
  async runAmountValidationThenSubmit(
    modal: Locator,
  ): Promise<{ validationMinus1: string; validationZero: string; submit: BulkOnboardUploadFeedback }> {
    await this.fillModalAmount(modal, '-1');
    await this.clickModalSubmit(modal);
    await this.expectModalStillOpen(modal);
    const validationMinus1 = await this.expectAmountValidationVisible(modal);

    await this.fillModalAmount(modal, '0');
    await this.clickModalSubmit(modal);
    await this.expectModalStillOpen(modal);
    const validationZero = await this.expectAmountValidationVisible(modal);

    await this.waitForToastsGone(1500);
    await this.fillModalAmount(modal, '10');
    await this.clickModalSubmit(modal);
    const submit = await this.waitForBulkOnboardUploadFeedback(modal);
    return { validationMinus1, validationZero, submit };
  }

  /** Open a view-only modal from the row dropdown and wait until content is ready. */
  async openKothonDropdownViewModal(
    optionName: string,
    titlePattern: RegExp,
  ): Promise<Locator> {
    await this.openKothonRowDropdown();
    await this.clickKothonRowDropdownOption(optionName);
    return this.expectModalByTitle(titlePattern);
  }

  /** Kothon list search input — placeholder "Search by mobile or SIP number". */
  kothonSearchInput(): Locator {
    const section = this.servicesDashboardSection();
    return section
      .getByPlaceholder(/search by mobile or sip number/i)
      .or(section.locator('input[placeholder*="SIP" i], input[placeholder*="mobile" i]'))
      .first();
  }

  /**
   * Type into the Kothon search field and wait for the filtered list to settle.
   * Returns a screenshot of the search results.
   */
  async searchKothonByMobileOrSip(query: string): Promise<Buffer | undefined> {
    const input = this.kothonSearchInput();
    await expect(input).toBeVisible({ timeout: 10000 });
    await input.scrollIntoViewIfNeeded();
    await input.click({ timeout: 5000 });
    await input.fill('');
    await input.fill(query);
    // Many tables filter on input; also try Enter for servers that require it.
    await input.press('Enter').catch(() => undefined);
    await waitForOverlaysGone(this.page, 5000);
    const loader = this.page.locator('.custom-image-loader').first();
    const loaderShown = await loader
      .waitFor({ state: 'visible', timeout: 400 })
      .then(() => true)
      .catch(() => false);
    if (loaderShown) {
      await loader.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => undefined);
    }
    await waitForPageSettled(this.page, { settleMs: 250, timeoutMs: 5000, contentTimeoutMs: 1500 });
    return silentScreenshot(this.page);
  }

  // ── MiME Talk tab ─────────────────────────────────────────────────────────

  private mimeTalkActivePane(): Locator {
    return this.servicesDashboardSection().locator('.tab-pane.active').first();
  }

  private async clickMimeTalkActionButton(namePattern: RegExp): Promise<void> {
    const pane = this.mimeTalkActivePane();
    let btn = pane.getByRole('button', { name: namePattern });
    if (!(await btn.first().isVisible().catch(() => false))) {
      btn = this.servicesDashboardSection().getByRole('button', { name: namePattern });
    }
    if (!(await btn.first().isVisible().catch(() => false))) {
      btn = this.page.getByRole('button', { name: namePattern });
    }
    const target = btn.first();
    await expect(target).toBeVisible({ timeout: 15000 });
    await target.scrollIntoViewIfNeeded();
    await target.click({ timeout: 10000 });
    await waitForPageSettled(this.page, { settleMs: 250, timeoutMs: 5000, contentTimeoutMs: 1500 });
  }

  async clickMimeTalkSearchCdrs(): Promise<void> {
    await this.clickMimeTalkActionButton(/search cdrs?/i);
  }

  async expectSearchCdrsModalVisible(): Promise<Locator> {
    return this.expectModalByTitle(/search cdrs?/i);
  }

  /** SIP Number `<select class="custom-select">` inside Search CDRs modal. */
  searchCdrsSipSelect(modal: Locator): Locator {
    return modal.locator('select.custom-select, select').filter({ hasText: /select sip/i }).first();
  }

  async selectSearchCdrsFirstSipOption(modal: Locator): Promise<string> {
    const select = this.searchCdrsSipSelect(modal);
    await expect(select).toBeVisible({ timeout: 10000 });
    const options = select.locator('option');
    const count = await options.count();
    if (count < 2) throw new Error('Search CDRs SIP dropdown has no selectable options.');
    const value = (await options.nth(1).getAttribute('value')) || '';
    const label = ((await options.nth(1).innerText()) || value).trim();
    await select.selectOption({ index: 1 });
    await waitForPageSettled(this.page, { settleMs: 150, timeoutMs: 3000, contentTimeoutMs: 1000 });
    return label || value;
  }

  async clickSearchCdrsClear(modal: Locator): Promise<void> {
    const clear = modal.getByRole('button', { name: /^clear$/i }).first();
    await expect(clear).toBeVisible({ timeout: 8000 });
    await clear.click({ timeout: 8000 });
    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 3000, contentTimeoutMs: 1000 });
  }

  async expectSearchCdrsSipCleared(modal: Locator): Promise<void> {
    const select = this.searchCdrsSipSelect(modal);
    await expect(select).toHaveValue('', { timeout: 5000 });
  }

  async clickSearchCdrsSearch(modal: Locator): Promise<void> {
    const search = modal.getByRole('button', { name: /^search$/i }).first();
    await expect(search).toBeVisible({ timeout: 8000 });
    await search.click({ timeout: 8000 });
    await waitForPageSettled(this.page, { settleMs: 250, timeoutMs: 4000, contentTimeoutMs: 1200 });
  }

  async clickMimeTalkBulkRechargeUpload(): Promise<void> {
    await this.clickMimeTalkActionButton(/^bulk recharge upload$/i);
  }

  async clickMimeTalkBulkSetLimitUpload(): Promise<void> {
    await this.clickMimeTalkActionButton(/^bulk set limit upload$/i);
  }

  /** Bulk Set Limit Upload modal — title "Bulk Set Limit Selection". */
  async expectBulkSetLimitModalVisible(): Promise<Locator> {
    let modal = this.modalByTitle(/bulk set limit/i);
    if (!(await modal.isVisible().catch(() => false))) {
      modal = this.page
        .getByRole('dialog')
        .filter({ visible: true })
        .filter({ hasText: /download demo file/i })
        .filter({ hasText: /set limit|sip_number|limit/i })
        .last();
    }
    await expect(modal).toBeVisible({ timeout: 15000 });
    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 4000, contentTimeoutMs: 1200 });
    return modal;
  }

  /**
   * Download demo → Browse → Upload inside a Bulk Selection-style modal.
   * Returns paths/feedback for reporting. Caller closes the modal if still open.
   */
  async runBulkDemoUploadFlow(
    modal: Locator,
    saveDir: string,
  ): Promise<{ demoFile: string; upload: BulkOnboardUploadFeedback }> {
    const demoFile = await this.clickDownloadDemoFileAndSave(modal, saveDir);
    await this.chooseBulkOnboardExcelViaBrowse(modal, demoFile);
    await this.clickBulkOnboardModalUpload(modal);
    const upload = await this.waitForBulkOnboardUploadFeedback(modal, { settleAfterMs: 500 });
    return { demoFile, upload };
  }

  private mimeTalkFilterSelect(optionTextHint: RegExp): Locator {
    return this.servicesDashboardSection()
      .locator('select.custom-select, select')
      .filter({ has: this.page.locator('option', { hasText: optionTextHint }) })
      .first();
  }

  mimeTalkLimitStatusSelect(): Locator {
    return this.mimeTalkFilterSelect(/^select limit status$/i);
  }

  mimeTalkBlockStatusSelect(): Locator {
    return this.mimeTalkFilterSelect(/^select block status$/i);
  }

  async selectMimeTalkFilterOption(select: Locator, label: string): Promise<Buffer | undefined> {
    await expect(select).toBeVisible({ timeout: 10000 });
    await select.selectOption({ label });
    await this.waitForMimeTalkListFiltered();
    return silentScreenshot(this.page);
  }

  /**
   * After Limit/Block filter (or search) change: wait for cube loader if it appears,
   * then for table content to be ready before a report screenshot.
   */
  async waitForMimeTalkListFiltered(): Promise<void> {
    const loader = this.page.locator('.custom-image-loader').first();
    // Filter loads often start slightly after selectOption — allow up to 1.5s to appear.
    const loaderShown = await loader
      .waitFor({ state: 'visible', timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (loaderShown) {
      await loader.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => undefined);
    } else {
      // No loader observed — still give the list a moment to re-render.
      await this.page.waitForTimeout(700);
    }
    await waitForOverlaysGone(this.page, 8000);
    // Ensure late loader flashes are gone before screenshot.
    await loader.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => undefined);
    const table = this.servicesDashboardSection().locator('table, .table').first();
    await table.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
    await waitForPageSettled(this.page, { settleMs: 400, timeoutMs: 6000, contentTimeoutMs: 2000 });
  }

  /** Matched rows in MiME Talk Bulk Selection modal (Delete per row). */
  mimeTalkBulkMatchedRows(modal: Locator): Locator {
    return modal.locator('table tbody tr').filter({
      has: this.page.getByRole('button', { name: /^delete$/i }),
    });
  }

  async expectMimeTalkBulkMatchedRowCount(modal: Locator, count: number): Promise<void> {
    await expect(this.mimeTalkBulkMatchedRows(modal)).toHaveCount(count, { timeout: 10000 });
  }

  async deleteFirstMimeTalkBulkMatchedRow(modal: Locator): Promise<void> {
    const rows = this.mimeTalkBulkMatchedRows(modal);
    await expect(rows.first()).toBeVisible({ timeout: 10000 });
    const before = await rows.count();
    await rows.first().getByRole('button', { name: /^delete$/i }).first().click({ timeout: 10000 });
    await expect(this.mimeTalkBulkMatchedRows(modal)).toHaveCount(Math.max(0, before - 1), {
      timeout: 10000,
    });
    await waitForPageSettled(this.page, { settleMs: 200, timeoutMs: 4000, contentTimeoutMs: 1200 });
  }

  async clickMimeTalkBulkSelectionNext(modal: Locator): Promise<void> {
    const next = modal.getByRole('button', { name: /^next$/i }).first();
    await expect(next).toBeEnabled({ timeout: 10000 });
    await next.scrollIntoViewIfNeeded();
    await next.click({ timeout: 10000 });
    await waitForPageSettled(this.page, { settleMs: 300, timeoutMs: 5000, contentTimeoutMs: 1500 });
  }

  /** Second-step modal after Next — "Bulk Recharge" confirm screen. */
  async expectMimeTalkBulkRechargeConfirmModal(): Promise<Locator> {
    let modal = this.modalByTitle(/bulk recharge/i);
    if (!(await modal.isVisible().catch(() => false))) {
      modal = this.page
        .getByRole('dialog')
        .filter({ visible: true })
        .filter({ has: this.page.getByRole('button', { name: /confirm recharge/i }) })
        .last();
    }
    await expect(modal).toBeVisible({ timeout: 15000 });
    await expect(modal.getByRole('button', { name: /confirm recharge/i })).toBeVisible({
      timeout: 10000,
    });
    await waitForPageSettled(this.page, { settleMs: 250, timeoutMs: 5000, contentTimeoutMs: 1500 });
    return modal;
  }

  mimeTalkRechargeAmountSelect(modal: Locator): Locator {
    return modal
      .locator('select')
      .filter({ has: this.page.locator('option', { hasText: /^default$/i }) })
      .filter({ has: this.page.locator('option', { hasText: /^limit$/i }) })
      .first();
  }

  async selectMimeTalkRechargeAmount(
    modal: Locator,
    label: 'Default' | 'Limit' | 'Consumed Amount',
  ): Promise<Buffer | undefined> {
    const select = this.mimeTalkRechargeAmountSelect(modal);
    await expect(select).toBeVisible({ timeout: 10000 });
    await select.selectOption({ label });
    // List reloads when amount mode changes.
    const loader = this.page.locator('.custom-image-loader').first();
    const loaderShown = await loader
      .waitFor({ state: 'visible', timeout: 1200 })
      .then(() => true)
      .catch(() => false);
    if (loaderShown) {
      await loader.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => undefined);
    } else {
      await this.page.waitForTimeout(600);
    }
    await waitForPageSettled(this.page, { settleMs: 300, timeoutMs: 5000, contentTimeoutMs: 1500 });
    return silentScreenshot(this.page);
  }

  async clickMimeTalkConfirmRecharge(modal: Locator): Promise<void> {
    await this.waitForToastsGone(2000);
    const confirm = modal.getByRole('button', { name: /confirm recharge/i }).first();
    await expect(confirm).toBeEnabled({ timeout: 10000 });
    await confirm.scrollIntoViewIfNeeded();
    await confirm.click({ timeout: 10000 });
    await waitForPageSettled(this.page, { settleMs: 250, timeoutMs: 4000, contentTimeoutMs: 1200 });
  }

  mimeTalkSearchInput(): Locator {
    // Must not match Kothon's "Search by mobile or SIP number..." (hidden on other tabs).
    return this.mimeTalkActivePane()
      .getByPlaceholder(/search by mobile,\s*sip or package/i)
      .or(
        this.servicesDashboardSection()
          .locator('input[placeholder*="SIP or package" i], input[placeholder*="package" i]')
          .filter({ visible: true }),
      )
      .first();
  }

  async searchMimeTalk(query: string): Promise<Buffer | undefined> {
    await this.waitForCategoryTabReady('MiME Talk').catch(() => undefined);
    const input = this.mimeTalkSearchInput();
    await expect(input).toBeVisible({ timeout: 15000 });
    await input.scrollIntoViewIfNeeded();
    await input.click({ timeout: 5000 });
    await input.fill('');
    await input.fill(query);
    await input.press('Enter').catch(() => undefined);
    await this.waitForMimeTalkListFiltered();
    return silentScreenshot(this.page);
  }
}

export interface BulkOnboardUploadFeedback {
  status: 'success' | 'failed' | 'neutral';
  message: string;
  screenshot?: Buffer;
}

function classifyFeedbackText(text: string): 'success' | 'failed' | null {
  if (/\bno\s+errors?\b/i.test(text)) return null;
  if (/\b0\s+errors?\b/i.test(text)) return null;
  if (/without\s+errors?/i.test(text)) return null;
  if (/\b(error|errors|failed|failure|invalid|unable|unsuccessful|wrong|exception)\b/i.test(text)) return 'failed';
  if (/\b(success|successful|completed|saved|uploaded|matched)\b/i.test(text)) return 'success';
  return null;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

