'use strict';

/**
 * Unit checks for scripts/_gate_pass_cache.cjs (no browser, no network):
 *   1. The key ignores theo-hub-bundle.zip and moves with every PWA file, gate module and browser; it covers the
 *      experience gate alone and reads nothing from theo-hub (the VS Code parity gate was retired 2026-12-12).
 *   2. The gate-script set follows ./ requires and imports, ignores ../ modules, and refuses a missing entry.
 *   3. A recorded pass is found for the same inputs only: never once expired, dated ahead, tampered, partial, corrupt
 *      or from the two-gate schema 1.
 *   4. A miss names what changed since the newest pass; records are written atomically and pruned.
 * deploy_cf.mjs wiring (skip on --redeploy only, record after the gate) is checked end to end in
 * verify_deploy_gate_sharing.cjs.
 */

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cache = require('./_gate_pass_cache.cjs');

const DAY = 24 * 60 * 60 * 1000;
let passed = 0;

function check(label, fn) {
  fn();
  passed += 1;
  console.log(`[PASS] ${passed}. ${label}`);
}

function write(fp, text) {
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, text);
}

// The experience gate stand-in loads a ./ helper (which loads another), a ../ module and names a missing file only in
// a comment, so the module walk is tested through the one gate that is left.
const EXP_SRC = "require('./_gate_browser.cjs');\nrequire('./_helper');\nrequire('../theo-hub/resources/hub.js');\n// require('./not_there.cjs')\n";

function makeFixture(root) {
  const dist = path.join(root, 'dist');
  write(path.join(dist, 'index.html'), '<!doctype html><title>THEO</title>');
  write(path.join(dist, 'js', 'app.js'), 'console.log("app");\n');
  write(path.join(dist, 'css', 'theo.css'), 'body{margin:0}\n');
  write(path.join(dist, 'theo-hub-bundle.zip'), 'bundle-1');
  const scripts = path.join(root, 'scripts');
  write(path.join(scripts, 'deploy_cf.mjs'), "const { x } = require('./_gate_browser.cjs');\nimport y from './_helper_esm.mjs';\n");
  write(path.join(scripts, '_gate_pass_cache.cjs'), '// cache\n');
  write(path.join(scripts, 'verify_experience.cjs'), EXP_SRC);
  write(path.join(scripts, '_gate_browser.cjs'), '// browser\n');
  write(path.join(scripts, '_helper.cjs'), "await import('./_nested.cjs');\n");
  write(path.join(scripts, '_nested.cjs'), '// nested\n');
  write(path.join(scripts, '_helper_esm.mjs'), '// esm\n');
  write(path.join(scripts, 'unrelated.cjs'), '// not loaded by any gate\n');
  // An old checkout can still hold the retired VS Code parity gate: it is not gate code any more.
  write(path.join(scripts, 'verify_vscode_parity.cjs'), "require('./_helper');\nrequire('../theo-hub/resources/hub.js');\n");
  const exe = path.join(root, 'Edge', 'Application', 'msedge.exe');
  write(exe, 'edge-binary-v158');
  fs.mkdirSync(path.join(root, 'Edge', 'Application', '158.0.4370.61'), { recursive: true });
  const staged = ['index.html', 'js/app.js', 'css/theo.css', 'theo-hub-bundle.zip'];
  return { dist, scripts, exe, staged };
}

const FIXED_SYSTEM = Object.freeze({ platform: 'win32', release: '10.0.26300', fonts: 'f'.repeat(64), fontCount: 300 });

function inputsOf(fx, extra = {}) {
  return cache.computeGateInputs({
    distDir: fx.dist,
    stagedFiles: fx.staged,
    scriptsDir: fx.scripts,
    browserExe: fx.exe,
    system: FIXED_SYSTEM,
    ...extra
  });
}

