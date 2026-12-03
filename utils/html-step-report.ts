import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { logFlowFailure } from './flow-test';
import { waitForPageSettled } from './page-settle';
import { anyToastVisible, silentScreenshot, waitForToastsGone, type ToastCapture } from './screenshot';
import { toastStepTitle, toastToStepStatus, type ToastStepInput } from './toast-outcome';

export type StepStatus = 'success' | 'failed' | 'neutral';

export interface ReportStep {
  section: string;
  /** Optional tab/group under a section (e.g. Service → Kothon). */
  subsection?: string;
  title: string;
  imageFile: string;
  status: StepStatus;
  timestampIso: string;
  url: string;
}

/** Preferred order of Service tab subsections in the HTML report. */
const SERVICE_SUBSECTION_ORDER = [
  'Overview',
  'MiME Internet',
  'MiME Bundle',
  'MiME TV',
  'Kothon',
  'MiME Talk',
] as const;

/** Outside Playwright's outputDir — Playwright wipes test-results/ each run. */
export const DEFAULT_FLOW_REPORT_BASE = path.join(process.cwd(), 'flow-reports');

const CURRENT_RUN_POINTER = '.current-run';

const ORDERED_REPORT_SECTIONS = [
  'Login',
  'Service',
  'Recharge',
  'Recharge SSL',
  'Wallet Transfer',
  'Wallet History',
  'Inventory',
  'Complains',
  'My Profile',
  'My Profile V2',
] as const;

