'use strict';
// Run with node scripts/verify_linked_recovery.cjs [--live]. Only synthetic rows in an isolated browser context.
const path = require('path');
const { openGateBrowserSession, openIsolatedPageTarget } = require('./_gate_browser.cjs');
const { buildWorkbenchFixture, startStaticServer } = require('./verify_experience.cjs');

async function exercise(mobile) {
  const api = window.__theoTestWs;
  const prefs = api.getModelRecommenderApi().getPrefs();
  Object.assign(prefs, { activeTab: mobile ? 'sessions' : 'chat', sidebarFilter: 'all', sessFilter: 'all',
    sidebarProvider: 'all', sessProvider: 'all', collapsedParentSessions: {} });
  const root = { id: 'parent-recovery', title: 'Bazooka <review>', provider: 'codex', open: true,
    status: 'completed', at: Date.now(), dot: 'idle' };
  const waves = Array.from({ length: 37 }, (_, i) => ({ ...root, id: 'wave-' + i,
    provider: ['codex', 'claude', 'antigravity'][i % 3], title: 'Wave ' + i, parentId: root.id }));
  const draw = (rows, groups = []) => {
    api.setAppStateForTest({ rows, groups, workspaces: [], approvals: [], generatedAt: Date.now() });
    api.renderAll();
    api.renderSidebar();
  };
  const items = mobile ? '.session-card.is-sub-card' : '.ide-tree-row.is-sub-row';
  const count = () => document.querySelectorAll(items).length;
  const heading = () => [...document.querySelectorAll('.missing-parent')].find(el =>
    Boolean(el.closest('#ide-sidebar-tree')) !== mobile);
  const check = (ok, why) => {
    if (!ok) throw new Error(why + ' ' + JSON.stringify({ mobile, count: count(), heading: heading()?.outerHTML, tab: prefs.activeTab }));
  };
  // A fresh browser can first see a Hub-created family several minutes after launch.
  const hub = { ...root, id: 'hub-family', title: 'Hub Error Resolution', createdAt: Date.now() - 300000 };
  const first = { ...waves[0], parentId: hub.id, createdAt: Date.now() - 120000 };
  const second = { ...waves[1], parentId: hub.id, createdAt: Date.now() };
  const button = () => document.querySelector((mobile ? '#view-sessions ' : '#ide-sidebar-tree ') +
    '[data-sub-toggle="hub-family"]');
  const live = { ...first, createdAt: undefined, directStreaming: true, parentUpdatedAt: Date.now() };
  draw([{ ...hub, createdAt: undefined, directStreaming: true }, live]);
  check(count() === 0, 'before first transcript scan');
  draw([{ ...hub, createdAt: new Date().toISOString() }, { ...first, createdAt: undefined }]);
  check(count() === 0, 'ISO creation time');
  draw([hub, first]);
  check(count() === 0 && button()?.getAttribute('aria-expanded') === 'false', 'initial Hub fold');
  draw([hub, first, second]);
  check(count() === 0 && button()?.textContent.includes('2'), 'count grows without opening');
  button().click();
  draw([second, hub, first]);
  check(count() === 2 && button()?.getAttribute('aria-expanded') === 'true', 'manual expansion survives updates');
  const grouped = { ...hub, group: 'launch', status: 'working' };
  const groups = [{ id: 'launch', name: 'Launch' }];
  const workers = [{ ...first, provider: 'claude' }, { ...second, provider: 'antigravity' }];
  const visibleRows = () => document.querySelectorAll(mobile
    ? '#sessions-full-list .session-card[data-session-id]' : '#ide-sidebar-tree .ide-tree-row[data-ide-open-session]').length;
  for (const smartFold of [true, false]) {
    prefs.smartFoldGroups = smartFold;
    prefs.openEditorTabs = [hub.id];
    if (smartFold) {
      draw([grouped, ...workers], groups);
      check(visibleRows() === 1 && count() === 0, 'closed workers stay hidden');
      prefs.openEditorTabs.push(first.id, second.id);
    }
    prefs.collapsedParentSessions[hub.id] = true;
    draw([grouped, ...workers], groups);
    check(visibleRows() === 1 && button()?.textContent.includes('2'), 'no workers loose in Today');
    prefs.collapsedParentSessions[hub.id] = false;
    draw([...workers, grouped], groups);
    check(visibleRows() === 3 && count() === 2, 'two linked workers before group sync');
    draw([grouped, ...workers.map(w => ({ ...w, group: grouped.group }))], groups);
    check(visibleRows() === 3 && count() === 2, 'no duplicate after group sync');
  }
  delete prefs.collapsedParentSessions[hub.id];
  const old = { ...hub, createdAt: 1000000000000 };
  draw([old, { ...live, directStreaming: false, linkedLaunchAt: Date.now() }]);
  check(count() === 0, 'worker streaming before its first listing');
  prefs.openEditorTabs = [hub.id, second.id];
  prefs.smartFoldGroups = true;
  draw([old, { ...first, createdAt: old.createdAt, open: false }, { ...second, status: 'working' }]);
  check(count() === 1 && button()?.getAttribute('aria-expanded') === 'true', 'hidden older worker preserves layout');
  prefs.smartFoldGroups = false;
  draw([old, first]);
  check(count() === 0, 'first new worker on an older session');
  button().click();
  check(count() === 1, 'first click expands new family');
  delete prefs.collapsedParentSessions[hub.id];
  draw([old, { ...first, createdAt: old.createdAt }, second]);
  check(count() === 2, 'older family keeps existing layout');
  draw(waves);
  check(count() === 37 && heading()?.textContent.includes('Linked sessions'), 'cold snapshot');
  draw([root, ...waves]);
  check(count() === 37 && !heading(), 'parent returns');
  const extras = Array.from({ length: 150 }, (_, i) => ({ ...root, id: 'extra-' + i, at: root.at - i - 1 }));
  draw([...waves, ...extras, { ...root, open: false, at: root.at - 500000 }]);
  check(count() === 37 && !heading(), 'older parent beyond display limit');
  draw(waves);
  check(count() === 37 && heading()?.textContent.includes(root.title) && !heading().querySelector('review'), 'retain escaped title');
  heading().click();
  check(count() === 0 && heading()?.getAttribute('aria-expanded') === 'false', 'collapse');
  draw([root, ...waves]);
  check(count() === 0 && !heading(), 'restore collapsed');
  draw(waves);
  heading().click();
  check(count() === 37, 'expand');
  const filter = mobile ? 'sessProvider' : 'sidebarProvider';
  prefs[filter] = 'claude';
  draw([root, ...waves]);
  check(count() === 0 && !heading(), 'provider filter excludes parent');
  const labels = document.querySelectorAll(mobile ? '.session-card .phone-state' : '#ide-sidebar-tree .ide-orphan-parent-pill');
  const expected = mobile ? 'Linked to ' + root.title : root.title;
  check(labels.length === 12 && [...labels].every(el => el.textContent.includes(expected) && !el.querySelector('review')), 'filtered children retain parent labels');
  prefs[filter] = 'all';
  draw([{ ...waves[0], parentId: '' }, ...waves.slice(1)]);
  check(count() === 36, 'unlink');
  draw([{ ...root, archived: true }, ...waves]);
  check(!heading() && count() === 0, 'archive');
  draw(waves.map(r => ({ ...r, parentId: '' })));
  check(!heading() && count() === 0, 'remove all links');
  const startLinked = id => {
    const action = document.createElement('button');
    action.dataset.sessAct = 'new-linked';
    action.dataset.id = id;
    document.body.appendChild(action);
    action.click();
    action.remove();
  };
  prefs.collapsedParentSessions[hub.id] = true;
  draw([hub, first]);
  startLinked(hub.id);
  if (mobile) {
    prefs.activeTab = 'sessions';
    api.renderAll();
  }
  check(count() === 2 && prefs.collapsedParentSessions[hub.id] === true, 'draft only reveals temporarily');
  button().click();
  check(count() === 0 && prefs.collapsedParentSessions[hub.id] === true, 'can fold during draft');

  if (!mobile) check(button()?.querySelector('.ide-draft-mark'), 'folded draft remains discoverable');

  // The headless command quarantine supplies the receipt, never a real Hub.
  const standalone = { ...old, provider: 'claude', deviceId: 'pc-fold', id: 'fold-plan' };
  const real = 'f1070001-0000-4000-8000-00000000000f';
  draw([standalone]);
  startLinked(standalone.id);
  let draft;
  window.__THEO_TEST_QUARANTINE_RES = cmd => {
    if (cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
    draft = cmd.draftThreadId;
    return { ok: true, mode: 'edge_ws', out: { ok: true, id: real, threadId: real, draftId: draft, streaming: true } };
  };
  const input = document.getElementById('composer-input');
  input.value = 'Synthetic fold check';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('composer-send-btn').click();
  for (let i = 0; i < 60 && prefs.selectedThreadId !== real; i++) await new Promise(r => setTimeout(r, 50));
  check(draft && prefs.selectedThreadId === real, 'linked send bound ' + prefs.selectedThreadId + ' ' + draft);
  check(prefs.collapsedParentSessions[standalone.id] === true, 'first send stays collapsed');
  prefs.collapsedParentSessions[standalone.id] = false;
  window.__theoComposerDrafts.bindDraftToReal(draft, real);
  check(prefs.collapsedParentSessions[standalone.id] === false, 'late receipt preserves manual expansion');
  return true;
}

async function main() {
  const rootDir = path.resolve(__dirname, '..');
  const browser = await openGateBrowserSession({ label: 'linked-recovery', rootDir });
  const { cdp } = browser;
  let server;
  try {
    if (!process.argv.includes('--live')) server = await startStaticServer(rootDir, buildWorkbenchFixture());
    const url = server ? 'http://127.0.0.1:' + server.port : 'https://theo.husseinbdeir.workers.dev';
    for (const mobile of [false, true]) {
      const page = await openIsolatedPageTarget(cdp);
      const send = (method, params) => cdp.send(method, params, page.sessionId);
      await send('Page.enable', {});
      await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__THEO_HEADLESS_TEST = true;' });
      await send('Emulation.setDeviceMetricsOverride', { width: mobile ? 390 : 1440, height: 900, deviceScaleFactor: 1, mobile });
      await send('Page.navigate', { url: url + '/?nosse=1' });
      for (let i = 0; i < 80; i++) {
        await new Promise(resolve => setTimeout(resolve, 150));
        if ((await send('Runtime.evaluate', { expression: '!!window.__theoTestWs?.renderAll' })).result.value) break;
      }
      const res = await send('Runtime.evaluate', { expression: '(' + exercise + ')(' + mobile + ')', awaitPromise: true, returnByValue: true });
      if (!res.result.value) throw new Error(res.exceptionDetails?.exception?.description || JSON.stringify(res));
      console.log('PASS', url, mobile ? 'mobile' : 'desktop', '37 linked rows, recovery, collapse, unlink, archive');
      await page.close();
    }
  } finally {
    server?.srv.close();
    await browser.close();
  }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
