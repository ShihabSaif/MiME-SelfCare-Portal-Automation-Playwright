import { test } from '../fixtures/shared-browser';
import { MyPortalLoginPage } from '../pages/myportal-login.page';
import { WalletTransferPage } from '../pages/wallet-transfer.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';

test('open Wallet Transfer section', async ({ page }) => {
  test.setTimeout(90000);

  const report = new HtmlStepReport('Wallet Transfer');
  const loginPage = new MyPortalLoginPage(page);
  const walletTransferPage = new WalletTransferPage(page);
  const username = process.env.MYPORTAL_USERNAME;
  const password = process.env.MYPORTAL_PASSWORD;
  let overall: 'passed' | 'failed' | 'incomplete' = 'incomplete';

  if (!username || !password) {
    throw new Error('Missing MYPORTAL_USERNAME or MYPORTAL_PASSWORD in environment variables.');
  }

  try {
    // First shared-browser section only: enter the app once.
    await page.goto(process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/', {
      waitUntil: 'domcontentloaded',
    });
    await loginPage.loginIfNeeded(username, password);
    await page
      .locator('.main-menu, .main-menu-content')
      .filter({ hasText: /wallets|services|inventory/i })
      .first()
      .waitFor({ state: 'visible', timeout: 20000 });

    await walletTransferPage.openWalletTransfer();
    await walletTransferPage.waitForWalletTransferPageLoaded();
    await report.addStepWithBuffer(
      (await walletTransferPage.screenshot()) ?? null,
      page,
      'Wallet Transfer page loaded',
      'success',
    );

    overall = 'passed';
  } catch (error) {
    overall = 'failed';
    logFlowFailure('Wallet Transfer', error);
    await report.addStep(page, 'Wallet Transfer failed state', 'failed').catch(() => undefined);
    throw error;
  } finally {
    report.finalize(overall);
  }
});
