'use strict';

/**
 * Remembered browser-gate passes for scripts/deploy_cf.mjs.
 *
 * Every theo-hub bundle release (build_vsix.py) runs `deploy_cf.mjs --redeploy` on the PWA version that is already
 * live. Only theo-hub-bundle.zip differs, yet the deploy waited for the shared browser seat and reran the browser
 * gates (1,111 s of the 1,230 s release of theo-hub 2a03315, the seat held by ISABI suites). Now, when the gate
 * passes, deploy_cf.mjs records what it was shown, and a later --redeploy that would show it exactly the same thing
 * skips it and says so.
 *
 * The browser gate is the experience gate (verify_experience.cjs). Until 2026-12-12 a VS Code sidebar parity gate ran
 * beside it and the theo-hub sidebar folder was keyed too; that gate was retired when the owner stopped using VS Code,
 * so schema 2 keys no sidebar and a schema 1 (two-gate) record is never read.
 *
 * What the gate is shown, each part a sha-256 over its sorted (path, content sha-256) pairs:
 *   pwa      every staged public file except theo-hub-bundle.zip (the gate never loads it; every bundle release
 *            changes it)
 *   gates    deploy_cf.mjs, this file, the gate script and every ./ module they load (the experience gate's baseline
 *            is a commit pinned inside verify_experience.cjs, so its hash covers the baseline too)
 *   browser  the Edge or Chrome binary the gate launches: path, size, modified time and version folders
 *   system   the OS build and revision (ntoskrnl.exe), the installed font files and text engine (DWrite.dll; the gate
 *            measures text), the locale and time zone, and the Node or Electron runtime that drives the gate
 * A gate that fails on inputs with a recorded pass deletes that pass (forgetGatePass), so the latest result counts.
 * A pass counts for 7 days. The deploy keys the inputs before the browser seat wait and records a pass only if the
 * files the gate then served still give the same key (sameInputs), so an edit made during the wait is never recorded
 * as passed. Records live in ~/.theo/deploy-gate-passes (THEO_DEPLOY_GATE_PASS_DIR overrides), one file per key. A
 * record is local evidence, trusted as far as the user account that can write this checkout.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// 2: the experience gate alone, no sidebar part (2026-12-12). 1 was both gates with the sidebar keyed.
const SCHEMA = 2;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const KEEP_RECORDS = 40;
const STALE_TMP_MS = 60 * 60 * 1000;
const REQUIRED_GATES = Object.freeze(['experience']);
const BUNDLE_FILE = 'theo-hub-bundle.zip';
const GATE_SCRIPT_ENTRIES = Object.freeze(['deploy_cf.mjs', '_gate_pass_cache.cjs', 'verify_experience.cjs']);
const PART_ORDER = Object.freeze(['pwa', 'gates', 'browser', 'system']);
const PART_LABELS = Object.freeze({
  pwa: 'PWA files',
  gates: 'gate scripts',
  browser: 'browser',
  system: 'installed fonts or text engine'
});
const KEY_RE = /^[0-9a-f]{64}$/;
const RECORD_RE = /^theo-[0-9a-f]{64}\.json$/;
const TMP_RE = /^\.tmp-.*\.json$/;
const LOCAL_LOAD_RES = [
  /\brequire\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
  /\bimport\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
  /\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g,
  /\bimport\s+['"](\.{1,2}\/[^'"]+)['"]/g
];

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

// Stable digest of a flat { name: value } map (keys sorted; values strings or JSON).
function digestOf(map) {
  return sha256(
    Object.keys(map)
      .sort()
      .map((k) => `${k}\0${typeof map[k] === 'string' ? map[k] : JSON.stringify(map[k])}`)
      .join('\n')
  );
}

// Every plain file under dir as a posix relative path. A link or any other entry type stops the keying (a link could
// point anywhere, so its bytes are not a fixed input), and the deploy then runs the gates.
function listFilesRecursive(dir, prefix = '') {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...listFilesRecursive(path.join(dir, ent.name), rel));
    else if (ent.isFile()) out.push(rel);
    else throw new Error(`${path.join(dir, ent.name)} is not a plain file or folder`);
  }
  return out;
}

function hashFiles(baseDir, rels) {
  const files = {};
  for (const rel of [...rels].sort()) {
    let bytes = fs.readFileSync(path.join(baseDir, ...rel.split('/')));
    if (rel === 'install.ps1' && fs.existsSync(path.join(baseDir, BUNDLE_FILE))) {
      // A staged installer contains the archive digest after the browser gate.
      // Normalize only the verified pin so dry-run output has the same key as
      // the template. Any other installer change still invalidates the pass.
      const hash = sha256(fs.readFileSync(path.join(baseDir, BUNDLE_FILE)));
      const pin = Buffer.from("$expected = '" + hash + "'");
      const i = bytes.indexOf(pin);
      if (i >= 0) bytes = Buffer.concat([
        bytes.subarray(0, i), Buffer.from("$expected = '__THEO_HUB_SHA256__'"), bytes.subarray(i + pin.length)
      ]);
    }
    files[rel] = sha256(bytes);
  }
  return files;
}

function resolveLocalModule(scriptsDir, rel) {
  for (const cand of [rel, `${rel}.cjs`, `${rel}.js`, `${rel}.mjs`]) {
    const abs = path.join(scriptsDir, ...cand.split('/'));
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return cand;
  }
  return '';
}

// The gate entry scripts plus every module they load by a ./ path inside scripts/, followed to the end.
function collectGateScripts(scriptsDir, entries = GATE_SCRIPT_ENTRIES) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const want = queue.shift();
    const rel = resolveLocalModule(scriptsDir, want);
    if (!rel) {
      if (entries.includes(want)) throw new Error(`gate script missing: scripts/${want}`);
      continue;
    }
    if (seen.has(rel)) continue;
    seen.add(rel);
    const src = fs.readFileSync(path.join(scriptsDir, ...rel.split('/')), 'utf8');
    for (const re of LOCAL_LOAD_RES) {
      for (const m of src.matchAll(re)) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
        // A module outside scripts/ (../isabi-app) is the browser seat or another repo's tool, not gate code.
        if (target.startsWith('../') || target === '..') continue;
        queue.push(target);
      }
    }
  }
  return [...seen].sort();
}

function browserIdentity(exePath) {
  const abs = path.resolve(String(exePath || ''));
  const st = fs.statSync(abs);
  if (!st.isFile()) throw new Error(`browser binary ${abs} is not a file`);
  let versions = [];
  try {
    versions = fs
      .readdirSync(path.dirname(abs), { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^\d+(?:\.\d+){3}$/.test(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    versions = [];
  }
  return {
    path: process.platform === 'win32' ? abs.toLowerCase() : abs,
    size: st.size,
    mtimeMs: Math.round(st.mtimeMs),
    versions
  };
}

// Font folders the browser draws text from (Windows: machine and per-user), summarised as name, size and time.
function fontFolders() {
  if (process.platform !== 'win32') return [];
  return [
    path.join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'Fonts'),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts') : ''
  ].filter(Boolean);
}

// The Windows text engine: a monthly update can change text layout without touching a font file or os.release().
function textEngineStamp() {
  if (process.platform !== 'win32') return '';
  try {
    const st = fs.statSync(path.join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'System32', 'DWrite.dll'));
    return `${st.size}:${Math.round(st.mtimeMs)}`;
  } catch {
    return '';
  }
}

// The Windows revision: os.release() stops at the build (10.0.26300); a monthly update replaces the kernel.
function kernelStamp() {
  if (process.platform !== 'win32') return '';
  try {
    const st = fs.statSync(path.join(process.env.WINDIR || process.env.SystemRoot || 'C:\\Windows', 'System32', 'ntoskrnl.exe'));
    return `${st.size}:${Math.round(st.mtimeMs)}`;
  } catch {
    return '';
  }
}

// Dates and times on the page follow the default locale and time zone.
function localeStamp() {
  try {
    const o = Intl.DateTimeFormat().resolvedOptions();
    return `${o.locale}|${o.timeZone}`;
  } catch {
    return '';
  }
}

function runtimeLabel() {
  return process.versions.electron ? `node ${process.version} (electron ${process.versions.electron})` : `node ${process.version}`;
}

function systemIdentity(folders = fontFolders()) {
  const rows = [];
  for (const dir of folders) {
    let ents = [];
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of ents) {
      if (!ent.isFile()) continue;
      try {
        const st = fs.statSync(path.join(dir, ent.name));
        rows.push(`${path.basename(dir)}/${ent.name.toLowerCase()}\0${st.size}\0${Math.round(st.mtimeMs)}`);
      } catch {}
    }
  }
  return {
    platform: process.platform,
    release: os.release(),
    kernel: kernelStamp(),
    locale: localeStamp(),
    textEngine: textEngineStamp(),
    runtime: runtimeLabel(),
    fonts: sha256(rows.sort().join('\n')),
    fontCount: rows.length
  };
}

/**
 * The inputs the browser gate would see in this deploy, and their key.
 * stagedFiles: the posix paths buildDist() copied into distDir (walked when omitted).
 * system: tests pass a fixed one; the deploy reads systemIdentity().
 */