/** e.g. 2026-05-18_06-34-22-712-PM */
export function formatTimestampForFilename(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const hours24 = date.getHours();
  const ampm = hours24 >= 12 ? 'PM' : 'AM';
  let hours12 = hours24 % 12;
  if (hours12 === 0) hours12 = 12;
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(hours12)}-${p(date.getMinutes())}-${p(date.getSeconds())}-${p(date.getMilliseconds())}-${ampm}`;
}

function reportRoot(baseDir: string): string {
  return baseDir;
}

function currentRunPointerPath(baseDir: string): string {
  return path.join(reportRoot(baseDir), CURRENT_RUN_POINTER);
}

function writeCurrentRunPointer(baseDir: string, runDir: string): void {
  const root = reportRoot(baseDir);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(currentRunPointerPath(baseDir), runDir, 'utf8');
  fs.writeFileSync(path.join(root, 'latest.txt'), runDir, 'utf8');
}

/** Starts a new dated run folder; previous run folders are never deleted. */
export function startNewFlowReportRun(baseDir = DEFAULT_FLOW_REPORT_BASE): string {
  const runId = formatTimestampForFilename();
  const runDir = path.join(reportRoot(baseDir), runId);
  fs.mkdirSync(runDir, { recursive: true });
  writeCurrentRunPointer(baseDir, runDir);
  return runDir;
}

/** Resolves the active run directory for this suite execution. */
export function resolveFlowReportRunDir(baseDir = DEFAULT_FLOW_REPORT_BASE): string {
  const pointer = currentRunPointerPath(baseDir);
  if (fs.existsSync(pointer)) {
    const runDir = fs.readFileSync(pointer, 'utf8').trim();
    if (runDir && fs.existsSync(runDir)) return runDir;
  }
  return startNewFlowReportRun(baseDir);
}

export function getCurrentFlowReportPaths(baseDir = DEFAULT_FLOW_REPORT_BASE): {
  runDir: string;
  statePath: string;
  htmlPath: string;
} | null {
  const pointer = currentRunPointerPath(baseDir);
  if (!fs.existsSync(pointer)) return null;
  const runDir = fs.readFileSync(pointer, 'utf8').trim();
  if (!runDir || !fs.existsSync(runDir)) return null;
  const runId = path.basename(runDir);
  return {
    runDir,
    statePath: path.join(runDir, 'report-state.json'),
    htmlPath: path.join(runDir, `${runId}.html`),
  };
}

export class HtmlStepReport {
  private reportDir: string;
  private htmlFileName: string;
  private stateFilePath: string;
  private readonly sectionName: string;
  private readonly baseDir: string;
  private stepIndex = 0;
  private finalized = false;
  private currentSubsection: string | undefined;
  toastFailureRecorded = false;

  constructor(sectionName: string, baseDir = DEFAULT_FLOW_REPORT_BASE) {
    this.baseDir = baseDir;
    this.sectionName = sectionName;
    this.bindRunDirectory(resolveFlowReportRunDir(baseDir));
    this.ensureState();
  }

  /**
   * Group following steps under a named subsection (e.g. tab name).
   * Pass `undefined` / omit to clear (steps go to Overview when rendering Service).
   */
  setSubsection(subsection?: string): void {
    const trimmed = subsection?.trim();
    this.currentSubsection = trimmed || undefined;
  }

  get htmlPath(): string {
    return path.join(this.reportDir, this.htmlFileName);
  }

  /** Begin a fresh dated report run (call from login / first section). */
  reset(): void {
    this.stepIndex = 0;
    this.finalized = false;
    this.bindRunDirectory(startNewFlowReportRun(this.baseDir));
    const initial: ReportState = {
      generatedAtIso: new Date().toISOString(),
      sections: {},
      steps: [],
      overall: 'incomplete',
    };
    this.writeState(initial);
  }

  async addStep(page: Page, title: string, status: StepStatus = 'success'): Promise<void> {
    await this.addStepWithBuffer(null, page, title, status);
  }

  /** Step status + screenshot from success/error toaster (pass `defaultForNone` when no toast). */
  async recordToastFeedback(
    page: Page,
    title: string,
    feedback: ToastStepInput | ToastCapture,
    options?: { defaultForNone?: StepStatus; includeMessageInTitle?: boolean },
  ): Promise<void> {
    const stepStatus = toastToStepStatus(feedback.status, options?.defaultForNone ?? 'neutral');
    const stepTitle = toastStepTitle(title, feedback.message, options?.includeMessageInTitle !== false);
    await this.addStepWithBuffer(feedback.screenshot ?? null, page, stepTitle, stepStatus);

    if (feedback.status === 'failed') {
      this.toastFailureRecorded = true;
      logFlowFailure(this.sectionName, new Error(feedback.message?.trim() || title));
    }

    if (feedback.status === 'success' || feedback.status === 'failed') {
      await waitForToastsGone(page, 1_500);
    }
  }

  /**
   * Like `addStep` but writes a pre-captured screenshot buffer instead of
   * taking a new live screenshot. Pass `null` to fall back to a live capture.
   */
  async addStepWithBuffer(
    screenshotBuffer: Buffer | null,
    page: Page,
    title: string,
    status: StepStatus = 'success',
    options?: { url?: string },
  ): Promise<void> {
    const state = this.readState();
    this.stepIndex = state.steps.length + 1;
    const imageFile = `step-${String(this.stepIndex).padStart(2, '0')}.png`;
    const imagePath = path.join(this.reportDir, imageFile);
    if (screenshotBuffer) {
      fs.writeFileSync(imagePath, screenshotBuffer);
    } else {
      // Short settle only — callers already waited for page/modal readiness.
      await waitForPageSettled(page, { settleMs: 150, timeoutMs: 4000, contentTimeoutMs: 1200 });
      const buf = await silentScreenshot(page);
      if (buf) fs.writeFileSync(imagePath, buf);
    }
    state.steps.push({
      section: this.sectionName,
      ...(this.currentSubsection ? { subsection: this.currentSubsection } : {}),
      title,
      imageFile,
      status,
      timestampIso: new Date().toISOString(),
      url: options?.url ?? page.url(),
    });
    this.writeState(state);
  }

  finalize(overall: 'passed' | 'failed' | 'incomplete'): void {
    if (this.finalized) return;
    this.finalized = true;

    const state = this.readState();
    state.sections[this.sectionName] = this.toastFailureRecorded ? 'failed' : overall;
    state.overall = this.computeOverall(state.sections);
    this.writeState(state, { log: true });
  }

  private writeHtmlReport(state: ReportState): void {
    const htmlPath = path.join(this.reportDir, this.htmlFileName);
    fs.writeFileSync(
      htmlPath,
      buildFlowReportHtml(state, { reportDir: this.reportDir, htmlFileName: this.htmlFileName }),
      'utf8',
    );
  }

  private bindRunDirectory(runDir: string): void {
    this.reportDir = runDir;
    const runId = path.basename(runDir);
    this.htmlFileName = `${runId}.html`;
    this.stateFilePath = path.join(runDir, 'report-state.json');
    fs.mkdirSync(runDir, { recursive: true });
  }

  private ensureState(): void {
    if (fs.existsSync(this.stateFilePath)) return;
    const initial: ReportState = {
      generatedAtIso: new Date().toISOString(),
      sections: {},
      steps: [],
      overall: 'incomplete',
    };
    this.writeState(initial);
  }

  private readState(): ReportState {
    this.ensureState();
    const raw = fs.readFileSync(this.stateFilePath, 'utf8');
    return JSON.parse(raw) as ReportState;
  }

  private writeState(state: ReportState, options?: { log?: boolean }): void {
    fs.mkdirSync(this.reportDir, { recursive: true });
    fs.writeFileSync(this.stateFilePath, JSON.stringify(state, null, 2), 'utf8');
    this.writeHtmlReport(state);
    if (options?.log) {
      console.log(`\nCustom HTML report written: ${path.join(this.reportDir, this.htmlFileName)}`);
    }
  }

  private computeOverall(sections: Record<string, 'passed' | 'failed' | 'incomplete'>): 'passed' | 'failed' | 'incomplete' {
    const values = Object.values(sections);
    if (values.includes('failed')) return 'failed';
    if (values.includes('incomplete')) return 'incomplete';
    return values.length > 0 ? 'passed' : 'incomplete';
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusIcon(status: StepStatus): string {
  if (status === 'success') return '✓';
  if (status === 'failed') return '✕';
  return '•';
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Infer Service tab group from step title when `subsection` was not stored. */
export function inferServiceSubsection(title: string): string {
  const t = title.trim();
  if (/^kothon\s*:/i.test(t) || /^kothon\b.*tab clicked/i.test(t)) return 'Kothon';
  if (/^mime\s*talk\s*:/i.test(t) || /^mime\s*talk\b.*tab clicked/i.test(t)) return 'MiME Talk';
  if (/mime\s*bundle/i.test(t)) return 'MiME Bundle';
  if (/mime\s*tv/i.test(t)) return 'MiME TV';
  if (
    /mime\s*internet/i.test(t) ||
    /confirm resend/i.test(t) ||
    /password resent/i.test(t) ||
    /^info modal\b/i.test(t) ||
    /graph (bandwidth|modal)/i.test(t)
  ) {
    return 'MiME Internet';
  }
  return 'Overview';
}

function resolveStepSubsection(step: ReportStep, sectionName: string): string {
  if (step.subsection?.trim()) return step.subsection.trim();
  if (sectionName === 'Service') return inferServiceSubsection(step.title);
  return 'Overview';
}

function aggregateStepStatus(steps: ReportStep[]): 'passed' | 'failed' | 'incomplete' {
  if (steps.some((s) => s.status === 'failed')) return 'failed';
  if (steps.length === 0) return 'incomplete';
  return 'passed';
}

function renderStepList(steps: ReportStep[]): string {
  return steps
    .map(
      (s, i) => `
    <section class="step">
      <details>
        <summary>
          <span class="status-icon status-icon-${s.status}">${statusIcon(s.status)}</span>
          <span class="summary-title">${i + 1}. ${escapeHtml(s.title)}</span>
          <span class="badge badge-${s.status}">${s.status}</span>
        </summary>
        <div class="details-body">
          <p class="step-meta"><strong>Time:</strong> ${escapeHtml(s.timestampIso)}</p>
          <p class="step-meta"><strong>URL:</strong> <code>${escapeHtml(s.url || '(unknown)')}</code></p>
          <a href="${escapeHtml(s.imageFile)}" target="_blank" rel="noopener noreferrer">
            <img src="${escapeHtml(s.imageFile)}" alt="${escapeHtml(s.title)}" loading="lazy" />
          </a>
        </div>
      </details>
    </section>`,
    )
    .join('\n');
}

function renderServiceSubsections(sectionSteps: ReportStep[], sectionName: string): string {
  const groups = new Map<string, ReportStep[]>();
  for (const step of sectionSteps) {
    const key = resolveStepSubsection(step, sectionName);
    const list = groups.get(key);
    if (list) list.push(step);
    else groups.set(key, [step]);
  }

  const orderedNames = [
    ...SERVICE_SUBSECTION_ORDER.filter((name) => groups.has(name)),
    ...[...groups.keys()].filter(
      (name) => !(SERVICE_SUBSECTION_ORDER as readonly string[]).includes(name),
    ),
  ];

  if (orderedNames.length <= 1 && orderedNames[0] === 'Overview') {
    return renderStepList(sectionSteps);
  }

  const nav = `
    <nav class="subsection-nav" aria-label="Service tabs">
      ${orderedNames
        .map((name) => {
          const status = aggregateStepStatus(groups.get(name) || []);
          return `<a href="#${slugify(sectionName)}-${slugify(name)}">${escapeHtml(name)} <span class="overall overall-${status} overall-sm">${status}</span></a>`;
        })
        .join('\n      ')}
    </nav>`;

  const blocks = orderedNames
    .map((name) => {
      const steps = groups.get(name) || [];
      const status = aggregateStepStatus(steps);
      return `
    <div class="subsection-block" id="${slugify(sectionName)}-${slugify(name)}">
      <h3 class="subsection-title">${escapeHtml(name)} <span class="overall overall-${status} overall-sm">${status}</span></h3>
      ${renderStepList(steps)}
    </div>`;
    })
    .join('\n');

  return `${nav}\n${blocks}`;
}

function buildFlowReportHtml(
  state: ReportState,
  meta: { reportDir: string; htmlFileName: string },
): string {
  const orderedSections = ORDERED_REPORT_SECTIONS;

  const sectionRows = orderedSections
    .map((sectionName) => {
      const sectionSteps = state.steps.filter((s) => s.section === sectionName);
      if (sectionSteps.length === 0) return '';
      const sectionStatus = state.sections[sectionName] || 'incomplete';
      const body =
        sectionName === 'Service'
          ? renderServiceSubsections(sectionSteps, sectionName)
          : renderStepList(sectionSteps);
      return `
  <section class="section-block" id="section-${slugify(sectionName)}">
    <h2>${escapeHtml(sectionName)} <span class="overall overall-${sectionStatus}">${sectionStatus}</span></h2>
    ${body}
  </section>`;
    })
    .join('\n');

  const orphanSteps = state.steps.filter(
    (s) => !(ORDERED_REPORT_SECTIONS as readonly string[]).includes(s.section),
  );
  const orphanRows = orphanSteps.length > 0 ? renderStepList(orphanSteps) : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Flow report — ${escapeHtml(meta.htmlFileName)}</title>
  <style>
    :root { font-family: system-ui, sans-serif; color: #111; }
    body { max-width: 960px; margin: 0 auto; padding: 1.5rem; background: #f6f7f9; }
    h1 { font-size: 1.35rem; }
    h2 { scroll-margin-top: 1rem; }
    h3.subsection-title { font-size: 1.05rem; margin: 1.25rem 0 0.65rem; scroll-margin-top: 1rem; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .meta { color: #555; font-size: 0.9rem; margin-bottom: 1.5rem; }
    .overall { display: inline-block; padding: 0.35rem 0.75rem; border-radius: 6px; font-weight: 600; margin-bottom: 1rem; }
    .overall-passed { background: #d1fae5; color: #065f46; }
    .overall-failed { background: #fee2e2; color: #991b1b; }
    .overall-incomplete { background: #fef3c7; color: #92400e; }
    .overall-sm { font-size: 0.75rem; padding: 0.2rem 0.5rem; margin: 0; }
    .subsection-nav { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0 0 1rem; padding: 0.75rem; background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgb(0 0 0 / 0.08); }
    .subsection-nav a { display: inline-flex; align-items: center; gap: 0.35rem; text-decoration: none; color: #1f2937; background: #f3f4f6; border: 1px solid #e5e7eb; border-radius: 999px; padding: 0.3rem 0.7rem; font-size: 0.85rem; font-weight: 600; }
    .subsection-nav a:hover { background: #e5e7eb; }
    .subsection-block { margin-bottom: 0.5rem; padding-bottom: 0.25rem; border-bottom: 1px dashed #e5e7eb; }
    .subsection-block:last-child { border-bottom: none; }
    .step { background: #fff; border-radius: 8px; margin-bottom: 1rem; box-shadow: 0 1px 3px rgb(0 0 0 / 0.08); overflow: hidden; }
    details { padding: 0.85rem 1rem; }
    details[open] { background: #fff; }
    summary { cursor: pointer; display: flex; align-items: center; gap: 0.6rem; list-style: none; }
    summary::-webkit-details-marker { display: none; }
    .summary-title { font-size: 1rem; font-weight: 600; flex: 1; }
    .status-icon { width: 1.35rem; height: 1.35rem; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: 0.85rem; }
    .status-icon-success { background: #d1fae5; color: #065f46; }
    .status-icon-failed { background: #fee2e2; color: #991b1b; }
    .status-icon-neutral { background: #e5e7eb; color: #374151; }
    .badge { display: inline-block; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; margin: 0; padding: 0.2rem 0.5rem; border-radius: 4px; }
    .badge-success { background: #d1fae5; color: #065f46; }
    .badge-failed { background: #fee2e2; color: #991b1b; }
    .badge-neutral { background: #e5e7eb; color: #374151; }
    .details-body { margin-top: 0.8rem; border-top: 1px solid #e5e7eb; padding-top: 0.8rem; }
    .step-meta { margin: 0.2rem 0; font-size: 0.9rem; color: #374151; }
    .details-body img { max-width: 100%; height: auto; border: 1px solid #e5e7eb; border-radius: 6px; margin-top: 0.6rem; }
  </style>
</head>
<body>
  <h1>Automation flow report</h1>
  <p class="meta">Generated: ${escapeHtml(state.generatedAtIso)}<br />Folder: <code>${escapeHtml(meta.reportDir)}</code></p>
  <p><span class="overall overall-${state.overall}">Overall: ${state.overall}</span></p>
  ${sectionRows || '<p>No steps recorded.</p>'}
  ${orphanRows ? `<h2>Other</h2>${orphanRows}` : ''}
</body>
</html>`;
}

/** Rebuild HTML for an existing run directory from its report-state.json. */
export function regenerateFlowReportHtml(runDir: string): string {
  const statePath = path.join(runDir, 'report-state.json');
  if (!fs.existsSync(statePath)) {
    throw new Error(`Missing report-state.json in ${runDir}`);
  }
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8')) as ReportState;
  const runId = path.basename(runDir);
  const htmlFileName = `${runId}.html`;
  const htmlPath = path.join(runDir, htmlFileName);
  fs.writeFileSync(htmlPath, buildFlowReportHtml(state, { reportDir: runDir, htmlFileName }), 'utf8');
  return htmlPath;
}

interface ReportState {
  generatedAtIso: string;
  sections: Record<string, 'passed' | 'failed' | 'incomplete'>;
  steps: ReportStep[];
  overall: 'passed' | 'failed' | 'incomplete';
}
