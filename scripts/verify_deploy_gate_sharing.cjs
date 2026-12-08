'use strict';

/**
 * Verifies shared _browser_slot and headless Chromium CDP reuse across deploy_cf.mjs gates:
 *   1. _gate_browser.cjs opens 1 seat + 1 browser, isolates BrowserContexts on the same origin,
 *      unregisters listeners, and cleans up temp profile + seat files on close.
 *   2. deploy_cf.mjs --dry --skip-vscode-parity --skip-experience-gate skips slot/browser completely.
 *   3. deploy_cf.mjs --dry fails fast on missing hub.html before waiting on the browser slot.
 *   4. deploy_cf.mjs --dry with both headless gates active acquires 1 theo-deploy-gates seat,
 *      runs both parity + experience gates without peer preemption in between, leaks 0 seats,
 *      and records the pass (scripts/_gate_pass_cache.cjs, in a temp THEO_DEPLOY_GATE_PASS_DIR).
 *   5. deploy_cf.mjs --dry --redeploy on those same inputs skips both browser gates while the seat is held, says so,
 *      and takes no seat.
 *   6. Without --redeploy, with --force-browser-gates, with one sidebar file changed (THEO_HUB_ROOT, as a bundle
 *      release sets it), under THEO_EXPERIENCE_BASELINE_ROOT / THEO_SHARED_CDP_WS / a skipped gate, or with a broken
 *      pass helper, the deploy queues for the browser seat instead, and says why before it waits.
 *   7. A failing parity gate (a broken sidebar) forgets the pass its inputs had, records nothing, and a --redeploy of
 *      those inputs runs the gates again.
 * Tests 4 and 8 run both gates in full; only the experience gate's render-200 timing trip (peer load) is retried.
 *   8. PWA and sidebar edits made while the deploy waits for the seat are never recorded as passed (inputs keyed again
 *      from what the gates served, after they ran).
 */

const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('path');
const { pathToFileURL } = require('node:url');

const {
  closeHttpServer,
  openGateBrowserSession,
  openIsolatedPageTarget
} = require('./_gate_browser.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');

function resolveBrowserSlotPath() {
  const candidates = [
    process.env.ISABI_APP_SRC ? path.join(process.env.ISABI_APP_SRC, 'build', '_browser_slot.mjs') : '',
    path.join(__dirname, '..', '..', 'isabi-app', 'build', '_browser_slot.mjs'),
    path.join(os.homedir(), 'bhfirms', 'isabi-app', 'build', '_browser_slot.mjs')
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Missing isabi-app/build/_browser_slot.mjs');
  return found;
}

function listSuiteSeatFiles(lockFile) {
  const dir = `${lockFile}.suites`;
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
}

function runNodeScript(args, env) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, args, {
      cwd: REPO_ROOT,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    const markers = {};
    child.stdout.on('data', (chunk) => {
      const s = String(chunk);
      stdout += s;
      if (!markers.parityPassAt && stdout.includes('[PASS] VS Code Extension vs PWA Parity Gate:')) {
        markers.parityPassAt = Date.now();
      }
      if (!markers.experiencePassAt && stdout.includes('[PASS] Experience gate:')) {
        markers.experiencePassAt = Date.now();
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('close', (code) => {
      resolve({
        code: code ?? 1,
        stdout,
        stderr,
        durationMs: Date.now() - t0,
        markers
      });
    });
  });
}

function listPassRecords(dir) {
  try {
    return fs.readdirSync(dir).filter((n) => /^theo-[0-9a-f]{64}\.json$/.test(n));
  } catch {
    return [];
  }
}

function readPassRecord(dir, name) {
  const rec = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
  return { name, key: rec.key, passedAt: rec.passedAt };
}

// Test 4's record is the only one Tests 5 to 8 may leave, untouched (same file, same time): a run that wrongly
// recorded the same key again would keep the count at 1 but move passedAt.
function assertOnlyRecord(dir, expected, label) {
  const names = listPassRecords(dir);
  assert.deepStrictEqual(names, [expected.name], `${label}: expected only ${expected.name}, found ${names.join(', ')}`);
  assert.deepStrictEqual(readPassRecord(dir, expected.name), expected, `${label}: Test 4's record must be unchanged`);
}

// The experience gate's render-200 check is a live timing ratio: under peer load it can trip on any build. Tests 4
// and 8 retry only that trip, each retry after the CPU settles (peer suites often hold this PC at 50 to 70%).
const RENDER_TIMING_RE = /render-200 ratio [\d.]+x .* exceeds/;
const FULL_GATE_ATTEMPTS = 4;

function cpuBusyPercent(sampleMs = 2000) {
  const snap = () => os.cpus().reduce(
    (acc, c) => {
      const t = c.times;
      acc.idle += t.idle;
      acc.total += t.user + t.nice + t.sys + t.idle + t.irq;
      return acc;
    },
    { idle: 0, total: 0 }
  );
  const a = snap();
  return new Promise((resolve) =>
    setTimeout(() => {
      const b = snap();
      const total = b.total - a.total;
      resolve(total > 0 ? Math.round((1 - (b.idle - a.idle) / total) * 100) : 0);
    }, sampleMs)
  );
}

async function waitForQuietCpu({ thresholdPct = 50, maxWaitMs = 120000 } = {}) {
  const deadline = Date.now() + maxWaitMs;
  let busy = await cpuBusyPercent();
  while (busy >= thresholdPct && Date.now() < deadline) busy = await cpuBusyPercent();
  return busy;
}

function copyDirSync(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, ent.name);
    const to = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDirSync(from, to);
    else if (ent.isFile()) fs.copyFileSync(from, to);
  }
}

