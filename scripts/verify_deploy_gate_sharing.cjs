'use strict';

/**
 * Verifies shared _browser_slot and headless Chromium CDP reuse across deploy_cf.mjs gates:
 *   1. _gate_browser.cjs opens 1 seat + 1 browser, isolates BrowserContexts on the same origin,
 *      unregisters listeners, and cleans up temp profile + seat files on close.
 *   2. deploy_cf.mjs --dry --skip-vscode-parity --skip-experience-gate skips slot/browser completely.
 *   3. deploy_cf.mjs --dry fails fast on missing hub.html before waiting on the browser slot.
 *   4. deploy_cf.mjs --dry with both headless gates active acquires 1 theo-deploy-gates seat,
 *      runs both parity + experience gates without peer preemption in between, and leaks 0 seats.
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

  const baseTestEnv = {
    ...process.env,
    ISABI_BROWSER_SLOT_FILE: tmpLock,
    ISABI_BROWSER_SLOT: '',
    ISABI_LIGHT_SUITES_MAX: '1',
    ISABI_ON_BATTERY: '0',
    ISABI_QUIET_HOST: '0',
    ISABI_BROWSER_SLOT_PRIORITY: 'off',
    ISABI_LIGHT_SUITES_WAIT_MS: '60000'
  };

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
      console.log('[PASS] 1/4 BrowserContext same-origin localStorage isolation & 1-seat cleanup');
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
        console.log(`[PASS] 2/4 --skip-vscode-parity --skip-experience-gate bypassed browser slot (${skipRes.durationMs}ms)`);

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
        console.log(`[PASS] 3/4 Missing hub.html failed fast before browser slot wait (${failFastRes.durationMs}ms)`);
      } finally {
        holder.leaveSync();
        quiet.endSync();
      }
    }

    // Test 4: End-to-end deploy_cf.mjs --dry shared seat & non-preemption under contention
    {
      const logFile = `${tmpLock}.log`;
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
      console.log(
        `[PASS] 4/4 End-to-end deploy_cf.mjs --dry acquired 1 theo-deploy-gates seat, ran both gates without preemption, and cleaned up`
      );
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
