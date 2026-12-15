'use strict';

// node scripts/verify_pwa_checks.cjs: the one-file-per-check loader of verify_theo_pwa.cjs (scripts/_pwa_checks.cjs).
// The files run in landing order, never number order; the numbers stay unique across the suite and the files; a check
// past the last inline one written inside the suite is refused, and so is a runner out of place. Uses throwaway git
// repos; no browser.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const pc = require('./_pwa_checks.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
let passed = 0;
const step = (name) => {
  passed += 1;
  console.log(`[PASS] ${name}`);
};

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-pwa-checks-'));
const git = (cwd, ...args) =>
  execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
const checkSrc = (n, body = '') =>
  `'use strict';\nmodule.exports = { async run(ctx) { ${body} console.log('[PASS] Adversarial #${n}: check ${n}'); } };\n`;
const put = (repo, name, src) => {
  const p = path.join(repo, 'scripts', 'pwa_checks', name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, src);
};
const commitAll = (repo, msg) => {
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', msg);
};
const SUITE_HEAD = "console.log('[PASS] Adversarial #1: one'); console.log('[PASS] Adversarial #16b: part of 16');\n";
const RUNNER = 'await pwaChecks.runChecks(CHECK_FILES, {});\n';
const SWEEP = "console.log('[PASS] Adversarial #4: sweep');\n";
const SUITE = `${SUITE_HEAD}${RUNNER}${SWEEP}`;
const order = (repo) => {
  const got = pc.loadChecks(repo, SUITE);
  assert.deepStrictEqual(got.problems, [], `no problems expected: ${got.problems.join('; ')}`);
  return got.files.map((f) => f.n);
};

