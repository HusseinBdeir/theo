'use strict';

// Adversarial #156: Intelligent Session Titles, Trusted Activity, Compact Rows, Lock/Resume & History Preview (Wave 2 B).
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const prevSearch = srv.mockSearchHandler;
    const send = (method, params = {}) => cdp.send(method, params, sessionId);
    const wait = async (expr, label, maxTicks = 120) => {
      for (let i = 0; i < maxTicks; i += 1) {
        if (await evalJs(expr)) return true;
        await sleep(45);
      }
      throw new Error(`#156 timeout: ${label}`);
    };

    // Flush a persisted phone rename over a live connection. The Hub needs the
    // original timestamp and replay marker to protect a more recent Resume.
    const transport = require('fs').readFileSync(require('path').join(__dirname, '../../js/transport.js'), 'utf8');
    const start = transport.indexOf('  async function flushPendingCommands()');
    const end = transport.indexOf('  function syncPhoneDelivery()', start);
    assert.ok(start >= 0 && end > start);
    const replays = await evalJs(`(async () => {
      const S = { STORAGE_KEYS: {}, saveJson() {}, outbox: [
        { type: 'sessionAction', subAction: 'rename', createdAt: 123, threadId: 'a' },
        { type: 'sessionAction', subAction: 'pin', createdAt: 124, threadId: 'b' }
      ] };
      const sent = [];
      const renderOutboxBadge = () => {};
      const dispatchRemoteCommand = async cmd => sent.push(cmd);
      ${transport.slice(start, end)}
      await flushPendingCommands();
      return sent;
    })()`);
    assert.strictEqual(replays[0]._fromTitleOutbox, true);
    assert.strictEqual(replays[0].createdAt, 123);
    assert.strictEqual(replays[1]._fromTitleOutbox, undefined);

    const now = Date.now();
    const HOST = 'pc-titles-155';
    const SECRET = 'fixture-NEVER-DISPLAY';
    const makeLegacyState = () => ({
      ok: true,
      generatedAt: now,
      device: { id: 'pc-old-155', name: 'Old Hub PC', local: true, online: true, lastSeen: now, role: 'host' },
      devices: [{ id: 'pc-old-155', name: 'Old Hub PC', local: true, online: true, lastSeen: now }],
      workspaces: [{ id: 'w-theo', name: 'theo', path: 'C:/x/bhfirms/theo', branch: 'main', dirtyCount: 0 }],
      groups: [],
      approvals: [],
      providers: {
        claude: { signedIn: true, models: ['Claude Opus 5.6'], account: { email: 'fixture155@example.com' } },
        antigravity: { signedIn: true, models: ['Gemini 4 Carbon (High)'], account: { email: 'fixture155@example.com' } }
      },
      rows: [
        {
          id: 'old-155-a',
          title: 'Legacy prompt row without titleRev',
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: 'pc-old-155',
          deviceName: 'Old Hub PC',
          status: 'completed',
          dot: 'idle',
          open: true,
          at: now - 60000,
          lastWorkedAt: now - 60000
        },
        {
          id: 'old-155-locked',
          title: 'Legacy custom title',
          customTitle: 'Legacy custom title',
          titleSource: 'user',
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: 'pc-old-155',
          deviceName: 'Old Hub PC',
          status: 'completed',
          dot: 'idle',
          open: false,
          archived: true,
          at: now - 86400000 * 10,
          lastWorkedAt: now - 86400000 * 10
        }
      ]
    });

    const makeModernState = () => ({
      ok: true,
      generatedAt: now,
      device: { id: HOST, name: 'Studio 155', local: true, online: true, lastSeen: now, role: 'host' },
      devices: [{ id: HOST, name: 'Studio 155', local: true, online: true, lastSeen: now }],
      workspaces: [{ id: 'w-theo', name: 'theo', path: 'C:/x/bhfirms/theo', branch: 'main', dirtyCount: 0 }],
      groups: [],
      approvals: [],
      providers: {
        claude: { signedIn: true, models: ['Claude Opus 5.6'], account: { email: 'fixture155@example.com' } },
        antigravity: { signedIn: true, models: ['Gemini 4 Carbon (High)'], account: { email: 'fixture155@example.com' } }
      },
      rows: [
        {
          id: 'mod-155-1',
          accountMark: {label: 'example98', exact: true},
          waitReviews: [{id: 'mod-155-2', minutes: 31, completedSteps: 6}],
          title: 'Improve Sidebar Session Titles',
          titleSource: 'generated',
          titleLocked: false,
          titleRev: 2,
          titleAliases: ['Can you please take a look at how sessions are named in the sidebar', `secret token=${SECRET}`],
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'working',
          statusLabel: `editing js/sidebar.js password=${SECRET}`,
          dot: 'running',
          open: true,
          at: now - 5000,
          updatedAt: now - 5000,
          lastWorkedAt: now - 5000
        },
        {
          id: 'mod-155-2',
          title: 'Fix Sidebar Scroll Lag',
          accountMark: {label: 'example98', exact: true},
          releaseMark: {cls: 'rel-live', text: 'Live', glyph: 'check'},
          titleSource: 'generated',
          titleLocked: true,
          titleRev: 3,
          titleAliases: ['sidebar lags scrolling'],
          provider: 'antigravity',
          folder: 'theo',
          model: 'Gemini 4 Carbon (High)',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          statusLabel: 'Completed',
          dot: 'idle',
          open: true,
          at: now - 120000,
          updatedAt: now - 120000,
          lastWorkedAt: now - 120000
        },
        {
          id: 'mod-155-sec',
          title: `Fix login failure password=${SECRET}`,
          titleSource: 'prompt',
          titleLocked: false,
          titleRev: 0,
          titleAliases: [`Bearer ${SECRET}`],
          provider: 'claude',
          folder: 'auth',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'done',
          statusLabel: `done password=${SECRET}`,
          dot: 'idle',
          open: false,
          at: now - 180000,
          updatedAt: now - 180000,
          lastWorkedAt: now - 180000
        },
        {
          id: 'mod-155-subagent',
          accountMark: {label: 'example98', exact: true},
          title: 'Test Rename Conflicts',
          titleSource: 'generated',
          titleLocked: false,
          titleRev: 1,
          titleAliases: [],
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          dot: 'idle',
          open: false,
          bgTasks: [{ id: 'bg-155-sa', kind: 'subagent', state: 'running', summary: `token=${SECRET}`, updatedAt: now - 2000 }],
          at: now - 15000,
          updatedAt: now - 15000,
          lastWorkedAt: now - 15000
        },
        {
          id: 'mod-155-timer',
          title: 'Debug Calendar Reminder Timezone',
          titleSource: 'generated',
          titleLocked: false,
          titleRev: 1,
          titleAliases: [],
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          dot: 'idle',
          open: false,
          bgTasks: [{ id: 'bg-155-tm', kind: 'timer', state: 'running', summary: `secret=${SECRET}`, updatedAt: now - 2000 }],
          at: now - 20000,
          updatedAt: now - 20000,
          lastWorkedAt: now - 20000
        },
        {
          id: 'mod-155-stale',
          title: 'Investigate Cloudflare Deployment Failure',
          titleSource: 'generated',
          titleLocked: false,
          titleRev: 1,
          titleAliases: ['failed Cloudflare deployment'],
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'working',
          statusLabel: 'reading files',
          dot: 'running',
          open: false,
          at: now - 60000,
          updatedAt: now - 60000,
          lastWorkedAt: now - 60000
        },
        {
          id: 'mod-155-rtl',
          title: 'إصلاح مشكلة تسجيل الدخول',
          titleSource: 'generated',
          titleLocked: false,
          titleRev: 1,
          titleAliases: [],
          provider: 'claude',
          folder: 'isabi',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'failed',
          statusLabel: 'Failed',
          dot: 'idle',
          open: false,
          at: now - 240000,
          updatedAt: now - 240000,
          lastWorkedAt: now - 240000
        },
        ...Array.from({ length: 18 }, (_, i) => ({
          id: `mod-155-fill-${i}`,
          parentId: i === 0 ? 'mod-155-2' : i === 1 ? 'mod-155-1' : '',
          title: `Configure Staging Server ${i + 1}`,
          titleSource: 'generated',
          titleLocked: false,
          titleRev: 1,
          titleAliases: [],
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          dot: 'idle',
          open: false,
          at: now - (300 + i * 10) * 1000,
          updatedAt: now - (300 + i * 10) * 1000,
          lastWorkedAt: now - (300 + i * 10) * 1000
        })),
        {
          id: 'hist-155-1',
          title: 'Can we fix the invoice totals for Acme?',
          titleSource: 'prompt',
          titleLocked: false,
          titleRev: 0,
          titleAliases: [],
          provider: 'claude',
          folder: 'isabi',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          dot: 'idle',
          open: false,
          archived: true,
          at: now - 86400000 * 9,
          updatedAt: now - 86400000 * 9,
          lastWorkedAt: now - 86400000 * 9
        },
        {
          id: 'hist-155-2',
          title: 'Can we fix the invoice totals for Orbit?',
          titleSource: 'prompt',
          titleLocked: false,
          titleRev: 0,
          titleAliases: [],
          provider: 'claude',
          folder: 'isabi',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          dot: 'idle',
          open: false,
          archived: true,
          at: now - 86400000 * 10,
          updatedAt: now - 86400000 * 10,
          lastWorkedAt: now - 86400000 * 10
        },
        {
          id: 'hist-155-3',
          title: 'Compare quota resets for Claude accounts',
          titleSource: 'prompt',
          titleLocked: false,
          titleRev: 0,
          titleAliases: [],
          provider: 'claude',
          folder: 'theo',
          model: 'Claude Opus 5.6',
          deviceId: HOST,
          deviceName: 'Studio 155',
          status: 'completed',
          dot: 'idle',
          open: false,
          archived: true,
          at: now - 86400000 * 11,
          updatedAt: now - 86400000 * 11,
          lastWorkedAt: now - 86400000 * 11
        }
      ]
    });

    try {
      // 1. Old Hub compatibility: preserve legacy row layout, disable History preview and titleResume, keep Compact working.
      srv.mockStatePayload = makeLegacyState();
      srv.mockThreadHandler = (sp) => ({
        id: sp.get('id') || 'old-155-a',
        provider: 'claude',
        title: 'Legacy prompt row without titleRev',
        model: 'Claude Opus 5.6',
        messages: [{ id: 'm1', role: 'user', text: 'hello' }]
      });
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
      await send('Page.navigate', { url: `${baseUrl}/manifest.json` });
      await sleep(180);
      await evalJs(`((snap) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: 'old-155-a',
          openEditorTabs: ['old-155-a'],
          sidebarFilter: 'all',
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` });
      await wait(`Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="old-155-a"]'))`, 'legacy boot');

      const legacyCheck = await evalJs(`(() => {
        const rowEl = document.querySelector('.ide-tree-row[data-ide-open-session="old-155-a"]');
        const histBtn = document.querySelector('#history-desktop [data-history-title-preview]');
        const compactBtn = document.getElementById('ide-compact-rows-btn');
        return {
          hasModernCls: rowEl.classList.contains('has-modern-title'),
          hasSubLine: Boolean(rowEl.querySelector('.ide-tree-sub')),
          height: Math.round(rowEl.getBoundingClientRect().height),
          histPreviewDisabled: Boolean(histBtn && histBtn.disabled && histBtn.getAttribute('aria-disabled') === 'true'),
          hasCompactBtn: Boolean(compactBtn && !compactBtn.disabled)
        };
      })()`);
      assert.strictEqual(legacyCheck.hasModernCls, false, '#156 legacy row must not carry has-modern-title');
      assert.strictEqual(legacyCheck.hasSubLine, false, '#156 legacy row must not render .ide-tree-sub');
      assert.ok(legacyCheck.height >= 24 && legacyCheck.height <= 30, `#156 legacy row height preserved (~25px, got ${legacyCheck.height})`);
      assert.strictEqual(legacyCheck.histPreviewDisabled, true, '#156 History title review disabled on old Hub');
      assert.strictEqual(legacyCheck.hasCompactBtn, true, '#156 Compact mode toggle available on old Hub');

      const fallbackNames = await evalJs(`[
        'Fix login failure, my password is sunflower',
        'Fix login with token=123456',
        'Fix login with Bearer abc123',
        'Fix login Cookie: session=fixture-NEVER-DISPLAY; other=fixture-NEVER-DISPLAY',
        'Fix login with token: sunflower',
        'Fix login with api key is sunflower',
        'Fix login with Bearer sunflower'
      ].map(window.__theoGrouping.promptTitle)`);
      for (const title of fallbackNames) {
        assert.ok(/^Fix login/.test(title) && !/sunflower|123456|abc123|fixture-NEVER-DISPLAY/i.test(title),
          '#156 typed fallback names retain the subject without credentials');
      }
      // 2. Modern Hub desktop: cross-surface title unity, secret redaction, allowlisted activity, 45s expiry, reserved heights, compact mode.
      srv.mockStatePayload = makeModernState();
      srv.mockThreadHandler = (sp) => {
        const id = sp.get('id') || 'mod-155-1';
        const r = srv.mockStatePayload.rows.find((x) => x.id === id);
        return {
          id,
          provider: r?.provider || 'claude',
          title: r?.title || 'Improve Sidebar Session Titles',
          model: r?.model || 'Claude Opus 5.6',
          messages: [{ id: 'm155', role: 'user', text: 'check' }]
        };
      };
      await send('Page.navigate', { url: `${baseUrl}/manifest.json` });
      await sleep(180);
      await evalJs(`((snap) => {
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: 'mod-155-1',
          openEditorTabs: ['mod-155-1', 'mod-155-2'],
          sidebarFilter: 'all',
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` });
      await wait(`Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-1"].has-modern-title'))`, 'modern desktop boot');

      // The account and time used to wrap onto an empty second line on linked rows.
      const idleLayout = await evalJs(`(() => {
        const row = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-2"]');
        const saved = row.style.width;
        try {
          row.style.width = '278px';
          const parts = ['.ide-sub-toggle', '.ide-tree-title', '.rel-live', '.acct-pill', '.ide-tree-age']
            .map(sel => row.querySelector(sel).getBoundingClientRect());
          const mid = row.getBoundingClientRect().top + row.offsetHeight / 2;
          return {singleLine: parts.every(r => r.width > 0 && Math.abs(r.top + r.height / 2 - mid) < 2),
            height: row.offsetHeight, fits: row.scrollWidth <= row.clientWidth + 1};
        } finally { row.style.width = saved; }
      })()`);
      assert.deepStrictEqual(idleLayout, {singleLine:true, height:28, fits:true}, '#156 linked session stays on one line with Live, account and age');

      // The account glyph must stay clear of the task count when the four action slots appear.
      const taskLayout = () => evalJs(`(() => {
        const row = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-subagent"]');
        const box = sel => row.querySelector(sel).getBoundingClientRect();
        const badge = box('.bg-pill'), account = box('.acct-pill'), actions = box('.ide-tree-acts');
        return {x: badge.x + badge.width / 2, y: badge.y + badge.height / 2,
          before: account.left - badge.right, after: actions.left - account.right,
          account: account.width, actions: actions.width, overflow: row.scrollWidth - row.clientWidth};
      })()`);
      const resting = await taskLayout();
      await send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: resting.x, y: resting.y});
      const hovering = await taskLayout();
      await send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 700, y: 300});
      assert.ok(hovering.actions >= 80 && hovering.account >= 18 && hovering.before >= 4 &&
        hovering.after >= 4 && hovering.overflow <= 1 && hovering.x === resting.x,
        '#156 stationary task count, separate account and actions ' + JSON.stringify({resting, hovering}));

      // Escalated waits can appear without a task or release badge.
      const waitSpacing = () => evalJs(`(() => {
        const row = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-1"]');
        const box = sel => row.querySelector(sel).getBoundingClientRect();
        const badge = box('.ww-escalated'), account = box('.acct-pill'), stop = box('.stop');
        return {x: badge.x + badge.width / 2, y: badge.y + badge.height / 2,
          gap: account.left - badge.right, gutter: stop.left - account.right,
          account: account.width, stop: stop.width, overflow: row.scrollWidth - row.clientWidth};
      })()`);
      const waitRow = '.ide-tree-row[data-ide-open-session="mod-155-1"]';
      const wasNarrow = await evalJs("document.documentElement.classList.contains('sidebar-narrow')");
      try {
        for (const width of [278, 218]) {
          await evalJs(`(() => {
            document.documentElement.classList.toggle('sidebar-narrow', ${width} < 278);
            document.querySelector('${waitRow}').style.width = '${width}px';
          })()`);
          const initial = await waitSpacing();
          await send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: initial.x, y: initial.y});
          const measured = await waitSpacing();
          await send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: 700, y: 300});
          await evalJs(`document.querySelector('${waitRow} .stop').focus()`);
          const focused = await waitSpacing();
          await evalJs(`document.querySelector('${waitRow} .stop').blur()`);
          for (const layout of [measured, focused]) {
            assert.ok(layout.gap >= 4 && layout.gutter >= 4 && layout.account >= 18 &&
              layout.stop >= 19 && layout.overflow <= 1 && initial.x === layout.x,
              '#156 stationary wait badge clear of account and Stop ' + JSON.stringify({width, initial, layout}));
          }
        }
      } finally {
        await evalJs(`(() => {
          document.documentElement.classList.toggle('sidebar-narrow', ${wasNarrow});
          document.querySelector('${waitRow}').style.removeProperty('width');
        })()`);
      }

      // Install isolated command mock for rename / titleResume / titlePreview / titleApply / titleUndo.
      await evalJs(`(() => {
        window.__t155Sent = [];
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          window.__t155Sent.push(JSON.parse(JSON.stringify(cmd)));
          const st = window.__theoTestWs.getState();
          if (cmd.type !== 'sessionAction') return { ok: true };
          if (cmd.action === 'rename') {
            return { ok: true };
          }
          if (cmd.action === 'titleResume') {
            const r = st.rows.find((x) => x.id === cmd.threadId);
            if (!r || r.titleRev !== cmd.rev) return { ok: true, mode: 'local_ws', out: { ok: false, error: 'Stale revision' } };
            r.titleLocked = false;
            r.titleSource = 'generated';
            r.titleRev = cmd.rev + 1;
            return { ok: true, mode: 'local_ws', out: { ok: true, subAction: 'titleResume', id: r.id, titleRev: r.titleRev } };
          }
          if (cmd.action === 'titlePreview') {
            const proposals = {
              'mod-155-sec': 'Fix Login Failure',
              'hist-155-1': 'Fix Acme Invoice Totals',
              'hist-155-2': 'Fix Orbit Invoice Totals',
              'hist-155-3': 'Compare Claude Quota Resets'
            };
            const items = (cmd.ids || []).slice(0, 20).map((id) => {
              const r = st.rows.find((x) => x.id === id);
              return r
                ? { id: r.id, previewId: 'pv-' + r.id, rev: r.titleRev, current: r.title, proposed: proposals[r.id] || r.title }
                : null;
            }).filter(Boolean);
            return { ok: true, mode: 'local_ws', out: { ok: true, subAction: 'titlePreview', items } };
          }
          if (cmd.action === 'titleApply') {
            const applied = [];
            const skipped = [];
            window.__t155UndoSnap = [];
            for (const it of cmd.items || []) {
              const r = st.rows.find((x) => x.id === it.id);
              if (!r || r.titleLocked || r.titleRev !== it.rev || it.previewId !== 'pv-' + r.id) {
                skipped.push(it.id);
                continue;
              }
              window.__t155UndoSnap.push({ id: r.id, prevTitle: r.title, prevSource: r.titleSource, appliedRev: r.titleRev + 1 });
              applied.push(it.id);
            }
            return { ok: true, mode: 'local_ws', out: { ok: true, subAction: 'titleApply', applied, skipped, batchId: 'batch-155-1' } };
          }
          if (cmd.action === 'titleUndo') {
            const applied = [];
            const skipped = [];
            for (const snap of window.__t155UndoSnap || []) {
              const r = st.rows.find((x) => x.id === snap.id);
              if (!r || r.titleLocked || r.titleRev !== snap.appliedRev) {
                skipped.push(snap.id);
                continue;
              }
              r.title = snap.prevTitle;
              r.titleSource = snap.prevSource || 'prompt';
              r.titleRev += 1;
              applied.push(r.id);
            }
            return { ok: true, mode: 'local_ws', out: { ok: true, subAction: 'titleUndo', applied, skipped } };
          }
          return { ok: true };
        };
        return true;
      })()`);

      const desktopAudit = await evalJs(`(() => {
        const r1 = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-1"]');
        const r2 = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-2"]');
        const rSec = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-sec"]');
        const rStale = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-stale"]');
        const rRtl = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-rtl"]');
        const rSub = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-subagent"]');
        const rTim = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-timer"]');
        rSec.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        const tab1 = document.querySelector('.ide-editor-tab[data-editor-tab-id="mod-155-1"] .ide-tab-title');
        const hdr = document.getElementById('chat-session-title');
        // Also open Command Palette to verify zero secret leak and no stale "Running" on mod-155-stale!
        document.getElementById('open-cmd-palette')?.click();
        const cmdText = document.getElementById('cmd-results')?.innerText || '';
        const cmdInput = document.getElementById('cmd-input');
        if (cmdInput) {
          cmdInput.value = 'cloudflare deployment';
          cmdInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const cmdStaleText = document.getElementById('cmd-results')?.innerText || '';
        document.getElementById('cmd-modal')?.querySelector('.cmd-esc')?.click();
        if (document.getElementById('cmd-modal')) document.getElementById('cmd-modal').hidden = true;

        const allAria = [...document.querySelectorAll('[aria-label],[data-micro-tip]')]
          .map((el) => (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('data-micro-tip') || ''))
          .join(' ');
        return {
          sideTitle1: r1.querySelector('.ide-tree-title').textContent.trim(),
          tabTitle1: tab1.textContent.trim(),
          tabDir1: tab1.getAttribute('dir'),
          hdrTitle1: hdr.textContent.trim(),
          act1: r1.querySelector('.ide-tree-sub').textContent.trim(),
          subagentAct: rSub.querySelector('.ide-tree-sub').textContent.trim(),
          timerAct: rTim.querySelector('.ide-tree-sub').textContent.trim(),
          h1Working: Math.round(r1.getBoundingClientRect().height),
          h2Idle: Math.round(r2.getBoundingClientRect().height),
          r2HasLock: Boolean(r2.querySelector('.ide-title-lock')),
          secTitle: rSec.querySelector('.ide-tree-title').textContent.trim(),
          staleAct: rStale.querySelector('.ide-tree-sub').textContent.trim(),
          rtlAct: rRtl.querySelector('.ide-tree-sub').textContent.trim(),
          rtlDir: rRtl.querySelector('.ide-tree-title').getAttribute('dir'),
          cmdLeaked: cmdText.includes(${JSON.stringify(SECRET)}) || cmdStaleText.includes(${JSON.stringify(SECRET)}),
          cmdStaleRunning: cmdStaleText.includes('Running'),
          leakedInBody: document.body.innerText.includes(${JSON.stringify(SECRET)}),
          leakedInAria: allAria.includes(${JSON.stringify(SECRET)}),
          r2Aria: r2.getAttribute('aria-label') || ''
        };
      })()`);

      assert.strictEqual(desktopAudit.sideTitle1, 'Improve Sidebar Session Titles', '#156 sidebar title');
      assert.strictEqual(desktopAudit.tabTitle1, desktopAudit.sideTitle1, '#156 tab title matches sidebar');
      assert.strictEqual(desktopAudit.tabDir1, 'auto', '#156 dir=auto on editor tab title');
      assert.strictEqual(desktopAudit.hdrTitle1, desktopAudit.sideTitle1, '#156 header title matches sidebar');
      assert.strictEqual(desktopAudit.act1, 'Editing files', '#156 allowlisted status activity without raw details');
      assert.strictEqual(desktopAudit.subagentAct, 'Running subagent', '#156 subagent bgTask maps to Running subagent');
      assert.strictEqual(desktopAudit.timerAct, 'Waiting on timer', '#156 timer bgTask maps to Waiting on timer');
      assert.strictEqual(desktopAudit.cmdLeaked, false, '#156 zero secret leak in Command Palette');
      assert.strictEqual(desktopAudit.cmdStaleRunning, false, '#156 expired >45s row does not resurrect Running in Command Palette');
      assert.strictEqual(desktopAudit.h1Working, 42, '#156 reserved 42px height on working modern row');
      assert.strictEqual(desktopAudit.h2Idle, 28, '#156 idle desktop row uses one line');
      assert.strictEqual(desktopAudit.r2HasLock, true, '#156 locked row displays lock glyph');
      assert.strictEqual(desktopAudit.secTitle, 'Fix login failure', '#156 secret stripped from prompt title');
      assert.strictEqual(desktopAudit.staleAct, '', '#156 activity > 45s old expires cleanly');
      assert.strictEqual(desktopAudit.rtlAct, 'Failed', '#156 terminal failed state shown accurately');
      assert.strictEqual(desktopAudit.rtlDir, 'auto', '#156 dir=auto on session title');
      assert.strictEqual(desktopAudit.leakedInBody, false, '#156 zero secret leak in visible DOM');
      assert.strictEqual(desktopAudit.leakedInAria, false, '#156 zero secret leak in aria-label / micro-tip');
      assert.ok(desktopAudit.r2Aria.includes('Title locked'), `#156 screen reader label announces lock: ${desktopAudit.r2Aria}`);

      await sleep(260);
      const hoverAudit = await evalJs(`(() => {
        const hc = document.getElementById('ide-hover-card');
        return { text: hc?.innerText || '', leaked: (hc?.innerText || '').includes(${JSON.stringify(SECRET)}) };
      })()`);
      assert.strictEqual(hoverAudit.leaked, false, '#156 desktop hover card never leaks raw secret');

      // A fresh row already scheduled a redraw. A second row with less
      // than a second left must expire first, without a manual refresh.
      const activitySelector = '.ide-tree-row[data-ide-open-session="mod-155-stale"] .ide-tree-sub';
      const readActivity = `document.querySelector('${activitySelector}')?.textContent.trim()`;
      await evalJs(`(() => {
        const row = window.__theoTestWs.getState().rows.find(r => r.id === 'mod-155-stale');
        row.at = row.updatedAt = row.lastWorkedAt = Date.now() - 44200;
        window.__theoTestWs.renderSidebar();
      })()`);
      assert.strictEqual(await evalJs(readActivity), 'Reading files');
      const activityHeight = `document.querySelector('${activitySelector}').parentElement.offsetHeight`;
      assert.strictEqual(await evalJs(activityHeight), 42, '#156 fresh activity expands row');
      await wait(`${readActivity} === ''`, 'earliest activity expiry', 65);
      assert.strictEqual(await evalJs(activityHeight), 28, '#156 expired activity releases its space');

      // 3. Live tool category events, untrusted focusText rejection, terminal & disconnect clearing.
      const streamAudit = await evalJs(`(() => {
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'mod-155-1',
          runKey: 'rk-155',
          seq: 1,
          status: 'working',
          activeTool: 'read_file',
          focusText: 'Reading private/secret password=${SECRET}'
        });
        window.__theoTestWs.renderSidebar();
        const r1 = document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-1"]');
        const afterTool = r1.querySelector('.ide-tree-sub').textContent.trim();

        window.__theoTestWs.setFleetDeviceOnline(${JSON.stringify(HOST)}, false);
        window.__theoTestWs.renderSidebar();
        const afterOffline = r1.querySelector('.ide-tree-sub').textContent.trim();

        window.__theoTestWs.setFleetDeviceOnline(${JSON.stringify(HOST)}, true);
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'mod-155-1',
          runKey: 'rk-155',
          seq: 2,
          status: 'completed'
        });
        window.__theoTestWs.renderSidebar();
        const afterDone = r1.querySelector('.ide-tree-sub').textContent.trim();
        const heightAfterDone = Math.round(r1.getBoundingClientRect().height);
        return { afterTool, afterOffline, afterDone, heightAfterDone, leaked: document.body.innerText.includes(${JSON.stringify(SECRET)}) };
      })()`);
      assert.strictEqual(streamAudit.afterTool, 'Reading files', '#156 live activeTool maps to allowlisted category');
      assert.strictEqual(streamAudit.afterOffline, '', '#156 host disconnect clears live activity immediately');
      assert.strictEqual(streamAudit.afterDone, '', '#156 terminal completed frame clears activity');
      assert.strictEqual(streamAudit.heightAfterDone, 28, '#156 row returns to one line after activity ends');
      assert.strictEqual(streamAudit.leaked, false, '#156 untrusted focusText never leaks');

      // 4. Scroll, focus, ordering & selection stability across background title update + Compact mode toggle.
      const stabilityAudit = await evalJs(`(() => {
        const tree = document.getElementById('ide-sidebar-tree');
        tree.style.maxHeight = '260px';
        tree.style.overflowY = 'auto';
        const focusRow = tree.querySelector('.ide-tree-row[data-ide-open-session="mod-155-fill-4"]');
        focusRow.focus({ preventScroll: true });
        tree.scrollTop = 140;
        const beforeScroll = tree.scrollTop;
        const beforeOrder = [...tree.querySelectorAll('.ide-tree-row[data-ide-open-session]')].map((n) => n.dataset.ideOpenSession);
        const st = window.__theoTestWs.getState();
        const target = st.rows.find((x) => x.id === 'mod-155-fill-4');
        target.title = 'Configure Staging TLS Certificates';
        target.titleRev = 2;
        window.__theoTestWs.renderSidebar();
        const afterOrder = [...tree.querySelectorAll('.ide-tree-row[data-ide-open-session]')].map((n) => n.dataset.ideOpenSession);
        const keptFocus = document.activeElement === focusRow;
        const keptScroll = tree.scrollTop === beforeScroll;

        document.getElementById('ide-compact-rows-btn').click();
        const compactHeight = Math.round(focusRow.getBoundingClientRect().height);
        const subVisibleInCompact = focusRow.querySelector('.ide-tree-sub')?.offsetParent !== null && Boolean(focusRow.querySelector('.ide-tree-sub'));
        document.getElementById('ide-compact-rows-btn').click();
        return {
          sameOrder: JSON.stringify(beforeOrder) === JSON.stringify(afterOrder),
          keptFocus,
          keptScroll,
          updatedText: focusRow.querySelector('.ide-tree-title').textContent.trim(),
          compactHeight,
          subVisibleInCompact
        };
      })()`);
      assert.strictEqual(stabilityAudit.sameOrder, true, '#156 title update preserves row ordering');
      assert.strictEqual(stabilityAudit.keptFocus, true, '#156 title update preserves keyboard focus');
      assert.strictEqual(stabilityAudit.keptScroll, true, '#156 title update preserves sidebar scrollTop');
      assert.strictEqual(stabilityAudit.updatedText, 'Configure Staging TLS Certificates', '#156 background title rendered');
      assert.strictEqual(stabilityAudit.compactHeight, 25, `#156 compact desktop row is 25px (got ${stabilityAudit.compactHeight})`);
      assert.strictEqual(stabilityAudit.subVisibleInCompact, false, '#156 compact mode hides second line');

      // 5. Alias search + secret alias exclusion.
      const aliasAudit = await evalJs(`(() => {
        const inp = document.getElementById('ide-sidebar-search');
        inp.value = 'failed cloudflare deployment';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        window.__theoTestWs.renderSidebar();
        const matched = [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')]
          .map((n) => ({ id: n.dataset.ideOpenSession, title: n.querySelector('.ide-tree-title').textContent.trim() }));
        inp.value = ${JSON.stringify(SECRET)};
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        window.__theoTestWs.renderSidebar();
        const secretMatched = [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')].map((n) => n.dataset.ideOpenSession);
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        window.__theoTestWs.renderSidebar();
        return { matched, secretMatched };
      })()`);
      assert.deepStrictEqual(
        aliasAudit.matched,
        [{ id: 'mod-155-stale', title: 'Investigate Cloudflare Deployment Failure' }],
        '#156 prior alias matches row while displaying current canonical title'
      );
      assert.deepStrictEqual(aliasAudit.secretMatched, [], '#156 redacted secret in alias never matches search');

      // 6. Resume automatic naming & Optimistic rename yielding to newer authoritative revision.
      const raceAudit = await evalJs(`(async () => {
        // Click header lock button on mod-155-2 after selecting it
        document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-2"]').click();
        const hdrLock = document.getElementById('btn-chat-title-lock');
        const wasVisible = Boolean(hdrLock && !hdrLock.hidden);
        hdrLock.click();
        await new Promise((r) => setTimeout(r, 40));
        const resumeCmd = window.__t155Sent.find((c) => c.action === 'titleResume');

        // Start optimistic rename on mod-155-1 (currently rev 2) via F2 / inline editor
        const st = window.__theoTestWs.getState();
        const row1 = st.rows.find((x) => x.id === 'mod-155-1');
        const prevWorkedAt = row1.lastWorkedAt;
        document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-1"]').click();
        document.getElementById('btn-chat-more-rename').click();
        const editEl = document.activeElement;
        const wasEditable = Boolean(editEl && editEl.getAttribute('contenteditable') === 'true');
        editEl.textContent = 'Optimistic Local Rename';
        editEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        const recencyUnchanged = row1.lastWorkedAt === prevWorkedAt;
        const optimisticShown = document.getElementById('chat-session-title').textContent.trim();
        await new Promise((r) => setTimeout(r, 40));
        // Even after syncData polled stale rev 2 from srv.mockStatePayload, optimistic rename still holds!
        const afterSameRev = document.getElementById('chat-session-title').textContent.trim();

        return {
          wasVisible,
          wasEditable,
          resumeSent: resumeCmd ? { action: resumeCmd.action, subAction: resumeCmd.subAction, threadId: resumeCmd.threadId, rev: resumeCmd.rev } : null,
          recencyUnchanged,
          optimisticShown,
          afterSameRev
        };
      })()`);

      assert.strictEqual(raceAudit.wasVisible, true, '#156 header lock indicator visible on locked session');
      assert.deepStrictEqual(
        raceAudit.resumeSent,
        { action: 'titleResume', subAction: 'titleResume', threadId: 'mod-155-2', rev: 3 },
        '#156 titleResume RPC payload'
      );
      assert.strictEqual(raceAudit.wasEditable, true, '#156 inline rename focused contenteditable title');
      assert.strictEqual(raceAudit.recencyUnchanged, true, '#156 manual rename does not bump recency');
      assert.strictEqual(raceAudit.optimisticShown, 'Optimistic Local Rename', '#156 optimistic rename shown immediately');
      assert.strictEqual(raceAudit.afterSameRev, 'Optimistic Local Rename', '#156 optimistic rename holds across same-rev stale poll');

      // An unconfirmed local rename survives a snapshot at the same revision.
      await evalJs('window.__theoTestWs.syncData({ force: true })');
      assert.strictEqual(await evalJs("document.getElementById('chat-session-title').textContent.trim()"),
        'Optimistic Local Rename', '#156 same-revision snapshot preserves local edit');
      // A higher revision from another device takes precedence.
      // Verify applyPendingLocalOverrides yields on real syncData snapshot ingestion!
      srv.mockStatePayload.rows = srv.mockStatePayload.rows.map((r) =>
        r.id === 'mod-155-1'
          ? { ...r, title: 'Peer Device Authoritative Title', titleRev: 4, titleLocked: true, titleSource: 'user' }
          : r
      );
      await evalJs(`window.__theoTestWs.syncData({ force: true })`);
      await wait(
        `document.getElementById('chat-session-title')?.textContent?.trim() === 'Peer Device Authoritative Title'`,
        'optimistic rename yields to newer authoritative revision on syncData'
      );
      const yieldedSurfaces = await evalJs(`({
        hdr: document.getElementById('chat-session-title').textContent.trim(),
        tab: document.querySelector('.ide-editor-tab[data-editor-tab-id="mod-155-1"] .ide-tab-title').textContent.trim(),
        side: document.querySelector('.ide-tree-row[data-ide-open-session="mod-155-1"] .ide-tree-title').textContent.trim()
      })`);
      assert.deepStrictEqual(
        yieldedSurfaces,
        {
          hdr: 'Peer Device Authoritative Title',
          tab: 'Peer Device Authoritative Title',
          side: 'Peer Device Authoritative Title'
        },
        '#156 optimistic rename yields consistently across header, tab, and sidebar'
      );

      // 7. History review / selective apply (skipping changed/locked row) / undo.
      await evalJs(`document.querySelector('#history-desktop [data-history-title-preview]').click(); true;`);
      await wait(`Boolean(document.querySelector('#title-preview-dialog .title-preview-check'))`, 'preview dialog loaded');
      const previewApplyAudit = await evalJs(`(async () => {
        const dlg = document.getElementById('title-preview-dialog');
        const checks = [...dlg.querySelectorAll('.title-preview-check')].map((c) => c.value);
        // Uncheck hist-155-3 selectively, and lock hist-155-2 concurrently before clicking Apply!
        const c3 = dlg.querySelector('.title-preview-check[value="hist-155-3"]');
        if (c3) {
          c3.checked = false;
          c3.dispatchEvent(new Event('change', { bubbles: true }));
        }
        const liveRows = window.__theoTestWs.getState().rows;
        const r2 = liveRows.find((x) => x.id === 'hist-155-2');
        if (r2) {
          r2.titleLocked = true;
          r2.titleSource = 'user';
          r2.title = 'Locked During Preview';
          r2.titleRev = 1;
        }
        dlg.querySelector('#btn-title-preview-apply').click();
        return { checks };
      })()`);
      assert.ok(previewApplyAudit.checks.includes('hist-155-1') && previewApplyAudit.checks.length <= 20, '#156 bounded preview items');

      // Update mock server state to reflect applied items when syncData runs, then verify apply & undo RPCs.
      await wait(`window.__t155Sent.some((c) => c.action === 'titleApply')`, 'titleApply sent');
      const previewRpc = await evalJs(`window.__t155Sent.find((c) => c.action === 'titlePreview')`);
      const applyRpc = await evalJs(`window.__t155Sent.find((c) => c.action === 'titleApply')`);
      const resumeRpc = await evalJs(`window.__t155Sent.find((c) => c.action === 'titleResume')`);
      assert.strictEqual(previewRpc.liveOnly, true, '#156 titlePreview sets liveOnly:true');
      assert.strictEqual(applyRpc.liveOnly, true, '#156 titleApply sets liveOnly:true');
      assert.strictEqual(resumeRpc.liveOnly, true, '#156 titleResume sets liveOnly:true');
      const appliedIdsSent = (applyRpc.items || []).map((x) => x.id);
      assert.ok(appliedIdsSent.includes('hist-155-1'), '#156 checked item sent in titleApply');
      assert.strictEqual(
        (applyRpc.items || []).find((x) => x.id === 'hist-155-1')?.previewId,
        'pv-hist-155-1',
        '#156 titleApply forwards previewId token'
      );
      assert.ok(!appliedIdsSent.includes('hist-155-3'), '#156 unchecked item excluded from titleApply');
      assert.ok(!appliedIdsSent.includes('hist-155-2'), '#156 row locked since preview skipped before apply');

      srv.mockStatePayload.rows = srv.mockStatePayload.rows.map((r) =>
        r.id === 'hist-155-1'
          ? { ...r, title: 'Fix Acme Invoice Totals', titleSource: 'generated', titleRev: 1, titleAliases: ['Can we fix the invoice totals for Acme?'] }
          : r
      );
      await evalJs(`window.__theoTestWs.syncData({ force: true })`);
      await wait(`Boolean(document.querySelector('#history-desktop [data-history-title-undo]:not([hidden])'))`, 'undo button shown');

      srv.mockStatePayload.rows = srv.mockStatePayload.rows.map((r) =>
        r.id === 'hist-155-1'
          ? { ...r, title: 'Can we fix the invoice totals for Acme?', titleSource: 'prompt', titleRev: 2 }
          : r
      );
      await evalJs(`document.querySelector('#history-desktop [data-history-title-undo]').click(); true;`);
      await wait(`window.__t155Sent.some((c) => c.action === 'titleUndo')`, 'titleUndo sent');
      const undoRpc = await evalJs(`window.__t155Sent.find((c) => c.action === 'titleUndo')`);
      assert.strictEqual(undoRpc.batchId, 'batch-155-1', '#156 titleUndo carries batchId');
      assert.strictEqual(undoRpc.liveOnly, true, '#156 titleUndo sets liveOnly:true');

      // 8. Phone viewport (390x844): narrow card layout, activity line, compact mode, touch/dialog rename & lock/resume.
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
      await evalJs(`(() => {
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await evalJs(`(() => {
        const back = document.querySelector('[data-phone-back]');
        if (back && document.getElementById('view-chat')?.classList.contains('active')) back.click();
        return true;
      })()`);
      await wait(`Boolean(document.querySelector('#sessions-full-list .session-card[data-session-id="mod-155-1"]'))`, 'phone sessions list');

      const phoneAudit = await evalJs(`(async () => {
        const card1 = document.querySelector('#sessions-full-list .session-card[data-session-id="mod-155-1"]');
        const title1 = card1.querySelector('.sess-title').textContent.trim();
        const hTwoLine = Math.round(card1.getBoundingClientRect().height);

        // Toggle compact rows from phone filters
        document.getElementById('phone-more').click();
        const compactBtn = document.getElementById('btn-sess-compact-rows');
        const hasPhoneCompact = Boolean(compactBtn);
        compactBtn.click();
        document.querySelector('#phone-filters [data-phone-close]').click();
        const cardAfter = document.querySelector('#sessions-full-list .session-card[data-session-id="mod-155-1"]');
        const hCompact = Math.round(cardAfter.getBoundingClientRect().height);

        // Open phone session actions sheet -> Rename dialog + Lock/Resume presence
        cardAfter.querySelector('[data-sess-ctx-menu]').click();
        const menu = document.getElementById('ide-context-menu');
        const hasPhoneRename = Boolean(menu.querySelector('[data-ctx-menu-act="rename"]'));
        const hasPhoneResume = Boolean(menu.querySelector('[data-sess-title-act="resume"]'));
        menu.querySelector('[data-ctx-menu-act="rename"]').click();
        await new Promise((r) => setTimeout(r, 30));
        const dlg = document.getElementById('session-rename-dialog');
        const dlgOpened = Boolean(dlg && dlg.open);
        if (dlgOpened) {
          const inp = dlg.querySelector('#session-rename-input');
          inp.value = 'Phone Touch Renamed Title';
          dlg.querySelector('[data-rename-form]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, 40));
        }
        const renamedCardTitle = document.querySelector('#sessions-full-list .session-card[data-session-id="mod-155-1"] .sess-title')?.textContent?.trim() || '';
        // Open a chat on phone and open #phone-switcher to verify zero secret leak and no stale Running on mod-155-stale!
        document.querySelector('#sessions-full-list .session-card[data-session-id="mod-155-1"] .sess-title')?.click();
        await new Promise((r) => setTimeout(r, 30));
        document.getElementById('phone-thread')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const swEl = document.getElementById('phone-switch-list');
        const swText = swEl?.innerText || '';
        const swStaleBtn = swEl?.querySelector('[data-switch-session="mod-155-stale"]');
        const swStaleRunning = Boolean(swStaleBtn && swStaleBtn.innerText.includes('Running'));
        const swLeaked = swText.includes(${JSON.stringify(SECRET)});
        document.querySelector('#phone-switcher [data-phone-close]')?.click();
        return {
          title1,
          hTwoLine,
          hasPhoneCompact,
          hCompact,
          hasPhoneRename,
          hasPhoneResume,
          dlgOpened,
          renamedCardTitle,
          swStaleRunning,
          swLeaked,
          leaked: document.body.innerText.includes(${JSON.stringify(SECRET)})
        };
      })()`);

      assert.strictEqual(phoneAudit.title1, 'Peer Device Authoritative Title', '#156 phone card shows canonical title');
      assert.strictEqual(phoneAudit.hasPhoneCompact, true, '#156 phone Filters sheet exposes Compact rows toggle');
      assert.ok(phoneAudit.hCompact < phoneAudit.hTwoLine, `#156 phone compact height (${phoneAudit.hCompact}) < two-line height (${phoneAudit.hTwoLine})`);
      assert.strictEqual(phoneAudit.hasPhoneRename, true, '#156 phone actions sheet exposes Rename Session');
      assert.strictEqual(phoneAudit.hasPhoneResume, true, '#156 phone actions sheet exposes Resume automatic naming');
      assert.strictEqual(phoneAudit.dlgOpened, true, '#156 phone rename opens accessible rename dialog');
      assert.strictEqual(phoneAudit.renamedCardTitle, 'Phone Touch Renamed Title', '#156 phone dialog rename updates card');
      assert.strictEqual(phoneAudit.swStaleRunning, false, '#156 phone switcher does not show Running on >45s expired row');
      assert.strictEqual(phoneAudit.swLeaked, false, '#156 phone switcher never leaks raw statusLabel secret');
      assert.strictEqual(phoneAudit.leaked, false, '#156 zero secret leak on phone viewport');

      const values = await evalJs(`(() => {
        const now = Date.now(), dev = 'revision-test', id = '10000000-1111-4000-8000-123456789000';
        const row = {id, deviceId:dev, deviceName:'Revision PC', provider:'claude', folder:'Revision test', at: now, status:'completed', dot:'idle'};
        const read = () => window.__theoTestWs.getState().rows.find(r=>r.id===id);
        const send = (n,t,fields) => {
          window.__theoIngestHostState({ok:true,generatedAt: now+n, device:{id:dev,name:'Revision PC'},rows:[{...row,at:now+n,title:t,...fields}], groups:[],workspaces:[],approvals:[]},dev);
          return read();
        };
        const before = send(0,'Old Hub',{});
        const push = () => window.__theoMergeRemoteThreads({[id]: {...row, title:'Older detail',messages:[{role:'user',text:'Example'}]}},{markFresh:true});
        push();
        send(1,'Locked name',{titleRev:5,titleSource:'user',titleAliases:['Prior name'],titleLocked:true});
        const copy = () => window.__theoTestWs.getThreadsCache()[id].title;
        const synced = copy();
        const stale = send(2,'Generated name',{titleRev:4,titleSource:'generated',titleAliases:['wrong'],titleLocked:false});
        push();
        const detail = copy();
        const resumed = send(3,'New goal',{titleRev:6,titleSource:'generated',titleAliases:['Prior name','Locked name'],titleLocked:false});
        const rollback = send(4,'Older Hub restored',{});
        return [before.title,synced,stale.title,stale.titleLocked,stale.titleAliases,stale.at===now+2,detail,resumed.title,resumed.titleLocked,rollback.title];
      })()`);
      assert.deepStrictEqual(values, ['Old Hub','Locked name','Locked name',true,['Prior name'],true,'Locked name','New goal',false,'Older Hub restored']);

      console.log('[PASS] Adversarial #156: intelligent session titles, trusted activity categories & 45s expiry, compact rows, alias search, lock/resume, optimistic rename revision yield, and history preview/apply/undo verified across desktop and phone');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      srv.mockSearchHandler = prevSearch;
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }).catch(() => {});
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        delete window.__t155Sent;
        delete window.__t155UndoSnap;
        document.getElementById('title-preview-dialog')?.remove();
        document.getElementById('session-rename-dialog')?.remove();
        document.documentElement.classList.remove('compact-session-rows');
        try { window.__theoTestWs.getLiveStreams().clear(); } catch {}
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
      await sleep(120);
    }
  }
};