function deployQueuedOn(lockFile) {
  return listSuiteSeatFiles(lockFile).some((n) => {
    try {
      return fs.readFileSync(path.join(`${lockFile}.suites`, n), 'utf8').includes('theo-deploy-gates');
    } catch {
      return false;
    }
  });
}

async function waitForDeployQueue(lockFile, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (deployQueuedOn(lockFile)) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return false;
}

// A theo-hub folder as a bundle release points THEO_HUB_ROOT at: the real sidebar resources, plus tokens.json and
// its generator for the design-token gate (copied from emptyHub, which Test 3 filled).
function makeHubCopy(dst, realHubResources, emptyHub) {
  copyDirSync(realHubResources, path.join(dst, 'resources'));
  for (const name of ['tokens.json', path.join('scripts', 'generate_design_tokens.cjs')]) {
    const from = path.join(emptyHub, name);
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(path.join(dst, name)), { recursive: true });
      fs.copyFileSync(from, path.join(dst, name));
    }
  }
  return dst;
}

// Starts deploy_cf.mjs and reports whether it queued for the browser seat (a theo-deploy-gates seat file under
// lockFile) before exiting; a queued run is killed there, since the seat is held by the caller. Its stdout up to
// the seat wait is kept (console output to a pipe is written before the synchronous seat wait blocks).
function runUntilSeatQueue(args, env, lockFile, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: REPO_ROOT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let queued = false;
    let done = false;
    child.stdout.on('data', (c) => { stdout += String(c); });
    child.stderr.on('data', (c) => { stderr += String(c); });
    const deadline = Date.now() + timeoutMs;
    const timer = setInterval(() => {
      if (deployQueuedOn(lockFile)) {
        queued = true;
        clearInterval(timer);
        try { child.kill(); } catch {}
      } else if (Date.now() > deadline) {
        clearInterval(timer);
        try { child.kill(); } catch {}
      }
    }, 40);
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearInterval(timer);
      resolve({ queued, code, stdout, stderr });
    });
  });
}

function spawnSlotWorker(slotPath, env, { label, holdMs, delayMs = 0 }) {
  const inlineCode = [
    "import { pathToFileURL } from 'node:url';",
    `const mod = await import(${JSON.stringify(pathToFileURL(slotPath).href)});`,
    `const delayMs = ${Math.max(0, Number(delayMs) || 0)};`,
    'if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));',
    `const seat = mod.enterLightSuiteSync({ label: ${JSON.stringify(label)}, priority: false });`,
    'const acquiredAt = Date.now();',
    'process.stdout.write(JSON.stringify({ ev: "acquired", acquiredAt, waitedMs: seat.waitedMs, entered: seat.entered }) + "\\n");',
    `const holdMs = ${Math.max(0, Number(holdMs) || 0)};`,
    'if (holdMs > 0) await new Promise((r) => setTimeout(r, holdMs));',
    'seat.leaveSync();',
    'process.stdout.write(JSON.stringify({ ev: "released", releasedAt: Date.now() }) + "\\n");'
  ].join('\n');

  let acquiredResolve;
  const acquiredPromise = new Promise((resolve) => {
    acquiredResolve = resolve;
  });

  const child = spawn(process.execPath, ['--input-type=module', '-e', inlineCode], {
    cwd: REPO_ROOT,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  let acquiredData = null;
  let releasedData = null;
  child.stdout.on('data', (chunk) => {
    stdout += String(chunk);
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.ev === 'acquired' && !acquiredData) {
          acquiredData = obj;
          acquiredResolve(obj);
        } else if (obj.ev === 'released') {
          releasedData = obj;
        }
      } catch {}
    }
  });
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });

  const donePromise = new Promise((resolve, reject) => {
    child.on('close', (code) => {
      if (!acquiredData) acquiredResolve(null);
      if (code !== 0) {
        reject(new Error(`Slot worker "${label}" failed (code ${code}): ${stderr || stdout}`));
      } else {
        resolve({ acquiredData, releasedData, stdout, stderr });
      }
    });
  });

  return { child, acquiredPromise, donePromise };
}

