'use strict';

// Adversarial #133: folded date sections keep families together, independent of tab state.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThreadHandler = srv.mockThreadHandler;
    const now = Date.now();
    const id = (n) => `13300000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
    const mkRow = (n, extra = {}) => ({
      id: id(n),
      title: `Session 133 #${n}`,
      provider: n % 2 === 0 ? 'antigravity' : 'claude',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      folder: 'theo',
      branch: 'main',
      model: n % 2 === 0 ? 'Gemini 4 Carbon (High)' : 'Claude Opus 5.5',
      usedTokens: 45000,
      limitTokens: 1000000,
      open: false,
      updatedAt: Math.floor(now / 1000) - 60 * n,
      lastWorkedAt: now - ([11,12,13,14].includes(n) ? 4 * 86400000 : 0) - 60000 * n,
      deviceId: 'pc133-theo',
      deviceName: 'Theo',
      ...extra
    });

    // Ungrouped:
    //  1: open strip tab
    //  2: working
    //  3: waiting
    //  4: pinned (closed)
    //  5: unread (closed)
    //  6: limitWait (closed)
    //  7: cutOff (closed)
    //  8: closed parent + 9: open strip tab child -> whole family stays above fold!
    // 10: drafted (closed)
    // 11, 12: closed idle standalone
    // 13: closed idle parent + 14: closed idle child -> whole family folds into Previous 7 days.
    // 15: custom group row
    const rows = [
      mkRow(1, { title: 'Open strip tab session' }),
      mkRow(2, { title: 'Running build session', status: 'working', dot: 'running', open: true }),
      mkRow(3, { title: 'Waiting input session', status: 'waiting', dot: 'waiting' }),
      mkRow(4, { title: 'Pinned reference session', pinned: true, pinnedAt: now - 3600000 }),
      mkRow(5, { title: 'Unread reply session', unread: true, dot: 'unread' }),
      mkRow(6, {
        title: 'Rate limit paused session',
        limitWait: { resetAtMs: now + 3600000, label: 'Limit' }
      }),
      mkRow(7, { title: 'Cut off session', cutOff: true }),
      mkRow(8, { title: 'Closed parent with open child' }),
      mkRow(9, { title: 'Open child keeping parent up', parentId: id(8) }),
      mkRow(10, { title: 'Drafted closed session' }),
      mkRow(11, { title: 'Closed idle alpha' }),
      mkRow(12, { title: 'Closed idle beta' }),
      mkRow(13, { title: 'Closed idle plan root' }),
      mkRow(14, { title: 'Closed idle plan child', parentId: id(13) }),
      mkRow(15, { title: 'Grouped work item', group: 'grp133' }),
      mkRow(16, { title: 'Parent with collapsed unread child', status: 'working', dot: 'running', open: true }),
      mkRow(17, { title: 'Collapsed unread child', parentId: id(16), unread: true, dot: 'unread' }),
      mkRow(18, { title: 'Grouped linked session', group: 'grp133', parentId: id(15), unread: true })
    ];
    const threads = {};
    for (const r of rows) {
      threads[r.id] = {
        id: r.id,
        provider: r.provider,
        title: r.title,
        messages: [{ id: `${r.id}-a`, role: 'assistant', createdAt: new Date(r.lastWorkedAt).toISOString(), text: 'Ok.' }]
      };
    }
    const snap = {
      generatedAt: now,
      device: { id: 'pc133-theo', name: 'Theo', role: 'host' },
      devices: [{ id: 'pc133-theo', name: 'Theo', online: true, local: true, sessionCount: rows.length, lastSeen: now }],
      providers: { antigravity: { signedIn: true, accounts: [] }, claude: { signedIn: true, accounts: [] } },
      groups: [{ id: 'grp133', name: 'Active Track', collapsed: false }],
      workspaces: [],
      approvals: [],
      rows
    };
    const openTabs = [1, 9, 16, 17].map(id);
    const cardSel = (n) => `#sessions-full-list .session-card[data-session-id="${id(n)}"]`;

    try {
      srv.mockStatePayload = snap;
      srv.mockThreadHandler = (tid) => threads[tid] || null;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((s, thrs, tabs, draftId, collapsedParentId) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        sessionStorage.setItem('__theo_test_keep_drafts', '1');
        localStorage.setItem('theo_composer_drafts_v1', JSON.stringify({ v: 1, items: { [draftId]: { text: 'unsent draft words', refs: [], at: Date.now() } } }));
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions',
          composerMode: 'reply',
          selectedThreadId: tabs[0],
          lastReplyThreadId: tabs[0],
          openEditorTabs: tabs,
          collapsedParentSessions: { [collapsedParentId]: true },
          sessStatus: 'all',
          sessProvider: 'all',
          sessActiveOnly: false,
          sessDraftsOnly: false,
          selectedDeviceFilter: 'all',
          smartFoldGroups: false,
          theme: 'light',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: s, snapshot: s, threads: thrs, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(snap)}, ${JSON.stringify(threads)}, ${JSON.stringify(openTabs)}, ${JSON.stringify(id(10))}, ${JSON.stringify(id(16))})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const cnt = await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="13300000"]').length`).catch(() => 0);
        if (cnt >= rows.length - 1) break;
        await sleep(100);
      }
      await evalJs(`(() => {
        sessionStorage.removeItem('__theo_test_keep_drafts');
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__theoSentCmds133 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          window.__theoSentCmds133.push(cmd);
          return { ok: true, mode: 'quarantined' };
        };
        return true;
      })()`);

      const inspectFold = () => evalJs(`(() => {
        const fold = document.querySelector('#sessions-full-list [data-session-group="recent:week"]');
        return {
          label: fold?.querySelector('.group-title')?.textContent,
          expanded: fold?.querySelector('.session-group-toggle')?.getAttribute('aria-expanded'),
          ids: [...fold.querySelectorAll('.session-card')].map(el => Number(el.dataset.sessionId.slice(-2))),
          visible: fold.querySelector('.session-card').getBoundingClientRect().height > 0,
          editable: !!fold.querySelector('[data-group-act="rename"], [data-group-act="delete"]')
        };
      })()`);
      const toggle = async () => {
        await evalJs(`document.querySelector('#sessions-full-list [data-session-group="recent:week"] .session-group-toggle').click()`);
        await sleep(100);
      };
      const folded = {label:'Previous 7 days',expanded:'false',ids:[11,12,13,14],visible:false,editable:false};
      assert.deepEqual(await inspectFold(),folded);
      await toggle();
      assert.deepEqual(await inspectFold(),{...folded,expanded:'true',visible:true});
      assert.equal(await evalJs(`window.__theoSentCmds133.some(c => c.action === 'groupToggle')`),false);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await sleep(500);
      assert.equal((await inspectFold()).visible,true);
      await toggle();
      assert.deepEqual(await inspectFold(),folded);

      // 3. Search, status filter, Active · N, and Smart Fold bypass the fold.
      await evalJs(`(() => {
        const inp = document.getElementById('sess-search-input');
        inp.value = 'Closed idle';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await sleep(120);
      const searchFold = await evalJs(`({
        hasFold: Boolean(document.querySelector('#sessions-full-list [data-session-group="recent:week"]')),
        alphaH: Math.round(document.querySelector(${JSON.stringify(cardSel(11))})?.getBoundingClientRect().height || 0)
      })`);
      assert.deepStrictEqual(searchFold, { hasFold: false, alphaH: searchFold.alphaH }, '#133 search bypasses date fold');
      assert.ok(searchFold.alphaH > 0, `#133 search match 11 is visible directly: ${JSON.stringify(searchFold)}`);
      await evalJs(`(() => { document.getElementById('sess-search-clear')?.click(); return true; })()`);
      await sleep(100);

      // Active · N bypasses fold.
      await evalJs(`(() => { document.getElementById('btn-sess-active-toggle')?.click(); return true; })()`);
      await sleep(80);
      const activeHasFold = await evalJs(`Boolean(document.querySelector('#sessions-full-list [data-session-group="recent:week"]'))`);
      assert.strictEqual(activeHasFold, false, '#133 Active filter bypasses date fold');
      await evalJs(`(() => { document.getElementById('btn-sess-active-toggle')?.click(); return true; })()`);
      await sleep(80);

      // Smart Fold ON bypasses date fold.
      await evalJs(`(() => { document.getElementById('btn-sess-smart-fold')?.click(); return true; })()`);
      await sleep(100);
      const smartFoldHasFold = await evalJs(`Boolean(document.querySelector('#sessions-full-list [data-session-group="recent:week"]'))`);
      assert.strictEqual(smartFoldHasFold, false, '#133 Smart Fold ON bypasses date fold');
      assert.equal(await evalJs(`document.querySelector('#view-sessions [data-sub-toggle="${id(16)}"]')?.getAttribute('aria-expanded')`), 'false');
      assert.equal(await evalJs(`!!document.querySelector('${cardSel(17)}')`), false, '#133 Smart Fold respects phone parent fold');
      await evalJs(`(() => { document.getElementById('btn-sess-smart-fold')?.click(); return true; })()`);
      await sleep(100);

      // 4. Flat mode (groups: []) also renders date fold at the bottom.
      srv.mockStatePayload = { ...snap, generatedAt: now + 2000, groups: [], rows: rows.filter((r) => !r.group) };
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      const flatDeadline = Date.now() + 5000;
      while (Date.now() < flatDeadline) {
        const gCnt = await evalJs(`(window.__theoTestWs.getState()?.groups || []).length`).catch(() => 1);
        if (gCnt === 0) break;
        await sleep(100);
      }
      await sleep(100);
      assert.deepEqual(await inspectFold(),folded);
      assert.equal(await evalJs('document.documentElement.scrollWidth'),390);
      // 5. Boundary: when all Ungrouped rows are protected (closedRows.length === 0), fold is omitted.
      srv.mockStatePayload = {
        ...snap,
        generatedAt: now + 3000,
        groups: [],
        rows: rows.filter((r) => [1, 2, 3, 4].includes(Number(r.id.slice(-2))))
      };
      // A partial refresh preserves older rows (#109). Boot the four-row boundary fixture independently.
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((state) => {
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state, snapshot: state, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      const noFoldDeadline = Date.now() + 5000;
      while (Date.now() < noFoldDeadline) {
        const cnt = await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="13300000"]').length`).catch(() => 0);
        if (cnt === 4) break;
        await sleep(100);
      }
      await sleep(80);
      assert.strictEqual(await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="13300000"]').length`),
        4, '#133 all four protected rows must be visible');
      const zeroClosedHasFold = await evalJs(`Boolean(document.querySelector('#sessions-full-list [data-session-group="recent:week"]'))`);
      assert.strictEqual(zeroClosedHasFold, false, '#133 omits date fold when zero closed idle rows exist');

      // Desktop tab navigation reveals just the selected path, including a folded linked child.
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 760, deviceScaleFactor: 1, mobile: false }, sessionId);
      srv.mockStatePayload = { ...snap, generatedAt: Date.now() };
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      const prefs = {
        activeTab:'chat', composerMode:'reply', selectedThreadId:id(1), openEditorTabs:[1,11,14,15,16,17,18].map(id),
        collapsedSessionGroups:{'recent:week':true,grp133:true}, collapsedParentSessions:{[id(13)]:true},
        smartFoldGroups:false, sidebarFilter:'all', sidebarCollapsed:false
      };
      const cache = { state:snap, snapshot:snap, threads, updatedAt:Date.now() };
      await evalJs(`(() => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1',JSON.stringify(${JSON.stringify(prefs)}));
        localStorage.setItem('theo_remote_cache_v3',JSON.stringify(${JSON.stringify(cache)}));
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      const tab = n => `#ide-editor-tabs [data-editor-tab-id="${id(n)}"]`;
      const ready = Date.now() + 6000;
      while (Date.now() < ready && !(await evalJs(`!!document.querySelector('${tab(14)}')`).catch(() => false))) await sleep(80);
      const click = async selector => {
        await evalJs(`document.querySelector('${selector}').click()`);
        await sleep(120);
      };
      const visible = n => evalJs(`(() => {
        const tree = document.getElementById('ide-sidebar-tree');
        const row = tree.querySelector('.ide-tree-row.active[data-ide-open-session="${id(n)}"]');
        const r = row?.getBoundingClientRect(), t = tree.getBoundingClientRect();
        return !!r && r.height > 0 && r.top >= t.top - 1 && r.bottom <= t.bottom + 1;
      })()`);
      const week = '#ide-sidebar-tree .ide-tree-group-btn[data-group-id="recent:week"]';
      const expanded = () => evalJs(`document.querySelector('${week}').getAttribute('aria-expanded')`);
      assert.equal(await expanded(),'false');
      await click(tab(11));
      assert.ok(await visible(11),'#133 selecting an old tab reveals and scrolls to its row');
      await click(week);
      assert.equal(await expanded(),'false');
      await click(tab(11));
      assert.ok(await visible(11),'#133 clicking the current tab reveals it again');
      await click(tab(14));
      assert.ok(await visible(14),'#133 reveals folded child');
      await click(tab(15));
      assert.ok(await visible(15),'#133 reveals named group');
      assert.equal(await expanded(),'false');
      const saved = await evalJs("JSON.parse(localStorage.getItem('theo_remote_prefs_v1'))");
      assert.ok(saved.collapsedSessionGroups.grp133 && saved.collapsedSessionGroups['recent:week'] && saved.collapsedParentSessions[id(13)]);

      await click('#ide-smart-fold-btn');
      assert.equal(await evalJs("document.querySelector('#ide-smart-fold-btn').getAttribute('aria-pressed')"), 'true');
      for (const [parent, child] of [[15, 18], [16, 17]]) {
        const toggleChild = `#ide-sidebar-tree [data-sub-toggle="${id(parent)}"]`;
        const hasChild = () => evalJs(`!!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${id(child)}"]')`);
        assert.ok(await hasChild());
        await click(toggleChild);
        assert.equal(await hasChild(), false, '#133 Smart Fold allows hiding linked sessions');
        assert.equal(await evalJs(`document.querySelector('${toggleChild}').getAttribute('aria-expanded')`), 'false');
        await click(toggleChild);
        assert.ok(await hasChild(), '#133 linked sessions reopen on demand');
      }

      console.log('[PASS] Adversarial #133: date sections, family placement, local folds and filter bypass');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThreadHandler;
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
        window.__theoSentCmds133 = null;
        try {
          sessionStorage.removeItem('theo_pinned_nav_v1');
          sessionStorage.removeItem('__theo_test_keep_drafts');
        } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
