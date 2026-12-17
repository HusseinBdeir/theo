import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// This file as it was when the deploy started: a pass is keyed on the gate scripts read later, so an edit to this
// file in between must not be recorded as the code that ran (planBrowserGates).
const SELF_SHA256 = crypto.createHash('sha256').update(fs.readFileSync(fileURLToPath(import.meta.url))).digest('hex');
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');

function parseArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return String(process.argv[idx + 1] || '').trim();
  }
  return '';
}

const rawRoot = parseArgValue('--root');
const rawDist = parseArgValue('--dist');
const REPO_ROOT = rawRoot ? path.resolve(rawRoot) : DEFAULT_REPO_ROOT;
const DIST_DIR = rawDist ? path.resolve(rawDist) : path.join(REPO_ROOT, '.cf-dist');
const IS_DRY = process.argv.includes('--dry');
const SKIP_GATE = process.argv.includes('--skip-release-gate');
const IS_REDEPLOY = process.argv.includes('--redeploy');
const SKIP_LIVE = process.argv.includes('--skip-live-version-check');
// A --redeploy reuses a recorded pass of the browser gate on the same inputs (scripts/_gate_pass_cache.cjs); this
// runs it anyway.
const FORCE_BROWSER_GATES = process.argv.includes('--force-browser-gates') || process.env.THEO_FORCE_BROWSER_GATES === '1';
// The experience gate's render-200 reading at release (`render-200=<ratio>`), handed to pwa-release.py `complete`.
let RELEASE_SPEED_READING = '';

const EXPECTED_JS_ORDER = [
  'endpoints.js',
  'models.js',
  'dom-patch.js',
  'highlight.js',
  'transport.js',
  'sidebar.js',
  'inspector.js',
  'outline.js',
  'chat.js',
  'views.js',
  'orchestration-panel.js',
  'orchestration-controls.js',
  'orchestration-outcome.js',
  'orchestration-fleet.js',
  'app.js',
];

const EXACT_FILES = [
  'index.html',
  'reset.html',
  'recovery/reader.js',
  'recovery/reader.css',
  'recovery/index.html',
  'recovery/vault.mjs',
  'recovery/demo.theovault',
  'sw.js',
  'manifest.json',
  'favicon.ico',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'theo-hub-bundle.zip',
  'install.ps1',
  'assets/Sync-Apple-Health.shortcut',
  'assets/Voice-to-Plan.shortcut',
  'assets/Text-to-Plan.shortcut',
  'assets/Screenshot-to-Plan.shortcut',
  'command/index.html',
  'planner/index.html',
];

const ALLOW_DIRS = ['brand', 'css', 'js'];

function copyDirRecursive(relDir, copied) {
  const absDir = path.join(REPO_ROOT, relDir);
  if (!fs.existsSync(absDir)) return;
  for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
    const rel = path.posix.join(relDir, ent.name);
    if (ent.isDirectory()) {
      copyDirRecursive(rel, copied);
    } else if (ent.isFile()) {
      const src = path.join(REPO_ROOT, rel);
      const dst = path.join(DIST_DIR, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      copied.push(rel);
    }
  }
}

