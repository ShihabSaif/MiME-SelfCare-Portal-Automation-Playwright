import { chromium } from '@playwright/test';
import dotenv from 'dotenv';
dotenv.config();

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ acceptDownloads: true });
const page = await context.newPage();
await page.goto(process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/', {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(1200);
const user = process.env.MYPORTAL_USERNAME;
const pass = (process.env.MYPORTAL_PASSWORD || '').replace(/^"|"$/g, '');
if (await page.locator('input[type="password"]').first().isVisible().catch(() => false)) {
  await page.getByPlaceholder(/username/i).fill(user);
  await page.locator('input[type="password"]').fill(pass);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(2000);
}
await page.locator('a:has(.menu-title:text("Services")), a[href*="admin-dashboard"]').first().click();
await page.waitForTimeout(2000);

await page.getByRole('tab', { name: /^MiME Talk$/i }).click({ force: true });
await page.waitForTimeout(3500);

// dump tab pane structure
const info = await page.evaluate(() => {
  const section = document.querySelector('section#dashboard-ecommerce');
  if (!section) return { err: 'no section' };
  const panes = [...section.querySelectorAll('.tab-pane, [role="tabpanel"]')].map((p) => ({
    id: p.id,
    cls: p.className,
    hidden: p.hidden || p.getAttribute('aria-hidden'),
    display: getComputedStyle(p).display,
    visibility: getComputedStyle(p).visibility,
    btnSample: [...p.querySelectorAll('button')]
      .map((b) => b.innerText.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 8),
    checkboxCount: p.querySelectorAll('table tbody tr input[type="checkbox"]').length,
  }));
  return { panes };
});
console.log(JSON.stringify(info, null, 2));

// Find visible pane with Search CDRs
const talkPane = page
  .locator('section#dashboard-ecommerce .tab-pane, section#dashboard-ecommerce [role="tabpanel"]')
  .filter({ has: page.getByRole('button', { name: /search cdrs?/i }) })
  .first();
console.log('talkPane visible', await talkPane.isVisible().catch(() => false));
console.log(
  'talk btns',
  await talkPane
    .locator('> * button, button')
    .evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 12)),
);

const rows = talkPane.locator('table tbody tr').filter({ has: page.locator('input[type="checkbox"]') });
console.log('rows', await rows.count());
if ((await rows.count()) > 0) {
  await rows.first().locator('input[type="checkbox"]').check({ force: true });
  console.log('checked', await rows.first().locator('input[type="checkbox"]').isChecked());
}

const bulk = talkPane.getByRole('button', { name: /^bulk recharge$/i }).first();
await bulk.click();
await page.waitForTimeout(2000);
console.log(
  'toast',
  ((await page.locator('#b-toaster-top-right .toast').innerText().catch(() => '')) || '').replace(/\s+/g, ' '),
);
const modal = page.locator('.modal.show').first();
if (await modal.isVisible().catch(() => false)) {
  console.log(
    'modal',
    ((await modal.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 700),
  );
  console.log(
    'modal btns',
    await modal
      .locator('button')
      .evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)),
  );
}

// close toast
await page.locator('#b-toaster-top-right .toast .close').first().click().catch(() => undefined);
await page.waitForTimeout(400);
if (await modal.isVisible().catch(() => false)) {
  await modal.locator('button:has-text("Cancel"), header button.close').first().click().catch(() => undefined);
  await page.waitForTimeout(400);
}

await talkPane.getByRole('button', { name: /download summary excel/i }).first().click();
await page.waitForTimeout(1500);
const summary = page.locator('#downloadSummaryModal');
console.log('summary', await summary.isVisible().catch(() => false));
if (await summary.isVisible().catch(() => false)) {
  console.log(
    'summary text',
    ((await summary.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 700),
  );
  console.log(
    'summary btns',
    await summary
      .locator('button')
      .evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)),
  );
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
    summary.getByRole('button', { name: /download excel/i }).click(),
  ]);
  console.log('download', download?.suggestedFilename?.());
  await page.waitForTimeout(1000);
  console.log(
    'toast',
    ((await page.locator('#b-toaster-top-right .toast').innerText().catch(() => '')) || '').replace(/\s+/g, ' '),
  );
}

await browser.close();
