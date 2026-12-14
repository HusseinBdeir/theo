'use strict';

// One file per new suite check (2026-12-11). The checks written after #102 live in scripts/pwa_checks/, one file each
// (`<number>-<slug>.cjs`), instead of being appended to the end of verify_theo_pwa.cjs, so two sessions adding checks
// never edit the same lines: every rebase onto a peer's release used to be an add/add conflict there.
//
// When they run: after every check written inside verify_theo_pwa.cjs and before #4, the whole-run sweep (0 console
// errors, 0 uncaught exceptions, 0 outbound requests), so #4 still covers them.
//
// In which order: LANDING ORDER, never number order (owner 2026-12-11: "we left it at the end to stop a few issues").
// The checks share one browser page and each starts from what the ones before it left (e6167ee fixed #23 for rows
// left by earlier checks; #97 resets its viewport), and a check appended to the end ran after every check already
// landed. Landing order keeps exactly that: the files run in the order HEAD's history added them (oldest first; a
// commit that adds several, by number; a renamed file keeps its place), then the files not committed yet, by number.
// A number is reserved when a session starts writing a check, not when it lands (#99 landed before #98), so number
// order would put a newly landed check ahead of checks already shipped.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const CHECKS_DIR_REL = 'scripts/pwa_checks';
const CHECK_FILE_NAME_RE = /^(\d+)-[a-z0-9]+(?:-[a-z0-9]+)*\.cjs$/;
const PASS_LINE_RE = /\[PASS\] Adversarial #(\d+):/g;
// The last check written inside verify_theo_pwa.cjs (the highest on origin/main when the files came in). A higher
// number there would run before checks that landed earlier (the files run after the whole suite), so it is refused at
// load, and memory/Admin/pwa-version.py `bump` reads this line to refuse it before a number is stamped.
const LAST_INLINE_CHECK = 102;
const README = 'README.md';

const SUITE_REL = 'scripts/verify_theo_pwa.cjs';
// Where the suite runs the files. Every check written inside the suite prints its PASS line above this call, #4 below.
const RUNNER_CALL = 'await pwaChecks.runChecks(';
const SWEEP_CHECK = 4;
const slugOf = (name) => String(name).replace(/^.*\//, '').replace(/^\d+-/, '');

function passLines(src) {
  const text = String(src || '');
  let line = 1, cursor = 0;
  return [...text.matchAll(PASS_LINE_RE)].map((m) => {
    for (; cursor < m.index; cursor++) if (text[cursor] === '\n') line++;
    return { n: Number(m[1]), line };
  });
}

// Locate assertions without loading test modules, launching a browser or dumping the whole suite.
function findChecks(repoRoot, query) {
  const q = query.trim().toLowerCase();
  if (!q) throw Error('Expected a check number or search phrase');
  const num = /^#?\d+$/.test(q) ? Number(q.replace('#', '')) : null;
  const { files, problems } = listCheckFiles(repoRoot);
  if (problems.length) throw Error(problems.join('\n'));
  const suite = { rel: SUITE_REL, src: fs.readFileSync(path.join(repoRoot, SUITE_REL), 'utf8') };
  const hits = [];
  for (const { rel, src } of [suite, ...files]) {
    const lines = src.split('\n');
    for (const { n, line } of passLines(src)) {
      const title = lines[line - 1].trim();
      if (num !== null ? n === num : (rel + ' ' + title).toLowerCase().includes(q)) {
        hits.push(`${rel}:${line} ${title.slice(0, 160)}`);
      }
    }
  }
  return hits;
}

if (require.main === module) {
  const results = findChecks(path.resolve(__dirname, '..'), process.argv.slice(2).join(' '));
  for (const row of results.slice(0, 12)) console.log(row);
  if (results.length > 12) console.log(`... ${results.length - 12} more. Narrow the phrase or use a number.`);
  if (!results.length) { console.error('No matching checks'); process.exitCode = 1; }
}

// The check files on disk: [{ name, rel, abs, n, src }] and the problems with the folder's contents.
function listCheckFiles(repoRoot) {
  const dir = path.join(repoRoot, ...CHECKS_DIR_REL.split('/'));
  const files = [];
  const problems = [];
  if (!fs.existsSync(dir)) return { files, problems };
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const rel = `${CHECKS_DIR_REL}/${ent.name}`;
    if (ent.name === README && ent.isFile()) continue;
    const m = ent.isFile() ? CHECK_FILE_NAME_RE.exec(ent.name) : null;
    if (!m) {
      problems.push(`${rel} is not a check file: name each one <number>-<slug>.cjs (lower-case words joined by -), nothing else goes in ${CHECKS_DIR_REL}/ but ${README}`);
      continue;
    }
    const abs = path.join(dir, ent.name);
    files.push({ name: ent.name, rel, abs, n: Number(m[1]), src: fs.readFileSync(abs, 'utf8') });
  }
  return { files, problems };
}

