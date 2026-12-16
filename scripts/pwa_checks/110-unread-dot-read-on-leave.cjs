'use strict';

// Adversarial #110: the unread dot is bright, and leaving an unread session marks it read (owner 2026-12-12: "the
// faded orange dot in theo pwa doesnt make sense, i want it to be bright and once i tap on it and then tap elsewhere
// it should go back to being a faded gray"). Taps here are real (trusted) mouse presses.
//   1. An unread session's dot (sidebar row and tab) is full strength in the --claude colour: it had inherited the base
//      dot's 0.45 opacity. The open session keeps its bright dot while it is shown.
//   2. A move the app makes by itself (a push opened without a tap), even right after an unrelated press, is not the
//      owner leaving: the session stays unread and nothing is sent.
//   3. Another tab pressed: the session left is read in the same paint (its row's dot the faded gray open dot, its
//      tab's dot gone) and its PC gets Mark as Read's command at once (one, naming it). The session now shown stays
//      bright.
//   4. A session passed over (shown under 0.7 s, as Ctrl+Tab does) stays unread.
//   5. Mark as Unread on the session shown is kept when the owner leaves it.
//   6. Leaving for Settings, for Home, or (phone) Back to the Sessions list reads it the same way; the card is drawn
//      read.
//   7. A change while the page is hidden is not a tap: the session stays unread, nothing is sent.
//   8. A PC snapshot from before the marks keeps the rows read.
//   9. A session of a PC shown offline is read here, and no command is queued for that PC.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, baseUrl, sleep }) {
    const now110 = Date.now();
    const id110 = (n) => `11000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
    const row110 = (n, extra = {}) => ({
      id: id110(n),
      title: `Dot110 ${n}`,
      provider: 'claude',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      open: true,
      updatedAt: Math.floor(now110 / 1000) - 60 * n,
      lastWorkedAt: now110 - 60000 * n,
      deviceId: 'pc110',
      ...extra
    });
    const unread110 = { unread: true, dot: 'unread' };
    // 3 is read; every other session is unread.
    const rows110 = [1, 2, 3, 4, 5, 6].map((n) => (n === 3 ? row110(n) : row110(n, unread110)));
    const snap110 = {
      generatedAt: now110,
      device: { id: 'pc110', name: 'Host110', role: 'host' },
      devices: [{ id: 'pc110', name: 'Host110', online: true, local: true, sessionCount: 6, lastSeen: now110 }],
      providers: { antigravity: { signedIn: false, accounts: [] }, claude: { signedIn: true, accounts: [] } },
      groups: [],
      workspaces: [],
      approvals: [],
      rows: rows110
    };
    const threads110 = {};
    for (const n of [1, 2, 3, 4, 5, 6]) {
      threads110[id110(n)] = {
        id: id110(n),
        provider: 'claude',
        title: `Dot110 ${n}`,
        messages: [{ id: `${id110(n)}-a`, role: 'assistant', createdAt: new Date(now110 - 120000).toISOString(), text: 'Done.' }]
      };
    }
    const tabs110 = [1, 2, 3, 4, 5, 6].map(id110);
    // Longer than the 0.7 s a session must be on screen to count as seen.
    const DWELL110 = 900;
    // Time for a sent command to reach the test's quarantine hook.
    const SETTLE110 = 250;
    const tabSel110 = (n) => `#ide-editor-tabs > .ide-editor-tab[data-editor-tab-id="${id110(n)}"]`;
    const rowSel110 = (n) => `#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${id110(n)}"]`;
    // Where a real press lands: the point must hit the element (nothing covering it).
    const pointOf110 = async (sel) => {
      const pt = await evalJs(`((sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const x = Math.round(r.left + Math.min(24, r.width / 2));
        const y = Math.round(r.top + r.height / 2);
        const hit = document.elementFromPoint(x, y);
        return hit && (hit === el || el.contains(hit)) ? { x, y } : null;
      })(${JSON.stringify(sel)})`);
      assert.ok(pt, `#110 ${sel} is drawn and can be pressed`);
      return pt;
    };
    const pressAt110 = async (pt, button = 'left') => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y, button: 'none' }, sessionId);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button, clickCount: 1 }, sessionId);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button, clickCount: 1 }, sessionId);
    };
    const press110 = async (sel, button = 'left') => pressAt110(await pointOf110(sel), button);
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((s, threads, tabs) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: tabs[0],
          lastReplyThreadId: tabs[0],
          openEditorTabs: tabs,
          theme: 'dark',
          themeUserSet: true,
          desktopWorkbenchBootV92: true,
          sidebarCollapsed: false
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: s, snapshot: s, threads, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(snap110)}, ${JSON.stringify(threads110)}, ${JSON.stringify(tabs110)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      const bootDeadline110 = Date.now() + 8000;
      while (Date.now() < bootDeadline110) {
        const n = await evalJs(`document.querySelectorAll('#ide-editor-tabs > .ide-editor-tab[data-editor-tab-id^="11000000"]').length`).catch(() => 0);
        if (n >= tabs110.length) break;
        await sleep(100);
      }
      await evalJs(`(() => {
        window.__sent110 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => { window.__sent110.push(cmd); return { ok: true, mode: 'quarantined' }; };
        return true;
      })()`);
      // What is on screen now, with no redraw of its own (the move's own paint is what is read).
      const look110 = () =>
        evalJs(`(() => {
          const num = (id) => Number(String(id || '').slice(-2));
          const probe = (v) => {
            const el = document.createElement('span');
            el.style.background = 'var(' + v + ')';
            document.body.appendChild(el);
            const c = getComputedStyle(el).backgroundColor;
            el.remove();
            return c;
          };
          const claude = probe('--claude');
          const muted = probe('--text-muted');
          const dotOf = (el) => {
            if (!el) return null;
            const cs = getComputedStyle(el);
            return { cls: el.className, opacity: Number(cs.opacity), bg: cs.backgroundColor, shown: cs.display !== 'none' };
          };
          const rows = {};
          for (const row of document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session^="11000000"]')) {
            rows[num(row.dataset.ideOpenSession)] = { unread: row.classList.contains('is-unread'), dot: dotOf(row.querySelector('.ide-dot')) };
          }
          const tabs = {};
          for (const tab of document.querySelectorAll('#ide-editor-tabs > .ide-editor-tab[data-editor-tab-id^="11000000"]')) {
            tabs[num(tab.dataset.editorTabId)] = { active: tab.classList.contains('active'), dot: dotOf(tab.querySelector(':scope > .ide-dot')) };
          }
          const cards = {};
          for (const card of document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="11000000"]')) {
            cards[num(card.dataset.sessionId)] = card.querySelector('.sess-status-dot')?.className || '';
          }
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return { claude, muted, rows, tabs, cards, sel: num(prefs.selectedThreadId), view: prefs.activeTab };
        })()`);
      // The Mark as Read / Unread commands sent since the last call (after SETTLE110 for the last one to arrive).
      const sent110 = async () => {
        await sleep(SETTLE110);
        return evalJs(`(() => {
          const num = (id) => Number(String(id || '').slice(-2));
          const sent = (window.__sent110 || [])
            .filter((c) => c && c.type === 'sessionAction' && c.action === 'unread')
            .map((c) => ({
              ids: (Array.isArray(c.ids) ? c.ids : [c.threadId]).map(num),
              to: c.targetDeviceId || '',
              value: c.value,
              // As #88 reads it: the session named as id arrives as threadId, and workspace '' is not sent on.
              id: num(c.threadId)
            }));
          window.__sent110 = [];
          return sent;
        })()`);
      };
      const cmd110 = (n) => ({ ids: [n], to: 'pc110', value: false, id: n });
      const isBright110 = (dot, s) => Boolean(dot && dot.shown && /\bunread\b/.test(dot.cls) && dot.opacity === 1 && dot.bg === s.claude);
      const isFadedGray110 = (dot, s) => Boolean(dot && dot.shown && /\bopen\b/.test(dot.cls) && dot.opacity > 0 && dot.opacity < 0.7 && dot.bg === s.muted);

      // 1. Bright at boot: the shown session's row and tab, and another unread tab; a read open row is faded gray.
      const boot110 = await look110();
      assert.strictEqual(boot110.sel, 1, `#110 session 1 is shown at boot: ${JSON.stringify(boot110)}`);
      assert.ok(isBright110(boot110.rows[1]?.dot, boot110), `#110 the shown unread session's row dot is full strength in --claude: ${JSON.stringify(boot110.rows[1])} vs ${boot110.claude}`);
      assert.ok(isBright110(boot110.tabs[1]?.dot, boot110), `#110 its tab dot is full strength: ${JSON.stringify(boot110.tabs[1])}`);
      assert.ok(isBright110(boot110.tabs[2]?.dot, boot110), `#110 another unread tab's dot is full strength: ${JSON.stringify(boot110.tabs[2])}`);
      assert.ok(isFadedGray110(boot110.rows[3]?.dot, boot110), `#110 a read open session's row dot is the faded gray one: ${JSON.stringify(boot110.rows[3])}`);
      await sleep(DWELL110);
      await evalJs('window.__theoTestWs?.renderSidebar?.()');
      const still110 = await look110();
      assert.ok(still110.rows[1]?.unread && isBright110(still110.rows[1]?.dot, still110), `#110 while shown the session keeps its bright dot: ${JSON.stringify(still110.rows[1])}`);
      assert.deepStrictEqual(await sent110(), [], '#110 showing a session sends nothing');

      // 2. An unrelated press, then the app opens a push by itself: 1 stays unread, nothing is sent.
      await press110('#chat-stream');
      await evalJs(`window.__theoTestWs.applyNotificationNav({ threadId: ${JSON.stringify(id110(2))}, tab: 'chat', provider: 'claude' })`);
      await sleep(SETTLE110);
      const auto110 = await look110();
      assert.strictEqual(auto110.sel, 2, `#110 the push opened session 2: ${JSON.stringify(auto110)}`);
      assert.ok(auto110.rows[1]?.unread && isBright110(auto110.rows[1]?.dot, auto110), `#110 a move the app made by itself leaves the session unread: ${JSON.stringify(auto110.rows[1])}`);
      assert.deepStrictEqual(await sent110(), [], '#110 a move the app made by itself sends nothing');

      // 3. The owner presses tab 1: 2 (shown long enough) is read in the same paint, 1 is shown and stays bright.
      await sleep(DWELL110);
      await press110(tabSel110(1));
      const left110 = await look110();
      assert.strictEqual(left110.sel, 1, '#110 session 1 is shown');
      assert.ok(!left110.rows[2]?.unread && isFadedGray110(left110.rows[2]?.dot, left110), `#110 the session left reads read with the faded gray dot: ${JSON.stringify(left110.rows[2])}`);
      assert.strictEqual(left110.tabs[2]?.dot, null, `#110 its tab has no unread dot: ${JSON.stringify(left110.tabs[2])}`);
      assert.ok(left110.rows[1]?.unread && isBright110(left110.rows[1]?.dot, left110), `#110 the session now shown keeps its bright dot: ${JSON.stringify(left110.rows[1])}`);
      assert.deepStrictEqual(await sent110(), [cmd110(2)], '#110 leaving it sends Mark as Read to its PC for that session only');

      // 4. Passed over: 4 is shown for a moment on the way to 3 (1 was shown long enough). Both presses go back to back.
      await sleep(DWELL110);
      const pt4 = await pointOf110(tabSel110(4));
      const pt3 = await pointOf110(tabSel110(3));
      await pressAt110(pt4);
      await pressAt110(pt3);
      const passed110 = await look110();
      assert.strictEqual(passed110.sel, 3, '#110 session 3 is shown');
      assert.ok(!passed110.rows[1]?.unread, `#110 session 1, shown long enough, is read: ${JSON.stringify(passed110.rows[1])}`);
      assert.ok(passed110.rows[4]?.unread && isBright110(passed110.rows[4]?.dot, passed110), `#110 a session passed over stays unread and bright: ${JSON.stringify(passed110.rows[4])}`);
      assert.deepStrictEqual(await sent110(), [cmd110(1)], '#110 only the session shown long enough is marked');

      // 5. Mark as Unread on the session shown (3), then the owner leaves it: it stays unread.
      await press110(rowSel110(3), 'right');
      await press110('#ide-context-menu:not([hidden]) [data-menu-page="organize"]');
      await press110('#ide-context-menu:not([hidden]) [data-sess-act="unread"]');
      await sleep(DWELL110);
      const markUnread110 = await look110();
      assert.ok(markUnread110.rows[3]?.unread, `#110 Mark as Unread on the shown session reads unread: ${JSON.stringify(markUnread110.rows[3])}`);
      const markSent110 = await sent110();
      assert.ok(
        markSent110.length === 1 && markSent110[0].value === true && markSent110[0].id === 3,
        `#110 Mark as Unread sends its own command: ${JSON.stringify(markSent110)}`
      );
      await press110(tabSel110(4));
      await sleep(SETTLE110);
      const kept110 = await look110();
      assert.strictEqual(kept110.sel, 4, '#110 session 4 is shown');
      assert.ok(kept110.rows[3]?.unread && isBright110(kept110.rows[3]?.dot, kept110), `#110 Mark as Unread is kept when the owner leaves the session: ${JSON.stringify(kept110.rows[3])}`);
      assert.deepStrictEqual(await sent110(), [], '#110 leaving a session marked unread sends nothing');

      // 6a. Leaving for Settings.
      await sleep(DWELL110);
      await press110('#rail-settings-btn');
      const view110 = await look110();
      assert.strictEqual(view110.view, 'analytics', '#110 Settings is shown');
      assert.ok(!view110.rows[4]?.unread, `#110 leaving for Settings reads the session: ${JSON.stringify(view110.rows[4])}`);
      assert.deepStrictEqual(await sent110(), [cmd110(4)], '#110 one Mark as Read for the session left for Settings');

      // 6b. Back through the sidebar row of 5, then Home (a press, then Home opens).
      await press110(rowSel110(5));
      const back110 = await look110();
      assert.strictEqual(back110.view, 'chat', '#110 a row press goes back to the chat view');
      assert.strictEqual(back110.sel, 5, '#110 session 5 is shown');
      assert.ok(back110.rows[5]?.unread, '#110 session 5 is unread while shown');
      await sleep(DWELL110);
      await press110('#chat-stream');
      await evalJs('window.__theoTestWs.openHomeTab()');
      const home110 = await look110();
      assert.ok(!home110.rows[5]?.unread, `#110 leaving for Home reads the session: ${JSON.stringify(home110.rows[5])}`);
      assert.deepStrictEqual(await sent110(), [cmd110(5)], '#110 one Mark as Read for the session left for Home');

      // 7. Hidden page: 6 is shown long enough, a press is fresh, and the move comes while the page is hidden.
      await press110(tabSel110(6));
      await sleep(DWELL110);
      await press110('#chat-stream');
      await evalJs(`(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        try { document.querySelector(${JSON.stringify(tabSel110(1))}).click(); } finally { delete document.visibilityState; }
        return document.visibilityState;
      })()`);
      await sleep(SETTLE110);
      const hidden110 = await look110();
      assert.strictEqual(hidden110.sel, 1, '#110 session 1 is shown');
      assert.ok(hidden110.rows[6]?.unread && isBright110(hidden110.rows[6]?.dot, hidden110), `#110 a change while the page is hidden leaves the session unread: ${JSON.stringify(hidden110.rows[6])}`);
      assert.deepStrictEqual(await sent110(), [], '#110 a change while the page is hidden sends nothing');

      // 8. A PC snapshot from before the marks still says unread: the rows marked here stay read.
      await evalJs(`((rows) => {
        window.__theoIngestHostState({
          device: { id: 'pc110', name: 'Host110', online: true }, deviceId: 'pc110', deviceName: 'Host110', online: true,
          generatedAt: Date.now(), groups: [], workspaces: [], approvals: [], rows
        }, 'pc110');
        return true;
      })(${JSON.stringify(rows110)})`);
      await sleep(200);
      await evalJs('window.__theoTestWs?.renderSidebar?.()');
      const stale110 = await look110();
      assert.ok([1, 2, 4, 5].every((n) => stale110.rows[n] && !stale110.rows[n].unread), `#110 a PC snapshot from before the marks keeps them read: ${JSON.stringify(stale110.rows)}`);
      assert.ok(stale110.rows[6]?.unread, '#110 the session left while hidden is still unread');
      assert.deepStrictEqual(await sent110(), [], '#110 the stale snapshot sends nothing');

      // 9. The PC shown offline: 6 is read here when left, and nothing is queued for that PC.
      await press110(tabSel110(6));
      assert.strictEqual(await evalJs(`window.__theoTestWs.setFleetDeviceOnline('pc110', false)`), true, '#110 the PC is in the fleet list');
      await sleep(DWELL110);
      await press110(tabSel110(3));
      await sleep(SETTLE110);
      const offline110 = await look110();
      assert.strictEqual(offline110.sel, 3, '#110 session 3 is shown');
      assert.ok(!offline110.rows[6]?.unread, `#110 a session of an offline PC is read here when left: ${JSON.stringify(offline110.rows[6])}`);
      assert.deepStrictEqual(await sent110(), [], '#110 no Mark as Read is queued for an offline PC');
      await evalJs(`window.__theoTestWs.setFleetDeviceOnline('pc110', true)`);

      // 6c. Phone: 3 (unread again) shown, then Back to the Sessions list; the card is drawn read.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await sleep(DWELL110);
      await evalJs(`(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: { theoTab: 'sessions' } })); return true; })()`);
      await sleep(SETTLE110);
      const list110 = await look110();
      assert.strictEqual(list110.view, 'sessions', '#110 Back shows the Sessions list');
      assert.ok(list110.cards[3] !== undefined && !/\bunread\b/.test(list110.cards[3]), `#110 the session left by Back is drawn read there: ${JSON.stringify(list110.cards)}`);
      assert.deepStrictEqual(await sent110(), [cmd110(3)], '#110 one Mark as Read for the session left by Back');

      console.log('[PASS] Adversarial #110: the unread dot is full strength (row and tab, kept while shown); a tap elsewhere (another tab, Settings, Home, the phone Back to the Sessions list) reads the session left in the same paint with the faded gray dot and sends one Mark as Read to its PC at once (none to an offline PC); a move the app makes by itself, a session passed over, one left while the page is hidden, and one the owner marked unread stay unread; a stale PC snapshot keeps the marks');
    } finally {
      await evalJs(`(() => {
        try { delete document.visibilityState; } catch {}
        try { window.__theoTestWs?.setFleetDeviceOnline?.('pc110', true); } catch {}
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        window.__sent110 = [];
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 650, button: 'none' }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
