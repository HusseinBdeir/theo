'use strict';

// Adversarial #115: on the phone Sessions list a closed tab's card shows closed and sits below the open ones (owner
// 2026-12-12: "The tabs that are closed arent visually showing closed on the phone. They still show the grey dot and
// they arent on the bottom they still show next to the open tabs"). The desktop sidebar has done both since #90.
//   1. Order, as #90's desktop tree: pinned first, then each open parent or standalone card (a tab in this window's strip, or open
//      in VS Code and not closed here) above closed roots, each band by last worked. Children stay
//      with their parent. A custom group sorts the same way.
//   2. The dot: an open idle card keeps the gray dot; a closed card has none, and the dot's place is kept so the
//      titles stay in line. A status dot (unread here) still shows on a closed card.
//   3. Close Tab on a card takes its dot away at once and drops it among the closed ones by its age once the owner
//      stops closing (the order holds 1.5 s after the last Close Tab, so a quick second tap lands where aimed).
//   4. Tapping a closed card opens it; Back to the list finds it in the open band with the gray dot.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, baseUrl, sleep }) {
    const now115 = Date.now();
    const id115 = (n) => `15000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
    // n minutes since last worked; no row is open in VS Code unless it says so.
    const row115 = (n, extra = {}) => ({
      id: id115(n),
      title: `Order115 ${n}`,
      provider: 'claude',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      open: false,
      updatedAt: Math.floor(now115 / 1000) - 60 * n,
      lastWorkedAt: now115 - 60000 * n,
      deviceId: 'pc115',
      ...extra
    });
    // As #90: 3 is pinned and closed; 4, 5, 7 and 11 have tabs; 7 is linked under the closed 6; 8 is open in VS Code
    // only; 10 and 11 are in a custom group. 2 is closed and unread.
    const rows115 = [
      row115(1),
      row115(2, { unread: true, dot: 'unread' }),
      row115(3, { pinned: true, pinnedAt: now115 - 3600000 }),
      row115(4),
      row115(5),
      row115(6),
      row115(7, { parentId: id115(6) }),
      row115(8, { open: true }),
      row115(9),
      row115(10, { group: 'g115' }),
      row115(11, { group: 'g115' })
    ];
    const snap115 = {
      generatedAt: now115,
      device: { id: 'pc115', name: 'Host115', role: 'host' },
      devices: [{ id: 'pc115', name: 'Host115', online: true, local: true, sessionCount: rows115.length, lastSeen: now115 }],
      providers: { antigravity: { signedIn: false, accounts: [] }, claude: { signedIn: true, accounts: [] } },
      groups: [{ id: 'g115', name: 'Group115', collapsed: false }],
      workspaces: [],
      approvals: [],
      rows: rows115
    };
    const threads115 = {};
    for (const r of rows115) {
      threads115[r.id] = {
        id: r.id,
        provider: 'claude',
        title: r.title,
        messages: [{ id: `${r.id}-a`, role: 'assistant', createdAt: new Date(r.lastWorkedAt).toISOString(), text: 'Done.' }]
      };
    }
    const tabs115 = [4, 5, 7, 11].map(id115);
    const cardSel115 = (n) => `#sessions-full-list .session-card[data-session-id="${id115(n)}"]`;
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((s, threads, tabs) => {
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
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: s, snapshot: s, threads, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(snap115)}, ${JSON.stringify(threads115)}, ${JSON.stringify(tabs115)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      const bootDeadline115 = Date.now() + 8000;
      while (Date.now() < bootDeadline115) {
        const n = await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="15000000"]').length`).catch(() => 0);
        if (n >= rows115.length) break;
        await sleep(100);
      }
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        return true;
      })()`);
      // Cards in list order (custom group, then Ungrouped): each card's dot as drawn, and where its title starts.
      const look115 = () =>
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
          const cards = [...document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="15000000"]')];
          const byNum = {};
          for (const card of cards) {
            const dot = card.querySelector('.sess-status-dot');
            const cs = dot ? getComputedStyle(dot) : null;
            const db = dot ? dot.getBoundingClientRect() : null;
            byNum[num(card.dataset.sessionId)] = {
              dot: dot ? dot.className.replace('sess-status-dot', '').trim() : null,
              seen: Boolean(cs && cs.display !== 'none' && cs.visibility === 'visible' && Number(cs.opacity) > 0 && db.width > 0),
              boxW: db ? Math.round(db.width) : 0,
              bg: cs ? cs.backgroundColor : '',
              titleX: Math.round(card.querySelector('.sess-title')?.getBoundingClientRect().left || 0),
              sub: card.classList.contains('is-sub-card'),
              openPill: Boolean(card.dataset.openTab === '1' && card.querySelector('[data-close-editor-tab]'))
            };
          }
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return {
            view: prefs.activeTab,
            muted: probe('--text-muted'),
            order: cards.map((c) => num(c.dataset.sessionId)),
            cards: byNum,
            tabs: (prefs.openEditorTabs || []).filter((t) => String(t).startsWith('15000000')).map(num).sort((a, b) => a - b)
          };
        })()`);
      const lit115 = (s) => Object.keys(s.cards).map(Number).filter((n) => s.cards[n].openPill).sort((a, b) => a - b);
      const grayDot115 = (c, s) => Boolean(c && c.dot === 'open' && c.seen && c.bg === s.muted);
      const noDot115 = (c) => Boolean(c && c.dot === 'closed' && !c.seen && c.boxW > 0);

      // 1. Order at boot: "Closed (2)" (1 and 9) starts collapsed at bottom of Ungrouped; unread 2 stays above it.
      const bootFold115 = await evalJs(`(() => {
        const btn = document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]');
        const fold = btn?.closest('[data-ungrouped-closed-fold]');
        return {
          exists: Boolean(btn),
          expanded: btn?.getAttribute('aria-expanded') || '',
          label: btn?.textContent?.replace(/\\s+/g, ' ').trim() || '',
          collapsed: Boolean(fold?.classList.contains('collapsed')),
          closedCardH: Math.round(document.querySelector(${JSON.stringify(cardSel115(1))})?.getBoundingClientRect().height || 0)
        };
      })()`);
      assert.deepStrictEqual(
        bootFold115,
        { exists: true, expanded: 'false', label: 'Closed (2)', collapsed: true, closedCardH: 0 },
        `#115 Closed (2) fold starts collapsed at boot: ${JSON.stringify(bootFold115)}`
      );
      await evalJs(`(() => { document.querySelector('#sessions-full-list [data-ungrouped-closed-toggle]')?.click(); return true; })()`);
      await sleep(60);

      const boot115 = await look115();
      assert.strictEqual(boot115.view, 'sessions', `#115 the phone opens on the Sessions list: ${JSON.stringify(boot115)}`);
      assert.deepStrictEqual(lit115(boot115), [4, 5, 7, 8, 11], `#115 cards marked Open Tab: the four tabs and the VS Code one: ${JSON.stringify(boot115)}`);
      assert.deepStrictEqual(
        boot115.order,
        [11, 10, 3, 4, 5, 8, 2, 6, 7, 1, 9],
        `#115 group: open 11 above closed 10; Ungrouped: pinned 3, open 4, 5, VS Code 8, unread 2, closed 6 with open child 7, then Closed (2) 1, 9: ${JSON.stringify(boot115)}`
      );

      // 2. Dots: open idle cards gray, closed ones none (place kept), an unread closed card keeps its unread dot.
      for (const n of [4, 5, 7, 8, 11]) {
        assert.ok(grayDot115(boot115.cards[n], boot115), `#115 open card ${n} shows the gray dot: ${JSON.stringify(boot115.cards[n])}`);
      }
      for (const n of [1, 3, 6, 9, 10]) {
        assert.ok(noDot115(boot115.cards[n]), `#115 closed card ${n} shows no dot, its place kept: ${JSON.stringify(boot115.cards[n])}`);
      }
      assert.ok(boot115.cards[2]?.dot === 'unread' && boot115.cards[2].seen, `#115 an unread closed card keeps its unread dot: ${JSON.stringify(boot115.cards[2])}`);
      assert.strictEqual(boot115.cards[1].titleX, boot115.cards[4].titleX, `#115 a closed card's title lines up with an open card's: ${JSON.stringify([boot115.cards[1], boot115.cards[4]])}`);
      if (process.env.THEO_PWA_SHOT_DIR) {
        // The open band's last card and the closed band's first in view, as the owner's screenshot framed them.
        await evalJs(`document.querySelector(${JSON.stringify(cardSel115(7))})?.scrollIntoView({ block: 'start' })`);
        await sleep(150);
        const shot115 = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        require('fs').writeFileSync(require('path').join(process.env.THEO_PWA_SHOT_DIR, 'phone-closed-tabs-below.png'), Buffer.from(shot115.data, 'base64'));
      }

      // 3. Close Tab on card 5, then at once on card 4: each card loses its dot, Open Tab and Close Tab at once, but the
      //    order holds while the owner is still closing (the next card never slides under the next tap). 1.5 s after the
      //    last Close Tab both drop among the closed ones by age (after 2, before 9).
      // The click redraws the list in the same task: the order is read there, well inside the 1.5 s hold.
      const closeCard115 = (n) =>
        evalJs(`(() => {
          const b = document.querySelector(${JSON.stringify(`${cardSel115(n)} [data-close-editor-tab]`)});
          if (!b) return { err: 'no button' };
          b.click();
          return {
            order: [...document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="15000000"]')].map((c) => Number(c.dataset.sessionId.slice(-2))),
            // Proves the list was redrawn by the click (the card closed has lost its open dot).
            dot: document.querySelector(${JSON.stringify(`${cardSel115(n)} .sess-status-dot`)})?.className || ''
          };
        })()`);
      const c5115 = await closeCard115(5);
      assert.ok(/\bclosed\b/.test(c5115.dot), `#115 Close Tab redraws card 5 without its dot: ${JSON.stringify(c5115)}`);
      assert.deepStrictEqual(c5115.order, boot115.order, `#115 the order holds right after Close Tab: ${JSON.stringify(c5115)}`);
      const c4115 = await closeCard115(4);
      assert.ok(/\bclosed\b/.test(c4115.dot), `#115 Close Tab redraws card 4 without its dot: ${JSON.stringify(c4115)}`);
      assert.deepStrictEqual(c4115.order, boot115.order, `#115 a second Close Tab, on the card where it was, keeps the order held: ${JSON.stringify(c4115)}`);
      const x115 = await look115();
      assert.ok(!x115.tabs.includes(5) && !x115.tabs.includes(4), `#115 tabs 4 and 5 closed: ${JSON.stringify(x115)}`);
      for (const n of [4, 5]) {
        assert.ok(noDot115(x115.cards[n]) && !x115.cards[n].openPill, `#115 card ${n} shows no dot and no Open Tab at once: ${JSON.stringify(x115.cards[n])}`);
      }
      const wantMoved115 = [11, 10, 3, 8, 2, 6, 7, 1, 4, 5, 9];
      let moved115 = null;
      for (const until = Date.now() + 5000; Date.now() < until; ) {
        await sleep(150);
        moved115 = await look115();
        if (JSON.stringify(moved115.order) === JSON.stringify(wantMoved115)) break;
      }
      assert.deepStrictEqual(moved115.order, wantMoved115, `#115 the closed cards move down into Closed (4) once the owner stops closing: ${JSON.stringify(moved115)}`);

      // 4. Tapping closed card 9 opens it; Back to the list finds it in the open band (after 8, by age), gray.
      const tap9 = await evalJs(`(() => {
        const t = document.querySelector(${JSON.stringify(`${cardSel115(9)} .sess-title`)});
        if (!t) return 'no card';
        t.click();
        return 'ok';
      })()`);
      assert.strictEqual(tap9, 'ok', '#115 card 9 is on the list');
      await sleep(250);
      await evalJs(`(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: { theoTab: 'sessions' } })); return true; })()`);
      await sleep(250);
      const o9115 = await look115();
      assert.strictEqual(o9115.view, 'sessions', `#115 Back shows the Sessions list: ${JSON.stringify(o9115)}`);
      assert.ok(o9115.tabs.includes(9), `#115 tapping card 9 opened its tab: ${JSON.stringify(o9115)}`);
      assert.deepStrictEqual(o9115.order, [11, 10, 3, 8, 9, 2, 6, 7, 1, 4, 5], `#115 an opened card moves up: ${JSON.stringify(o9115)}`);
      assert.ok(grayDot115(o9115.cards[9], o9115), `#115 the card opened shows the gray dot: ${JSON.stringify(o9115.cards[9])}`);

      console.log('[PASS] Adversarial #115: the phone Sessions list puts open tabs above closed ones as the desktop sidebar does (pinned first; strip tabs and VS Code-open sessions as open; an open child leaves its parent in place; custom groups too); a closed card shows no dot with its place kept (a status dot still shows); Close Tab takes the dot away at once and drops the card by age once the owner stops closing (two quick Close Tabs keep the order); a tapped card rises with the gray dot');
    } finally {
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
