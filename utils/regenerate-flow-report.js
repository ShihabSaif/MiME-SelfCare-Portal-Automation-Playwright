/**
 * Rebuild flow-report HTML from report-state.json with Service tab subsections.
 *
 * Usage:
 *   node utils/regenerate-flow-report.js
 *   node utils/regenerate-flow-report.js flow-reports/<run-id>
 */
const fs = require('node:fs');
const path = require('node:path');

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
];

const SERVICE_SUBSECTION_ORDER = [
  'Overview',
  'MiME Internet',
  'MiME Bundle',
  'MiME TV',
  'Kothon',
  'MiME Talk',
];

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusIcon(status) {
  if (status === 'success') return '✓';
  if (status === 'failed') return '✕';
  return '•';
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function inferServiceSubsection(title) {
  const t = String(title || '').trim();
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

function resolveStepSubsection(step, sectionName) {
  if (step.subsection && String(step.subsection).trim()) return String(step.subsection).trim();
  if (sectionName === 'Service') return inferServiceSubsection(step.title);
  return 'Overview';
}

function aggregateStepStatus(steps) {
  if (steps.some((s) => s.status === 'failed')) return 'failed';
  if (steps.length === 0) return 'incomplete';
  return 'passed';
}

function renderStepList(steps) {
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

function renderServiceSubsections(sectionSteps, sectionName) {
  const groups = new Map();
  for (const step of sectionSteps) {
    const key = resolveStepSubsection(step, sectionName);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(step);
  }

  const orderedNames = [
    ...SERVICE_SUBSECTION_ORDER.filter((name) => groups.has(name)),
    ...[...groups.keys()].filter((name) => !SERVICE_SUBSECTION_ORDER.includes(name)),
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

function buildFlowReportHtml(state, meta) {
  const sectionRows = ORDERED_REPORT_SECTIONS.map((sectionName) => {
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
  }).join('\n');

  const orphanSteps = state.steps.filter((s) => !ORDERED_REPORT_SECTIONS.includes(s.section));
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

const arg = process.argv[2];
const base = path.join(process.cwd(), 'flow-reports');
let runDir = arg ? path.resolve(arg) : '';
if (!runDir) {
  const pointer = path.join(base, '.current-run');
  const latest = path.join(base, 'latest.txt');
  if (fs.existsSync(pointer)) runDir = fs.readFileSync(pointer, 'utf8').trim();
  else if (fs.existsSync(latest)) runDir = fs.readFileSync(latest, 'utf8').trim();
}
if (!runDir || !fs.existsSync(runDir)) {
  console.error('No flow report run directory found.');
  process.exit(1);
}

const statePath = path.join(runDir, 'report-state.json');
if (!fs.existsSync(statePath)) {
  console.error(`Missing report-state.json in ${runDir}`);
  process.exit(1);
}

const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const runId = path.basename(runDir);
const htmlFileName = `${runId}.html`;
const htmlPath = path.join(runDir, htmlFileName);
fs.writeFileSync(htmlPath, buildFlowReportHtml(state, { reportDir: runDir, htmlFileName }), 'utf8');
console.log(`Regenerated: ${htmlPath}`);
