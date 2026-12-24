'use strict';

// Adversarial #117: closing the last open tab opens no other session's tab (owner 2026-12-12, "Build #1" from the
// v155.58.5 idea: "Closing your last tab opens a different session's tab. That session's card then shows "Open Tab" with
// the grey dot, and you can never get to zero open tabs"). With Smart Fold off the first session never closed here used
// to take the closed tab's place. With no session tab left the app shows Home, the page with no tab open.
//   1. Phone Sessions list: Close Tab on the last open card (the session shown) selects Home, leaves no tab open and no
//      card reading Open Tab, and the list stays on screen; still so once the order hold has passed.
//   2. Phone chat view: the strip shows Home alone; a running session never closed here does not fill it.
//   3. Desktop strip: the x on the last tab does the same; no sidebar row lit. The new-session tab's x with no session
//      tab open goes Home too.
//   4. Positive control: a session open in VS Code and not closed here is lit as open already, and closing the last
//      strip tab still goes to it.
// Red-team rounds 1 and 2:
//   5. The kept new-session tab (a Claude draft the strip shows beside the session) is an open tab: closing the last
//      session tab shows it as itself (Claude, its parent, group and model, both providers signed in), and it sends so.
//   6. A new-session draft the owner hid does not come back as a tab: Home, its text kept.
//   7. The new-session tab's x with a typed draft and nothing else open closes the tab: Home, its text kept.
//   8. A just-sent session whose draft tab the owner closed stays closed when its real id arrives, and Home stays.
//   9. The session shown archived (by the PC or elsewhere) with no other tab open: Home, never another session's tab,
//      whether or not this device's closed list holds anything.
//  10. The new-session tab's x with session tabs open goes back to the session it was opened from.
//  11. A session shown with an empty strip on a device that closed a tab: the strip takes that session alone.
// Red-team round 3:
//   -  Home shows a Claude draft left on it (steps 6, 7) as Claude and sends it so, with its link and group.
//   -  From Home (empty closed list), its Claude Code pill starts a new session with no tab filled in; the kept draft
//      shown after an archive with an empty closed list fills none in either (step 9).
//  12. Text that starts on Home is Home's: shown and sent as Antigravity, unlinked, whatever provider was left over.
//  13. The last session archived: Home, and a session arriving later neither takes the view nor gets a tab.
// Red-team rounds 4 and 5:
//   -  A Claude draft left on Home is not sent from Home: a send opens its own new-session view as itself (provider,
//      link, group, model, text) and it goes out from there (steps 6, 7).
//  14. Text typed on Home goes out unlinked, not into the group an abandoned empty new session left behind; 14b: so
//      does text typed in an unlinked new session started after it.
//  15. /recommend from Home with a hidden draft is answered here: Home stays, the draft stays hidden, nothing is sent.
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
    // fill); 6 is open in VS Code only (step 4).
    const baseRows117 = [
      row117(1),
      row117(2, { group: 'g117' }),
      row117(3),
      row117(4, { status: 'working', statusLabel: 'Running', dot: 'running' }),
      row117(5)
    ];
    const signedIn117 = {
      antigravity: { available: true, email: 'agy117@example.com', accounts: [] },
      claude: { available: true, email: 'claude117@example.com', accounts: [{ email: 'claude117@example.com', active: true, available: true }] }
    };
    const claudeDraft117 = {
      text: 'claude draft 117',
      at: now117,
      parentId: id117(2),
      groupId: 'g117',
      modelOverride: { provider: 'claude', modelId: 'claude-sonnet-5-5', effort: 'high' }
    };
    const boot117 = async ({ phone, activeTab, tabs, selected, rows, drafts = null, threadsExtra = {}, prefsExtra = {} }) => {
      const snap = {
        generatedAt: now117,
        device: { id: 'pc117', name: 'Host117', role: 'host' },
        devices: [{ id: 'pc117', name: 'Host117', online: true, local: true, sessionCount: rows.length, lastSeen: now117 }],
        providers: signedIn117,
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
        Object.keys(localStorage).filter(k=>k.startsWith('theo_tab_decision_v1:')).forEach(k=>localStorage.removeItem(k));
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
    // Where tabs stand (the page's live prefs): strip as saved and drawn, phone cards reading Open Tab, desktop rows lit
    // (Close tab shown), the new-session link and model, the box, the saved new-session draft.
    const look117 = () =>
      evalJs(`(() => {
        const pre = ${JSON.stringify(pre117)};
        const num = (id) => (String(id || '').startsWith(pre) ? Number(String(id).slice(-2)) : String(id || ''));
        const api = window.__theoTestWs?.getModelRecommenderApi?.();
        const prefs = api?.getPrefs?.() || JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        const mod = api?.getNewDraftModelOverride?.() || null;
        const saved = (JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}').items || {}).__new__ || null;
        return {
          view: prefs.activeTab,
          selected: num(prefs.selectedThreadId),
          composerMode: prefs.composerMode,
          draftTabProv: prefs.newDraftTabProv || '',
          parent: num(prefs.newSessionParentId),
          group: prefs.newSessionGroupId || '',
          model: mod ? mod.provider + ':' + mod.modelId : '',
          box: document.getElementById('composer-input')?.value || '',
          savedDraft: saved ? String(saved.text || '') : '',
          tabs: (prefs.openEditorTabs || []).map(num),
          closed: (prefs.closedEditorTabIds || []).map(num),
          strip: [...document.querySelectorAll('#ide-editor-tabs > .ide-editor-tab[data-editor-tab-id]')].map((t) => num(t.dataset.editorTabId)),
          litCards: [...document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="' + pre + '"]')]
            .filter((c) => c.dataset.openTab === '1' && c.querySelector('[data-sess-ctx-menu]'))
            .map((c) => num(c.dataset.sessionId))
            .sort((a, b) => a - b),
          litRows: [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session^="' + pre + '"]')]
            .filter((r) => r.querySelector('[data-close-editor-tab]'))
            .map((r) => num(r.dataset.ideOpenSession))
            .sort((a, b) => a - b)
        };
      })()`);
    const press117 = (selector) =>
      evalJs(`(() => {
        const b = document.querySelector(${JSON.stringify(selector)});
        if (!b) return 'missing';
        b.click();
        return 'ok';
      })()`);
    // Press send and read the command the page put out (quarantined: nothing leaves the page).
    const send117 = () =>
      evalJs(`(async () => {
        window.__theoLastQuarantinedCmd = null;
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        const c = window.__theoLastQuarantinedCmd || {};
        return {
          provider: c.provider || '',
          prompt: String(c.prompt || ''),
          parentId: c.parentId || '',
          group: c.group || '',
          model: String(c.model || '') + ' / ' + String(c.displayModel || '')
        };
      })()`);
    const isSonnet117 = (sent) => /sonnet/i.test(sent.model);
    // Send from Home with the Claude draft left on it: nothing goes out, its own new-session view opens as itself
    // (Claude, linked under 2, in g117, on Sonnet, the text in the box) with a word why; a send from there goes so.
    const homeRedirect117 = async (label) => {
      await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.getElementById('composer-send-btn')?.click(); return true; })()`);
      await sleep(400);
      const r = await look117();
      const sentNone = await evalJs(`!window.__theoLastQuarantinedCmd`);
      const toast = await evalJs(`document.getElementById('toast-stack')?.textContent || ''`);
      assert.strictEqual(sentNone, true, `#117 ${label}: nothing is sent from Home`);
      assert.ok(r.selected === '__new__' && r.composerMode === 'new-claude', `#117 ${label}: its own new-session view opens: ${JSON.stringify(r)}`);
      assert.ok(r.parent === 2 && r.group === 'g117', `#117 ${label}: with its link and group: ${JSON.stringify(r)}`);
      assert.strictEqual(r.model, 'claude:claude-sonnet-5-5', `#117 ${label}: on its own model: ${JSON.stringify(r)}`);
      assert.strictEqual(r.box, 'claude draft 117', `#117 ${label}: the text in the box: ${JSON.stringify(r)}`);
      assert.ok(/new session of its own/.test(toast), `#117 ${label}: a toast says why: ${toast}`);
      const sent = await send117();
      assert.ok(
        sent.provider === 'claude' && sent.prompt.includes('claude draft 117') && sent.parentId === id117(2) && sent.group === 'g117' && isSonnet117(sent),
        `#117 ${label}: sent from there as Claude, under 2, in g117, on Sonnet: ${JSON.stringify(sent)}`
      );
    };
    const homeLaunchpadProv117 = () =>
      evalJs(`/^(Claude|Fable)/i.test(document.getElementById('composer-model-label')?.textContent?.trim() || '') ? 'claude' : 'antigravity'`);
    const pickModelProv117 = async (prov) => {
      assert.strictEqual(await press117('#composer-model-btn'), 'ok', '#117 composer has model selector button');
      assert.strictEqual(await press117(`#model-picker-providers [data-picker-provider="${prov}"]`), 'ok', `#117 model selector has ${prov} tab`);
      await press117('#btn-close-model-picker');
      return 'ok';
    };
    const sessionTabs117 = (s) => s.tabs.filter((t) => typeof t === 'number');
    const sessionStrip117 = (s) => s.strip.filter((t) => typeof t === 'number');
    const cardClose117 = async (n) => {
      const opened = await press117(`#sessions-full-list .session-card[data-session-id="${id117(n)}"] [data-sess-ctx-menu]`);
      if (opened !== 'ok') return opened;
      return press117(`#ide-context-menu:not([hidden]) [data-ctx-menu-act="close-tab"][data-id="${id117(n)}"]`);
    };
    const stripClose117 = (id) => `#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${id}"] [data-close-editor-tab]`;
    try {
      // Even a busy child marked open on the host must wait for an explicit click.
      const linked = [
        row117(2, { parentId: id117(1), active: true, open: true, status: 'working' }),
        row117(3, { parentId: id117(1), status: 'waiting' }),
        row117(1), row117(5)
      ];
      await boot117({ phone: false, activeTab: 'chat', tabs: [], selected: '', rows: linked,
        prefsExtra: { collapsedParentSessions: { [id117(1)]: false } } });
      const fresh = await look117();
      assert.strictEqual(fresh.selected, 1, '#117 select the parent on startup');
      assert.ok(!fresh.tabs.includes(2) && !fresh.tabs.includes(3), '#117 no automatic child tabs');
      assert.strictEqual(await press117(`#ide-sidebar-tree [data-ide-open-session="${id117(3)}"]`), 'ok');
      assert.strictEqual((await look117()).selected, 3, '#117 explicit child click opens its tab');
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(5)], selected: id117(5), rows: linked,
        prefsExtra: { collapsedParentSessions: { [id117(1)]: false } } });
      assert.strictEqual(await press117(stripClose117(id117(5))), 'ok');
      assert.deepStrictEqual((await look117()).strip, ['__home__'], '#117 no host child as replacement');

      // A child closes independently. The parent closes the remaining open family,
      // including a host-only tab, before advancing from the selected child.
      const family = [
        row117(1), row117(2, { parentId: id117(1) }), row117(3, { parentId: id117(1) }),
        row117(4, { parentId: id117(3), open: true }), row117(5),
        row117(6, { parentId: id117(1), unread: true })
      ];
      await boot117({ phone: true, activeTab: 'sessions', tabs: [1, 2, 3, 5].map(id117), selected: id117(3), rows: family });
      assert.strictEqual(await cardClose117(2), 'ok');
      assert.deepStrictEqual((await look117()).litCards, [1, 3, 4, 5], '#117 closing a child leaves siblings and parent open');
      assert.strictEqual(await cardClose117(1), 'ok');
      const afterParent = await look117();
      assert.deepStrictEqual(afterParent.litCards, [5], '#117 only the unrelated session stays open');
      assert.strictEqual(afterParent.selected, 5, '#117 skip linked tabs when advancing');
      assert.ok(!afterParent.closed.includes(6), '#117 leave already closed children alone');

      await boot117({ phone: false, activeTab: 'chat', tabs: [1, 2, 3].map(id117), selected: id117(2), rows: family });
      assert.strictEqual(await press117(stripClose117(id117(1))), 'ok');
      await sleep(250);
      const lastFamily = await look117();
      assert.deepStrictEqual(lastFamily.strip, ['__home__'], '#117 closing the last family leaves Home alone');
      assert.deepStrictEqual(lastFamily.litRows, [], '#117 no linked row stays open');

      // A push may arrive more than once after the owner closes the parent.
      const notify117 = (clicked) => evalJs(`window.__theoTestWs.applyNotificationNav({
        threadId: '${id117(1)}', provider: 'claude', tab: 'chat', clicked: ${clicked}
      })`);
      for (let i = 0; i < 2; i++) {
        assert.strictEqual(await notify117(false), false, '#117 a passive notice cannot reopen a closed tab');
        assert.deepStrictEqual((await look117()).strip, ['__home__'], '#117 Home stays selected');
      }
      assert.strictEqual(await notify117(true), true, '#117 a deliberate notification tap still opens the tab');
      const reopened = await look117();
      assert.strictEqual(reopened.selected, 1);
      assert.ok(reopened.tabs.includes(1) && !reopened.closed.includes(1));

      // 1. Phone Sessions list: tabs 1 and 2, 1 shown. Close Tab on 2, then on 1 (the last).
      await boot117({ phone: true, activeTab: 'sessions', tabs: [id117(1), id117(2)], selected: id117(1), rows: baseRows117 });
      const b1 = await look117();
      assert.deepStrictEqual(b1.litCards, [1, 2], `#117 phone boot: cards 1 and 2 read Open Tab: ${JSON.stringify(b1)}`);
      assert.strictEqual(await cardClose117(2), 'ok', '#117 card 2 has Close Tab');
      assert.strictEqual(await cardClose117(1), 'ok', '#117 card 1 has Close Tab');
      const c1 = await look117();
      assert.strictEqual(c1.selected, '__home__', `#117 closing the last tab shows Home: ${JSON.stringify(c1)}`);
      assert.strictEqual(c1.composerMode, 'reply', `#117 not new-session mode: ${JSON.stringify(c1)}`);
      assert.deepStrictEqual(sessionTabs117(c1), [], `#117 no tab is left open, none opened in its place: ${JSON.stringify(c1)}`);
      assert.deepStrictEqual(c1.litCards, [], `#117 no card reads Open Tab: ${JSON.stringify(c1)}`);
      assert.strictEqual(c1.view, 'sessions', `#117 the Sessions list stays on screen: ${JSON.stringify(c1)}`);
      // Past the 1.5 s order hold and its redraw: still none open.
      await sleep(2200);
      const h1 = await look117();
      assert.deepStrictEqual(sessionTabs117(h1), [], `#117 none open after the hold's redraw: ${JSON.stringify(h1)}`);
      assert.deepStrictEqual(h1.litCards, [], `#117 no card reads Open Tab after the hold's redraw: ${JSON.stringify(h1)}`);

      // 2. Phone chat view: Home alone in the strip; running 4 does not fill it.
      assert.strictEqual(await press117('.dock-btn[data-tab="chat"]'), 'ok', '#117 the phone dock has Chat');
      await sleep(300);
      const n2 = await look117();
      assert.strictEqual(n2.view, 'chat', `#117 chat view: ${JSON.stringify(n2)}`);
      assert.deepStrictEqual(n2.strip, ['__home__'], `#117 the strip shows Home alone (running 4 not taken as a tab): ${JSON.stringify(n2)}`);
      assert.deepStrictEqual(sessionTabs117(n2), [], `#117 still no tab open: ${JSON.stringify(n2)}`);
      assert.strictEqual(await press117('.dock-btn[data-tab="sessions"]'), 'ok', '#117 the phone dock has Sessions');
      await sleep(250);
      const s2 = await look117();
      assert.deepStrictEqual(s2.litCards, [], `#117 back on the list no card reads Open Tab: ${JSON.stringify(s2)}`);

      // 3. Desktop: the x on the last strip tab; then from new-session mode with no session tab open, that tab's x.
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(1)], selected: id117(1), rows: baseRows117 });
      const b3 = await look117();
      assert.deepStrictEqual(sessionStrip117(b3), [1], `#117 desktop boot: tab 1 alone in the strip: ${JSON.stringify(b3)}`);
      assert.deepStrictEqual(b3.litRows, [1], `#117 desktop boot: row 1 alone lit: ${JSON.stringify(b3)}`);
      assert.strictEqual(await press117(stripClose117(id117(1))), 'ok', '#117 tab 1 has its x');
      await sleep(250);
      const x3 = await look117();
      assert.strictEqual(x3.selected, '__home__', `#117 desktop: the last tab's x shows Home: ${JSON.stringify(x3)}`);
      assert.deepStrictEqual(x3.strip, ['__home__'], `#117 desktop: Home alone in the strip: ${JSON.stringify(x3)}`);
      assert.deepStrictEqual(x3.litRows, [], `#117 desktop: no sidebar row lit: ${JSON.stringify(x3)}`);
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [],
        selected: '__new__',
        rows: baseRows117,
        prefsExtra: { composerMode: 'new-claude', lastReplyThreadId: '', closedEditorTabIds: [id117(1)] }
      });
      const n3 = await look117();
      assert.deepStrictEqual(n3.strip, ['__new__'], `#117 desktop new-session mode, no session tab: ${JSON.stringify(n3)}`);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 the new-session tab has its x');
      await sleep(250);
      const h3 = await look117();
      assert.strictEqual(h3.selected, '__home__', `#117 desktop: the new-session tab's x goes Home: ${JSON.stringify(h3)}`);
      assert.deepStrictEqual(h3.strip, ['__home__'], `#117 desktop: Home alone (running 4 not taken as a tab): ${JSON.stringify(h3)}`);
      assert.deepStrictEqual(h3.litRows, [], `#117 desktop: still no sidebar row lit: ${JSON.stringify(h3)}`);

      // 4. Positive control: 6 is open in VS Code (lit already); closing the last strip tab goes to it.
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(1)], selected: id117(1), rows: [...baseRows117, row117(6, { open: true })] });
      const b4 = await look117();
      assert.deepStrictEqual(b4.litRows, [1, 6], `#117 control boot: rows 1 and 6 lit: ${JSON.stringify(b4)}`);
      assert.strictEqual(await press117(stripClose117(id117(1))), 'ok', '#117 control: tab 1 has its x');
      await sleep(250);
      const x4 = await look117();
      assert.strictEqual(x4.selected, 6, `#117 control: the session open in VS Code is shown next: ${JSON.stringify(x4)}`);
      assert.deepStrictEqual(x4.litRows, [6], `#117 control: only 6 lit, as before: ${JSON.stringify(x4)}`);

      // 5. A kept Claude draft (linked under 2, in g117, on Sonnet) the strip shows beside tab 1: closing tab 1 on the
      //    phone shows that tab as itself, and its send goes to Claude with its link.
      await boot117({
        phone: true,
        activeTab: 'sessions',
        tabs: [id117(1)],
        selected: id117(1),
        rows: baseRows117,
        drafts: { __new__: claudeDraft117 },
        prefsExtra: { newDraftTabProv: 'claude', newDraftTabClosed: false }
      });
      assert.strictEqual(await press117('.dock-btn[data-tab="chat"]'), 'ok', '#117 kept draft: the phone dock has Chat');
      await sleep(300);
      const b5 = await look117();
      assert.deepStrictEqual(b5.strip, [1, '__new__'], `#117 kept draft: the strip shows tab 1 and the kept new-session tab: ${JSON.stringify(b5)}`);
      assert.strictEqual(await press117('.dock-btn[data-tab="sessions"]'), 'ok', '#117 kept draft: the phone dock has Sessions');
      await sleep(250);
      assert.strictEqual(await cardClose117(1), 'ok', '#117 kept draft: card 1 has Close Tab');
      const d5 = await look117();
      assert.strictEqual(d5.selected, '__new__', `#117 kept draft: the kept new-session tab is shown next: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.composerMode, 'new-claude', `#117 kept draft: as Claude, though Antigravity is signed in: ${JSON.stringify(d5)}`);
      assert.ok(d5.parent === 2 && d5.group === 'g117', `#117 kept draft: its link and group: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.model, 'claude:claude-sonnet-5-5', `#117 kept draft: its model: ${JSON.stringify(d5)}`);
      assert.strictEqual(d5.view, 'sessions', `#117 kept draft: the Sessions list stays on screen: ${JSON.stringify(d5)}`);
      assert.deepStrictEqual(sessionTabs117(d5), [], `#117 kept draft: no session tab opened: ${JSON.stringify(d5)}`);
      assert.strictEqual(await press117('.dock-btn[data-tab="chat"]'), 'ok', '#117 kept draft: the phone dock has Chat');
      await sleep(300);
      const t5 = await look117();
      assert.strictEqual(t5.box, 'claude draft 117', `#117 kept draft: the box holds its text: ${JSON.stringify(t5)}`);
      const sent5 = await send117();
      assert.strictEqual(sent5.provider, 'claude', `#117 kept draft: its send goes to Claude: ${JSON.stringify(sent5)}`);
      assert.ok(sent5.prompt.includes('claude draft 117'), `#117 kept draft: with its text: ${JSON.stringify(sent5)}`);
      assert.ok(sent5.parentId === id117(2) && sent5.group === 'g117', `#117 kept draft: and its link and group: ${JSON.stringify(sent5)}`);
      assert.ok(isSonnet117(sent5), `#117 kept draft: on its own model: ${JSON.stringify(sent5)}`);

      // 6. The same draft hidden by the owner (its tab closed earlier): closing tab 1 shows Home, no new-session tab.
      await boot117({
        phone: true,
        activeTab: 'sessions',
        tabs: [id117(1)],
        selected: id117(1),
        rows: baseRows117,
        drafts: { __new__: claudeDraft117 },
        prefsExtra: { newDraftTabProv: 'claude', newDraftTabClosed: true }
      });
      assert.strictEqual(await cardClose117(1), 'ok', '#117 hidden draft: card 1 has Close Tab');
      const d6 = await look117();
      assert.strictEqual(d6.selected, '__home__', `#117 hidden draft: Home, the draft stays hidden as a tab: ${JSON.stringify(d6)}`);
      assert.strictEqual(d6.savedDraft, 'claude draft 117', `#117 hidden draft: its text is kept: ${JSON.stringify(d6)}`);
      assert.strictEqual(await press117('.dock-btn[data-tab="chat"]'), 'ok', '#117 hidden draft: the phone dock has Chat');
      await sleep(300);
      const t6 = await look117();
      assert.deepStrictEqual(t6.strip, ['__home__'], `#117 hidden draft: Home alone in the strip: ${JSON.stringify(t6)}`);
      // Rounds 3 and 4: Home shows that draft as Claude; a send opens its own view instead of sending it as Home would.
      assert.strictEqual(await homeLaunchpadProv117(), 'claude', '#117 hidden draft: Home shows the draft as Claude');
      await homeRedirect117('hidden draft');

      // 7. New-session mode with a typed draft and nothing else open: its x closes the tab (Home), the text kept.
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [],
        selected: '__new__',
        rows: baseRows117,
        drafts: { __new__: claudeDraft117 },
        prefsExtra: { composerMode: 'new-claude', newDraftTabProv: 'claude', lastReplyThreadId: '', closedEditorTabIds: [id117(1)] }
      });
      const b7 = await look117();
      assert.ok(b7.selected === '__new__' && b7.box === 'claude draft 117', `#117 typed draft: on its own view: ${JSON.stringify(b7)}`);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 typed draft: the new-session tab has its x');
      await sleep(250);
      const x7 = await look117();
      assert.strictEqual(x7.selected, '__home__', `#117 typed draft: the x closes the tab, Home shows: ${JSON.stringify(x7)}`);
      assert.deepStrictEqual(x7.strip, ['__home__'], `#117 typed draft: Home alone in the strip: ${JSON.stringify(x7)}`);
      assert.ok(x7.box === 'claude draft 117' && x7.savedDraft === 'claude draft 117', `#117 typed draft: its text is kept: ${JSON.stringify(x7)}`);
      assert.deepStrictEqual(sessionTabs117(x7), [], `#117 typed draft: no session tab opened: ${JSON.stringify(x7)}`);
      assert.strictEqual(await homeLaunchpadProv117(), 'claude', '#117 typed draft: Home shows it as Claude');
      await homeRedirect117('typed draft');

      // 8. A just-sent session (still on its draft id) is the only tab; the owner closes it, then its real id (9) arrives.
      const draft8 = 'draft-new-117x';
      await boot117({
        phone: false,
        activeTab: 'chat',
        tabs: [draft8],
        selected: draft8,
        rows: baseRows117,
        threadsExtra: {
          [draft8]: { id: draft8, provider: 'claude', title: 'Sent117', messages: [{ id: `${draft8}-u`, role: 'user', createdAt: new Date(now117).toISOString(), text: 'hello 117' }] }
        }
      });
      const b8 = await look117();
      assert.ok(b8.strip.includes(draft8), `#117 sent: the just-sent session's tab is in the strip: ${JSON.stringify(b8)}`);
      assert.strictEqual(await press117(stripClose117(draft8)), 'ok', '#117 sent: its tab has an x');
      await sleep(200);
      const c8 = await look117();
      assert.strictEqual(c8.selected, '__home__', `#117 sent: closing it shows Home: ${JSON.stringify(c8)}`);
      await evalJs(`(() => { window.__theoComposerDrafts.bindDraftToReal(${JSON.stringify(draft8)}, ${JSON.stringify(id117(9))}); window.__theoTestWs.renderAll(); return true; })()`);
      await sleep(250);
      const r8 = await look117();
      assert.strictEqual(r8.selected, '__home__', `#117 sent: the real id arriving does not take the view: ${JSON.stringify(r8)}`);
      assert.ok(!r8.tabs.includes(9) && !r8.strip.includes(9), `#117 sent: its tab stays closed under the real id: ${JSON.stringify(r8)}`);
      assert.ok(r8.closed.includes(9), `#117 sent: the real id is noted closed: ${JSON.stringify(r8)}`);

      // 9. Tab 1 the only one; the PC archives 1. With 2 closed here earlier, and with nothing in the closed list (it
      //    empties again when every closed tab is reopened): Home either way, never 2, 3 or running 4.
      for (const closedIds of [[id117(2)], []]) {
        await boot117({ phone: false, activeTab: 'chat', tabs: [id117(1)], selected: id117(1), rows: baseRows117, prefsExtra: { closedEditorTabIds: closedIds } });
        await evalJs(`(() => {
          const st = window.__theoTestWs.getState();
          const r = (st.rows || []).find((x) => x && x.id === ${JSON.stringify(id117(1))});
          if (r) r.archived = true;
          window.__theoTestWs.renderAll();
          return true;
        })()`);
        await sleep(250);
        const a9 = await look117();
        const label9 = `closed list ${JSON.stringify(closedIds.map((x) => Number(x.slice(-2))))}`;
        assert.strictEqual(a9.selected, '__home__', `#117 archived (${label9}): Home, no other session: ${JSON.stringify(a9)}`);
        assert.deepStrictEqual(sessionTabs117(a9), [], `#117 archived (${label9}): no tab opened: ${JSON.stringify(a9)}`);
        assert.deepStrictEqual(a9.litRows, [], `#117 archived (${label9}): no sidebar row lit: ${JSON.stringify(a9)}`);
      }
      // Round 3: from that Home (empty closed list), picking Claude in Model Selector starts a new session with no tab filled in.
      assert.strictEqual(await pickModelProv117('claude'), 'ok', '#117 archived: Model Selector switches to Claude');
      await sleep(250);
      const p9 = await look117();
      assert.ok(p9.selected === '__new__' && p9.composerMode === 'new-claude', `#117 archived: the pill starts a new Claude session: ${JSON.stringify(p9)}`);
      assert.deepStrictEqual(sessionTabs117(p9), [], `#117 archived: no session tab filled in beside it (not running 4): ${JSON.stringify(p9)}`);
      assert.deepStrictEqual(p9.litRows, [], `#117 archived: no sidebar row lit beside it: ${JSON.stringify(p9)}`);
      // Round 3: the kept Claude draft beside tab 1 on the phone, empty closed list, the PC archives 1: the kept tab as
      // itself, and nothing filled in beside it.
      await boot117({
        phone: true,
        activeTab: 'sessions',
        tabs: [id117(1)],
        selected: id117(1),
        rows: baseRows117,
        drafts: { __new__: claudeDraft117 },
        prefsExtra: { newDraftTabProv: 'claude', newDraftTabClosed: false }
      });
      await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        const r = (st.rows || []).find((x) => x && x.id === ${JSON.stringify(id117(1))});
        if (r) r.archived = true;
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await sleep(300);
      const k9 = await look117();
      assert.ok(k9.selected === '__new__' && k9.composerMode === 'new-claude', `#117 archived, kept draft: the kept tab as itself: ${JSON.stringify(k9)}`);
      assert.deepStrictEqual(sessionTabs117(k9), [], `#117 archived, kept draft: no session tab filled in: ${JSON.stringify(k9)}`);
      assert.deepStrictEqual(k9.litCards, [], `#117 archived, kept draft: no card reads Open Tab: ${JSON.stringify(k9)}`);
      assert.strictEqual(k9.view, 'sessions', `#117 archived, kept draft: the Sessions list stays on screen: ${JSON.stringify(k9)}`);

      // 10. Session tabs 1 and 5 open, the new-session tab opened from 1: its x goes back to 1 (not the right-most 5).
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
      const x10 = await look117();
      assert.strictEqual(x10.selected, 1, `#117 back: the x returns to the session it was opened from: ${JSON.stringify(x10)}`);
      assert.deepStrictEqual(sessionTabs117(x10), [1, 5], `#117 back: the open tabs are as they were: ${JSON.stringify(x10)}`);

      // 11. A session shown with an empty strip on a device that closed a tab: the strip takes that session alone, not
      //     running 4 (a first start, with no tab ever closed, still fills it with running and open sessions).
      await boot117({ phone: false, activeTab: 'chat', tabs: [], selected: id117(1), rows: baseRows117, prefsExtra: { closedEditorTabIds: [id117(2)] } });
      const f11 = await look117();
      assert.deepStrictEqual(sessionStrip117(f11), [1], `#117 fill: the strip takes the session shown alone: ${JSON.stringify(f11)}`);
      assert.deepStrictEqual(f11.litRows, [1], `#117 fill: row 1 alone lit: ${JSON.stringify(f11)}`);

      // 12. Text that starts on Home is Home's: with a Claude provider left over from an earlier draft, it shows and
      //     sends as Antigravity, unlinked (round 3).
      await boot117({ phone: false, activeTab: 'chat', tabs: [], selected: '__home__', rows: baseRows117, prefsExtra: { newDraftTabProv: 'claude', closedEditorTabIds: [id117(1)] } });
      await evalJs(`(() => { const i = document.getElementById('composer-input'); i.focus(); i.value = 'typed on home 117'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(700);
      const h12 = await look117();
      assert.ok(h12.selected === '__home__' && h12.draftTabProv === 'antigravity', `#117 home text: Home's own, Antigravity: ${JSON.stringify(h12)}`);
      assert.strictEqual(await homeLaunchpadProv117(), 'antigravity', '#117 home text: Home shows Antigravity');
      const sent12 = await send117();
      assert.ok(
        sent12.provider === 'antigravity' && sent12.prompt.includes('typed on home 117') && !sent12.parentId && !sent12.group,
        `#117 home text: sent as Antigravity, unlinked: ${JSON.stringify(sent12)}`
      );

      // 13. The last session archived leaves no rows: Home, and a session arriving later is not taken up by itself.
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(1)], selected: id117(1), rows: [row117(1)] });
      await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        const r = (st.rows || []).find((x) => x && x.id === ${JSON.stringify(id117(1))});
        if (r) r.archived = true;
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await sleep(250);
      const a13 = await look117();
      assert.strictEqual(a13.selected, '__home__', `#117 last session archived: Home: ${JSON.stringify(a13)}`);
      await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        st.rows.push(${JSON.stringify(row117(7))});
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await sleep(250);
      const n13 = await look117();
      assert.strictEqual(n13.selected, '__home__', `#117 a new session arriving does not take the view: ${JSON.stringify(n13)}`);
      assert.deepStrictEqual(sessionTabs117(n13), [], `#117 nor gets a tab: ${JSON.stringify(n13)}`);

      // 14. Round 4: a new session opened from grouped session 2 and left empty (its x), then tab 2 closed: text typed
      //     on Home goes out unlinked, not into the group that empty new session left behind.
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(2)], selected: id117(2), rows: baseRows117 });
      assert.strictEqual(await press117('#rail-new-session'), 'ok', '#117 stale link: the sidebar has + New Session');
      await sleep(250);
      const e14 = await look117();
      assert.ok(e14.selected === '__new__' && e14.group === 'g117', `#117 stale link: the new session takes 2's group: ${JSON.stringify(e14)}`);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 stale link: the new-session tab has its x');
      await sleep(250);
      assert.strictEqual(await press117(stripClose117(id117(2))), 'ok', '#117 stale link: tab 2 has its x');
      await sleep(250);
      const h14 = await look117();
      assert.strictEqual(h14.selected, '__home__', `#117 stale link: Home: ${JSON.stringify(h14)}`);
      await evalJs(`(() => { const i = document.getElementById('composer-input'); i.focus(); i.value = 'fresh home 117'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(700);
      const sent14 = await send117();
      assert.ok(
        sent14.provider === 'antigravity' && sent14.prompt.includes('fresh home 117') && !sent14.parentId && !sent14.group,
        `#117 stale link: Home's text goes out unlinked, in no group: ${JSON.stringify(sent14)}`
      );

      // 14b. The same group left behind, but the text typed in an unlinked new session started from Home, then Home
      //      again: still unlinked (the draft keeps the link its view showed, none).
      await boot117({ phone: false, activeTab: 'chat', tabs: [id117(2)], selected: id117(2), rows: baseRows117 });
      assert.strictEqual(await press117('#rail-new-session'), 'ok', '#117 stale link b: the sidebar has + New Session');
      await sleep(250);
      assert.strictEqual(await press117('#ide-editor-tabs [data-close-editor-tab="__new__"]'), 'ok', '#117 stale link b: the new-session tab has its x');
      await sleep(250);
      await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
      await sleep(250);
      assert.strictEqual(await pickModelProv117('antigravity'), 'ok', "#117 stale link b: Model Selector switches to Gemini");
      await sleep(250);
      const v14b = await look117();
      assert.ok(v14b.selected === '__new__' && v14b.group === '' && v14b.parent === '', `#117 stale link b: an unlinked new session: ${JSON.stringify(v14b)}`);
      await evalJs(`(() => { const i = document.getElementById('composer-input'); i.focus(); i.value = 'unlinked new 117'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(700);
      await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
      await sleep(250);
      const sent14b = await send117();
      assert.ok(
        sent14b.provider === 'antigravity' && sent14b.prompt.includes('unlinked new 117') && !sent14b.parentId && !sent14b.group,
        `#117 stale link b: sent from Home unlinked, in no group: ${JSON.stringify(sent14b)}`
      );

      // 15. Round 4: /recommend from Home with a hidden Claude draft is answered here and changes nothing: Home stays,
      //     the draft stays hidden.
      const homeBoot117 = (text) =>
        boot117({
          phone: false,
          activeTab: 'chat',
          tabs: [],
          selected: '__home__',
          rows: baseRows117,
          drafts: { __new__: { ...claudeDraft117, text } },
          prefsExtra: { newDraftTabProv: 'claude', newDraftTabClosed: true, closedEditorTabIds: [id117(1)] }
        });
      await homeBoot117('/recommend pick a model 117');
      await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.getElementById('composer-send-btn')?.click(); return true; })()`);
      await sleep(400);
      const r15 = await look117();
      const sentAny15 = await evalJs(`Boolean(window.__theoLastQuarantinedCmd && window.__theoLastQuarantinedCmd.type === 'send')`);
      assert.ok(r15.selected === '__home__' && r15.composerMode === 'reply', `#117 /recommend: Home stays: ${JSON.stringify(r15)}`);
      assert.strictEqual(sentAny15, false, '#117 /recommend: nothing is sent');
      const p15 = await evalJs(`(window.__theoTestWs?.getModelRecommenderApi?.()?.getPrefs?.() || {}).newDraftTabClosed === true`);
      assert.strictEqual(p15, true, '#117 /recommend: the draft stays hidden');


      console.log('[PASS] Adversarial #117: closing the last open tab opens no other session: the phone Close Tab and the desktop x show Home with no tab open and no card or row lit (a running session never closed here is not taken as a tab), or the kept new-session tab as itself (provider, link, group, model; it sends so); a hidden draft stays hidden as a tab; the new-session tab\'s x goes back to the session it came from, else Home, its text kept; a just-sent session closed before its id arrived stays closed; the session shown archived opens no other, whatever the closed list holds, nor does a session arriving after the last one went; a session open in VS Code (lit already) is still shown next; Home shows a draft left on it as the provider it was typed for and opens its own view to send it (link, group, model kept), while text started on Home goes as Antigravity, unlinked, whatever an abandoned new session left behind; no empty strip beside Home or a new session fills itself');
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
