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
      await wait('location.pathname === "/manifest.json"');
      const load = async reload => {
        await read('window.oldDocument160 = true');
        if (reload) await send('Page.reload', { ignoreCache: true });
        else await send('Page.navigate', { url: baseUrl + '/?nosse=1' });
        await wait('!window.oldDocument160 && window.__theoTestWs?.getState()?.rows?.length');
      };
      return { read, load };
    };
    const ids = Array.from({ length: 205 }, (_, i) => '16000000-0000-4000-8000-' + String(i).padStart(12, '0'));
    const [a,b] = ids;
    const rows = ids.map((id, i) => ({ id, provider: 'codex', title: 'Window ' + i,
      deviceId: 'pc160', status: i === 1 ? 'working' : 'idle', unread: false, at: Date.now() }));
    const prefs = 'window.__theoTestWs.getModelRecommenderApi().getPrefs()';
    const strip = `[...document.querySelectorAll('#ide-editor-tabs [data-editor-tab-id]')].map(el=>el.dataset.editorTabId)`;
    const close = (p,id) => p.read(`document.querySelector('[data-close-editor-tab="${id}"]').click()`);
    const seed = async (p, tabs, fold) => {
      const settings = { selectedThreadId: a, openEditorTabs: tabs, activeTab: 'chat',
        composerMode: 'reply', desktopWorkbenchBootV92: true, smartFoldGroups: fold };
      const state = { generatedAt: Date.now(), rows: rows.slice(0, tabs.length), device: { id: 'pc160' },
        groups: [], workspaces: [], approvals: [] };
      await p.read(`localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(${JSON.stringify(settings)}));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: ${JSON.stringify(state)}, threads: {}, updatedAt: Date.now() }))`);
      await p.load(false);
    };
    try {
      for (const fold of [true, false]) {
        const first = await page(), second = await page();
        await seed(first, [a,b], fold);
        await second.load(false);
        assert.strictEqual(await first.read(prefs + '.smartFoldGroups'), fold);
        assert.deepStrictEqual(await first.read(strip), [a,b]);
        await close(second,b);
        assert.deepStrictEqual(await second.read(strip), [a]);
        for (const frame of [[rows[0]], [rows[0], { ...rows[1], status: 'idle' }]]) {
          await first.read(`window.__theoTestWs.getState().rows = ${JSON.stringify(frame)}; window.__theoTestWs.renderAll()`);
          assert.deepStrictEqual(await first.read(prefs + '.openEditorTabs'), [a,b]);
        }
        await first.load(true);
        assert.deepStrictEqual(await first.read(strip), [a,b], 'sibling close must not remove B on reload');
        await first.read(`window.__theoTestWs.getState().rows[1].status = 'idle'; window.__theoTestWs.renderAll()`);
        assert.deepStrictEqual(await first.read(strip), [a,b]);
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
      await sibling.read(`document.querySelector('[data-ide-open-session="${b}"]').click()`);
      await sleep(150);
      assert.deepStrictEqual(await sibling.read(strip), [a,b], 'explicit reopen');
      await close(fresh,b);
      await sibling.load(true);
      assert.deepStrictEqual(await sibling.read(strip), [a,b], 'explicit reopen survives stale close');
      const large = await page();
      await seed(large, ids, true);
      assert.deepStrictEqual(await large.read(prefs + '.openEditorTabs'), ids, 'no startup truncation');
      console.log('[PASS] Adversarial #160: window tabs survive sibling saves, completion and reload with Smart Fold on and off');
    } finally {
      await cdp.send('Target.disposeBrowserContext', { browserContextId });
    }
  }
};