function computeGateInputs({ distDir, stagedFiles = null, scriptsDir, browserExe, entries = GATE_SCRIPT_ENTRIES, system = null } = {}) {
  if (!distDir || !scriptsDir || !browserExe) {
    throw new Error('computeGateInputs needs distDir, scriptsDir and browserExe');
  }
  const pwaRels = (Array.isArray(stagedFiles) ? stagedFiles : listFilesRecursive(distDir)).filter((rel) => rel !== BUNDLE_FILE);
  const files = {
    pwa: hashFiles(distDir, pwaRels),
    gates: hashFiles(scriptsDir, collectGateScripts(scriptsDir, entries))
  };
  // The browser consumes the reviewed turn fixtures outside scripts/. A changed test or
  // sample must invalidate a remembered pass even if the public assets are identical.
  if (Object.hasOwn(files.gates, 'pwa_checks/143-turn-rendering.cjs')) {
    Object.assign(files.gates, hashFiles(scriptsDir, [
      '../test/turn-fixtures/cases.json', '../test/turn-rendering.test.cjs'
    ]));
  }
  const browser = browserIdentity(browserExe);
  const sys = system && typeof system === 'object' ? system : systemIdentity();
  const parts = {
    pwa: digestOf(files.pwa),
    gates: digestOf(files.gates),
    browser: digestOf(browser),
    system: digestOf(sys)
  };
  const key = sha256(JSON.stringify({ schema: SCHEMA, gates: REQUIRED_GATES, parts: PART_ORDER.map((p) => [p, parts[p]]) }));
  return { key, parts, files, browser, system: sys };
}