async function main() {
  // 1. Landing order, not number order: #103 landed before #102, so it runs first (#99 / #98 on 2026-12-10).
  const repo = path.join(tmpRoot, 'theo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  fs.mkdirSync(path.join(repo, 'scripts'));
  fs.writeFileSync(path.join(repo, 'scripts', 'verify_theo_pwa.cjs'), SUITE);
  commitAll(repo, 'suite');
  assert.deepStrictEqual(pc.loadChecks(repo, SUITE).files, [], 'no folder: no files and no git question');
  put(repo, '103-later-number.cjs', checkSrc(103));
  commitAll(repo, 'test(pwa): #103');
  put(repo, '102-earlier-number.cjs', checkSrc(102));
  commitAll(repo, 'test(pwa): #102');
  assert.deepStrictEqual(order(repo), [103, 102]);
  assert.deepStrictEqual(pc.passLines('a\r\nb\n[PASS] Adversarial #2: [PASS] Adversarial #3:'), [
    { n: 2, line: 3 }, { n: 3, line: 3 }
  ]);
  assert.strictEqual(pc.findChecks(repo, '#103').length, 1);
  assert.deepStrictEqual(pc.findChecks(repo, 'LATER-NUMBER'), pc.findChecks(repo, '103'));
  assert.deepStrictEqual(pc.findChecks(repo, '1030'), []);
  assert.throws(() => pc.findChecks(repo, '  '), /Expected/);
  step('lookup by exact number or phrase reports matching source locations');
  step('files run in the order their commits landed (#103 then #102), not by number');

  // 2. One commit adding two: by number, after the earlier commits.
  put(repo, '105-two-b.cjs', checkSrc(105));
  put(repo, '104-two-a.cjs', checkSrc(104));
  commitAll(repo, 'test(pwa): #104 and #105');
  assert.deepStrictEqual(order(repo), [103, 102, 104, 105]);
  step('a commit that adds two checks runs them by number, after the checks that landed before it');

  // 3. A renamed (renumbered) check keeps its place.
  git(repo, 'mv', 'scripts/pwa_checks/102-earlier-number.cjs', 'scripts/pwa_checks/112-earlier-number.cjs');
  fs.writeFileSync(path.join(repo, 'scripts', 'pwa_checks', '112-earlier-number.cjs'), checkSrc(112));
  commitAll(repo, 'test(pwa): #102 is #112');
  assert.deepStrictEqual(order(repo), [103, 112, 104, 105]);
  step('a renumbered check keeps its landing place');

  // 4. Not committed yet: last, whatever its number (untracked and staged alike).
  put(repo, '100-untracked.cjs', checkSrc(100));
  put(repo, '99-staged.cjs', checkSrc(99));
  git(repo, 'add', 'scripts/pwa_checks/99-staged.cjs');
  const withLocal = pc.loadChecks(repo, SUITE).files;
  assert.deepStrictEqual(withLocal.map((f) => f.n), [103, 112, 104, 105, 99, 100]);
  assert.deepStrictEqual(withLocal.map((f) => Boolean(f.landed)), [true, true, true, true, false, false]);
  fs.rmSync(path.join(repo, 'scripts', 'pwa_checks', '100-untracked.cjs'));
  git(repo, 'rm', '-q', '--cached', 'scripts/pwa_checks/99-staged.cjs');
  fs.rmSync(path.join(repo, 'scripts', 'pwa_checks', '99-staged.cjs'));
  step('checks not committed yet run last, by number, even under a lower number');

  // 5. A rebase onto a peer's landed check: the peer's runs first, the branch's own after it.
  git(repo, 'checkout', '-q', '-b', 'feat');
  put(repo, '113-branch.cjs', checkSrc(113));
  commitAll(repo, 'test(pwa): #113 on the branch');
  git(repo, 'checkout', '-q', 'main');
  put(repo, '114-peer.cjs', checkSrc(114));
  commitAll(repo, 'test(pwa): #114 landed by a peer');
  git(repo, 'checkout', '-q', 'feat');
  git(repo, 'rebase', '-q', 'main');
  assert.deepStrictEqual(order(repo), [103, 112, 104, 105, 114, 113]);
  step("after a rebase the peer's landed check runs before the branch's own, as an appended block would");

  // 5b. A commit that removes one check and adds another from the same template: git calls it a rename, but the new
  // slug is a new check, landing at that commit (red-team 2026-12-11). A removed file put back, not committed: last.
  put(repo, '120-old-check.cjs', checkSrc(120));
  commitAll(repo, 'test(pwa): #120');
  put(repo, '121-peer.cjs', checkSrc(121));
  commitAll(repo, 'test(pwa): #121');
  fs.rmSync(path.join(repo, 'scripts', 'pwa_checks', '120-old-check.cjs'));
  put(repo, '122-new-check.cjs', checkSrc(122));
  commitAll(repo, 'test(pwa): #120 goes, #122 comes');
  assert.ok(/^R\d+\tscripts\/pwa_checks\/120-old-check\.cjs\tscripts\/pwa_checks\/122-new-check\.cjs$/m.test(git(repo, 'show', '-M', '--name-status', '--format=', 'HEAD')), 'git pairs them as a rename');
  const swapped = pc.loadChecks(repo, SUITE).files;
  assert.deepStrictEqual(swapped.map((f) => f.n), [103, 112, 104, 105, 114, 113, 121, 122]);
  assert.strictEqual(swapped.find((f) => f.n === 122).landed, git(repo, 'rev-parse', 'HEAD').trim());
  git(repo, 'rm', '-q', 'scripts/pwa_checks/121-peer.cjs');
  git(repo, 'commit', '-q', '-m', 'test(pwa): #121 removed');
  put(repo, '121-peer.cjs', checkSrc(121));
  const back = pc.loadChecks(repo, SUITE).files;
  assert.deepStrictEqual(back.map((f) => [f.n, Boolean(f.landed)]).slice(-2), [[122, true], [121, false]]);
  fs.rmSync(path.join(repo, 'scripts', 'pwa_checks', '121-peer.cjs'));
  step('a new slug paired with a removed check lands at its own commit; a removed file put back runs as not committed');

  // 6. A shallow clone cannot know the order; a folder outside git neither. Both refuse instead of guessing.
  const shallow = path.join(tmpRoot, 'shallow');
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${repo.replace(/\\/g, '/')}`, shallow], { windowsHide: true, stdio: 'ignore' });
  const sh = pc.loadChecks(shallow, SUITE);
  assert.ok(sh.problems.length === 1 && /shallow clone/.test(sh.problems[0]) && !sh.files.length, sh.problems.join('; '));
  const plain = path.join(tmpRoot, 'plain');
  fs.cpSync(path.join(repo, 'scripts'), path.join(plain, 'scripts'), { recursive: true });
  const pl = pc.loadChecks(plain, SUITE, { git: () => { const e = new Error('not a git repository'); e.stderr = 'fatal: not a git repository'; throw e; } });
  assert.ok(pl.problems.length === 1 && /git cannot read/.test(pl.problems[0]), pl.problems.join('; '));
  const unborn = path.join(tmpRoot, 'unborn');
  fs.mkdirSync(unborn);
  git(unborn, 'init', '-q', '-b', 'main');
  put(unborn, '107-first.cjs', checkSrc(107));
  put(unborn, '106-second.cjs', checkSrc(106));
  const ub = pc.loadChecks(unborn, SUITE);
  assert.deepStrictEqual([ub.problems, ub.files.map((f) => [f.n, f.landed])], [[], [[106, ''], [107, '']]]);
  step('a shallow clone or a folder outside git is refused, never run in a guessed order (a repo with no commit: all not committed)');

  // 7. Numbers: one per check across the suite and the files, the file's own, nothing new inside the suite.
  const files = (pairs) => pairs.map(([name, src]) => ({ name, rel: `scripts/pwa_checks/${name}`, n: Number(name.split('-')[0]), src }));
  const probs = (suite, pairs) => pc.checkNumberProblems(suite, files(pairs)).problems;
  assert.deepStrictEqual(probs(SUITE, [['130-a.cjs', checkSrc(130)]]), []);
  assert.deepStrictEqual(pc.checkNumberProblems(SUITE, files([['130-a.cjs', checkSrc(130)]])).numbers, [1, 4, 130], '#16b is a part of #16');
  const past = pc.LAST_INLINE_CHECK + 1;
  const inline = probs(`${SUITE_HEAD}console.log('[PASS] Adversarial #${past}: inline');\n${RUNNER}${SWEEP}`, []);
  assert.ok(inline.length === 1 && inline[0].includes(`#${past} is written inside scripts/verify_theo_pwa.cjs`) && inline[0].includes(`scripts/pwa_checks/${past}-<slug>.cjs`), inline.join('; '));
  assert.ok(probs(SUITE, [['102-a.cjs', checkSrc(103)]]).some((p) => /exactly one `\[PASS\] Adversarial #102:` line.*found #103/.test(p)));
  assert.ok(probs(SUITE, [['102-a.cjs', checkSrc(102) + checkSrc(102)]]).some((p) => /found #102 \(line 2\), #102 \(line 4\)/.test(p)));
  assert.ok(probs(SUITE, [['102-a.cjs', "module.exports = { run() {} };\n"]]).some((p) => /found none/.test(p)));
  assert.ok(probs(SUITE, [['1-dup.cjs', checkSrc(1)]]).some((p) => /#1 is used by scripts\/verify_theo_pwa\.cjs line 1, scripts\/pwa_checks\/1-dup\.cjs line 2/.test(p)));
  assert.ok(probs(SUITE, [['102-a.cjs', checkSrc(102)], ['102-b.cjs', checkSrc(102)]]).some((p) => /#102 is used by .*102-a\.cjs.*102-b\.cjs/.test(p)));
  assert.deepStrictEqual(probs(`console.log('[PASS] Adversarial #${pc.LAST_INLINE_CHECK}: last inline');\n`, []), [], `#${pc.LAST_INLINE_CHECK} is still allowed inside`);
  step(`numbers: unique across the suite and the files, each file its own, nothing past #${pc.LAST_INLINE_CHECK} inside the suite`);

  // 7b. The runner sits after every inline check and before #4 (a rebase that put a peer's block below it is refused).
  const place = (src) => pc.runnerPlacementProblems(src);
  assert.deepStrictEqual(place(SUITE), []);
  assert.ok(/exactly once/.test(place(`${SUITE_HEAD}${SWEEP}`).join('; ')), 'no runner');
  assert.ok(/exactly once/.test(place(`${SUITE_HEAD}${RUNNER}${RUNNER}${SWEEP}`).join('; ')), 'two runners');
  const below = place(`${SUITE_HEAD}${RUNNER}console.log('[PASS] Adversarial #50: landed first');\n${SWEEP}`);
  assert.ok(below.length === 1 && /#50 \(line 3\) is below the files' runner \(line 2\); move the runner below it/.test(below[0]), below.join('; '));
  const sweepAbove = place(`${SUITE_HEAD}${SWEEP}${RUNNER}`);
  assert.ok(sweepAbove.length === 1 && /#4 \(line 2\) must stay below the files' runner \(line 3\)/.test(sweepAbove[0]), sweepAbove.join('; '));
  assert.ok(pc.loadChecks(repo, `${SUITE_HEAD}${SWEEP}${RUNNER}`).problems.some((p) => /#4 .* must stay below/.test(p)), 'loadChecks refuses it too');
  step('the runner sits below every check written inside the suite and above #4, or the suite does not start');

  // 8. Names and loading: only <number>-<slug>.cjs and the README; a file loads without running and exports run().
  const names = path.join(tmpRoot, 'names');
  for (const bad of ['102_x.cjs', '102-X.cjs', 'helper.cjs', '102-x.js']) put(names, bad, checkSrc(102));
  fs.mkdirSync(path.join(names, 'scripts', 'pwa_checks', '103-dir'));
  put(names, 'README.md', '# notes');
  const listed = pc.listCheckFiles(names);
  assert.strictEqual(listed.files.length, 0);
  assert.deepStrictEqual(
    listed.problems.map((p) => p.split(' ')[0]),
    ['102-X.cjs', '102-x.js', '102_x.cjs', '103-dir', 'helper.cjs'].map((n) => `scripts/pwa_checks/${n}`)
  );
  const loads = path.join(tmpRoot, 'loads');
  fs.mkdirSync(loads);
  git(loads, 'init', '-q', '-b', 'main');
  put(loads, '102-no-run.cjs', "'use strict';\nmodule.exports = { other() {} }; // [PASS] Adversarial #102: x\n");
  put(loads, '103-broken.cjs', "'use strict';\nmodule.exports = { run( }; // [PASS] Adversarial #103: x\n");
  put(loads, '104-fn.cjs', "'use strict';\nglobalThis.__loadedNotRun104 = true;\nmodule.exports = async () => { globalThis.__ran104 = true; }; // [PASS] Adversarial #104: x\n");
  const ld = pc.loadChecks(loads, SUITE);
  assert.ok(ld.problems.some((p) => /102-no-run\.cjs must export run\(ctx\)/.test(p)), ld.problems.join('; '));
  assert.ok(ld.problems.some((p) => /103-broken\.cjs does not load/.test(p)), ld.problems.join('; '));
  assert.strictEqual(ld.problems.length, 2, ld.problems.join('; '));
  assert.strictEqual(ld.files.length, 0, 'any problem loads nothing');
  assert.ok(globalThis.__loadedNotRun104 && !globalThis.__ran104, 'loading a file never runs its check');
  step('only <number>-<slug>.cjs files (and the README); each loads before the browser and exports run(ctx)');

  // 9. Running: in the given order, one frozen ctx, a failure names its file, a left console error is named; a check
  // passes only by printing its own PASS line once, and never by taking over cdp.onEvent (#4's feed).
  const ran = [];
  const sweep = { consoleErrors: [], pageExceptions: [], leakedExternalUrls: [] };
  const mk = (n, run) => ({ n, rel: `scripts/pwa_checks/${n}-x.cjs`, run });
  const pass = (n) => console.log(`[PASS] Adversarial #${n}: ok`);
  const suiteHook = () => {};
  const cdp = { onEvent: suiteHook };
  const logs = [];
  const origLog = console.log;
  console.log = (...a) => logs.push(a.join(' '));
  try {
    await pc.runChecks(
      [
        mk(103, async (ctx) => { ran.push([103, Object.isFrozen(ctx), typeof ctx.sleep, ctx.evalJs]); sweep.consoleErrors.push('boom'); pass(103); }),
        mk(102, async (ctx) => { ran.push([102, Object.isFrozen(ctx), typeof ctx.sleep, ctx.evalJs]); await ctx.sleep(1); pass(102); })
      ],
      { evalJs: 'E', cdp },
      sweep
    );
  } finally {
    console.log = origLog;
  }
  assert.deepStrictEqual(ran, [[103, true, 'function', 'E'], [102, true, 'function', 'E']]);
  assert.deepStrictEqual(logs, [
    '[PASS] Adversarial #103: ok',
    '[NOTE] #103 (scripts/pwa_checks/103-x.cjs) left 1 consoleErrors; #4 fails the run on them',
    '[PASS] Adversarial #102: ok'
  ]);
  assert.strictEqual(console.log, origLog, 'console.log is the suite\'s own again');
  await assert.rejects(
    pc.runChecks([mk(105, async () => { assert.strictEqual(1, 2, 'the page says no'); }), mk(106, async () => ran.push(106))], { cdp }, sweep),
    (err) => /^#105 \(scripts\/pwa_checks\/105-x\.cjs\): the page says no/.test(err.message)
  );
  assert.ok(!ran.includes(106), 'a failed check stops the run');
  assert.strictEqual(console.log, origLog, 'console.log put back after a failure');
  const quiet = (run) => {
    const keep = console.log;
    console.log = () => {};
    return run().finally(() => { console.log = keep; });
  };
  await quiet(() => assert.rejects(pc.runChecks([mk(107, async () => {})], { cdp }, sweep), (err) => /^#107 \(.*\): printed its `\[PASS\] Adversarial #107:` line 0 times/.test(err.message)));
  await quiet(() => assert.rejects(pc.runChecks([mk(108, async () => { pass(8); pass(108); pass(108); })], { cdp }, sweep), (err) => /line 2 times/.test(err.message)));
  await quiet(() => assert.rejects(
    pc.runChecks([mk(109, async (ctx) => { ctx.cdp.onEvent = () => {}; pass(109); })], { cdp }, sweep),
    (err) => /^#109 \(.*\): replaced cdp\.onEvent/.test(err.message)
  ));
  assert.strictEqual(cdp.onEvent, suiteHook, "the suite's handler is put back");
  step('files run in order with one frozen ctx; a failure names its file; a check must print its own PASS line once and keep cdp.onEvent');

  // 10. This checkout: the suite and its folder load, in an order git can tell.
  const real = pc.loadChecks(REPO_ROOT, fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'verify_theo_pwa.cjs'), 'utf8'));
  assert.deepStrictEqual(real.problems, [], real.problems.join('; '));
  assert.ok(real.numbers.length >= 100 && real.numbers.includes(pc.LAST_INLINE_CHECK), `${real.numbers.length} numbers`);
  step(`this checkout: ${real.numbers.length} check numbers, ${real.files.length} file(s) in ${pc.CHECKS_DIR_REL}/, none shared`);

  console.log(`ALL_PWA_CHECKS_LOADER_CHECKS_PASSED (${passed})`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });
