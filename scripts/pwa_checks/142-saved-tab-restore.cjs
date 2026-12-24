'use strict';

// Adversarial #142: a saved tab can be older than the partial list at boot.
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, baseUrl, sleep }) {
    const ids = Array.from({ length: 11 }, (_, i) => '14200000-0000-4000-8000-' + String(i).padStart(12, '0'));
    const strip = [2, 9, 1, 4, 5, 3, 6, 7, 0, 8, 10].map((n) => ids[n]);
    const partial = [2, 9, 1, 3, 10].map((n) => ids[n]);
    const rows = ids.map((id, i) => ({
      id, title: 'Restore ' + i, provider: 'claude', status: 'completed', deviceId: 'pc142',
      at: Date.now() - 43200000, parentId: i === 9 ? ids[3] : ''
    }));
    const keys = ['theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_pwa_tabs_windows_v1'];
    const navigate = async (path) => {
      await cdp.send('Page.navigate', { url: baseUrl + path }, sessionId);
      await sleep(200);
    };
    const boot = async (tabs, repair, closed = [], threads = {}) => {
      await navigate('/manifest.json');
      const prefs = { desktopWorkbenchBootV92: true, selectedThreadId: ids[3], activeTab: 'chat',
        openEditorTabs: tabs, closedEditorTabIds: closed, composerMode: 'reply' };
      const state = { generatedAt: Date.now(), rows: rows.filter((r) => partial.includes(r.id)),
        device: { id: 'pc142', name: 'PC142' }, groups: [], workspaces: [], approvals: [] };
      const windows = { old: { ids: ids.slice(0, 10), at: repair ? 1797340751501 : 1797340751500 } };
      const seed = [prefs, { state, threads, updatedAt: Date.now() }, windows];
      await evalJs("Object.keys(localStorage).filter(k=>k.startsWith('theo_tab_decision_v1:')).forEach(k=>localStorage.removeItem(k));");
      await evalJs('(' + JSON.stringify(keys) + ').forEach((k,i)=>localStorage.setItem(k,JSON.stringify((' + JSON.stringify(seed) + ')[i])))');
      await navigate('/?nosse=1');
      for (let i = 0; i < 60; i++) {
        if (await evalJs('!!document.querySelector("[data-editor-tab-id^=\\\"14200000-\\\"]")').catch(() => false)) return;
        await sleep(100);
      }
      assert.fail('#142 partial strip did not load');
    };
    const saved = () => evalJs("JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).openEditorTabs");
    const redraw = (list) => evalJs(`(() => {
      const t = window.__theoTestWs;
      t.getState().rows = ${JSON.stringify(list)};
      t.renderAll();
      return [...document.querySelectorAll('#ide-editor-tabs [data-editor-tab-id]')]
        .map(el => el.dataset.editorTabId).filter(id => id.startsWith('14200000-'));
    })()`);
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
      const draft = 'draft-new-142-saved';
      const message = { id: 'msg142', role: 'user', text: 'timeouts are happening often', optimistic: true };
      await boot([...strip, draft], false, [], {
        [draft]: { id: draft, provider: 'codex', messages: [message], cloudSend: {
          cmdId: 'cmd-142-saved', message, rawText: message.text, state: 'failed', started: Date.now(),
          text: 'Session could not start.'
        } },
        [ids[4]]: { id: ids[4], provider: 'claude', title: 'Cached title', messages: [] }
      });
      const local = id => `#ide-sidebar-tree [data-local-tab="${id}"]`;
      const click = selector => evalJs(`document.querySelector(${JSON.stringify(selector)}).click()`);
      const count = selector => evalJs(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
      const cachedTab = '#ide-editor-tabs [data-editor-tab-id="' + ids[4] + '"]';
      const confirmedRow = '#ide-sidebar-tree [data-ide-open-session="' + ids[4] + '"]';
      assert.strictEqual(await count(cachedTab), 1, 'cached conversation keeps its tab');
      assert.strictEqual(await count(local(ids[4])), 0, 'All hides cache-only conversations');
      assert.strictEqual(await count(confirmedRow), 0, 'no session row before Hub confirmation');
      assert.strictEqual(await count(local(draft)), 1, 'All shows a failed start');
      await click('[data-side-filter="open"]');
      assert.strictEqual(await count(local(ids[4])), 0, 'Open hides cache-only conversations');
      assert.strictEqual(await count(cachedTab), 1, 'Open keeps the cached tab accessible');
      assert.strictEqual(await count(local(draft)), 1, 'Open shows the failed start');
      await click(local(draft));
      assert.ok(await evalJs(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="${draft}"]').textContent.includes('timeouts')`));
      assert.strictEqual(await count('#composer-readonly-note:not([hidden]) [data-readonly-continue]'), 0);
      await click('[data-delivery-action="dismiss"][data-delivery-id="cmd-142-saved"]');
      await sleep(120);
      assert.strictEqual(await count(local(draft)), 0, 'dismiss removes local row');
      assert.ok(!(await saved()).includes(draft), 'dismiss removes the corresponding tab');
      await redraw(rows);
      assert.strictEqual(await count(confirmedRow), 1, 'Hub confirmation shows one session row');
      assert.strictEqual(await count(local(ids[4])), 0, 'no duplicate local entry');
      await boot(strip, false);
      assert.deepStrictEqual(await saved(), strip, '#142 cold start keeps all tabs');
      assert.deepStrictEqual(await redraw(rows), strip, '#142 original order when the full list arrives');
      await redraw(rows.filter((r) => partial.includes(r.id)));
      assert.deepStrictEqual(await saved(), strip, '#142 a later short list is harmless');
      assert.deepStrictEqual(await redraw(rows), strip);
      await evalJs(`document.querySelector('[data-close-editor-tab="${ids[4]}"]').click()`);
      const archived = rows.map((r) => ({ ...r, archived: r.id === ids[6] }));
      await redraw(archived);
      const remaining = strip.filter(id => id !== ids[4] && id !== ids[6]);
      assert.deepStrictEqual(await redraw(rows), remaining, '#142 close and archive stick');
      await boot(partial, false);
      assert.deepStrictEqual(await saved(), partial, '#142 another window is not imported');
      await boot(partial, true, [ids[4]]);
      assert.deepStrictEqual(await saved(), strip.filter(id => id !== ids[4]), '#142 recovery respects closed tabs and newer tabs');
      await boot(partial, true);
      assert.deepStrictEqual(await redraw(rows), strip, '#142 six missing tabs restored beside the newer tab');
      console.log('[PASS] Adversarial #142: saved tabs survive partial lists, reload and recovery while close and archive still work');
    } finally {
      await evalJs('(' + JSON.stringify(keys) + ').forEach(k=>localStorage.removeItem(k))').catch(() => {});
    }
  }
};
