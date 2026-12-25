'use strict';

// Adversarial #160: separate editor strips on two pages sharing one browser profile.
module.exports = {
  async run({ assert, cdp, baseUrl, sleep }) {
    const { browserContextId } = await cdp.send('Target.createBrowserContext');
    const page = async () => {
      const { targetId } = await cdp.send('Target.createTarget', { browserContextId, url: baseUrl + '/manifest.json' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      const send = (name, args = {}) => cdp.send(name, args, sessionId);
      const read = async expression => {
        const out = await send('Runtime.evaluate', { expression, returnByValue: true });
        if (out.exceptionDetails) throw Error(out.exceptionDetails.exception?.description || out.exceptionDetails.text);
        return out.result.value;
      };
      const wait = async expression => {
        for (let i = 0; i < 100; i++) {
          if (await read(expression).catch(() => false)) return;
          await sleep(80);
        }
        assert.fail('Window did not load ' + expression);
      };
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await wait('location.pathname === "/manifest.json"');
      const load = async reload => {
        await read('window.oldDocument160 = true');
        if (reload) await send('Page.reload', { ignoreCache: true });
        else await send('Page.navigate', { url: baseUrl + '/?nosse=1' });
        await wait('!window.oldDocument160 && window.__theoTestWs?.getState()?.rows?.length');
      };
      return { read, load, wait };
    };
    const ids = Array.from({ length: 205 }, (_, i) => '16000000-0000-4000-8000-' + String(i).padStart(12, '0'));
    const [a,b] = ids;
    const rows = ids.map((id, i) => ({ id, provider: 'codex', title: 'Window ' + i,
      deviceId: 'pc160', status: 'idle', unread: false, at: Date.now() - (i === 1 ? 6 * 86400000 : 0) }));
    const prefs = 'window.__theoTestWs.getModelRecommenderApi().getPrefs()';
    const strip = `[...document.querySelectorAll('#ide-editor-tabs [data-editor-tab-id]')].map(el=>el.dataset.editorTabId)`;
    const reopen = async p => {
      // Smart Fold hides a six-day-old idle row after its tab closes.
      if (await p.read(prefs + '.smartFoldGroups')) await p.read("document.getElementById('ide-smart-fold-btn').click()");
      const group = '.ide-tree-group-btn[data-group-id="recent:week"]';
      await p.wait(`document.querySelector('${group}') !== null`);
      await p.read(`if (!document.querySelector('[data-ide-open-session="${b}"]')) document.querySelector('${group}').click()`);
      await p.wait(`document.querySelector('[data-ide-open-session="${b}"]') !== null`);
      await p.read(`document.querySelector('[data-ide-open-session="${b}"]').click()`);
    };
    const close = (p,id) => p.read(`document.querySelector('[data-close-editor-tab="${id}"]').click()`);
    const seed = async (p, tabs, fold, extra = {}, frame = rows.slice(0, tabs.length)) => {
      const settings = { selectedThreadId: a, openEditorTabs: tabs, activeTab: 'chat',
        composerMode: 'reply', desktopWorkbenchBootV92: true, smartFoldGroups: fold, ...extra };
      const state = { generatedAt: Date.now(), rows: frame, device: { id: 'pc160' },
        groups: [], workspaces: [], approvals: [] };
      await p.read(`Object.keys(localStorage).filter(k=>k.startsWith('theo_tab_decision_v1:')).forEach(k=>localStorage.removeItem(k));
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(${JSON.stringify(settings)}));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: ${JSON.stringify(state)}, threads: {}, updatedAt: Date.now() }))`);
      await p.load(false);
    };
    try {
      const late = await page(), writer = await page();
      await seed(late, [a,b], true);
      const local = "JSON.parse(sessionStorage.getItem('theo_window_closed_tabs_v1'))";
      assert.strictEqual(await late.read(local + '.device'), '');
      await writer.read(`localStorage.setItem('theo_remote_devid_v1', JSON.stringify('device160'))`);
      await late.wait(local + ".device === 'device160'");
      await writer.read(`sessionStorage.setItem('theo_window_closed_tabs_v1', JSON.stringify({
        ids: [], device: 'device160', tabs: { openEditorTabs: ['${b}'], selectedThreadId: '${b}' }
      }));
      localStorage.setItem('theo_pwa_tabs_windows_v1', JSON.stringify({ other: { ids: ['${ids[2]}'], at: Date.now() } }))`);
      await seed(writer, [a], true);
      assert.deepStrictEqual(await writer.read(prefs + '.openEditorTabs'), [a], 'fresh navigation ignores clones and presence');
      await late.load(true);
      assert.deepStrictEqual(await late.read(prefs + '.openEditorTabs'), [a,b], 'device creation preserves the window');

      for (const fold of [true, false]) {
        const first = await page(), second = await page();
        await seed(first, [a,b], fold);
        await second.load(false);
        assert.strictEqual(await first.read(prefs + '.smartFoldGroups'), fold);
        assert.deepStrictEqual(await first.read(strip), [a,b]);
        await close(second,b);
        assert.deepStrictEqual(await second.read(strip), [a]);
        for (const frame of [[rows[0]], [rows[0], { ...rows[1], status: 'working' }], rows.slice(0,2)]) {
          await first.read(`window.__theoTestWs.getState().rows = ${JSON.stringify(frame)}; window.__theoTestWs.renderAll()`);
          assert.deepStrictEqual(await first.read(prefs + '.openEditorTabs'), [a,b]);
        }
        await first.load(true);
        assert.deepStrictEqual(await first.read(strip), [a,b], 'sibling close must not remove B on reload');
        await first.read(`window.__theoTestWs.getState().rows[1].status = 'idle'; window.__theoTestWs.renderAll()`);
        assert.deepStrictEqual(await first.read(strip), [a,b]);
        // An older window saves its selection after another window closed B.
        await first.read(`document.querySelector('[data-editor-tab-id="${b}"]').click()`);
        assert.strictEqual(await first.read(prefs + '.selectedThreadId'), b);
        const freshWindow = await page();
        await freshWindow.load(false);
        assert.deepStrictEqual(await freshWindow.read(strip), [a], 'fresh window ignores a stale sibling save');
        assert.strictEqual(await freshWindow.read(prefs + '.selectedThreadId'), a);
        await freshWindow.read("document.getElementById('btn-split-editor').click()");
        assert.strictEqual(await freshWindow.read(prefs + '.splitRightThreadId'), '__new__', 'split skips closed B');
        await reopen(second);
        // Wait for the initiating window to finish opening B before starting
        // a fresh navigation that reads the shared preferences.
        await second.wait(`${strip}.includes("${b}") && JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).openEditorTabs.includes("${b}")`);
        const reopened = await page();
        await reopened.load(false);
        assert.deepStrictEqual(await reopened.read(strip), [a,b], 'fresh window honors deliberate reopen');
        await close(second,b);
        await close(first,a);
        await second.load(true);
        assert.deepStrictEqual(await second.read(strip), [a], 'keep local close and ignore sibling selection');
        await close(second,a);
        await first.load(true);
        assert.deepStrictEqual(await first.read(strip), [b]);
        await second.load(true);
        assert.deepStrictEqual(await second.read(strip), ['__home__']);
        assert.strictEqual(await second.read(prefs + '.selectedThreadId'), '__home__');
      }
      const stale = await page(), active = await page(), notice = await page();
      await seed(stale, [a], false, {mruEditorTabIds:[b]}, rows.slice(0,2));
      await stale.read("document.getElementById('btn-split-editor').click()");
      assert.strictEqual(await stale.read(prefs + '.splitRightThreadId'), '__new__', 'idle MRU is not an open peer');
      const hostOpen = [rows[0], {...rows[1],open:true}];
      await seed(active, [a], false, {}, hostOpen);
      await seed(notice, [a], false, {}, hostOpen);
      const owner = await page();
      await seed(owner, [a,b], false);
      await close(owner,b);
      await active.read("document.getElementById('btn-split-editor').click()");
      assert.strictEqual(await active.read(prefs + '.splitRightThreadId'), '__new__', 'live cross-window close beats stale host');
      const nav = clicked => notice.read(`window.__theoTestWs.applyNotificationNav({threadId:'${b}',provider:'codex',clicked:${clicked}})`);
      assert.strictEqual(await nav(false), false, 'passive notification cannot undo the close');
      assert.strictEqual(await nav(true), true, 'deliberate notification click reopens');
      const confirmed = await page();
      await confirmed.load(false);
      assert.deepStrictEqual(await confirmed.read(strip), [a,b], 'notification reopen survives fresh navigation');

      const early = await page(), closer = await page();
      await seed(early, [a], false, {}, rows.slice(0,2));
      await seed(closer, [a,b], false);
      await close(closer,b);
      await reopen(early);
      const afterReopen = await page();
      await afterReopen.load(false);
      assert.deepStrictEqual(await afterReopen.read(strip), [a,b], 'open from a sibling without local close history');
      const upgraded = await page(), oldWriter = await page();
      await seed(upgraded, [a,b], false);
      await oldWriter.read(`localStorage.removeItem('theo_tab_decision_v1:__legacy__');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          selectedThreadId: '${a}', openEditorTabs: ['${a}'], closedEditorTabIds:['${b}']
        }))`);
      await upgraded.load(true);
      assert.deepStrictEqual(await upgraded.read(strip), [a,b], 'upgrade retains established local strip');
      await oldWriter.read(`localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        selectedThreadId: '${b}', openEditorTabs: ['${a}','${b}'], activeTab: 'chat', desktopWorkbenchBootV92: true
      }))`);
      await oldWriter.load(false);
      assert.deepStrictEqual(await oldWriter.read(strip), [a], 'a legacy close survives an older client save');
      const boundary = await page();
      await boundary.read(`localStorage.setItem('theo_tab_decision_v1:${b}', '-1');
        for (let i=0; i<1000; i++) localStorage.setItem('theo_tab_decision_v1:other-' + i, String(i+2));
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          selectedThreadId: '${b}', openEditorTabs: ['${a}','${b}'], desktopWorkbenchBootV92: true
        }))`);
      await boundary.load(false);
      assert.deepStrictEqual(await boundary.read(strip), [a,b], 'pruning an old reopen cannot restore the legacy close');
      assert.strictEqual(await boundary.read(`localStorage.getItem('theo_tab_decision_v1:${b}')`), null);
      const original = await page(), sibling = await page();
      await seed(original, [a,b], true);
      await seed(sibling, [a], true);
      await original.load(true);
      assert.deepStrictEqual(await original.read(prefs + '.openEditorTabs'), [a,b], 'partial sibling write without close');
      await sibling.read(`sessionStorage.setItem('theo_window_closed_tabs_v1', JSON.stringify({
        ids: ['${b}'], device: JSON.parse(localStorage.getItem('theo_remote_devid_v1') || '""')
      }))`);
      const fresh = await page();
      await seed(fresh, [a,b], false);
      await sibling.load(true);
      assert.deepStrictEqual(await sibling.read(strip), [a], 'upgrade respects legacy close');
      await reopen(sibling);
      await sleep(150);
      assert.deepStrictEqual(await sibling.read(strip), [a,b], 'explicit reopen');
      await close(fresh,b);
      await sibling.load(true);
      assert.deepStrictEqual(await sibling.read(strip), [a,b], 'explicit reopen survives stale close');
      const split = await page(), linked = await page(), history = await page();
      await seed(split, [b,a], true, { splitViewOpen: true, splitFocusedPane: 'right', splitLeftThreadId: b, splitRightThreadId: a });
      const draft = { selectedThreadId: '__new__', composerMode: 'new-claude',
        newSessionParentId: a, newSessionGroupId: 'g160', newSessionLinkedMode: 'chat' };
      await seed(linked, [a,b], true, draft);
      const archived = [rows[0], ...rows.slice(1,3).map(r => ({...r, status:'idle', archived:true}))];
      await seed(history, [a,b,ids[2]], true, { historyTabs: [b] }, archived);
      await seed(await page(), [a,b], true, {}, archived);
      await history.load(true);
      assert.deepStrictEqual(await history.read(prefs + '.openEditorTabs'), [a,b], 'only history can keep an archived tab');
      await seed(await page(), [a,b], true);
      await split.load(true);
      assert.deepStrictEqual(await split.read(prefs + '.openEditorTabs'), [b,a], 'preserve order');
      assert.deepStrictEqual(await split.read(`((p)=>[p.splitViewOpen,p.splitLeftThreadId,p.splitRightThreadId])(${prefs})`), [true,b,a]);
      await linked.load(true);
      for (const [key,value] of Object.entries(draft)) assert.strictEqual(await linked.read(prefs + '.' + key), value, key);

      const quota = await page();
      await seed(quota, [a,b], true);
      await quota.read(`const write160 = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (this === sessionStorage && key === 'theo_window_closed_tabs_v1') throw new DOMException('full', 'QuotaExceededError');
          return write160.call(this, key, value);
        }; true`);
      await close(quota,b);
      assert.strictEqual(await quota.read(local), null, 'discard stale snapshot on write failure');
      await quota.load(true);
      assert.deepStrictEqual(await quota.read(strip), [a]);

      const large = await page();
      await seed(large, ids, true);
      await large.wait(`!!document.querySelector('#ide-sidebar-tree [data-ide-open-session="${ids.at(-1)}"]')`);
      assert.deepStrictEqual(await large.read(prefs + '.openEditorTabs'), ids, 'no startup truncation');
      await seed(await page(), [a], true);
      await large.load(true);
      assert.deepStrictEqual(await large.read(prefs + '.openEditorTabs'), ids, 'all 205 slots survive a sibling save');
      console.log('[PASS] Adversarial #160: window tabs survive sibling saves, completion and reload with Smart Fold on and off');
    } finally {
      await cdp.send('Target.disposeBrowserContext', { browserContextId });
    }
  }
};
