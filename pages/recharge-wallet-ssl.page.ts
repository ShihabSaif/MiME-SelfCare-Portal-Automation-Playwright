import { type Locator, type Page } from '@playwright/test';
import { waitForPageSettled } from '../utils/page-settle';
import { captureAndReadToast, pollForOutcomeToast, silentScreenshot, type ToastCapture } from '../utils/screenshot';

export interface SslGatewayStep {
  title: string;
  page: Page;
  screenshot?: Buffer;
}

export class RechargeWalletSslPage {
  constructor(private readonly page: Page) {}
  /** Brief paint settle before screenshots only. */
  private readonly screenshotSettleMs = 150;

  private paymentRoot(): Locator {
    return this.page.locator('.payment-wrapper, div.payment-card, .content-body .card').first();
  }

  private async firstVisibleWithWait(
    locators: Locator[],
    timeoutMs = 8000,
    errorLabel = 'Required recharge SSL element',
  ): Promise<Locator> {
    for (const locator of locators) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) return first;
      await first.waitFor({ state: 'visible', timeout: timeoutMs }).catch(() => undefined);
      if (await first.isVisible().catch(() => false)) return first;
    }
    throw new Error(`${errorLabel} is not visible.`);
  }

  private async walletsMenu(): Promise<Locator> {
    await waitForPageSettled(this.page, { settleMs: 150, contentTimeoutMs: 1500 });

    const candidates = [
      this.page.getByRole('link', { name: /^wallets$/i }),
      this.page.locator('a:has(.menu-title:text("Wallets"))'),
      this.page.locator('li.nav-item.has-sub a:has-text("Wallets")'),
    ];

    return this.firstVisibleWithWait(candidates, 5000, 'Wallets navigation menu');
  }

  private async rechargeWalletLink(): Promise<Locator> {
    return this.firstVisibleWithWait(
      [
        this.page.getByRole('link', { name: /recharge wallet/i }),
        this.page.locator('a[href="/wallet/recharge"]'),
        this.page.locator('a:has-text("Recharge Wallet")'),
        this.page.locator('[data-testid="recharge-wallet"]'),
      ],
      5000,
      'Recharge Wallet link',
    );
  }

  private async waitForRechargePaymentPage(): Promise<void> {
    await this.page.waitForURL(/\/wallet\/recharge/i, { timeout: 10000 }).catch(() => undefined);
    await this.page
      .locator('.payment-wrapper .gateway-selection, .gateway-selection, .payment-card')
      .first()
      .waitFor({ state: 'visible', timeout: 8000 });
    await waitForPageSettled(this.page, { requireAppCard: true, settleMs: 150, contentTimeoutMs: 1500 });
  }

  private async amountInput(): Promise<Locator> {
    const root = this.paymentRoot();
    return this.firstVisibleWithWait(
      [
        root.getByLabel(/amount/i),
        root.getByPlaceholder(/amount/i),
        root.locator('input[name="amount"]'),
        root.locator('input[id*="amount"]'),
        root.locator('input[type="number"]'),
        this.page.getByLabel(/amount/i),
        this.page.getByPlaceholder(/amount/i),
        this.page.locator('input[name="amount"]'),
        this.page.locator('input[type="number"]'),
      ],
      8000,
      'Amount input',
    );
  }

  private sslCommerzRadio(): Locator {
    return this.page.locator('input[type="radio"][value="sslcommerz"]').first();
  }

  private sslCommerzLabel(): Locator {
    return this.page
      .locator('label.gateway-option')
      .filter({
        has: this.page.locator('input[type="radio"][value="sslcommerz"]'),
      })
      .or(this.page.locator('label.gateway-option').filter({ hasText: /ssl\s*commerz/i }))
      .first();
  }

  private payWithSslCommerzButtonCandidates(): Locator[] {
    const root = this.paymentRoot();
    return [
      root.getByRole('button', { name: /pay with ssl\s*commerz/i }),
      root.locator('button').filter({ hasText: /pay with ssl/i }),
      root.locator('button').filter({ hasText: /ssl\s*commerz/i }),
      this.page.getByRole('button', { name: /pay with ssl\s*commerz/i }),
      this.page.locator('button:has-text("Pay with SSL Commerz")'),
      this.page.locator('button:has-text("Pay with SSLCommerz")'),
      this.page.locator('button:has-text("Pay with SSL COMMERZ")'),
      root.locator('button.btn-primary, button.btn-success, a.btn-primary').filter({ hasText: /pay/i }),
      root.locator('button, a.btn').filter({ hasText: /^pay\b/i }),
      root.locator('button[type="submit"]'),
      this.page.locator('[data-testid="pay-with-sslcommerz"]'),
    ];
  }

  private async payWithSslCommerzButton(): Promise<Locator> {
    return this.firstVisibleWithWait(
      this.payWithSslCommerzButtonCandidates(),
      10000,
      'Pay with SSL Commerz button',
    );
  }

  async openWalletsAndClickRechargeWallet(): Promise<ToastCapture> {
    const walletsMenu = await this.walletsMenu();
    await walletsMenu.click();

    const rechargeLink = await this.rechargeWalletLink();
    await rechargeLink.click();
    await this.waitForRechargePaymentPage();
    return (await pollForOutcomeToast(this.page, 1000)) ?? (await captureAndReadToast(this.page, 250));
  }

  async selectSslCommerzGateway(): Promise<void> {
    await this.page
      .locator('.gateway-selection')
      .first()
      .waitFor({ state: 'visible', timeout: 5000 });

    const radio = this.sslCommerzRadio();
    const label = this.sslCommerzLabel();

    if (await radio.isVisible().catch(() => false)) {
      if (!(await radio.isChecked().catch(() => false))) {
        await label.click().catch(() => radio.check({ force: true }));
      }
    } else {
      await label.waitFor({ state: 'visible', timeout: 5000 });
      await label.click();
    }
  }

  /**
   * Fill amount, select SSL Commerz, click Pay with SSL Commerz.
   */
  async enterAmountAndPayWithSslCommerz(amount: string): Promise<{
    gatewayPage: Page;
    toast: ToastCapture;
    screenshot?: Buffer;
    formUrl: string;
  }> {
    await this.waitForRechargePaymentPage();

    const amountInput = await this.amountInput();
    await amountInput.click();
    await amountInput.fill(amount);

    await this.selectSslCommerzGateway();

    const payButton = await this.payWithSslCommerzButton();
    await payButton.scrollIntoViewIfNeeded().catch(() => undefined);
    await this.page.waitForTimeout(this.screenshotSettleMs);
    const formUrl = this.page.url();
    const screenshot = await silentScreenshot(this.page);

    const popupPromise = this.page.context().waitForEvent('page', { timeout: 12000 }).catch(() => null);
    const sameTabNav = this.page
      .waitForURL(/sslcommerz|securepay|sandbox/i, { timeout: 20000 })
      .catch(() => null);
    await payButton.click();

    const toast =
      (await pollForOutcomeToast(this.page, 600)) ?? (await captureAndReadToast(this.page, 200));

    const popupPage = await popupPromise;
    let gatewayPage = popupPage ?? this.page;
    if (!popupPage) {
      await sameTabNav;
      gatewayPage = this.page;
    }
    await gatewayPage.waitForLoadState('domcontentloaded').catch(() => undefined);

    return { gatewayPage, toast, screenshot, formUrl };
  }

  private async screenshotStep(page: Page, title: string, ready?: Locator): Promise<SslGatewayStep> {
    if (ready) {
      await ready.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
    }
    await page.waitForTimeout(this.screenshotSettleMs);
    return { title, page, screenshot: await silentScreenshot(page) };
  }

  private async clickWithPossibleNavigation(page: Page, locator: Locator): Promise<Page> {
    const popupPromise = page.context().waitForEvent('page', { timeout: 5000 }).catch(() => null);
    const navPromise = page
      .waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 })
      .catch(() => null);

    await locator.click();

    const popup = await popupPromise;
    if (popup) {
      await popup.waitForLoadState('domcontentloaded').catch(() => undefined);
      return popup;
    }
    await navPromise;
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    return page;
  }

  private async waitForSslCommerzGateway(page: Page): Promise<Page> {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      for (const candidate of page.context().pages()) {
        const url = candidate.url().toLowerCase();
        const onGateway =
          url.includes('sslcommerz') ||
          (await candidate
            .locator('app-transaction, .payment_token, .banking_tabs, ul.nav.nav-tab')
            .first()
            .isVisible()
            .catch(() => false));
        if (onGateway) {
          await candidate.bringToFront().catch(() => undefined);
          await candidate.waitForLoadState('domcontentloaded').catch(() => undefined);
          return candidate;
        }
      }
      await page.waitForTimeout(250);
    }
    throw new Error('SSL Commerz gateway page did not load.');
  }

  /**
   * SSL sandbox: Mobile Banking → bKash → Success → wait for payment success callback.
   * Returns a screenshot step for each page arrival.
   */
  async runSslCommerzSandboxFlow(startPage: Page): Promise<SslGatewayStep[]> {
    const steps: SslGatewayStep[] = [];
    let activePage = await this.waitForSslCommerzGateway(startPage);
    const gatewayReady = activePage.locator('app-transaction, .payment_token, ul.nav.nav-tab').first();
    steps.push(await this.screenshotStep(activePage, 'SSL Commerz gateway page loaded', gatewayReady));

    const mobileBankingTab = await this.firstVisibleWithWait(
      [
        activePage.getByRole('link', { name: /mobile banking/i }),
        activePage.locator('ul.nav.nav-tab a[href="#menu2"]'),
        activePage.locator('a[data-toggle="tab"]').filter({ hasText: /mobile banking/i }),
        activePage.locator('.banking_tabs a').filter({ hasText: /mobile banking/i }),
      ],
      10000,
      'MOBILE BANKING tab',
    );
    await mobileBankingTab.click();
    const mobileBankingPane = activePage.locator('#menu2, div#menu2.tab-pane').first();
    await mobileBankingPane.waitFor({ state: 'visible', timeout: 8000 });
    steps.push(await this.screenshotStep(activePage, 'MOBILE BANKING tab selected', mobileBankingPane));

    const bkashOption = await this.firstVisibleWithWait(
      [
        activePage.locator('#menu2 a:has(img[src*="bkash"])'),
        activePage.locator('#menu2 img[src*="bkash.png"]').locator('..'),
        activePage.locator('.payment_item_mobile img[src*="bkash"]').locator('..'),
        activePage.locator('img.mob_bank_name[src*="bkash"]'),
      ],
      10000,
      'bKash mobile banking option',
    );
    activePage = await this.clickWithPossibleNavigation(activePage, bkashOption);
    const bkashReady = activePage.locator('input[type="submit"][value="Success"], #mBl, #wrapper').first();
    steps.push(await this.screenshotStep(activePage, 'bKash mobile banking selected', bkashReady));

    const successButton = await this.firstVisibleWithWait(
      [
        activePage.locator('input[type="submit"][value="Success"]'),
        activePage.locator('input[type="submit"][value="success" i]'),
        activePage.getByRole('button', { name: /^success$/i }),
        activePage.locator('form input[type="submit"]').filter({ hasText: /success/i }),
      ],
      12000,
      'Sandbox Success button',
    );
    // Capture sandbox result page with Success button visible, before clicking.
    steps.push(await this.screenshotStep(activePage, 'Sandbox Success ready (before click)', successButton));
    activePage = await this.clickWithPossibleNavigation(activePage, successButton);

    const successCard = await this.waitForPaymentSuccessCallback(activePage);
    steps.push(successCard);
    return steps;
  }

  private async waitForPaymentSuccessCallback(startPage: Page): Promise<SslGatewayStep> {
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      for (const candidate of startPage.context().pages()) {
        const card = candidate
          .locator('.payment-status-card.success, .payment-status-card')
          .filter({ hasText: /ssl commerz payment successful|payment successful|successfully processed/i })
          .first();
        if (await card.isVisible().catch(() => false)) {
          await candidate.bringToFront().catch(() => undefined);
          // Card animates in ~0.6s; brief extra settle for transaction details.
          await candidate.waitForTimeout(1500);
          return {
            title: 'SSL Commerz payment successful callback',
            page: candidate,
            screenshot: await silentScreenshot(candidate),
          };
        }
      }
      await startPage.waitForTimeout(150);
    }
    throw new Error('SSL Commerz payment success callback page did not appear.');
  }
}
