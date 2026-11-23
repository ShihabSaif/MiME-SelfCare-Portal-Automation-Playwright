import { type Locator, type Page } from '@playwright/test';
import { screenshotAfterSettle, waitForPageSettled } from '../utils/page-settle';
import { captureAndReadToast, pollForOutcomeToast, silentScreenshot, type ToastCapture } from '../utils/screenshot';

export type PaymentStatus = 'success' | 'failed' | 'unknown';

export interface BkashGatewayError {
  kind: 'otp' | 'pin' | 'generic';
  message: string;
  screenshot?: Buffer;
}

export class RechargeWalletPage {
  constructor(private readonly page: Page) {}
  private readonly visualDelayMs = 350;

  private async firstVisible(locators: Locator[]): Promise<Locator> {
    for (const locator of locators) {
      if (await locator.first().isVisible().catch(() => false)) {
        return locator.first();
      }
    }
    throw new Error('Required wallet navigation element is not visible.');
  }

  private async walletsMenu(): Promise<Locator> {
    await waitForPageSettled(this.page);

    const candidates = [
      this.page.getByRole('link', { name: /^wallets$/i }),
      this.page.locator('a:has(.menu-title:text("Wallets"))'),
      this.page.locator('li.nav-item.has-sub a:has-text("Wallets")'),
    ];

    for (const locator of candidates) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
      await first.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }

