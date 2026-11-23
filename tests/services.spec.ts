import fs from 'node:fs';
import path from 'node:path';
import { test } from '@playwright/test';
import { MyPortalLoginPage } from '../pages/myportal-login.page';
import { ServicesPage } from '../pages/services.page';
import { logFlowFailure } from '../utils/flow-test';
import { HtmlStepReport } from '../utils/html-step-report';
import { waitForPageSettled } from '../utils/page-settle';
import { silentScreenshot } from '../utils/screenshot';

test('navigate to Services section from dashboard', async ({ page }) => {
  test.setTimeout(420000);

  const report = new HtmlStepReport('Service');
  const loginPage = new MyPortalLoginPage(page);
  const servicesPage = new ServicesPage(page);
  let overall: 'passed' | 'failed' | 'incomplete' = 'incomplete';
  const username = process.env.MYPORTAL_USERNAME;
  const password = process.env.MYPORTAL_PASSWORD;

  if (!username || !password) {
    throw new Error('Missing MYPORTAL_USERNAME or MYPORTAL_PASSWORD in environment variables.');
  }

  try {
    await page.goto(process.env.MYPORTAL_URL || 'https://mctest-myportal.mimebd.com/', {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await report.addStep(page, 'Services test landing page');

    await loginPage.loginIfNeeded(username, password);
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await report.addStep(page, 'Services test after login check');

    await servicesPage.openServices();
    await report.addStep(page, 'Services tab clicked');

    await servicesPage.expectServicesVisible();
    await report.addStep(page, 'Services section visible', 'success');

    await servicesPage.openMimeInternetTab();
    await report.addStep(page, 'MiME Internet tab active', 'success');

    await servicesPage.clickResendPasswordFirstRow();
    const confirmResend1 = await servicesPage.expectConfirmResendModalVisible();
    await report.addStep(page, 'Confirm Resend modal open (first time)', 'success');
    await servicesPage.closeModalWithHeaderCross(confirmResend1);
    await report.addStep(page, 'Confirm Resend modal closed via cross', 'success');

    await servicesPage.clickResendPasswordFirstRow();
    const confirmResend2 = await servicesPage.expectConfirmResendModalVisible();
    await report.addStep(page, 'Confirm Resend modal open (second time)', 'success');
    await servicesPage.clickConfirmResendNo(confirmResend2);
    await report.addStep(page, 'Confirm Resend modal closed via No', 'success');

    await servicesPage.clickResendPasswordFirstRow();
    const confirmResend3 = await servicesPage.expectConfirmResendModalVisible();
    await report.addStep(page, 'Confirm Resend modal open (third time)', 'success');
    await servicesPage.clickConfirmResendYes(confirmResend3);
    await servicesPage.waitForPasswordResendLoaderGone();
    await report.addStep(page, 'Password resent: loader cleared', 'success');

    await servicesPage.clickFirstRowInfoButton();
    const infoModal = await servicesPage.expectTopModalVisible();
    await report.addStep(page, 'Info modal open', 'success');
    await servicesPage.closeModalWithHeaderCross(infoModal);

    await servicesPage.clickFirstRowGraphButton();
    const graphModal = await servicesPage.expectGraphBandwidthModalVisible();
    await report.addStep(page, 'Graph bandwidth modal open', 'success');

    await servicesPage.clickDownloadInGraphModal(graphModal);
    await report.addStep(page, 'Graph modal after Download clicked', 'success');

    await servicesPage.clickUploadInGraphModal(graphModal);
    await report.addStep(page, 'Graph modal after Upload clicked', 'success');

    await servicesPage.closeModalWithHeaderCross(graphModal);
    await report.addStep(page, 'Graph bandwidth modal closed', 'success');

    const serviceTabs = ['MiME Bundle', 'MiME TV', 'Kothon', 'MiME Talk'];
    for (const serviceTab of serviceTabs) {
      await servicesPage.openCategory(serviceTab);
      await servicesPage.expectCategoryActivated(serviceTab);
      await report.addStep(page, `${serviceTab} tab clicked and verified`, 'success');

      if (serviceTab === 'Kothon') {
        await servicesPage.clickKothonBulkOnboard();
        const bulkOnboard1 = await servicesPage.expectBulkOnboardModalVisible();
        await report.addStep(page, 'Kothon: Bulk Onboard modal open (first time)', 'success');

        await servicesPage.closeModalWithHeaderCross(bulkOnboard1);
        await report.addStep(page, 'Kothon: Bulk Onboard modal closed via cross', 'success');

        await servicesPage.clickKothonBulkOnboard();
        const bulkOnboard2 = await servicesPage.expectBulkOnboardModalVisible();
        await report.addStep(page, 'Kothon: Bulk Onboard modal open (second time)', 'success');
        await report.addStep(page, 'Kothon: Download Sample ready to trigger save', 'success');

        const saveDir = path.join('test-results', 'downloads', 'kothon');
        const savedFile = await servicesPage.clickDownloadSampleAndSave(bulkOnboard2, saveDir);
        await report.addStep(page, `Kothon: sample saved to ${savedFile}`, 'success');

        await servicesPage.closeModalWithHeaderCross(bulkOnboard2);
        await report.addStep(page, 'Kothon: Bulk Onboard modal closed after download', 'success');

        const dupName = 'BulkOnboarding_Sample (1).xlsx';
        const dupPath = path.join(saveDir, dupName);
        fs.copyFileSync(savedFile, dupPath);

        await servicesPage.clickKothonBulkOnboard();
        const bulkOnboard3 = await servicesPage.expectBulkOnboardModalVisible();
        await report.addStep(page, 'Kothon: Bulk Onboard modal open (third time)', 'success');

        const browseScreenshot = await servicesPage.chooseBulkOnboardExcelViaBrowse(bulkOnboard3, dupPath);
        await report.addStepWithBuffer(
          browseScreenshot ?? null,
          page,
          `Kothon: Browse — selected ${dupName}`,
          'success',
        );

        const uploadClickScreenshot = await servicesPage.clickBulkOnboardModalUpload(bulkOnboard3);
        await report.addStepWithBuffer(
          uploadClickScreenshot ?? null,
          page,
          'Kothon: Bulk Onboard Upload button clicked',
          'success',
        );

        // Longer settle: Chrome download bar from sample file can cover the toast briefly.
        const uploadFeedback = await servicesPage.waitForBulkOnboardUploadFeedback(bulkOnboard3, {
          settleAfterMs: 3000,
        });
        await report.addStepWithBuffer(
          uploadFeedback.screenshot ?? null,
          page,
          `Kothon: Bulk Onboard Upload — ${uploadFeedback.message || uploadFeedback.status}`,
          uploadFeedback.status,
        );
        if (uploadFeedback.status === 'failed') {
          if (await bulkOnboard3.isVisible().catch(() => false)) {
            await servicesPage.closeModalWithHeaderCross(bulkOnboard3);
            await page.waitForTimeout(400);
            const closedAfterErrorScreenshot = await silentScreenshot(page);
            await report.addStepWithBuffer(
              closedAfterErrorScreenshot ?? null,
              page,
              'Kothon: Bulk Onboard modal closed after upload error',
              'success',
            );
          }
          logFlowFailure('Service', new Error(`Bulk Onboard upload: ${uploadFeedback.message}`));
          overall = 'failed';
        } else if (await bulkOnboard3.isVisible().catch(() => false)) {
          await servicesPage.closeModalWithHeaderCross(bulkOnboard3);
          await report.addStep(page, 'Kothon: Bulk Onboard modal closed after upload', 'success');
        }

        // ── Bulk Recharge Upload ─────────────────────────────────────────────
        await servicesPage.clickKothonBulkRechargeUpload();
        let bulkRechargeModal = await servicesPage.expectBulkRechargeModalVisible();
        await report.addStep(page, 'Kothon: Bulk Recharge Upload modal open', 'success');

        const rechargeSaveDir = path.join('test-results', 'downloads', 'kothon-recharge');
        const rechargeDemoFile = await servicesPage.clickDownloadDemoFileAndSave(
          bulkRechargeModal,
          rechargeSaveDir,
        );
        await report.addStep(page, `Kothon: Bulk Recharge demo saved to ${rechargeDemoFile}`, 'success');

        const rechargeBrowseShot = await servicesPage.chooseBulkOnboardExcelViaBrowse(
          bulkRechargeModal,
          rechargeDemoFile,
        );
        await report.addStepWithBuffer(
          rechargeBrowseShot ?? null,
          page,
          `Kothon: Bulk Recharge Browse — selected ${path.basename(rechargeDemoFile)}`,
          'success',
        );

        const rechargeUploadClickShot = await servicesPage.clickBulkOnboardModalUpload(bulkRechargeModal);
        await report.addStepWithBuffer(
          rechargeUploadClickShot ?? null,
          page,
          'Kothon: Bulk Recharge Upload button clicked',
          'success',
        );

        const rechargeFeedback = await servicesPage.waitForBulkOnboardUploadFeedback(bulkRechargeModal);
        await report.addStepWithBuffer(
          rechargeFeedback.screenshot ?? null,
          page,
          `Kothon: Bulk Recharge Upload — ${rechargeFeedback.message || rechargeFeedback.status}`,
          rechargeFeedback.status,
        );

        if (rechargeFeedback.status === 'failed') {
          if (await bulkRechargeModal.isVisible().catch(() => false)) {
            await servicesPage.closeModalWithHeaderCross(bulkRechargeModal).catch(() => undefined);
          }
          logFlowFailure('Service', new Error(`Bulk Recharge upload: ${rechargeFeedback.message}`));
          overall = 'failed';
        } else {
          // Matched state: Cancel closes the modal (first pass).
          await servicesPage.clickBulkRechargeModalCancel(bulkRechargeModal);
          await report.addStep(page, 'Kothon: Bulk Recharge Cancel closed matched modal', 'success');

          // Second pass: open again, re-upload same demo file.
          await servicesPage.clickKothonBulkRechargeUpload();
          bulkRechargeModal = await servicesPage.expectBulkRechargeModalVisible();
          await report.addStep(page, 'Kothon: Bulk Recharge Upload modal open (second time)', 'success');

          const rechargeBrowse2Shot = await servicesPage.chooseBulkOnboardExcelViaBrowse(
            bulkRechargeModal,
            rechargeDemoFile,
          );
          await report.addStepWithBuffer(
            rechargeBrowse2Shot ?? null,
            page,
            `Kothon: Bulk Recharge Browse (2nd) — selected ${path.basename(rechargeDemoFile)}`,
            'success',
          );

          const rechargeUpload2Shot = await servicesPage.clickBulkOnboardModalUpload(bulkRechargeModal);
          await report.addStepWithBuffer(
            rechargeUpload2Shot ?? null,
            page,
            'Kothon: Bulk Recharge Upload button clicked (second time)',
            'success',
          );

          const rechargeFeedback2 = await servicesPage.waitForBulkOnboardUploadFeedback(bulkRechargeModal);
          await report.addStepWithBuffer(
            rechargeFeedback2.screenshot ?? null,
            page,
            `Kothon: Bulk Recharge Upload (2nd) — ${rechargeFeedback2.message || rechargeFeedback2.status}`,
            rechargeFeedback2.status,
          );

          if (rechargeFeedback2.status === 'failed') {
            if (await bulkRechargeModal.isVisible().catch(() => false)) {
              await servicesPage.clickBulkRechargeModalCancel(bulkRechargeModal).catch(() => undefined);
            }
            logFlowFailure(
              'Service',
              new Error(`Bulk Recharge upload (2nd): ${rechargeFeedback2.message}`),
            );
            overall = 'failed';
          } else {
            await servicesPage.expectBulkRechargeMatchedRowCount(bulkRechargeModal, 3);
            await report.addStep(page, 'Kothon: Bulk Recharge matched table shows 3 rows', 'success');

            await servicesPage.deleteFirstBulkRechargeMatchedRow(bulkRechargeModal);
            await servicesPage.expectBulkRechargeMatchedRowCount(bulkRechargeModal, 2);
            await report.addStep(
              page,
              'Kothon: Bulk Recharge first row deleted — 2 rows remain',
              'success',
            );

            const bulkRechargeClickShot =
              await servicesPage.clickBulkRechargeModalSubmit(bulkRechargeModal);
            await report.addStepWithBuffer(
              bulkRechargeClickShot ?? null,
              page,
              'Kothon: Bulk Recharge submit clicked',
              'success',
            );

            const bulkRechargeResult =
              await servicesPage.waitForBulkRechargeSubmitFeedback(bulkRechargeModal);
            await report.addStepWithBuffer(
              bulkRechargeResult.screenshot ?? null,
              page,
              `Kothon: Bulk Recharge submit — ${bulkRechargeResult.message || bulkRechargeResult.status}`,
              bulkRechargeResult.status,
            );

            if (await bulkRechargeModal.isVisible().catch(() => false)) {
              await servicesPage
                .clickBulkRechargeModalCancel(bulkRechargeModal)
                .catch(() => servicesPage.closeModalWithHeaderCross(bulkRechargeModal))
                .catch(() => undefined);
              await page.waitForTimeout(300);
              const closedShot = await silentScreenshot(page);
              await report.addStepWithBuffer(
                closedShot ?? null,
                page,
                'Kothon: Bulk Recharge modal closed after submit',
                'success',
              );
            }

            if (bulkRechargeResult.status === 'failed') {
              logFlowFailure(
                'Service',
                new Error(`Bulk Recharge submit: ${bulkRechargeResult.message}`),
              );
              overall = 'failed';
            }
          }
        }

        // ── Kothon row Dropdown actions (first list row) ───────────────────
        await servicesPage.waitForToastsGone(2000);

        // 1) Recharge → Transfer Balance
        const rechargeMenuShot = await servicesPage.openKothonRowDropdownAndClick('Recharge');
        await report.addStepWithBuffer(
          rechargeMenuShot ?? null,
          page,
          'Kothon: row Dropdown options open (before Recharge)',
          'success',
        );
        let transferModal = await servicesPage.expectModalByTitle(/transfer balance/i);
        await report.addStep(page, 'Kothon: Transfer Balance modal open (1st)', 'success');

        await servicesPage.clickModalCancel(transferModal);
        await report.addStep(page, 'Kothon: Transfer Balance Cancel closed modal', 'success');

        await servicesPage.openKothonRowDropdownAndClick('Recharge');
        transferModal = await servicesPage.expectModalByTitle(/transfer balance/i);
        await report.addStep(page, 'Kothon: Transfer Balance modal open (2nd)', 'success');

        await servicesPage.fillModalAmount(transferModal, '-1');
        await servicesPage.clickModalSubmit(transferModal);
        await servicesPage.expectModalStillOpen(transferModal);
        const rechargeValMinus1 = await servicesPage.expectAmountValidationVisible(transferModal);
        await report.addStep(
          page,
          `Kothon: Transfer Balance amount -1 validation — ${rechargeValMinus1 || 'shown'}`,
          'success',
        );

        await servicesPage.fillModalAmount(transferModal, '0');
        await servicesPage.clickModalSubmit(transferModal);
        await servicesPage.expectModalStillOpen(transferModal);
        const rechargeValZero = await servicesPage.expectAmountValidationVisible(transferModal);
        await report.addStep(
          page,
          `Kothon: Transfer Balance amount 0 validation — ${rechargeValZero || 'shown'}`,
          'success',
        );

        await servicesPage.waitForToastsGone(1500);
        await servicesPage.fillModalAmount(transferModal, '10');
        await servicesPage.clickModalSubmit(transferModal);
        const rechargeSubmit = await servicesPage.waitForBulkOnboardUploadFeedback(transferModal);
        await report.addStepWithBuffer(
          rechargeSubmit.screenshot ?? null,
          page,
          `Kothon: Transfer Balance submit 10 — ${rechargeSubmit.message || rechargeSubmit.status}`,
          rechargeSubmit.status,
        );
        if (rechargeSubmit.status === 'failed') {
          logFlowFailure('Service', new Error(`Transfer Balance: ${rechargeSubmit.message}`));
          overall = 'failed';
        }
        await servicesPage.ensureModalClosed(transferModal);
        await report.addStep(page, 'Kothon: Transfer Balance modal closed', 'success');

        // 2) Balance — refreshes row balance (no modal)
        const balanceMenuShot = await servicesPage.openKothonRowDropdownAndClick('Balance');
        await report.addStepWithBuffer(
          balanceMenuShot ?? null,
          page,
          'Kothon: row Dropdown options open (before Balance)',
          'success',
        );
        await waitForPageSettled(page, { settleMs: 250, timeoutMs: 4000, contentTimeoutMs: 1500 });
        await report.addStep(page, 'Kothon: Balance option clicked — list refreshed', 'success');

        // 3) Set Limit — same amount validation flow as Recharge
        const setLimitMenuShot = await servicesPage.openKothonRowDropdownAndClick('Set Limit');
        await report.addStepWithBuffer(
          setLimitMenuShot ?? null,
          page,
          'Kothon: row Dropdown options open (before Set Limit)',
          'success',
        );
        let setLimitModal = await servicesPage.expectModalByTitle(/set limit/i);
        await report.addStep(page, 'Kothon: Set Limit modal open (1st)', 'success');

        await servicesPage.clickModalCancel(setLimitModal);
        await report.addStep(page, 'Kothon: Set Limit Cancel closed modal', 'success');

        await servicesPage.openKothonRowDropdownAndClick('Set Limit');
        setLimitModal = await servicesPage.expectModalByTitle(/set limit/i);
        await report.addStep(page, 'Kothon: Set Limit modal open (2nd)', 'success');

        await servicesPage.fillModalAmount(setLimitModal, '-1');
        await servicesPage.clickModalSubmit(setLimitModal);
        await servicesPage.expectModalStillOpen(setLimitModal);
        const limitValMinus1 = await servicesPage.expectAmountValidationVisible(setLimitModal);
        await report.addStep(
          page,
          `Kothon: Set Limit amount -1 validation — ${limitValMinus1 || 'shown'}`,
          'success',
        );

        await servicesPage.fillModalAmount(setLimitModal, '0');
        await servicesPage.clickModalSubmit(setLimitModal);
        await servicesPage.expectModalStillOpen(setLimitModal);
        const limitValZero = await servicesPage.expectAmountValidationVisible(setLimitModal);
        await report.addStep(
          page,
          `Kothon: Set Limit amount 0 validation — ${limitValZero || 'shown'}`,
          'success',
        );

        await servicesPage.waitForToastsGone(1500);
        await servicesPage.fillModalAmount(setLimitModal, '10');
        await servicesPage.clickModalSubmit(setLimitModal);
        const limitSubmit = await servicesPage.waitForBulkOnboardUploadFeedback(setLimitModal);
        await report.addStepWithBuffer(
          limitSubmit.screenshot ?? null,
          page,
          `Kothon: Set Limit submit 10 — ${limitSubmit.message || limitSubmit.status}`,
          limitSubmit.status,
        );
        if (limitSubmit.status === 'failed') {
          logFlowFailure('Service', new Error(`Set Limit: ${limitSubmit.message}`));
          overall = 'failed';
        }
        await servicesPage.ensureModalClosed(setLimitModal);
        await report.addStep(page, 'Kothon: Set Limit modal closed', 'success');

        // 4) Limit Set History
        const historyMenuShot = await servicesPage.openKothonRowDropdownAndClick('Limit Set History');
        await report.addStepWithBuffer(
          historyMenuShot ?? null,
          page,
          'Kothon: row Dropdown options open (before Limit Set History)',
          'success',
        );
        const historyModal = await servicesPage.expectModalByTitle(/limit set history/i);
        await report.addStep(page, 'Kothon: Limit Set History modal open', 'success');
        await servicesPage.ensureModalClosed(historyModal);
        await report.addStep(page, 'Kothon: Limit Set History modal closed', 'success');

        // 5) Transction (app spelling)
        const txnMenuShot = await servicesPage.openKothonRowDropdownAndClick('Transction');
        await report.addStepWithBuffer(
          txnMenuShot ?? null,
          page,
          'Kothon: row Dropdown options open (before Transction)',
          'success',
        );
        const txnModal = await servicesPage.expectModalByTitle(/transction|transaction/i);
        await report.addStep(page, 'Kothon: Transction modal open', 'success');
        await servicesPage.ensureModalClosed(txnModal);
        await report.addStep(page, 'Kothon: Transction modal closed', 'success');

        // 6) Call History
        const callMenuShot = await servicesPage.openKothonRowDropdownAndClick('Call History');
        await report.addStepWithBuffer(
          callMenuShot ?? null,
          page,
          'Kothon: row Dropdown options open (before Call History)',
          'success',
        );
        const callModal = await servicesPage.expectModalByTitle(/call history/i);
        await report.addStep(page, 'Kothon: Call History modal open', 'success');
        await servicesPage.ensureModalClosed(callModal);
        await report.addStep(page, 'Kothon: Call History modal closed', 'success');
      }
    }

    if (overall !== 'failed') overall = 'passed';
  } catch (error) {
    overall = 'failed';
    logFlowFailure('Service', error);
    await report.addStep(page, 'Services section failed state', 'failed').catch(() => undefined);
  } finally {
    report.finalize(overall);
  }
});
