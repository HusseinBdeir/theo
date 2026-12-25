'use strict';
// The reload after a service worker takeover (js/app.js "shell-proof", sw.js 'theo-shell-proof').
// A page that is already the complete new build, under a worker that proves it is that build with a whole cache,
// does not reload. Everything else reloads once, as before: no answer, an older or newer worker, a page with a
// file from another build, a file that did not load, a cache with a hole, a controller that changes again.
// No browser: the real sw.js runs in a vm with a stand-in cache, the real app.js block runs against the real
// index.html tags, and the two talk over a stand-in MessageChannel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
const swSrc = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const indexSrc = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const BUILD = /CACHE_NAME = 'theo-remote-v([\d.]+)'/.exec(swSrc)[1];
const NEXT = '999.0.1';
const ORIGIN = 'https://theo.example.invalid';
const block = appSrc.slice(appSrc.indexOf('  // shell-proof:start'), appSrc.indexOf('  // shell-proof:end'));
const restamp = (text, to) => text.split(BUILD).join(to);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// The service worker, really run: its message handler answers on the port it is given.
function makeWorker({ build = BUILD, missing = [], brokenCache = false, silent = false } = {}) {
  const handlers = {};
  const gone = new Set(missing);
  const cache = { match: async (u) => (gone.has(String(u)) ? undefined : { ok: true }) };
  const self = { addEventListener: (type, fn) => (handlers[type] = fn), skipped: 0, skipWaiting() { this.skipped += 1; }, location: { href: `${ORIGIN}/sw.js?v=${build}`, origin: ORIGIN }, registration: {}, clients: {} };
  const ctx = { self, caches: { open: async () => { if (brokenCache) throw new Error('quota'); return cache; }, keys: async () => [], match: async () => undefined, delete: async () => true }, URL, Response: class {}, Request: class {}, console, setTimeout, clearTimeout, Map, Set, Promise };
  vm.runInNewContext(restamp(swSrc, build), ctx);
  const worker = {
    self,
    posted: [],
    postMessage(data, ports) {
      worker.posted.push(data);
      if (silent) return;
      handlers.message({ data, ports: ports || [], waitUntil() {} });
    }
  };
  return worker;
}

// Ports that deliver on the next turn, as real ones do.
class Channel {
  constructor() {
    const port1 = { onmessage: null, close() { port1.closed = true; } };
    this.port1 = port1;
    this.port2 = { postMessage: (data) => setTimeout(() => !port1.closed && port1.onmessage && port1.onmessage({ data }), 0) };
  }
}

// The document, read from the real index.html: its same-origin script and stylesheet tags.
function tagsOf(html) {
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]);
  const styles = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  return { scripts, styles };
}

function makePage({ html = indexSrc, appBuild = BUILD, ready = 'complete', unloaded = [], status = {}, extraScript = '', dropScript = '', href = `${ORIGIN}/` } = {}) {
  const tags = tagsOf(html);
  if (extraScript) tags.scripts.push(extraScript);
  if (dropScript) tags.scripts = tags.scripts.filter((s) => !s.includes(dropScript));
  const el = (attr, value, extra = {}) => ({ getAttribute: (n) => (n === attr ? value : null), ...extra });
  const doc = {
    readyState: ready,
    querySelectorAll: (sel) =>
      sel.startsWith('script')
        ? tags.scripts.map((s) => el('src', s))
        : tags.styles.map((s) => el('href', s, { sheet: unloaded.some((u) => s.includes(u)) ? null : {} }))
  };
  const perf = {
    getEntriesByName: (abs) => {
      if (unloaded.some((u) => abs.includes(u))) return [];
      const hit = Object.keys(status).find((u) => abs.includes(u));
      return [{ responseStatus: hit ? status[hit] : 200, decodedBodySize: 1200, encodedBodySize: 400, transferSize: 0 }];
    }
  };
  const loads = [];
  const window = { addEventListener: (type, fn) => type === 'load' && loads.push(fn) };
  const ctx = { document: doc, location: { href, origin: ORIGIN }, performance: perf, window, URL, setTimeout, clearTimeout, Promise, MessageChannel: Channel, console };
  const api = vm.runInNewContext(`${restamp(block, appBuild)}\n({ THEO_SHELL_STAMP, shellBuildOfStamp, askShellProof, readShellFacts, shellProofVerdict, shellMatchesWorker, createShellReloadGuard, SHELL_PROOF_TIMEOUT_MS })`, ctx);
  return { ...api, doc, perf, window, loads, ctx, facts: () => api.readShellFacts(doc, ctx.location, perf) };
}