    throw new Error('Wallets navigation menu did not become visible after waiting.');
  }

  private async rechargeWalletLink(): Promise<Locator> {
    return this.firstVisible([
      this.page.getByRole('link', { name: /recharge wallet/i }),
      this.page.locator('a[href="/wallet/recharge"]'),
      this.page.locator('a:has-text("Recharge Wallet")'),
      this.page.locator('[data-testid="recharge-wallet"]'),
    ]);
  }

  private async amountInput(): Promise<Locator> {
    return this.firstVisible([
      this.page.getByLabel(/amount/i),
      this.page.getByPlaceholder(/amount/i),
      this.page.locator('input[name="amount"]'),
      this.page.locator('input[id*="amount"]'),
      this.page.locator('input[type="number"]'),
    ]);
  }

  private async payWithBkashButton(): Promise<Locator> {
    return this.firstVisible([
      this.page.getByRole('button', { name: /pay with bkash|bkash/i }),
      this.page.locator('button:has-text("Pay with bKash")'),
      this.page.locator('button:has-text("Pay with bkash")'),
      this.page.locator('[data-testid="pay-with-bkash"]'),
    ]);
  }

  private async bkashNumberInput(gatewayPage: Page): Promise<Locator> {
    const candidates = [
      gatewayPage.getByLabel(/bkash number|mobile number|account number/i),
      gatewayPage.getByPlaceholder(/bkash number|mobile number|account number/i),
      gatewayPage.locator('input[name*="mobile"]'),
      gatewayPage.locator('input[name*="phone"]'),
      gatewayPage.locator('input[name*="number"]'),
      gatewayPage.locator('input[type="tel"]'),
      gatewayPage.locator('input[type="text"]'),
    ];

    for (const locator of candidates) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }

    throw new Error('bKash number input is not visible on gateway page.');
  }

  private async bkashSubmitButton(gatewayPage: Page): Promise<Locator> {
    const candidates = [
      gatewayPage.getByRole('button', { name: /submit|confirm|proceed|next|continue/i }),
      gatewayPage.locator('button[type="submit"]'),
      gatewayPage.locator('input[type="submit"]'),
      gatewayPage.locator('button:has-text("Submit")'),
    ];

    for (const locator of candidates) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }

    throw new Error('Submit button is not visible on bKash gateway page.');
  }

  private async bkashVerificationCodeInput(gatewayPage: Page): Promise<Locator> {
    const candidates = [
      gatewayPage.getByLabel(/verification code|otp|code/i),
      gatewayPage.getByPlaceholder(/verification code|otp|code/i),
      gatewayPage.locator('input[name*="otp"]'),
      gatewayPage.locator('input[name*="verification"]'),
      gatewayPage.locator('input[name*="code"]'),
      gatewayPage.locator('input[inputmode="numeric"]'),
      gatewayPage.locator('input[type="tel"]'),
      gatewayPage.locator('input[type="text"]'),
    ];

    for (const locator of candidates) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }

    throw new Error('Verification code input is not visible on bKash gateway page.');
  }

  private async bkashPinInput(gatewayPage: Page): Promise<Locator> {
    const candidates = [
      gatewayPage.getByLabel(/pin/i),
      gatewayPage.getByPlaceholder(/pin/i),
      gatewayPage.locator('input[name*="pin"]'),
      gatewayPage.locator('input[type="password"]'),
      gatewayPage.locator('input[inputmode="numeric"]'),
      gatewayPage.locator('input[type="tel"]'),
      gatewayPage.locator('input[type="text"]'),
    ];

    for (const locator of candidates) {
      const first = locator.first();
      if (await first.isVisible().catch(() => false)) {
        return first;
      }
    }

    throw new Error('PIN input is not visible on bKash gateway page.');
  }

  async openWalletsAndClickRechargeWallet(): Promise<ToastCapture> {
    const walletsMenu = await this.walletsMenu();
    await walletsMenu.click();

    const rechargeLink = await this.rechargeWalletLink();
    await rechargeLink.click();
    await waitForPageSettled(this.page);
    return (await pollForOutcomeToast(this.page, 2000)) ?? (await captureAndReadToast(this.page, 400));
  }

  /**
   * Fill amount, screenshot before Pay, then click Pay with bKash.
   * `screenshot` is always the pre-submit portal form (amount filled).
   */
  async enterAmountAndPayWithBkash(amount: string): Promise<{
    gatewayPage: Page;
    toast: ToastCapture;
    screenshot?: Buffer;
    formUrl: string;
  }> {
    const amountInput = await this.amountInput();
    await amountInput.fill(amount);
    await this.page.waitForTimeout(this.visualDelayMs);

    const payWithBkash = await this.payWithBkashButton();
    await payWithBkash.scrollIntoViewIfNeeded().catch(() => undefined);
    const formUrl = this.page.url();
    const screenshot = await silentScreenshot(this.page);

    const popupPromise = this.page.context().waitForEvent('page', { timeout: 10000 }).catch(() => null);
    await payWithBkash.click();

    const toast =
      (await pollForOutcomeToast(this.page, 2000)) ?? (await captureAndReadToast(this.page, 400));

    const popupPage = await popupPromise;
    const gatewayPage = popupPage ?? this.page;
    await gatewayPage.waitForLoadState('domcontentloaded').catch(() => undefined);
    return { gatewayPage, toast, screenshot, formUrl };
  }

  /** Fill bKash number, screenshot before Submit, then submit. */
  async enterBkashNumberAndSubmit(
    gatewayPage: Page,
    bkashNumber: string,
  ): Promise<{ toast: ToastCapture; screenshot?: Buffer; formUrl: string }> {
    await gatewayPage.waitForTimeout(this.visualDelayMs);

    const numberInput = await this.bkashNumberInput(gatewayPage);
    await numberInput.fill(bkashNumber);
    await gatewayPage.waitForTimeout(this.visualDelayMs);

    const submitButton = await this.bkashSubmitButton(gatewayPage);
    const formUrl = gatewayPage.url();
    const screenshot = await silentScreenshot(gatewayPage);

    await submitButton.click();
    const toast =
      (await pollForOutcomeToast(gatewayPage, 2000)) ?? (await captureAndReadToast(gatewayPage, 400));
    return { toast, screenshot, formUrl };
  }

  /**
   * After OTP/PIN confirm, poll for an on-page validation error
   * (incorrect verification code / wrong PIN) and capture it.
   */
  async waitForBkashGatewayError(
    gatewayPage: Page,
    kind: 'otp' | 'pin',
    timeoutMs = 8000,
  ): Promise<BkashGatewayError | null> {
    const otpPattern =
      /wrong\s*verification\s*code|incorrect\s*(verification\s*)?code|invalid\s*(verification\s*)?code|wrong\s*(otp|code)|otp\s*(is\s*)?(invalid|incorrect|wrong)|verification\s*code\s*(is\s*)?(invalid|incorrect|wrong)|enter\s*valid\s*(verification\s*)?code/i;
    const pinPattern =
      /wrong\s*pin|incorrect\s*pin|invalid\s*pin|pin\s*(is\s*)?(invalid|incorrect|wrong)|enter\s*valid\s*pin/i;
    const genericPattern =
      /something\s*went\s*wrong|try\s*again|transaction\s*failed|payment\s*declined/i;
    const pattern = kind === 'otp' ? otpPattern : pinPattern;

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (gatewayPage.isClosed()) return null;

      const errorNode = gatewayPage
        .locator('p, span, div, li, [role="alert"], [class*="error"]')
        .filter({ hasText: pattern })
        .first();

      if (await errorNode.isVisible().catch(() => false)) {
        await gatewayPage.waitForTimeout(400);
        const raw = ((await errorNode.innerText().catch(() => '')) || '').trim().replace(/\s+/g, ' ');
        const matched = raw.match(pattern)?.[0] || raw;
        return {
          kind,
          message: matched || (kind === 'otp' ? 'Wrong verification code' : 'Wrong PIN'),
          screenshot: await silentScreenshot(gatewayPage),
        };
      }

      const bodyText = ((await gatewayPage.locator('body').innerText().catch(() => '')) || '').trim();
      if (pattern.test(bodyText)) {
        const match = bodyText.match(pattern);
        await gatewayPage.waitForTimeout(300);
        return {
          kind,
          message: (match?.[0] || (kind === 'otp' ? 'Incorrect verification code' : 'Wrong PIN'))
            .replace(/\s+/g, ' ')
            .trim(),
          screenshot: await silentScreenshot(gatewayPage),
        };
      }

      // Still on the same step with no navigation forward → likely rejected input.
      const stillOnOtp =
        kind === 'otp' &&
        (await gatewayPage
          .getByText(/verification code|enter 6 digit code|resend code/i)
          .first()
          .isVisible()
          .catch(() => false));
      const stillOnPin =
        kind === 'pin' &&
        (await gatewayPage
          .getByText(/enter pin|pin of your bkash/i)
          .first()
          .isVisible()
          .catch(() => false));

      if ((stillOnOtp || stillOnPin) && genericPattern.test(bodyText)) {
        await gatewayPage.waitForTimeout(300);
        return {
          kind,
          message: bodyText.match(genericPattern)?.[0] || 'Gateway rejected the input',
          screenshot: await silentScreenshot(gatewayPage),
        };
      }

      await gatewayPage.waitForTimeout(200);
    }

    // If confirm did not advance off OTP/PIN after waiting, treat as validation failure.
    const stuckOnOtp =
      kind === 'otp' &&
      (await gatewayPage
        .getByText(/verification code|enter 6 digit code|resend code/i)
        .first()
        .isVisible()
        .catch(() => false));
    const stuckOnPin =
      kind === 'pin' &&
      (await gatewayPage
        .getByText(/enter pin|pin of your bkash/i)
        .first()
        .isVisible()
        .catch(() => false));
    const advancedToPin =
      kind === 'otp' &&
      (await gatewayPage
        .getByText(/enter pin|pin of your bkash/i)
        .first()
        .isVisible()
        .catch(() => false));
    const leftGateway =
      (await gatewayPage
        .locator('h1')
        .filter({ hasText: /payment (successful|failed)/i })
        .first()
        .isVisible()
        .catch(() => false));

    if ((stuckOnOtp || stuckOnPin) && !advancedToPin && !leftGateway) {
      return {
        kind,
        message:
          kind === 'otp'
            ? 'Incorrect verification code (still on OTP page after confirm)'
            : 'Incorrect PIN (still on PIN page after confirm)',
        screenshot: await silentScreenshot(gatewayPage),
      };
    }

    return null;
  }

  /** Fill OTP, screenshot before Confirm, then confirm. Detects incorrect code. */
  async enterVerificationCodeAndConfirm(
    gatewayPage: Page,
    verificationCode: string,
  ): Promise<{
    toast: ToastCapture;
    screenshot?: Buffer;
    formUrl: string;
    gatewayError: BkashGatewayError | null;
  }> {
    await gatewayPage.waitForTimeout(this.visualDelayMs);

    const verificationCodeInput = await this.bkashVerificationCodeInput(gatewayPage);
    await verificationCodeInput.click();
    await verificationCodeInput.fill('');
    await verificationCodeInput.pressSequentially(verificationCode, { delay: 30 });
    await gatewayPage.waitForTimeout(this.visualDelayMs);

    const confirmButton = await this.bkashSubmitButton(gatewayPage);
    const formUrl = gatewayPage.url();
    const screenshot = await silentScreenshot(gatewayPage);

    await confirmButton.click();
    const gatewayError = await this.waitForBkashGatewayError(gatewayPage, 'otp');
    const toast =
      gatewayError != null
        ? {
            status: 'failed' as const,
            message: gatewayError.message,
            screenshot: gatewayError.screenshot,
          }
        : (await pollForOutcomeToast(gatewayPage, 1500)) ?? (await captureAndReadToast(gatewayPage, 400));
    return { toast, screenshot, formUrl, gatewayError };
  }

  /** Fill PIN, screenshot before Confirm, then confirm. Detects incorrect PIN. */
  async enterPinAndConfirm(
    gatewayPage: Page,
    pin: string,
  ): Promise<{
    toast: ToastCapture;
    screenshot?: Buffer;
    formUrl: string;
    gatewayError: BkashGatewayError | null;
  }> {
    await gatewayPage.waitForTimeout(this.visualDelayMs);

    const pinInput = await this.bkashPinInput(gatewayPage);
    await pinInput.click();
    await pinInput.fill('');
    await pinInput.pressSequentially(pin, { delay: 30 });
    await gatewayPage.waitForTimeout(this.visualDelayMs);

    const confirmButton = await this.bkashSubmitButton(gatewayPage);
    const formUrl = gatewayPage.url();
    const screenshot = await silentScreenshot(gatewayPage);

    await confirmButton.click();
    const gatewayError = await this.waitForBkashGatewayError(gatewayPage, 'pin');
    const toast =
      gatewayError != null
        ? {
            status: 'failed' as const,
            message: gatewayError.message,
            screenshot: gatewayError.screenshot,
          }
        : (await pollForOutcomeToast(gatewayPage, 1500)) ?? (await captureAndReadToast(gatewayPage, 400));
    return { toast, screenshot, formUrl, gatewayError };
  }

  async captureGatewayPage(gatewayPage: Page): Promise<ToastCapture> {
    return captureAndReadToast(gatewayPage);
  }

  private inferStatusFromText(rawText: string): PaymentStatus {
    const pageText = rawText.toLowerCase();

    const hasFailedStatus =
      pageText.includes('invalid payment status') ||
      pageText.includes('status failed') ||
      pageText.includes('status: failed') ||
      pageText.includes('payment failed') ||
      pageText.includes('payment unsuccessful');

    const hasSuccessStatus =
      pageText.includes('payment successful') ||
      pageText.includes('successfully processed') ||
      pageText.includes('status: success') ||
      /\bpayment\s+successful\b/.test(pageText) ||
      pageText.includes('congratulations!') && pageText.includes('bkash payment');

    if (hasFailedStatus) return 'failed';
    if (hasSuccessStatus) return 'success';
    return 'unknown';
  }

  private async paymentStatusMessage(page: Page): Promise<string> {
    const heading = page.locator('h1').filter({ hasText: /payment (successful|failed)/i }).first();
    const detail = page.locator('h1 + p, .payment-status-card p, .payment-status-card .message').first();
    const headingText = (await heading.innerText().catch(() => '')).trim();
    const detailText = (await detail.innerText().catch(() => '')).trim();
    return [headingText, detailText].filter(Boolean).join(' — ');
  }

  /**
   * Wait until the callback receipt is fully painted (heading, details, home link)
   * before taking the report screenshot — avoids mid-animation / empty-label captures.
   */
  private async settlePaymentStatusPage(page: Page, status: PaymentStatus): Promise<Buffer | undefined> {
    await page.bringToFront().catch(() => undefined);
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);

    const heading = page
      .locator('h1')
      .filter({
        hasText: status === 'failed' ? /payment failed|unsuccessful/i : /payment successful/i,
      })
      .first();
    await heading.waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);

    // Wait for detail copy + labeled transaction block (not just raw values).
    await page
      .locator('body')
      .filter({
        hasText:
          status === 'failed'
            ? /payment failed|duplicate|unsuccessful/i
            : /congratulations|successfully processed|transaction details/i,
      })
      .first()
      .waitFor({ state: 'visible', timeout: 8000 })
      .catch(() => undefined);

    await page
      .getByText(/transaction details|transaction id|amount/i)
      .first()
      .waitFor({ state: 'visible', timeout: 8000 })
      .catch(() => undefined);

    await page
      .getByRole('link', { name: /return to home page|home page/i })
      .or(page.locator('a').filter({ hasText: /return to home page/i }))
      .first()
      .waitFor({ state: 'visible', timeout: 8000 })
      .catch(() => undefined);

    // Card entrance animation (~0.6s) + label paint.
    await page.waitForTimeout(2000);
    return silentScreenshot(page);
  }

  async waitForDashboardAndGetPaymentStatus(gatewayPage: Page): Promise<{
    status: PaymentStatus;
    page: Page;
    message: string;
    screenshot?: Buffer;
  }> {
    const deadline = Date.now() + 25_000;

    while (Date.now() < deadline) {
      const candidates = Array.from(
        new Set([gatewayPage, this.page, ...gatewayPage.context().pages()]),
      );

      for (const candidate of candidates) {
        if (candidate.isClosed()) continue;

        const successCard = candidate
          .locator('.payment-status-card.success, h1')
          .filter({ hasText: /payment successful/i })
          .first();
        if (await successCard.isVisible().catch(() => false)) {
          const screenshot = await this.settlePaymentStatusPage(candidate, 'success');
          return {
            status: 'success',
            page: candidate,
            message: await this.paymentStatusMessage(candidate),
            screenshot,
          };
        }

        const failedCard = candidate
          .locator('.payment-status-card, h1')
          .filter({ hasText: /payment failed|unsuccessful|invalid payment/i })
          .first();
        if (await failedCard.isVisible().catch(() => false)) {
          const screenshot = await this.settlePaymentStatusPage(candidate, 'failed');
          return {
            status: 'failed',
            page: candidate,
            message: await this.paymentStatusMessage(candidate),
            screenshot,
          };
        }

        const bodyText = await candidate.locator('body').innerText().catch(() => '');
        const status = this.inferStatusFromText(bodyText || '');
        if (status !== 'unknown') {
          const screenshot = await this.settlePaymentStatusPage(candidate, status);
          return {
            status,
            page: candidate,
            message: await this.paymentStatusMessage(candidate),
            screenshot,
          };
        }
      }

      await this.page.waitForTimeout(250);
    }

    return { status: 'unknown', page: gatewayPage, message: '' };
  }

  private isPortalAppPage(page: Page): boolean {
    const url = page.url().toLowerCase();
    return (
      url.includes('mctest-myportal.mimebd.com') &&
      !url.includes('callback') &&
      !url.includes('sandbox.payment.bkash')
    );
  }

  /**
   * From the payment callback page, return to the portal home/dashboard
   * so navbar actions (Check Balance) are available again.
   */
  async returnToPortalHome(statusPage: Page): Promise<Page> {
    const portalUrl = process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/';
    const homeLink = statusPage
      .getByRole('link', { name: /return to home page|home page|back to home/i })
      .or(statusPage.locator('a').filter({ hasText: /return to home page/i }))
      .first();

    let portalPage: Page | null = null;

    if (await homeLink.isVisible().catch(() => false)) {
      const popupPromise = statusPage.context().waitForEvent('page', { timeout: 5000 }).catch(() => null);
      await homeLink.click().catch(() => undefined);
      const popup = await popupPromise;
      if (popup) {
        await popup.waitForLoadState('domcontentloaded').catch(() => undefined);
        portalPage = popup;
      } else {
        await statusPage
          .waitForURL((url) => /mctest-myportal\.mimebd\.com/i.test(url.href) && !/callback/i.test(url.href), {
            timeout: 8000,
          })
          .catch(() => undefined);
        if (this.isPortalAppPage(statusPage)) portalPage = statusPage;
      }
    }

    // Callback "home" link often does not navigate this tab — force portal open.
    if (!portalPage || !this.isPortalAppPage(portalPage)) {
      const target =
        !this.page.isClosed() && this.page !== statusPage ? this.page : statusPage;
      await target.goto(portalUrl, { waitUntil: 'domcontentloaded' });
      portalPage = target;
    }

    await waitForPageSettled(portalPage, {
      requireAppCard: true,
      settleMs: 250,
      contentTimeoutMs: 5000,
    });
    await portalPage
      .locator('.bookmark-wrapper, .navbar, a:has-text("Wallets"), div.app-content')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 })
      .catch(() => undefined);
    await portalPage.bringToFront().catch(() => undefined);
    return portalPage;
  }

  /**
   * Clicks the "Check Balance" button in the navbar
   * (confirmed DOM: .bookmark-wrapper li.nav-item button.btn.btn-sm > span > span).
   * Waits 2.5 s for the balance to render, then returns a screenshot.
   */
  async clickCheckBalance(targetPage: Page = this.page): Promise<ToastCapture> {
    const btn = targetPage
      .locator('.bookmark-wrapper li.nav-item button.btn')
      .filter({ hasText: /check balance/i })
      .or(targetPage.getByRole('button', { name: /check balance/i }))
      .first();

    await btn.waitFor({ state: 'visible', timeout: 15000 });
    await btn.click();

    // Wait for the balance popup to appear
    await targetPage.waitForTimeout(2500);
    return captureAndReadToast(targetPage);
  }

  /**
   * Clicks the navbar dark-mode toggle (moon icon in a.nav-link).
   * Waits for the theme transition, then returns a screenshot buffer.
   */
  async clickDarkModeToggle(targetPage: Page = this.page): Promise<Buffer | null> {
    const candidates = [
      targetPage.locator('a.nav-link:has(svg.feather-moon)'),
      targetPage.locator('a.nav-link:has(.feather-moon)'),
      targetPage.locator('a.nav-link').filter({ has: targetPage.locator('.feather-moon, svg.feather-moon') }),
    ];

    let toggle: Locator | null = null;
    for (const locator of candidates) {
      if (await locator.first().isVisible().catch(() => false)) {
        toggle = locator.first();
        break;
      }
    }
    if (!toggle) throw new Error('Dark mode toggle is not visible.');

    await toggle.click();
    return (await screenshotAfterSettle(targetPage)) ?? null;
  }
}
