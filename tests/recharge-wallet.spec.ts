import fs from 'node:fs';
import { test, type Page } from '@playwright/test';
import { RechargeWalletPage } from '../pages/recharge-wallet.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';
import {
  captureAndReadToast,
  captureToastOrQuickScreenshot,
  silentScreenshot,
  type ToastCapture,
} from '../utils/screenshot';

test('click recharge wallet using stored login token', async ({ page }, testInfo) => {
  test.setTimeout(120000);

  const bkashNumber = process.env.BKASH_NUMBER;
  const bkashVerificationCode = process.env.BKASH_VERIFICATION_CODE;
  const bkashPin = process.env.BKASH_PIN;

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

  async function stopOnToastFailure(message: string): Promise<never> {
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
      await stopOnToastFailure(rechargeToast.message);
    }

    const { gatewayPage, toast: amountToast } = await rechargeWalletPage.enterAmountAndPayWithBkash('12');
    await recordToastStep(
      gatewayPage,
      `Amount given and bKash selected — ${amountToast.message || amountToast.status}`,
      amountToast,
      'success',
    );
    if (amountToast.status === 'failed') {
      await stopOnToastFailure(amountToast.message);
    }

    const bkashNumberToast = await rechargeWalletPage.enterBkashNumberAndSubmit(gatewayPage, bkashNumber);
    await recordToastStep(
      gatewayPage,
      `bKash number given — ${bkashNumberToast.message || bkashNumberToast.status}`,
      bkashNumberToast,
      'success',
    );
    if (bkashNumberToast.status === 'failed') {
      await stopOnToastFailure(bkashNumberToast.message);
    }

    await gatewayPage.waitForLoadState('domcontentloaded').catch(() => undefined);
    await gatewayPage.waitForTimeout(400);
    const confirmToast = await captureAndReadToast(gatewayPage, 800);
    await recordToastStep(gatewayPage, 'Confirmation given', confirmToast, 'success');
    if (confirmToast.status === 'failed') {
      await stopOnToastFailure(confirmToast.message);
    }

    const otpToast = await rechargeWalletPage.enterVerificationCodeAndConfirm(
      gatewayPage,
      bkashVerificationCode,
    );
    await recordToastStep(
      gatewayPage,
      `OTP given — ${otpToast.message || otpToast.status}`,
      otpToast,
      'success',
    );
    if (otpToast.status === 'failed') {
      await stopOnToastFailure(otpToast.message);
    }

    const pinToast = await rechargeWalletPage.enterPinAndConfirm(gatewayPage, bkashPin);
    await recordToastStep(
      gatewayPage,
      `PIN given — ${pinToast.message || pinToast.status}`,
      pinToast,
      'success',
    );
    if (pinToast.status === 'failed') {
      await stopOnToastFailure(pinToast.message);
    }

    const paymentDecision = await rechargeWalletPage.waitForDashboardAndGetPaymentStatus(gatewayPage);
    const finalStatusLabel =
      paymentDecision.status === 'success'
        ? 'Final: payment successful'
        : paymentDecision.status === 'failed'
          ? 'Final: payment failed'
          : 'Final: unknown payment status';
    const finalToast = await captureAndReadToast(paymentDecision.page, 1000);
    await recordToastStep(paymentDecision.page, finalStatusLabel, finalToast, 'neutral');

    if (paymentDecision.status === 'failed' || finalToast.status === 'failed') {
      const failedScreenshotPath = `test-results/payment-status-failed-${Date.now()}.png`;
      const buf = finalToast.screenshot ?? (await silentScreenshot(paymentDecision.page));
      if (buf) fs.writeFileSync(failedScreenshotPath, buf);
      await testInfo.attach('payment-status-failed', { path: failedScreenshotPath, contentType: 'image/png' });
      await stopOnToastFailure(
        finalToast.message || 'Payment status is failed/invalid after returning to dashboard.',
      );
    }

    if (paymentDecision.status === 'unknown') {
      overall = 'failed';
      throw new Error('Could not determine payment status after returning to dashboard.');
    }

    await page.bringToFront().catch(() => undefined);

    const checkBalanceToast = await rechargeWalletPage.clickCheckBalance();
    await recordToastStep(page, 'Check Balance', checkBalanceToast, 'success');

    const darkModeScreenshot = await rechargeWalletPage.clickDarkModeToggle();
    await report.addStepWithBuffer(darkModeScreenshot, page, 'Dark mode', 'success');

    overall = 'passed';
  } catch (error) {
    overall = 'failed';
    if (!report.toastFailureRecorded) {
      const toast = await captureToastOrQuickScreenshot(page, 1200);
      await report
        .recordToastFeedback(page, 'Recharge section failed state', toast, {
          defaultForNone: 'failed',
          includeMessageInTitle: true,
        })
        .catch(() => undefined);
    }
    logFlowFailure('Recharge', error);
    throw error;
  } finally {
    if (report.toastFailureRecorded || overall === 'failed') overall = 'failed';
    report.finalize(overall === 'passed' ? 'passed' : 'failed');
    if (process.env.PAUSE_AFTER_RECHARGE === '1') {
      await page.pause();
    }
  }
});