// Every check number in the suite and the files is used once; each file prints exactly the one `[PASS] Adversarial #N:`
// line its name gives; nothing past LAST_INLINE_CHECK is written inside the suite.
function checkNumberProblems(suiteSrc, files, lastInline = LAST_INLINE_CHECK) {
  const where = new Map();
  const problems = [];
  const add = (n, place) => where.set(n, [...(where.get(n) || []), place]);
  for (const { n, line } of passLines(suiteSrc)) {
    add(n, `${SUITE_REL} line ${line}`);
    if (n > lastInline) {
      problems.push(`#${n} is written inside ${SUITE_REL} (line ${line}); a check after #${lastInline} goes in its own file, ${CHECKS_DIR_REL}/${n}-<slug>.cjs (${CHECKS_DIR_REL}/${README}), so it runs in landing order after the checks that landed before it`);
    }
  }
  for (const f of files) {
    const own = passLines(f.src);
    if (own.length !== 1 || own[0].n !== f.n) {
      const found = own.length ? own.map((p) => `#${p.n} (line ${p.line})`).join(', ') : 'none';
      problems.push(`${f.rel} must print exactly one \`[PASS] Adversarial #${f.n}:\` line, its own number; found ${found}`);
    }
    for (const p of own) add(p.n, `${f.rel} line ${p.line}`);
  }
  for (const [n, places] of where) {
    if (places.length > 1) problems.push(`#${n} is used by ${places.join(', ')}`);
  }
  const numbers = [...where.keys()].sort((a, b) => a - b);
  return { numbers, problems };
}

// The runner sits after every check written inside the suite and before #4 (a rebase that resolved the end of the
// suite with a peer's block below the runner would run the files before a check that landed first).
function runnerPlacementProblems(suiteSrc) {
  const text = String(suiteSrc || '');
  const at = text.indexOf(RUNNER_CALL);
  if (at < 0 || text.indexOf(RUNNER_CALL, at + 1) >= 0) {
    return [`${SUITE_REL} must call \`${RUNNER_CALL}\` exactly once, after its last check and before #${SWEEP_CHECK}`];
  }
  const runnerLine = text.slice(0, at).split('\n').length;
  const problems = [];
  for (const { n, line } of passLines(text)) {
    if (n === SWEEP_CHECK ? line < runnerLine : line > runnerLine) {
      problems.push(
        n === SWEEP_CHECK
          ? `#${SWEEP_CHECK} (line ${line}) must stay below the files' runner (line ${runnerLine}): it sweeps the whole run`
          : `#${n} (line ${line}) is below the files' runner (line ${runnerLine}); move the runner below it, just above #${SWEEP_CHECK}, so the files run after every check that landed before them`
      );
    }
  }
  return problems;
}