/**
 * Whether the inputs the gates were served (keyed again after they ran) are the ones keyed before the seat wait.
 * { same, changes }: changes names what moved, as a miss does.
 */
function sameInputs(before, after) {
  if (!before || !after || !KEY_RE.test(String(before.key || '')) || !KEY_RE.test(String(after.key || ''))) {
    return { same: false, changes: 'the gate inputs have no usable key' };
  }
  return before.key === after.key ? { same: true, changes: '' } : { same: false, changes: describeChanges(before, after) };
}

function passDir(opts = {}) {
  return path.resolve(opts.dir || process.env.THEO_DEPLOY_GATE_PASS_DIR || path.join(os.homedir(), '.theo', 'deploy-gate-passes'));
}

function readRecord(file) {
  try {
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!rec || typeof rec !== 'object' || rec.schema !== SCHEMA) return null;
    if (!KEY_RE.test(String(rec.key || '')) || path.basename(file) !== `theo-${rec.key}.json`) return null;
    if (!Number.isFinite(rec.passedAt)) return null;
    return rec;
  } catch {
    return null;
  }
}

function listRecords(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => RECORD_RE.test(n));
  } catch {
    return [];
  }
  return names
    .map((n) => readRecord(path.join(dir, n)))
    .filter(Boolean)
    .sort((a, b) => b.passedAt - a.passedAt);
}

