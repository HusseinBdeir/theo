'use strict';

// Adversarial #133: Collapsible "Closed (N)" fold at bottom of Ungrouped keeps open/active/pinned/unread/drafted/
// open-family sessions front-and-center even with Smart Fold OFF, persists expand/collapse locally without remote
// groupToggle, and is bypassed cleanly by search, status filters, Active · N, and Smart Fold (owner 2026-12-13).
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const fs = require('fs');
    const path = require('path');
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
      lastWorkedAt: now - 60000 * n,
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
    // 13: closed idle parent + 14: closed idle child -> whole family folds into Closed (4)!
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
      mkRow(16, { title: 'Closed parent with collapsed unread child' }),
      mkRow(17, { title: 'Collapsed unread child', parentId: id(16), unread: true, dot: 'unread' })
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
    const openTabs = [1, 9].map(id);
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

      const inspectFold = () =>
        evalJs(`(() => {
          const fold = document.querySelector('#sessions-full-list [data-ungrouped-closed-fold]');
          const toggle = fold?.querySelector('[data-ungrouped-closed-toggle]');
          const bodyCards = fold ? [...fold.querySelectorAll('.sess-closed-fold-body .session-card')] : [];
          const ugBody = document.querySelector('#sessions-full-list [data-session-group="ungrouped"] .session-group-body');
          const primaryIds = ugBody
            ? [...ugBody.children].filter((el) => el.classList.contains('session-card')).map((c) => Number(c.dataset.sessionId.slice(-2)))
            : [];
          const foldedIds = bodyCards.map((c) => Number(c.dataset.sessionId.slice(-2)));
          const visibleH = (n) => Math.round(document.querySelector('#sessions-full-list .session-card[data-session-id="13300000-0000-4000-8000-0000000000' + String(n).padStart(2, '0') + '"]')?.getBoundingClientRect().height || 0);
          return {
            exists: Boolean(fold),
            collapsed: Boolean(fold?.classList.contains('collapsed')),
            expandedAttr: toggle?.getAttribute('aria-expanded') || '',
            label: toggle?.textContent?.replace(/\\s+/g, ' ').trim() || '',
            primaryIds,
            foldedIds,
            h1: visibleH(1),
            h8: visibleH(8),
            h10: visibleH(10),
            h11: visibleH(11),
            h13: visibleH(13),
            h14: visibleH(14),
            scrollW: document.documentElement.scrollWidth
          };
        })()`);

      // 1. Collapsed by default with protected rows above and closed idle + closed family inside Closed (4).
      const boot = await inspectFold();
      assert.strictEqual(boot.exists, true, `#133 Closed fold exists: ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.collapsed, true, `#133 Closed fold defaults to collapsed: ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.expandedAttr, 'false', `#133 aria-expanded=false at boot: ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.label, 'Closed (4)', `#133 label counts closed idle + closed family (11,12,13,14): ${JSON.stringify(boot)}`);
      assert.deepStrictEqual(boot.foldedIds, [11, 12, 13, 14], `#133 closed idle rows and closed family inside fold: ${JSON.stringify(boot)}`);
      for (const keepId of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 16]) {
        assert.ok(boot.primaryIds.includes(keepId), `#133 protected row ${keepId} (incl. closed parent 16 of collapsed unread child 17) stays above Closed fold: ${JSON.stringify(boot.primaryIds)}`);
      }
      assert.ok(boot.h1 > 0 && boot.h8 > 0 && boot.h10 > 0, `#133 open/open-family/drafted rows are visible: ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.h11, 0, `#133 closed idle row 11 is tucked away (height=0): ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.h13, 0, `#133 closed idle family root 13 is tucked away: ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.h14, 0, `#133 closed idle family child 14 is tucked away: ${JSON.stringify(boot)}`);
      assert.strictEqual(boot.scrollW, 390, `#133 0px horizontal overflow: ${boot.scrollW}`);

      if (process.env.THEO_PWA_SHOT_DIR) {
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        await evalJs(`(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          const el = document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]');
          if (el) el.scrollIntoView({ block: 'center' });
          return true;
        })()`);
        await sleep(120);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'ungrouped-closed-fold.png'), Buffer.from(shot.data, 'base64'));
      }

      // 2. Tap to expand reveals cards in 12..378px, zero groupToggle remote command, persists across reload.
      await evalJs(`(() => { document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]')?.click(); return true; })()`);
      await sleep(100);
      const expanded = await inspectFold();
      assert.strictEqual(expanded.collapsed, false, `#133 tapping Closed (4) expands it: ${JSON.stringify(expanded)}`);
      assert.strictEqual(expanded.expandedAttr, 'true', `#133 aria-expanded=true after tap: ${JSON.stringify(expanded)}`);
      assert.ok(expanded.h11 > 0 && expanded.h13 > 0 && expanded.h14 > 0, `#133 closed rows visible when expanded: ${JSON.stringify(expanded)}`);
      const boundsOk = await evalJs(`(() => {
        const bad = [];
        for (const el of document.querySelectorAll('#sessions-full-list [data-ungrouped-closed-fold] .session-card, #sessions-full-list [data-ungrouped-closed-toggle]')) {
          const r = el.getBoundingClientRect();
          if (r.left < 12 || r.right > 378) bad.push({ cls: el.className, left: r.left, right: r.right });
        }
        return bad;
      })()`);
      assert.deepStrictEqual(boundsOk, [], `#133 toggle and folded cards fit inside 12..378px: ${JSON.stringify(boundsOk)}`);
      const sentToggle = await evalJs(`(window.__theoSentCmds133 || []).filter((c) => c && c.action === 'groupToggle').length`);
      assert.strictEqual(sentToggle, 0, `#133 expanding Closed (N) must not emit groupToggle remote command`);

      // Reload persists expanded state, then collapse back.
      await evalJs(`(() => { sessionStorage.setItem('__theo_test_keep_drafts', '1'); return true; })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await sleep(300);
      await evalJs(`(() => { sessionStorage.removeItem('__theo_test_keep_drafts'); return true; })()`);
      const afterReload = await inspectFold();
      assert.strictEqual(afterReload.collapsed, false, `#133 expanded Closed (N) state persists across reload: ${JSON.stringify(afterReload)}`);
      await evalJs(`(() => { document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]')?.click(); return true; })()`);
      await sleep(80);
      const recollapsed = await inspectFold();
      assert.strictEqual(recollapsed.collapsed, true, `#133 tapping again collapses Closed (N): ${JSON.stringify(recollapsed)}`);

      // 3. Search, status filter, Active · N, and Smart Fold bypass the fold.
      await evalJs(`(() => {
        const inp = document.getElementById('sess-search-input');
        inp.value = 'Closed idle';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await sleep(120);
      const searchFold = await evalJs(`({
        hasFold: Boolean(document.querySelector('#sessions-full-list [data-ungrouped-closed-fold]')),
        alphaH: Math.round(document.querySelector(${JSON.stringify(cardSel(11))})?.getBoundingClientRect().height || 0)
      })`);
      assert.deepStrictEqual(searchFold, { hasFold: false, alphaH: searchFold.alphaH }, '#133 search bypasses Closed fold');
      assert.ok(searchFold.alphaH > 0, `#133 search match 11 is visible directly: ${JSON.stringify(searchFold)}`);
      await evalJs(`(() => { document.getElementById('sess-search-clear')?.click(); return true; })()`);
      await sleep(100);

      // Active · N bypasses fold.
      await evalJs(`(() => { document.getElementById('btn-sess-active-toggle')?.click(); return true; })()`);
      await sleep(80);
      const activeHasFold = await evalJs(`Boolean(document.querySelector('#sessions-full-list [data-ungrouped-closed-fold]'))`);
      assert.strictEqual(activeHasFold, false, '#133 Active filter bypasses Closed fold');
      await evalJs(`(() => { document.getElementById('btn-sess-active-toggle')?.click(); return true; })()`);
      await sleep(80);

      // Smart Fold ON bypasses Closed fold.
      await evalJs(`(() => { document.getElementById('btn-sess-smart-fold')?.click(); return true; })()`);
      await sleep(100);
      const smartFoldHasFold = await evalJs(`Boolean(document.querySelector('#sessions-full-list [data-ungrouped-closed-fold]'))`);
      assert.strictEqual(smartFoldHasFold, false, '#133 Smart Fold ON bypasses Closed fold');
      await evalJs(`(() => { document.getElementById('btn-sess-smart-fold')?.click(); return true; })()`);
      await sleep(100);

      // 4. Flat mode (groups: []) also renders Closed (N) fold at the bottom.
      srv.mockStatePayload = { ...snap, generatedAt: now + 2000, groups: [], rows: rows.filter((r) => !r.group) };
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      const flatDeadline = Date.now() + 5000;
      while (Date.now() < flatDeadline) {
        const gCnt = await evalJs(`(window.__theoTestWs.getState()?.groups || []).length`).catch(() => 1);
        if (gCnt === 0) break;
        await sleep(100);
      }
      await sleep(100);
      const flatFold = await evalJs(`(() => {
        const fold = document.querySelector('#sessions-full-list [data-ungrouped-closed-fold]');
        const toggle = fold?.querySelector('[data-ungrouped-closed-toggle]');
        return {
          exists: Boolean(fold),
          collapsed: Boolean(fold?.classList.contains('collapsed')),
          label: toggle?.textContent?.replace(/\\s+/g, ' ').trim() || '',
          scrollW: document.documentElement.scrollWidth
        };
      })()`);
      assert.deepStrictEqual(
        flatFold,
        { exists: true, collapsed: true, label: 'Closed (4)', scrollW: 390 },
        `#133 flat mode with zero groups also folds Closed (4): ${JSON.stringify(flatFold)}`
      );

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
      const zeroClosedHasFold = await evalJs(`Boolean(document.querySelector('#sessions-full-list [data-ungrouped-closed-fold]'))`);
      assert.strictEqual(zeroClosedHasFold, false, '#133 omits Closed fold when zero closed idle rows exist');

      console.log('[PASS] Adversarial #133: Ungrouped Closed (N) fold starts collapsed behind one tap while open/active/pinned/unread/drafted/open-family/collapsed-active-child sessions stay visible, omits when 0 closed rows exist, persists locally without groupToggle, bypasses on search/filters/Smart Fold, and works in flat mode');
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