// A page with its controller, wired as registerServiceWorker wires it.
function makeSession(page, firstWorker, { hadController = true, timeoutMs = 60 } = {}) {
  const s = { controller: firstWorker, reloads: 0 };
  const prove = async (worker) => {
    const build = page.shellBuildOfStamp(page.THEO_SHELL_STAMP);
    if (!build || !worker) return false;
    const proof = await page.askShellProof(worker, timeoutMs, Channel);
    s.lastVerdict = page.shellProofVerdict(build, page.facts(), proof);
    return s.lastVerdict === '';
  };
  const onChange = page.createShellReloadGuard({ hadController, controllerOf: () => s.controller, prove, reload: () => (s.reloads += 1) });
  s.takeOver = (worker) => {
    s.controller = worker;
    onChange();
  };
  return s;
}

test('the stamps the proof rests on are the release stamps', () => {
  assert.ok(appSrc.includes(`.register('sw.js?v=${BUILD}', { updateViaCache: 'none' })`), 'the literal registration is kept for release validation');
  assert.ok(appSrc.includes(`const THEO_SHELL_STAMP = 'js/app.js?v=${BUILD}';`), 'the build this file shipped in is a ?v= stamp, so the version tool moves it');
  assert.equal(makePage().shellBuildOfStamp('js/app.js?v=12.3.4'), '12.3.4');
  assert.equal(makePage().shellBuildOfStamp('js/app.js'), '');
  assert.ok(!/refreshingSw/.test(appSrc), 'the old unconditional reload is gone');
  assert.equal((appSrc.match(/location\.reload\(\)/g) || []).length, 1, 'one reload site, behind the guard');
});

test('the worker answers with its own cache, its shell list, and whether the cache is whole', async () => {
  const page = makePage();
  const whole = await page.askShellProof(makeWorker(), 100, Channel);
  assert.equal(whole.type, 'theo-shell-proof');
  assert.equal(whole.cache, `theo-remote-v${BUILD}`);
  assert.equal(whole.complete, true);
  assert.ok(whole.core.includes(`./js/app.js?v=${BUILD}`) && whole.core.includes('./index.html'));
  const holed = await page.askShellProof(makeWorker({ missing: [`./js/chat.js?v=${BUILD}`] }), 100, Channel);
  assert.equal(holed.complete, false, 'one shell file missing from the cache is not complete');
  const broken = await page.askShellProof(makeWorker({ brokenCache: true }), 100, Channel);
  assert.equal(broken.complete, false, 'a cache that cannot be opened is not complete');
  // Other messages are untouched, and a question with no port is ignored.
  const w = makeWorker();
  w.postMessage({ type: 'theo-shell-proof' });
  w.postMessage({ type: 'SKIP_WAITING' });
  assert.equal(w.self.skipped, 1);
});

test('the real shell: this index.html under its own worker is proven the same build', async () => {
  const page = makePage();
  const facts = page.facts();
  assert.equal(facts.assets.filter((a) => a.kind === 'script').length, 16);
  assert.equal(facts.assets.filter((a) => a.kind === 'style').length, 5);
  assert.ok(facts.assets.every((a) => a.loaded && a.rel.endsWith(`?v=${BUILD}`)));
  const proof = await page.askShellProof(makeWorker(), 100, Channel);
  assert.equal(page.shellProofVerdict(BUILD, facts, proof), '');
  // Opened as /index.html or with a query: the same files are still recognised.
  for (const href of [`${ORIGIN}/index.html`, `${ORIGIN}/?thread=abc#x`]) {
    const p = makePage({ href });
    assert.equal(p.shellProofVerdict(BUILD, p.facts(), proof), '', href);
  }
});

