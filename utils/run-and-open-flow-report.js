const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const projectRoot = path.join(__dirname, '..');
const flowReportBase = path.join(projectRoot, 'flow-reports');

const defaultTestCmd = 'npx playwright test --workers=1 --headed';
const testCommand = process.argv.slice(2).join(' ').trim() || defaultTestCmd;

function openChromeFile(filePath) {
  const url = `file:///${filePath.replace(/\\/g, '/')}`;
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', 'chrome', url], {
      cwd: projectRoot,
      shell: true,
      detached: true,
      stdio: 'ignore',
    }).unref();
    return;
  }

  const chromeCandidates = ['google-chrome', 'chromium', 'chromium-browser'];
  for (const bin of chromeCandidates) {
    const child = spawn(bin, [url], { detached: true, stdio: 'ignore' });
    child.unref();
    if (child.pid) return;
  }

  spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}

function resolveFlowReportHtml() {
  const latestPath = path.join(flowReportBase, 'latest.txt');
  if (!fs.existsSync(latestPath)) return null;

  const runDir = fs.readFileSync(latestPath, 'utf8').trim();
  if (!runDir || !fs.existsSync(runDir)) return null;

  const runId = path.basename(runDir);
  const htmlPath = path.join(runDir, `${runId}.html`);
  return fs.existsSync(htmlPath) ? htmlPath : null;
}

function openFlowReport() {
  const htmlPath = resolveFlowReportHtml();
  if (!htmlPath) {
    console.log('\nNo custom flow report found under flow-reports/.');
    return;
  }

  console.log(`\nOpening flow report: ${htmlPath}`);
  openChromeFile(htmlPath);
}

try {
  const testResult = spawnSync(testCommand, {
    shell: true,
    stdio: 'inherit',
    cwd: projectRoot,
  });

  if (testResult.error) {
    console.error('Test execution failed to start:', testResult.error.message);
  }
} finally {
  openFlowReport();
}
