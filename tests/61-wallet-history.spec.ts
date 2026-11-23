import { test } from '@playwright/test';
import { MyPortalLoginPage } from '../pages/myportal-login.page';
import { WalletHistoryPage } from '../pages/wallet-history.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';

test('open Wallet History section', async ({ page }) => {
  test.setTimeout(90000);

  const report = new HtmlStepReport('Wallet History');
  const loginPage = new MyPortalLoginPage(page);
  const walletHistoryPage = new WalletHistoryPage(page);
  const username = process.env.MYPORTAL_USERNAME;
  const password = process.env.MYPORTAL_PASSWORD;
  let overall: 'passed' | 'failed' | 'incomplete' = 'incomplete';

  if (!username || !password) {
    throw new Error('Missing MYPORTAL_USERNAME or MYPORTAL_PASSWORD in environment variables.');
  }

  try {
    await page.goto(process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/', {
      waitUntil: 'domcontentloaded',
    });
    await loginPage.loginIfNeeded(username, password);
    await page.waitForLoadState('domcontentloaded').catch(() => undefined);

    await walletHistoryPage.openWalletHistory();
    await report.addStepWithBuffer(
      (await walletHistoryPage.screenshotLoadedPage()) ?? null,
      page,
      'Wallet History page loaded',
      'success',
    );

    const saveDir = 'test-results/downloads/wallet-history';
    const { screenshot: receiptShot, savedPath } = await walletHistoryPage.clickReceiptAndSave(saveDir);
    await report.addStepWithBuffer(
      receiptShot ?? null,
      page,
      `Receipt downloaded — saved to ${savedPath}`,
      'success',
    );

    overall = 'passed';
  } catch (error) {
    overall = 'failed';
    logFlowFailure('Wallet History', error);
    await report.addStep(page, 'Wallet History failed state', 'failed').catch(() => undefined);
  } finally {
    report.finalize(overall);
  }
});
