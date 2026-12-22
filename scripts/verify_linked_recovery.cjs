'use strict';
// Run with node scripts/verify_linked_recovery.cjs [--live]. Only synthetic rows in an isolated browser context.
const path = require('path');
const { openGateBrowserSession, openIsolatedPageTarget } = require('./_gate_browser.cjs');
const { buildWorkbenchFixture, startStaticServer } = require('./verify_experience.cjs');

function exercise(mobile) {
  const api = window.__theoTestWs;
  const prefs = api.getModelRecommenderApi().getPrefs();
  Object.assign(prefs, { activeTab: mobile ? 'sessions' : 'chat', sidebarFilter: 'all', sessFilter: 'all',
    sidebarProvider: 'all', sessProvider: 'all', collapsedParentSessions: {} });
  const root = { id: 'parent-recovery', title: 'Bazooka <review>', provider: 'codex', open: true,
    status: 'completed', at: Date.now(), dot: 'idle' };
  const waves = Array.from({ length: 37 }, (_, i) => ({ ...root, id: 'wave-' + i,
    provider: ['codex', 'claude', 'antigravity'][i % 3], title: 'Wave ' + i, parentId: root.id }));
  const draw = rows => {
    api.setAppStateForTest({ rows, groups: [], workspaces: [], approvals: [], generatedAt: Date.now() });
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
      const res = await send('Runtime.evaluate', { expression: '(' + exercise + ')(' + mobile + ')', returnByValue: true });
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
