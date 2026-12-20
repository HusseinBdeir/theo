'use strict';

/**
 * Verifies the shared _browser_slot seat and headless Chromium CDP reuse of deploy_cf.mjs's browser gate (the
 * experience gate; the VS Code sidebar parity gate that shared the seat was retired on 2026-12-12):
 *   1. _gate_browser.cjs opens 1 seat + 1 browser, isolates BrowserContexts on the same origin,
 *      unregisters listeners, and cleans up temp profile + seat files on close.
 *   2. deploy_cf.mjs --dry --skip-experience-gate skips slot/browser completely (an old --skip-vscode-parity flag
 *      changes nothing).
 *   3. The deploy reads nothing from theo-hub's sidebar: with THEO_HUB_ROOT at a theo-hub that has no resources/
 *      folder it plans the gate and queues for the seat, where the retired gate stopped it.
 *   4. deploy_cf.mjs --dry with the gate active acquires 1 theo-deploy-gates seat, runs the experience gate without
 *      peer preemption, leaks 0 seats, takes no separate parity or experience seat, and records the pass
 *      (scripts/_gate_pass_cache.cjs, in a temp THEO_DEPLOY_GATE_PASS_DIR).
 *   5. deploy_cf.mjs --dry --redeploy on those same inputs skips the gate while the seat is held, says so, and takes
 *      no seat; a changed theo-hub sidebar does not stop the skip (it is no input any more).
 *   6. Without --redeploy, with --force-browser-gates, with one PWA file changed, under
 *      THEO_EXPERIENCE_BASELINE_ROOT / THEO_SHARED_CDP_WS, with deploy_cf.mjs edited after start, or with a broken
 *      pass helper, the deploy queues for the browser seat instead, and says why before it waits.
 *   7. A failing experience gate (a PWA that throws at load) forgets the pass its inputs had, records nothing, and a
 *      --redeploy of those inputs runs the gate again; a run that may not record forgets too.
 *   8. PWA edits made while the deploy waits for the seat are never recorded as passed (inputs keyed again from what
 *      the gate served, after it ran).
 * Tests 4 and 8 run the gate in full; only the experience gate's render-200 timing trip (peer load) is retried.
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
const EXP_PASS = '[PASS] Experience gate:';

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
      if (!markers.experiencePassAt && stdout.includes(EXP_PASS)) {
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

// A theo-hub folder a deploy may be pointed at (THEO_HUB_ROOT): tokens.json and its generator for the design-token
// gate, copied from tokenHub, and no resources/ folder at all (the sidebar is no input any more).
function makeHubStub(dst, tokenHub) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of ['tokens.json', path.join('scripts', 'generate_design_tokens.cjs')]) {
    const from = path.join(tokenHub, name);
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(path.join(dst, name)), { recursive: true });
      fs.copyFileSync(from, path.join(dst, name));
    }
  }
  return dst;
}

// A copy of the PWA (no git, no scripts: the deploy script runs from this folder with --root), so its files can be
// edited without touching the checkout.
function copyRepo(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (['.git', '.cf-dist', '.wrangler', 'node_modules', 'exports', 'scripts'].includes(ent.name)) continue;
    if (ent.isDirectory()) copyRepo(path.join(src, ent.name), path.join(dst, ent.name));
    else if (ent.isFile()) fs.copyFileSync(path.join(src, ent.name), path.join(dst, ent.name));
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
  // tokens.json and its generator from the real theo-hub, for the design-token gate under THEO_HUB_ROOT stubs.
  const tokenHub = path.join(tmpRoot, 'token-hub');
  fs.mkdirSync(tokenHub, { recursive: true });
  const realTokensJson = [
    path.resolve(REPO_ROOT, '..', 'theo-hub', 'tokens.json'),
    path.resolve(__dirname, '..', '..', 'theo-hub', 'tokens.json'),
    path.join(os.homedir(), 'bhfirms', 'theo-hub', 'tokens.json')
  ].find((p) => fs.existsSync(p));
  if (realTokensJson) {
    fs.copyFileSync(realTokensJson, path.join(tokenHub, 'tokens.json'));
    const realGenScript = path.join(path.dirname(realTokensJson), 'scripts', 'generate_design_tokens.cjs');
    if (fs.existsSync(realGenScript)) {
      fs.mkdirSync(path.join(tokenHub, 'scripts'), { recursive: true });
      fs.copyFileSync(realGenScript, path.join(tokenHub, 'scripts', 'generate_design_tokens.cjs'));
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
  for (const k of ['THEO_FORCE_BROWSER_GATES', 'THEO_EXPERIENCE_BASELINE_ROOT', 'THEO_SHARED_CDP_WS', 'THEO_HUB_ROOT']) delete baseTestEnv[k];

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

  const deployScript = path.join(__dirname, 'deploy_cf.mjs');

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

    // Test 2: --skip-experience-gate takes no seat and no browser, with the seat and a quiet window held. An old
    // --skip-vscode-parity flag (a peer's script) is ignored.
    {
      const holder = slotMod.enterLightSuiteSync({ label: 'test-holder', lockFile: tmpLock, priority: false });
      const quiet = slotMod.openQuietWindow({ lockFile: tmpLock, label: 'test-quiet', priority: false });
      try {
        const skipRes = await runNodeScript(
          [deployScript, '--dry', '--skip-vscode-parity', '--skip-experience-gate', '--dist', tmpDist],
          { ...baseTestEnv, ISABI_LIGHT_SUITES_WAIT_MS: '30000' }
        );
        assert.strictEqual(skipRes.code, 0, `Skip flag deploy_cf --dry failed: ${skipRes.stderr}\n${skipRes.stdout}`);
        assert.ok(skipRes.stdout.includes('atomic parity PASS'), 'Skip flag run must print atomic parity PASS');
        assert.ok(skipRes.durationMs < 5000, `Skip flag run took ${skipRes.durationMs}ms (must bypass browser slot wait)`);
        assert.ok(!/VS Code|Extension resources/.test(skipRes.stdout + skipRes.stderr), `No VS Code gate output expected:\n${skipRes.stdout}`);
        const seats = listSuiteSeatFiles(tmpLock).map((n) => fs.readFileSync(path.join(`${tmpLock}.suites`, n), 'utf8'));
        assert.strictEqual(seats.some((s) => s.includes('theo-deploy-gates')), false, 'A skipped gate takes no seat');
        console.log(`[PASS] 2/8 --skip-experience-gate bypassed browser slot (${skipRes.durationMs}ms); --skip-vscode-parity is ignored`);
      } finally {
        holder.leaveSync();
        quiet.endSync();
      }
    }

    // Test 3: no theo-hub sidebar needed. The retired gate stopped a deploy whose theo-hub had no resources/hub.html
    // ("Extension resources missing"); now the deploy plans the gate and queues for the seat.
    {
      const noSidebarHub = makeHubStub(path.join(tmpRoot, 'no-sidebar-hub'), tokenHub);
      assert.strictEqual(fs.existsSync(path.join(noSidebarHub, 'resources')), false);
      const lock = path.join(tmpRoot, 'no-sidebar.lock');
      const holder = slotMod.enterLightSuiteSync({ label: 'test-holder-no-sidebar', lockFile: lock, priority: false });
      try {
        const res = await runUntilSeatQueue(
          [deployScript, '--dry', '--dist', tmpDist],
          { ...baseTestEnv, THEO_HUB_ROOT: noSidebarHub, ISABI_BROWSER_SLOT_FILE: lock, ISABI_LIGHT_SUITES_WAIT_MS: '30000' },
          lock
        );
        assert.strictEqual(res.queued, true, `A theo-hub without resources/ must not stop the deploy (code ${res.code}):\n${res.stdout}\n${res.stderr}`);
        assert.ok(!(res.stdout + res.stderr).includes('Extension resources missing'), res.stderr);
      } finally {
        holder.leaveSync();
      }
      console.log('[PASS] 3/8 A theo-hub with no sidebar resources/ folder planned the gate and queued for the seat');
    }

    // Test 4: End-to-end deploy_cf.mjs --dry: one shared seat & non-preemption under contention
    let test4Record = null;
    {
      const logFile = `${tmpLock}.log`;
      const attemptOnce = async () => {
        try { fs.unlinkSync(logFile); } catch {}

        const p1 = spawnSlotWorker(slotPath, baseTestEnv, { label: 'peer-holder-p1', holdMs: 6000, delayMs: 0 });
        await p1.acquiredPromise;

        const deployPromise = runNodeScript([deployScript, '--dry', '--dist', tmpDist], baseTestEnv);

        // Wait until deploy_cf.mjs finishes buildDist/design-tokens and writes its waiting seat file
        assert.strictEqual(await waitForDeployQueue(tmpLock, 10000), true, 'deploy_cf.mjs must enter waiting queue behind P1');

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
      assert.ok(deployRes.stdout.includes(EXP_PASS), 'Experience gate PASS missing');
      assert.ok(!deployRes.stdout.includes('VS Code Extension vs PWA Parity Gate'), 'The retired VS Code gate must not run');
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
      assert.strictEqual(parityEntries.length, 0, 'Expected 0 theo-vscode-parity slot log entries');
      assert.strictEqual(expEntries.length, 0, 'Expected 0 separate theo-experience slot log entries');

      assert.ok(p2Res.acquiredData && p2Res.acquiredData.acquiredAt, 'Peer waiter P2 must record acquiredAt');
      assert.ok(
        p2Res.acquiredData.acquiredAt >= (deployRes.markers.experiencePassAt || 0),
        `P2 preempted the deploy before the experience gate finished (${p2Res.acquiredData.acquiredAt} < ${deployRes.markers.experiencePassAt})`
      );
      assert.strictEqual(listSuiteSeatFiles(tmpLock).length, 0, 'Expected 0 lingering seat files after deploy_cf.mjs --dry');
      assert.ok(deployRes.stdout.includes('Browser gate pass recorded'), 'The gate passed: the pass must be recorded');
      assert.strictEqual(listPassRecords(tmpPassDir).length, 1, 'Expected 1 recorded browser gate pass');
      test4Record = readPassRecord(tmpPassDir, listPassRecords(tmpPassDir)[0]);
      const rec = JSON.parse(fs.readFileSync(path.join(tmpPassDir, test4Record.name), 'utf8'));
      assert.deepStrictEqual(rec.gates, ['experience'], 'The record covers the experience gate alone');
      assert.ok(!('sidebar' in rec.parts), 'The record keys no sidebar');
      console.log(
        '[PASS] 4/8 End-to-end deploy_cf.mjs --dry acquired 1 theo-deploy-gates seat, ran the experience gate without preemption, cleaned up, and recorded the pass'
      );
    }

    // Test 5: a --redeploy on the same inputs (a bundle release) skips the gate, even with the seat held; a changed
    // theo-hub sidebar is no input, so it skips too.
    {
      const changedSidebarHub = makeHubStub(path.join(tmpRoot, 'changed-sidebar-hub'), tokenHub);
      fs.mkdirSync(path.join(changedSidebarHub, 'resources'), { recursive: true });
      fs.writeFileSync(path.join(changedSidebarHub, 'resources', 'hub.js'), '// a sidebar changed since the recorded pass\n');
      const runs = [
        { label: 'same inputs', env: {} },
        { label: 'sidebar changed', env: { THEO_HUB_ROOT: changedSidebarHub } }
      ];
      for (const r of runs) {
        const holder = slotMod.enterLightSuiteSync({ label: `test-holder-redeploy-${r.label}`, lockFile: tmpLock, priority: false });
        try {
          const res = await runNodeScript(
            [deployScript, '--dry', '--redeploy', '--dist', tmpDist],
            { ...baseTestEnv, ...r.env, ISABI_LIGHT_SUITES_WAIT_MS: '30000' }
          );
          assert.strictEqual(res.code, 0, `${r.label}: deploy_cf.mjs --dry --redeploy failed:\n${res.stdout}\n${res.stderr}`);
          assert.ok(
            res.stdout.includes('[deploy_cf:theo] Browser gate skipped: the experience gate passed'),
            `${r.label}: skip line missing:\n${res.stdout}`
          );
          assert.ok(res.stdout.includes('--force-browser-gates runs it anyway'), `${r.label}: the skip must say how to run the gate`);
          assert.ok(!res.stdout.includes(EXP_PASS), `${r.label}: the gate must not run on a remembered pass`);
          assert.ok(res.stdout.includes('atomic parity PASS'), `${r.label}: non-browser gates still run`);
          assert.ok(res.durationMs < 8000, `${r.label}: remembered pass took ${res.durationMs}ms (must not wait for the held seat)`);
          const seats = listSuiteSeatFiles(tmpLock).map((n) => fs.readFileSync(path.join(`${tmpLock}.suites`, n), 'utf8'));
          assert.strictEqual(seats.some((s) => s.includes('theo-deploy-gates')), false, `${r.label}: a skipped run takes no seat`);
          assertOnlyRecord(tmpPassDir, test4Record, `Test 5 ${r.label} (a skip leaves the pass as it was)`);
        } finally {
          holder.leaveSync();
        }
      }
      console.log('[PASS] 5/8 --redeploy on the same inputs skipped the gate with the seat held, a changed sidebar included');
    }

    // Test 6: no reuse without --redeploy, with --force-browser-gates, after a PWA file changes, under an override
    // that changes what the gate sees, with deploy_cf.mjs edited after start, or with a broken pass helper
    {
      const changedRepo = copyRepo(REPO_ROOT, path.join(tmpRoot, 'changed-repo'));
      fs.appendFileSync(path.join(changedRepo, 'js', 'app.js'), '\n// changed since the recorded pass\n');
      const brokenHelperScripts = path.join(tmpRoot, 'broken-helper', 'scripts');
      fs.mkdirSync(brokenHelperScripts, { recursive: true });
      for (const f of ['deploy_cf.mjs', '_gate_browser.cjs', 'verify_experience.cjs', 'verify_design_tokens.cjs']) {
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
      for (const f of ['deploy_cf.mjs', '_gate_browser.cjs', '_gate_pass_cache.cjs', 'verify_experience.cjs', 'verify_design_tokens.cjs']) {
        fs.copyFileSync(path.join(__dirname, f), path.join(selfEditScripts, f));
      }
      for (const dir of [brokenHelperScripts, selfEditScripts]) {
        fs.mkdirSync(path.join(dir, 'pwa_checks'));
        const check = 'pwa_checks/145-turn-rendering.cjs';
        fs.copyFileSync(path.join(__dirname, check), path.join(dir, check));
      }
      // The gate hashes its turn fixtures outside scripts too. Without both
      // files this case exercises a missing input instead of a changed deploy.
      for (const rel of ['test/turn-fixtures/cases.json','test/turn-rendering.test.cjs']) {
        const dst = path.resolve(selfEditScripts,'..',rel);
        fs.mkdirSync(path.dirname(dst),{recursive:true});
        fs.copyFileSync(path.join(REPO_ROOT,rel),dst);
      }
      const selfEditHub = makeHubStub(path.join(tmpRoot, 'self-edit-hub'), tokenHub);
      fs.mkdirSync(path.join(selfEditHub, 'test'), { recursive: true });
      fs.writeFileSync(
        path.join(selfEditHub, 'test', 'provider-parity-guard.cjs'),
        "require('fs').appendFileSync(process.env.THEO_TEST_TOUCH_FILE, '\\n// edited after this deploy started (verify_deploy_gate_sharing)\\n');\n" +
          "console.log('[stub] provider parity guard: deploy_cf.mjs edited after start');\n"
      );
      const cases = [
        { label: 'no --redeploy', args: ['--dry', '--dist', tmpDist], env: {}, says: '' },
        {
          label: '--redeploy --force-browser-gates',
          args: ['--dry', '--redeploy', '--force-browser-gates', '--dist', tmpDist],
          env: {},
          says: 'Browser gate runs: --force-browser-gates.'
        },
        {
          label: 'THEO_FORCE_BROWSER_GATES=1',
          args: ['--dry', '--redeploy', '--dist', tmpDist],
          env: { THEO_FORCE_BROWSER_GATES: '1' },
          says: 'Browser gate runs: --force-browser-gates.'
        },
        {
          label: 'PWA js/app.js changed',
          args: ['--dry', '--redeploy', '--root', changedRepo, '--dist', path.join(tmpRoot, 'changed-dist')],
          env: {},
          says: 'these changed: PWA files (js/app.js).'
        },
        // Overrides that change what the gate sees: a pass is neither reused nor recorded under them.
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
          label: 'deploy_cf.mjs edited after start',
          script: path.join(selfEditScripts, 'deploy_cf.mjs'),
          args: ['--dry', '--redeploy', '--root', REPO_ROOT, '--dist', tmpDist],
          env: { THEO_HUB_ROOT: selfEditHub, THEO_TEST_TOUCH_FILE: path.join(selfEditScripts, 'deploy_cf.mjs') },
          says: 'Browser gate runs: deploy_cf.mjs changed after this deploy started; no pass reused or recorded.'
        },
        // A broken pass helper never blocks a deploy: the gate just runs.
        {
          label: 'broken pass helper',
          script: path.join(brokenHelperScripts, 'deploy_cf.mjs'),
          args: ['--dry', '--redeploy', '--root', REPO_ROOT, '--dist', tmpDist],
          env: {},
          says: 'Browser gate runs: no pass helper (broken pass helper planted by verify_deploy_gate_sharing).'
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
          assert.ok(!res.stdout.includes('Browser gate skipped'), `${c.label}: must not skip`);
          if (c.says) assert.ok(res.stdout.includes(c.says), `${c.label}: expected "${c.says}" before the seat wait, got:\n${res.stdout}`);
          else assert.ok(!res.stdout.includes('Browser gate runs:'), `${c.label}: a plain deploy says nothing about passes`);
        } finally {
          holder.leaveSync();
        }
      }
      assertOnlyRecord(tmpPassDir, test4Record, 'Test 6 (killed runs record nothing)');
      console.log(
        '[PASS] 6/8 No remembered pass without --redeploy, with --force-browser-gates or THEO_FORCE_BROWSER_GATES, after a PWA change, under THEO_EXPERIENCE_BASELINE_ROOT or THEO_SHARED_CDP_WS, after a mid-run edit, or with a broken helper (each says why)'
      );
    }

    // Test 7: a gate that fails on inputs with a recorded pass forgets it, records nothing, and the --redeploy after it
    // runs the gate again. The broken PWA's inputs are given a pass first, as an earlier good run would have.
    {
      const passCache = require('./_gate_pass_cache.cjs');
      const { findEdgeBinary } = require('./_gate_browser.cjs');
      const brokenRepo = copyRepo(REPO_ROOT, path.join(tmpRoot, 'broken-repo'));
      const appJs = path.join(brokenRepo, 'js', 'app.js');
      fs.writeFileSync(
        appJs,
        "throw new Error('PWA broken on purpose by verify_deploy_gate_sharing Test 7');\n" + fs.readFileSync(appJs, 'utf8')
      );
      const brokenDist = path.join(tmpRoot, 'broken-dist');
      const brokenEnv = (n) => ({ ...baseTestEnv, ISABI_BROWSER_SLOT_FILE: path.join(tmpRoot, `broken-${n}.lock`) });
      const brokenArgs = (...extra) => [deployScript, '--dry', ...extra, '--root', brokenRepo, '--dist', brokenDist];

      // Stage the broken build (no browser), then seed a pass for exactly what the deploy will key.
      const staged = await runNodeScript(brokenArgs('--skip-experience-gate'), brokenEnv('stage'));
      assert.strictEqual(staged.code, 0, `Staging the broken PWA must pass the non-browser gates:\n${staged.stdout}\n${staged.stderr}`);
      const brokenInputs = passCache.computeGateInputs({ distDir: brokenDist, scriptsDir: __dirname, browserExe: findEdgeBinary() });
      const seed = () => passCache.recordGatePass(brokenInputs, { pwaVersion: 'seeded by Test 7' }, { dir: tmpPassDir });
      seed();
      const seeded = path.join(tmpPassDir, `theo-${brokenInputs.key}.json`);
      const forgotLine = `Browser gate pass ${brokenInputs.key.slice(0, 12)} forgotten: the gate failed on these inputs.`;

      // The seeded pass is for exactly these inputs: a plain --redeploy would skip on it.
      const stale = await runNodeScript(brokenArgs('--redeploy'), brokenEnv(0));
      assert.strictEqual(stale.code, 0, `The seeded pass must match the deploy's key:\n${stale.stdout}\n${stale.stderr}`);
      assert.ok(stale.stdout.includes('Browser gate skipped'), `The seeded pass must be found:\n${stale.stdout}`);

      // A forced run fails in the experience gate and forgets that pass.
      const forced = await runNodeScript(brokenArgs('--redeploy', '--force-browser-gates'), brokenEnv(1));
      const forcedOut = `${forced.stdout}\n${forced.stderr}`;
      assert.notStrictEqual(forced.code, 0, 'A PWA that throws at load must fail the forced deploy');
      assert.ok(!forcedOut.includes(EXP_PASS), `The experience gate must not pass a broken PWA:\n${forcedOut}`);
      assert.ok(forced.stderr.includes(forgotLine), forced.stderr);
      assert.ok(!forcedOut.includes('Browser gate pass recorded'), 'A failed gate records nothing');
      assert.strictEqual(fs.existsSync(seeded), false, 'The failed inputs lose their pass');

      // The next --redeploy of the same inputs runs the gate (and fails again).
      const next = await runNodeScript(brokenArgs('--redeploy'), brokenEnv(2));
      const nextOut = `${next.stdout}\n${next.stderr}`;
      assert.notStrictEqual(next.code, 0, 'The broken PWA still fails');
      assert.ok(next.stdout.includes('Browser gate runs: no pass for these inputs'), `Redeploy must run the gate, got:\n${next.stdout}`);
      assert.ok(!nextOut.includes('Browser gate skipped'), 'A failed gate is never skipped next time');
      assert.ok(!nextOut.includes('Browser gate pass recorded'), 'A failed gate records nothing');

      // A run that may not record (another experience baseline) still forgets the pass of the inputs it failed on.
      seed();
      const blocked = await runNodeScript(brokenArgs('--redeploy'), { ...brokenEnv(3), THEO_EXPERIENCE_BASELINE_ROOT: REPO_ROOT });
      const blockedOut = `${blocked.stdout}\n${blocked.stderr}`;
      assert.notStrictEqual(blocked.code, 0, 'The broken PWA fails under another baseline too');
      assert.ok(blocked.stdout.includes('no pass reused or recorded (THEO_EXPERIENCE_BASELINE_ROOT picks another baseline)'), blocked.stdout);
      assert.ok(!blockedOut.includes(EXP_PASS), `Must fail in the experience gate, got:\n${blockedOut}`);
      assert.ok(blocked.stderr.includes(forgotLine), blocked.stderr);
      assert.strictEqual(fs.existsSync(seeded), false, 'A run that may not record forgets the pass too');
      assertOnlyRecord(tmpPassDir, test4Record, 'Test 7');
      console.log(
        '[PASS] 7/8 A failing experience gate forgot the earlier pass for its inputs (forced and non-recording runs alike), recorded nothing, and the --redeploy after it ran the gate again'
      );
    }

    // Test 8: PWA edits made while the deploy waits for the seat are never recorded as passed. The deploy runs on a
    // copy of the repo (--root), so its js/app.js can be edited between the staging and the gate.
    {
      // A render-200 timing trip under peer load says nothing about the pass record, so only that exact failure is
      // retried (fresh copies each time) after the CPU settles, at most FULL_GATE_ATTEMPTS attempts.
      const attemptOnce = async (n) => {
        const movingRepo = copyRepo(REPO_ROOT, path.join(tmpRoot, `moving-repo-${n}`));
        // Keyed apart from Test 4: a failed attempt forgets the pass for its own inputs, never Test 4's.
        fs.appendFileSync(path.join(movingRepo, 'js', 'app.js'), '\n// Test 8 build, keyed apart from Test 4\n');
        const lock = path.join(tmpRoot, `moving-${n}.lock`);
        const holder = slotMod.enterLightSuiteSync({ label: `test-holder-moving-${n}`, lockFile: lock, priority: false });
        let released = false;
        try {
          const deployPromise = runNodeScript(
            [deployScript, '--dry', '--root', movingRepo, '--dist', path.join(tmpRoot, `moving-dist-${n}`)],
            { ...baseTestEnv, ISABI_BROWSER_SLOT_FILE: lock }
          );
          assert.strictEqual(await waitForDeployQueue(lock), true, 'deploy_cf.mjs must queue behind the held seat');
          fs.appendFileSync(path.join(movingRepo, 'js', 'app.js'), '\n// edited while the deploy waited for the browser seat\n');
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
      assert.strictEqual(res.code, 0, `The gate passes on the edited (harmless) files:\n${res.stdout}\n${res.stderr}`);
      assert.ok(res.stdout.includes(EXP_PASS), 'Experience gate PASS missing');
      assert.ok(
        res.stderr.includes('Browser gate pass not recorded: these changed while the browser gate ran: PWA files (js/app.js).'),
        `Expected the not-recorded warning naming the edit, got:\n${res.stderr}`
      );
      assert.ok(!res.stdout.includes('Browser gate pass recorded'), 'The pre-wait key must not be recorded');
      assertOnlyRecord(tmpPassDir, test4Record, 'Test 8');
      console.log('[PASS] 8/8 PWA edits during the seat wait left the pre-wait inputs unrecorded');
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
