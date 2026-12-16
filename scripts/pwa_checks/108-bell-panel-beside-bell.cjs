'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #108: the bell opens a notifications panel beside it (owner 2026-12-12, "Build #1": "Bell opens a panel
// beside it (like VS Code) instead of the centred window, with Clear all and push settings behind a gear. Every
// pop-up would also be kept there, so one that vanished after 3 seconds can be read later"). On a desktop the panel
// sits on the sidebar status bar's bell, 6 px in from the sidebar's edge; on a phone it drops under the top bar's bell
// in one column above the bottom tabs, and on the phone's chat tab (no top bar) under the More button. The next bell
// press, a press outside and Escape close it (Escape hands the focus back to the bell). Every pop-up is listed after
// it has gone, as text, the same words within a minute as one entry, one that mirrors a logged alert only as that
// alert; unread alerts come first; a kept pop-up with a target opens it. The gear shows the push settings. Clear all
// empties the alerts and the pop-ups, clears the badge, and nothing cleared is seeded back. A toast never covers the
// open panel.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState108 = srv.mockStatePayload;
    const now108 = Date.now();
    const providers108 = {
      antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
      claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
    };
    srv.mockStatePayload = {
      ok: true,
      groups: [],
      rows: [
        { id: 'n108-open', title: 'Release tiers', provider: 'antigravity', folder: 'bhfirms/isabi', model: 'Gemini 3.1 Pro (High)', status: 'idle', dot: 'idle', open: true, unread: false, at: now108 - 900000 },
        { id: 'n108-unread', title: 'Bell panel build', provider: 'claude', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', open: false, unread: true, stepCount: 4, at: now108 - 600000, lastAssistantText: 'The panel opens beside the bell now.' }
      ],
      approvals: [
        { id: 'ap108', approvalId: 'ap108', sessionId: 'n108-unread', provider: 'claude', kind: 'command', toolName: 'Bash', title: 'Bell panel build', detail: 'npm run build', createdAt: now108 - 60000 }
      ],
      providers: providers108
    };
    const thr108 = {
      'n108-open': { id: 'n108-open', provider: 'antigravity', title: 'Release tiers', messages: [{ id: 'u108', role: 'user', text: 'is the tier ready?', toolCalls: [] }, { id: 'a108', role: 'assistant', text: 'Tier 2 is ready.', toolCalls: [] }] }
    };
    const waitCond108 = async (expr, label, timeoutMs = 5000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Adversarial #108 timeout: ${label} ${JSON.stringify(await evalJs('window.__n108Probe ? window.__n108Probe() : null').catch(() => null))}`);
    };
    const probe108 = `window.__n108Probe = () => {
      const p = document.getElementById('notif-modal');
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) } : null; };
      const rows = Array.from(document.querySelectorAll('#notif-modal-body .notif-item-row'));
      return {
        open: Boolean(p && !p.hidden),
        modalClass: p ? p.className : '',
        panel: r(p),
        rail: r(document.getElementById('rail-push-btn')),
        mobileBell: r(document.getElementById('mobile-push-btn')),
        more: r(document.getElementById('btn-chat-more')),
        side: r(document.getElementById('ide-explorer-sidebar')),
        dock: r(document.getElementById('mobile-bottom-dock')) || r(document.querySelector('.phone-home #phone-toolbar')),
        expanded: Array.from(document.querySelectorAll('[data-push-act="header-bell"]')).map((b) => b.getAttribute('aria-expanded')),
        focusIn: Boolean(p && p.contains(document.activeElement)),
        focusId: document.activeElement?.id || '',
        rows: rows.map((x) => ({ kind: x.dataset.notifPopup ? 'popup' : 'alert', key: x.dataset.notifPopup || x.dataset.notifOpen || '', unread: x.classList.contains('unchecked'), text: (x.querySelector('.notif-item-text, .notif-item-title')?.textContent || '').trim(), meta: (x.querySelector('.notif-item-meta')?.textContent || '').replace(/\\s+/g, ' ').trim() })),
        imgs: document.querySelectorAll('#notif-modal img').length,
        count: document.getElementById('notif-panel-count')?.hidden ? '' : (document.getElementById('notif-panel-count')?.textContent || ''),
        clearShown: !document.getElementById('notif-panel-clear-all')?.hidden,
        gearExpanded: document.getElementById('notif-panel-gear')?.getAttribute('aria-expanded'),
        settingsShown: !document.getElementById('notif-panel-settings')?.hidden,
        settingsText: (document.getElementById('notif-panel-settings')?.innerText || '').replace(/\\s+/g, ' ').trim(),
        settingsActs: Array.from(document.querySelectorAll('#notif-panel-settings [data-push-act], #notif-panel-settings [data-notif-act]')).map((b) => b.dataset.pushAct || b.dataset.notifAct),
        empty: (document.querySelector('#notif-modal-body .notif-panel-empty')?.textContent || '').trim(),
        scrollW: document.documentElement.scrollWidth,
        vw: window.innerWidth,
        vh: window.innerHeight,
        titles: document.querySelectorAll('#notif-modal [title]').length
      };
    };`;
    const frames108 = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 20))))`;
    const step108 = async (body) => evalJs(`(async () => { ${body}; await ${frames108}; return window.__n108Probe(); })()`);
    // seedJs: more storage set up on the page before the app's (a pop-up list seen by the next document)
    const load108 = async (width, height, mobile, prefs, seedJs = '') => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      await evalJs(`((snap, thrs, prefs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
        ${seedJs}
        return true;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thr108)}, ${JSON.stringify(prefs)})`);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile, ...(mobile ? { hasTouch: true } : {}) }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond108(`Boolean(document.getElementById('notif-modal') && window.__theoTestWs)`, 'boot');
      await evalJs(`(() => { ${probe108}; return true; })()`);
    };
    let stage108 = 'setup';
    try {
      // Fixture: a quota alert read three hours ago, an unread session the PC reports, a waiting command, and the
      // pop-ups of this tab (none yet).
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      await evalJs(`((now) => {
        sessionStorage.removeItem('theo_toast_history_v1');
        localStorage.removeItem('theo_remote_checked_notifs_v1');
        localStorage.setItem('theo_remote_notifications_v1', JSON.stringify([
          { id: 'theo-quota-n108', tag: 'theo-quota-n108', title: 'Claude 5-hour limit at 92%', body: 'Resets in 1 h 40 min.', tab: 'pulse', ts: now - 3 * 3600000, checked: true }
        ]));
        return true;
      })(${now108})`);
      await load108(1440, 900, false, { activeTab: 'chat', selectedThreadId: 'n108-open', openEditorTabs: ['n108-open'], theme: 'dark', themeUserSet: true });
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; return true; })()`);

      stage108 = '1';
      // 1. Desktop: the bell opens the panel on the status bar, 6 px in from the sidebar's edge, no backdrop
      const d1 = await step108(`document.getElementById('rail-push-btn').click()`);
      assert.ok(d1.open && d1.panel && d1.rail && d1.side, `#108 desktop opened: ${JSON.stringify(d1)}`);
      assert.deepStrictEqual(
        {
          noBackdrop: !/\bcmd-modal\b/.test(d1.modalClass),
          onTheBell: d1.panel.bottom <= d1.rail.top && d1.rail.top - d1.panel.bottom <= 8,
          sidebarEdge: Math.abs(d1.panel.left - (d1.side.left + 6)) <= 1,
          notCentred: d1.panel.left < d1.vw / 4,
          belowTop: d1.panel.top >= 0,
          expanded: d1.expanded.includes('true'),
          focusIn: d1.focusIn,
          noOverflow: d1.scrollW <= d1.vw,
          noTitles: d1.titles === 0
        },
        { noBackdrop: true, onTheBell: true, sidebarEdge: true, notCentred: true, belowTop: true, expanded: true, focusIn: true, noOverflow: true, noTitles: true },
        `#108 desktop place: ${JSON.stringify(d1)}`
      );
      // Unread first: the waiting command and the unread session (seeded when it opened) above the read quota alert
      const kinds1 = d1.rows.map((r) => `${r.unread ? 'U' : 'R'}:${r.key}`);
      assert.ok(kinds1.includes('U:theo-app-ap108') && kinds1.includes('U:theo-unread-n108-unread') && kinds1[kinds1.length - 1] === 'R:theo-quota-n108', `#108 unread first: ${JSON.stringify(kinds1)}`);
      // (the sidebar's bell leaves out requests still waiting, whose home is the Inbox: the head under it counts the same)
      const badge1 = await evalJs(`(() => { const b = document.getElementById('rail-push-badge'); return b && !b.hidden ? b.textContent.trim() : ''; })()`);
      assert.ok(Number(d1.count) >= 1 && d1.count === badge1, `#108 the head counts what the bell under it counts: ${JSON.stringify({ count: d1.count, badge1 })}`);

      const presentation = await evalJs(`(() => {
        const panel = document.getElementById('notif-modal-body');
        const request = panel.querySelector('[data-notif-open="theo-app-ap108"]');
        const name = 'Review (docs) <b>draft</b>';
        const text = '❓ Question (' + name + '): <img src=x> Ready?';
        window.__theoTestWs.showToast(text, { sessionTitle: name, threadId: 'demo', tag: 'theo-done-demo' }, { keep: false });
        const toast = document.getElementById('toast-stack').lastElementChild;
        const result = {
          title: request.querySelector('.notif-item-title').textContent,
          command: request.querySelector('.approval-verbatim').textContent,
          history: Boolean(panel.querySelector('.notif-history + .checked')),
          question: Boolean(toast.querySelector('.notif-icon.is-question')),
          heading: toast.querySelector('.toast-msg strong')?.textContent,
          plain: toast.querySelector('.toast-preview')?.textContent === name && !toast.querySelector('img, b'),
          keyboard: toast.querySelector('button.toast-session')?.getAttribute('aria-label') === 'Open session. ' + text
        };
        toast.remove();
        return result;
      })()`);
      assert.deepStrictEqual(presentation, {
        title: 'Bell panel build', command: 'npm run build', history: true, question: true,
        heading: 'Your answer is needed', plain: true, keyboard: true
      }, '#108 separate session headings and verbatim previews, with a keyboard-accessible Open action');

      // Real session titles can be entire prompts. Both live frames and push must stay at two lines.
      const longReply = await evalJs(`(() => {
        const name = 'Check measurement accuracy (review): ' + 'a long session title '.repeat(8);
        const nav = { sessionTitle: name, threadId: 'demo', tag: 'theo-done-demo' };
        return [' (' + name + ')', ' — ' + name].every((suffix) => {
          const text = '💬 Reply from THEO' + suffix + ': - **Results** from ' + 'the review '.repeat(8);
          window.__theoTestWs.showToast(text, nav, { keep: false });
          const toast = document.getElementById('toast-stack').lastElementChild;
          const lines = Array.from(toast.querySelectorAll('.toast-msg > *'));
          const ok = toast.offsetWidth <= 280 && toast.offsetHeight <= 56 &&
            lines.length === 2 && lines[0].textContent === 'Review feedback' && lines[1].textContent === name.trim() &&
            lines[0].scrollWidth <= lines[0].clientWidth && lines[1].scrollWidth > lines[1].clientWidth &&
            getComputedStyle(lines[1]).textOverflow === 'ellipsis' &&
            !toast.querySelector('.toast-cta') && toast.querySelector('button.toast-close');
          toast.remove();
          return Boolean(ok);
        });
      })()`);
      assert.ok(longReply, '#108 long session pop-ups use two compact lines and a separate dismiss button');

      const copy108 = await evalJs(`(() => {
        const tick = String.fromCharCode(96);
        return [
          ['💬 Reply from THEO', 'Project A - Check measurement accuracy in the independent review', '- ' + tick + 'usage.summarize' + tick + ': ' + tick + 'prev = usage' + tick],
          ['Approval Needed', 'Build', 'Bash'],
          ['❓ Question', 'Deployment', 'Which branch should I use?'],
          ['✓ Live', 'Studio', 'Released in v1.2.3.'],
          ['💬 Reply from THEO', 'Build', 'All 12 tests passed.'],
          ['⏳ Not live yet', 'Release', 'It is live in v1.2.3.'],
          ['💬 Reply from THEO', 'Release', 'I will check whether it was deployed.']
        ].map(([kind, sessionTitle, body]) => {
          const tag = kind === 'Approval Needed' ? 'theo-app-demo' : 'theo-done-demo';
          window.__theoTestWs.showToast(kind + ' (' + sessionTitle + '): ' + body, { sessionTitle, threadId: 'demo', tag }, { keep: false });
          const toast = document.getElementById('toast-stack').lastElementChild;
          const lines = Array.from(toast.querySelectorAll('.toast-msg > *'), el => el.textContent);
          toast.remove();
          return lines;
        });
      })()`);
      assert.deepStrictEqual(copy108, [
        ['Review feedback', 'Project A · usage.summarize'],
        ['Bash needs approval', 'Build'],
        ['Which branch should I use?', 'Deployment'],
        ['v1.2.3 is live', 'Studio'],
        ['All 12 tests passed.', 'Build'],
        ['Not live yet', 'Release'],
        ['New reply', 'Release']
      ], '#108 actionable headlines preserve the reported outcome and leave raw code in history');

      stage108 = '2';
      // 2. The bell again closes it
      const d2 = await step108(`document.getElementById('rail-push-btn').click()`);
      assert.deepStrictEqual([d2.open, d2.expanded.includes('true')], [false, false], `#108 a second press closes: ${JSON.stringify(d2)}`);

      stage108 = '3';
      // 3. Pop-ups are kept after they go: as text (markup in one stays text), the same words twice as one entry, one
      //    that mirrors a logged alert (its target names the alert's tag) only as that alert, and above read alerts
      const d3 = await step108(`
        const stack = document.getElementById('toast-stack');
        window.__theoTestWs.showToast('Sent to Theo. The PC is running it now.');
        window.__theoTestWs.showToast('<img src=x onerror="window.__n108Xss=1">Could not reach the PC');
        window.__theoTestWs.showToast('<img src=x onerror="window.__n108Xss=1">Could not reach the PC');
        window.__theoTestWs.showToast('Claude 5-hour limit at 92% — tap to inspect', { id: 'theo-quota-n108', tag: 'theo-quota-n108', tab: 'pulse' });
        window.__theoTestWs.showToast('Session finished: Bell panel build', { threadId: 'n108-unread', provider: 'claude', tab: 'chat' });
        // A turn end's pop-up whose alert was never logged (its chat was open, or the alert was replaced): kept
        window.__theoTestWs.showToast('✓ Live (Bell panel build): shipped', { id: 'done-n108-unread-9', tag: 'theo-done-n108-unread', threadId: 'n108-unread', provider: 'claude', tab: 'chat' });
        stack.textContent = '';
        await ${frames108};
        document.getElementById('rail-push-btn').click()`);
      // (only this step's own pop-ups: the app may have shown others since the page loaded)
      const own3 = ['✓ Live (Bell panel build): shipped', 'Session finished: Bell panel build', '<img src=x onerror="window.__n108Xss=1">Could not reach the PC', 'Sent to Theo. The PC is running it now.', 'Claude 5-hour limit at 92% — tap to inspect'];
      const pops3 = d3.rows.filter((r) => r.kind === 'popup' && own3.includes(r.text));
      assert.deepStrictEqual(
        pops3.map((r) => r.text),
        ['✓ Live (Bell panel build): shipped', 'Session finished: Bell panel build', '<img src=x onerror="window.__n108Xss=1">Could not reach the PC', 'Sent to Theo. The PC is running it now.'],
        `#108 the pop-ups are listed, newest first, one whose alert is listed only as that alert: ${JSON.stringify(d3.rows)}`
      );
      assert.ok(/2 times/.test(pops3[2].meta) && /Open/.test(pops3[0].meta) && /Open/.test(pops3[1].meta) && !/Open/.test(pops3[3].meta), `#108 repeats counted, a target offers Open: ${JSON.stringify(pops3)}`);
      assert.deepStrictEqual([d3.imgs, await evalJs('Boolean(window.__n108Xss)')], [0, false], '#108 a pop-up is shown as text');
      const firstPop3 = d3.rows.findIndex((r) => r.kind === 'popup');
      assert.ok(d3.rows.slice(0, firstPop3).every((r) => r.unread) && d3.rows[d3.rows.length - 1].key === 'theo-quota-n108', `#108 unread alerts above the pop-ups, the read alert by time: ${JSON.stringify(d3.rows)}`);

      stage108 = '3b';
      // 3b. Two turn ends of one session: the log keeps one alert per session (the later one), so the earlier turn's
      //     pop-up is its only record and stays; the later turn's pop-up is that alert's echo and is left out
      const d3b = await step108(`
        const log = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]');
        log.unshift({ id: 'done-n108-a-22', tag: 'theo-done-n108-a', threadId: 'n108-a', provider: 'claude', tab: 'chat', title: '✓ Done — Plan review', body: 'reply two', ts: Date.now(), checked: false });
        localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(log));
        window.__theoTestWs.showToast('✓ Done (Plan review): reply one', { id: 'done-n108-a-21', tag: 'theo-done-n108-a', threadId: 'n108-a', provider: 'claude', tab: 'chat' });
        window.__theoTestWs.showToast('✓ Done (Plan review): reply two', { id: 'done-n108-a-22', tag: 'theo-done-n108-a', threadId: 'n108-a', provider: 'claude', tab: 'chat' });
        // One turn shown twice (its push, then the state frame, worded apart): both are that turn's alert
        const log2 = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]');
        log2.unshift({ id: 'done-n108-b-5', tag: 'theo-done-n108-b', threadId: 'n108-b', provider: 'claude', tab: 'chat', title: '✓ Done — Docs pass', body: 'reply five', ts: Date.now(), checked: false });
        localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(log2));
        window.__theoTestWs.showToast('✓ Done (Docs pass): reply five, from the push', { id: 'done-n108-b-5', tag: 'theo-done-n108-b', threadId: 'n108-b', provider: 'claude', tab: 'chat' });
        window.__theoTestWs.showToast('✓ Done (Docs pass): reply five, from the frame', { id: 'done-n108-b-5', tag: 'theo-done-n108-b', threadId: 'n108-b', provider: 'claude', tab: 'chat' });
        document.getElementById('toast-stack').textContent = ''`);
      assert.deepStrictEqual(
        {
          alert: d3b.rows.some((r) => r.kind === 'alert' && r.key === 'done-n108-a-22'),
          earlier: d3b.rows.some((r) => r.kind === 'popup' && r.text === '✓ Done (Plan review): reply one'),
          echo: d3b.rows.some((r) => r.kind === 'popup' && r.text === '✓ Done (Plan review): reply two'),
          sameTurnAlert: d3b.rows.some((r) => r.kind === 'alert' && r.key === 'done-n108-b-5'),
          sameTurnPopups: d3b.rows.filter((r) => r.kind === 'popup' && r.text.startsWith('✓ Done (Docs pass)')).length
        },
        { alert: true, earlier: true, echo: false, sameTurnAlert: true, sameTurnPopups: 0 },
        `#108 an earlier turn's pop-up stays, every echo of a listed turn goes: ${JSON.stringify(d3b.rows)}`
      );
      // Mark read from the keyboard: the button goes with the redraw and the focus stays on its row
      const focus3 = await evalJs(`(async () => {
        const btn = document.querySelector('#notif-modal-body [data-notif-check="done-n108-b-5"]');
        btn.focus();
        btn.click();
        await ${frames108};
        const ae = document.activeElement;
        return { onRow: ae?.getAttribute?.('data-dp-key') || ae?.id || ae?.tagName || '', read: Boolean(document.querySelector('#notif-modal-body [data-notif-open="done-n108-b-5"].checked')) };
      })()`);
      assert.deepStrictEqual(focus3, { onRow: 'a:done-n108-b-5', read: true }, `#108 Mark read keeps the focus on its row: ${JSON.stringify(focus3)}`);

      stage108 = '3c';
      // 3c. A pairing code is shown as a pop-up and never kept (shown with keep: false)
      const code3c = await evalJs(`(() => {
        window.__theoTestWs.showToast('🔢 6-Digit Phone Code: 123-456 (valid 10m)', null, { keep: false });
        const shown = Array.from(document.querySelectorAll('#toast-stack .toast-msg')).some((m) => m.textContent.includes('123-456'));
        document.getElementById('toast-stack').textContent = '';
        return { shown, kept: (sessionStorage.getItem('theo_toast_history_v1') || '').includes('123-456'), listed: (document.getElementById('notif-modal-body')?.textContent || '').includes('123-456') };
      })()`);
      assert.deepStrictEqual(code3c, { shown: true, kept: false, listed: false }, `#108 a pairing code is not kept: ${JSON.stringify(code3c)}`);

      if (process.env.THEO_PWA_SHOT_DIR) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'bell-panel-desktop.png'), Buffer.from(shot.data, 'base64'));
      }

      stage108 = '4';
      // 4. A press inside keeps it; a press outside closes it; Escape closes it and gives the focus back to the bell
      const press = (sel) =>
        `(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' })); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse' })); })()`;
      const d4a = await step108(press('#notif-modal-body'));
      const d4b = await step108(press('#chat-stream'));
      assert.deepStrictEqual([d4a.open, d4b.open], [true, false], `#108 inside keeps, outside closes: ${JSON.stringify({ d4a: d4a.open, d4b: d4b.open })}`);
      await step108(`document.getElementById('rail-push-btn').click()`);
      const d4c = await step108(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
      assert.deepStrictEqual([d4c.open, d4c.focusId], [false, 'rail-push-btn'], `#108 Escape closes, focus back on the bell: ${JSON.stringify(d4c)}`);
      // Back closes it and leaves the view where it was; a close that is not Back steps off the panel's history entry,
      // so no dead Back press is left behind
      const hist4 = await evalJs(`(async () => {
        const settle = () => new Promise((r) => setTimeout(r, 200));
        const view = () => document.querySelector('.view-pane.active')?.dataset?.view || '';
        const before = { len: history.length, view: view() };
        document.getElementById('rail-push-btn').click();
        await settle();
        const opened = { overlay: history.state?.overlay || '', open: !document.getElementById('notif-modal').hidden };
        history.back();
        await settle();
        const afterBack = { open: !document.getElementById('notif-modal').hidden, view: view(), overlay: history.state?.overlay || '' };
        document.getElementById('rail-push-btn').click();
        await settle();
        document.getElementById('notif-modal-close').click();
        await settle();
        const afterClose = { open: !document.getElementById('notif-modal').hidden, view: view(), overlay: history.state?.overlay || '' };
        // A close and a reopen in one task: the reopen waits for the step back and then has its own entry again; a
        // close, open and close in one task steps back once, never past the entry the panel was opened from
        const panelState = () => ({ open: !document.getElementById('notif-modal').hidden, overlay: history.state?.overlay || '', path: location.pathname, view: view() });
        document.getElementById('rail-push-btn').click();
        await settle();
        document.getElementById('notif-modal-close').click();
        document.getElementById('rail-push-btn').click();
        await settle();
        const afterRace = panelState();
        document.getElementById('notif-modal-close').click();
        document.getElementById('rail-push-btn').click();
        document.getElementById('notif-modal-close').click();
        await settle();
        const afterTriple = panelState();
        // Back after those closes goes where it should: open Settings (an entry of its own), Back returns to the view
        // the panel was opened from, never to a panel entry left behind; the same after a close by a press outside
        const backAfter = async () => {
          document.getElementById('rail-settings-btn').click();
          await settle();
          history.back();
          await settle();
          return { view: view(), path: location.pathname, overlay: history.state?.overlay || '' };
        };
        const backAfterTriple = await backAfter();
        document.getElementById('rail-push-btn').click();
        await settle();
        const cs = document.getElementById('chat-stream');
        cs.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
        cs.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'mouse' }));
        await settle();
        const outsideClosed = !document.getElementById('notif-modal').hidden;
        const backAfterOutside = await backAfter();
        return { before, opened, afterBack, afterClose, afterRace, afterTriple, backAfterTriple, outsideClosed: !outsideClosed, backAfterOutside };
      })()`);
      assert.deepStrictEqual(
        {
          opened: hist4.opened,
          afterBack: hist4.afterBack,
          afterClose: hist4.afterClose,
          afterRace: hist4.afterRace,
          afterTriple: hist4.afterTriple,
          backAfterTriple: hist4.backAfterTriple,
          outsideClosed: hist4.outsideClosed,
          backAfterOutside: hist4.backAfterOutside
        },
        {
          opened: { overlay: 'notif-modal', open: true },
          afterBack: { open: false, view: hist4.before.view, overlay: '' },
          afterClose: { open: false, view: hist4.before.view, overlay: '' },
          afterRace: { open: true, overlay: 'notif-modal', path: '/', view: hist4.before.view },
          afterTriple: { open: false, overlay: '', path: '/', view: hist4.before.view },
          backAfterTriple: { view: hist4.before.view, path: '/', overlay: '' },
          outsideClosed: true,
          backAfterOutside: { view: hist4.before.view, path: '/', overlay: '' }
        },
        `#108 Back and the history entry: ${JSON.stringify(hist4)}`
      );

      stage108 = '5';
      // 5. The gear shows the push settings (push is off in the suite) and hides them again
      await step108(`document.getElementById('rail-push-btn').click()`);
      const d5 = await step108(`document.getElementById('notif-panel-gear').click()`);
      assert.deepStrictEqual(
        { shown: d5.settingsShown, expanded: d5.gearExpanded, off: /Push on this device Off/.test(d5.settingsText), acts: d5.settingsActs },
        { shown: true, expanded: 'true', off: true, acts: ['enable', 'open-settings'] },
        `#108 gear: ${JSON.stringify(d5)}`
      );
      const d5b = await step108(`document.getElementById('notif-panel-gear').click()`);
      assert.deepStrictEqual([d5b.settingsShown, d5b.gearExpanded], [false, 'false'], '#108 the gear hides them again');

      stage108 = '6';
      // 6. A kept pop-up with a target opens its session and closes the panel (from the keyboard: Enter on the row)
      const d6 = await step108(`
        const row = Array.from(document.querySelectorAll('#notif-modal-body .notif-item-row.is-nav')).find((r) => (r.querySelector('.notif-item-text')?.textContent || '').startsWith('✓ Live (Bell panel build)'));
        row.focus();
        row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 200))`);
      const sel6 = await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || ''`);
      assert.deepStrictEqual([d6.open, sel6], [false, 'n108-unread'], `#108 a pop-up's Open: ${JSON.stringify({ open: d6.open, sel6 })}`);

      stage108 = '7';
      // 7. Clear all: alerts and pop-ups gone, the badge clear, the panel says so; a waiting request, an unread
      //    session and the next state frame bring nothing back
      await step108(`document.getElementById('rail-push-btn').click()`);
      const d7 = await step108(`document.querySelector('#notif-modal [data-notif-act="clear-all"]').click()`);
      const stored7 = await evalJs(`({ log: JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]').length, pops: JSON.parse(sessionStorage.getItem('theo_toast_history_v1') || '[]').length, rail: document.getElementById('rail-push-badge').hidden })`);
      assert.deepStrictEqual(
        { rows: d7.rows.length, empty: d7.empty, count: d7.count, clearShown: d7.clearShown, ...stored7 },
        { rows: 0, empty: 'No notifications', count: '', clearShown: false, log: 0, pops: 0, rail: true },
        `#108 Clear all: ${JSON.stringify({ d7, stored7 })}`
      );
      // The service worker's copy of the list (what a push and the next boot merge back in) is emptied too
      await waitCond108(`(async () => { const c = await caches.open('theo-nav-handoff-v1'); const r = await c.match('./__theo_unread_notifs.json'); const d = r ? await r.json() : null; return Boolean(d && Array.isArray(d.items) && d.items.length === 0); })()`, 'service worker copy emptied');
      const d7b = await step108(`
        document.getElementById('notif-modal-close').click();
        window.__theoTestWs.checkLiveStateNotifications(${JSON.stringify(srv.mockStatePayload)});
        window.__theoTestWs.renderAll();
        // A usage alert in a new window after Clear all: its tag is read, so no alert is logged; its pop-up is listed
        window.__theoTestWs.showToast('Claude 5-hour limit at 95% — tap to inspect', { id: 'quota90:n108:2', tag: 'theo-quota-n108', tab: 'pulse' });
        document.getElementById('toast-stack').textContent = '';
        document.getElementById('rail-push-btn').click()`);
      const alerts7b = d7b.rows.filter((r) => r.kind === 'alert');
      assert.deepStrictEqual([d7b.open, alerts7b.length, d7b.count], [true, 0, ''], `#108 nothing cleared comes back: ${JSON.stringify(d7b.rows)}`);
      assert.ok(d7b.rows.some((r) => r.kind === 'popup' && r.text === 'Claude 5-hour limit at 95% — tap to inspect' && /Open/.test(r.meta)), `#108 a pop-up whose alert was not logged is listed: ${JSON.stringify(d7b.rows)}`);
      await step108(`document.getElementById('notif-modal-close').click()`);

      stage108 = '8';
      // 8. Phone, Sessions: under the top bar's bell, one column (8 px margins), above Search and New; a toast while it
      //    is open never covers it
      await load108(390, 844, true, { activeTab: 'pulse', theme: 'dark', themeUserSet: true });
      const p8 = await step108(`document.getElementById('mobile-push-btn').click()`);
      assert.ok(p8.open && p8.panel && p8.mobileBell && p8.dock, `#108 phone opened: ${JSON.stringify(p8)}`);
      assert.deepStrictEqual(
        {
          underBell: p8.panel.top >= p8.mobileBell.bottom && p8.panel.top - p8.mobileBell.bottom <= 14,
          column: p8.panel.left === 8 && p8.panel.right === 382,
          aboveDock: p8.panel.bottom <= p8.dock.top,
          noOverflow: p8.scrollW <= p8.vw
        },
        { underBell: true, column: true, aboveDock: true, noOverflow: true },
        `#108 phone place: ${JSON.stringify(p8)}`
      );
      const toast8 = await evalJs(`(async () => {
        const stack = document.getElementById('toast-stack');
        stack.textContent = '';
        window.__theoTestWs.showToast('Could not reach the PC holding that session. Try again once it is back online.');
        await ${frames108};
        await ${frames108};
        const panel = document.getElementById('notif-modal').getBoundingClientRect();
        const shown = Array.from(stack.querySelectorAll('.toast')).filter((t) => getComputedStyle(t).display !== 'none' && getComputedStyle(t).visibility !== 'hidden').map((t) => t.getBoundingClientRect());
        const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const out = { held: stack.classList.contains('is-held'), shown: shown.length, offPanel: shown.every((t) => !overlap(t, panel)), listed: Array.from(document.querySelectorAll('#notif-modal-body .notif-item-text')).some((el) => el.textContent.startsWith('Could not reach the PC holding')) };
        stack.textContent = '';
        return out;
      })()`);
      assert.ok(toast8.offPanel && (toast8.held || toast8.shown >= 1) && toast8.listed, `#108 a toast keeps off the open panel and is listed in it: ${JSON.stringify(toast8)}`);
      if (process.env.THEO_PWA_SHOT_DIR) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'bell-panel-phone.png'), Buffer.from(shot.data, 'base64'));
      }
      await step108(`document.getElementById('notif-modal-close').click()`);

      stage108 = '8a';
      // 8a. Going somewhere from the panel keeps Back in the app: an alert's row (the chat is set before the tab
      //     switch, so no entry of its own is pushed), a kept pop-up's Open, All push settings; each time Back returns
      //     to Sessions, never out of the app (the page before it is manifest.json)
      const nav8 = await evalJs(`(async () => {
        const settle = () => new Promise((r) => setTimeout(r, 300));
        const view = () => document.querySelector('.view-pane.active')?.dataset?.view || '';
        const where = () => ({ view: view(), path: location.pathname, tab: history.state?.theoTab || '', overlay: history.state?.overlay || '' });
        const log = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]');
        log.unshift({ id: 'theo-done-n108-x', tag: 'theo-done-n108-unread', threadId: 'n108-unread', provider: 'claude', tab: 'chat', title: '✓ Live — Bell panel build', body: 'Shipped.', ts: Date.now(), checked: false });
        localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(log));
        const out = {};
        document.getElementById('mobile-push-btn').click();
        await settle();
        document.querySelector('#notif-modal-body [data-notif-open="theo-done-n108-x"]').click();
        await settle();
        out.alertOpened = where();
        history.back();
        await settle();
        out.alertBack = where();
        window.__theoTestWs.showToast('Session finished: Bell panel build', { threadId: 'n108-unread', provider: 'claude', tab: 'chat' });
        document.getElementById('toast-stack').textContent = '';
        document.getElementById('mobile-push-btn').click();
        await settle();
        Array.from(document.querySelectorAll('#notif-modal-body .notif-item-row.is-nav')).find((r) => (r.querySelector('.notif-item-text')?.textContent || '') === 'Session finished: Bell panel build')?.click();
        await settle();
        out.popupOpened = where();
        history.back();
        await settle();
        out.popupBack = where();
        document.getElementById('mobile-push-btn').click();
        await settle();
        document.getElementById('notif-panel-gear').click();
        await settle();
        document.querySelector('#notif-panel-settings [data-notif-act="open-settings"]').click();
        await settle();
        out.settingsOpened = where();
        history.back();
        await settle();
        out.settingsBack = where();
        // A push opened while the panel is up (the app opens its chat without an entry of its own), then a plain close:
        // the panel's entry becomes the chat's, so Back still returns to Sessions inside the app
        document.getElementById('mobile-push-btn').click();
        await settle();
        window.__theoTestWs.applyNotificationNav({ threadId: 'n108-open', provider: 'antigravity', tab: 'chat', clicked: true });
        await settle();
        document.getElementById('notif-modal-close').click();
        await settle();
        out.pushClosed = where();
        history.back();
        await settle();
        out.pushBack = where();
        return out;
      })()`);
      assert.deepStrictEqual(
        {
          alertOpened: nav8.alertOpened.view,
          alertBack: [nav8.alertBack.view, nav8.alertBack.path],
          popupOpened: nav8.popupOpened.view,
          popupBack: [nav8.popupBack.view, nav8.popupBack.path],
          settingsOpened: nav8.settingsOpened.view,
          settingsBack: [nav8.settingsBack.view, nav8.settingsBack.path],
          pushClosed: [nav8.pushClosed.view, nav8.pushClosed.tab],
          pushBack: [nav8.pushBack.view, nav8.pushBack.path],
          noPanelEntryLeft: [nav8.alertOpened, nav8.alertBack, nav8.popupOpened, nav8.popupBack, nav8.settingsOpened, nav8.settingsBack, nav8.pushClosed, nav8.pushBack].map((w) => w.overlay)
        },
        {
          alertOpened: 'chat',
          alertBack: ['sessions', '/'],
          popupOpened: 'chat',
          popupBack: ['sessions', '/'],
          settingsOpened: 'analytics',
          settingsBack: ['sessions', '/'],
          pushClosed: ['chat', 'chat'],
          pushBack: ['sessions', '/'],
          noPanelEntryLeft: ['', '', '', '', '', '', '', '']
        },
        `#108 going somewhere from the panel keeps Back in the app: ${JSON.stringify(nav8)}`
      );

      stage108 = '8b';
      // 8b. Tablet (820 px) and a phone in landscape (844 x 390): under the top bar's bell, 380 px wide, right edge on
      //     the bell's, inside the screen and above Search and New; three toasts beside a short panel never reach it
      const toastsBeside108 = `(async () => {
        const stack = document.getElementById('toast-stack');
        stack.textContent = '';
        for (const m of ['Sent to Theo. The PC is running it now.', 'Copied the session link', 'Synced with the PC']) window.__theoTestWs.showToast(m);
        await ${frames108};
        await ${frames108};
        const panel = document.getElementById('notif-modal').getBoundingClientRect();
        const shown = Array.from(stack.querySelectorAll('.toast')).filter((t) => getComputedStyle(t).display !== 'none' && getComputedStyle(t).visibility !== 'hidden').map((t) => t.getBoundingClientRect());
        const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const out = { held: stack.classList.contains('is-held'), shown: shown.length, offPanel: shown.every((t) => !overlap(t, panel)) };
        stack.textContent = '';
        return out;
      })()`;
      for (const [w108, h108] of [[820, 1180], [844, 390]]) {
        await load108(w108, h108, true, { activeTab: 'pulse', theme: 'dark', themeUserSet: true });
        const t8 = await step108(`document.getElementById('mobile-push-btn').click()`);
        assert.ok(t8.open && t8.panel && t8.mobileBell, `#108 ${w108}x${h108} opened: ${JSON.stringify(t8)}`);
        const footTop = t8.dock && t8.dock.top > h108 / 2 ? t8.dock.top : h108;
        assert.deepStrictEqual(
          {
            underBell: t8.panel.top >= t8.mobileBell.bottom && t8.panel.top - t8.mobileBell.bottom <= 14,
            width: t8.panel.right - t8.panel.left,
            onBellEdge: Math.abs(t8.panel.right - t8.mobileBell.right) <= 1,
            inside: t8.panel.left >= 12 && t8.panel.right <= w108 - 12 && t8.panel.bottom <= footTop,
            noOverflow: t8.scrollW <= t8.vw
          },
          { underBell: true, width: 380, onBellEdge: true, inside: true, noOverflow: true },
          `#108 ${w108}x${h108} place: ${JSON.stringify(t8)}`
        );
        const beside8 = await evalJs(toastsBeside108);
        assert.ok(beside8.offPanel && (beside8.held || beside8.shown >= 1), `#108 ${w108}x${h108} toasts keep off a short panel: ${JSON.stringify(beside8)}`);
        await step108(`document.getElementById('notif-modal-close').click()`);
      }

      stage108 = '9';
      // 9. Phone, chat tab (no top bar): More > Alerts & Push opens it under the More button; the pop-ups survive the
      //    reload a new version makes (this tab's own list)
      // A Clear all made in another tab (its stamp in localStorage): this tab's pop-ups from before it are left out,
      // later ones stay, and the same words again start a new entry rather than reviving the cleared one
      await load108(390, 844, true, { activeTab: 'chat', selectedThreadId: 'n108-open', openEditorTabs: ['n108-open'], theme: 'dark', themeUserSet: true }, `
        const T = Date.now() - 5000;
        // 'Before the clear' first and under a minute old: the same words again would merge into it, but must not
        const kept = [{ id: 'popup-n108-before', text: 'Before the clear', ts: T - 5000, n: 1 }, { id: 'popup-n108-after', text: 'After the clear', ts: T + 3000, n: 1 }];
        sessionStorage.setItem('theo_toast_history_v1', JSON.stringify(kept));
        localStorage.setItem('theo_notif_cleared_at_v1', String(T));`);
      const p9 = await step108(`
        document.getElementById('btn-chat-more').click();
        await ${frames108};
        document.getElementById('btn-chat-more-alerts').click()`);
      assert.ok(p9.open && p9.more && !p9.mobileBell, `#108 chat tab opened without a bell: ${JSON.stringify(p9)}`);
      assert.deepStrictEqual(
        { underMore: p9.panel.top >= p9.more.bottom && p9.panel.top - p9.more.bottom <= 14, column: p9.panel.left === 8 && p9.panel.right === 382, kept: p9.rows.some((r) => r.kind === 'popup' && r.text === 'After the clear') },
        { underMore: true, column: true, kept: true },
        `#108 chat tab place and kept pop-ups: ${JSON.stringify(p9)}`
      );
      const stamp9 = { after: p9.rows.some((r) => r.text === 'After the clear'), before: p9.rows.some((r) => r.text === 'Before the clear') };
      const p9b = await step108(`window.__theoTestWs.showToast('Before the clear'); document.getElementById('toast-stack').textContent = ''`);
      const again9 = p9b.rows.filter((r) => r.text === 'Before the clear');
      assert.deepStrictEqual(
        { ...stamp9, againOnce: again9.length === 1, notCounted: again9.every((r) => !/times/.test(r.meta)) },
        { after: true, before: false, againOnce: true, notCounted: true },
        `#108 another tab's Clear all: ${JSON.stringify({ stamp9, again9 })}`
      );
      await step108(`document.getElementById('notif-modal-close').click()`);

      // 10. Phone, Pulse. (a) A request shown by its push (id app-<request>) and by the state frame (id = its session's
      //     tag) is that alert once; an earlier request of the session, ten minutes before, is its only record and stays.
      stage108 = '10';
      await load108(390, 844, true, { activeTab: 'pulse', theme: 'dark', themeUserSet: true }, `
        localStorage.removeItem('theo_notif_cleared_at_v1');
        const now = Date.now();
        const req = (id) => ({ id, tag: 'theo-app-n108-q', threadId: 'n108-q', provider: 'claude', tab: 'chat' });
        sessionStorage.setItem('theo_toast_history_v1', JSON.stringify([
          { id: 'popup-n108-req-frame', text: 'Approval Needed (Docs): Bash, from the frame', ts: now - 2000, n: 1, nav: req('theo-app-n108-q') },
          { id: 'popup-n108-req-push', text: 'Approval Needed (Docs): Bash, from the push', ts: now - 4000, n: 1, nav: req('app-r108') },
          { id: 'popup-n108-req-old', text: 'Question (Docs): which folder?', ts: now - 600000, n: 1, nav: req('theo-app-n108-q') }
        ]));
        const log = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]').filter((x) => x && x.tag !== 'theo-app-n108-q');
        log.unshift({ id: 'theo-app-n108-q', tag: 'theo-app-n108-q', threadId: 'n108-q', provider: 'claude', tab: 'chat', title: 'Approval Needed · Docs', body: 'Bash', ts: now - 4000, checked: false });
        localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(log));`);
      const r10 = await step108(`document.getElementById('mobile-push-btn').click()`);
      assert.deepStrictEqual(
        {
          alert: r10.rows.some((r) => r.kind === 'alert' && r.key === 'theo-app-n108-q'),
          earlier: r10.rows.some((r) => r.kind === 'popup' && r.text === 'Question (Docs): which folder?'),
          sameRequest: r10.rows.filter((r) => r.kind === 'popup' && r.text.startsWith('Approval Needed (Docs)')).length
        },
        { alert: true, earlier: true, sameRequest: 0 },
        `#108 a request's push and frame pop-ups are its alert, an earlier request stays: ${JSON.stringify(r10.rows)}`
      );
      // (b) A push that opens a chat while the panel is up (the phone's top bar goes): the panel moves under the
      //     chat's More button at once
      const moved10 = await step108(`
        window.__theoTestWs.applyNotificationNav({ threadId: 'n108-open', provider: 'antigravity', tab: 'chat', clicked: true });
        await new Promise((r) => setTimeout(r, 300))`);
      assert.ok(moved10.open && moved10.more && !moved10.mobileBell && moved10.panel.top >= moved10.more.bottom && moved10.panel.top - moved10.more.bottom <= 14, `#108 the panel follows a layout change while open: ${JSON.stringify(moved10)}`);
      //     Back then closes the panel and the chat keeps an entry of its own: a second Back returns to Sessions, inside
      //     the app (it went below Pulse's entry, out of the app, before)
      const back10 = await evalJs(`(async () => {
        const settle = () => new Promise((r) => setTimeout(r, 300));
        const view = () => document.querySelector('.view-pane.active')?.dataset?.view || '';
        history.back();
        await settle();
        const first = { open: !document.getElementById('notif-modal').hidden, view: view(), tab: history.state?.theoTab || '' };
        history.back();
        await settle();
        return { first, second: { view: view(), path: location.pathname } };
      })()`);
      assert.deepStrictEqual(back10, { first: { open: false, view: 'chat', tab: 'chat' }, second: { view: 'sessions', path: '/' } }, `#108 Back after a push opened a chat behind the panel: ${JSON.stringify(back10)}`);
      // (c) Back on Pulse, a tap on a bottom tab while the panel is open: the press closes the panel and the same tap
      //     switches the tab before the panel's step back has landed; the tab still gets its own entry, and Back
      //     returns to Sessions inside the app
      const tab10 = await evalJs(`(async () => {
        const settle = () => new Promise((r) => setTimeout(r, 300));
        const view = () => document.querySelector('.view-pane.active')?.dataset?.view || '';
        if (view() !== 'sessions') { history.back(); await settle(); }
        const start = { view: view(), tab: history.state?.theoTab || '' };
        document.getElementById('mobile-push-btn').click();
        await settle();
        const dockBtn = document.querySelector('[data-phone-go="workspaces"]');
        dockBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }));
        dockBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'touch' }));
        dockBtn.click();
        await settle();
        const switched = { view: view(), tab: history.state?.theoTab || '', overlay: history.state?.overlay || '', open: !document.getElementById('notif-modal').hidden };
        history.back();
        await settle();
        const back = { view: view(), path: location.pathname, overlay: history.state?.overlay || '' };
        return { start, switched, back };
      })()`);
      assert.deepStrictEqual(
        { start: tab10.start.view, switched: tab10.switched, back: tab10.back },
        { start: 'sessions', switched: { view: 'workspaces', tab: 'workspaces', overlay: '', open: false }, back: { view: 'sessions', path: '/', overlay: '' } },
        `#108 a tab tapped through the open panel keeps Back in the app: ${JSON.stringify(tab10)}`
      );
      // (d) The press that closes the panel opens another overlay (the search palette): its entry is made once the
      //     panel's step has landed, and Back closes the palette with the view where it was. (e) A session opened in
      //     the same task as a plain close gets its own entry, and Back returns to Sessions.
      const more10 = await evalJs(`(async () => {
        const settle = () => new Promise((r) => setTimeout(r, 300));
        const view = () => document.querySelector('.view-pane.active')?.dataset?.view || '';
        const out = {};
        document.getElementById('mobile-push-btn').click();
        await settle();
        const cmdBtn = document.getElementById('mobile-cmd-btn');
        cmdBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }));
        cmdBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'touch' }));
        cmdBtn.click();
        await settle();
        out.palette = { open: !document.getElementById('cmd-modal').hidden, overlay: history.state?.overlay || '', panel: !document.getElementById('notif-modal').hidden };
        history.back();
        await settle();
        out.paletteBack = { open: !document.getElementById('cmd-modal').hidden, view: view(), path: location.pathname, overlay: history.state?.overlay || '' };
        document.getElementById('mobile-push-btn').click();
        await settle();
        document.getElementById('notif-modal-close').click();
        window.__theoTestWs.applyNotificationNav({ threadId: 'n108-open', provider: 'antigravity', tab: 'chat', clicked: true });
        await settle();
        out.sameTask = { view: view(), tab: history.state?.theoTab || '', overlay: history.state?.overlay || '' };
        history.back();
        await settle();
        out.sameTaskBack = { view: view(), path: location.pathname };
        return out;
      })()`);
      assert.deepStrictEqual(
        more10,
        {
          palette: { open: true, overlay: 'cmd-modal', panel: false },
          paletteBack: { open: false, view: 'sessions', path: '/', overlay: '' },
          sameTask: { view: 'chat', tab: 'chat', overlay: '' },
          sameTaskBack: { view: 'sessions', path: '/' }
        },
        `#108 an overlay or a session opened as the panel closes keeps Back right: ${JSON.stringify(more10)}`
      );
      // (f) A turn end's pop-up whose alert was replaced by a stalled alert of the same session stays (only turn-end
      //     and unread alerts make a turn end's pop-up an echo)
      const stall10 = await step108(`
        const log = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]');
        log.unshift({ id: 'stalled-n108-s', tag: 'theo-stalled-n108-s', threadId: 'n108-s', provider: 'claude', tab: 'chat', title: 'Stalled Session · Docs', body: 'No progress for 20 min.', ts: Date.now(), checked: false });
        localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(log));
        window.__theoTestWs.showToast('✓ Done (Docs): the turn before it stalled', { id: 'done-n108-s-3', tag: 'theo-done-n108-s', threadId: 'n108-s', provider: 'claude', tab: 'chat' });
        document.getElementById('toast-stack').textContent = '';
        document.getElementById('mobile-push-btn').click()`);
      assert.ok(
        stall10.rows.some((r) => r.kind === 'alert' && r.key === 'stalled-n108-s') && stall10.rows.some((r) => r.kind === 'popup' && r.text === '✓ Done (Docs): the turn before it stalled'),
        `#108 a stalled alert never hides a turn end's only pop-up: ${JSON.stringify(stall10.rows)}`
      );
      // (g) A step back whose popstate never comes is given up after 3 s and what it held is made then: a tab tapped
      //     through the panel still gets its entry
      const giveUp10 = await evalJs(`(async () => {
        const view = () => document.querySelector('.view-pane.active')?.dataset?.view || '';
        const realBack = History.prototype.back;
        history.back = function () {};
        try {
          const dockBtn = document.querySelector('[data-phone-go="workspaces"]');
          dockBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' }));
          dockBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerType: 'touch' }));
          dockBtn.click();
          const held = { view: view(), tab: history.state?.theoTab || '', open: !document.getElementById('notif-modal').hidden };
          await new Promise((r) => setTimeout(r, 3300));
          return { held, after: { view: view(), tab: history.state?.theoTab || '', overlay: history.state?.overlay || '' } };
        } finally {
          delete history.back;
          if (history.back !== realBack) history.back = realBack;
        }
      })()`);
      assert.deepStrictEqual(
        giveUp10,
        { held: { view: 'workspaces', tab: 'sessions', open: false }, after: { view: 'workspaces', tab: 'workspaces', overlay: '' } },
        `#108 a step that never lands is given up and its held push made: ${JSON.stringify(giveUp10)}`
      );

      console.log('[PASS] Adversarial #108: the bell opens a notifications panel beside it (on the desktop status bar\'s bell 6 px in from the sidebar, under a phone\'s top-bar bell in one column above the tabs, under a tablet\'s or landscape phone\'s bell at 380 px, under the chat\'s More button), the next press, a press outside, Escape and Back close it (focus back to the bell, no dead Back entry left); the head counts what its bell counts; every pop-up is kept after it goes, as text, repeats as one entry, one whose alert is listed only as that alert, one whose alert was never logged or was replaced by a later one still listed, a pairing code never kept; unread alerts first; a pop-up\'s Open (click or Enter) opens its session; going somewhere from the panel, or a push opened while it is up, keeps Back in the app; the gear shows push settings; Clear all empties alerts, pop-ups and the service worker copy, clears the badge, nothing comes back, and another tab\'s Clear all hides this tab\'s older pop-ups; a toast never covers the open panel)');
    } catch (err) {
      // Name the step a failure happened in (a navigation or an eval error carries no step of its own).
      err.message = `#108 step ${stage108}: ${err.message}`;
      throw err;
    } finally {
      srv.mockStatePayload = prevState108;
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        document.getElementById('notif-modal-close')?.click();
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); sessionStorage.removeItem('theo_toast_history_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_remote_notifications_v1');
        localStorage.removeItem('theo_remote_checked_notifs_v1');
        localStorage.removeItem('theo_notif_cleared_at_v1');
        return true;
      })()`).catch(() => {});
    }
  }
};
