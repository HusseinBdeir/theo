'use strict';

// Adversarial #117: closing the last open tab opens no other session's tab (owner 2026-12-12, "Build #1" from the
// v155.58.5 idea: "Closing your last tab opens a different session's tab. That session's card then shows "Open Tab" with
// the grey dot, and you can never get to zero open tabs"). With Smart Fold off the first session never closed here used
// to take the closed tab's place.
//   1. Phone Sessions list: Close Tab on the last open card (the session shown) selects the new-session view, leaves no
//      tab open and no card reading Open Tab, and the list stays on screen; still so once the order hold has passed.
//   2. Phone chat view: the new-session tab's own x, with no session tab open, goes Home with no tab open, even with a
//      running session never closed here (an empty strip used to take it as a tab).
//   3. Desktop strip: the x on the last tab does the same, then the new-session tab's x goes Home; no sidebar row lit.
//   4. Positive control: a session open in VS Code and not closed here is lit as open already, and closing the last
//      strip tab still goes to it.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, baseUrl, sleep }) {
    const now117 = Date.now();
    const pre117 = '17000000-0000-4000-8000-0000000000';
    const id117 = (n) => `${pre117}${String(n).padStart(2, '0')}`;
    const row117 = (n, extra = {}) => ({
      id: id117(n),
      title: `LastTab117 ${n}`,
      provider: 'claude',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      open: false,
      updatedAt: Math.floor(now117 / 1000) - 60 * n,
      lastWorkedAt: now117 - 60000 * n,
      deviceId: 'pc117',
      ...extra
    });
    // 3 is the first session never closed here (the old pick); 4 runs and was never closed here (the old empty-strip
    // seed); 6 is open in VS Code only (step 4).
    const baseRows117 = [
      row117(1),
      row117(2),
      row117(3),
      row117(4, { status: 'working', statusLabel: 'Running', dot: 'running' }),
      row117(5)
    ];
    const boot117 = async ({ phone, activeTab, tabs, selected, rows }) => {
      const snap = {
        generatedAt: now117,
        device: { id: 'pc117', name: 'Host117', role: 'host' },
        devices: [{ id: 'pc117', name: 'Host117', online: true, local: true, sessionCount: rows.length, lastSeen: now117 }],
        providers: { antigravity: { signedIn: false, accounts: [] }, claude: { signedIn: true, accounts: [] } },
        groups: [],
        workspaces: [],
        approvals: [],
        rows
      };
      const threads = {};
      for (const r of rows) {
        threads[r.id] = {
          id: r.id,
          provider: 'claude',
          title: r.title,
          messages: [{ id: `${r.id}-a`, role: 'assistant', createdAt: new Date(r.lastWorkedAt).toISOString(), text: 'Done.' }]
        };
      }
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        phone
          ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
          : { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false },
        sessionId
      );
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((s, threads, prefsIn) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsIn));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: s, snapshot: s, threads, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(snap)}, ${JSON.stringify(threads)}, ${JSON.stringify({
        activeTab,
        desktopWorkbenchBootV92: true,
        composerMode: 'reply',
        selectedThreadId: selected,
        lastReplyThreadId: selected,
        openEditorTabs: tabs,
        closedEditorTabIds: [],
        sessStatus: 'all',
        sessProvider: 'all',
        sessActiveOnly: false,
        sessDraftsOnly: false,
        selectedDeviceFilter: 'all',
        smartFoldGroups: false,
        theme: 'light',
        themeUserSet: true
      })})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      const sel = phone
        ? `#sessions-full-list .session-card[data-session-id^="${pre117}"]`
        : `#ide-sidebar-tree .ide-tree-row[data-ide-open-session^="${pre117}"]`;
      const deadline = Date.now() + 8000;
      let shown = 0;
      while (Date.now() < deadline) {
        shown = await evalJs(`document.querySelectorAll(${JSON.stringify(sel)}).length`).catch(() => 0);
        if (shown >= rows.length) break;
        await sleep(100);
      }
      assert.ok(shown >= rows.length, `#117 boot shows all ${rows.length} sessions (${phone ? 'phone' : 'desktop'}): ${shown}`);
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        return true;
      })()`);
    };
    // Where tabs stand: saved strip, strip as drawn, phone cards reading Open Tab, desktop rows lit (Close tab shown).
    const look117 = () =>
      evalJs(`(() => {
        const pre = ${JSON.stringify(pre117)};
        const num = (id) => (String(id || '').startsWith(pre) ? Number(String(id).slice(-2)) : String(id || ''));
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        return {
          view: prefs.activeTab,
          selected: num(prefs.selectedThreadId),
          composerMode: prefs.composerMode,
          tabs: (prefs.openEditorTabs || []).map(num),
          strip: [...document.querySelectorAll('#ide-editor-tabs > .ide-editor-tab[data-editor-tab-id]')].map((t) => num(t.dataset.editorTabId)),
          litCards: [...document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="' + pre + '"]')]
            .filter((c) => [...c.querySelectorAll('.tag-pill')].some((p) => p.textContent.trim() === 'Open Tab'))
            .map((c) => num(c.dataset.sessionId)),
          litRows: [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session^="' + pre + '"]')]
            .filter((r) => r.querySelector('[data-close-editor-tab]'))
            .map((r) => num(r.dataset.ideOpenSession))
        };
      })()`);
    const press117 = (selector) =>
      evalJs(`(() => {
        const b = document.querySelector(${JSON.stringify(selector)});
        if (!b) return 'missing';
        b.click();
        return 'ok';
      })()`);
    const sessionTabs117 = (s) => s.tabs.filter((t) => typeof t === 'number');
    const sessionStrip117 = (s) => s.strip.filter((t) => typeof t === 'number');
    try {
      // 1. Phone Sessions list: tabs 1 and 2, 1 shown. Close Tab on 2, then on 1 (the last).
      await boot117({ phone: true, activeTab: 'sessions', tabs: [id117(1), id117(2)], selected: id117(1), rows: baseRows117 });
      const b1 = await look117();
      assert.deepStrictEqual(b1.litCards, [1, 2], `#117 phone boot: cards 1 and 2 read Open Tab: ${JSON.stringify(b1)}`);
      assert.strictEqual(await press117(`#sessions-full-list .session-card[data-session-id="${id117(2)}"] [data-close-editor-tab]`), 'ok', '#117 card 2 has Close Tab');
      assert.strictEqual(await press117(`#sessions-full-list .session-card[data-session-id="${id117(1)}"] [data-close-editor-tab]`), 'ok', '#117 card 1 has Close Tab');
      const c1 = await look117();
      assert.strictEqual(c1.selected, '__new__', `#117 closing the last tab selects the new-session view: ${JSON.stringify(c1)}`);
      assert.deepStrictEqual(sessionTabs117(c1), [], `#117 no tab is left open, none opened in its place: ${JSON.stringify(c1)}`);
      assert.deepStrictEqual(c1.litCards, [], `#117 no card reads Open Tab: ${JSON.stringify(c1)}`);
      assert.strictEqual(c1.view, 'sessions', `#117 the Sessions list stays on screen: ${JSON.stringify(c1)}`);
      // Past the 1.5 s order hold and its redraw: still none open.
      await sleep(2200);
      const h1 = await look117();
      assert.deepStrictEqual(sessionTabs117(h1), [], `#117 none open after the hold's redraw: ${JSON.stringify(h1)}`);
      assert.deepStrictEqual(h1.litCards, [], `#117 no card reads Open Tab after the hold's redraw: ${JSON.stringify(h1)}`);

      // 2. Phone chat view: the strip holds only the new-session tab; its x goes Home, and running 4 does not fill the
      //    empty strip.
      assert.strictEqual(await press117('.dock-btn[data-tab="chat"]'), 'ok', '#117 the phone dock has Chat');
      await sleep(250);
      const n2 = await look117();
      assert.strictEqual(n2.view, 'chat', `#117 chat view: ${JSON.stringify(n2)}`);
      assert.deepStrictEqual(n2.strip, ['__new__'], `#117 the strip holds only the new-session tab: ${JSON.stringify(n2)}`);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 the new-session tab has its x');
      await sleep(250);
      const x2 = await look117();
      assert.strictEqual(x2.selected, '__home__', `#117 the new-session tab's x goes Home: ${JSON.stringify(x2)}`);
      assert.deepStrictEqual(sessionTabs117(x2), [], `#117 Home with no tab open (running 4 not taken as a tab): ${JSON.stringify(x2)}`);
      assert.deepStrictEqual(x2.strip, ['__home__'], `#117 the strip shows Home alone: ${JSON.stringify(x2)}`);
      assert.strictEqual(await press117('.dock-btn[data-tab="sessions"]'), 'ok', '#117 the phone dock has Sessions');
      await sleep(250);
      const s2 = await look117();
      assert.deepStrictEqual(s2.litCards, [], `#117 back on the list no card reads Open Tab: ${JSON.stringify(s2)}`);

      // 3. Desktop: the x on the last strip tab, then the new-session tab's x.
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(1)], selected: id117(1), rows: baseRows117 });
      const b3 = await look117();
      assert.deepStrictEqual(sessionStrip117(b3), [1], `#117 desktop boot: tab 1 alone in the strip: ${JSON.stringify(b3)}`);
      assert.deepStrictEqual(b3.litRows, [1], `#117 desktop boot: row 1 alone lit: ${JSON.stringify(b3)}`);
      assert.strictEqual(await press117(`#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${id117(1)}"] [data-close-editor-tab]`), 'ok', '#117 tab 1 has its x');
      await sleep(250);
      const x3 = await look117();
      assert.strictEqual(x3.selected, '__new__', `#117 desktop: the last tab's x selects the new-session view: ${JSON.stringify(x3)}`);
      assert.deepStrictEqual(sessionTabs117(x3), [], `#117 desktop: no tab opened in its place: ${JSON.stringify(x3)}`);
      assert.deepStrictEqual(x3.strip, ['__new__'], `#117 desktop: the strip holds only the new-session tab: ${JSON.stringify(x3)}`);
      assert.deepStrictEqual(x3.litRows, [], `#117 desktop: no sidebar row lit: ${JSON.stringify(x3)}`);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 desktop new-session tab has its x');
      await sleep(250);
      const h3 = await look117();
      assert.strictEqual(h3.selected, '__home__', `#117 desktop: the new-session tab's x goes Home: ${JSON.stringify(h3)}`);
      assert.deepStrictEqual(sessionTabs117(h3), [], `#117 desktop: Home with no tab open: ${JSON.stringify(h3)}`);
      assert.deepStrictEqual(h3.litRows, [], `#117 desktop: still no sidebar row lit: ${JSON.stringify(h3)}`);

      // 4. Positive control: 6 is open in VS Code (lit already); closing the last strip tab goes to it.
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(1)], selected: id117(1), rows: [...baseRows117, row117(6, { open: true })] });
      const b4 = await look117();
      assert.deepStrictEqual(b4.litRows, [1, 6], `#117 control boot: rows 1 and 6 lit: ${JSON.stringify(b4)}`);
      assert.strictEqual(await press117(`#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${id117(1)}"] [data-close-editor-tab]`), 'ok', '#117 control: tab 1 has its x');
      await sleep(250);
      const x4 = await look117();
      assert.strictEqual(x4.selected, 6, `#117 control: the session open in VS Code is shown next: ${JSON.stringify(x4)}`);
      assert.deepStrictEqual(x4.litRows, [6], `#117 control: only 6 lit, as before: ${JSON.stringify(x4)}`);

      console.log('[PASS] Adversarial #117: closing the last open tab opens no other session: the phone Close Tab and the desktop x select the new-session view with no tab open and no card or row lit, the new-session tab\'s x then goes Home with an empty strip (a running session never closed here is not taken as a tab), and a session open in VS Code (lit already) is still shown next');
    } finally {
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