function defaultGit(repoRoot) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
  return (args) =>
    execFileSync('git', ['-C', repoRoot, '-c', 'core.quotePath=false', ...args], {
      encoding: 'utf8',
      env,
      windowsHide: true,
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
}

// The files in landing order (see the top of this file), each with `landed` = the commit that added it ('' = not
// committed). Throws when the order cannot be known: no git, or a shallow clone (every file would look added at once).
// History on main is linear (sessions rebase, then push). Across a merge the order is git's --topo-order, which can
// put a branch's own check before one main landed first (a branch that merged main in): rebase instead of merging.
function landingOrder(repoRoot, files, git = defaultGit(repoRoot)) {
  if (!files.length) return [];
  let head;
  try {
    head = git(['rev-parse', '--is-shallow-repository', '--show-prefix']).split(/\r?\n/);
  } catch (err) {
    throw new Error(`cannot put ${CHECKS_DIR_REL}/ in landing order: git cannot read ${repoRoot} (${String(err.stderr || err.message).trim().slice(0, 300)})`);
  }
  if (head[0].trim() === 'true') {
    throw new Error(`cannot put ${CHECKS_DIR_REL}/ in landing order in a shallow clone (every check would look added by one commit): git fetch --unshallow`);
  }
  const prefix = (head[1] || '').trim();
  let log = '';
  try {
    log = git(['log', '--reverse', '--topo-order', '-M', '--name-status', '--diff-filter=ADR', '--format=%x01%H', '--', CHECKS_DIR_REL]);
  } catch (err) {
    let born = true;
    try {
      git(['rev-parse', '--verify', '--quiet', 'HEAD']);
    } catch {
      born = false; // no commit yet: every file is not committed
    }
    if (born) throw new Error(`cannot put ${CHECKS_DIR_REL}/ in landing order: git log failed (${String(err.stderr || err.message).trim().slice(0, 300)})`);
  }
  const placed = new Map(); // repo path -> [commit index, sha]
  let idx = 0;
  for (const chunk of log.split('\x01')) {
    const lines = chunk.split(/\r?\n/).filter(Boolean);
    if (!lines.length) continue;
    const sha = lines[0].trim();
    idx += 1;
    for (const line of lines.slice(1)) {
      const parts = line.split('\t');
      if (parts[0] === 'A' && parts[1]) {
        placed.set(parts[1], [idx, sha]);
      } else if (parts[0] === 'D' && parts[1]) {
        placed.delete(parts[1]); // a file put back later lands again then
      } else if (/^R\d*$/.test(parts[0]) && parts[1] && parts[2]) {
        // A renumbered check (same slug) keeps its place. A different slug is a new check that git paired with a
        // removed one because both came from the README's template: it lands at this commit.
        const keep = slugOf(parts[1]) === slugOf(parts[2]) ? placed.get(parts[1]) : null;
        placed.set(parts[2], keep || [idx, sha]);
        placed.delete(parts[1]);
      }
    }
  }
  return files
    .map((f) => {
      const at = placed.get(`${prefix}${f.rel}`);
      return { ...f, order: at ? at[0] : Infinity, landed: at ? at[1] : '' };
    })
    .sort((a, b) => (a.order !== b.order ? (a.order < b.order ? -1 : 1) : a.n - b.n));
}

// Everything verify_theo_pwa.cjs needs before the browser starts: the files checked, ordered and loaded (a syntax
// error or a missing run() fails in seconds, not after the whole run). A check file runs nothing when loaded.
function loadChecks(repoRoot, suiteSrc, { git } = {}) {
  const listed = listCheckFiles(repoRoot);
  const nums = checkNumberProblems(suiteSrc, listed.files);
  const problems = [...listed.problems, ...nums.problems, ...runnerPlacementProblems(suiteSrc)];
  if (problems.length) return { files: [], numbers: nums.numbers, problems };
  let ordered;
  try {
    ordered = landingOrder(repoRoot, listed.files, git || defaultGit(repoRoot));
  } catch (err) {
    return { files: [], numbers: nums.numbers, problems: [err.message] };
  }
  for (const f of ordered) {
    let mod;
    try {
      mod = require(f.abs);
    } catch (err) {
      problems.push(`${f.rel} does not load: ${err && err.message}`);
      continue;
    }
    f.run = typeof mod === 'function' ? mod : mod && mod.run;
    if (typeof f.run !== 'function') problems.push(`${f.rel} must export run(ctx) (module.exports = { run })`);
  }
  return { files: problems.length ? [] : ordered, numbers: nums.numbers, problems };
}

// Runs the files one after another on the suite's page. `ctx` itself is frozen, so a check cannot hand the next one
// another evalJs; the objects in it (cdp, srv) are the suite's own, so a check puts back what it changes in them.
// `cdp.onEvent` feeds #4's lists: a check that replaces it fails here, as #4 would stop seeing errors. A check passes
// only by printing its own `[PASS] Adversarial #N:` line once while it runs. `sweep` holds #4's lists, only read here
// to name the check that left something for #4 to fail on.
async function runChecks(files, ctx, sweep = {}) {
  const shared = Object.freeze({ ...ctx, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
  const lists = ['consoleErrors', 'pageExceptions', 'leakedExternalUrls'].filter((k) => Array.isArray(sweep[k]));
  for (const f of files) {
    const before = lists.map((k) => sweep[k].length);
    const hook = ctx.cdp ? ctx.cdp.onEvent : undefined;
    const ownPass = new RegExp(`\\[PASS\\] Adversarial #${f.n}:`);
    const log = console.log;
    let printed = 0;
    console.log = (...args) => {
      if (ownPass.test(args.map(String).join(' '))) printed += 1;
      return log.apply(console, args);
    };
    try {
      await f.run(shared);
      if (ctx.cdp && ctx.cdp.onEvent !== hook) {
        ctx.cdp.onEvent = hook;
        throw new Error('replaced cdp.onEvent, which collects the console errors, exceptions and requests #4 sweeps; listen inside the page or keep the suite\'s handler');
      }
      if (printed !== 1) throw new Error(`printed its \`[PASS] Adversarial #${f.n}:\` line ${printed} times while it ran; a check passes by printing it once, at its end`);
    } catch (err) {
      if (err && typeof err.message === 'string' && !err.message.startsWith(`#${f.n} `)) {
        err.message = `#${f.n} (${f.rel}): ${err.message}`;
      }
      throw err;
    } finally {
      console.log = log;
    }
    const left = lists.map((k, i) => [k, sweep[k].length - before[i]]).filter(([, d]) => d > 0);
    if (left.length) {
      console.log(`[NOTE] #${f.n} (${f.rel}) left ${left.map(([k, d]) => `${d} ${k}`).join(', ')}; #4 fails the run on them`);
    }
  }
}

module.exports = {
  CHECKS_DIR_REL,
  CHECK_FILE_NAME_RE,
  LAST_INLINE_CHECK,
  SUITE_REL,
  findChecks,
  passLines,
  listCheckFiles,
  checkNumberProblems,
  runnerPlacementProblems,
  landingOrder,
  loadChecks,
  runChecks
};
