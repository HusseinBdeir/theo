'use strict';

// Adversarial #123: an unsent linked new-session draft sits directly below its parent session in both the desktop
// sidebar tree and the mobile Sessions list before any prompt is typed or sent (owner 2026-12-13: "i tried adding a
// linked session but i want to see the linked session next to the parent session even before adding the prompt").
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const now = Date.now();
    const DEV = 'host-123';
    const SOLO_PLAN = 'a1230001-0000-4000-8000-000000000001';
    const PLAN = 'b1230001-0000-4000-8000-000000000001';
    const KID = 'b1230002-0000-4000-8000-000000000002';
    const OTHER = 'b1230003-0000-4000-8000-000000000003';

    const mockState = {
      generatedAt: new Date().toISOString(),
      device: { id: DEV, name: 'Build PC 123', online: true },
      providers: {
        antigravity: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'antigravity:default', email: 'dev@example.com', active: true }] },
        claude: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'claude:default', email: 'dev@example.com', active: true }] }
      },
      groups: [
        { id: 'g123-plan', name: 'Plan Group 123' }
      ],
      rows: [
        { id: SOLO_PLAN, title: 'Solo Plan 123', provider: 'antigravity', at: now - 15000, deviceId: DEV, status: 'completed', category: 'completed', open: true },
        { id: PLAN, title: 'Parent Plan 123', provider: 'claude', group: 'g123-plan', at: now - 10000, deviceId: DEV, status: 'completed', category: 'completed', open: true },
        { id: KID, title: 'Existing Child 123', provider: 'claude', group: 'g123-plan', parentId: PLAN, parentUpdatedAt: now - 25000, at: now - 25000, deviceId: DEV, status: 'completed', category: 'completed' },
        { id: OTHER, title: 'Sibling Session 123', provider: 'claude', group: 'g123-plan', at: now - 40000, deviceId: DEV, status: 'completed', category: 'completed' }
      ]
    };
    srv.mockStatePayload = mockState;

    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(`(() => ({
        prefs: (() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return { sel: p.selectedThreadId, mode: p.composerMode, parent: p.newSessionParentId, tab: p.activeTab }; })(),
        g123: Array.from(document.querySelectorAll('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || '')),
        ug: Array.from(document.querySelectorAll('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || ''))
      }))()`).catch(() => null);
      throw new Error(`Adversarial #123 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    const mouse = async (type, x, y, button = 'none') => {
      await cdp.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: button === 'none' ? 0 : 1 }, sessionId);
    };
    const pointAt = (sel) =>
      evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2) }; })()`);
    const groupIds = (gid) =>
      evalJs(`(() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="${gid}"]'); return g ? Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || '')) : null; })()`);
    const startLinkedFromMenu = async (parentId) => {
      const rowPt = await pointAt(`.ide-tree-row[data-ide-open-session="${parentId}"]`);
      assert.ok(rowPt, `#123 parent row ${parentId} is drawn`);
      await mouse('mouseMoved', rowPt.x, rowPt.y);
      await mouse('mousePressed', rowPt.x, rowPt.y, 'right');
      await mouse('mouseReleased', rowPt.x, rowPt.y, 'right');
      await waitCond(`Boolean(document.querySelector('[data-ctx-menu-act="new-linked"]'))`, 'row menu New Linked Session');
      const itemPt = await pointAt('[data-ctx-menu-act="new-linked"]');
      await mouse('mouseMoved', itemPt.x, itemPt.y);
      await mouse('mousePressed', itemPt.x, itemPt.y, 'left');
      await mouse('mouseReleased', itemPt.x, itemPt.y, 'left');
      await waitCond(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.selectedThreadId === '__new__' && p.newSessionParentId === '${parentId}'; })()`,
        `linked draft opened for ${parentId}`
      );
    };

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(200);
      await evalJs(`((snap) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_remote_outbox_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: '${OTHER}',
          openEditorTabs: ['${OTHER}', '${PLAN}', '${SOLO_PLAN}'],
          sidebarFilter: 'all',
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(mockState)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length >= 4`, 'boot sidebar tree');

      // 1. Parent with 0 existing children (pointer rests on tree): linked draft appears immediately beneath parent before typing.
      await startLinkedFromMenu(SOLO_PLAN);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row.is-sub-row.is-linked-draft.active[data-ide-open-session="__new__"]'))`, 'linked draft row under solo parent');
      assert.deepStrictEqual(
        await groupIds('ungrouped'),
        [SOLO_PLAN, '>__new__'],
        '#123 linked draft sits directly beneath parent with 0 children even while pointer rests on list'
      );
      const soloSnap = await evalJs(`(() => {
        const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]');
        const parent = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"]');
        const ugPill = document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-pill');
        return {
          title: row?.querySelector('.ide-tree-title')?.textContent || '',
          age: row?.querySelector('.ide-tree-age')?.textContent || '',
          prov: row?.dataset.sessionProv || '',
          parentSubToggle: Boolean(parent?.querySelector('.ide-sub-toggle')),
          ugCount: ugPill?.textContent || '',
          allCount: document.getElementById('ide-prov-count-all')?.textContent || ''
        };
      })()`);
      assert.strictEqual(soloSnap.title, 'New linked session', '#123 default title before user types prompt');
      assert.strictEqual(soloSnap.age, 'draft', '#123 age label reads draft');
      assert.strictEqual(soloSnap.prov, 'antigravity', '#123 inherits parent provider');
      assert.strictEqual(soloSnap.parentSubToggle, false, '#123 unsent draft does not inflate parent subCount');
      assert.strictEqual(soloSnap.ugCount, '1', '#123 group count ignores unsent draft');
      assert.strictEqual(soloSnap.allCount, '4', '#123 provider All count ignores unsent draft');

      // 1b. Emptying the prefilled Context line completely still keeps the linked draft row visible beside parent.
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await sleep(500);
      assert.deepStrictEqual(
        await groupIds('ungrouped'),
        [SOLO_PLAN, '>__new__'],
        '#123 completely empty linked draft still shows beside its parent'
      );

      // 2. Parent with existing children: linked draft sits directly below parent (first child), even while pointer rests on list.
      await startLinkedFromMenu(PLAN);
      await waitCond(
        `(() => { const ids = Array.from(document.querySelectorAll('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row')).map((r) => r.dataset.ideOpenSession); return ids[0] === '${PLAN}' && ids[1] === '__new__'; })()`,
        'linked draft first child under plan'
      );
      assert.deepStrictEqual(
        await groupIds('g123-plan'),
        [PLAN, '>__new__', `>${KID}`, OTHER],
        '#123 linked draft takes first child slot directly under parent with existing children'
      );
      const subToggleTxt = await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${PLAN}"] .ide-sub-toggle')?.textContent?.trim() || ''`);
      assert.ok(subToggleTxt.includes('1') && !subToggleTxt.includes('2'), `#123 real child count stays 1: ${subToggleTxt}`);

      // 2b. Switching provider updates the linked draft row's provider glyph immediately.
      await evalJs(`document.querySelector('[data-comp-mode="new-antigravity"]')?.click()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv === 'antigravity'`, 'linked draft provider switched to antigravity');
      await evalJs(`document.querySelector('[data-comp-mode="new-claude"]')?.click()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv === 'claude'`, 'linked draft provider switched back to claude');

      // 2c. Typing prompt words updates the row title once the draft saves.
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = 'Context: [Plan: Parent Plan 123](conversation://${PLAN})\\n\\nAudit inventory ledger';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(
        `document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"] .ide-tree-title')?.textContent === 'Audit inventory ledger'`,
        'typed prompt updates linked draft row title'
      );

      // 2d. Right-click and F2 on __new__ row are safely no-ops.
      await mouse('mouseMoved', 900, 650);
      const newPt = await pointAt('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]');
      assert.ok(newPt, '#123 linked draft row is positioned');
      await mouse('mouseMoved', newPt.x, newPt.y);
      await mouse('mousePressed', newPt.x, newPt.y, 'right');
      await mouse('mouseReleased', newPt.x, newPt.y, 'right');
      await sleep(100);
      assert.strictEqual(await evalJs(`Boolean(document.getElementById('ide-context-menu')?.hidden)`), true, '#123 right-click on __new__ opens no context menu');
      await evalJs(`(() => {
        const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]');
        row?.focus();
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
        return true;
      })()`);
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#ide-sidebar-tree .ide-inline-rename-input'))`), false, '#123 F2 on __new__ opens no inline rename');
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`), true, '#123 Delete on __new__ is a safe no-op');

      // 2e. Filters while typing: Drafts chip stays hidden for active open linked draft; cross-provider filter shows orphan pill; Open filter keeps linked draft visible.
      assert.strictEqual(await evalJs(`Boolean(document.getElementById('ide-drafts-chip')?.hidden)`), true, '#123 typing in open linked draft does not pop Drafts chip');
      await evalJs(`document.querySelector('[data-comp-mode="new-antigravity"]')?.click()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv === 'antigravity'`, 'switch linked draft to antigravity for provider filter');
      await evalJs(`document.querySelector('#ide-provider-bar [data-side-prov="antigravity"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"] .ide-orphan-parent-pill'))`, 'cross-provider filter shows linked draft with orphan parent pill');
      await evalJs(`document.querySelector('#ide-provider-bar [data-side-prov="all"]')?.click()`);
      await evalJs(`document.querySelector('[data-comp-mode="new-claude"]')?.click()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv === 'claude'`, 'restore claude provider');
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="open"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`, 'Open filter keeps linked draft');
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click()`);

      // 3. Switching to another session parks the linked draft row under its parent (inactive), Drafts chip appears & lists it, and clicking it re-opens the linked draft.
      await mouse('mouseMoved', 900, 650);
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '${OTHER}'`, 'switched to sibling');
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, '>__new__', `>${KID}`, OTHER], '#123 parked linked draft remains under parent');
      assert.strictEqual(await evalJs(`Boolean(document.getElementById('ide-drafts-chip')?.hidden)`), false, '#123 parked linked draft surfaces Drafts chip');
      await evalJs(`document.getElementById('ide-drafts-chip')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`, 'Drafts filter shows parked linked draft');
      await evalJs(`document.getElementById('ide-drafts-chip')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').sidebarFilter === 'all'`, 'exit Drafts filter');
      assert.strictEqual(
        await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.classList.contains('active')`),
        false,
        '#123 parked linked draft row is inactive'
      );
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '__new__'`, 'clicking parked linked draft reopens it');
      const reopened = await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        return {
          parent: p.newSessionParentId || '',
          tabs: p.openEditorTabs || [],
          box: document.getElementById('composer-input')?.value || ''
        };
      })()`);
      assert.strictEqual(reopened.parent, PLAN, '#123 reopening parked linked draft keeps parentId');
      assert.ok(!reopened.tabs.includes('__new__'), '#123 __new__ is never stored in openEditorTabs');
      assert.ok(reopened.box.includes('Audit inventory ledger'), '#123 reopening parked linked draft keeps typed text');

      // 3b. Split view with __new__ in unfocused pane still shows the linked draft row beside its parent.
      await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        p.splitViewOpen = true;
        p.splitLeftThreadId = '${OTHER}';
        p.splitRightThreadId = '__new__';
        p.splitFocusedPane = 'left';
        p.selectedThreadId = '${OTHER}';
        p.composerMode = 'reply';
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
        return true;
      })()`);
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`, 'linked draft visible when unfocused split pane holds __new__');
      await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        p.splitViewOpen = false;
        p.splitLeftThreadId = '';
        p.splitRightThreadId = '';
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
        return true;
      })()`);
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '__new__'`, 'reopened linked draft after split test');

      // 4. Mobile Sessions view renders the linked draft card directly under its parent card, tapping opens it, Close Draft hides it.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await evalJs(`document.querySelector('.mobile-bottom-dock [data-tab="sessions"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#sessions-full-list .session-card.is-sub-card.is-linked-draft[data-session-id="__new__"]'))`, 'mobile linked draft card');
      const mobCards = await evalJs(`(() => {
        const g = document.querySelector('#sessions-full-list [data-session-group="g123-plan"]');
        return {
          ids: g ? Array.from(g.querySelectorAll('.session-card')).map((c) => (c.classList.contains('is-sub-card') ? '>' : '') + c.dataset.sessionId) : [],
          overflow: document.documentElement.scrollWidth > window.innerWidth
        };
      })()`);
      assert.deepStrictEqual(mobCards.ids, [PLAN, '>__new__', `>${KID}`, OTHER], '#123 mobile Sessions card sits directly below parent');
      assert.strictEqual(mobCards.overflow, false, '#123 mobile Sessions has 0px horizontal overflow');

      // Tap the mobile linked draft card -> opens Chat in linked draft mode
      await evalJs(`document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"]')?.click()`);
      await waitCond(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.activeTab === 'chat' && p.selectedThreadId === '__new__' && p.newSessionParentId === '${PLAN}'; })()`,
        'tapping mobile linked draft card opens Chat in linked draft mode'
      );

      // Return to Sessions, clear all openEditorTabs so candidateId is empty, and tap Close Draft -> stays on Sessions tab!
      await evalJs(`document.querySelector('.mobile-bottom-dock [data-tab="sessions"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"] [data-close-editor-tab="__new__"]'))`, 'mobile Close Draft button');
      await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        p.openEditorTabs = [];
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
        return true;
      })()`);
      await evalJs(`document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"] [data-close-editor-tab="__new__"]')?.click()`);
      await waitCond(`!document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"]')`, 'mobile Close Draft hides card');
      assert.strictEqual(
        await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab`),
        'sessions',
        '#123 Close Draft on mobile Sessions keeps user on Sessions tab even when no real tab is open'
      );

      // 5. Desktop: collapse parent & group, open linked draft from child-of-child (KID) -> expands group & family under root PLAN; then test Smart Fold, desktop close button, emptied-and-left, and detach.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await evalJs(`document.getElementById('btn-sidebar-brand')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'back to desktop chat');
      // Collapse parent children first, then start linked draft from KID -> must expand and place __new__ under PLAN
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${PLAN}"] [data-sub-toggle="${PLAN}"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${KID}"]')`, 'collapsed PLAN children');
      // Open via API/menu on KID (simulated row menu) -> links under root PLAN and expands children
      await evalJs(`(() => {
        const b = document.createElement('button');
        b.setAttribute('data-sess-act', 'new-linked');
        b.setAttribute('data-id', '${KID}');
        document.body.appendChild(b);
        b.click();
        b.remove();
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`, 'child-of-child linked draft expands under PLAN');
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, '>__new__', `>${KID}`, OTHER], '#123 child-of-child linked draft sits under root PLAN');

      // Emptied-and-left: clear composer and switch to OTHER -> >__new__ disappears and stays gone
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await sleep(500);
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')`, 'emptied-and-left removes linked draft row');

      // Desktop row close button removes linked draft row
      await startLinkedFromMenu(PLAN);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"] [data-close-editor-tab="__new__"]'))`, 'desktop row close button');
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"] [data-close-editor-tab="__new__"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')`, 'desktop row close button removes linked draft');

      // Detach via family menu -> row disappears immediately
      await startLinkedFromMenu(PLAN);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`, 'linked draft back in sidebar');
      await evalJs(`document.getElementById('btn-chat-plan-family')?.click()`);
      await waitCond(`Boolean(document.querySelector('[data-family-unlink="__new__"]'))`, 'family menu Detach Draft');
      await evalJs(`document.querySelector('[data-family-unlink="__new__"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')`, 'detach removes linked draft row immediately');

      console.log('[PASS] Adversarial #123: linked draft renders directly below parent before typing or sending (0-child & multi-child parents, pointer hover, empty box, provider switch, filters, Drafts chip, split pane, title update, parked reopen, child-of-child, emptied-and-left, mobile Sessions card, close & detach)');
    } finally {
      srv.mockStatePayload = prevState;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 650, button: 'none' }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
    }
  }
};
