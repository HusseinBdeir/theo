'use strict';

// Runs scripts/delivery_outbox_browser_check.cjs alone on the suite's own harness (its mock host, its browser, its
// final sweep for console errors, exceptions and outbound requests), without the suite's other checks: a copy of
// verify_theo_pwa.cjs with the checks written inside it cut out and the check files left out. The copy is removed
// afterwards. Needs what the suite needs (a theo-hub checkout beside this one or THEO_HUB_ROOT, Chrome or Edge).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const suitePath = path.join(__dirname, 'verify_theo_pwa.cjs');
const copyPath = path.join(__dirname, '_delivery_outbox_tmp.cjs');
const suite = fs.readFileSync(suitePath, 'utf8');
const from = suite.indexOf('    // Adversarial Check #1:');
const to = suite.indexOf('    // Write no new check above this line');
const runnerEnd = '{ consoleErrors, pageExceptions, leakedExternalUrls }\n    );';
const callAt = suite.replace(/\r\n/g, '\n').indexOf(runnerEnd);
if (from < 0 || to < from || callAt < 0) {
  console.error('[FAIL] verify_theo_pwa.cjs no longer has the marks this runner cuts at; update run_delivery_outbox_browser_check.cjs');
  process.exit(1);
}
const copy = (suite.slice(0, from) + suite.slice(to))
  .replace(/\r\n/g, '\n')
  .replace('      CHECK_FILES,\n      {\n        assert,', '      [],\n      {\n        assert,')
  .replace(runnerEnd, runnerEnd + `
    await require('./delivery_outbox_browser_check.cjs').run({
      assert, cdp, sessionId, evalJs, srv, baseUrl, repoRoot: REPO_ROOT, sleep: (ms) => new Promise((r) => setTimeout(r, ms))
    });`);
if (!copy.includes("require('./delivery_outbox_browser_check.cjs')") || copy.includes('      CHECK_FILES,\n      {')) {
  console.error('[FAIL] could not place the check in the copy of verify_theo_pwa.cjs');
  process.exit(1);
}
fs.writeFileSync(copyPath, copy);
let status = 1;
try {
  const run = spawnSync(process.execPath, [copyPath, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
  status = run.status === null ? 1 : run.status;
} finally {
  try { fs.unlinkSync(copyPath); } catch {}
}
process.exit(status);
