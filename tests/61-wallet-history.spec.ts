import { test } from '../fixtures/shared-browser';
import { WalletHistoryPage } from '../pages/wallet-history.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';

test('open Wallet History section', async ({ page }) => {
  test.setTimeout(90000);

  const report = new HtmlStepReport('Wallet History');
  const walletHistoryPage = new WalletHistoryPage(page);
  let overall: 'passed' | 'failed' | 'incomplete' = 'incomplete';

  try {
    // Continue from current page (e.g. Wallet Transfer) — no dashboard reset.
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
