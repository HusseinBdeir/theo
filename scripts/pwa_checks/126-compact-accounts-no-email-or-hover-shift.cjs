'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #126: Compact desktop account rows omit the redundant email sub-row (hovering the row/username shows
// the email) and never shift account, quota-bar, or SESSIONS geometry on hover; reordering and label editing work
// intuitively via drag-and-drop, right-click / "..." menu, Alt+ArrowUp/Down, and F2 (owner 2026-12-13:
// "1) i dont like how there is the email in the account name. i can already tell the email for the username hover.
// so it is wasting vertical space. 2) when i hover on the account the arrows expand the session slightly find an
// intuitive solution").
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now = Date.now();
    const DEV = 'pc126';
    const AGY_1 = 'antigravity:acct126-a@example.com';
    const AGY_2 = 'antigravity:acct126-b@example.com';
    const AGY_3 = 'antigravity:acct126-c@example.com';
    const CODEX_1 = 'codex:codex126@example.com';
    const CLAUDE_1 = 'claude:claude126-a@example.com';
    const EXTRA = 'claude:averylongaccountname126-extra@example.com';
    const CLAUDE_2 = 'claude:claude126-b@example.com';

    const mkLimits = (sPct, wPct) => [
      { key: 'session', label: 'Session (5hr)', pct: sPct, reset: now + 4 * 3600 * 1000, known: true },
      { key: 'weekly', label: 'Weekly (7 day)', pct: wPct, reset: now + 6 * 86400 * 1000 + 20 * 3600 * 1000, known: true }
    ];
    const agyLimitsWith3p = (sPct, wPct) => [
      ...mkLimits(sPct, wPct),
      { key: 'claude_gpt', label: 'Claude & GPT (5hr)', pct: 12, reset: now + 3 * 3600 * 1000, known: true }
    ];

    const rows = [
      {
        id: 's126-1',
        title: 'Compact account hover stability check',
        provider: 'antigravity',
        folder: 'theo',
        model: 'Gemini 4 Carbon (High)',
        status: 'idle',
        dot: 'open',
        open: true,
        at: now - 60000,
        updatedAt: now - 60000,
        lastWorkedAt: now - 60000,
        deviceId: DEV,
        deviceName: 'Host126'
      },
      {
        id: 's126-2',
        title: 'Release pipeline browser verification',
        provider: 'claude',
        folder: 'isabi',
        model: 'Claude Opus 5.5',
        status: 'idle',
        dot: 'idle',
        open: false,
        at: now - 180000,
        updatedAt: now - 180000,
        lastWorkedAt: now - 180000,
        deviceId: DEV,
        deviceName: 'Host126'
      }
    ];

    srv.mockStatePayload = {
      ok: true,
      device: { id: DEV, name: 'Host126', role: 'host' },
      devices: [{ id: DEV, name: 'Host126', online: true, local: true, sessionCount: rows.length, lastSeen: now }],
      groups: [{ id: 'g126', name: 'BoxMind', collapsed: true }],
      workspaces: [{ id: 'w126', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV, branch: 'main', dirtyCount: 0 }],
      rows,
      approvals: [],
      topSessions: [],
      accountOrder: [AGY_1, AGY_2, AGY_3, CODEX_1, CLAUDE_1, EXTRA, CLAUDE_2],
      providers: {
        antigravity: {
          signedIn: true,
          active: true,
          account: { email: 'acct126-b@example.com', plan: 'Google AI Ultra (10x)' },
          accounts: [
            {
              id: AGY_1,
              active: false,
              signedIn: true,
              account: { email: 'acct126-a@example.com', plan: 'Google AI Ultra (20x)' },
              usage: { limits: agyLimitsWith3p(0, 0) }
            },
            {
              id: AGY_2,
              active: true,
              signedIn: true,
              account: { email: 'acct126-b@example.com', plan: 'Google AI Ultra (10x)' },
              usage: { limits: agyLimitsWith3p(82, 34) }
            },
            {
              id: AGY_3,
              active: false,
              signedIn: true,
              account: { email: 'acct126-c@example.com', plan: 'Google AI Ultra (20x)' },
              usage: { limits: agyLimitsWith3p(4, 2) }
            }
          ],
          models: ['Gemini 4 Carbon (High)']
        },
        codex: {
          signedIn: true,
          active: true,
          account: { email: 'codex126@example.com', plan: 'ChatGPT Plus' },
          accounts: [
            {
              id: CODEX_1,
              active: true,
              signedIn: true,
              account: { email: 'codex126@example.com', plan: 'ChatGPT Plus' },
              runningCount: 13,
              usage: { limits: mkLimits(0, 0).slice(1) }
            }
          ]
        },
        claude: {
          signedIn: true,
          active: true,
          account: { email: 'claude126-a@example.com', plan: 'Claude Max (5x)' },
          accounts: [
            {
              id: CLAUDE_1,
              active: false,
              signedIn: true,
              account: { email: 'claude126-a@example.com', plan: 'Claude Max (5x)' },
              usage: { limits: [mkLimits(63, 28)[1], { key: 'fable', label: 'Fable limit', pct: 41 }] }
            },
            {
              id: EXTRA,
              signedIn: true,
              account: { email: 'averylongaccountname126-extra@example.com', plan: 'Claude Ultra (10x)' },
              usage: { limits: mkLimits(12, 0).slice(0, 1) }
            },
            {
              id: CLAUDE_2,
              active: true,
              signedIn: true,
              account: { email: 'claude126-b@example.com', plan: 'Claude Ultra (10x)' },
              usage: { limits: [...mkLimits(100, 44), { key: 'fable', label: 'Fable limit', pct: 100 }] }
            }
          ],
          models: ['Claude Opus 5.5']
        }
      }
    };
    srv.mockThreadHandler = (sp) => {
      const r = rows.find((x) => x.id === sp.get('id'));
      if (!r) return null;
      return {
        id: r.id,
        provider: r.provider,
        title: r.title,
        folder: r.folder,
        model: r.model,
        status: 'idle',
        updatedAt: now - 60000,
        messages: [
          { id: `${r.id}-u`, role: 'user', text: 'Verify compact account rows', createdAt: new Date(now - 65000).toISOString(), status: 'DONE', toolCalls: [] },
          { id: `${r.id}-a`, role: 'assistant', text: 'Account rows stay crisp and rock-steady on hover.', createdAt: new Date(now - 60000).toISOString(), status: 'DONE', toolCalls: [] }
        ]
      };
    };

    const shot = async (name, clip) => {
      if (!process.env.THEO_PWA_SHOT_DIR) return;
      const img = await cdp.send('Page.captureScreenshot', { format: 'png', clip }, sessionId);
      fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, name), Buffer.from(img.data, 'base64'));
    };

    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(40);
      }
      throw new Error(`Adversarial #126 timeout: ${label}`);
    };

    const boot = async (width, height, mobile, prefs) => {
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(mobile) }, sessionId);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: Boolean(mobile) }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(220);
      await evalJs(`((snap, prefs, seededThreads) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('__theo_test_keep_drafts');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: seededThreads, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify({
        theme: 'dark',
        themeUserSet: true,
        desktopWorkbenchBootV92: true,
        hideThirdPartyQuota: true,

        accountOrder: [AGY_1, AGY_2, AGY_3, CODEX_1, CLAUDE_1, EXTRA, CLAUDE_2],
        openEditorTabs: ['s126-1'],
        selectedThreadId: 's126-1',
        activeTab: 'chat',
        ...prefs
      })}, ${JSON.stringify({
        's126-1': {
          id: 's126-1',
          provider: 'antigravity',
          title: 'Compact account hover stability check',
          folder: 'theo',
          model: 'Gemini 4 Carbon (High)',
          status: 'idle',
          updatedAt: now - 60000,
          messages: [
            { id: 's126-1-u', role: 'user', text: 'Remove the redundant email line under expanded accounts and stop hover arrows from shifting the sidebar.', createdAt: new Date(now - 65000).toISOString(), status: 'DONE', toolCalls: [] },
            { id: 's126-1-a', role: 'assistant', text: 'Expanded account cards now open directly to their quota bars with zero layout shift on hover, while hovering the row or username reveals the full email.', createdAt: new Date(now - 60000).toISOString(), status: 'DONE', toolCalls: [] }
          ]
        }
      })})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 7)`, '7 sidebar accounts booted');
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        window.__theoLastQuarantinedCmd = null;
        return true;
      })()`);
    };

    const moveMouse = async (x, y) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none' }, sessionId);
      await sleep(180);
    };

    const measureSidebarLayout = () =>
      evalJs(`(() => {
        const r = (el) => {
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return { top: Math.round(b.top * 100) / 100, bottom: Math.round(b.bottom * 100) / 100, left: Math.round(b.left * 100) / 100, right: Math.round(b.right * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 };
        };
        const cards = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => {
          const menuBtn = c.querySelector('[data-acct-ctx-menu]');
          return {
            id: c.dataset.quotaCardId,
            card: r(c),
            row: r(c.querySelector('.ide-acct-row')),
            plan: r(c.querySelector('.ide-acct-plan')),
            role: r(c.querySelector('.ide-acct-role')),
            micro: r(c.querySelector('.ide-acct-micro')),
            worst: r(c.querySelector('.ide-acct-worst')),
            useBtn: r(c.querySelector('[data-account-switch]')),
            menuRect: r(menuBtn),
            menuOpacity: menuBtn ? parseFloat(getComputedStyle(menuBtn).opacity || '0') : -1,
            qstack: r(c.querySelector('.ide-qstack')),
            firstQrow: r(c.querySelector('.ide-qrow'))
          };
        });
        return {
          emailDomCount: document.querySelectorAll('#ide-sidebar-accounts .ide-acct-email, #ide-sidebar-accounts .ide-acct-sub').length,
          inlineArrowCount: document.querySelectorAll('#ide-sidebar-accounts .ide-acct-move-btn, #ide-sidebar-accounts .ide-acct-move-group, #ide-sidebar-accounts [data-account-label]').length,
          sessionsSec: r(document.getElementById('ide-sec-sessions')),
          firstTreeRow: r(document.querySelector('#ide-sidebar-tree .ide-tree-row')),
          cards
        };
      })()`);

    try {
      // 1. Desktop 1440x900: expanded account omits .ide-acct-sub / .ide-acct-email and keeps email in hover tooltip.
      await boot(1440, 900, false, {});
      await moveMouse(900, 500);
      const restLayout = await measureSidebarLayout();
      assert.strictEqual(restLayout.emailDomCount, 0, '#126 desktop sidebar must render zero .ide-acct-sub / .ide-acct-email rows');
      assert.strictEqual(restLayout.inlineArrowCount, 0, '#126 desktop sidebar must render zero inline hover-arrow/pencil buttons');
      assert.ok(restLayout.cards.every(c => !c.qstack), '#126 details stay closed on load');

      const checkSummary = async (selector) => {
        const rows = await evalJs(`Array.from(document.querySelectorAll('${selector} .acct-summary'), el => {
          const rect = el.getBoundingClientRect();
          const readings = Array.from(el.querySelectorAll('.acct-window'));
          return {
            text: readings.map(w => w.textContent.trim()),
            warning: el.querySelector('.acct-alert')?.title,
            running: el.querySelector('[data-acct-badge="running"]')?.textContent,
            height: el.offsetHeight,
            fits: rect.width > 0 && el.scrollWidth <= el.clientWidth + 1 &&
              readings.every(w => Math.abs(w.querySelector('b').getBoundingClientRect().right - rect.right) < 1) &&
              readings.at(-1)?.getBoundingClientRect().top >= rect.top + rect.height / 2 - 1
          };
        })`);
        assert.strictEqual(rows.length, 7);
        assert.ok(rows.every(r => r.height === rows[0].height && r.fits), '#126 two aligned lines per account ' + JSON.stringify(rows));
        assert.deepStrictEqual(rows[0].text, ['Short 0%', 'Weekly 0%']);
        assert.deepStrictEqual(rows[3].text, ['Weekly 0%']);
        assert.strictEqual(rows[3].running, '13 running');
        assert.deepStrictEqual(rows[4].text, ['Fable 41%', 'Weekly 28%']);
        assert.deepStrictEqual(rows[5].text, ['Short 12%', 'Weekly —']);
        assert.deepStrictEqual(rows[6].text, ['Short 100%', 'Weekly 44%']);
        assert.strictEqual(rows[6].warning, 'Fable limit reached');
      };
      await evalJs(`document.documentElement.classList.add('sidebar-narrow')`);
      for (const width of [240, 250, 268]) {
        await evalJs(`document.documentElement.style.setProperty('--ide-sidebar-w', '${width}px')`);
        await checkSummary('#ide-sidebar-accounts');
      }
      await shot('two-line-accounts.png', { x: 0, y: 66, width: 268, height: 420, scale: 1 });
      await evalJs(`document.documentElement.style.setProperty('--fs-sm', '16px')`);
      await checkSummary('#ide-sidebar-accounts');
      await evalJs(`document.documentElement.style.removeProperty('--fs-sm')`);
      await evalJs(`document.documentElement.style.removeProperty('--ide-sidebar-w'); document.documentElement.classList.remove('sidebar-narrow')`);

      // 2. Hovering collapsed rows and identities:
      //    0.0px vertical or horizontal layout shift on every card, quota bar, and SESSIONS below, while email shows in hover preview!
      const targetsToHover = [AGY_1, AGY_2, AGY_3];
      for (const targetId of targetsToHover) {
        await moveMouse(900, 500);
        const pt = await evalJs(`(() => {
          const c = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${targetId}"]');
          const role = c?.querySelector('.ide-acct-role') || c?.querySelector('.acct-disclosure');
          const b = role.getBoundingClientRect();
          return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        })()`);
        await moveMouse(pt.x, pt.y);
        const hovLayout = await measureSidebarLayout();
        assert.deepStrictEqual(
          hovLayout.sessionsSec,
          restLayout.sessionsSec,
          `#126 hovering ${targetId} must shift #ide-sec-sessions by 0px (rest=${JSON.stringify(restLayout.sessionsSec)}, hover=${JSON.stringify(hovLayout.sessionsSec)})`
        );
        assert.deepStrictEqual(
          hovLayout.firstTreeRow,
          restLayout.firstTreeRow,
          `#126 hovering ${targetId} must shift session rows by 0px`
        );
        for (let i = 0; i < restLayout.cards.length; i++) {
          const rc = restLayout.cards[i];
          const hc = hovLayout.cards[i];
          assert.deepStrictEqual(
            {
              card: hc.card,
              row: hc.row,
              plan: hc.plan,
              role: hc.role,
              micro: hc.micro,
              worst: hc.worst
            },
            {
              card: rc.card,
              row: rc.row,
              plan: rc.plan,
              role: rc.role,
              micro: rc.micro,
              worst: rc.worst
            },
            `#126 hovering ${targetId} must cause 0px shift on card ${rc.id}`
          );
          if (rc.id === targetId) {
            assert.ok(hc.menuRect?.width && hc.qstack?.left >= hc.row.right && hc.firstQrow?.height,
              '#126 floating panel beside the row exposes actions and quota details');
          }
        }
      }

      // Verify hovering username pill on AGY_3 displays full email in .acct-preview, and capture desktop preview screenshot.
      const tipInfo = await evalJs(`(() => {
        const tip = document.querySelector('#ide-sidebar-accounts .acct-preview:popover-open');
        return { hidden: !tip, text: tip?.textContent || '' };
      })()`);
      assert.strictEqual(tipInfo.hidden, false, '#126 hovering username pill must show .acct-preview');
      assert.ok(tipInfo.text.includes('acct126-c@example.com'), `#126 username hover preview must reveal email: ${tipInfo.text}`);
      await shot('compact-accounts-desktop-hover.png');
      await moveMouse(900, 500);

      // 3. Narrow 240px sidebar (html.sidebar-narrow): zero overflow and 0px hover shift.
      await evalJs(`(() => {
        document.documentElement.style.setProperty('--ide-sidebar-w', '240px');
        document.documentElement.classList.add('sidebar-narrow');
        return true;
      })()`);
      await sleep(40);
      const narrowRest = await measureSidebarLayout();
      const narrowOverflow = await evalJs(`(() => {
        const side = document.getElementById('ide-explorer-sidebar');
        const sr = side.getBoundingClientRect();
        return Array.from(side.querySelectorAll('#ide-sidebar-accounts .ide-acct-row')).some((row) => row.getBoundingClientRect().right > sr.right + 1);
      })()`);
      assert.strictEqual(narrowOverflow, false, '#126 240px narrow sidebar account rows must not overflow sidebar');
      const narrowPt = await evalJs(`(() => {
        const b = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_3}"] .acct-disclosure').getBoundingClientRect();
        return { x: b.left + 30, y: b.top + 10 };
      })()`);
      await moveMouse(narrowPt.x, narrowPt.y);
      const narrowHov = await measureSidebarLayout();
      assert.deepStrictEqual(narrowHov.sessionsSec, narrowRest.sessionsSec, '#126 240px narrow sidebar hover must shift SESSIONS by 0px');
      await moveMouse(900, 500);
      await evalJs(`(() => {
        document.documentElement.style.removeProperty('--ide-sidebar-w');
        document.documentElement.classList.remove('sidebar-narrow');
        return true;
      })()`);
      await sleep(40);

      // 4. Right-click anywhere on an account row opens the Account Actions menu with F2 / Alt+Up / Alt+Down hints.
      const ctxMenuProbe = await evalJs(`(() => {
        const card = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_2}"]');
        const b = card.getBoundingClientRect();
        card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.top + 12 }));
        const m = document.getElementById('ide-context-menu');
        const txt = (m?.textContent || '').replace(/\\s+/g, ' ').trim();
        const open = Boolean(m && !m.hidden);
        return { open, txt };
      })()`);
      await shot('compact-accounts-menu.png');
      await evalJs(`(() => { document.body.click(); return true; })()`);
      assert.strictEqual(ctxMenuProbe.open, true, '#126 right-clicking an account row must open #ide-context-menu');
      assert.ok(
        ctxMenuProbe.txt.includes('Edit Label…') &&
          ctxMenuProbe.txt.includes('F2') &&
          ctxMenuProbe.txt.includes('Move Up') &&
          (ctxMenuProbe.txt.includes('Alt+↑') || ctxMenuProbe.txt.includes('⌥↑')) &&
          ctxMenuProbe.txt.includes('Move Down') &&
          (ctxMenuProbe.txt.includes('Alt+↓') || ctxMenuProbe.txt.includes('⌥↓')),
        `#126 right-click account menu must advertise F2 and Alt/Option+arrow shortcuts: ${ctxMenuProbe.txt}`
      );

      // 5. Alt+ArrowDown / Alt+ArrowUp keyboard reordering + boundary no-op + focus preservation.
      const altMoveProbe = await evalJs(`(async () => {
        const toggleOf = (id) => document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="' + id + '"] [data-side-acct-toggle]');
        const idsNow = () => Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId);

        // Boundary no-ops: Alt+ArrowUp on first card and Alt+ArrowDown on last card emit zero command
        window.__theoLastQuarantinedCmd = null;
        toggleOf('${AGY_1}').focus();
        toggleOf('${AGY_1}').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
        toggleOf('${CLAUDE_2}').focus();
        toggleOf('${CLAUDE_2}').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 40));
        const topNoOpCmd = window.__theoLastQuarantinedCmd;

        // Alt+ArrowDown moves AGY_1 to index 1 and keeps focus on AGY_1's toggle
        toggleOf('${AGY_1}').focus();
        toggleOf('${AGY_1}').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        const afterDown = idsNow();
        const downCmd = window.__theoLastQuarantinedCmd;
        const focusAfterDown = document.activeElement?.getAttribute('data-side-acct-toggle') || '';

        // Alt+ArrowUp moves AGY_1 back to index 0
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        const afterUp = idsNow();
        return { topNoOpCmd, afterDown, downSubAction: downCmd?.subAction || '', focusAfterDown, afterUp };
      })()`);
      assert.strictEqual(altMoveProbe.topNoOpCmd, null, '#126 Alt+ArrowUp on top account must be a no-op');
      assert.strictEqual(altMoveProbe.afterDown[1], AGY_1, `#126 Alt+ArrowDown must move ${AGY_1} to index 1: ${JSON.stringify(altMoveProbe.afterDown)}`);
      assert.strictEqual(altMoveProbe.downSubAction, 'accountReorder', '#126 Alt+ArrowDown must dispatch accountReorder');
      assert.strictEqual(altMoveProbe.focusAfterDown, AGY_1, '#126 Alt+ArrowDown must preserve focus on the moved account toggle');
      assert.strictEqual(altMoveProbe.afterUp[0], AGY_1, '#126 Alt+ArrowUp must restore account to index 0');

      // 6. F2 opens inline label edit WITHOUT starting a chat-title rename, background renderIdeSidebar preserves focused typing,
      //    and a real Enter key press saves the badge.
      const f2StartProbe = await evalJs(`(async () => {
        const toggle = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_3}"] [data-side-acct-toggle]');
        toggle.focus();
        toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 40));
        const inp = document.querySelector('#ide-sidebar-accounts .ide-acct-inline-edit');
        if (!inp) return { opened: false };
        const chatTitleEditable = Boolean(document.querySelector('[contenteditable="true"]'));
        inp.focus();
        inp.value = 'Studio 20x';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        // Simulate a background state render while typing: must NOT clobber the active input node or value
        window.__theoTestWs.renderSidebar?.();
        return {
          opened: true,
          chatTitleEditable,
          preservedNode: document.activeElement === inp,
          preservedValue: inp.value
        };
      })()`);
      assert.deepStrictEqual(
        f2StartProbe,
        { opened: true, chatTitleEditable: false, preservedNode: true, preservedValue: 'Studio 20x' },
        `#126 F2 on an account row must not trigger chat-title rename and must survive background sidebar renders: ${JSON.stringify(f2StartProbe)}`
      );
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }, sessionId);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }, sessionId);
      await sleep(60);
      const savedBadge126 = await evalJs(
        `document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_3}"] .ide-acct-role-text')?.textContent?.trim() || ''`
      );
      assert.strictEqual(savedBadge126, 'Studio 20x', `#126 real Enter key in account label input must save label (got ${savedBadge126})`);

      // 7. Drag-and-drop guards (<4px stationary drag, pointerdown on action button -> native card dragstart,
      //    and unfocused edit on another card does not block dragging this card) + real card drag reorder.
      const dndProbe = await evalJs(`(async () => {
        const container = document.getElementById('ide-sidebar-accounts');
        const cardC = container.querySelector('.ide-acct-card[data-quota-card-id="${AGY_3}"]');
        const cardA = container.querySelector('.ide-acct-card[data-quota-card-id="${AGY_1}"]');
        const useBtn = cardC.querySelector('[data-account-switch]');
        const rc = cardC.getBoundingClientRect();
        const ra = cardA.getBoundingClientRect();

        // Stationary <4px drag must be prevented
        cardC.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', clientX: rc.left + 20, clientY: rc.top + 10 }));
        const microDrag = new DragEvent('dragstart', { bubbles: true, cancelable: true, clientX: rc.left + 21, clientY: rc.top + 11 });
        cardC.dispatchEvent(microDrag);
        cardC.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));

        // Native browser behavior: pointerdown on Use / "..." button, then dragstart dispatched on the draggable card itself
        useBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', clientX: rc.right - 8, clientY: rc.top + 10 }));
        const btnDrag = new DragEvent('dragstart', { bubbles: true, cancelable: true, clientX: rc.right - 8, clientY: rc.top + 22 });
        cardC.dispatchEvent(btnDrag);
        useBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));

        // Leave an unfocused edit open on CLAUDE_1 (e.g. Pulse edit left open): must NOT block dragging AGY_3
        document.querySelector('#ide-sidebar-accounts [data-acct-ctx-menu="${CLAUDE_1}"]')?.click();
        await new Promise((r) => setTimeout(r, 20));
        document.querySelector('#ide-context-menu [data-acct-menu-act="label"][data-account-id="${CLAUDE_1}"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        document.activeElement?.blur?.();

        const cardCAfter = container.querySelector('.ide-acct-card[data-quota-card-id="${AGY_3}"]');
        const cardAAfter = container.querySelector('.ide-acct-card[data-quota-card-id="${AGY_1}"]');
        const rc2 = cardCAfter.getBoundingClientRect();
        const ra2 = cardAAfter.getBoundingClientRect();

        // Genuine >=4px drag from AGY_3 onto top half of AGY_1 reorders AGY_3 to index 0
        cardCAfter.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', clientX: rc2.left + 20, clientY: rc2.top + 10 }));
        const realStart = new DragEvent('dragstart', { bubbles: true, cancelable: true, clientX: rc2.left + 20, clientY: rc2.top + 22 });
        cardCAfter.dispatchEvent(realStart);
        cardAAfter.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: ra2.left + 20, clientY: ra2.top + 3 }));
        const hadDropBeforeIndicator = cardAAfter.classList.contains('drag-over-before');
        cardAAfter.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: ra2.left + 20, clientY: ra2.top + 3 }));
        cardCAfter.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 50));
        document.querySelector('#ide-sidebar-accounts [data-acct-label-cancel]')?.click();
        const idsAfterDrop = Array.from(container.querySelectorAll('.ide-acct-card')).map((c) => c.dataset.quotaCardId);
        return {
          microPrevented: microDrag.defaultPrevented,
          btnPrevented: btnDrag.defaultPrevented,
          realAllowed: !realStart.defaultPrevented,
          hadDropBeforeIndicator,
          firstAfterDrop: idsAfterDrop[0]
        };
      })()`);
      assert.deepStrictEqual(
        dndProbe,
        { microPrevented: true, btnPrevented: true, realAllowed: true, hadDropBeforeIndicator: true, firstAfterDrop: AGY_3 },
        `#126 account drag-and-drop must guard micro/button drags, allow dragging unaffected cards, and reorder cleanly: ${JSON.stringify(dndProbe)}`
      );

      // 7b. PIN lock blocks right-click account menu, Alt+Arrow reorder, and F2 inline label edit.
      const pinProbe = await evalJs(`(async () => {
        const pinEl = document.getElementById('pin-overlay');
        const wasHidden = pinEl ? pinEl.hidden : true;
        if (pinEl) pinEl.hidden = false;
        try {
          window.__theoLastQuarantinedCmd = null;
          const idsBefore = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId);
          const card = document.querySelector('#ide-sidebar-accounts .ide-acct-card');
          const toggle = card.querySelector('[data-side-acct-toggle]');
          card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 80 }));
          const menuHidden = Boolean(document.getElementById('ide-context-menu')?.hidden);
          toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
          toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, 30));
          const idsAfter = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((c) => c.dataset.quotaCardId);
          const editOpen = Boolean(document.querySelector('#ide-sidebar-accounts .ide-acct-inline-edit'));
          return {
            menuHidden,
            cmd: window.__theoLastQuarantinedCmd,
            unchanged: JSON.stringify(idsBefore) === JSON.stringify(idsAfter),
            editOpen
          };
        } finally {
          if (pinEl) pinEl.hidden = wasHidden;
        }
      })()`);
      assert.deepStrictEqual(
        pinProbe,
        { menuHidden: true, cmd: null, unchanged: true, editOpen: false },
        `#126 PIN lock must block account contextmenu, Alt+Arrow reorder, and F2 edit: ${JSON.stringify(pinProbe)}`
      );

      // 8. Narrow hover-capable Pulse view (900x700, mobile=false): hovering .quota-card shifts card/head height by 0px and never clips titles on any card (including dual-arrow middle cards).
      await boot(900, 700, false, { activeTab: 'pulse', hideThirdPartyQuota: false });
      await waitCond(`document.querySelectorAll('#pulse-quota-grid .quota-card').length === 7`, 'Pulse quota cards rendered');
      await moveMouse(880, 680);
      const pulseRest = await evalJs(`(() => {
        const cards = Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card'));
        const c = cards[1] || cards[0];
        const h = c.querySelector('.quota-card-head');
        const anyTitleClipped = cards.some((card) => {
          const t = card.querySelector('.quota-title-name');
          return Boolean(t && t.scrollWidth > t.clientWidth + 1);
        });
        return {
          ch: Math.round(c.getBoundingClientRect().height * 100) / 100,
          hh: Math.round(h.getBoundingClientRect().height * 100) / 100,
          anyTitleClipped
        };
      })()`);
      assert.strictEqual(pulseRest.anyTitleClipped, false, '#126 Pulse .quota-title-name must not be clipped on any card at rest');
      const pulsePt = await evalJs(`(() => {
        const cards = Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card'));
        const b = (cards[1] || cards[0]).getBoundingClientRect();
        return { x: b.left + 40, y: b.top + 20 };
      })()`);
      await moveMouse(pulsePt.x, pulsePt.y);
      const pulseHov = await evalJs(`(() => {
        const cards = Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card'));
        const c = cards[1] || cards[0];
        const h = c.querySelector('.quota-card-head');
        const anyTitleClipped = cards.some((card) => {
          const t = card.querySelector('.quota-title-name');
          return Boolean(t && t.scrollWidth > t.clientWidth + 1);
        });
        return {
          ch: Math.round(c.getBoundingClientRect().height * 100) / 100,
          hh: Math.round(h.getBoundingClientRect().height * 100) / 100,
          anyTitleClipped
        };
      })()`);
      assert.deepStrictEqual(pulseHov, pulseRest, `#126 hovering Pulse .quota-card must shift height by 0px (rest=${JSON.stringify(pulseRest)}, hover=${JSON.stringify(pulseHov)})`);

      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 760, deviceScaleFactor: 2, mobile: true }, sessionId);
      await evalJs(`(() => {
        document.documentElement.dataset.theme = 'light';
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await waitCond(`document.querySelectorAll('#pulse-quota-grid .phone-row').length === 7`, 'phone accounts');
      await checkSummary('#pulse-quota-grid');
      await evalJs(`document.querySelector('#pulse-quota-grid').scrollIntoView({block: 'center', behavior: 'instant'})`);
      await shot('two-line-phone.png');
      await evalJs(`document.querySelector('#pulse-quota-grid .phone-row .quota-card-toggle').click()`);
      await waitCond(`Boolean(document.querySelector('.phone-detail [data-quota-pool="gemini"]') && document.querySelector('.phone-detail [data-quota-pool="3p"]')?.textContent.includes('Claude & GPT'))`, 'phone account details');

      console.log(
        '[PASS] Adversarial #126: desktop account rows omit the redundant email sub-row (keeping email in username/row hover tips), ' +
          'cause 0px vertical or horizontal layout shift on hover across standard/narrow sidebars and Pulse, and support drag-and-drop, ' +
          'right-click/"..." menu, Alt+ArrowUp/Down, and F2 inline label editing'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        document.documentElement.style.removeProperty('--ide-sidebar-w');
        document.documentElement.classList.remove('sidebar-narrow');
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
