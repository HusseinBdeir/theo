'use strict';

// Adversarial #128: phone Sessions cards are compact two-row rows with redundant host/branch/Open-Tab/action-bar chrome
// removed, and tapping ⋯ opens #ide-context-menu as a bottom action sheet with full details (owner 2026-12-13: "the
// screen for each session is too long it needs to be much smaller and less redundant so that i can navigate between
// the sessions in a better way").
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const fs = require('fs');
    const path = require('path');
    const prevState = srv.mockStatePayload;
    const prevThreadHandler = srv.mockThreadHandler;
    const now = Date.now();
    const id = (n) => `12800000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
    const mkRow = (n, extra = {}) => ({
      id: id(n),
      title: `Session 128 #${n}`,
      provider: n % 2 === 0 ? 'antigravity' : 'claude',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      folder: 'theo',
      branch: 'main',
      model: n % 2 === 0 ? 'Gemini 4 Carbon (High)' : 'Claude Opus 5.5',
      usedTokens: 42000,
      limitTokens: 1000000,
      open: false,
      updatedAt: Math.floor(now / 1000) - 60 * n,
      lastWorkedAt: now - 60000 * n,
      deviceId: 'pc128-theo',
      deviceName: 'Theo',
      ...extra
    });
    const rows = [
      mkRow(1, {
        title: 'when phase 5 is done commence phase 6',
        provider: 'claude',
        status: 'working',
        dot: 'running',
        open: true,
        bgTasks: [{ id: 'bg128', kind: 'bash', state: 'running', summary: 'Watch for Phase 5 completion' }]
      }),
      mkRow(2, {
        title: 'Build Phase 5, #1, #3 and #4 from "i dont want Theo pwa to be limited to antigravity"',
        provider: 'claude',
        status: 'working',
        dot: 'running',
        open: true,
        model: 'Fable 5.2',
        usedTokens: 938000,
        limitTokens: 1000000
      }),
      mkRow(3, {
        title: 'Release pipeline browser suite scoping',
        provider: 'claude',
        pinned: true,
        pinnedAt: now - 3600000,
        usedTokens: 184000,
        limitTokens: 1000000
      }),
      mkRow(4, {
        title: 'Linked fix on feature branch',
        provider: 'antigravity',
        branch: 'wt/fix-nav',
        parentId: id(3),
        model: 'Gemini 4 Neon (High)',
        usedTokens: 402000,
        limitTokens: 512000
      }),
      mkRow(5, { title: 'Audit compact phone density', group: 'grp128' }),
      mkRow(6, { title: 'Verify dark and light tokens', group: 'grp128' }),
      mkRow(7, { title: 'Trim redundant card pills' }),
      mkRow(8, { title: 'Speed up navigation across sessions' }),
      mkRow(9, { title: 'Keep Stop accessible on running tasks' }),
      mkRow(10, { title: 'Check bottom sheet backdrop dismissal' }),
      mkRow(11, { title: 'Check tab overflow stays a popover' }),
      mkRow(12, { title: 'Archived baseline session', archived: true })
    ];
    const threads = {};
    for (const r of rows) {
      threads[r.id] = {
        id: r.id,
        provider: r.provider,
        title: r.title,
        messages: [{ id: `${r.id}-a`, role: 'assistant', createdAt: new Date(r.lastWorkedAt).toISOString(), text: 'Ready.' }]
      };
    }
    const singleHostSnap = {
      generatedAt: now,
      device: { id: 'pc128-theo', name: 'Theo', role: 'host' },
      devices: [{ id: 'pc128-theo', name: 'Theo', online: true, local: true, sessionCount: rows.length, lastSeen: now }],
      providers: { antigravity: { signedIn: true, accounts: [] }, claude: { signedIn: true, accounts: [] } },
      groups: [{ id: 'grp128', name: 'Core UI', collapsed: false }],
      workspaces: [],
      approvals: [],
      rows
    };
    const openTabs = [1, 2, 4, 5, 6].map(id);
    const cardSel = (n) => `#sessions-full-list .session-card[data-session-id="${id(n)}"]`;

    try {
      srv.mockStatePayload = singleHostSnap;
      srv.mockThreadHandler = (tid) => threads[tid] || null;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((snap, thrs, tabs, storeUrl) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions',
          composerMode: 'reply',
          selectedThreadId: tabs[0],
          lastReplyThreadId: tabs[0],
          openEditorTabs: tabs,
          cloudUrl: storeUrl,
          cloudKey: 'test-store-key-128',
          sessStatus: 'all',
          sessProvider: 'all',
          sessActiveOnly: false,
          sessDraftsOnly: false,
          selectedDeviceFilter: 'all',
          smartFoldGroups: false,
          theme: 'light',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(singleHostSnap)}, ${JSON.stringify(threads)}, ${JSON.stringify(openTabs)}, ${JSON.stringify(`${baseUrl}/store`)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const cnt = await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="12800000"]').length`).catch(() => 0);
        if (cnt >= 11) break;
        await sleep(100);
      }
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' }); return true; })()`);

      const closedFold128 = await evalJs(`(() => {
        const btn = document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]');
        return {
          exists: Boolean(btn),
          expanded: btn?.getAttribute('aria-expanded') || '',
          label: btn?.textContent?.replace(/\\s+/g, ' ').trim() || ''
        };
      })()`);
      assert.deepStrictEqual(
        closedFold128,
        { exists: true, expanded: 'false', label: 'Closed (5)' },
        `#128 Ungrouped Closed (5) fold starts collapsed at boot: ${JSON.stringify(closedFold128)}`
      );
      await evalJs(`(() => { document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]')?.click(); return true; })()`);
      await sleep(80);

      for (const theme of ['light', 'dark']) {
        await evalJs(`(() => { document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)}); return true; })()`);
        await sleep(80);
        const probe = await evalJs(`(() => {
          const cards = [...document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="12800000"]')];
          const idleRect = document.querySelector(${JSON.stringify(cardSel(7))})?.getBoundingClientRect() || null;
          const runRect = document.querySelector(${JSON.stringify(cardSel(1))})?.getBoundingClientRect() || null;
          const visibleCount = cards.filter((c) => {
            const r = c.getBoundingClientRect();
            return r.bottom > 50 && r.top < 780;
          }).length;
          const cardRects = cards.map((c) => ({
            id: c.dataset.sessionId.slice(-2),
            top: Math.round(c.getBoundingClientRect().top),
            h: Math.round(c.getBoundingClientRect().height)
          }));
          const outOfBounds = [];
          for (const c of cards) {
            const r = c.getBoundingClientRect();
            if (r.left < 12 || r.right > 378) outOfBounds.push({ id: c.dataset.sessionId, left: r.left, right: r.right });
          }
          const c3 = document.querySelector(${JSON.stringify(cardSel(3))});
          const c4 = document.querySelector(${JSON.stringify(cardSel(4))});
          const c5 = document.querySelector(${JSON.stringify(cardSel(5))});
          const c1 = document.querySelector(${JSON.stringify(cardSel(1))});
          const ratioCs = c5?.querySelector('.sess-ctx-ratio') ? getComputedStyle(c5.querySelector('.sess-ctx-ratio')).display : null;
          return {
            theme: document.documentElement.getAttribute('data-theme'),
            count: cards.length,
            idleH: idleRect ? Math.round(idleRect.height) : 0,
            runH: runRect ? Math.round(runRect.height) : 0,
            visibleCount,
            cardRects,
            outOfBounds,
            scrollW: document.documentElement.scrollWidth,
            titlesAttr: document.querySelectorAll('[title]').length,
            hostBadges: document.querySelectorAll('#sessions-full-list .sess-device-badge').length,
            openTabPills: [...document.querySelectorAll('#sessions-full-list .tag-pill')].filter((p) => p.textContent.trim() === 'Open Tab').length,
            inlineExtraActs: document.querySelectorAll('#sessions-full-list .session-card [data-sess-act]:not([data-sess-act="stop"]):not(.sess-restore-btn)').length,
            c1HasStop: Boolean(c1?.querySelector('[data-sess-act="stop"]')),
            c5HasClose: Boolean(c5?.querySelector('[data-close-editor-tab]')),
            c5HasMore: Boolean(c5?.querySelector('[data-sess-ctx-menu]')),
            c5HasMainBranch: (c5?.querySelector('.sess-sub-row')?.textContent || '').includes('main'),
            c4HasWtBranch: (c4?.querySelector('.sess-sub-row')?.textContent || '').includes('wt/fix-nav'),
            c3SubToggleTxt: c3?.querySelector('.sess-sub-toggle')?.textContent?.trim() || '',
            ratioDisplay: ratioCs
          };
        })()`);
        assert.strictEqual(probe.scrollW, 390, `#128 ${theme}: 0px horizontal overflow (got ${probe.scrollW})`);
        assert.deepStrictEqual(probe.outOfBounds, [], `#128 ${theme}: every card stays inside 12..378px: ${JSON.stringify(probe.outOfBounds)}`);
        assert.strictEqual(probe.titlesAttr, 0, `#128 ${theme}: zero [title] attributes`);
        assert.ok(probe.idleH > 0 && probe.idleH <= 68, `#128 ${theme}: compact idle card height <= 68px (got ${probe.idleH})`);
        assert.ok(probe.runH > 0 && probe.runH <= 105, `#128 ${theme}: running + live bg task card height <= 105px (got ${probe.runH})`);
        assert.ok(probe.visibleCount >= 8, `#128 ${theme}: >= 8 sessions fit on phone viewport (got ${probe.visibleCount}): ${JSON.stringify(probe.cardRects)}`);
        assert.strictEqual(probe.hostBadges, 0, `#128 ${theme}: single-host fleet hides redundant host pill`);
        assert.strictEqual(probe.openTabPills, 0, `#128 ${theme}: redundant Open Tab pill removed`);
        assert.strictEqual(probe.inlineExtraActs, 0, `#128 ${theme}: secondary action buttons moved out of cards`);
        assert.strictEqual(probe.c1HasStop, true, `#128 ${theme}: running card keeps inline Stop`);
        assert.strictEqual(probe.c5HasClose && probe.c5HasMore, true, `#128 ${theme}: open card has inline Close and ⋯`);
        assert.strictEqual(probe.c5HasMainBranch, false, `#128 ${theme}: default main branch hidden on card`);
        assert.strictEqual(probe.c4HasWtBranch, true, `#128 ${theme}: non-default branch shown on card`);
        assert.strictEqual(probe.c3SubToggleTxt, '▾ 1', `#128 ${theme}: compact linked toggle count`);
        assert.strictEqual(probe.ratioDisplay, 'none', `#128 ${theme}: verbose token ratio hidden visually on phone`);
      }

      if (process.env.THEO_PWA_SHOT_DIR) {
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        await evalJs(`(() => { document.documentElement.setAttribute('data-theme', 'light'); document.querySelector('.view-container')?.scrollTo(0, 0); return true; })()`);
        await sleep(120);
        const shotList = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'compact-phone-sessions-list.png'), Buffer.from(shotList.data, 'base64'));
      }

      // Multi-host fleet shows host pill when All Hosts selected, hides when filtered to one host.
      const multiHostSnap = {
        ...singleHostSnap,
        generatedAt: now + 1000,
        devices: [
          { id: 'pc128-theo', name: 'Theo', online: true, local: true, sessionCount: 10, lastSeen: now },
          { id: 'pc128-desk', name: 'Desk', online: false, local: false, sessionCount: 2, lastSeen: now - 60000 }
        ]
      };
      srv.mockStatePayload = multiHostSnap;
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      const multiDeadline = Date.now() + 5000;
      while (Date.now() < multiDeadline) {
        const dCnt = await evalJs(`(window.__theoTestWs.getState()?.devices || []).length`).catch(() => 0);
        if (dCnt >= 2) break;
        await sleep(100);
      }
      const multiBadges = await evalJs(`document.querySelectorAll('#sessions-full-list .sess-device-badge').length`);
      assert.ok(multiBadges > 0, `#128 multi-host fleet shows host badge when All Hosts is active (got ${multiBadges})`);
      await evalJs(`(() => { document.querySelector('#sess-device-chips [data-fleet-filter="pc128-theo"]')?.click(); return true; })()`);
      await sleep(150);
      const filteredBadges = await evalJs(`document.querySelectorAll('#sessions-full-list .sess-device-badge').length`);
      assert.strictEqual(filteredBadges, 0, `#128 host badge hides when filtered to a single host (got ${filteredBadges})`);
      await evalJs(`(() => { document.querySelector('#sess-device-chips [data-fleet-filter="all"]')?.click(); return true; })()`);
      await sleep(120);

      // Phone action sheet on ⋯ tap: docked at bottom with full metadata header, desktop-only items omitted.
      await evalJs(`(() => { document.querySelector(${JSON.stringify(`${cardSel(1)} [data-sess-ctx-menu]`)})?.click(); return true; })()`);
      await sleep(120);
      const sheetProbe = await evalJs(`(() => {
        const menu = document.getElementById('ide-context-menu');
        const backdrop = document.getElementById('ide-context-sheet-backdrop');
        const mr = menu ? menu.getBoundingClientRect() : null;
        const item = menu?.querySelector('.ctx-menu-item');
        const ir = item ? item.getBoundingClientRect() : null;
        return {
          menuHidden: Boolean(menu?.hidden),
          isPhoneSheet: Boolean(menu?.classList.contains('is-phone-sheet')),
          backdropHidden: Boolean(backdrop?.hidden),
          rect: mr ? { left: Math.round(mr.left), width: Math.round(mr.width), bottom: Math.round(mr.bottom) } : null,
          itemH: ir ? Math.round(ir.height) : 0,
          headTitle: menu?.querySelector('.ctx-sheet-title')?.textContent?.trim() || '',
          headMeta: menu?.querySelector('.ctx-sheet-meta')?.textContent?.trim() || '',
          hasOpenToSide: Boolean(menu?.querySelector('[data-ctx-menu-act="open-to-side"]')),
          hasPinBg: Boolean(menu?.querySelector('[data-ctx-menu-act="pin-bg"]')),
          hasPin: Boolean(menu?.querySelector('[data-sess-act="pin"]')),
          hasGroup: Boolean(menu?.querySelector('[data-sess-act="group"]')),
          hasStop: Boolean(menu?.querySelector('[data-sess-act="stop"]')),
          hasArchive: Boolean(menu?.querySelector('[data-sess-act="archive"]'))
        };
      })()`);
      assert.strictEqual(sheetProbe.menuHidden, false, '#128 sheet opens on ⋯ tap');
      assert.strictEqual(sheetProbe.isPhoneSheet, true, '#128 menu uses phone bottom-sheet mode at 390px');
      assert.strictEqual(sheetProbe.backdropHidden, false, '#128 sheet backdrop is visible');
      assert.ok(
        sheetProbe.rect && sheetProbe.rect.left === 0 && sheetProbe.rect.width === 390 && sheetProbe.rect.bottom <= 844,
        `#128 sheet spans bottom edge cleanly: ${JSON.stringify(sheetProbe.rect)}`
      );
      assert.ok(sheetProbe.itemH >= 38, `#128 sheet menu item touch height >= 38px (got ${sheetProbe.itemH})`);
      assert.strictEqual(sheetProbe.headTitle, 'when phase 5 is done commence phase 6');
      assert.ok(
        sheetProbe.headMeta.includes('Theo') &&
          sheetProbe.headMeta.includes('⎇ main') &&
          sheetProbe.headMeta.includes('42k / 1M · 4%'),
        `#128 sheet header shows full un-abbreviated metadata: ${sheetProbe.headMeta}`
      );
      assert.strictEqual(sheetProbe.hasOpenToSide || sheetProbe.hasPinBg, false, '#128 desktop-only items omitted on phone sheet');
      assert.strictEqual(sheetProbe.hasPin && sheetProbe.hasGroup && sheetProbe.hasStop && sheetProbe.hasArchive, true, '#128 session actions live in sheet');

      if (process.env.THEO_PWA_SHOT_DIR) {
        await sleep(120);
        const shotSheet = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'compact-phone-session-sheet.png'), Buffer.from(shotSheet.data, 'base64'));
      }

      const organizeProbe = await evalJs(`(() => {
        const menu = document.getElementById('ide-context-menu');
        const visible = (sel) => Boolean(menu.querySelector(sel)?.getClientRects().length);
        const pin = '[data-sess-act="pin"]';
        const initial = visible(pin);
        menu.querySelector('[data-menu-page="organize"]').click();
        const inside = visible(pin) && visible('[data-menu-page="groups"]') && !visible('[data-sess-act="stop"]');
        menu.querySelector('[data-menu-page="groups"]').click();
        const picker = visible('[data-sess-act="group"]') && !visible(pin);
        menu.querySelector('#session-groups [data-menu-back]').click();
        const returned = visible(pin) && !visible('[data-sess-act="group"]');
        menu.querySelector('#session-organize [data-menu-page="main"]').click();
        return [initial, inside, picker, returned, visible('[data-sess-act="stop"]') && !visible(pin)];
      })()`);
      assert.deepStrictEqual(organizeProbe, [false, true, true, true, true], '#128 Organize, group picker and Back switch actions in place');

      // Tapping backdrop dismisses sheet without opening the session underneath.
      await evalJs(`(() => { document.getElementById('ide-context-sheet-backdrop')?.click(); return true; })()`);
      await sleep(100);
      const afterBackdrop = await evalJs(`(() => ({
        menuHidden: Boolean(document.getElementById('ide-context-menu')?.hidden),
        backdropHidden: Boolean(document.getElementById('ide-context-sheet-backdrop')?.hidden),
        activeTab: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab
      }))()`);
      assert.deepStrictEqual(
        afterBackdrop,
        { menuHidden: true, backdropHidden: true, activeTab: 'sessions' },
        `#128 backdrop closes sheet without navigating: ${JSON.stringify(afterBackdrop)}`
      );

      // Pinning from the sheet works and closes both sheet & backdrop.
      await evalJs(`(() => {
        document.querySelector(${JSON.stringify(`${cardSel(5)} [data-sess-ctx-menu]`)})?.click();
        document.querySelector('#ide-context-menu:not([hidden]) [data-sess-act="pin"]')?.click();
        return true;
      })()`);
      await sleep(120);
      const afterPin = await evalJs(`(() => ({
        menuHidden: Boolean(document.getElementById('ide-context-menu')?.hidden),
        backdropHidden: Boolean(document.getElementById('ide-context-sheet-backdrop')?.hidden),
        pinnedGlyph: Boolean(document.querySelector(${JSON.stringify(`${cardSel(5)} .sess-pin-glyph`)})),
        scrollW: document.documentElement.scrollWidth
      }))()`);
      assert.deepStrictEqual(
        afterPin,
        { menuHidden: true, backdropHidden: true, pinnedGlyph: true, scrollW: 390 },
        `#128 Pin from sheet updates card and closes sheet: ${JSON.stringify(afterPin)}`
      );

      // Opening editor-tabs overflow menu afterwards stays a normal popover (never inherits .is-phone-sheet).
      await evalJs(`(() => { document.querySelector('.dock-btn[data-tab="chat"]')?.click(); return true; })()`);
      await sleep(150);
      await evalJs(`(() => { document.getElementById('btn-editor-tabs-overflow')?.click(); return true; })()`);
      await sleep(100);
      const tabOverflow = await evalJs(`(() => {
        const menu = document.getElementById('ide-context-menu');
        const backdrop = document.getElementById('ide-context-sheet-backdrop');
        return {
          menuHidden: Boolean(menu?.hidden),
          isPhoneSheet: Boolean(menu?.classList.contains('is-phone-sheet')),
          backdropHidden: Boolean(backdrop?.hidden),
          hasTabRow: Boolean(menu?.querySelector('.ctx-menu-tab-row'))
        };
      })()`);
      assert.deepStrictEqual(
        tabOverflow,
        { menuHidden: false, isPhoneSheet: false, backdropHidden: true, hasTabRow: true },
        `#128 editor-tabs overflow stays a normal popover after phone sheet: ${JSON.stringify(tabOverflow)}`
      );
      await evalJs(`(() => { document.body.click(); return true; })()`);

      // Landscape phone (844x390): ⋯ opens scrollable phone sheet so bottom Archive item stays reachable.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true }, sessionId);
      await evalJs(`(() => { document.querySelector('.dock-btn[data-tab="sessions"]')?.click(); return true; })()`);
      await sleep(120);
      await evalJs(`(() => { document.querySelector(${JSON.stringify(`${cardSel(1)} [data-sess-ctx-menu]`)})?.click(); return true; })()`);
      await sleep(100);
      const landSheet = await evalJs(`(() => {
        const menu = document.getElementById('ide-context-menu');
        const arc = menu?.querySelector('[data-sess-act="archive"]');
        if (arc) arc.scrollIntoView({ block: 'nearest' });
        const mr = menu ? menu.getBoundingClientRect() : null;
        const ar = arc ? arc.getBoundingClientRect() : null;
        return {
          isPhoneSheet: Boolean(menu?.classList.contains('is-phone-sheet')),
          menuTop: mr ? Math.round(mr.top) : -1,
          menuBottom: mr ? Math.round(mr.bottom) : -1,
          arcTop: ar ? Math.round(ar.top) : -1,
          arcBottom: ar ? Math.round(ar.bottom) : -1
        };
      })()`);
      assert.ok(
        landSheet.isPhoneSheet &&
          landSheet.menuTop >= 0 &&
          landSheet.menuBottom <= 390 &&
          landSheet.arcTop >= landSheet.menuTop &&
          landSheet.arcBottom <= 390,
        `#128 landscape 844x390 sheet keeps Archive reachable inside viewport: ${JSON.stringify(landSheet)}`
      );
      await evalJs(`(() => { document.getElementById('ide-context-sheet-backdrop')?.click(); return true; })()`);

      console.log('[PASS] Adversarial #128: phone Sessions cards stay compact and non-redundant (8+ visible on 390x844, single host/main branch/Open Tab pill hidden, Stop + Close + ⋯ inline) and ⋯ opens #ide-context-menu as a phone bottom action sheet with full details without affecting popovers');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThreadHandler;
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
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