test('same build: the takeover does not reload, and stored work on the page is left alone', async () => {
  const page = makePage();
  const old = makeWorker();
  const s = makeSession(page, old);
  s.takeOver(makeWorker());
  await tick(20);
  assert.equal(s.reloads, 0);
  assert.equal(s.lastVerdict, '');
});

test('a first install never reloads (no controller before)', async () => {
  const s = makeSession(makePage(), null, { hadController: false });
  s.takeOver(makeWorker({ build: NEXT }));
  await tick(20);
  assert.equal(s.reloads, 0);
});

test('stale page: a worker of a newer build reloads once', async () => {
  const s = makeSession(makePage(), makeWorker());
  s.takeOver(makeWorker({ build: NEXT }));
  await tick(20);
  assert.equal(s.reloads, 1);
  assert.equal(s.lastVerdict, 'the worker is another build');
});

test('an open app through an update: one reload, not two, and the next upgrade still reloads', async () => {
  // The open page is the old build. Its old registration URL now serves the new worker: reload (needed).
  const oldPage = makeSession(makePage(), makeWorker());
  oldPage.takeOver(makeWorker({ build: NEXT }));
  await tick(20);
  assert.equal(oldPage.reloads, 1);
  // The reloaded page is the new build and registers the new URL: the same worker installs again and takes over.
  const fresh = makePage({ html: restamp(indexSrc, NEXT), appBuild: NEXT });
  const newPage = makeSession(fresh, makeWorker({ build: NEXT }));
  newPage.takeOver(makeWorker({ build: NEXT }));
  await tick(20);
  assert.equal(newPage.reloads, 0, 'the second reload is gone');
  // Later, with this page still open, a further release lands: that takeover reloads.
  newPage.takeOver(makeWorker({ build: '999.0.2' }));
  await tick(20);
  assert.equal(newPage.reloads, 1);
  newPage.takeOver(makeWorker({ build: '999.0.3' }));
  await tick(20);
  assert.equal(newPage.reloads, 1, 'never more than one reload from one page');
});

test('mixed shells reload', async () => {
  const proof = await makePage().askShellProof(makeWorker(), 100, Channel);
  const verdict = (opts) => {
    const p = makePage(opts);
    return p.shellProofVerdict(p.shellBuildOfStamp(p.THEO_SHELL_STAMP), p.facts(), proof);
  };
  // One tag from another build (a cached old index, or a half-deployed one).
  assert.equal(verdict({ html: indexSrc.replace(`js/chat.js?v=${BUILD}`, 'js/chat.js?v=1.0.0') }), 'a page file is from another build');
  // The whole document is an older index served from the cache while offline, under the new worker.
  assert.equal(verdict({ html: restamp(indexSrc, '1.0.0') }), 'a page file is from another build');
  // This file itself is older than the tag that loaded it (an old app.js answered for a new URL).
  assert.equal(verdict({ appBuild: '1.0.0' }), 'the worker is another build');
  // A script the worker does not know, and a shell file the page does not have.
  assert.equal(verdict({ extraScript: `js/extra.js?v=${BUILD}` }), 'a page file is not in the worker shell');
  assert.equal(verdict({ dropScript: 'js/outline.js' }), 'a shell file is missing from the page');
  // The worker's own list is not one build.
  const p = makePage();
  assert.equal(p.shellProofVerdict(BUILD, p.facts(), { ...proof, core: proof.core.map((u) => (u.includes('views.js') ? './js/views.js?v=1.0.0' : u)) }), 'the worker shell is not one build');
  assert.equal(p.shellProofVerdict(BUILD, p.facts(), { ...proof, core: proof.core.filter((u) => !u.includes('js/app.js')) }), 'this file is not in the worker shell');
  // The address of the worker proves nothing: a worker under the right URL with another cache is another build.
  assert.equal(p.shellProofVerdict(BUILD, p.facts(), { ...proof, cache: 'theo-remote-v1.0.0' }), 'the worker is another build');
});