function buildDist() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });
  const copied = [];
  for (const rel of EXACT_FILES) {
    const src = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing required public file: ${rel}`);
    }
    const dst = path.join(DIST_DIR, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    copied.push(rel);
  }
  for (const dir of ALLOW_DIRS) {
    copyDirRecursive(dir, copied);
  }
  return copied;
}

function extractArrayLiteralEntries(src, constName) {
  const re = new RegExp(`const\\s+${constName}\\s*=\\s*\\[([\\s\\S]*?)\\];`);
  const m = src.match(re);
  if (!m) {
    throw new Error(`sw.js missing ${constName} array`);
  }
  return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
}

function verifyAtomicShellParity(repoRoot, distDir) {
  const indexSrc = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(repoRoot, 'sw.js'), 'utf8');
  const manifestSrc = fs.readFileSync(path.join(repoRoot, 'manifest.json'), 'utf8');
  const appJsSrc = fs.readFileSync(path.join(repoRoot, 'js', 'app.js'), 'utf8');

  const cacheMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]theo-remote-v(\d+(?:\.\d+)*)['"]/);
  if (!cacheMatch) {
    throw new Error('sw.js must define CACHE_NAME = "theo-remote-v<MAJOR.MINOR.PATCH>"');
  }
  if (!/^\d+\.\d+\.\d+$/.test(cacheMatch[1])) {
    throw new Error(`sw.js version ${cacheMatch[1]} is not MAJOR.MINOR.PATCH; bump with memory/Admin/pwa-version.py`);
  }
  const expectedVer = cacheMatch[1];

  const versionChecks = [
    ['index.html', indexSrc, /\?v=(\d+(?:\.\d+)*)/g],
    ['sw.js', swSrc, /\?v=(\d+(?:\.\d+)*)/g],
    ['manifest.json', manifestSrc, /\?v=(\d+(?:\.\d+)*)/g],
    ['js/app.js registerServiceWorker', appJsSrc, /serviceWorker\s*\.register\(\s*['"]sw\.js\?v=(\d+(?:\.\d+)*)['"]/g],
  ];
  for (const [label, src, re] of versionChecks) {
    const matches = [...src.matchAll(re)];
    if (matches.length === 0) {
      throw new Error(`Missing ?v=${expectedVer} version tag in ${label}`);
    }
    for (const m of matches) {
      if (m[1] !== expectedVer) {
        throw new Error(`Atomic ?v= mismatch in ${label}: found v=${m[1]}, expected v=${expectedVer}`);
      }
    }
  }

  const manifestObj = JSON.parse(manifestSrc);
  const icons = Array.isArray(manifestObj.icons) ? manifestObj.icons : [];
  if (icons.length === 0) {
    throw new Error('manifest.json must declare icons');
  }
  for (const ic of icons) {
    if (!String(ic?.src || '').includes(`?v=${expectedVer}`)) {
      throw new Error(`manifest.json icon "${ic?.src}" missing ?v=${expectedVer}`);
    }
  }

  const jsDir = path.join(repoRoot, 'js');
  const diskJsFiles = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort();
  for (const reqMod of EXPECTED_JS_ORDER) {
    if (!diskJsFiles.includes(reqMod)) {
      throw new Error(`Missing expected js module on disk: js/${reqMod}`);
    }
  }

  const htmlScriptMatches = [...indexSrc.matchAll(/<script\s+src="js\/([^"?]+)\?v=(\d+(?:\.\d+)*)"><\/script>/g)];
  const htmlJsOrder = htmlScriptMatches.map((m) => m[1]);
  for (const m of htmlScriptMatches) {
    if (m[2] !== expectedVer) {
      throw new Error(`index.html script js/${m[1]} has ?v=${m[2]}, expected ?v=${expectedVer}`);
    }
  }

  const coreShell = extractArrayLiteralEntries(swSrc, 'CORE_SHELL');
  const optionalShell = extractArrayLiteralEntries(swSrc, 'OPTIONAL_SHELL');
  const swCoreJsFiles = coreShell
    .map((entry) => {
      const m = entry.match(/^\.\/js\/([^"?]+)\?v=(\d+(?:\.\d+)*)$/);
      return m ? { file: m[1], ver: m[2] } : null;
    })
    .filter(Boolean);

  for (const entry of swCoreJsFiles) {
    if (entry.ver !== expectedVer) {
      throw new Error(`sw.js CORE_SHELL ./js/${entry.file} has ?v=${entry.ver}, expected ?v=${expectedVer}`);
    }
  }

  const htmlJsSet = new Set(htmlJsOrder);
  const swJsSet = new Set(swCoreJsFiles.map((e) => e.file));
  for (const f of diskJsFiles) {
    if (!htmlJsSet.has(f)) {
      throw new Error(`Unreferenced JS file on disk missing from index.html: js/${f}`);
    }
    if (!swJsSet.has(f)) {
      throw new Error(`Unreferenced JS file on disk missing from sw.js CORE_SHELL: js/${f}`);
    }
  }
  for (const f of htmlJsSet) {
    if (!diskJsFiles.includes(f)) {
      throw new Error(`index.html references missing file: js/${f}`);
    }
  }
  for (const f of swJsSet) {
    if (!diskJsFiles.includes(f)) {
      throw new Error(`sw.js CORE_SHELL references missing file: js/${f}`);
    }
  }

  if (
    htmlJsOrder.length !== EXPECTED_JS_ORDER.length ||
    EXPECTED_JS_ORDER.some((name, idx) => htmlJsOrder[idx] !== name)
  ) {
    throw new Error(
      `index.html JS load order must be [${EXPECTED_JS_ORDER.join(', ')}], got [${htmlJsOrder.join(', ')}]`
    );
  }

  for (const shellEntry of [...coreShell, ...optionalShell]) {
    let rel = shellEntry.replace(/^\.\//, '').split('?')[0];
    if (!rel) rel = 'index.html';
    const stagedPath = path.join(distDir, rel);
    if (!fs.existsSync(stagedPath) || !fs.statSync(stagedPath).isFile()) {
      throw new Error(`sw.js shell entry "${shellEntry}" missing in staged dist (${rel})`);
    }
  }

  const swStaged = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8');
  new vm.Script(swStaged, { filename: 'sw.js' });
  for (const f of diskJsFiles) {
    const jsStaged = fs.readFileSync(path.join(distDir, 'js', f), 'utf8');
    new vm.Script(jsStaged, { filename: `js/${f}` });
  }

  return { expectedVer, jsCount: diskJsFiles.length };
}

// theo-hub's static provider-parity guard (Antigravity vs Claude Code): THEO_HUB_ROOT, the sibling ../theo-hub, then
// ~/bhfirms/theo-hub; a missing checkout stops the deploy rather than skipping the check.
function resolveProviderParityGuard() {
  const rel = path.join('test', 'provider-parity-guard.cjs');
  const cands = [
    process.env.THEO_HUB_ROOT ? path.resolve(process.env.THEO_HUB_ROOT) : '',
    path.resolve(REPO_ROOT, '..', 'theo-hub'),
    path.resolve(__dirname, '..', '..', 'theo-hub'),
    path.join(os.homedir(), 'bhfirms', 'theo-hub'),
  ].filter(Boolean);
  for (const c of cands) {
    if (fs.existsSync(path.join(c, rel))) return path.join(c, rel);
  }
  throw new Error(
    `Provider parity guard not found (${rel} under ${cands.join(', ')}). Update the theo-hub checkout or set THEO_HUB_ROOT.`
  );
}

const copied = buildDist();
const parity = verifyAtomicShellParity(REPO_ROOT, DIST_DIR);
// Independent read-only checks. Wait for both before requesting a browser seat,
// including on a redeploy of a Hub archive or an installer-only change.
function runStaticGate(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(path.basename(args[0]) + ' failed (' + (signal || code) + ')'));
    });
  });
}
const providerGuard = resolveProviderParityGuard();
const staticResults = await Promise.allSettled([
  runStaticGate([path.join(__dirname, 'verify_design_tokens.cjs'), '--root', REPO_ROOT]),
  runStaticGate([providerGuard, '--pwa-root', REPO_ROOT, '--require-clean-hub'])
]);
for (const result of staticResults) if (result.status === 'rejected') throw result.reason;
// The browser gate is the experience gate. The VS Code sidebar parity gate (verify_vscode_parity.cjs) was retired on
// 2026-12-12, when the owner stopped using VS Code: the phone app is no longer compared with the sidebar, and nothing
// here reads theo-hub's resources/ folder. An old --skip-vscode-parity flag is ignored.
const expScript = path.join(__dirname, 'verify_experience.cjs');
const SKIP_EXPERIENCE_GATE = process.argv.includes('--skip-experience-gate');
// Since the VS Code gate left, the experience gate is the only check that renders the PWA: a live deploy never drops
// it silently. A checkout without it is broken (refused); an explicit skip is said out loud.
if (!IS_DRY && !SKIP_EXPERIENCE_GATE && !fs.existsSync(expScript)) {
  console.error(`[deploy_cf:theo] ${expScript} is missing: not deploying without the browser gate.`);
  process.exit(1);
}
if (!IS_DRY && SKIP_EXPERIENCE_GATE) {
  console.warn('[deploy_cf:theo] WARNING: --skip-experience-gate: this live deploy is not checked in a browser at all.');
}
const wantExperienceGate = !SKIP_EXPERIENCE_GATE && fs.existsSync(expScript);

// Whether this run may reuse, or later record, a pass of the browser gate (scripts/_gate_pass_cache.cjs). Only a run
// on inputs this file can key is remembered; only a --redeploy reuses one. A run that may not record still keys its
// inputs (forgetInputs), so a gate failing on them forgets their pass. A missing helper never stops a deploy: the
// gate just runs.
function planBrowserGates({ findEdgeBinary }) {
  const say = (text) => `[deploy_cf:theo] Browser gate runs: ${text}.`;
  let passCache = null;
  try {
    passCache = require('./_gate_pass_cache.cjs');
  } catch (err) {
    return { skip: false, inputs: null, forgetInputs: null, passCache: null, keyOf: null, message: IS_REDEPLOY ? say(`no pass helper (${err.message})`) : '' };
  }
  const keyOf = (distDir) =>
    passCache.computeGateInputs({
      distDir,
      stagedFiles: copied,
      scriptsDir: __dirname,
      browserExe: findEdgeBinary()
    });
  // Keyed on the staged copy, the bytes this deploy uploads.
  let staged = null;
  let keyError = '';
  try {
    staged = keyOf(DIST_DIR);
  } catch (err) {
    keyError = err.message;
  }
  const plan = (fields) => ({ skip: false, inputs: null, forgetInputs: staged, passCache, keyOf, message: '', ...fields });
  const blockers = [];
  if (process.env.THEO_EXPERIENCE_BASELINE_ROOT) blockers.push('THEO_EXPERIENCE_BASELINE_ROOT picks another baseline');
  if (process.env.THEO_SHARED_CDP_WS) blockers.push('THEO_SHARED_CDP_WS borrows a browser of unknown version');
  if (blockers.length) return plan({ message: IS_REDEPLOY ? say(`no pass reused or recorded (${blockers.join('; ')})`) : '' });
  if (!staged) return plan({ message: IS_REDEPLOY ? say(`their inputs could not be read (${keyError})`) : '' });
  if ((staged.files.gates || {})['deploy_cf.mjs'] !== SELF_SHA256) {
    return plan({ message: IS_REDEPLOY ? say('deploy_cf.mjs changed after this deploy started; no pass reused or recorded') : '' });
  }
  if (!IS_REDEPLOY) return plan({ inputs: staged });
  if (FORCE_BROWSER_GATES) return plan({ inputs: staged, message: say('--force-browser-gates') });
  try {
    const found = passCache.findGatePass(staged);
    if (found.pass) {
      return plan({
        skip: true,
        inputs: staged,
        message: `[deploy_cf:theo] Browser gate skipped: ${passCache.describePass(found.pass)}. --force-browser-gates runs it anyway.`
      });
    }
    return plan({ inputs: staged, message: say(found.reason) });
  } catch (err) {
    return plan({ inputs: staged, message: say(`the recorded passes could not be read (${err.message})`) });
  }
}

// After the gate passed: key again what it was served (the repo files, not the staged copy, plus the browser), and
// record only when that matches the key taken before the seat wait.
function recordBrowserGatePass(gatePlan, { gateRunMs }) {
  let res;
  try {
    res = gatePlan.passCache.recordIfUnchanged({
      before: gatePlan.inputs,
      recompute: () => gatePlan.keyOf(REPO_ROOT),
      meta: { pwaVersion: parity.expectedVer, redeploy: IS_REDEPLOY, gateRunMs }
    });
  } catch (err) {
    res = { warn: true, line: `Browser gate pass not recorded (${err.message}); the next --redeploy runs the gate again.` };
  }
  (res.warn ? console.warn : console.log)(`[deploy_cf:theo] ${res.line}`);
}

// The gate failed: forget the pass for the staged inputs and for what the gate was served (the repo), so the latest
// result is what a --redeploy sees. Forgetting too much only costs a rerun. Never throws.
function forgetBrowserGatePasses(gatePlan) {
  if (!gatePlan.passCache) return;
  const targets = [gatePlan.forgetInputs];
  try {
    if (gatePlan.keyOf) targets.push(gatePlan.keyOf(REPO_ROOT));
  } catch {}
  const seen = new Set();
  for (const t of targets) {
    if (!t || !t.key || seen.has(t.key)) continue;
    seen.add(t.key);
    let res;
    try {
      res = gatePlan.passCache.forgetGatePass(t);
    } catch (err) {
      res = { removed: false, error: err.message };
    }
    const k = t.key.slice(0, 12);
    if (res && res.removed) console.warn(`[deploy_cf:theo] Browser gate pass ${k} forgotten: the gate failed on these inputs.`);
    else if (res && res.error) {
      console.warn(`[deploy_cf:theo] Browser gate pass ${k} could not be forgotten (${res.error}): run the next --redeploy with --force-browser-gates.`);
    }
  }
}

// The release gate's checks before the browser gate (minutes), not only at `acquire` after it (owner 2026-12-10,
// "reserve the version number ... so parallel sessions can't take the same one"): a checkout behind origin/main, a
// number not above the stamped or live release, or a number another session reserved with pwa-version.py bump stops
// here. `acquire` runs them again at the end, as before.
if (!IS_DRY) {
  try {
    runReleaseGate('preflight');
  } catch (err) {
    const why = err && typeof err.status === 'number' ? `pwa-release.py exit ${err.status}; its reason is above` : String(err?.message || err);
    console.error(`[deploy_cf:theo] The release gate refused this deploy before the browser gate (${why}).`);
    process.exit(1);
  }
}

if (wantExperienceGate) {
  const { openGateBrowserSession, findEdgeBinary } = require('./_gate_browser.cjs');
  const expMod = require(expScript);
  const gatePlan = planBrowserGates({ findEdgeBinary });
  if (gatePlan.message) console.log(gatePlan.message);
  if (!gatePlan.skip) {
    const gateStartedAt = Date.now();
    // One browser seat (label theo-deploy-gates, as peers' slot logs know it), held for the whole gate.
    const sharedGateBrowser = await openGateBrowserSession({
      label: 'theo-deploy-gates',
      rootDir: REPO_ROOT,
      userDataPrefix: 'theo-deploy-edge-'
    });
    try {
      try {
        const expRes = await expMod.runExperienceGate({
          rootDir: REPO_ROOT,
          cdp: sharedGateBrowser.cdp,
          skipBrowserSlot: true
        });
        const r = expRes && expRes.render200;
        if (r && Number.isFinite(r.ratio) && r.ratio > 0) RELEASE_SPEED_READING = `render-200=${r.ratio}`;
      } finally {
        await sharedGateBrowser.close();
      }
    } catch (err) {
      // The latest run on these inputs failed: a pass recorded for them earlier must not let a --redeploy skip.
      try {
        forgetBrowserGatePasses(gatePlan);
      } catch {}
      throw err;
    }
    // The gate threw nothing (a failed gate throws, so this line is never reached on a failure): remember what it
    // was shown, so a bundle --redeploy of the same PWA can skip it.
    if (gatePlan.inputs) {
      recordBrowserGatePass(gatePlan, { gateRunMs: Date.now() - gateStartedAt });
    }
  }
}
// The HTTPS installer is a new PC's trust anchor until it has a pairing key.
// Pin this release's ZIP after browser checks so cached inputs still include
// the full installer source and remain independent of the Hub payload.
const installerPath = path.join(DIST_DIR, 'install.ps1');
const installerSource = fs.readFileSync(installerPath, 'utf8');
const pin = '__THEO_HUB_SHA256__';
if (installerSource.split(pin).length !== 2) throw new Error('Missing or ambiguous Hub installer digest placeholder');
const hubHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(DIST_DIR, 'theo-hub-bundle.zip'))).digest('hex');
fs.writeFileSync(installerPath, installerSource.replace(pin, hubHash), 'utf8');

console.log(
  `[deploy_cf:theo] Staged ${copied.length} allowlisted public files into ${path.relative(REPO_ROOT, DIST_DIR) || '.cf-dist'} (atomic parity PASS: v${parity.expectedVer}, ${parity.jsCount} JS modules):`
);
for (const f of copied) console.log(`  + ${f}`);

if (IS_DRY) {
  console.log('[deploy_cf:theo] --dry mode: skipping wrangler deploy.');
  process.exit(0);
}

// A release lands above what is live: a version number never repeats or goes back
// (rules: python ~/bhfirms/memory/Admin/pwa-version.py rules). --redeploy allows the same number again.
const LIVE_SW_URL = 'https://theo.husseinbdeir.workers.dev/sw.js';
const verParts = (v) => {
  const p = String(v).split('.').map((x) => Number(x));
  while (p.length < 3) p.push(0);
  return p;
};
const verCmp = (a, b) => {
  const x = verParts(a);
  const y = verParts(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
if (!process.argv.includes('--skip-live-version-check')) {
  let liveVer = '';
  try {
    const res = await fetch(LIVE_SW_URL, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    const m = (await res.text()).match(/CACHE_NAME\s*=\s*['"]theo-remote-v(\d+(?:\.\d+)*)['"]/);
    liveVer = m ? m[1] : '';
  } catch {
    liveVer = '';
  }
  if (!liveVer) {
    console.error(`[deploy_cf:theo] Cannot read the live version from ${LIVE_SW_URL}; not deploying blind (--skip-live-version-check only for a first deploy).`);
    process.exit(1);
  }
  const cmp = verCmp(parity.expectedVer, liveVer);
  if (cmp < 0 || (cmp === 0 && !process.argv.includes('--redeploy'))) {
    console.error(`[deploy_cf:theo] v${parity.expectedVer} is not above live v${liveVer}: another release went out first. Rebase onto origin/main and bump with memory/Admin/pwa-version.py.`);
    process.exit(1);
  }
  console.log(`[deploy_cf:theo] Version check: v${parity.expectedVer} is above live v${liveVer}.`);
}

const UNDICI_INIT_JS =
  'fetch("http://127.0.0.1:1",{signal:AbortSignal.abort()}).catch(()=>{});' +
  'const s1=Symbol.for("undici.globalDispatcher.1"),s2=Symbol.for("undici.globalDispatcher.2"),A=globalThis[s1]&&globalThis[s1].constructor;' +
  'if(A){const a=new A({connect:{timeout:60000,autoSelectFamily:false},headersTimeout:60000,bodyTimeout:120000});globalThis[s1]=a;globalThis[s2]=a;}';

function buildWranglerEnv() {
  const cur = String(process.env.NODE_OPTIONS || '').trim();
  const extra = [];
  if (!/--dns-result-order\b/.test(cur)) extra.push('--dns-result-order=ipv4first');
  if (!/--no-network-family-autoselection\b/.test(cur)) extra.push('--no-network-family-autoselection');
  if (!/undici\.globalDispatcher/.test(cur)) {
    extra.push(`--import=data:text/javascript,${encodeURIComponent(UNDICI_INIT_JS)}`);
  }
  return {
    ...process.env,
    CI: process.env.CI || '1',
    NODE_OPTIONS: [...extra, cur].filter(Boolean).join(' '),
  };
}

function runWranglerDeploy(wranglerBin, cwd) {
  const env = buildWranglerEnv();
  const retryDelays = [3000, 8000];
  const transientRe = /UND_ERR_|fetch failed|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENOTFOUND|socket hang up|\bstatus(?:\s*code)?\s*[:=]?\s*50[234]\b|\[code:\s*(?:5\d\d|8000000)\]/i;
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    const res = spawnSync(wranglerBin, ['deploy'], {
      cwd,
      env,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    const code = res.status ?? (res.error ? 1 : 0);
    if (code === 0) return;
    const out = `${res.stdout || ''}\n${res.stderr || ''}\n${res.error?.message || ''}`;
    if (!transientRe.test(out) || attempt >= retryDelays.length) {
      throw new Error(`wrangler deploy exited with status ${code || 1}`);
    }
    const waitMs = retryDelays[attempt];
    console.warn(`[deploy_cf:theo] Transient network/5xx error; retrying wrangler deploy in ${waitMs}ms...`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
  }
}

function findPythonBin() {
  for (const cand of ['C:\\Users\\hbdei\\.local\\python312\\python.exe', 'C:\\Python314\\python.exe', 'python']) {
    if (cand === 'python' || fs.existsSync(cand)) return cand;
  }
  return 'python';
}

function resolveReleaseScript() {
  const cands = [
    process.env.THEO_PWA_RELEASE_PY,
    path.resolve(REPO_ROOT, '..', 'memory', 'Admin', 'pwa-release.py'),
    path.join(os.homedir(), 'bhfirms', 'memory', 'Admin', 'pwa-release.py'),
  ].filter(Boolean);
  return cands.find((p) => fs.existsSync(p)) || '';
}

// A flag is passed only when this PC's pwa-release.py knows it (the memory vault may not have brought a newer copy
// yet): an unknown flag would fail `complete` after the deploy and leave the release unstamped.
function releaseScriptKnows(script, flag) {
  try {
    return fs.readFileSync(script, 'utf8').includes(`"${flag}"`);
  } catch {
    return false;
  }
}

function runReleaseGate(action, extra = {}) {
  if (SKIP_GATE) return;
  const script = resolveReleaseScript();
  if (!script) throw new Error('Cannot locate memory/Admin/pwa-release.py (pass --skip-release-gate only for emergency bootstrap)');
  const args = [script, action, 'theo'];
  if (action !== 'abort') args.push('--dir', REPO_ROOT);
  if (IS_REDEPLOY) args.push('--redeploy');
  if ((action === 'acquire' || action === 'preflight') && SKIP_LIVE) args.push('--skip-live-check');
  // The render-200 reading at release rides with the strict check queued after it (pwa-release.py `speed-run`).
  if (action === 'complete' && RELEASE_SPEED_READING && releaseScriptKnows(script, '--speed-reading')) {
    args.push('--speed-reading', RELEASE_SPEED_READING);
  }
  if (action === 'abort' && extra.why && releaseScriptKnows(script, '--why')) {
    args.push('--why', String(extra.why).split(/\r?\n/)[0].slice(0, 140));
  }
  execFileSync(findPythonBin(), args, { cwd: REPO_ROOT, stdio: 'inherit' });
}

const localWrangler = path.join(REPO_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
const wranglerBin = fs.existsSync(localWrangler) ? localWrangler : 'wrangler';
let _gateHeld = false;
function _abortOnSignal(sig) {
  if (_gateHeld) {
    _gateHeld = false;
    try { runReleaseGate('abort'); } catch (_) {}
  }
  process.exit(sig === 'SIGINT' ? 130 : 143);
}
process.on('SIGINT', () => _abortOnSignal('SIGINT'));
process.on('SIGTERM', () => _abortOnSignal('SIGTERM'));
runReleaseGate('acquire');
_gateHeld = true;
try {
  runWranglerDeploy(wranglerBin, REPO_ROOT);
} catch (err) {
  _gateHeld = false;
  try { runReleaseGate('abort', { why: `Deploy failed: ${err?.message || err}` }); } catch (_) {}
  console.error(err?.message || err);
  process.exit(1);
}
_gateHeld = false;
runReleaseGate('complete');