function fmtAge(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} days`;
}

function browserLabel(browser) {
  const b = browser || {};
  const name = /chrome\.exe$/i.test(String(b.path || '')) ? 'Chrome' : 'Edge';
  const ver = Array.isArray(b.versions) && b.versions.length ? ` ${b.versions[b.versions.length - 1]}` : '';
  return `${name}${ver}`;
}

function changedPaths(before = {}, after = {}) {
  const names = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...names].filter((n) => (before || {})[n] !== (after || {})[n]).sort();
}

// Which parts moved since an earlier record, with up to four file names each.
function describeChanges(rec, inputs) {
  const out = [];
  for (const part of PART_ORDER) {
    if ((rec.parts || {})[part] === inputs.parts[part]) continue;
    if (part === 'browser') {
      out.push(`browser (${browserLabel(rec.browser)} then, ${browserLabel(inputs.browser)} now)`);
      continue;
    }
    if (part === 'system') {
      const was = rec.system || {};
      const now = inputs.system || {};
      if (String(was.release || '?') !== String(now.release || '?')) {
        out.push(`OS build (${was.release || '?'} then, ${now.release || '?'} now)`);
      } else if (String(was.runtime || '?') !== String(now.runtime || '?')) {
        out.push(`runtime (${was.runtime || '?'} then, ${now.runtime || '?'} now)`);
      } else if (String(was.locale || '?') !== String(now.locale || '?')) {
        out.push(`locale or time zone (${was.locale || '?'} then, ${now.locale || '?'} now)`);
      } else if (String(was.kernel || '?') !== String(now.kernel || '?')) {
        out.push('Windows update');
      } else {
        out.push(PART_LABELS.system);
      }
      continue;
    }
    const names = changedPaths((rec.files || {})[part], inputs.files[part]);
    const shown = names.slice(0, 4).join(', ');
    const more = names.length > 4 ? `, +${names.length - 4} more` : '';
    out.push(names.length ? `${PART_LABELS[part]} (${shown}${more})` : PART_LABELS[part]);
  }
  return out.length ? out.join(', ') : 'record format';
}

function whyNotUsable(rec, inputs, now, maxAgeMs) {
  if (rec.key !== inputs.key) return 'its key does not match';
  const gates = Array.isArray(rec.gates) ? rec.gates : [];
  if (!REQUIRED_GATES.every((g) => gates.includes(g))) return 'it does not cover the experience gate';
  if (PART_ORDER.some((p) => (rec.parts || {})[p] !== inputs.parts[p])) return 'its parts do not match its key';
  const age = now - rec.passedAt;
  if (age < -CLOCK_SKEW_MS) return 'it is dated in the future';
  if (age > maxAgeMs) return `the matching pass is ${fmtAge(age)} old (limit ${fmtAge(maxAgeMs)})`;
  return '';
}

/**
 * { pass, reason }: pass is the usable record for these exact inputs, else null with a reason that says what changed
 * since the newest record.
 */
function findGatePass(inputs, opts = {}) {
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const maxAgeMs = Number.isFinite(opts.maxAgeMs) ? opts.maxAgeMs : MAX_AGE_MS;
  if (!inputs || !KEY_RE.test(String(inputs.key || '')) || !inputs.parts) {
    return { pass: null, reason: 'the gate inputs have no usable key' };
  }
  const dir = passDir(opts);
  const own = readRecord(path.join(dir, `theo-${inputs.key}.json`));
  if (own) {
    const why = whyNotUsable(own, inputs, now, maxAgeMs);
    return why ? { pass: null, reason: why } : { pass: own, reason: '' };
  }
  const newest = listRecords(dir).find((r) => r.key !== inputs.key);
  if (!newest) return { pass: null, reason: 'no pass recorded yet' };
  return {
    pass: null,
    reason: `no pass for these inputs; since the newest one (${fmtAge(now - newest.passedAt)} ago) these changed: ${describeChanges(newest, inputs)}`
  };
}

function describePass(pass, now = Date.now()) {
  return (
    `the experience gate passed ${fmtAge(now - pass.passedAt)} ago on these exact inputs ` +
    `(PWA files apart from ${BUNDLE_FILE}, gate scripts, ${browserLabel(pass.browser)}; pass ${String(pass.key).slice(0, 12)})`
  );
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err && err.code)) throw err;
      sleepSync(40 * (attempt + 1));
    }
  }
}

// Never throws: pruning is housekeeping. Keeps the newest KEEP_RECORDS records younger than twice the pass limit.
function prunePasses(dir, now = Date.now(), maxAgeMs = MAX_AGE_MS) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names.filter((x) => TMP_RE.test(x))) {
    try {
      const fp = path.join(dir, n);
      if (now - fs.statSync(fp).mtimeMs > STALE_TMP_MS) fs.unlinkSync(fp);
    } catch {}
  }
  const recs = [];
  for (const n of names.filter((x) => RECORD_RE.test(x))) {
    const fp = path.join(dir, n);
    const rec = readRecord(fp);
    let at = rec ? rec.passedAt : NaN;
    if (!Number.isFinite(at)) {
      try {
        at = fs.statSync(fp).mtimeMs;
      } catch {
        continue;
      }
    }
    recs.push({ fp, at });
  }
  recs.sort((a, b) => b.at - a.at);
  recs.forEach((r, idx) => {
    if (idx >= KEEP_RECORDS || now - r.at > 2 * maxAgeMs) {
      try {
        fs.unlinkSync(r.fp);
      } catch {}
    }
  });
}

/** Writes the pass for these inputs (atomic replace) and prunes old ones. Returns the record path. */
function recordGatePass(inputs, meta = {}, opts = {}) {
  if (!inputs || !KEY_RE.test(String(inputs.key || '')) || !inputs.parts || !inputs.files) {
    throw new Error('recordGatePass needs the inputs computeGateInputs returned');
  }
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const dir = passDir(opts);
  fs.mkdirSync(dir, { recursive: true });
  const rec = {
    schema: SCHEMA,
    key: inputs.key,
    passedAt: now,
    passedAtIso: new Date(now).toISOString(),
    gates: [...REQUIRED_GATES],
    parts: inputs.parts,
    files: inputs.files,
    browser: inputs.browser,
    system: inputs.system,
    pwaVersion: String(meta.pwaVersion || ''),
    redeploy: Boolean(meta.redeploy),
    gateRunMs: Number.isFinite(meta.gateRunMs) ? Math.round(meta.gateRunMs) : null,
    node: process.version
  };
  const target = path.join(dir, `theo-${inputs.key}.json`);
  const tmp = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}.json`);
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(rec, null, 2)}\n`);
    renameWithRetry(tmp, target);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw err;
  }
  prunePasses(dir, now, Number.isFinite(opts.maxAgeMs) ? opts.maxAgeMs : MAX_AGE_MS);
  return target;
}

/**
 * The gate failed on these inputs: drop any pass recorded for them, so the latest result is what a --redeploy sees.
 * Never throws. { removed, error }: error is set only when a record is there and could not be deleted (a busy or
 * locked file is retried first), so the deploy can say the next --redeploy must force the gates.
 */
function forgetGatePass(inputs, opts = {}) {
  if (!inputs || !KEY_RE.test(String(inputs.key || ''))) return { removed: false, error: '' };
  let fp = '';
  try {
    fp = path.join(passDir(opts), `theo-${inputs.key}.json`);
  } catch (err) {
    return { removed: false, error: (err && err.message) || String(err) };
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.unlinkSync(fp);
      return { removed: true, error: '' };
    } catch (err) {
      const code = err && err.code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return { removed: false, error: '' };
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(code)) {
        return { removed: false, error: (err && err.message) || String(err) };
      }
      sleepSync(40 * (attempt + 1));
    }
  }
}

/**
 * After the gate passed: key again what it was served (recompute()), and record the pass keyed before the seat wait
 * only when nothing moved. Never throws, so a recording problem can never fail a deploy.
 * Returns { recorded, warn, line } for the deploy to print.
 */
function recordIfUnchanged({ before, recompute, meta = {}, opts = {} } = {}) {
  try {
    const served = recompute();
    const check = sameInputs(before, served);
    if (!check.same) {
      return {
        recorded: false,
        warn: true,
        line: `Browser gate pass not recorded: these changed while the browser gate ran: ${check.changes}. The next --redeploy runs the gate again.`
      };
    }
    recordGatePass(before, meta, opts);
    return {
      recorded: true,
      warn: false,
      line: `Browser gate pass recorded (${before.key.slice(0, 12)}): a --redeploy of these same inputs within 7 days skips the browser gate.`
    };
  } catch (err) {
    return {
      recorded: false,
      warn: true,
      line: `Browser gate pass not recorded (${(err && err.message) || err}); the next --redeploy runs the gate again.`
    };
  }
}

module.exports = {
  BUNDLE_FILE,
  GATE_SCRIPT_ENTRIES,
  KEEP_RECORDS,
  MAX_AGE_MS,
  REQUIRED_GATES,
  browserIdentity,
  collectGateScripts,
  computeGateInputs,
  describeChanges,
  describePass,
  findGatePass,
  forgetGatePass,
  passDir,
  prunePasses,
  recordGatePass,
  recordIfUnchanged,
  sameInputs,
  systemIdentity
};