test('a page that did not fully load reloads', async () => {
  const proof = await makePage().askShellProof(makeWorker(), 100, Channel);
  const verdict = (opts) => {
    const p = makePage(opts);
    return p.shellProofVerdict(BUILD, p.facts(), proof);
  };
  assert.equal(verdict({ unloaded: ['css/theo.css'] }), 'a page file did not load');
  assert.equal(verdict({ unloaded: ['js/transport.js'] }), 'a page file did not load');
  assert.equal(verdict({ status: { 'js/sidebar.js': 404 } }), 'a page file did not load');
  assert.equal(verdict({ status: { 'js/sidebar.js': 503 } }), 'a page file did not load');
  assert.equal(verdict({ ready: 'interactive' }), 'the page has not finished loading');
});

test('missing proof reloads once: no answer, a wrong answer, a cache with a hole, a worker that cannot be asked', async () => {
  const cases = {
    'an older worker that does not know the question': makeWorker({ silent: true }),
    'a cache with a hole (an install that was cut short, or evicted files)': makeWorker({ missing: [`./css/theo.css?v=${BUILD}`] }),
    'a cache that cannot be opened': makeWorker({ brokenCache: true }),
    'a worker that throws on postMessage': { postMessage() { throw new Error('InvalidStateError'); } },
    'a worker that answers something else': { postMessage: (d, ports) => ports[0].postMessage({ type: 'nope' }) },
    'a worker that answers nothing useful': { postMessage: (d, ports) => ports[0].postMessage(null) }
  };
  for (const [name, worker] of Object.entries(cases)) {
    const s = makeSession(makePage(), makeWorker());
    s.takeOver(worker);
    await tick(120);
    assert.equal(s.reloads, 1, name);
  }
  // No controller at all after the change.
  const s = makeSession(makePage(), makeWorker());
  s.takeOver(null);
  await tick(20);
  assert.equal(s.reloads, 1, 'a controller that went away');
  // The wait for an answer is bounded.
  const started = Date.now();
  assert.equal(await makePage().askShellProof(makeWorker({ silent: true }), 50, Channel), null);
  assert.ok(Date.now() - started < 1000);
  assert.ok(makePage().SHELL_PROOF_TIMEOUT_MS <= 3000, 'a page never waits long for a worker that will not answer');
});

test('a controller that changes again decides: the earlier answer is dropped', async () => {
  // Same build, then a newer one before the first answer arrives: exactly one reload.
  const s = makeSession(makePage(), makeWorker());
  s.takeOver(makeWorker());
  s.takeOver(makeWorker({ build: NEXT }));
  await tick(30);
  assert.equal(s.reloads, 1);
  // Newer, then back to the same build before the first answer: the last one decides, no reload.
  const t = makeSession(makePage(), makeWorker());
  t.takeOver(makeWorker({ build: NEXT }));
  t.takeOver(makeWorker());
  await tick(30);
  assert.equal(t.reloads, 0);
  // The controller is swapped without an event while the proof is out: the proof is about another worker, reload.
  const u = makeSession(makePage(), makeWorker());
  u.takeOver(makeWorker());
  u.controller = makeWorker();
  await tick(30);
  assert.equal(u.reloads, 1);
  // A proof that fails outright reloads.
  const page = makePage();
  let reloads = 0;
  const onChange = page.createShellReloadGuard({ hadController: true, controllerOf: () => ({}), prove: async () => { throw new Error('boom'); }, reload: () => (reloads += 1) });
  onChange();
  onChange();
  await tick(10);
  assert.equal(reloads, 1);
});

test('a page still loading waits for its load, within a bound, before it is judged', async () => {
  const page = makePage({ ready: 'loading' });
  const pending = page.shellMatchesWorker(makeWorker());
  await tick(10);
  assert.equal(page.loads.length, 1, 'it waits for the load event');
  page.doc.readyState = 'complete';
  page.loads[0]();
  assert.equal(await pending, true);
  assert.equal(await makePage().shellMatchesWorker(null), false, 'no worker, no proof');
  assert.equal(await makePage().shellMatchesWorker(makeWorker({ build: NEXT })), false);
});