function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-gate-pass-'));
  const passes = path.join(root, 'passes');
  try {
    const fx = makeFixture(root);
    const base = inputsOf(fx);

    check('only a pin matching the staged archive shares the installer template pass', () => {
      const bundle = path.join(fx.dist, 'theo-hub-bundle.zip');
      const installer = path.join(fx.dist, 'install.ps1');
      const digest = require('crypto').createHash('sha256').update(fs.readFileSync(bundle)).digest('hex');
      const key = () => inputsOf(fx, { stagedFiles: [...fx.staged, 'install.ps1'] }).key;
      const template = "$expected = '__THEO_HUB_SHA256__'";
      write(installer, template);
      const before = key();
      write(installer, template.replace('__THEO_HUB_SHA256__', digest));
      assert.strictEqual(key(), before);
      write(installer, template.replace('__THEO_HUB_SHA256__', '0'.repeat(64)));
      assert.notStrictEqual(key(), before);
      write(installer, template.replace('__THEO_HUB_SHA256__', digest) + '# edited');
      assert.notStrictEqual(key(), before);
      fs.unlinkSync(installer);
    });

    check('public-turn browser fixtures and contract changes invalidate reuse', () => {
      const gate = path.join(fx.scripts, 'pwa_checks', '145-turn-rendering.cjs');
      const sample = path.join(fx.scripts, '../test/turn-fixtures/cases.json');
      const contract = path.join(fx.scripts, '../test/turn-rendering.test.cjs');
      write(gate, '// browser parity');
      write(sample, '[]');
      write(contract, '// contract');
      write(path.join(fx.scripts, 'verify_experience.cjs'), EXP_SRC + "require('./pwa_checks/145-turn-rendering.cjs');");
      const before = inputsOf(fx).key;
      write(sample, '[{}]');
      const after = inputsOf(fx).key;
      assert.notStrictEqual(after, before);
      write(contract, '// updated contract');
      assert.notStrictEqual(inputsOf(fx).key, after);
      write(path.join(fx.scripts, 'verify_experience.cjs'), EXP_SRC);
    });

    check('the key is stable and ignores theo-hub-bundle.zip', () => {
      assert.match(base.key, /^[0-9a-f]{64}$/);
      assert.strictEqual(inputsOf(fx).key, base.key);
      write(path.join(fx.dist, 'theo-hub-bundle.zip'), 'bundle-2, a new theo-hub release');
      assert.strictEqual(inputsOf(fx).key, base.key, 'a new bundle alone must keep the key');
      assert.ok(!Object.keys(base.files.pwa).includes('theo-hub-bundle.zip'));
      assert.deepStrictEqual(Object.keys(base.files.pwa), ['css/theo.css', 'index.html', 'js/app.js']);
    });

    check('a changed, added or removed PWA file moves the key', () => {
      write(path.join(fx.dist, 'js', 'app.js'), 'console.log("app v2");\n');
      assert.notStrictEqual(inputsOf(fx).key, base.key);
      write(path.join(fx.dist, 'js', 'app.js'), 'console.log("app");\n');
      assert.strictEqual(inputsOf(fx).key, base.key);
      write(path.join(fx.dist, 'js', 'extra.js'), '1;');
      assert.notStrictEqual(inputsOf(fx, { stagedFiles: [...fx.staged, 'js/extra.js'] }).key, base.key);
      assert.notStrictEqual(inputsOf(fx, { stagedFiles: fx.staged.filter((f) => f !== 'css/theo.css') }).key, base.key);
      // Walking the folder (no staged list) sees the extra file too.
      assert.notStrictEqual(inputsOf(fx, { stagedFiles: null }).key, base.key);
      fs.rmSync(path.join(fx.dist, 'js', 'extra.js'));
      assert.strictEqual(inputsOf(fx, { stagedFiles: null }).key, base.key);
    });

    check('the experience gate alone is keyed; nothing from theo-hub or the retired VS Code gate is read', () => {
      assert.deepStrictEqual([...cache.REQUIRED_GATES], ['experience']);
      assert.ok(!cache.GATE_SCRIPT_ENTRIES.includes('verify_vscode_parity.cjs'), 'the retired gate is no entry');
      assert.deepStrictEqual(Object.keys(base.parts), ['pwa', 'gates', 'browser', 'system']);
      assert.deepStrictEqual(Object.keys(base.files), ['pwa', 'gates']);
      // An older caller that still passes the sidebar folder gets the same key: the folder is never read.
      assert.strictEqual(inputsOf(fx, { hubResourcesDir: path.join(root, 'no-such-hub', 'resources') }).key, base.key);
      write(path.join(fx.scripts, 'verify_vscode_parity.cjs'), '// the retired gate, edited\n');
      assert.strictEqual(inputsOf(fx).key, base.key, 'the retired gate script is not gate code');
    });

    check('the gate-script set follows ./ loads, skips ../ and comments that name missing files', () => {
      assert.deepStrictEqual(cache.collectGateScripts(fx.scripts), [
        '_gate_browser.cjs',
        '_gate_pass_cache.cjs',
        '_helper.cjs',
        '_helper_esm.mjs',
        '_nested.cjs',
        'deploy_cf.mjs',
        'verify_experience.cjs'
      ]);
      write(path.join(fx.scripts, '_nested.cjs'), '// nested v2\n');
      assert.notStrictEqual(inputsOf(fx).key, base.key, 'a module two loads deep is gate code');
      write(path.join(fx.scripts, '_nested.cjs'), '// nested\n');
      write(path.join(fx.scripts, 'unrelated.cjs'), '// changed, still not gate code\n');
      assert.strictEqual(inputsOf(fx).key, base.key);
      write(path.join(fx.scripts, 'verify_experience.cjs'), `${EXP_SRC}// baseline moved\n`);
      assert.notStrictEqual(inputsOf(fx).key, base.key, 'a gate script edit (its pinned baseline included) moves the key');
      write(path.join(fx.scripts, 'verify_experience.cjs'), EXP_SRC);
      assert.strictEqual(inputsOf(fx).key, base.key);
      fs.renameSync(path.join(fx.scripts, 'verify_experience.cjs'), path.join(fx.scripts, 'verify_experience.off'));
      assert.throws(() => inputsOf(fx), /gate script missing: scripts\/verify_experience\.cjs/);
      fs.renameSync(path.join(fx.scripts, 'verify_experience.off'), path.join(fx.scripts, 'verify_experience.cjs'));
    });

    check('the real deploy gate scripts are all keyed; the retired VS Code gate is gone', () => {
      const real = cache.collectGateScripts(__dirname);
      for (const f of ['deploy_cf.mjs', '_gate_pass_cache.cjs', '_gate_browser.cjs', 'verify_experience.cjs']) {
        assert.ok(real.includes(f), `real gate script set misses ${f}: ${real.join(', ')}`);
      }
      assert.ok(!real.includes('verify_theo_pwa.cjs'), 'the PWA suite is not a deploy gate');
      // A leftover copy on disk (now ignored by .gitignore) is harmless: it is simply not keyed.
      assert.ok(!real.includes('verify_vscode_parity.cjs'), `the retired gate is keyed: ${real.join(', ')}`);
    });

    check('a browser update (new version folder or binary) moves the key; no browser, no key', () => {
      fs.mkdirSync(path.join(root, 'Edge', 'Application', '159.0.1000.1'));
      assert.notStrictEqual(inputsOf(fx).key, base.key);
      fs.rmdirSync(path.join(root, 'Edge', 'Application', '159.0.1000.1'));
      assert.strictEqual(inputsOf(fx).key, base.key);
      const t = new Date(Date.now() - 3 * DAY);
      fs.utimesSync(fx.exe, t, t);
      const touched = inputsOf(fx);
      assert.notStrictEqual(touched.key, base.key);
      assert.throws(() => inputsOf(fx, { browserExe: path.join(root, 'Edge', 'missing.exe') }));
    });

    check('an OS build or font change moves the key; the real system identity reads the font folders', () => {
      const ref = inputsOf(fx);
      const newBuild = inputsOf(fx, { system: { ...FIXED_SYSTEM, release: '10.0.26400' } });
      const newFonts = inputsOf(fx, { system: { ...FIXED_SYSTEM, fonts: 'e'.repeat(64) } });
      assert.notStrictEqual(newBuild.key, ref.key);
      assert.notStrictEqual(newFonts.key, ref.key);
      assert.strictEqual(cache.describeChanges(ref, newBuild), 'OS build (10.0.26300 then, 10.0.26400 now)');
      assert.strictEqual(cache.describeChanges(ref, newFonts), 'installed fonts or text engine');
      const newRuntime = inputsOf(fx, { system: { ...FIXED_SYSTEM, runtime: 'node v24.1.0' } });
      assert.notStrictEqual(newRuntime.key, ref.key, 'the runtime that drives the gates is keyed');
      assert.strictEqual(cache.describeChanges(ref, newRuntime), 'runtime (? then, node v24.1.0 now)');
      const newEngine = inputsOf(fx, { system: { ...FIXED_SYSTEM, textEngine: '2506752:1' } });
      assert.notStrictEqual(newEngine.key, ref.key, 'a text engine update is keyed');
      const newLocale = inputsOf(fx, { system: { ...FIXED_SYSTEM, locale: 'fr-FR|Europe/Paris' } });
      assert.notStrictEqual(newLocale.key, ref.key, 'locale and time zone are keyed');
      assert.strictEqual(cache.describeChanges(ref, newLocale), 'locale or time zone (? then, fr-FR|Europe/Paris now)');
      const newKernel = inputsOf(fx, { system: { ...FIXED_SYSTEM, kernel: '1:2' } });
      assert.notStrictEqual(newKernel.key, ref.key, 'a Windows revision is keyed');
      assert.strictEqual(cache.describeChanges(ref, newKernel), 'Windows update');
      const fontDir = path.join(root, 'Fonts');
      write(path.join(fontDir, 'segoeui.ttf'), 'font-a');
      const a = cache.systemIdentity([fontDir]);
      assert.strictEqual(a.release, os.release());
      assert.strictEqual(a.runtime, `node ${process.version}`);
      assert.strictEqual(a.fontCount, 1);
      const o = Intl.DateTimeFormat().resolvedOptions();
      assert.strictEqual(a.locale, `${o.locale}|${o.timeZone}`);
      if (process.platform === 'win32') {
        assert.match(a.textEngine, /^\d+:\d+$/, 'DWrite.dll is stamped on Windows');
        assert.match(a.kernel, /^\d+:\d+$/, 'ntoskrnl.exe is stamped on Windows');
      }
      write(path.join(fontDir, 'segoeui.ttf'), 'font-a, updated');
      assert.notStrictEqual(cache.systemIdentity([fontDir]).fonts, a.fonts, 'an updated font file moves the digest');
      assert.strictEqual(cache.systemIdentity([path.join(root, 'no-fonts')]).fontCount, 0, 'a missing folder is read as empty');
      if (process.platform === 'win32') {
        const real = cache.systemIdentity();
        assert.ok(real.fontCount > 10, `expected the Windows font folder to be read, got ${real.fontCount} files`);
      }
    });

    check('sameInputs passes identical inputs and names what moved otherwise', () => {
      const before = inputsOf(fx);
      assert.deepStrictEqual(cache.sameInputs(before, inputsOf(fx)), { same: true, changes: '' });
      write(path.join(fx.dist, 'css', 'theo.css'), 'body{margin:0} /* edited during the seat wait */\n');
      const after = inputsOf(fx);
      const res = cache.sameInputs(before, after);
      assert.strictEqual(res.same, false);
      assert.strictEqual(res.changes, 'PWA files (css/theo.css)');
      write(path.join(fx.dist, 'css', 'theo.css'), 'body{margin:0}\n');
      assert.strictEqual(cache.sameInputs(before, null).same, false);
      assert.strictEqual(cache.sameInputs({ key: 'x' }, before).same, false);
    });

    check('recordIfUnchanged records only unchanged inputs and never throws', () => {
      const dir = path.join(root, 'record-if');
      const before = inputsOf(fx);
      const moved = cache.recordIfUnchanged({
        before,
        recompute: () => {
          write(path.join(fx.dist, 'js', 'app.js'), 'console.log("edited during the run");\n');
          return inputsOf(fx);
        },
        opts: { dir }
      });
      write(path.join(fx.dist, 'js', 'app.js'), 'console.log("app");\n');
      assert.strictEqual(moved.recorded, false);
      assert.strictEqual(moved.warn, true);
      assert.ok(moved.line.includes('these changed while the browser gate ran: PWA files (js/app.js).'), moved.line);
      assert.ok(!fs.existsSync(dir), 'nothing written for moved inputs');
      const thrown = cache.recordIfUnchanged({ before, recompute: () => { throw new Error('browser vanished'); }, opts: { dir } });
      assert.deepStrictEqual([thrown.recorded, thrown.warn], [false, true]);
      assert.ok(thrown.line.includes('(browser vanished)'), thrown.line);
      const blocker = path.join(root, 'a-file');
      write(blocker, 'not a folder');
      const unwritable = cache.recordIfUnchanged({ before, recompute: () => inputsOf(fx), opts: { dir: path.join(blocker, 'passes') } });
      assert.deepStrictEqual([unwritable.recorded, unwritable.warn], [false, true], 'a folder that cannot be made is reported, not thrown');
      assert.match(unwritable.line, /^Browser gate pass not recorded \(.*(ENOTDIR|EEXIST|ENOENT).*\); the next --redeploy runs the gate again\.$/);
      const bad = cache.recordIfUnchanged({ before: { key: 'bogus' }, recompute: () => before, opts: { dir } });
      assert.strictEqual(bad.recorded, false);
      const ok = cache.recordIfUnchanged({ before, recompute: () => inputsOf(fx), meta: { pwaVersion: '1.2.3' }, opts: { dir } });
      assert.deepStrictEqual([ok.recorded, ok.warn], [true, false]);
      assert.ok(ok.line.startsWith(`Browser gate pass recorded (${before.key.slice(0, 12)})`), ok.line);
      assert.ok(cache.findGatePass(before, { dir }).pass, 'the recorded pass is found');
    });

    // The browser binary's time moved above: key the rest of the checks on the current fixture.
    const now0 = Date.UTC(2026, 11, 9, 12, 0, 0);
    const cur = inputsOf(fx);

    check('no pass recorded yet is a miss that says so', () => {
      const r = cache.findGatePass(cur, { dir: passes, now: now0 });
      assert.strictEqual(r.pass, null);
      assert.strictEqual(r.reason, 'no pass recorded yet');
    });

    check('a recorded pass is found for the same inputs and described', () => {
      const fp = cache.recordGatePass(cur, { pwaVersion: '155.27.0', redeploy: false, gateRunMs: 61234 }, { dir: passes, now: now0 });
      assert.strictEqual(path.basename(fp), `theo-${cur.key}.json`);
      assert.deepStrictEqual(fs.readdirSync(passes).filter((n) => n.startsWith('.tmp-')), [], 'no temp file left');
      const later = now0 + 2 * 60 * 60 * 1000 + 14 * 60000;
      const r = cache.findGatePass(inputsOf(fx), { dir: passes, now: later });
      assert.ok(r.pass, `expected a pass, got: ${r.reason}`);
      assert.strictEqual(r.pass.pwaVersion, '155.27.0');
      const msg = cache.describePass(r.pass, later);
      assert.match(msg, /^the experience gate passed 2 h 14 min ago on these exact inputs/);
      assert.ok(!/sidebar|VS Code/.test(msg), msg);
      assert.match(msg, /Edge 158\.0\.4370\.61/);
      assert.ok(msg.includes(`pass ${cur.key.slice(0, 12)}`));
      // A new bundle still hits.
      write(path.join(fx.dist, 'theo-hub-bundle.zip'), 'bundle-3');
      assert.ok(cache.findGatePass(inputsOf(fx), { dir: passes, now: later }).pass);
    });

    check('a miss names what changed since the newest pass', () => {
      write(path.join(fx.dist, 'css', 'theo.css'), 'body{margin:1px}\n');
      write(path.join(fx.scripts, '_gate_browser.cjs'), '// browser v2\n');
      const r = cache.findGatePass(inputsOf(fx), { dir: passes, now: now0 + 60000 });
      assert.strictEqual(r.pass, null);
      assert.match(r.reason, /^no pass for these inputs; since the newest one \(1 min ago\) these changed: /);
      assert.ok(r.reason.includes('PWA files (css/theo.css)'), r.reason);
      assert.ok(r.reason.includes('gate scripts (_gate_browser.cjs)'), r.reason);
      assert.ok(!r.reason.includes('sidebar'), r.reason);
      write(path.join(fx.scripts, '_gate_browser.cjs'), '// browser\n');
      write(path.join(fx.dist, 'css', 'theo.css'), 'body{margin:0}\n');
      fs.mkdirSync(path.join(root, 'Edge', 'Application', '159.0.1000.1'));
      const b = cache.findGatePass(inputsOf(fx), { dir: passes, now: now0 + 60000 });
      assert.match(b.reason, /browser \(Edge 158\.0\.4370\.61 then, Edge 159\.0\.1000\.1 now\)/);
      fs.rmdirSync(path.join(root, 'Edge', 'Application', '159.0.1000.1'));
    });

    check('a failure forgets the pass for its inputs only, and forgetting never throws', () => {
      const forgetDir = path.join(root, 'forget');
      const other = inputsOf(fx, { system: { ...FIXED_SYSTEM, release: '10.0.1' } });
      cache.recordGatePass(cur, {}, { dir: forgetDir, now: now0 });
      cache.recordGatePass(other, {}, { dir: forgetDir, now: now0 });
      const none = { removed: false, error: '' };
      assert.deepStrictEqual(cache.forgetGatePass(cur, { dir: forgetDir }), { removed: true, error: '' });
      assert.strictEqual(cache.findGatePass(cur, { dir: forgetDir, now: now0 }).pass, null, 'the failed inputs no longer skip');
      assert.ok(cache.findGatePass(other, { dir: forgetDir, now: now0 }).pass, 'other inputs keep their pass');
      assert.deepStrictEqual(cache.forgetGatePass(cur, { dir: forgetDir }), none, 'nothing left to forget');
      assert.deepStrictEqual(cache.forgetGatePass({ key: '../../x' }, { dir: forgetDir }), none);
      assert.deepStrictEqual(cache.forgetGatePass(null, { dir: forgetDir }), none);
      assert.deepStrictEqual(cache.forgetGatePass(cur, { dir: path.join(root, 'a-file-or-nothing', 'x') }), none);
      // A record that cannot be deleted (here a folder in its place) is reported, never thrown.
      fs.mkdirSync(path.join(forgetDir, `theo-${cur.key}.json`));
      const stuck = cache.forgetGatePass(cur, { dir: forgetDir });
      assert.strictEqual(stuck.removed, false);
      assert.ok(stuck.error.length > 0, 'a failed delete carries its error');
      fs.rmdirSync(path.join(forgetDir, `theo-${cur.key}.json`));
    });

    check('an expired or future-dated pass is never used', () => {
      const old = cache.findGatePass(cur, { dir: passes, now: now0 + cache.MAX_AGE_MS + 60000 });
      assert.strictEqual(old.pass, null);
      assert.match(old.reason, /the matching pass is 7 days old \(limit 7 days\)/);
      const ahead = cache.findGatePass(cur, { dir: passes, now: now0 - 10 * 60000 });
      assert.strictEqual(ahead.pass, null);
      assert.strictEqual(ahead.reason, 'it is dated in the future');
      assert.ok(cache.findGatePass(cur, { dir: passes, now: now0 - 60000 }).pass, 'a minute of clock skew is fine');
    });

    check('tampered, partial and corrupt records are never used and never throw', () => {
      const fp = path.join(passes, `theo-${cur.key}.json`);
      const good = fs.readFileSync(fp, 'utf8');
      const rec = JSON.parse(good);
      const other = '0'.repeat(64);
      fs.writeFileSync(fp, JSON.stringify({ ...rec, key: other }));
      assert.strictEqual(cache.findGatePass(cur, { dir: passes, now: now0 }).pass, null, 'record whose key is not its file name');
      fs.writeFileSync(fp, JSON.stringify({ ...rec, parts: { ...rec.parts, gates: other } }));
      assert.strictEqual(cache.findGatePass(cur, { dir: passes, now: now0 }).reason, 'its parts do not match its key');
      fs.writeFileSync(fp, JSON.stringify({ ...rec, gates: ['vscode-parity'] }));
      assert.strictEqual(cache.findGatePass(cur, { dir: passes, now: now0 }).reason, 'it does not cover the experience gate');
      fs.writeFileSync(fp, JSON.stringify({ ...rec, schema: 1, gates: ['vscode-parity', 'experience'] }));
      assert.strictEqual(cache.findGatePass(cur, { dir: passes, now: now0 }).pass, null, 'a two-gate schema 1 record is never read');
      fs.writeFileSync(fp, JSON.stringify({ ...rec, schema: 3 }));
      assert.strictEqual(cache.findGatePass(cur, { dir: passes, now: now0 }).pass, null, 'unknown schema');
      fs.writeFileSync(fp, '{"schema":2,"key":');
      assert.strictEqual(cache.findGatePass(cur, { dir: passes, now: now0 }).pass, null, 'corrupt JSON');
      assert.strictEqual(cache.findGatePass({ key: '../../evil', parts: {} }, { dir: passes, now: now0 }).pass, null);
      assert.strictEqual(cache.findGatePass(null, { dir: passes, now: now0 }).pass, null);
      assert.throws(() => cache.recordGatePass({ key: '../x', parts: {}, files: {} }, {}, { dir: passes }), /needs the inputs/);
      fs.writeFileSync(fp, good);
      assert.ok(cache.findGatePass(cur, { dir: passes, now: now0 }).pass);
    });

    check('a link inside a walked PWA folder stops the keying', () => {
      const walked = inputsOf(fx, { stagedFiles: null }).key;
      const link = path.join(fx.dist, 'linked');
      fs.symlinkSync(path.join(root, 'Edge'), link, 'junction');
      try {
        assert.throws(() => inputsOf(fx, { stagedFiles: null }), /is not a plain file or folder/);
      } finally {
        fs.rmSync(link, { recursive: false, force: true });
        try { fs.rmdirSync(link); } catch {}
      }
      assert.strictEqual(inputsOf(fx, { stagedFiles: null }).key, walked);
      assert.strictEqual(inputsOf(fx).key, cur.key);
    });

    check('records are pruned to the newest 40 inside 14 days, stale temp files go, fresh ones stay', () => {
      const pruneDir = path.join(root, 'prune');
      fs.mkdirSync(pruneDir);
      const mk = (i, at) => {
        const key = i.toString(16).padStart(64, 'a');
        fs.writeFileSync(path.join(pruneDir, `theo-${key}.json`), JSON.stringify({ schema: 2, key, passedAt: at }));
        return key;
      };
      const ancient = mk(1, now0 - 15 * DAY);
      const keys = [];
      for (let i = 2; i < 48; i += 1) keys.push(mk(i, now0 - i * 60000));
      write(path.join(pruneDir, '.tmp-1-stale.json'), '{}');
      const staleT = new Date(now0 - 2 * 60 * 60 * 1000);
      fs.utimesSync(path.join(pruneDir, '.tmp-1-stale.json'), staleT, staleT);
      write(path.join(pruneDir, '.tmp-2-fresh.json'), '{}');
      const freshT = new Date(now0 - 60000);
      fs.utimesSync(path.join(pruneDir, '.tmp-2-fresh.json'), freshT, freshT);
      cache.prunePasses(pruneDir, now0);
      const left = fs.readdirSync(pruneDir);
      const recs = left.filter((n) => n.startsWith('theo-'));
      assert.strictEqual(recs.length, cache.KEEP_RECORDS);
      assert.ok(!recs.includes(`theo-${ancient}.json`), 'a record older than 14 days is pruned');
      assert.ok(recs.includes(`theo-${keys[0]}.json`), 'the newest record stays');
      assert.ok(!recs.includes(`theo-${keys[keys.length - 1]}.json`), 'the oldest beyond 40 goes');
      assert.ok(!left.includes('.tmp-1-stale.json'));
      assert.ok(left.includes('.tmp-2-fresh.json'), 'a temp file being written by another deploy stays');
    });

    check('THEO_DEPLOY_GATE_PASS_DIR moves the records; the default is ~/.theo/deploy-gate-passes', () => {
      const saved = process.env.THEO_DEPLOY_GATE_PASS_DIR;
      try {
        delete process.env.THEO_DEPLOY_GATE_PASS_DIR;
        assert.strictEqual(cache.passDir(), path.join(os.homedir(), '.theo', 'deploy-gate-passes'));
        process.env.THEO_DEPLOY_GATE_PASS_DIR = passes;
        assert.strictEqual(cache.passDir(), path.resolve(passes));
        assert.ok(cache.findGatePass(cur, { now: now0 }).pass, 'the env folder is read');
      } finally {
        if (saved === undefined) delete process.env.THEO_DEPLOY_GATE_PASS_DIR;
        else process.env.THEO_DEPLOY_GATE_PASS_DIR = saved;
      }
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`[PASS] verify_gate_pass_cache: ${passed}/${passed}`);
}

try {
  main();
} catch (err) {
  console.error('[FAIL] verify_gate_pass_cache:', err && err.stack ? err.stack : err);
  process.exit(1);
}
