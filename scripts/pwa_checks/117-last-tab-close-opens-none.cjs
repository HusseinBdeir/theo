'use strict';

// Adversarial #117: closing the last open tab opens no other session's tab (owner 2026-12-12, "Build #1" from the
// v155.58.5 idea: "Closing your last tab opens a different session's tab. That session's card then shows "Open Tab" with
// the grey dot, and you can never get to zero open tabs"). With Smart Fold off the first session never closed here used
// to take the closed tab's place.
//   1. Phone Sessions list: Close Tab on the last open card (the session shown) selects the new-session view, leaves no
//      tab open and no card reading Open Tab, and the list stays on screen; still so once the order hold has passed.
//   2. Phone chat view: the new-session tab's own x, with no session tab open and no draft, goes Home with no tab open,
//      even with a running session never closed here (an empty strip used to take it as a tab).
//   3. Desktop strip: the x on the last tab does the same, then the new-session tab's x goes Home; no sidebar row lit.
//   4. Positive control: a session open in VS Code and not closed here is lit as open already, and closing the last
//      strip tab still goes to it.
// Red-team round 1:
//   5. A saved Claude new-session draft comes back as itself when the last tab closes (Claude, its parent, its group, its
//      model, both providers signed in), and its send goes to Claude with that link.
//   6. The new-session tab's x with a typed draft and nothing else open keeps the draft on its own view (Home would send
//      it as Antigravity) and says so; once its text is cleared the x goes Home.
//   7. A just-sent session whose draft tab the owner closed stays closed when its real id arrives, and the view stays.
//   8. The session shown archived (by the PC or elsewhere) with no other tab open: the new-session view, never another
//      session's tab (not even one closed here).
//   9. The new-session tab's x with session tabs open goes back to the session it was opened from.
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
      row117(2, { group: 'g117' }),
      row117(3),
      row117(4, { status: 'working', statusLabel: 'Running', dot: 'running' }),
      row117(5)
    ];
    const notSignedIn117 = { antigravity: { signedIn: false, accounts: [] }, claude: { signedIn: true, accounts: [] } };
    const bothSignedIn117 = {
      antigravity: { available: true, email: 'agy117@example.com', accounts: [] },
      claude: { available: true, email: 'claude117@example.com', accounts: [] }
    };
    const claudeDraft117 = {
      text: 'claude draft 117',
      at: now117,
      parentId: id117(2),
      groupId: 'g117',
      modelOverride: { provider: 'claude', modelId: 'claude-sonnet-5-5', effort: 'high' }
    };
    const boot117 = async ({ phone, activeTab, tabs, selected, rows, providers = notSignedIn117, drafts = null, threadsExtra = {}, prefsExtra = {} }) => {
      const snap = {
        generatedAt: now117,
        device: { id: 'pc117', name: 'Host117', role: 'host' },
        devices: [{ id: 'pc117', name: 'Host117', online: true, local: true, sessionCount: rows.length, lastSeen: now117 }],
        providers,
        groups: [{ id: 'g117', name: 'Group117', collapsed: false }],
        workspaces: [],
        approvals: [],
        rows
      };
      const threads = { ...threadsExtra };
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
      await evalJs(`((s, threads, prefsIn, drafts) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        if (drafts) {
          // A saved draft outlives the reload only with the suite's keep flag (its new-document hook clears drafts).
          sessionStorage.setItem('__theo_test_keep_drafts', '1');
          localStorage.setItem('theo_composer_drafts_v1', JSON.stringify({ v: 1, items: drafts }));
        } else {
          sessionStorage.removeItem('__theo_test_keep_drafts');
        }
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
        themeUserSet: true,
        ...prefsExtra
      })}, ${JSON.stringify(drafts)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      const sel = phone
        ? `#sessions-full-list .session-card[data-session-id^="${pre117}"]`
        : `#ide-sidebar-tree .ide-tree-row[data-ide-open-session^="${pre117}"]`;
      const want = rows.filter((r) => !r.archived).length;
      const deadline = Date.now() + 8000;
      let shown = 0;
      while (Date.now() < deadline) {
        shown = await evalJs(`document.querySelectorAll(${JSON.stringify(sel)}).length`).catch(() => 0);
        if (shown >= want) break;
        await sleep(100);
      }
      assert.ok(shown >= want, `#117 boot shows all ${want} sessions (${phone ? 'phone' : 'desktop'}): ${shown}`);
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        window.__theoLastQuarantinedCmd = null;
        return true;
      })()`);
    };
    // Where tabs stand: saved strip, strip as drawn, phone cards reading Open Tab, desktop rows lit (Close tab shown).
    const look117 = () =>
      evalJs(`(() => {
        const pre = ${JSON.stringify(pre117)};
        const num = (id) => (String(id || '').startsWith(pre) ? Number(String(id).slice(-2)) : String(id || ''));
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        const mod = window.__theoTestWs?.getModelRecommenderApi?.()?.getNewDraftModelOverride?.() || null;
        return {
          view: prefs.activeTab,
          selected: num(prefs.selectedThreadId),
          composerMode: prefs.composerMode,
          draftTabProv: prefs.newDraftTabProv || '',
          parent: num(prefs.newSessionParentId),
          group: prefs.newSessionGroupId || '',
          model: mod ? mod.provider + ':' + mod.modelId : '',
          box: document.getElementById('composer-input')?.value || '',
          tabs: (prefs.openEditorTabs || []).map(num),
          closed: (prefs.closedEditorTabIds || []).map(num),
          strip: [...document.querySelectorAll('#ide-editor-tabs > .ide-editor-tab[data-editor-tab-id]')].map((t) => num(t.dataset.editorTabId)),
          litCards: [...document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="' + pre + '"]')]
            .filter((c) => [...c.querySelectorAll('.tag-pill')].some((p) => p.textContent.trim() === 'Open Tab'))
            .map((c) => num(c.dataset.sessionId))
            .sort((a, b) => a - b),
          litRows: [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session^="' + pre + '"]')]
            .filter((r) => r.querySelector('[data-close-editor-tab]'))
            .map((r) => num(r.dataset.ideOpenSession))
            .sort((a, b) => a - b),
          toasts: document.getElementById('toast-stack')?.textContent || ''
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
      assert.ok(c1.parent === '' && c1.group === '', `#117 nothing is taken from the session closed (its group, a link): ${JSON.stringify(c1)}`);
      // Past the 1.5 s order hold and its redraw: still none open.
      await sleep(2200);
      const h1 = await look117();
      assert.deepStrictEqual(sessionTabs117(h1), [], `#117 none open after the hold's redraw: ${JSON.stringify(h1)}`);
      assert.deepStrictEqual(h1.litCards, [], `#117 no card reads Open Tab after the hold's redraw: ${JSON.stringify(h1)}`);

      // 2. Phone chat view: the strip holds only the new-session tab; its x (no draft) goes Home, and running 4 does not
      //    fill the empty strip.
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

      // 5. A saved Claude draft (linked under 2, in g117, on Sonnet) with both providers signed in: closing the last tab
      //    on the phone brings it back as itself, and its send goes to Claude with its link.
      await boot117({
        phone: true,
        activeTab: 'sessions',
        tabs: [id117(1)],
        selected: id117(1),
        rows: baseRows117,
        providers: bothSignedIn117,
        drafts: { __new__: claudeDraft117 },
        prefsExtra: { newDraftTabProv: 'claude' }
      });
      assert.strictEqual(await press117(`#sessions-full-list .session-card[data-session-id="${id117(1)}"] [data-close-editor-tab]`), 'ok', '#117 draft: card 1 has Close Tab');
      const d5 = await look117();
      assert.strictEqual(d5.selected, '__new__', `#117 draft: the new-session view: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.composerMode, 'new-claude', `#117 draft: a saved Claude draft comes back as Claude, though Antigravity is signed in: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.draftTabProv, 'claude', `#117 draft: its tab stays a Claude one: ${JSON.stringify(d5)}`);
      assert.ok(d5.parent === 2 && d5.group === 'g117', `#117 draft: its link and group come back: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.model, 'claude:claude-sonnet-5-5', `#117 draft: its model comes back: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.view, 'sessions', `#117 draft: the Sessions list stays on screen: ${JSON.stringify(d5)}`);
      assert.strictEqual(await press117('.dock-btn[data-tab="chat"]'), 'ok', '#117 draft: the phone dock has Chat');
      await sleep(300);
      const t5 = await look117();
      assert.strictEqual(t5.box, 'claude draft 117', `#117 draft: the box holds the saved text: ${JSON.stringify(t5)}`);
      assert.deepStrictEqual(t5.strip, ['__new__'], `#117 draft: the strip holds only the new-session tab: ${JSON.stringify(t5)}`);
      const sent5 = await evalJs(`(async () => {
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        const c = window.__theoLastQuarantinedCmd || {};
        return { provider: c.provider || '', prompt: String(c.prompt || ''), parentId: c.parentId || '', groupId: c.group || '' };
      })()`);
      assert.strictEqual(sent5.provider, 'claude', `#117 draft: its send goes to Claude: ${JSON.stringify(sent5)}`);
      assert.ok(sent5.prompt.includes('claude draft 117'), `#117 draft: with its text: ${JSON.stringify(sent5)}`);
      assert.ok(sent5.parentId === id117(2) && sent5.groupId === 'g117', `#117 draft: and its link and group: ${JSON.stringify(sent5)}`);

      // 6. A typed draft and nothing else open: the new-session tab's x keeps it (with a word why); cleared, the x goes Home.
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [],
        selected: '__new__',
        rows: baseRows117,
        providers: bothSignedIn117,
        drafts: { __new__: claudeDraft117 },
        prefsExtra: { composerMode: 'new-claude', newDraftTabProv: 'claude', closedEditorTabIds: [id117(1)] }
      });
      const b6 = await look117();
      assert.ok(b6.selected === '__new__' && b6.box === 'claude draft 117', `#117 typed draft: on its own view: ${JSON.stringify(b6)}`);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 typed draft: the new-session tab has its x');
      await sleep(250);
      const k6 = await look117();
      assert.strictEqual(k6.selected, '__new__', `#117 typed draft: nothing else open, so it stays: ${JSON.stringify(k6)}`);
      assert.strictEqual(k6.composerMode, 'new-claude', `#117 typed draft: still Claude: ${JSON.stringify(k6)}`);
      assert.strictEqual(k6.model, 'claude:claude-sonnet-5-5', `#117 typed draft: its model kept: ${JSON.stringify(k6)}`);
      assert.ok(k6.box === 'claude draft 117' && k6.strip.includes('__new__'), `#117 typed draft: text and tab kept: ${JSON.stringify(k6)}`);
      assert.ok(k6.toasts.includes('Nothing else is open'), `#117 typed draft: a toast says why: ${JSON.stringify(k6)}`);
      assert.deepStrictEqual(sessionTabs117(k6), [], `#117 typed draft: no session tab opened: ${JSON.stringify(k6)}`);
      await evalJs(`(() => { const i = document.getElementById('composer-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(400);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 cleared draft: the new-session tab has its x');
      await sleep(250);
      const e6 = await look117();
      assert.strictEqual(e6.selected, '__home__', `#117 cleared draft: the x goes Home: ${JSON.stringify(e6)}`);
      assert.deepStrictEqual(sessionTabs117(e6), [], `#117 cleared draft: no session tab opened: ${JSON.stringify(e6)}`);

      // 7. A just-sent session (still on its draft id) is the only tab; the owner closes it, then its real id (9) arrives.
      const draft7 = 'draft-new-117x';
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [draft7],
        selected: draft7,
        rows: baseRows117,
        threadsExtra: {
          [draft7]: { id: draft7, provider: 'claude', title: 'Sent117', messages: [{ id: `${draft7}-u`, role: 'user', createdAt: new Date(now117).toISOString(), text: 'hello 117' }] }
        }
      });
      const b7 = await look117();
      assert.ok(b7.strip.includes(draft7), `#117 sent: the just-sent session's tab is in the strip: ${JSON.stringify(b7)}`);
      assert.strictEqual(await press117(`#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${draft7}"] [data-close-editor-tab]`), 'ok', '#117 sent: its tab has an x');
      await sleep(200);
      const c7 = await look117();
      assert.strictEqual(c7.selected, '__new__', `#117 sent: closing it shows the new-session view: ${JSON.stringify(c7)}`);
      await evalJs(`(() => { window.__theoComposerDrafts.bindDraftToReal(${JSON.stringify(draft7)}, ${JSON.stringify(id117(9))}); window.__theoTestWs.renderAll(); return true; })()`);
      await sleep(250);
      const r7 = await look117();
      assert.strictEqual(r7.selected, '__new__', `#117 sent: the real id arriving does not take the view: ${JSON.stringify(r7)}`);
      assert.ok(!r7.tabs.includes(9) && !r7.strip.includes(9), `#117 sent: its tab stays closed under the real id: ${JSON.stringify(r7)}`);
      assert.ok(r7.closed.includes(9), `#117 sent: the real id is noted closed: ${JSON.stringify(r7)}`);

      // 8. Tab 1 the only one, 2 closed here earlier; the PC archives 1: the new-session view, never 2 or 3.
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [id117(1)],
        selected: id117(1),
        rows: baseRows117,
        prefsExtra: { closedEditorTabIds: [id117(2)] }
      });
      await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        const r = (st.rows || []).find((x) => x && x.id === ${JSON.stringify(id117(1))});
        if (r) r.archived = true;
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await sleep(250);
      const a8 = await look117();
      assert.strictEqual(a8.selected, '__new__', `#117 archived: the new-session view, no other session: ${JSON.stringify(a8)}`);
      assert.deepStrictEqual(sessionTabs117(a8), [], `#117 archived: no tab opened (not 2, closed here, nor 3): ${JSON.stringify(a8)}`);
      assert.deepStrictEqual(a8.litRows, [], `#117 archived: no sidebar row lit: ${JSON.stringify(a8)}`);

      // 9. Session tabs 1 and 5 open, the new-session tab opened from 1: its x goes back to 1 (not the right-most 5).
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [id117(1), id117(5)],
        selected: '__new__',
        rows: baseRows117,
        prefsExtra: { composerMode: 'new-claude', lastReplyThreadId: id117(1) }
      });
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 back: the new-session tab has its x');
      await sleep(250);
      const x9 = await look117();
      assert.strictEqual(x9.selected, 1, `#117 back: the x returns to the session it was opened from: ${JSON.stringify(x9)}`);
      assert.deepStrictEqual(sessionTabs117(x9), [1, 5], `#117 back: the open tabs are as they were: ${JSON.stringify(x9)}`);

      console.log('[PASS] Adversarial #117: closing the last open tab opens no other session: the phone Close Tab and the desktop x select the new-session view with no tab open and no card or row lit, bringing a saved draft back as itself (provider, link, group, model; it sends to its own provider); the new-session tab\'s x goes back to the session it came from, else Home with an empty strip (a running session never closed here is not taken as a tab), and keeps a typed draft when nothing else is open; a just-sent session closed before its id arrived stays closed; the session shown archived opens no other; a session open in VS Code (lit already) is still shown next');
    } finally {
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); sessionStorage.removeItem('__theo_test_keep_drafts'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
