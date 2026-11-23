import fs from 'node:fs';
import { test, type Page } from '@playwright/test';
import { RechargeWalletPage } from '../pages/recharge-wallet.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';
import {
  captureToastOrQuickScreenshot,
  silentScreenshot,
  type ToastCapture,
} from '../utils/screenshot';

/** Fixed RECHARGE_AMOUNT, else random integer in [RECHARGE_AMOUNT_MIN, RECHARGE_AMOUNT_MAX]. */
function resolveRechargeAmount(): string {
  const fixed = process.env.RECHARGE_AMOUNT?.trim();
  if (fixed) return fixed;

  const min = Number(process.env.RECHARGE_AMOUNT_MIN);
  const max = Number(process.env.RECHARGE_AMOUNT_MAX);
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    throw new Error(
      'Set RECHARGE_AMOUNT, or both RECHARGE_AMOUNT_MIN and RECHARGE_AMOUNT_MAX in .env.',
    );
  }
  if (min > max) {
    throw new Error(`RECHARGE_AMOUNT_MIN (${min}) must be <= RECHARGE_AMOUNT_MAX (${max}).`);
  }

  const amount = Math.floor(min + Math.random() * (max - min + 1));
  return String(amount);
}

test('click recharge wallet using stored login token', async ({ page }, testInfo) => {
  test.setTimeout(120000);

  const bkashNumber = process.env.BKASH_NUMBER;
  const bkashVerificationCode = process.env.BKASH_VERIFICATION_CODE;
  const bkashPin = process.env.BKASH_PIN;
  const rechargeAmount = resolveRechargeAmount();

  if (!bkashNumber || !bkashVerificationCode || !bkashPin) {
    throw new Error(
      'Missing one or more required env vars: BKASH_NUMBER, BKASH_VERIFICATION_CODE, BKASH_PIN.',
    );
  }

  const report = new HtmlStepReport('Recharge');
  const rechargeWalletPage = new RechargeWalletPage(page);
  let overall: 'passed' | 'failed' | 'incomplete' = 'incomplete';

  async function recordToastStep(
    targetPage: Page,
    title: string,
    toast: ToastCapture,
    defaultForNone: 'success' | 'neutral' = 'neutral',
  ): Promise<void> {
    await report.recordToastFeedback(targetPage, title, toast, {
      defaultForNone,
      includeMessageInTitle: true,
    });
  }

  async function stopOnFailure(message: string): Promise<never> {
    overall = 'failed';
    throw new Error(message || 'Recharge failed');
  }

  try {
    await page.goto(process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);

    const rechargeToast = await rechargeWalletPage.openWalletsAndClickRechargeWallet();
    await recordToastStep(page, 'Recharge wallet page', rechargeToast, 'success');
    if (rechargeToast.status === 'failed') {
      await stopOnFailure(rechargeToast.message);
    }

    const {
      gatewayPage,
      toast: amountToast,
      screenshot: amountShot,
      formUrl: amountUrl,
    } = await rechargeWalletPage.enterAmountAndPayWithBkash(rechargeAmount);
    await report.addStepWithBuffer(
      amountShot ?? null,
      page,
      `Amount ${rechargeAmount} given and bKash selected`,
      amountToast.status === 'failed' ? 'failed' : 'success',
      { url: amountUrl },
    );
    if (amountToast.status === 'failed') {
      await recordToastStep(page, 'Pay with bKash failed', amountToast, 'failed');
      await stopOnFailure(amountToast.message);
    }

    const {
      toast: bkashNumberToast,
      screenshot: numberShot,
      formUrl: numberUrl,
    } = await rechargeWalletPage.enterBkashNumberAndSubmit(gatewayPage, bkashNumber);
    await report.addStepWithBuffer(
      numberShot ?? null,
      gatewayPage,
      'bKash number given',
      bkashNumberToast.status === 'failed' ? 'failed' : 'success',
      { url: numberUrl },
    );
    if (bkashNumberToast.status === 'failed') {
      await recordToastStep(gatewayPage, 'bKash number submit failed', bkashNumberToast, 'failed');
      await stopOnFailure(bkashNumberToast.message);
    }

    await gatewayPage.waitForLoadState('domcontentloaded').catch(() => undefined);
    await gatewayPage.waitForTimeout(400);
    const confirmReadyShot = await silentScreenshot(gatewayPage);
    await report.addStepWithBuffer(
      confirmReadyShot ?? null,
      gatewayPage,
      'Confirmation / OTP page ready',
      'success',
    );

    const {
      toast: otpToast,
      screenshot: otpShot,
      formUrl: otpUrl,
      gatewayError: otpError,
    } = await rechargeWalletPage.enterVerificationCodeAndConfirm(gatewayPage, bkashVerificationCode);
    await report.addStepWithBuffer(
      otpShot ?? null,
      gatewayPage,
      'OTP given',
      otpError || otpToast.status === 'failed' ? 'failed' : 'success',
      { url: otpUrl },
    );
    if (otpError || otpToast.status === 'failed') {
      await report.addStepWithBuffer(
        otpError?.screenshot ?? otpToast.screenshot ?? (await silentScreenshot(gatewayPage)) ?? null,
        gatewayPage,
        `Incorrect verification code — ${otpError?.message || otpToast.message || 'rejected'}`,
        'failed',
      );
      await stopOnFailure(
        otpError?.message || otpToast.message || 'Incorrect bKash verification code',
      );
    }

    const {
      toast: pinToast,
      screenshot: pinShot,
      formUrl: pinUrl,
      gatewayError: pinError,
    } = await rechargeWalletPage.enterPinAndConfirm(gatewayPage, bkashPin);
    await report.addStepWithBuffer(
      pinShot ?? null,
      gatewayPage,
      'PIN given',
      pinError || pinToast.status === 'failed' ? 'failed' : 'success',
      { url: pinUrl },
    );
    if (pinError || pinToast.status === 'failed') {
      await report.addStepWithBuffer(
        pinError?.screenshot ?? pinToast.screenshot ?? (await silentScreenshot(gatewayPage)) ?? null,
        gatewayPage,
        `Incorrect PIN — ${pinError?.message || pinToast.message || 'rejected'}`,
        'failed',
      );
      await stopOnFailure(pinError?.message || pinToast.message || 'Incorrect bKash PIN');
    }

    const paymentDecision = await rechargeWalletPage.waitForDashboardAndGetPaymentStatus(gatewayPage);
    const finalStatusLabel =
      paymentDecision.status === 'success'
        ? 'Final: payment successful'
        : paymentDecision.status === 'failed'
          ? 'Final: payment failed'
          : 'Final: unknown payment status';
    const finalStatus: 'success' | 'failed' | 'none' =
      paymentDecision.status === 'success'
        ? 'success'
        : paymentDecision.status === 'failed'
          ? 'failed'
          : 'none';
    await report.addStepWithBuffer(
      paymentDecision.screenshot ?? (await silentScreenshot(paymentDecision.page)) ?? null,
      paymentDecision.page,
      paymentDecision.message ? `${finalStatusLabel} — ${paymentDecision.message}` : finalStatusLabel,
      finalStatus === 'none' ? 'neutral' : finalStatus,
    );

    if (paymentDecision.status === 'failed') {
      const failedScreenshotPath = `test-results/payment-status-failed-${Date.now()}.png`;
      const buf = paymentDecision.screenshot ?? (await silentScreenshot(paymentDecision.page));
      if (buf) fs.writeFileSync(failedScreenshotPath, buf);
      await testInfo.attach('payment-status-failed', {
        path: failedScreenshotPath,
        contentType: 'image/png',
      });
      await stopOnFailure(
        paymentDecision.message || 'Payment status is failed/invalid after returning to dashboard.',
      );
    }

    if (paymentDecision.status === 'unknown') {
      overall = 'failed';
      throw new Error('Could not determine payment status after returning to dashboard.');
    }

    const portalPage = await rechargeWalletPage.returnToPortalHome(paymentDecision.page);
    await report.addStep(portalPage, 'Returned to portal home after payment', 'success');

    const checkBalanceToast = await rechargeWalletPage.clickCheckBalance(portalPage);
    await recordToastStep(portalPage, 'Check Balance', checkBalanceToast, 'success');

    const darkModeScreenshot = await rechargeWalletPage.clickDarkModeToggle(portalPage);
    await report.addStepWithBuffer(darkModeScreenshot, portalPage, 'Dark mode', 'success');

    overall = 'passed';
  } catch (error) {
    overall = 'failed';
    if (!report.toastFailureRecorded) {
      await captureToastOrQuickScreenshot(page, 800)
        .then((toast) =>
          report.recordToastFeedback(page, 'Recharge section failed state', toast, {
            defaultForNone: 'failed',
            includeMessageInTitle: true,
          }),
        )
        .catch(() => undefined);
    }
    logFlowFailure('Recharge', error);
    // Do not rethrow — screenshot/report already recorded; continue the suite.
  } finally {
    if (report.toastFailureRecorded || overall === 'failed') overall = 'failed';
    report.finalize(overall === 'passed' ? 'passed' : 'failed');
    // Close leftover gateway popups so the worker can exit without hanging.
    for (const p of page.context().pages()) {
      if (p !== page && !p.isClosed()) await p.close().catch(() => undefined);
    }
    if (process.env.PAUSE_AFTER_RECHARGE === '1') {
      await page.pause();
    }
  }
});
