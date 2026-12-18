'use strict';

// Adversarial #132: Optional `By headroom` sort toggle in `ACCOUNT & USAGE` (desktop sidebar + Pulse) orders
// signed-in accounts per provider by remaining quota headroom while keeping manual drag / Alt+Arrow order
// as the default and preserving saved `accountOrder` (owner 2026-12-13: Build #2).
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now = Date.now();
    const DEV = 'pc132';

    const AGY_EXHAUSTED = 'antigravity:exhausted132@example.com';
    const AGY_ACTIVE = 'antigravity:active132@example.com';
    const AGY_UNPROBED = 'antigravity:unprobed132@example.com';
    const AGY_TIE_A = 'antigravity:tiea132@example.com';
    const AGY_TIE_B = 'antigravity:tieb132@example.com';
    const AGY_EXPIRED = 'antigravity:expired132@example.com';
    const CLAUDE_ACTIVE = 'claude:active132@example.com';
    const CLAUDE_STANDBY = 'claude:standby132@example.com';
    const CODEX_ONLY = 'codex:only132@example.com';

    const mkLimits = (sPct, wPct, extra = {}) => [
      { key: 'session', label: 'Session (5hr)', pct: sPct, reset: extra.sReset ?? (now + 4 * 3600 * 1000), known: extra.known ?? true, ...(extra.sExpired ? { expired: true } : {}) },
      { key: 'weekly', label: 'Weekly (7 day)', pct: wPct, reset: extra.wReset ?? (now + 5 * 86400 * 1000), known: extra.known ?? true }
    ];
    const agyLimits = (sPct, wPct, tpPct = 95, extra = {}) => [
      ...mkLimits(sPct, wPct, extra),
      { key: 'claude_gpt', label: 'Claude & GPT (5hr)', pct: tpPct, reset: now + 3 * 3600 * 1000, known: true }
    ];

    const manualOrder = [
      AGY_EXHAUSTED,
      AGY_ACTIVE,
      AGY_UNPROBED,
      AGY_TIE_A,
      AGY_TIE_B,
      AGY_EXPIRED,
      CLAUDE_ACTIVE,
      CLAUDE_STANDBY,
      CODEX_ONLY
    ];

    const makeState = (multiMode = true) => {
      const agyAccounts = multiMode
        ? [
            { id: AGY_EXHAUSTED, active: false, signedIn: true, account: { email: 'exhausted132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(100, 40, 5) } },
            { id: AGY_ACTIVE, active: true, signedIn: true, account: { email: 'active132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(82, 34, 98) } },
            { id: AGY_UNPROBED, active: false, signedIn: true, account: { email: 'unprobed132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(0, 0, 10, { known: false }) } },
            { id: AGY_TIE_A, active: false, signedIn: true, account: { email: 'tiea132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(35, 20, 99) } },
            { id: AGY_TIE_B, active: false, signedIn: true, account: { email: 'tieb132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(35, 20, 1) } },
            { id: AGY_EXPIRED, active: false, signedIn: true, account: { email: 'expired132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(92, 10, 90, { sReset: now - 60000 }) } }
          ]
        : [
            { id: AGY_ACTIVE, active: true, signedIn: true, account: { email: 'active132@example.com', plan: 'Google AI Ultra' }, usage: { limits: agyLimits(20, 10, 15) } }
          ];
      const claudeAccounts = multiMode
        ? [
            { id: CLAUDE_ACTIVE, active: true, signedIn: true, account: { email: 'c-active132@example.com', plan: 'Claude Max' }, usage: { limits: mkLimits(70, 20) } },
            { id: CLAUDE_STANDBY, active: false, signedIn: true, account: { email: 'c-standby132@example.com', plan: 'Claude Max' }, usage: { limits: mkLimits(12, 10) } }
          ]
        : [
            { id: CLAUDE_ACTIVE, active: true, signedIn: true, account: { email: 'c-active132@example.com', plan: 'Claude Max' }, usage: { limits: mkLimits(25, 10) } }
          ];
      return {
        ok: true,
        seq: 13200,
        generatedAt: now,
        device: { id: DEV, name: 'Host132', role: 'host', hostPower: { onBattery: false, quietHost: false } },
        devices: [{ id: DEV, name: 'Host132', online: true, local: true, sessionCount: 1, lastSeen: now, hostPower: { onBattery: false, quietHost: false } }],
        groups: [],
        workspaces: [{ id: 'w132', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV, branch: 'main', dirtyCount: 0 }],
        rows: [
          {
            id: 's132-1',
            title: 'Headroom sort verification session',
            provider: 'antigravity',
            folder: 'theo',
            model: 'Gemini 4 Carbon (High)',
            status: 'idle',
            dot: 'open',
            open: true,
            at: now - 30000,
            updatedAt: now - 30000,
            lastWorkedAt: now - 30000,
            deviceId: DEV,
            deviceName: 'Host132'
          }
        ],
        approvals: [],
        topSessions: [],
        accountOrder: multiMode ? [...manualOrder] : [AGY_ACTIVE, CLAUDE_ACTIVE, CODEX_ONLY],
        providers: {
          antigravity: {
            signedIn: true,
            active: true,
            account: { email: 'active132@example.com', plan: 'Google AI Ultra' },
            accounts: agyAccounts,
            models: ['Gemini 4 Carbon (High)']
          },
          claude: {
            signedIn: true,
            active: true,
            account: { email: 'c-active132@example.com', plan: 'Claude Max' },
            accounts: claudeAccounts
          },
          codex: {
            signedIn: true,
            active: true,
            account: { email: 'codex132@example.com', plan: 'ChatGPT Plus' },
            accounts: [
              { id: CODEX_ONLY, active: true, signedIn: true, account: { email: 'codex132@example.com', plan: 'ChatGPT Plus' }, usage: { limits: mkLimits(50, 15) } }
            ]
          }
        }
      };
    };

    const waitCond = async (expr, label, maxMs = 8000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < maxMs) {
        if (await evalJs(expr).catch(() => false)) return;
        await sleep(80);
      }
      throw new Error(`Timed out waiting for: ${label}`);
    };

    const boot = async (stateObj, prefsPatch = {}, deleteKeys = []) => {
      srv.mockStatePayload = stateObj;
      srv.mockThreadHandler = (id) => ({
        ok: true,
        thread: {
          id,
          title: 'Headroom sort check',
          provider: 'antigravity',
          messages: [{ role: 'user', text: 'Check headroom toggle', createdAt: new Date(now - 20000).toISOString() }]
        }
      });
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
      await evalJs(`((snapJson, patchJson, delJson) => {
        const snap = JSON.parse(snapJson);
        const patch = JSON.parse(patchJson);
        const delKeys = JSON.parse(delJson);
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        Object.assign(prefs, {
          theme: 'dark',
          themeUserSet: true,
          palette: 'graphite',
          activeTab: 'chat',
          desktopWorkbenchBootV92: true,
          sidebarCollapsed: false,
          sidebarWidth: 0,
          selectedThreadId: 's132-1',
          openEditorTabs: ['s132-1'],
          hideThirdPartyQuota: false,
          sideAcctExpanded: {},
          sideSectionsClosed: {},
          customBridgeUrl: location.origin
        }, patch);
        for (const k of delKeys) delete prefs[k];
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        window.__THEO_TEST_QUARANTINE_RES = { ok: true, started: true };
        window.__theoLastQuarantinedCmd = null;
        location.reload();
        return true;
      })(${JSON.stringify(JSON.stringify(stateObj))}, ${JSON.stringify(JSON.stringify(prefsPatch))}, ${JSON.stringify(JSON.stringify(deleteKeys))})`);
      await waitCond(`document.readyState === 'complete' && Boolean(document.getElementById('ide-acct-sort-btn')) && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length >= 3`, 'app boot with accounts');
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__THEO_TEST_QUARANTINE_RES = { ok: true, started: true };
        window.__theoLastQuarantinedCmd = null;
        return true;
      })()`);
    };

    try {
      // 1. Single-account-per-provider hides the headroom toggle when off.
      await boot(makeState(false), { accountSortByHeadroom: false, accountOrder: [AGY_ACTIVE, CLAUDE_ACTIVE, CODEX_ONLY] });
      const singleHidden = await evalJs(`(() => ({
        sideHidden: Boolean(document.getElementById('ide-acct-sort-btn')?.hidden),
        pulseHidden: Boolean(document.getElementById('btn-toggle-acct-sort')?.hidden)
      }))()`);
      assert.deepStrictEqual(singleHidden, { sideHidden: true, pulseHidden: true }, '#132 single-account-per-provider must hide headroom sort buttons');

      // 2. Multi-account fixture without accountSortByHeadroom (upgrade path): manual order is default, toggle is visible and off, 5-button header at 300px fits cleanly.
      await boot(makeState(true), { accountOrder: [...manualOrder] }, ['accountSortByHeadroom']);
      const initCheck = await evalJs(`(() => {
        const btn = document.getElementById('ide-acct-sort-btn');
        const hdr = document.querySelector('#ide-sec-accounts > .ide-side-summary');
        const side = document.getElementById('ide-explorer-sidebar');
        const label = hdr?.querySelector('.ide-side-summary-left > span:not(.ide-chevron):not(.ide-side-count)');
        const right = hdr?.querySelector('.ide-side-summary-right');
        const visibleCtrls = Array.from(right?.children || []).filter((el) => el.getClientRects().length > 0).map((el) => el.id);
        const ids = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId);
        const draggables = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).every((c) => c.getAttribute('draggable') === 'true');
        return {
          hidden: Boolean(btn?.hidden),
          pressed: btn?.getAttribute('aria-pressed'),
          ids,
          draggables,
          visibleCtrls,
          hdrHeight: Math.round(hdr.getBoundingClientRect().height),
          labelLines: Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight || '16')),
          labelClipped: label.scrollWidth > label.clientWidth,
          rowOverflow: hdr.scrollWidth > hdr.clientWidth,
          rightEdge: Math.round(right.getBoundingClientRect().right),
          sideRight: Math.round(side.getBoundingClientRect().right)
        };
      })()`);
      assert.strictEqual(initCheck.hidden, false, '#132 sidebar sort button must be visible when a provider has 2+ accounts');
      assert.strictEqual(initCheck.pressed, 'false', '#132 default sort state must be off (manual)');
      assert.deepStrictEqual(initCheck.ids, manualOrder, '#132 default account order must stay manual');
      assert.strictEqual(initCheck.draggables, true, '#132 manual mode keeps draggable=true');
      assert.deepStrictEqual(
        initCheck.visibleCtrls,
        ['ide-acct-add-btn', 'ide-acct-order-btn', 'acct-options-btn'],
        '#132 primary header controls should fit in 300px sidebar'
      );
      assert.strictEqual(initCheck.hdrHeight, 28, `#132 account header height must remain 28px (got ${initCheck.hdrHeight})`);
      assert.strictEqual(initCheck.labelLines, 1, '#132 header label must remain 1 line');
      assert.strictEqual(initCheck.labelClipped, false, '#132 header label must not clip with options');
      assert.strictEqual(initCheck.rowOverflow, false, '#132 header row must not overflow horizontally');
      assert.ok(initCheck.rightEdge <= initCheck.sideRight - 8, `#132 header actions must fit inside 300px sidebar (${initCheck.rightEdge} > ${initCheck.sideRight - 8})`);

      const options = await evalJs(`(() => {
        const button = document.getElementById('acct-options-btn');
        button.click();
        const actions = Array.from(document.querySelectorAll('#acct-options button')).filter(b => b.offsetWidth);
        const aligned = actions.every(b => {
          const icon = b.querySelector('svg')?.getBoundingClientRect();
          const box = b.getBoundingClientRect();
          return icon && Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2) < 1 && b.scrollWidth <= b.clientWidth;
        });
        button.click();
        return { ids: actions.map(b => b.id), aligned };
      })()`);
      assert.ok(options.aligned, '#132 account option icons must center alongside their labels without overflow');
      assert.deepStrictEqual(options.ids, ['ide-acct-details-btn', 'ide-acct-sort-btn', 'ide-toggle-3p-pill', 'ide-quiet-host-btn']);
      // 2b. Minimum-width narrow sidebar (240px / html.sidebar-narrow) with primary header controls visible.
      const narrowCheck = await evalJs(`(() => {
        document.documentElement.style.setProperty('--ide-sidebar-w', '240px');
        document.documentElement.classList.add('sidebar-narrow');
        const hdr = document.querySelector('#ide-sec-accounts > .ide-side-summary');
        const side = document.getElementById('ide-explorer-sidebar');
        const label = hdr?.querySelector('.ide-side-summary-left > span:not(.ide-chevron):not(.ide-side-count)');
        const right = hdr?.querySelector('.ide-side-summary-right');
        return {
          hdrHeight: Math.round(hdr.getBoundingClientRect().height),
          labelLines: Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight || '16')),
          labelClipped: label.scrollWidth > label.clientWidth,
          rowOverflow: hdr.scrollWidth > hdr.clientWidth,
          rightEdge: Math.round(right.getBoundingClientRect().right),
          sideRight: Math.round(side.getBoundingClientRect().right)
        };
      })()`);
      await evalJs(`(() => { document.documentElement.style.removeProperty('--ide-sidebar-w'); document.documentElement.classList.remove('sidebar-narrow'); return true; })()`);
      assert.strictEqual(narrowCheck.hdrHeight, 28, `#132 240px narrow header height must stay 28px (got ${narrowCheck.hdrHeight})`);
      assert.strictEqual(narrowCheck.labelLines, 1, '#132 240px narrow header label must stay 1 line');
      assert.strictEqual(narrowCheck.rowOverflow, false, '#132 240px narrow header row must not overflow');
      assert.ok(narrowCheck.rightEdge <= narrowCheck.sideRight - 8, `#132 240px narrow header actions must fit inside sidebar (${narrowCheck.rightEdge} > ${narrowCheck.sideRight - 8})`);

      // Also check 240px narrow header when 3P pill is hidden (common case): label must not clip at all.
      const narrowNo3pCheck = await evalJs(`(() => {
        document.documentElement.style.setProperty('--ide-sidebar-w', '240px');
        document.documentElement.classList.add('sidebar-narrow');
        const pill3p = document.getElementById('ide-toggle-3p-pill');
        const wasHidden = pill3p ? pill3p.hidden : true;
        if (pill3p) pill3p.hidden = true;
        const hdr = document.querySelector('#ide-sec-accounts > .ide-side-summary');
        const label = hdr?.querySelector('.ide-side-summary-left > span:not(.ide-chevron):not(.ide-side-count)');
        const res = { labelClipped: label.scrollWidth > label.clientWidth, rowOverflow: hdr.scrollWidth > hdr.clientWidth };
        if (pill3p) pill3p.hidden = wasHidden;
        document.documentElement.style.removeProperty('--ide-sidebar-w');
        document.documentElement.classList.remove('sidebar-narrow');
        return res;
      })()`);
      assert.deepStrictEqual(narrowNo3pCheck, { labelClipped: false, rowOverflow: false }, '#132 240px narrow header without 3P pill must not clip label');

      // 3. Click #ide-acct-sort-btn: per-provider headroom order applied; a passed reset needs a new reading,
      //    3P bars ignored, ties keep manual order, unprobed before exhausted 100%.
      const expectedHeadroomOrder = [
        AGY_TIE_A,     // 35%/20% -> 65% headroom (tie-1)
        AGY_TIE_B,     // 35%/20% -> 65% headroom (tie-2, preserves manual order)
        AGY_ACTIVE,    // 82%/34% -> 18% headroom (98% 3P ignored)
        AGY_UNPROBED,  // known:false -> bucket 1
        AGY_EXPIRED,   // also unknown, after unprobed in manual order
        AGY_EXHAUSTED, // 100%/40% -> 0% headroom -> bucket 2
        CLAUDE_STANDBY,// 12%/10% -> 88% headroom
        CLAUDE_ACTIVE, // 70%/20% -> 30% headroom
        CODEX_ONLY
      ];

      await evalJs(`(() => { document.getElementById('ide-acct-sort-btn')?.click(); return true; })()`);
      await waitCond(`document.getElementById('ide-acct-sort-btn')?.getAttribute('aria-pressed') === 'true'`, 'headroom sort enabled');

      const sortedSide = await evalJs(`(() => {
        const cards = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card'));
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        return {
          ids: cards.map((c) => c.dataset.quotaCardId),
          anyDraggable: cards.some((c) => c.hasAttribute('draggable')),
          prefFlag: prefs.accountSortByHeadroom,
          savedOrder: prefs.accountOrder
        };
      })()`);
      assert.deepStrictEqual(sortedSide.ids, expectedHeadroomOrder, '#132 clicking By headroom must sort per provider by remaining headroom');
      assert.strictEqual(sortedSide.anyDraggable, false, '#132 draggable must be omitted while headroom sort is active');
      assert.strictEqual(sortedSide.prefFlag, true, '#132 accountSortByHeadroom must persist in prefs');
      assert.deepStrictEqual(sortedSide.savedOrder, manualOrder, '#132 enabling headroom sort must preserve saved manual accountOrder');

      // 4. Alt+ArrowDown and reorderPulseQuotaCard must be no-ops while headroom sort is on; context menu shows Sorted by Headroom instead of Move Up/Down.
      const guardProbe = await evalJs(`(async () => {
        if (typeof window.__theoTestWs?.reorderPulseQuotaCard !== 'function') {
          return { missingHelper: true };
        }
        const card = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id]');
        const toggle = card?.querySelector('[data-side-acct-toggle]');
        toggle?.focus();
        toggle?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 30));
        await window.__theoTestWs.reorderPulseQuotaCard(${JSON.stringify(AGY_EXPIRED)}, { direction: 'down', provider: 'antigravity' });
        toggle?.blur();
        const idsAfter = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId);
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        card?.querySelector('[data-acct-ctx-menu]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const menu = document.getElementById('ide-context-menu');
        return {
          missingHelper: false,
          idsAfter,
          savedOrder: prefs.accountOrder,
          cmd: window.__theoLastQuarantinedCmd,
          hasMoveBtn: Boolean(menu?.querySelector('[data-account-move]')),
          hasSortItem: Boolean(menu?.querySelector('[data-toggle-acct-sort]')),
          sortItemText: (menu?.querySelector('[data-toggle-acct-sort]')?.textContent || '').replace(/\\s+/g, ' ').trim()
        };
      })()`);
      assert.strictEqual(guardProbe.missingHelper, false, '#132 window.__theoTestWs.reorderPulseQuotaCard must exist');
      assert.deepStrictEqual(guardProbe.idsAfter, expectedHeadroomOrder, '#132 Alt+ArrowDown/reorder must not mutate order while headroom sort is on');
      assert.deepStrictEqual(guardProbe.savedOrder, manualOrder, '#132 saved accountOrder must stay intact');
      assert.strictEqual(guardProbe.cmd, null, '#132 blocked reorder must not dispatch accountReorder');
      assert.strictEqual(guardProbe.hasMoveBtn, false, '#132 context menu must omit Move Up/Down while headroom sort is active');
      assert.strictEqual(guardProbe.hasSortItem, true, '#132 context menu must offer Sorted by Headroom toggle when active');

      // 5. Hovering a sidebar card while headroom sort is active shifts height by 0px AND freezes order across telemetry updates until pointer leaves.
      //    Also verify clicking an account row toggle (mouse focus without :focus-visible) does NOT keep the order stuck frozen once pointer leaves.
      await evalJs(`window.__theoTestWs.closeFloatingUiMenus?.()`);
      // A synthetic .click() preserves keyboard modality. Exercise real mouse focus and pointer leave.
      const mouseToggle = async () => {
        const point = await evalJs(`(() => {
          const btn = document.querySelector('#ide-sidebar-accounts .is-expanded [data-side-acct-toggle]') ||
            document.querySelector('#ide-sidebar-accounts [data-side-acct-toggle]');
          btn.scrollIntoView({ block: 'nearest' });
          const rect = btn.getBoundingClientRect();
          return { x: rect.left + 18, y: rect.top + rect.height / 2 };
        })()`);
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
          await cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 }, sessionId);
        }
      };
      await mouseToggle();
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-accounts .ide-acct-card.is-expanded'))`, 'clicked sidebar card expanded');
      await mouseToggle();
      await waitCond(`!document.querySelector('#ide-sidebar-accounts .ide-acct-card.is-expanded')`, 'collapsed clicked sidebar card without blur');
      const cardRectRest = await evalJs(`(() => {
        const c = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id]');
        const b = c.getBoundingClientRect();
        return { h: Math.round(b.height * 100) / 100, x: b.left + 40, y: b.top + 12 };
      })()`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cardRectRest.x, y: cardRectRest.y }, sessionId);
      const cardRectHover = await evalJs(`(() => {
        const c = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id]');
        return Math.round(c.getBoundingClientRect().height * 100) / 100;
      })()`);
      assert.strictEqual(cardRectHover, cardRectRest.h, `#132 hovering sidebar card under headroom sort must shift height by 0px (rest=${cardRectRest.h}, hover=${cardRectHover})`);

      // Live telemetry update: swap AGY_ACTIVE (82% -> 5%) and AGY_TIE_B (35% -> 75%) while pointer is hovering #ide-sidebar-accounts.
      const updatedState = makeState(true);
      updatedState.seq = 13201;
      updatedState.providers.antigravity.accounts = updatedState.providers.antigravity.accounts.map((a) => {
        if (a.id === AGY_ACTIVE) return { ...a, usage: { limits: agyLimits(5, 5, 98) } };
        if (a.id === AGY_TIE_B) return { ...a, usage: { limits: agyLimits(75, 20, 1) } };
        return a;
      });
      srv.mockStatePayload = updatedState;
      await evalJs(`window.__theoTestWs.syncData({ force: true })`);
      await waitCond(`document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_ACTIVE}"] .ide-acct-worst')?.textContent?.trim() === '5%'`, 'live telemetry updated hovered card pct');
      const whileHoverIds = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId)`);
      assert.deepStrictEqual(whileHoverIds, expectedHeadroomOrder, '#132 order must stay frozen while pointer hovers #ide-sidebar-accounts');

      // Move pointer away -> deferred re-sort applies immediately without mutating saved manual accountOrder.
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 120 }, sessionId);
      const expectedResortOrder = [
        AGY_ACTIVE,    // 5%/5% -> 95% headroom
        AGY_TIE_A,     // 35%/20% -> 65% headroom
        AGY_TIE_B,     // 75%/20% -> 25% headroom
        AGY_UNPROBED,  // known:false -> bucket 1
        AGY_EXPIRED,   // also unknown, after unprobed in manual order
        AGY_EXHAUSTED, // 100%/40% -> bucket 2
        CLAUDE_STANDBY,
        CLAUDE_ACTIVE,
        CODEX_ONLY
      ];
      await waitCond(`JSON.stringify(Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId)) === ${JSON.stringify(JSON.stringify(expectedResortOrder))}`, 'pointer leave applies live telemetry headroom re-sort');
      const savedAfterLiveResort = await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').accountOrder`);
      assert.deepStrictEqual(savedAfterLiveResort, manualOrder, '#132 live telemetry re-sort must not alter saved accountOrder');
      // Restore base mock payload before reload check.
      srv.mockStatePayload = makeState(true);
      await evalJs(`window.__theoTestWs.syncData({ force: true })`);
      await waitCond(`document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_ACTIVE}"] .ide-acct-worst')?.textContent?.trim() === '82%'`, 'restored base mock payload');

      // 6. Reload persistence & Pulse parity: both sidebar and Pulse reflect headroom sort after reload.
      await evalJs(`(() => { location.reload(); return true; })()`);
      await waitCond(`document.readyState === 'complete' && document.getElementById('ide-acct-sort-btn')?.getAttribute('aria-pressed') === 'true' && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 9`, 'reload preserves headroom sort');

      // Toggle OFF via context menu item and verify manual order returns, then toggle back ON for Pulse test.
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-accounts .ide-acct-card [data-acct-ctx-menu]')?.click();
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#ide-context-menu [data-toggle-acct-sort]'))`, 'context menu headroom item open');
      await evalJs(`(() => {
        document.querySelector('#ide-context-menu [data-toggle-acct-sort]')?.click();
        return true;
      })()`);
      await waitCond(`document.getElementById('ide-acct-sort-btn')?.getAttribute('aria-pressed') === 'false'`, 'toggled off via context menu');
      const afterCtxOff = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId)`);
      assert.deepStrictEqual(afterCtxOff, manualOrder, '#132 context menu Sorted by Headroom click must restore manual order');

      await evalJs(`(() => { document.getElementById('ide-acct-sort-btn')?.click(); return true; })()`);
      await waitCond(`document.getElementById('ide-acct-sort-btn')?.getAttribute('aria-pressed') === 'true'`, 'headroom sort re-enabled');

      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: 1, mobile: false }, sessionId);
      await evalJs(`(() => { document.querySelector('.dock-btn[data-tab="pulse"]')?.click(); return true; })()`);
      await waitCond(`document.querySelectorAll('#pulse-quota-grid .quota-card').length === 9`, 'Pulse view shows 9 cards');
      const pulseSorted = await evalJs(`(() => {
        const btn = document.getElementById('btn-toggle-acct-sort');
        const cards = Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card'));
        const agyMiniPcts = cards
          .filter((c) => (c.dataset.quotaCardId || '').startsWith('antigravity:'))
          .map((c) => c.querySelector('.ide-acct-mini-pct')?.textContent?.trim() || null)
          .filter((t) => t !== null)
          .map((t) => parseInt(t, 10));
        return {
          hidden: Boolean(btn?.hidden),
          pressed: btn?.getAttribute('aria-pressed'),
          activeCls: Boolean(btn?.classList.contains('active')),
          ids: cards.map((c) => c.dataset.quotaCardId),
          agyMiniPcts,
          anyDraggable: cards.some((c) => c.hasAttribute('draggable')),
          moveBtns: document.querySelectorAll('#pulse-quota-grid [data-account-move]').length
        };
      })()`);
      assert.strictEqual(pulseSorted.hidden, false, '#132 Pulse By headroom button must be visible');
      assert.strictEqual(pulseSorted.pressed, 'true', '#132 Pulse By headroom must persist active across reload');
      assert.strictEqual(pulseSorted.activeCls, true, '#132 Pulse By headroom must carry .active class');
      assert.deepStrictEqual(pulseSorted.ids, expectedHeadroomOrder, '#132 Pulse cards must follow per-provider headroom order');
      for (let i = 1; i < pulseSorted.agyMiniPcts.length; i++) {
        assert.ok(
          pulseSorted.agyMiniPcts[i] >= pulseSorted.agyMiniPcts[i - 1],
          `#132 Pulse collapsed .ide-acct-mini-pct must be non-decreasing when sorted by headroom: ${JSON.stringify(pulseSorted.agyMiniPcts)}`
        );
      }
      assert.strictEqual(pulseSorted.anyDraggable, false, '#132 Pulse cards omit draggable while headroom sort is on');
      assert.strictEqual(pulseSorted.moveBtns, 0, '#132 Pulse cards hide manual up/down arrows while headroom sort is on');

      // 7. Toggle OFF from Pulse button -> restores exact original manual order and manual controls.
      await evalJs(`(() => { document.getElementById('btn-toggle-acct-sort')?.click(); return true; })()`);
      await waitCond(`document.getElementById('btn-toggle-acct-sort')?.getAttribute('aria-pressed') === 'false'`, 'headroom sort toggled off from Pulse');
      const restored = await evalJs(`(() => ({
        pulseIds: Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card')).map((c) => c.dataset.quotaCardId),
        pulseDraggables: Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card')).every((c) => c.getAttribute('draggable') === 'true'),
        pulseMoves: document.querySelectorAll('#pulse-quota-grid [data-account-move]').length,
        sideIds: Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId),
        sidePressed: document.getElementById('ide-acct-sort-btn')?.getAttribute('aria-pressed')
      }))()`);
      assert.deepStrictEqual(restored.pulseIds, manualOrder, '#132 toggling off must restore Pulse manual order');
      assert.deepStrictEqual(restored.sideIds, manualOrder, '#132 toggling off must restore sidebar manual order');
      assert.strictEqual(restored.pulseDraggables, true, '#132 toggling off restores draggable=true');
      assert.ok(restored.pulseMoves > 0, '#132 toggling off restores manual move buttons on Pulse');
      assert.strictEqual(restored.sidePressed, 'false', '#132 sidebar sort button syncs back to aria-pressed=false');

      // 8. PIN lock blocks [data-toggle-acct-sort] clicks.
      const pinBlocked = await evalJs(`(() => {
        const pinEl = document.getElementById('pin-overlay');
        const wasHidden = pinEl ? pinEl.hidden : true;
        try {
          if (pinEl) pinEl.hidden = false;
          document.getElementById('btn-toggle-acct-sort')?.click();
          return document.getElementById('btn-toggle-acct-sort')?.getAttribute('aria-pressed');
        } finally {
          if (pinEl) pinEl.hidden = wasHidden;
        }
      })()`);
      assert.strictEqual(pinBlocked, 'false', '#132 PIN lock must block [data-toggle-acct-sort] clicks');

      // 9. An ended session or an unverified balance must never outrank a fresh 0% reading.
      const state = makeState(true);
      state.devices[0].pwaReady = { ok: true, signIn: true, vscodeOpen: true };
      const example = (alias, status, limit, age = 0) => {
        const email = alias + '@example.com';
        const signedOut = status === 'sign_in_required';
        return {
          id: 'claude:' + email, provider: 'claude', active: false, eligible: !signedOut, quotaUpdatedAt: now - age,
          account: { email, available: !signedOut, signedOut, plan: 'Claude Ultra' },
          ...(status ? { quotaStatus: { state: status, attemptedAt: now, lastSuccessAt: now - age } } : {}),
          usage: limit ? { at: now - age, limits: [limit] } : null
        };
      };
      const wk = { key: 'weekly', label: 'Weekly (7 day)', pct: 0, reset: now + 86400000 };
      state.providers.claude.accounts.push(
        example('ended', 'sign_in_required', null, 610000),
        example('failed', 'refresh_failed', null),
        example('legacy', null, { ...wk, reset: now - 1, expired: true }),
        example('stale', 'stale', { ...wk, pct: 25 }, 600000),
        example('unverified', null, wk),
        example('fresh', 'current', wk)
      );
      state.providers.claude.failedIds = ['claude:unverified@example.com'];
      await boot(state, { accountSortByHeadroom: true, accountOrder: [] });
      const inspect = (root) => evalJs(`Array.from(document.querySelectorAll('${root} [data-quota-card-id^="claude:"]'))
        .map(c => [c.dataset.quotaCardId, c.textContent.trim(), !!c.querySelector("[data-account-switch]")])`);
      const desktop = await inspect('#ide-sidebar-accounts');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
      await evalJs('document.querySelector(".dock-btn[data-tab=pulse]")?.click()');
      await waitCond('document.querySelectorAll("#pulse-quota-grid .quota-card").length>=3','mobile pulse');
      const phone = await inspect('#pulse-quota-grid');
      await evalJs(`(() => {
        window.__theoLastQuarantinedCmd=null;
        document.querySelector('#pulse-quota-grid [data-recover-login]')?.click();
      })()`);
      await waitCond('document.querySelector("[data-add-acct-form]")', 'recovery form');
      await evalJs(`(() => {
        document.querySelector('[data-add-acct-form]')?.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      })()`);
      await waitCond('window.__theoLastQuarantinedCmd?.subAction === "accountAdd"', 'recovery request');
      const command = await evalJs(`(() => {
        const c=window.__theoLastQuarantinedCmd;
        return [c?.provider,c?.subAction,c?.switchOnComplete];
      })()`);
      assert.deepStrictEqual(command,['claude','accountAdd',false]);
      for (const cards of [desktop, phone]) {
        const row = k => cards.find(a => a[0] === 'claude:' + k + '@example.com');
        assert.strictEqual(cards[0][0], 'claude:fresh@example.com');
        assert.match(row('ended')[1],/sign in again/i);
        assert.match(row('failed')[1],/refresh failed/i);
        assert.match(row('unverified')[1], /refresh failed/i);
        assert.strictEqual(row('ended')[2], false);
        for (const k of ['ended', 'failed', 'stale', 'legacy', 'unverified']) {
          assert.doesNotMatch(row(k)[1], /[0-9]+%/);
        }
        assert.match(row('fresh')[1],/0%/);
      }

      console.log(
        '[PASS] Adversarial #132: optional By headroom toggle sorts signed-in accounts per provider by remaining quota headroom, ' +
          'keeps manual drag/Alt+Arrow order by default without clobbering accountOrder, and updates desktop sidebar, context menu, and Pulse'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