async function runTests() {
  const slotPath = resolveBrowserSlotPath();
  const slotMod = await import(pathToFileURL(slotPath).href);
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-gate-share-'));
  const tmpLock = path.join(tmpRoot, 'test-suite.lock');
  const tmpDist = path.join(tmpRoot, 'dist');
  const emptyHub = path.join(tmpRoot, 'empty-hub');
  fs.mkdirSync(emptyHub, { recursive: true });
  const realTokensJson = [
    path.resolve(REPO_ROOT, '..', 'theo-hub', 'tokens.json'),
    path.resolve(__dirname, '..', '..', 'theo-hub', 'tokens.json'),
    path.join(os.homedir(), 'bhfirms', 'theo-hub', 'tokens.json')
  ].find((p) => fs.existsSync(p));
  if (realTokensJson) {
    fs.copyFileSync(realTokensJson, path.join(emptyHub, 'tokens.json'));
    const realGenScript = path.join(path.dirname(realTokensJson), 'scripts', 'generate_design_tokens.cjs');
    if (fs.existsSync(realGenScript)) {
      fs.mkdirSync(path.join(emptyHub, 'scripts'), { recursive: true });
      fs.copyFileSync(realGenScript, path.join(emptyHub, 'scripts', 'generate_design_tokens.cjs'));
    }
  }

  // Browser gate passes go to a temp folder, never the PC's ~/.theo/deploy-gate-passes.
  const tmpPassDir = path.join(tmpRoot, 'gate-passes');
  const baseTestEnv = {
    ...process.env,
    ISABI_BROWSER_SLOT_FILE: tmpLock,
    ISABI_BROWSER_SLOT: '',
    ISABI_LIGHT_SUITES_MAX: '1',
    ISABI_ON_BATTERY: '0',
    ISABI_QUIET_HOST: '0',
    ISABI_BROWSER_SLOT_PRIORITY: 'off',
    ISABI_LIGHT_SUITES_WAIT_MS: '60000',
    THEO_DEPLOY_GATE_PASS_DIR: tmpPassDir
  };
  for (const k of ['THEO_FORCE_BROWSER_GATES', 'THEO_EXPERIENCE_BASELINE_ROOT', 'THEO_SHARED_CDP_WS']) delete baseTestEnv[k];

  // Isolate parent env too for direct _gate_browser.cjs calls
  const savedEnv = {
    ISABI_BROWSER_SLOT_FILE: process.env.ISABI_BROWSER_SLOT_FILE,
    ISABI_BROWSER_SLOT: process.env.ISABI_BROWSER_SLOT,
    ISABI_LIGHT_SUITES_MAX: process.env.ISABI_LIGHT_SUITES_MAX,
    ISABI_ON_BATTERY: process.env.ISABI_ON_BATTERY,
    ISABI_QUIET_HOST: process.env.ISABI_QUIET_HOST,
    ISABI_BROWSER_SLOT_PRIORITY: process.env.ISABI_BROWSER_SLOT_PRIORITY
  };
  process.env.ISABI_BROWSER_SLOT_FILE = tmpLock;
  delete process.env.ISABI_BROWSER_SLOT;
  process.env.ISABI_LIGHT_SUITES_MAX = '1';
  process.env.ISABI_ON_BATTERY = '0';
  process.env.ISABI_QUIET_HOST = '0';
  process.env.ISABI_BROWSER_SLOT_PRIORITY = 'off';

  try {
    // Test 1: BrowserContext isolation & 1-spawn/1-seat sharing
    {
      const srv = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('<!doctype html><html><body>ok</body></html>');
      });
      await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
      const url = `http://127.0.0.1:${srv.address().port}/`;
      let gateBrowser = null;
      let userDataDir = '';
      try {
        gateBrowser = await openGateBrowserSession({
          label: 'theo-isolation-check',
          rootDir: REPO_ROOT,
          userDataPrefix: 'theo-iso-edge-'
        });
        userDataDir = gateBrowser.userDataDir;
        assert.strictEqual(gateBrowser.stats.slotAcquires, 1, 'Expected 1 slot acquire');
        assert.strictEqual(gateBrowser.stats.browserSpawns, 1, 'Expected 1 browser spawn');
        assert.strictEqual(listSuiteSeatFiles(tmpLock).length, 1, 'Expected 1 active seat file while open');

        const tA = await openIsolatedPageTarget(gateBrowser.cdp);
        const off = gateBrowser.cdp.onMessage(() => {});
        await gateBrowser.cdp.send('Page.enable', {}, tA.sessionId);
        await gateBrowser.cdp.send('Runtime.enable', {}, tA.sessionId);
        await gateBrowser.cdp.send('Page.navigate', { url }, tA.sessionId);
        await gateBrowser.cdp.send(
          'Runtime.evaluate',
          { expression: `localStorage.setItem('gate_isolation_probe', 'A')`, returnByValue: true },
          tA.sessionId
        );
        off();
        await tA.close();

        const tB = await openIsolatedPageTarget(gateBrowser.cdp);
        await gateBrowser.cdp.send('Page.enable', {}, tB.sessionId);
        await gateBrowser.cdp.send('Runtime.enable', {}, tB.sessionId);
        await gateBrowser.cdp.send('Page.navigate', { url }, tB.sessionId);
        const valB = await gateBrowser.cdp.send(
          'Runtime.evaluate',
          { expression: `localStorage.getItem('gate_isolation_probe')`, returnByValue: true },
          tB.sessionId
        );
        assert.strictEqual(valB.result.value, null, 'Target B must have isolated localStorage on same HTTP origin');
        await tB.close();
      } finally {
        await closeHttpServer(srv);
        if (gateBrowser) await gateBrowser.close();
      }
      assert.strictEqual(gateBrowser.cdp.listeners.size, 0, 'CDP listeners must be 0 after close');
      assert.strictEqual(listSuiteSeatFiles(tmpLock).length, 0, 'Seat files must be 0 after close');
      if (userDataDir) {
        assert.strictEqual(fs.existsSync(userDataDir), false, 'Temp Chromium userDataDir must be cleaned up');
      }
      console.log('[PASS] 1/8 BrowserContext same-origin localStorage isolation & 1-seat cleanup');
    }

    // Test 2 & 3: Zero-slot fast path (--skip-*) & fail-fast missing hub.html while slot + quiet window are held
    {
      const holder = slotMod.enterLightSuiteSync({ label: 'test-holder', lockFile: tmpLock, priority: false });
      const quiet = slotMod.openQuietWindow({ lockFile: tmpLock, label: 'test-quiet', priority: false });
      try {
        const skipRes = await runNodeScript(
          [path.join(__dirname, 'deploy_cf.mjs'), '--dry', '--skip-vscode-parity', '--skip-experience-gate', '--dist', tmpDist],
          { ...baseTestEnv, ISABI_LIGHT_SUITES_WAIT_MS: '30000' }
        );
        assert.strictEqual(skipRes.code, 0, `Skip flags deploy_cf --dry failed: ${skipRes.stderr}\n${skipRes.stdout}`);
        assert.ok(skipRes.stdout.includes('atomic parity PASS'), 'Skip flags run must print atomic parity PASS');
        assert.ok(skipRes.durationMs < 5000, `Skip flags run took ${skipRes.durationMs}ms (must bypass browser slot wait)`);
        console.log(`[PASS] 2/8 --skip-vscode-parity --skip-experience-gate bypassed browser slot (${skipRes.durationMs}ms)`);

        const failFastRes = await runNodeScript(
          [path.join(__dirname, 'deploy_cf.mjs'), '--dry', '--skip-experience-gate', '--dist', tmpDist],
          { ...baseTestEnv, ISABI_LIGHT_SUITES_WAIT_MS: '30000', THEO_HUB_ROOT: emptyHub }
        );
        assert.notStrictEqual(failFastRes.code, 0, 'Missing hub.html must fail deploy_cf.mjs');
        assert.ok(
          (failFastRes.stderr + failFastRes.stdout).includes('Extension resources missing'),
          `Expected missing extension resources message, got: ${failFastRes.stderr}`
        );
        assert.ok(failFastRes.durationMs < 5000, `Missing hub.html waited ${failFastRes.durationMs}ms instead of failing fast`);
        const seats = listSuiteSeatFiles(tmpLock).map((n) => fs.readFileSync(path.join(`${tmpLock}.suites`, n), 'utf8'));
        assert.strictEqual(
          seats.some((s) => s.includes('theo-deploy-gates')),
          false,
          'Fail-fast path must not leave theo-deploy-gates seat files'
        );
        console.log(`[PASS] 3/8 Missing hub.html failed fast before browser slot wait (${failFastRes.durationMs}ms)`);
      } finally {
        holder.leaveSync();
        quiet.endSync();
      }
    }

    // Test 4: End-to-end deploy_cf.mjs --dry shared seat & non-preemption under contention
    let test4Record = null;
    {
      const logFile = `${tmpLock}.log`;
      const attemptOnce = async () => {
        try { fs.unlinkSync(logFile); } catch {}

        const p1 = spawnSlotWorker(slotPath, baseTestEnv, { label: 'peer-holder-p1', holdMs: 6000, delayMs: 0 });
        await p1.acquiredPromise;

        const deployPromise = runNodeScript(
          [path.join(__dirname, 'deploy_cf.mjs'), '--dry', '--dist', tmpDist],
          baseTestEnv
        );

        // Wait until deploy_cf.mjs finishes buildDist/design-tokens and writes its waiting seat file
        const waitDeadline = Date.now() + 10000;
        let sawDeployWaiting = false;
        while (Date.now() < waitDeadline) {
          const seatContents = listSuiteSeatFiles(tmpLock).map((n) => {
            try { return fs.readFileSync(path.join(`${tmpLock}.suites`, n), 'utf8'); } catch { return ''; }
          });
          if (seatContents.some((txt) => txt.includes('theo-deploy-gates'))) {
            sawDeployWaiting = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 40));
        }
        assert.strictEqual(sawDeployWaiting, true, 'deploy_cf.mjs must enter waiting queue behind P1');

        const p2 = spawnSlotWorker(slotPath, baseTestEnv, { label: 'peer-waiter-p2', holdMs: 100, delayMs: 0 });

        const [, deployRes, p2Res] = await Promise.all([p1.donePromise, deployPromise, p2.donePromise]);
        return { deployRes, p2Res };
      };
      // Tests 5 to 8 build on this run's record, so a render-200 timing trip under peer load (and only that) is
      // retried after the CPU settles, at most FULL_GATE_ATTEMPTS attempts.
      let deployRes = null;
      let p2Res = null;
      for (let n = 1; n <= FULL_GATE_ATTEMPTS; n += 1) {
        ({ deployRes, p2Res } = await attemptOnce());
        if (!(deployRes.code !== 0 && RENDER_TIMING_RE.test(`${deployRes.stdout}\n${deployRes.stderr}`))) break;
        assert.strictEqual(listPassRecords(tmpPassDir).length, 0, 'A failed timing run records nothing');
        if (n === FULL_GATE_ATTEMPTS) break;
        const busy = await waitForQuietCpu();
        console.log(`[INFO] 4/8 attempt ${n}: the experience gate's render-200 timing tripped under load; retrying at ${busy}% CPU`);
      }
      assert.strictEqual(deployRes.code, 0, `deploy_cf.mjs --dry failed:\n${deployRes.stdout}\n${deployRes.stderr}`);
      assert.ok(deployRes.stdout.includes('[PASS] VS Code Extension vs PWA Parity Gate:'), 'Parity gate PASS missing');
      assert.ok(deployRes.stdout.includes('[PASS] Experience gate:'), 'Experience gate PASS missing');
      assert.ok(deployRes.stdout.includes('atomic parity PASS'), 'atomic parity PASS missing');

      const logLines = fs
        .readFileSync(logFile, 'utf8')
        .split(/\r?\n/)
        .filter(Boolean)
        .map((ln) => JSON.parse(ln));
      const lightEvents = logLines.filter((ev) => ev.ev === 'light');
      const deployEntries = lightEvents.filter((ev) => ev.label === 'theo-deploy-gates');
      const parityEntries = lightEvents.filter((ev) => ev.label === 'theo-vscode-parity');
      const expEntries = lightEvents.filter((ev) => ev.label === 'theo-experience');
      assert.strictEqual(deployEntries.length, 1, `Expected 1 theo-deploy-gates slot log entry, got ${deployEntries.length}`);
      assert.strictEqual(parityEntries.length, 0, 'Expected 0 separate theo-vscode-parity slot log entries');
      assert.strictEqual(expEntries.length, 0, 'Expected 0 separate theo-experience slot log entries');

      assert.ok(p2Res.acquiredData && p2Res.acquiredData.acquiredAt, 'Peer waiter P2 must record acquiredAt');
      assert.ok(
        p2Res.acquiredData.acquiredAt >= (deployRes.markers.parityPassAt || 0),
        `P2 acquired (${p2Res.acquiredData.acquiredAt}) before parity gate finished (${deployRes.markers.parityPassAt})`
      );
      assert.ok(
        p2Res.acquiredData.acquiredAt >= (deployRes.markers.experiencePassAt || 0),
        `P2 preempted between gates or before experience gate finished (${p2Res.acquiredData.acquiredAt} < ${deployRes.markers.experiencePassAt})`
      );
      assert.strictEqual(listSuiteSeatFiles(tmpLock).length, 0, 'Expected 0 lingering seat files after deploy_cf.mjs --dry');
      assert.ok(deployRes.stdout.includes('Browser gate pass recorded'), 'Both gates passed: the pass must be recorded');
      assert.strictEqual(listPassRecords(tmpPassDir).length, 1, 'Expected 1 recorded browser gate pass');
      test4Record = readPassRecord(tmpPassDir, listPassRecords(tmpPassDir)[0]);
      console.log(
        `[PASS] 4/8 End-to-end deploy_cf.mjs --dry acquired 1 theo-deploy-gates seat, ran both gates without preemption, cleaned up, and recorded the pass`
      );
    }

    // Test 5: a --redeploy on the same inputs (a bundle release) skips both browser gates, even with the seat held
    {
      const holder = slotMod.enterLightSuiteSync({ label: 'test-holder-redeploy', lockFile: tmpLock, priority: false });
      try {
        const res = await runNodeScript(
          [path.join(__dirname, 'deploy_cf.mjs'), '--dry', '--redeploy', '--dist', tmpDist],
          { ...baseTestEnv, ISABI_LIGHT_SUITES_WAIT_MS: '30000' }
        );
        assert.strictEqual(res.code, 0, `deploy_cf.mjs --dry --redeploy failed:\n${res.stdout}\n${res.stderr}`);
        assert.ok(res.stdout.includes('[deploy_cf:theo] Browser gates skipped: VS Code parity and experience both passed'), `Skip line missing:\n${res.stdout}`);
        assert.ok(res.stdout.includes('--force-browser-gates runs them anyway'), 'The skip must say how to run the gates');
        assert.ok(!res.stdout.includes('[PASS] VS Code Extension vs PWA Parity Gate:'), 'Parity gate must not run on a remembered pass');
        assert.ok(!res.stdout.includes('[PASS] Experience gate:'), 'Experience gate must not run on a remembered pass');
        assert.ok(res.stdout.includes('atomic parity PASS'), 'Non-browser gates still run');
        assert.ok(res.durationMs < 8000, `Remembered pass took ${res.durationMs}ms (must not wait for the held seat)`);
        const seats = listSuiteSeatFiles(tmpLock).map((n) => fs.readFileSync(path.join(`${tmpLock}.suites`, n), 'utf8'));
        assert.strictEqual(seats.some((s) => s.includes('theo-deploy-gates')), false, 'A skipped run takes no seat');
        assertOnlyRecord(tmpPassDir, test4Record, 'Test 5 (a skip leaves the pass as it was)');
        console.log(`[PASS] 5/8 --redeploy on the same inputs skipped both browser gates with the seat held (${res.durationMs}ms)`);
      } finally {
        holder.leaveSync();
      }
    }

    const deployScript = path.join(__dirname, 'deploy_cf.mjs');
    const realHubResources = require('./verify_vscode_parity.cjs').resolveHubResources(REPO_ROOT);

    // Test 6: no reuse without --redeploy, with --force-browser-gates, after a sidebar file changes, under an override
    // that changes what the gates see, or with a broken pass helper
    {
      const changedHub = makeHubCopy(path.join(tmpRoot, 'changed-hub'), realHubResources, emptyHub);
      const brokenHelperScripts = path.join(tmpRoot, 'broken-helper', 'scripts');
      fs.mkdirSync(brokenHelperScripts, { recursive: true });
      for (const f of ['deploy_cf.mjs', '_gate_browser.cjs', 'verify_vscode_parity.cjs', 'verify_experience.cjs', 'verify_design_tokens.cjs']) {
        fs.copyFileSync(path.join(__dirname, f), path.join(brokenHelperScripts, f));
      }
      fs.writeFileSync(
        path.join(brokenHelperScripts, '_gate_pass_cache.cjs'),
        "throw new Error('broken pass helper planted by verify_deploy_gate_sharing');\n"
      );
      // deploy_cf.mjs edited after the deploy started: a stand-in provider parity guard (run after start, before the
      // keying) appends to the deploy's own copy, as a peer saving the file mid-run would.
      const selfEditScripts = path.join(tmpRoot, 'self-edit', 'scripts');
      fs.mkdirSync(selfEditScripts, { recursive: true });
      for (const f of ['deploy_cf.mjs', '_gate_browser.cjs', '_gate_pass_cache.cjs', 'verify_vscode_parity.cjs', 'verify_experience.cjs', 'verify_design_tokens.cjs']) {
        fs.copyFileSync(path.join(__dirname, f), path.join(selfEditScripts, f));
      }
      const selfEditHub = makeHubCopy(path.join(tmpRoot, 'self-edit-hub'), realHubResources, emptyHub);
      fs.mkdirSync(path.join(selfEditHub, 'test'), { recursive: true });
      fs.writeFileSync(
        path.join(selfEditHub, 'test', 'provider-parity-guard.cjs'),
        "require('fs').appendFileSync(process.env.THEO_TEST_TOUCH_FILE, '\\n// edited after this deploy started (verify_deploy_gate_sharing)\\n');\n" +
          "console.log('[stub] provider parity guard: deploy_cf.mjs edited after start');\n"
      );
      fs.appendFileSync(path.join(changedHub, 'resources', 'hub.js'), '\n// sidebar changed since the recorded pass\n');
      const cases = [
        { label: 'no --redeploy', args: ['--dry', '--dist', tmpDist], env: {}, says: '' },
        {
          label: '--redeploy --force-browser-gates',
          args: ['--dry', '--redeploy', '--force-browser-gates', '--dist', tmpDist],
          env: {},
          says: 'Browser gates run: --force-browser-gates.'
        },
        {
          label: 'THEO_FORCE_BROWSER_GATES=1',
          args: ['--dry', '--redeploy', '--dist', tmpDist],
          env: { THEO_FORCE_BROWSER_GATES: '1' },
          says: 'Browser gates run: --force-browser-gates.'
        },
        {
          label: 'sidebar hub.js changed',
          args: ['--dry', '--redeploy', '--dist', tmpDist],
          env: { THEO_HUB_ROOT: changedHub },
          says: 'these changed: sidebar resources (hub.js).'
        },
        // Overrides that change what the gates see: a pass is neither reused nor recorded under them.
        {
          label: 'THEO_EXPERIENCE_BASELINE_ROOT set',
          args: ['--dry', '--redeploy', '--dist', tmpDist],
          env: { THEO_EXPERIENCE_BASELINE_ROOT: tmpRoot },
          says: 'no pass reused or recorded (THEO_EXPERIENCE_BASELINE_ROOT picks another baseline).'
        },
        {
          label: 'THEO_SHARED_CDP_WS set',
          args: ['--dry', '--redeploy', '--dist', tmpDist],
          env: { THEO_SHARED_CDP_WS: 'ws://127.0.0.1:9/devtools/browser/gate-pass-test' },
          says: 'no pass reused or recorded (THEO_SHARED_CDP_WS borrows a browser of unknown version).'
        },
        {
          label: '--redeploy --skip-experience-gate',
          args: ['--dry', '--redeploy', '--skip-experience-gate', '--dist', tmpDist],
          env: {},
          says: 'no pass reused or recorded (one gate is skipped).'
        },
        {
          label: 'deploy_cf.mjs edited after start',
          script: path.join(selfEditScripts, 'deploy_cf.mjs'),
          args: ['--dry', '--redeploy', '--root', REPO_ROOT, '--dist', tmpDist],
          env: { THEO_HUB_ROOT: selfEditHub, THEO_TEST_TOUCH_FILE: path.join(selfEditScripts, 'deploy_cf.mjs') },
          says: 'Browser gates run: deploy_cf.mjs changed after this deploy started; no pass reused or recorded.'
        },
        // A broken pass helper never blocks a deploy: the gates just run.
        {
          label: 'broken pass helper',
          script: path.join(brokenHelperScripts, 'deploy_cf.mjs'),
          args: ['--dry', '--redeploy', '--root', REPO_ROOT, '--dist', tmpDist],
          env: {},
          says: 'Browser gates run: no pass helper (broken pass helper planted by verify_deploy_gate_sharing).'
        }
      ];
      for (const [idx, c] of cases.entries()) {
        const lock = path.join(tmpRoot, `miss-${idx}.lock`);
        const holder = slotMod.enterLightSuiteSync({ label: `test-holder-miss-${idx}`, lockFile: lock, priority: false });
        try {
          const res = await runUntilSeatQueue(
            [c.script || deployScript, ...c.args],
            { ...baseTestEnv, ...c.env, ISABI_BROWSER_SLOT_FILE: lock, ISABI_LIGHT_SUITES_WAIT_MS: '30000' },
            lock
          );
          assert.strictEqual(res.queued, true, `${c.label}: deploy must queue for the browser seat (code ${res.code}):\n${res.stdout}\n${res.stderr}`);
          assert.ok(!res.stdout.includes('Browser gates skipped'), `${c.label}: must not skip`);
          if (c.says) assert.ok(res.stdout.includes(c.says), `${c.label}: expected "${c.says}" before the seat wait, got:\n${res.stdout}`);
          else assert.ok(!res.stdout.includes('Browser gates run:'), `${c.label}: a plain deploy says nothing about passes`);
        } finally {
          holder.leaveSync();
        }
      }
      assertOnlyRecord(tmpPassDir, test4Record, 'Test 6 (killed runs record nothing)');
      console.log(
        `[PASS] 6/8 No remembered pass without --redeploy, with --force-browser-gates or THEO_FORCE_BROWSER_GATES, after a sidebar change, under THEO_EXPERIENCE_BASELINE_ROOT, THEO_SHARED_CDP_WS or a skipped gate, or with a broken helper (each says why)`
      );
    }

    // Test 7: a gate that fails on inputs with a recorded pass forgets it, records nothing, and the --redeploy after it
    // runs the gates again. The broken sidebar's inputs are given a pass first, as an earlier good run would have.
    {
      const passCache = require('./_gate_pass_cache.cjs');
      const { findEdgeBinary } = require('./_gate_browser.cjs');
      const brokenHub = makeHubCopy(path.join(tmpRoot, 'broken-hub'), realHubResources, emptyHub);
      fs.writeFileSync(
        path.join(brokenHub, 'resources', 'hub.js'),
        "throw new Error('sidebar broken on purpose by verify_deploy_gate_sharing Test 7');\n"
      );
      const brokenInputs = passCache.computeGateInputs({
        distDir: tmpDist,
        hubResourcesDir: path.join(brokenHub, 'resources'),
        scriptsDir: __dirname,
        browserExe: findEdgeBinary()
      });
      passCache.recordGatePass(brokenInputs, { pwaVersion: 'seeded by Test 7' }, { dir: tmpPassDir });
      const seeded = path.join(tmpPassDir, `theo-${brokenInputs.key}.json`);
      const brokenEnv = (n) => ({ ...baseTestEnv, THEO_HUB_ROOT: brokenHub, ISABI_BROWSER_SLOT_FILE: path.join(tmpRoot, `broken-${n}.lock`) });

      // The seeded pass is for exactly these inputs: a plain --redeploy would skip on it.
      const stale = await runNodeScript([deployScript, '--dry', '--redeploy', '--dist', tmpDist], brokenEnv(0));
      assert.strictEqual(stale.code, 0, `The seeded pass must match the deploy's key:\n${stale.stdout}\n${stale.stderr}`);
      assert.ok(stale.stdout.includes('Browser gates skipped'), `The seeded pass must be found:\n${stale.stdout}`);

      // A forced run fails in the parity gate and forgets that pass.
      const forced = await runNodeScript([deployScript, '--dry', '--redeploy', '--force-browser-gates', '--dist', tmpDist], brokenEnv(1));
      const forcedOut = `${forced.stdout}\n${forced.stderr}`;
      assert.notStrictEqual(forced.code, 0, 'A broken sidebar must fail the forced deploy');
      assert.ok(forcedOut.includes('Both Hub and PWA iframes must finish rendering'), `Must fail in the parity gate, got:\n${forcedOut}`);
      assert.ok(forced.stderr.includes(`Browser gate pass ${brokenInputs.key.slice(0, 12)} forgotten: a gate failed on these inputs.`), forced.stderr);
      assert.ok(!forcedOut.includes('Browser gate pass recorded'), 'A failed gate records nothing');
      assert.strictEqual(fs.existsSync(seeded), false, 'The failed inputs lose their pass');

      // The next --redeploy of the same inputs runs the gates (and fails again).
      const next = await runNodeScript([deployScript, '--dry', '--redeploy', '--dist', tmpDist], brokenEnv(2));
      const nextOut = `${next.stdout}\n${next.stderr}`;
      assert.notStrictEqual(next.code, 0, 'The broken sidebar still fails');
      assert.ok(next.stdout.includes('Browser gates run: no pass for these inputs'), `Redeploy must run the gates, got:\n${next.stdout}`);
      assert.ok(!nextOut.includes('Browser gates skipped'), 'A failed gate is never skipped next time');
      assert.ok(!nextOut.includes('Browser gate pass recorded'), 'A failed gate records nothing');

      // A run that may not record (one gate skipped) still forgets the pass of the inputs its gate failed on.
      passCache.recordGatePass(brokenInputs, { pwaVersion: 'seeded again by Test 7' }, { dir: tmpPassDir });
      const blocked = await runNodeScript([deployScript, '--dry', '--redeploy', '--skip-experience-gate', '--dist', tmpDist], brokenEnv(3));
      const blockedOut = `${blocked.stdout}\n${blocked.stderr}`;
      assert.notStrictEqual(blocked.code, 0, 'The broken sidebar fails the parity-only run');
      assert.ok(blocked.stdout.includes('no pass reused or recorded (one gate is skipped)'), blocked.stdout);
      assert.ok(blockedOut.includes('Both Hub and PWA iframes must finish rendering'), `Must fail in the parity gate, got:\n${blockedOut}`);
      assert.ok(blocked.stderr.includes(`Browser gate pass ${brokenInputs.key.slice(0, 12)} forgotten: a gate failed on these inputs.`), blocked.stderr);
      assert.strictEqual(fs.existsSync(seeded), false, 'A parity-only failure forgets the pass too');
      assertOnlyRecord(tmpPassDir, test4Record, 'Test 7');
      console.log(
        '[PASS] 7/8 A failing parity gate forgot the earlier pass for its inputs (forced and parity-only runs alike), recorded nothing, and the --redeploy after it ran the gates again'
      );
    }

    // Test 8: PWA and sidebar edits made while the deploy waits for the seat are never recorded as passed. The deploy
    // runs on a copy of the repo (--root), so its js/app.js can be edited between the staging and the gates.
    {
      const copyRepo = (src, dst) => {
        fs.mkdirSync(dst, { recursive: true });
        for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
          if (['.git', '.cf-dist', '.wrangler', 'node_modules', 'exports', 'scripts'].includes(ent.name)) continue;
          if (ent.isDirectory()) copyRepo(path.join(src, ent.name), path.join(dst, ent.name));
          else if (ent.isFile()) fs.copyFileSync(path.join(src, ent.name), path.join(dst, ent.name));
        }
      };
      // A render-200 timing trip under peer load says nothing about the pass record, so only that exact failure is
      // retried (fresh copies each time) after the CPU settles, at most FULL_GATE_ATTEMPTS attempts.
      const attemptOnce = async (n) => {
        const movingHub = makeHubCopy(path.join(tmpRoot, `moving-hub-${n}`), realHubResources, emptyHub);
        const movingRepo = path.join(tmpRoot, `moving-repo-${n}`);
        copyRepo(REPO_ROOT, movingRepo);
        // Keyed apart from Test 4: a failed attempt forgets the pass for its own inputs, never Test 4's.
        fs.appendFileSync(path.join(movingRepo, 'js', 'app.js'), '\n// Test 8 build, keyed apart from Test 4\n');
        const lock = path.join(tmpRoot, `moving-${n}.lock`);
        const holder = slotMod.enterLightSuiteSync({ label: `test-holder-moving-${n}`, lockFile: lock, priority: false });
        let released = false;
        try {
          const deployPromise = runNodeScript(
            [deployScript, '--dry', '--root', movingRepo, '--dist', path.join(tmpRoot, `moving-dist-${n}`)],
            { ...baseTestEnv, THEO_HUB_ROOT: movingHub, ISABI_BROWSER_SLOT_FILE: lock }
          );
          assert.strictEqual(await waitForDeployQueue(lock), true, 'deploy_cf.mjs must queue behind the held seat');
          fs.appendFileSync(path.join(movingRepo, 'js', 'app.js'), '\n// edited while the deploy waited for the browser seat\n');
          fs.appendFileSync(path.join(movingHub, 'resources', 'hub.js'), '\n// edited while the deploy waited for the browser seat\n');
          holder.leaveSync();
          released = true;
          return await deployPromise;
        } finally {
          if (!released) holder.leaveSync();
        }
      };
      let res = null;
      for (let n = 1; n <= FULL_GATE_ATTEMPTS; n += 1) {
        res = await attemptOnce(n);
        const timingOnly = res.code !== 0 && RENDER_TIMING_RE.test(`${res.stdout}\n${res.stderr}`);
        if (!timingOnly) break;
        assert.ok(!res.stdout.includes('Browser gate pass recorded'), 'A failed timing run records nothing');
        if (n === FULL_GATE_ATTEMPTS) break;
        const busy = await waitForQuietCpu();
        console.log(`[INFO] 8/8 attempt ${n}: the experience gate's render-200 timing tripped under load; retrying with fresh copies at ${busy}% CPU`);
      }
      {
        assert.strictEqual(res.code, 0, `Both gates pass on the edited (harmless) files:\n${res.stdout}\n${res.stderr}`);
        assert.ok(res.stdout.includes('[PASS] VS Code Extension vs PWA Parity Gate:'), 'Parity gate PASS missing');
        assert.ok(res.stdout.includes('[PASS] Experience gate:'), 'Experience gate PASS missing');
        assert.ok(
          res.stderr.includes(
            'Browser gate pass not recorded: these changed while the browser gates ran: PWA files (js/app.js), sidebar resources (hub.js).'
          ),
          `Expected the not-recorded warning naming both edits, got:\n${res.stderr}`
        );
        assert.ok(!res.stdout.includes('Browser gate pass recorded'), 'The pre-wait key must not be recorded');
        assertOnlyRecord(tmpPassDir, test4Record, 'Test 8');
      }
      console.log('[PASS] 8/8 PWA and sidebar edits during the seat wait left the pre-wait inputs unrecorded');
    }
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  }
}

runTests().catch((err) => {
  console.error('[FAIL] verify_deploy_gate_sharing:', err && err.stack ? err.stack : err);
  process.exit(1);
});
