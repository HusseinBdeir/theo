'use strict';

// node scripts/verify_release_progress.cjs [path/to/theo-hub/unsaved-work.js]
// Fresh headless profile and contexts, loopback fixture only. Never attach to a shared browser.
const assert = require('node:assert/strict');
const path = require('node:path');
const { startStaticServer } = require('./verify_experience.cjs');
const { openGateBrowserSession, openIsolatedPageTarget, closeHttpServer } = require('./_gate_browser.cjs');
const rootDir = path.resolve(__dirname, '..');
const hub = process.argv[2] && require(path.resolve(process.argv[2]));
const now = Date.now();
const min = 60000;
const event = (revision, phase, fields = {}) => ({
  phase, revision, submissionId: 'test-run', submittedAt: now - 12 * min, updatedAt: now - min,
  ...fields
});
function queue(progressRev, ...progress) {
  const room = { reservationV: 1, progressRev, progress, serverTime: now, lock: null, entries: [] };
  if (!hub) return room;
  const result = hub.sanitizeReleaseQueueForRemote(hub.buildReleaseQueueView(room, { nowMs: now }));
  assert.equal(result.progressRev, progressRev);
  return result;
}

async function check(browser, url, width) {
  const phone = width < 600;
  const target = await openIsolatedPageTarget(browser.cdp);
  const send = (name, args = {}) => browser.cdp.send(name, args, target.sessionId);
  async function js(expression) {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true });
    assert(!res.exceptionDetails, res.exceptionDetails?.exception?.description || expression);
    return res.result.value;
  }
  try {
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: phone });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__THEO_HEADLESS_TEST = true;
      window.testNow = ${now};
      Date.now = () => window.testNow;
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        edgeAccessKey: 'fixture-only', desktopWorkbenchBootV92: true, sound: false, activeTab: 'pulse'
      }));
    ` });
    await send('Page.navigate', { url: url + '/?nosse=1&tab=pulse' });
    for (let i = 0; i < 100 && !(await js('Boolean(window.__theoIngestHostState && document.readyState === "complete")')); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const body = phone ? '#pulse-release-line-body' : '#ide-sidebar-release';
    const ingest = async (q, id = 'a') => {
      const snap = { device: { id, name: id, online: true }, generatedAt: now, rows: [], approvals: [], releaseQueue: { v: 1, ...q } };
      await js(`window.__theoIngestHostState(${JSON.stringify(snap)}, "${id}")`);
    };
    const text = () => js(`document.querySelector('${body}')?.textContent.replace(/\\s+/g,' ').trim() || ''`);
    const state = () => js('window.__theoTestWs.getState().releaseQueue');
    const count = () => js(`document.querySelectorAll('${body} .rl-progress').length`);
    const tick = (minutes) => js(`window.testNow = ${now + minutes * min}; window.__theoTestWs.refreshSilentTaskAges()`);
    await ingest({});
    if (phone) await js(`document.querySelector('[data-tab="pulse"]').click()`);
    assert.equal(await count(), 0);
    await ingest(queue(1, event(1, 'RECEIVED', { stage: 'Preflight' })));
    if (!phone) {
      assert.equal(await js('document.getElementById("ide-status-release").hidden'), false);
      await js('document.getElementById("ide-status-release").click()');
    }
    assert.match(await text(), /Received.*Preflight/);
    assert.doesNotMatch(await text(), /in line|Tests|releasing/i);
    await ingest(queue(2, event(2, 'WAITING', { stage: 'Host slot' })));
    assert.match(await text(), /Waiting for tests.*Host slot.*Waiting 12m/);
    const tests = {
      candidateVersion: '19.7.2', stage: 'Release checks', activeCheck: 'Mobile layout',
      testStartedAt: now - 8 * min, testElapsedMs: 7 * min, passed: 158, shadow: true
    };
    await ingest(queue(4, event(4, 'TESTING', tests), event(3, 'WAITING')));
    assert.match(await text(), /Testing v19\.7\.2.*Updated 1m ago.*Release checks.*Mobile layout.*158 passed.*Waited 4m.*Tests 8m/);
    assert.doesNotMatch(await text(), /%|ETA| of |Waiting for tests/);
    await tick(2);
    assert.match(await text(), /Updated 3m ago.*Tests 10m/);
    await tick(15);
    assert.match(await text(), /Stale.*16m ago.*At last update.*Tests 7m/);
    await tick(0);
    const legacy = { changedAt: now + 10, waiting: [{ id: 'older', pos: 1, label: 'Queue row' }] };
    await ingest(legacy, 'legacy');
    assert.match(await text(), /Testing.*Queue row/);
    assert.equal((await state()).bestReleaseQueueDeviceId, 'legacy');
    await ingest(queue(3, event(3, 'WAITING')));
    assert.match(await text(), /Testing.*Last known.*Tests 7m/);
    await ingest({ ...queue(4, event(4, 'WAITING')), offline: true });
    assert.match(await text(), /Testing.*Offline.*Tests 7m/);
    await ingest(queue(5, event(5, 'TESTING', { ...tests, shadow: false, total: 194 })));
    assert.match(await text(), /158 of 194 passed/);
    assert.doesNotMatch(await text(), /Offline|Last known/);
    await ingest({ reservationV: 1, progressRev: -1, progress: [] }, 'broken');
    assert.equal((await state()).progressRev, 5);
    for (const [revision, phase, expected] of [[6, 'READY', 'Preflight passed'], [7, 'REBUILDING', 'Rebuilding'],
      [8, 'PUBLISHING', 'Publishing'], [9, 'RECONCILING', 'Checking publication']]) {
      await ingest(queue(revision, event(revision, phase, tests)));
      assert((await text()).includes(expected));
      assert.match(await text(), /Waited 4m.*Tests 7m/);
      assert.doesNotMatch(await text(), /Verified live/);
    }
    const failure = { outcomeId: 'a'.repeat(32), reason: 'Live check failed', ...tests };
    await ingest(queue(11, event(10, 'INTERVENTION', failure), event(11, 'INTERVENTION', { ...failure, submissionId: 'retry' })));
    assert.equal(await count(), 1);
    assert.match(await text(), /Needs attention.*Live check failed/);
    await ingest(queue(12, event(12, 'VERIFIED', { ...tests, outcomeId: 'b'.repeat(32) })));
    await ingest(queue(10, event(10, 'INTERVENTION', failure)));
    assert.match(await text(), /Verified live/);
    await tick(11);
    assert.equal(await count(), 0);
    await tick(0);
    await ingest({ reservationV: 1, progressRev: 13, progress: [
      null, event(14, 'TESTING'), event(13, '__proto__'), event(13, 'TESTING', {
        stage: '<img src=x onerror=alert(1)>', candidateVersion: '<b>', passed: -1, reason: 'Bearer private',
        attemptId: 'private', testElapsedMs: -2, activeCheck: 'Mobile'.repeat(5)
      })
    ] });
    assert.doesNotMatch(JSON.stringify((await state()).progress), /private|onerror|<b>|passed|testElapsedMs/);
    assert.match(await text(), /Testing.*Mobile/);
    const fit = await js(`(() => {
      const el = document.querySelector('${body} .rl-progress');
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, width: b.width, overflow: el.scrollWidth - el.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - innerWidth };
    })()`);
    assert(fit.width > 100 && fit.left >= 0 && fit.right <= width && fit.overflow <= 1 && fit.pageOverflow <= 1, JSON.stringify(fit));
    const history = Array.from({ length: 20 }, (_, i) => event(14 + i, 'VERIFIED', { submissionId: 'old-' + i }));
    await ingest(queue(34, ...history, event(34, 'TESTING', tests)));
    assert.equal(await count(), 1);
    assert.match(await text(), /Testing.*Queue row/);
    await ingest(queue(35));
    assert.equal(await count(), 0);
    assert.match(await text(), /Queue row/);
    await ingest(queue(36, event(36, 'TESTING', { ...tests, entryIds: ['first'] })));
    await ingest(queue(37, event(35, 'WAITING'), event(37, 'RECEIVED', { submissionId: 'next', stage: 'Preflight' })));
    assert.equal(await count(), 2);
    assert.match(await text(), /Received.*Testing/);
    await ingest(queue(38, event(36, 'TESTING', { ...tests, entryIds: ['first'] }),
      event(38, 'PUBLISHING', { submissionId: 'batch', entryIds: ['first', 'second'] })));
    assert.equal(await count(), 1);
    assert.match(await text(), /Publishing/);
    assert.deepEqual(await js('window.__theoTestWs.getBoundaryErrors()'), {});
    console.log('PASS release progress at ' + width + 'px' + (hub ? ' via Hub' : ''));
  } finally {
    await target.close();
  }
}

async function run() {
  delete process.env.THEO_SHARED_CDP_WS;
  const { srv, port } = await startStaticServer(rootDir, { cachePayload: { state: {}, threads: {} } });
  let browser;
  try {
    browser = await openGateBrowserSession({ label: 'theo-release-progress', rootDir });
    for (const width of [1366, 320, 390]) await check(browser, 'http://127.0.0.1:' + port, width);
  } finally {
    await browser?.close();
    await closeHttpServer(srv);
  }
}
run().catch((err) => { console.error(err); process.exitCode = 1; });
