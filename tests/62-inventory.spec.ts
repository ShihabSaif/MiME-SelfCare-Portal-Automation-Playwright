import { test } from '../fixtures/shared-browser';
import { InventoryPage } from '../pages/inventory.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';

test('open Inventory section', async ({ page }) => {
  test.setTimeout(90000);

  const report = new HtmlStepReport('Inventory');
  const inventoryPage = new InventoryPage(page);
  let overall: 'passed' | 'failed' | 'incomplete' = 'incomplete';

  try {
    // Continue from current page — no dashboard reset.
    await inventoryPage.openInventory();
    await report.addStep(page, 'Inventory tab clicked');
    await inventoryPage.expectInventoryVisible();
    overall = 'passed';
  } catch (error) {
    overall = 'failed';
    logFlowFailure('Inventory', error);
    await report.addStep(page, 'Inventory failed state', 'failed').catch(() => undefined);
  } finally {
    report.finalize(overall);
  }
});
