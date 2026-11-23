import { test, type Page } from '@playwright/test';
import { MyPortalLoginPage } from '../pages/myportal-login.page';
import { RechargeWalletSslPage } from '../pages/recharge-wallet-ssl.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';
import {
  captureToastOrQuickScreenshot,
  silentScreenshot,
  type ToastCapture,
} from '../utils/screenshot';

test('recharge wallet via SSL Commerz', async ({ page }, testInfo) => {
  test.setTimeout(180000);

  const username = process.env.MYPORTAL_USERNAME;
  const password = process.env.MYPORTAL_PASSWORD;
  const rechargeAmount = process.env.RECHARGE_SSL_AMOUNT || '12';

  if (!username || !password) {
    throw new Error('Missing MYPORTAL_USERNAME or MYPORTAL_PASSWORD in environment variables.');
  }

  const report = new HtmlStepReport('Recharge SSL');
  if (testInfo.project.name.endsWith('-only')) {
    report.reset();
  }
  const loginPage = new MyPortalLoginPage(page);
  const rechargeSslPage = new RechargeWalletSslPage(page);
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
    throw new Error(message || 'Recharge SSL failed');
  }

  try {
    await page.goto(process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/', {
      waitUntil: 'domcontentloaded',
    });
    await loginPage.loginIfNeeded(username, password);
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);

    const rechargeToast = await rechargeSslPage.openWalletsAndClickRechargeWallet();
    await recordToastStep(page, 'Recharge wallet page opened', rechargeToast, 'success');
    if (rechargeToast.status === 'failed') {
      await stopOnToastFailure(rechargeToast.message);
    }

    const { gatewayPage, toast: payToast, screenshot, formUrl } =
      await rechargeSslPage.enterAmountAndPayWithSslCommerz(rechargeAmount);

    await report.addStepWithBuffer(
      screenshot ?? payToast.screenshot ?? (await silentScreenshot(page)) ?? null,
      page,
      `Amount ${rechargeAmount} — SSL Commerz selected`,
      payToast.status === 'failed' ? 'failed' : 'success',
      { url: formUrl },
    );

    if (payToast.status === 'failed') {
      await recordToastStep(gatewayPage, 'Pay with SSL Commerz failed', payToast, 'failed');
      await stopOnToastFailure(payToast.message);
    }

    const sandboxSteps = await rechargeSslPage.runSslCommerzSandboxFlow(gatewayPage);
    for (const step of sandboxSteps) {
      await report.addStepWithBuffer(step.screenshot ?? null, step.page, step.title, 'success');
    }

    overall = 'passed';
  } catch (error) {
    overall = 'failed';
    if (!report.toastFailureRecorded) {
      const toast = await captureToastOrQuickScreenshot(page, 1200);
      await report
        .recordToastFeedback(page, 'Recharge SSL section failed state', toast, {
          defaultForNone: 'failed',
          includeMessageInTitle: true,
        })
        .catch(() => undefined);
    }
    logFlowFailure('Recharge SSL', error);
    // Do not rethrow — screenshot/report already recorded; continue the suite.
  } finally {
    if (report.toastFailureRecorded || overall === 'failed') overall = 'failed';
    report.finalize(overall === 'passed' ? 'passed' : 'failed');
    // Close leftover gateway popups so the worker can exit without hanging.
    for (const p of page.context().pages()) {
      if (p !== page && !p.isClosed()) await p.close().catch(() => undefined);
    }
    if (process.env.PAUSE_AFTER_RECHARGE_SSL === '1') {
      await page.pause();
    }
  }
});
