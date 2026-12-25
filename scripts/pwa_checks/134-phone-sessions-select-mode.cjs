'use strict';

// Adversarial #134: Phone Select mode toolbar toggle + sticky bottom bulk-action bar supports bulk Mark Read,
// Close Tab, Group (bottom sheet picker + Ungrouped + New Group), Archive / Restore, Select all / Clear (skipping
// collapsed date section), tab-switch and Escape exit, with zero overflow across 390x844 and 844x390 (owner 2026-12-13).
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const fs = require('fs');
    const path = require('path');
    const prevState = srv.mockStatePayload;
    const prevThreadHandler = srv.mockThreadHandler;
    const now = Date.now();
    const id = (n) => `13400000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
    const mkRow = (n, extra = {}) => ({
      id: id(n),
      title: `Session 134 #${n}`,
      provider: n % 2 === 0 ? 'antigravity' : 'claude',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      folder: 'theo',
      branch: 'main',
      model: n % 2 === 0 ? 'Gemini 4 Carbon (High)' : 'Claude Opus 5.5',
      usedTokens: 48000,
      limitTokens: 1000000,
      open: false,
      updatedAt: Math.floor(now / 1000) - 60 * n,
      lastWorkedAt: now - 60000 * n - ([6,7].includes(n) ? 4*86400000 : 0),
      deviceId: 'pc134-theo',
      deviceName: 'Theo',
      ...extra
    });

    const rows = [
      mkRow(1, { title: 'Open unread alpha', unread: true, dot: 'unread' }),
      mkRow(2, { title: 'Open unread beta', unread: true, dot: 'unread' }),
      mkRow(3, { title: 'Open clean gamma' }),
      mkRow(4, { title: 'Open clean delta' }),
      mkRow(5, { title: 'Grouped item one', group: 'grp134a' }),
      mkRow(6, { title: 'Closed idle epsilon' }),
      mkRow(7, { title: 'Closed idle zeta' }),
      mkRow(8, { title: 'Limit pill card on Desk', deviceId: 'pc134-desk', deviceName: 'Desk', limitWait: { resetAtMs: now + 3600000, label: 'Limit' } })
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
      device: { id: 'pc134-theo', name: 'Theo', role: 'host' },
      devices: [
        { id: 'pc134-theo', name: 'Theo', online: true, local: true, sessionCount: rows.length - 1, lastSeen: now },
        { id: 'pc134-desk', name: 'Desk', online: false, local: false, sessionCount: 1, lastSeen: now - 60000 }
      ],
      providers: { antigravity: { signedIn: true, accounts: [] }, claude: { signedIn: true, accounts: [] } },
      groups: [
        { id: 'grp134a', name: 'Core Work', collapsed: false },
        { id: 'grp134b', name: 'Follow Up', collapsed: false }
      ],
      workspaces: [],
      approvals: [],
      rows
    };
    const openTabs = [1, 2, 3, 4, 5, 8].map(id);
    const cardSel = (n) => `#sessions-full-list .session-card[data-session-id="${id(n)}"]`;

    try {
      srv.mockStatePayload = snap;
      srv.mockThreadHandler = (tid) => threads[tid] || null;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((s, thrs, tabs) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions',
          composerMode: 'reply',
          selectedThreadId: tabs[0],
          lastReplyThreadId: tabs[0],
          openEditorTabs: tabs,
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
      })(${JSON.stringify(snap)}, ${JSON.stringify(threads)}, ${JSON.stringify(openTabs)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const cnt = await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="13400000"]').length`).catch(() => 0);
        if (cnt >= rows.length) break;
        await sleep(100);
      }
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__theoOrigPrompt134 = window.prompt;
        window.__theoSentCmds134 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          window.__theoSentCmds134.push(cmd);
          return { ok: true, mode: 'quarantined' };
        };
        return true;
      })()`);

      const groupMenus = await evalJs(`(() => {
        const groups = [...document.querySelectorAll('#sessions-full-list .session-group-block')];
        const menu = document.getElementById('ide-context-menu');
        const trigger = key => groups.find(g => g.dataset.sessionGroup === key).querySelector('.session-group-actions button');
        const first = trigger('grp134a');
        first.focus({ preventScroll:true });
        first.click();
        const actions = [...menu.querySelectorAll('[data-group-act]')].map(b => [b.dataset.groupAct, b.dataset.groupId]);
        const modal = menu.getAttribute('role') === 'dialog' && menu.contains(document.activeElement);
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }));
        const restored = menu.hidden && document.activeElement === first;
        trigger('recent:week').click();
        const history = menu.querySelector('[data-group-act="archive-closed"]')?.dataset.archiveIds.split(',').sort();
        menu.querySelector('.ctx-sheet-close').click();
        return {
          compact: groups.every(g => g.querySelectorAll('.session-group-actions button').length === 1 &&
            g.querySelector('.session-group-toggle .group-count-pill') && !g.querySelector('.session-group-actions [data-group-act]')),
          actions, modal, restored, history, commands:window.__theoSentCmds134.length
        };
      })()`);
      assert.deepStrictEqual(groupMenus, {
        compact:true, modal:true, restored:true, commands:0, history:[id(6),id(7)],
        actions:['new-in-group','move-down','rename','delete'].map(act => [act,'grp134a'])
      }, '#134 group sheets keep group identity, eligible history, keyboard focus and one visible overflow');

      const swipe = (dx, dy) => evalJs(`(() => {
        const card = document.querySelector(${JSON.stringify(cardSel(1))});
        const touch = (type,x,y) => {
          const point = new Touch({ identifier:1, target:card, clientX:x, clientY:y });
          card.dispatchEvent(new TouchEvent(type, { bubbles:true, cancelable:true,
            touches:type === 'touchend' ? [] : [point], changedTouches:[point] }));
        };
        touch('touchstart',260,300);
        touch('touchmove',260+${dx},300+${dy});
        touch('touchend',260+${dx},300+${dy});
        const menu = document.getElementById('ide-context-menu');
        const result = [!menu.hidden, Boolean(menu.querySelector('.phone-shortcuts [data-sess-act="unread"]')), window.__theoSentCmds134.length];
        if (!menu.hidden) menu.querySelector('.ctx-sheet-close').click();
        return result;
      })()`);
      assert.deepStrictEqual(await swipe(-85, 70), [false,false,0], '#134 vertical movement cancels swipe');
      assert.deepStrictEqual(await swipe(-85, 2), [true,true,0], '#134 swipe shows quick actions without dispatching');

      // 1. Toolbar Select toggle fits inside 390px with 0px horizontal overflow; bulk bar starts hidden.
      const bootProbe = await evalJs(`(() => {
        document.getElementById('phone-more').click();
        const btn = document.getElementById('btn-sess-select-toggle');
        const r = btn ? btn.getBoundingClientRect() : null;
        const bar = document.getElementById('sess-bulk-bar');
        return {
          exists: Boolean(btn),
          label: btn?.textContent?.replace(/\\s+/g, ' ').trim() || '',
          right: r ? Math.round(r.right) : 999,
          barHidden: Boolean(bar?.hidden),
          scrollW: document.documentElement.scrollWidth,
          titlesAttr: document.querySelectorAll('[title]').length
        };
      })()`);
      assert.strictEqual(bootProbe.exists, true, `#134 Select button exists: ${JSON.stringify(bootProbe)}`);
      assert.strictEqual(bootProbe.label, 'Select', `#134 Select button label: ${JSON.stringify(bootProbe)}`);
      assert.ok(bootProbe.right > 0 && bootProbe.right <= 378, `#134 Select button fits inside 390px toolbar: ${JSON.stringify(bootProbe)}`);
      assert.strictEqual(bootProbe.barHidden, true, `#134 bulk bar hidden initially: ${JSON.stringify(bootProbe)}`);
      assert.strictEqual(bootProbe.scrollW, 390, `#134 0px horizontal overflow at boot`);
      assert.strictEqual(bootProbe.titlesAttr, 0, `#134 zero [title] attributes`);

      const select134 = `{
        const sheet = document.getElementById('phone-filters');
        if (!sheet.open) document.getElementById('phone-more').click();
        const button = sheet.querySelector('#btn-sess-select-toggle');
        if (!button?.offsetWidth) throw Error('#134 Select not reachable from Filters');
        button.scrollIntoView({block:'center', behavior:'instant'});
        button.click();
        if (sheet.open) throw Error('#134 Filters left open during selection');
      }`;
      // 2. Enter Select mode -> card .sess-right hidden, checkboxes shown, #sess-bulk-bar flush above dock.
      await evalJs(`(() => { ${select134} return true; })()`);
      await sleep(80);
      for (const theme of ['light', 'dark']) {
        await evalJs(`(() => { document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)}); return true; })()`);
        await sleep(60);
        const modeProbe = await evalJs(`(() => {
          const view = document.getElementById('view-sessions');
          const btn = document.getElementById('btn-sess-select-toggle');
          const bar = document.getElementById('sess-bulk-bar');
          const dock = document.getElementById('mobile-bottom-dock');
          const br = bar ? bar.getBoundingClientRect() : null;
          const dr = dock ? dock.getBoundingClientRect() : null;
          const c1 = document.querySelector(${JSON.stringify(cardSel(1))});
          const rightDisp = c1?.querySelector('.sess-right') ? getComputedStyle(c1.querySelector('.sess-right')).display : '';
          const chkRect = c1?.querySelector('[data-sess-select-check]')?.getBoundingClientRect() || null;
          return {
            isSelectMode: Boolean(view?.classList.contains('is-select-mode')),
            btnLabel: btn?.textContent?.replace(/\\s+/g, ' ').trim() || '',
            barHidden: Boolean(bar?.hidden),
            barBottom: br ? Math.round(br.bottom) : -1,
            dockTop: dr && !dr.height ? innerHeight : -1,
            rightDisp,
            chkW: chkRect ? Math.round(chkRect.width) : 0,
            scrollW: document.documentElement.scrollWidth
          };
        })()`);
        assert.strictEqual(modeProbe.isSelectMode, true, `#134 ${theme}: .is-select-mode active`);
        assert.strictEqual(modeProbe.btnLabel, 'Done', `#134 ${theme}: toggle label flips to Done`);
        assert.strictEqual(modeProbe.barHidden, false, `#134 ${theme}: bulk bar visible`);
        assert.ok(Math.abs(modeProbe.barBottom - modeProbe.dockTop) <= 2, `#134 ${theme}: bulk bar replaces the search toolbar at the bottom edge: ${JSON.stringify(modeProbe)}`);
        assert.strictEqual(modeProbe.rightDisp, 'none', `#134 ${theme}: card action buttons hidden in Select mode`);
        assert.ok(modeProbe.chkW >= 16, `#134 ${theme}: selection checkbox visible`);
        assert.strictEqual(modeProbe.scrollW, 390, `#134 ${theme}: 0px horizontal overflow in Select mode`);
      }
      await evalJs(`(() => { document.documentElement.setAttribute('data-theme', 'light'); return true; })()`);
      await sleep(60);

      // 3. Tapping a card selects it without opening chat; Select all skips collapsed Previous 7 days rows.
      assert.deepStrictEqual(await swipe(-85, 2), [false,false,0], '#134 swipe cannot open actions in Select mode');
      await evalJs(`(() => { document.querySelector(${JSON.stringify(`${cardSel(1)} .sess-title`)})?.click(); return true; })()`);
      await sleep(60);
      const tapOne = await evalJs(`({
        tab: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab,
        c1Selected: Boolean(document.querySelector(${JSON.stringify(cardSel(1))})?.classList.contains('is-selected')),
        countTxt: document.getElementById('sess-bulk-count')?.textContent?.trim() || ''
      })`);
      assert.deepStrictEqual(
        tapOne,
        { tab: 'sessions', c1Selected: true, countTxt: '1 selected' },
        `#134 card tap selects without opening chat: ${JSON.stringify(tapOne)}`
      );

      await evalJs(`(() => { document.getElementById('btn-sess-bulk-all')?.click(); return true; })()`);
      await sleep(60);
      const selAll = await evalJs(`({
        countTxt: document.getElementById('sess-bulk-count')?.textContent?.trim() || '',
        allBtnTxt: document.getElementById('btn-sess-bulk-all')?.textContent?.trim() || '',
        c6Selected: Boolean(document.querySelector(${JSON.stringify(cardSel(6))})?.classList.contains('is-selected')),
        c7Selected: Boolean(document.querySelector(${JSON.stringify(cardSel(7))})?.classList.contains('is-selected'))
      })`);
      assert.deepStrictEqual(
        selAll,
        { countTxt: '6 selected', allBtnTxt: 'Clear', c6Selected: false, c7Selected: false },
        `#134 Select all picks only the 6 visible rows and skips collapsed Previous 7 days: ${JSON.stringify(selAll)}`
      );

      if (process.env.THEO_PWA_SHOT_DIR) {
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        await evalJs(`(() => { document.querySelector('.view-container')?.scrollTo(0, 0); return true; })()`);
        await sleep(120);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'phone-sessions-select-mode.png'), Buffer.from(shot.data, 'base64'));
      }

      // Clear resets selection; expanding Previous 7 days lets us select closed card 6, and collapsing clears hidden selection.
      await evalJs(`(() => { document.getElementById('btn-sess-bulk-all')?.click(); return true; })()`);
      await sleep(60);
      const cleared = await evalJs(`({
        countTxt: document.getElementById('sess-bulk-count')?.textContent?.trim() || '',
        allBtnTxt: document.getElementById('btn-sess-bulk-all')?.textContent?.trim() || ''
      })`);
      assert.deepStrictEqual(cleared, { countTxt: 'Select sessions', allBtnTxt: 'Select all' }, '#134 Clear resets selection');
      await evalJs(`(() => { document.querySelector('#sessions-full-list [data-session-group="recent:week"] .session-group-toggle')?.click(); return true; })()`);
      await sleep(60);
      await evalJs(`(() => { document.querySelector(${JSON.stringify(cardSel(6))})?.click(); return true; })()`);
      await sleep(50);
      const c6Picked = await evalJs(`Boolean(document.querySelector(${JSON.stringify(cardSel(6))})?.classList.contains('is-selected'))`);
      assert.strictEqual(c6Picked, true, '#134 expanded closed row 6 can be selected');
      await evalJs(`(() => { document.querySelector('#sessions-full-list [data-session-group="recent:week"] .session-group-toggle')?.click(); return true; })()`);
      await sleep(60);
      const afterCollapsePrune = await evalJs(`document.getElementById('sess-bulk-count')?.textContent?.trim() || ''`);
      assert.strictEqual(afterCollapsePrune, 'Select sessions', '#134 collapsing Previous 7 days clears hidden selection from bulk count');

      // Tapping inline limit-resume pill in Select mode selects the card without emitting limitResumeNow.
      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        document.querySelector(${JSON.stringify(`${cardSel(8)} [data-limit-resume-now]`)})?.click();
        return true;
      })()`);
      await sleep(60);
      const afterPillTap = await evalJs(`({
        c8Selected: Boolean(document.querySelector(${JSON.stringify(cardSel(8))})?.classList.contains('is-selected')),
        sentLen: (window.__theoSentCmds134 || []).length
      })`);
      assert.deepStrictEqual(afterPillTap, { c8Selected: true, sentLen: 0 }, `#134 inline pill tap selects card without resuming: ${JSON.stringify(afterPillTap)}`);
      await evalJs(`(() => { document.querySelector(${JSON.stringify(cardSel(8))})?.click(); return true; })()`);
      await sleep(50);

      // 4. Bulk Mark Read on unread 1 and 2.
      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        document.querySelector(${JSON.stringify(cardSel(1))})?.click();
        document.querySelector(${JSON.stringify(cardSel(2))})?.click();
        document.getElementById('btn-sess-bulk-read')?.click();
        return true;
      })()`);
      await sleep(120);
      const afterRead = await evalJs(`({
        isSelectMode: Boolean(document.getElementById('view-sessions')?.classList.contains('is-select-mode')),
        barHidden: Boolean(document.getElementById('sess-bulk-bar')?.hidden),
        c1Unread: Boolean(document.querySelector(${JSON.stringify(`${cardSel(1)} .sess-status-dot.unread`)})),
        c2Unread: Boolean(document.querySelector(${JSON.stringify(`${cardSel(2)} .sess-status-dot.unread`)})),
        cmds: window.__theoSentCmds134.map((c) => ({ action: c.action, value: c.value, ids: c.ids }))
      })`);
      assert.strictEqual(afterRead.isSelectMode, false, '#134 Mark Read exits Select mode');
      assert.strictEqual(afterRead.barHidden, true, '#134 bulk bar hides after Mark Read');
      assert.strictEqual(afterRead.c1Unread || afterRead.c2Unread, false, `#134 unread dots cleared: ${JSON.stringify(afterRead)}`);
      assert.strictEqual(afterRead.cmds.length, 1, `#134 ONE batched unread command emitted: ${JSON.stringify(afterRead.cmds)}`);
      assert.deepStrictEqual(afterRead.cmds[0], { action: 'unread', value: false, ids: [id(1), id(2)] }, '#134 Mark Read command ids match');

      // 5. Bulk Close Tab on 3 and 4.
      await evalJs(`(() => {
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(3))})?.click();
        document.querySelector(${JSON.stringify(cardSel(4))})?.click();
        document.getElementById('btn-sess-bulk-close')?.click();
        return true;
      })()`);
      await sleep(120);
      const afterClose = await evalJs(`({
        isSelectMode: Boolean(document.getElementById('view-sessions')?.classList.contains('is-select-mode')),
        tabs: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').openEditorTabs || [],
        c3Open: document.querySelector(${JSON.stringify(cardSel(3))})?.dataset.openTab === '1',
        c4Open: document.querySelector(${JSON.stringify(cardSel(4))})?.dataset.openTab === '1'
      })`);
      assert.strictEqual(afterClose.isSelectMode, false, '#134 Close Tab exits Select mode');
      assert.strictEqual(afterClose.c3Open || afterClose.c4Open, false, `#134 3 and 4 closed in one pass: ${JSON.stringify(afterClose)}`);
      assert.ok(!afterClose.tabs.includes(id(3)) && !afterClose.tabs.includes(id(4)), `#134 3 and 4 removed from openEditorTabs: ${JSON.stringify(afterClose.tabs)}`);

      // A rejection and a bridge queue receipt both leave the row in place.
      for (const bulk of [false, true]) {
        for (const reply of [{ ok: false }, { ok: true, mode: 'local', out: { ok: true, queued: true } }]) {
          const result = await evalJs(`(async () => {
            const previous = window.__THEO_TEST_QUARANTINE_RES;
            window.__THEO_TEST_QUARANTINE_RES = ${JSON.stringify(reply)};
            window.__theoLastQuarantinedCmd = null;
            try {
              const card = () => document.querySelector(${JSON.stringify(cardSel(1))});
              const menu = document.getElementById('ide-context-menu');
              if (${bulk}) {
                ${select134}
                card().click();
                document.getElementById('btn-sess-bulk-group').click();
                menu.querySelector('[data-bulk-group-pick="grp134b"]').click();
              } else {
                card().querySelector('[data-sess-ctx-menu]').click();
                menu.querySelector('[data-menu-page="organize"]').click();
                menu.querySelector('[data-menu-page="groups"]').click();
                menu.querySelector('[data-target-group="grp134b"]').click();
              }
              await new Promise(done => setTimeout(done, 120));
              return [window.__theoLastQuarantinedCmd?.action, window.__theoTestWs.getState().rows.find(r => r.id === ${JSON.stringify(id(1))}).group || ''];
            } finally { window.__THEO_TEST_QUARANTINE_RES = previous; }
          })()`);
          assert.deepStrictEqual(result, ['groupAdd', ''], '#134 only a confirmed move changes the group');
        }
      }

      // 6. Bulk Group: move 1 and 2 into grp134b via phone sheet, then move 5 to Ungrouped, then + New Group.
      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(1))})?.click();
        document.querySelector(${JSON.stringify(cardSel(2))})?.click();
        document.getElementById('btn-sess-bulk-group')?.click();
        return true;
      })()`);
      await sleep(100);
      const grpSheetProbe = await evalJs(`(() => {
        const menu = document.getElementById('ide-context-menu');
        const backdrop = document.getElementById('ide-context-sheet-backdrop');
        return {
          hidden: Boolean(menu?.hidden),
          isPhoneSheet: Boolean(menu?.classList.contains('is-phone-sheet')),
          backdropHidden: Boolean(backdrop?.hidden),
          title: menu?.querySelector('.ctx-sheet-title')?.textContent?.trim() || '',
          hasB: Boolean(menu?.querySelector('[data-bulk-group-pick="grp134b"]')),
          hasNew: Boolean(menu?.querySelector('[data-bulk-group-pick="__new__"]'))
        };
      })()`);
      assert.deepStrictEqual(
        grpSheetProbe,
        { hidden: false, isPhoneSheet: true, backdropHidden: false, title: 'Move 2 sessions to group', hasB: true, hasNew: true },
        `#134 bulk Group opens phone sheet picker: ${JSON.stringify(grpSheetProbe)}`
      );
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-bulk-group-pick="grp134b"]')?.click(); return true; })()`);
      await sleep(120);
      const afterGroupAdd = await evalJs(`({
        menuHidden: Boolean(document.getElementById('ide-context-menu')?.hidden),
        backdropHidden: Boolean(document.getElementById('ide-context-sheet-backdrop')?.hidden),
        isSelectMode: Boolean(document.getElementById('view-sessions')?.classList.contains('is-select-mode')),
        inGrpB: [...document.querySelectorAll('#sessions-full-list [data-session-group="grp134b"] .session-card')].map((c) => Number(c.dataset.sessionId.slice(-2))).sort((a, b) => a - b),
        cmds: window.__theoSentCmds134.map((c) => ({ action: c.action, group: c.group, ids: c.ids }))
      })`);
      assert.deepStrictEqual(
        afterGroupAdd,
        { menuHidden: true, backdropHidden: true, isSelectMode: false, inGrpB: [1, 2], cmds: [{ action: 'groupAdd', group: 'grp134b', ids: [id(1), id(2)] }] },
        `#134 bulk Group moved 1 and 2 with ONE groupAdd command: ${JSON.stringify(afterGroupAdd)}`
      );

      // Verify editor-tabs overflow popover stays floating (resetIdeContextMenuSurface worked).
      // Resume an existing conversation, then widen to reveal the tab strip.
      await evalJs(`(() => {
        const title = document.querySelector(${JSON.stringify(cardSel(3))} + ' .sess-title');
        if (!title?.offsetWidth) throw Error('Missing conversation');
        title.scrollIntoView({block:'center', behavior:'instant'});
        title.click();
      })()`);
      await sleep(200);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 2, mobile: true }, sessionId);
      await sleep(300);
      await evalJs(`(() => {
        const button = document.getElementById('btn-editor-tabs-overflow');
        if (!button?.offsetWidth) throw Error('Tab overflow unavailable');
        button.click();
      })()`);
      await sleep(80);
      const overflowPopover = await evalJs(`(() => {
        const menu = document.getElementById('ide-context-menu');
        return {
          hidden: Boolean(menu?.hidden),
          isPhoneSheet: Boolean(menu?.classList.contains('is-phone-sheet')),
          backdropHidden: Boolean(document.getElementById('ide-context-sheet-backdrop')?.hidden)
        };
      })()`);
      assert.deepStrictEqual(
        overflowPopover,
        { hidden: false, isPhoneSheet: false, backdropHidden: true },
        `#134 tab overflow remains a normal popover after bulk Group sheet: ${JSON.stringify(overflowPopover)}`
      );
      await evalJs('document.body.click()');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await sleep(160);
      await evalJs('document.querySelector("#view-chat.active [data-phone-back]").click()');
      await sleep(360);

      // Test Ungrouped and + New Group picks.
      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(5))})?.click();
        document.getElementById('btn-sess-bulk-group')?.click();
        return true;
      })()`);
      await sleep(80);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-bulk-group-pick="__ungrouped__"]')?.click(); return true; })()`);
      await sleep(100);
      const ungroupedCmd = await evalJs(`window.__theoSentCmds134.map((c) => ({ action: c.action, ids: c.ids }))`);
      assert.deepStrictEqual(ungroupedCmd, [{ action: 'groupRemove', ids: [id(5)] }], '#134 bulk Ungrouped sends groupRemove');

      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        window.prompt = () => 'Sprint Cleanup';
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(2))})?.click();
        document.getElementById('btn-sess-bulk-group')?.click();
        return true;
      })()`);
      await sleep(80);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-bulk-group-pick="__new__"]')?.click(); return true; })()`);
      await sleep(100);
      const newGrpCmd = await evalJs(`window.__theoSentCmds134.map((c) => ({ action: c.action, name: c.name, ids: c.ids }))`);
      assert.deepStrictEqual(newGrpCmd, [{ action: 'groupCreate', name: 'Sprint Cleanup', ids: [id(2)] }], '#134 bulk + New Group sends groupCreate');

      // Multi-PC bulk Group (1 on pc134-theo + 8 on pc134-desk) sends one command per PC.
      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(1))})?.click();
        document.querySelector(${JSON.stringify(cardSel(8))})?.click();
        document.getElementById('btn-sess-bulk-group')?.click();
        return true;
      })()`);
      await sleep(80);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-bulk-group-pick="grp134b"]')?.click(); return true; })()`);
      await sleep(120);
      const multiPcGrpCmds = await evalJs(`window.__theoSentCmds134.map((c) => ({ action: c.action, targetDeviceId: c.targetDeviceId, ids: c.ids }))`);
      assert.deepStrictEqual(
        multiPcGrpCmds,
        [
          { action: 'groupAdd', targetDeviceId: 'pc134-theo', ids: [id(1)] },
          { action: 'groupAdd', targetDeviceId: 'pc134-desk', ids: [id(8)] }
        ],
        `#134 multi-PC bulk groupAdd dispatches per host: ${JSON.stringify(multiPcGrpCmds)}`
      );

      assert.strictEqual(await evalJs(`document.getElementById('btn-sess-bulk-archive').textContent.trim()`), 'Move to history');
      assert.strictEqual(await evalJs(`document.querySelector('#history-phone [data-history-toggle]').textContent.trim()`), 'History');
      // 7. Multi-PC Bulk Archive (1 on pc134-theo + 8 on pc134-desk), then switch to Archived and bulk Restore!
      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(1))})?.click();
        document.querySelector(${JSON.stringify(cardSel(8))})?.click();
        document.getElementById('btn-sess-bulk-archive')?.click();
        return true;
      })()`);
      await sleep(120);
      const afterArchive = await evalJs(`({
        isSelectMode: Boolean(document.getElementById('view-sessions')?.classList.contains('is-select-mode')),
        c1Gone: !document.querySelector(${JSON.stringify(cardSel(1))}),
        c8Gone: !document.querySelector(${JSON.stringify(cardSel(8))}),
        cmds: window.__theoSentCmds134.map((c) => ({ action: c.action, value: c.value, targetDeviceId: c.targetDeviceId, ids: c.ids }))
      })`);
      assert.deepStrictEqual(
        afterArchive,
        {
          isSelectMode: false,
          c1Gone: true,
          c8Gone: true,
          cmds: [
            { action: 'archive', value: true, targetDeviceId: 'pc134-theo', ids: [id(1)] },
            { action: 'archive', value: true, targetDeviceId: 'pc134-desk', ids: [id(8)] }
          ]
        },
        `#134 multi-PC bulk Archive dispatches per host: ${JSON.stringify(afterArchive)}`
      );

      await evalJs(`(() => {
        window.__theoSentCmds134 = [];
        document.getElementById('phone-more').click();
        document.querySelector('#phone-filters[open] #history-phone [data-history-toggle]').click();
        return true;
      })()`);
      await sleep(100);
      await evalJs(`(() => {
        ${select134}
        document.querySelector(${JSON.stringify(cardSel(1))})?.click();
        document.querySelector(${JSON.stringify(cardSel(8))})?.click();
        return true;
      })()`);
      await sleep(80);
      const restoreLabel = await evalJs(`document.getElementById('btn-sess-bulk-archive')?.textContent?.trim() || ''`);
      assert.strictEqual(restoreLabel, 'Move to recent', `#134 History offers Move to recent`);
      await evalJs(`(() => { document.getElementById('btn-sess-bulk-archive')?.click(); return true; })()`);
      await sleep(120);
      const restoreCmd = await evalJs(`window.__theoSentCmds134.map((c) => ({ action: c.action, value: c.value, targetDeviceId: c.targetDeviceId, ids: c.ids }))`);
      assert.deepStrictEqual(
        restoreCmd,
        [
          { action: 'archive', value: false, targetDeviceId: 'pc134-theo', ids: [id(1)] },
          { action: 'archive', value: false, targetDeviceId: 'pc134-desk', ids: [id(8)] }
        ],
        '#134 multi-PC bulk Restore sends archive=false per host'
      );

      // 8. Escape exits Select mode, and switching tabs exits Select mode.
      await evalJs(`(() => {
        document.getElementById('phone-clear').click();
        ${select134}
        return true;
      })()`);
      await sleep(80);
      await evalJs(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
      await sleep(80);
      const afterEsc = await evalJs(`({
        isSelectMode: Boolean(document.getElementById('view-sessions')?.classList.contains('is-select-mode')),
        barHidden: Boolean(document.getElementById('sess-bulk-bar')?.hidden)
      })`);
      assert.deepStrictEqual(afterEsc, { isSelectMode: false, barHidden: true }, '#134 Escape exits Select mode');

      await evalJs(`(() => {
        ${select134}
        document.querySelector('.mobile-topbar .phone-menu-trigger').click();
        document.querySelector('#phone-menu[open] [data-phone-go="pulse"]').click();
        return true;
      })()`);
      await sleep(100);
      assert.ok(await evalJs('!!document.querySelector("#view-pulse.active")'), '#134 Accounts opened');
      const afterTab = await evalJs(`({
        isSelectMode: Boolean(document.getElementById('view-sessions')?.classList.contains('is-select-mode')),
        barHidden: Boolean(document.getElementById('sess-bulk-bar')?.hidden)
      })`);
      assert.deepStrictEqual(afterTab, { isSelectMode: false, barHidden: true }, '#134 switching tabs exits Select mode and hides bulk bar');

      // 9. Landscape phone (844x390): bulk bar stays inside viewport with 0px overflow.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true }, sessionId);
      await evalJs(`(() => {
        document.querySelector('.mobile-topbar [data-phone-back]').click();
      })()`);
      await sleep(280);
      await evalJs(`(() => {
        ${select134}
        return true;
      })()`);
      await sleep(100);
      const landProbe = await evalJs(`(() => {
        const bar = document.getElementById('sess-bulk-bar');
        const br = bar ? bar.getBoundingClientRect() : null;
        return {
          barHidden: Boolean(bar?.hidden),
          barTop: br ? Math.round(br.top) : -1,
          barBottom: br ? Math.round(br.bottom) : -1,
          scrollW: document.documentElement.scrollWidth
        };
      })()`);
      assert.ok(!landProbe.barHidden && landProbe.barTop >= 0 && landProbe.barBottom <= 390 && landProbe.scrollW === 844, `#134 landscape 844x390 bulk bar fits: ${JSON.stringify(landProbe)}`);

      // 10. Narrow <360px phone (320x568): toolbar, bulk bar, and Group sheet stay inside 320px without overlap/overflow.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 2, mobile: true }, sessionId);
      await evalJs(`(() => {
        document.querySelector(${JSON.stringify(cardSel(1))})?.click();
        document.getElementById('btn-sess-bulk-group')?.click();
        return true;
      })()`);
      await sleep(100);
      const narrowProbe = await evalJs(`(() => {
        const bar = document.getElementById('sess-bulk-bar');
        const menu = document.getElementById('ide-context-menu');
        const br = bar ? bar.getBoundingClientRect() : null;
        const mr = menu ? menu.getBoundingClientRect() : null;
        return {
          barHidden: Boolean(bar?.hidden),
          barRight: br ? Math.round(br.right) : 999,
          menuHidden: Boolean(menu?.hidden),
          isPhoneSheet: Boolean(menu?.classList.contains('is-phone-sheet')),
          menuTop: mr ? Math.round(mr.top) : -1,
          menuBottom: mr ? Math.round(mr.bottom) : -1,
          scrollW: document.documentElement.scrollWidth
        };
      })()`);
      assert.ok(
        !narrowProbe.barHidden &&
          narrowProbe.barRight <= 320 &&
          !narrowProbe.menuHidden &&
          narrowProbe.isPhoneSheet &&
          narrowProbe.menuTop >= 0 &&
          narrowProbe.menuBottom <= 568 &&
          narrowProbe.scrollW === 320,
        `#134 narrow 320x568 bulk bar and group sheet fit: ${JSON.stringify(narrowProbe)}`
      );
      await evalJs(`(() => { document.getElementById('ide-context-sheet-backdrop')?.click(); return true; })()`);

      console.log('[PASS] Adversarial #134: phone Select mode toolbar toggle and bottom bulk-action bar support Mark Read, Close Tab, Group sheet, and Archive/Restore across multiple hosts with Select all/Clear, collapse-prune, pill-tap guard, Escape and tab-switch exit, and 0px overflow across 390x844, 844x390, and 320x568');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThreadHandler;
      await evalJs(`(() => {
        if (window.__theoOrigPrompt134) window.prompt = window.__theoOrigPrompt134;
        window.__theoOrigPrompt134 = null;
        window.__theoSentCmds134 = null;
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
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
