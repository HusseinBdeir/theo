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
    const openRowMenu = async (rowId) => {
      const rowPt = await pointAt(`.ide-tree-row[data-ide-open-session="${rowId}"]`);
      assert.ok(rowPt, `#123 session row ${rowId} is drawn`);
      await mouse('mouseMoved', rowPt.x, rowPt.y);
      await mouse('mousePressed', rowPt.x, rowPt.y, 'right');
      await mouse('mouseReleased', rowPt.x, rowPt.y, 'right');
    };
    const startLinkedFromMenu = async (parentId) => {
      await openRowMenu(parentId);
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
      await evalJs(`(() => { document.getElementById('composer-model-btn')?.click(); document.querySelector('#model-picker-providers [data-picker-provider="antigravity"]')?.click(); document.getElementById('btn-close-model-picker')?.click(); return true; })()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv === 'antigravity'`, 'linked draft provider switched to antigravity');
      await evalJs(`(() => { document.getElementById('composer-model-btn')?.click(); document.querySelector('#model-picker-providers [data-picker-provider="claude"]')?.click(); document.getElementById('btn-close-model-picker')?.click(); return true; })()`);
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
      await evalJs(`(() => { document.getElementById('composer-model-btn')?.click(); document.querySelector('#model-picker-providers [data-picker-provider="antigravity"]')?.click(); document.getElementById('btn-close-model-picker')?.click(); return true; })()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv === 'antigravity'`, 'switch linked draft to antigravity for provider filter');
      await evalJs(`document.querySelector('#ide-provider-bar [data-side-prov="antigravity"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"] .ide-orphan-parent-pill'))`, 'cross-provider filter shows linked draft with orphan parent pill');
      await evalJs(`document.querySelector('#ide-provider-bar [data-side-prov="all"]')?.click()`);
      await evalJs(`(() => { document.getElementById('composer-model-btn')?.click(); document.querySelector('#model-picker-providers [data-picker-provider="claude"]')?.click(); document.getElementById('btn-close-model-picker')?.click(); return true; })()`);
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

      const phoneBack = async () => {
        await waitCond(`document.querySelector('#view-chat [data-phone-back]')?.offsetWidth > 0`, 'visible chat Back');
        await evalJs(`document.querySelector('#view-chat [data-phone-back]').click()`);
        await waitCond(`document.querySelector('#phone-toolbar')?.offsetWidth > 0`, 'Sessions after Back');
      };
      // 4. Mobile Sessions view renders the linked draft card directly under its parent card, tapping opens it, Close Draft hides it.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await phoneBack();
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

      // The desktop More route below still applies on desktop. On a phone the
      // same parent must be editable from setup, without detaching on open.
      await waitCond(`document.getElementById('phone-auto').offsetWidth > 0`, 'linked draft setup');
      assert.strictEqual(await evalJs(`document.getElementById('btn-chat-more').offsetWidth`), 0);
      await evalJs(`document.getElementById('phone-auto').click()`);
      await waitCond(`document.getElementById('phone-setup-link')?.offsetWidth > 0`, 'link in setup');
      await evalJs(`(() => {
        const link = document.getElementById('phone-setup-link');
        link.scrollIntoView({ block: 'center', behavior: 'instant' });
        link.click();
      })()`);
      await waitCond(`document.getElementById('link-parent-close').offsetWidth > 0`, 'linked draft parent dialog');
      assert.ok(await evalJs(`document.getElementById('model-picker-popover').hidden`));
      await evalJs(`document.getElementById('link-parent-close').click()`);
      assert.strictEqual(await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).newSessionParentId`), PLAN);

      // Return to Sessions, clear all openEditorTabs so candidateId is empty, and tap Close Draft -> stays on Sessions tab!
      await phoneBack();
      await waitCond(`Boolean(document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"] [data-phone-draft-menu]'))`, 'mobile linked draft actions button');
      await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        p.openEditorTabs = [];
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
        return true;
      })()`);
      await evalJs(`document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"] [data-phone-draft-menu]').click()`);
      await evalJs(`document.querySelector('#ide-context-menu [data-ctx-menu-act="close-tab"][data-id="__new__"]').click()`);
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
      // Open via the new-linked action on KID -> links under root PLAN and expands children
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

      // 6. 1-click inline hover button (.ide-row-act.link-act) and Alt+L shortcut on focused row.
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '${OTHER}'`, 'back on OTHER before inline hover test');
      const soloPt = await pointAt(`#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"]`);
      assert.ok(soloPt, '#123 SOLO_PLAN row positioned');
      await mouse('mouseMoved', soloPt.x, soloPt.y);
      await sleep(80);
      const linkBtnPt = await evalJs(`(() => {
        const b = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"] .ide-row-act.link-act');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), tip: b.dataset.microTip || '' } : null;
      })()`);
      assert.ok(linkBtnPt && linkBtnPt.tip === 'New linked session (Alt+L)', `#123 hovered row exposes inline New linked session button: ${JSON.stringify(linkBtnPt)}`);
      await mouse('mouseMoved', linkBtnPt.x, linkBtnPt.y);
      await sleep(80);
      const tipState = await evalJs(`(() => ({
        tipShown: document.getElementById('ide-micro-tip')?.hidden === false,
        tipText: document.getElementById('ide-micro-tip')?.textContent?.trim() || '',
        hcHidden: document.getElementById('ide-hover-card')?.hidden !== false
      }))()`);
      assert.strictEqual(tipState.tipShown, true, '#123 hovering inline link button shows #ide-micro-tip');
      assert.strictEqual(tipState.tipText, 'New linked session (Alt+L)', '#123 micro-tip shows shortcut hint');
      assert.strictEqual(tipState.hcHidden, true, '#123 hover card stays hidden over inline link button');
      // 1-click inline branch under SOLO_PLAN while pointer remains on the tree
      await mouse('mousePressed', linkBtnPt.x, linkBtnPt.y, 'left');
      await mouse('mouseReleased', linkBtnPt.x, linkBtnPt.y, 'left');
      await waitCond(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.selectedThreadId === '__new__' && p.newSessionParentId === '${SOLO_PLAN}'; })()`,
        '1-click inline button opens linked draft under SOLO_PLAN'
      );
      assert.deepStrictEqual(await groupIds('ungrouped'), [SOLO_PLAN, '>__new__'], '#123 1-click inline button nests draft directly under SOLO_PLAN');
      assert.strictEqual(await evalJs(`document.getElementById('ide-micro-tip')?.hidden !== false`), true, '#123 clicking inline link button dismisses micro-tip');
      assert.strictEqual(
        await evalJs(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"] .ide-row-act.link-act'))`),
        false,
        '#123 __new__ draft row itself has no link-act button'
      );

      // 6b. Choosing New Linked Session from the plan menu while Inbox is genuinely open deactivates Inbox and links under root PLAN.
      const inboxBefore = await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); }
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]')?.click();
        const opened = Boolean(window.__theoTestWs?.openInbox?.());
        const active = Boolean(window.__theoTestWs?.isInboxActive?.());
        const paneShown = document.getElementById('ide-inbox-pane')?.hidden === false;
        return { opened, active, paneShown };
      })()`);
      assert.deepStrictEqual(inboxBefore, { opened: true, active: true, paneShown: true }, `#123 Inbox genuinely open before plan menu action: ${JSON.stringify(inboxBefore)}`);
      await startLinkedFromMenu(PLAN);
      await waitCond(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return !window.__theoTestWs?.isInboxActive?.() && document.getElementById('ide-inbox-pane')?.hidden === true && !p.inboxActive && p.selectedThreadId === '__new__' && p.newSessionParentId === '${PLAN}'; })()`,
        'plan menu action exits Inbox and branches under root PLAN'
      );
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, '>__new__', `>${KID}`, OTHER], '#123 plan menu action nests draft under root PLAN');

      // 6c. Alt+L keyboard shortcut on focused row (plus macOS Option+L, Dvorak/AltGr/modal/archived/__new__ guards, context menu & ? sheet).
      await mouse('mouseMoved', 900, 650);
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        if (inp) { inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); }
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]')?.click();
        return true;
      })()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '${OTHER}'`, 'switched to OTHER before Alt+L test');

      // Guard checks: Dvorak Alt+N (code KeyL, key 'n'), AltGr+L (altKey+ctrlKey), modal open, unbound draft-new-*, and archived row must NOT branch.
      const altGuards = await evalJs(`(async () => {
        const tick = () => new Promise((r) => setTimeout(r, 0));
        const st = window.__theoTestWs.getState();
        if (!st.rows.some((r) => r.id === 'arc-123')) {
          st.rows.push({ id: 'arc-123', title: 'Archived 123', provider: 'claude', archived: true, at: Date.now() - 50000, deviceId: '${DEV}', status: 'completed' });
        }
        const fzIdx = st.rows.findIndex((r) => r.id === 'fence-123');
        if (fzIdx < 0) {
          st.rows.push({ id: 'fence-123', title: 'Fence \`\`\`ts plan 123', provider: 'claude', group: 'g123-plan', at: Date.now() - 35000, deviceId: '${DEV}', status: 'completed' });
        }
        st.rows.push({ id: 'draft-new-123', title: 'Starting root 123', provider: 'antigravity', at: Date.now(), deviceId: '${DEV}', status: 'working' });
        window.__theoTestWs.renderSidebar();
        await tick();
        const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"]');
        row?.focus();
        // Dvorak Alt+N on physical KeyL
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
        await tick();
        const afterDvorak = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        // AltGr+L (ctrlKey + altKey)
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ł', code: 'KeyL', altKey: true, ctrlKey: true, bubbles: true, cancelable: true }));
        await tick();
        const afterAltGr = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        // Shift+Alt+L must not branch
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'L', code: 'KeyL', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
        await tick();
        const afterShiftAlt = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        // #auth-first-gate and #pin-overlay lock guards block openNewLinkedSession directly
        const gateEl = document.getElementById('auth-first-gate');
        const pinEl = document.getElementById('pin-overlay');
        let blockedByGate = false;
        let blockedByPin = false;
        if (gateEl) {
          gateEl.hidden = false;
          blockedByGate = window.__theoTestWs.openNewLinkedSession('${SOLO_PLAN}', 'antigravity') === false;
          gateEl.hidden = true;
        }
        if (pinEl) {
          pinEl.hidden = false;
          blockedByPin = window.__theoTestWs.openNewLinkedSession('${SOLO_PLAN}', 'antigravity') === false;
          pinEl.hidden = true;
        }
        const afterLocks = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        // Shortcuts modal open blocks Alt+L (read afterModal after tick, BEFORE closing with Escape)
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
        await tick();
        const hasShortcutRow = Array.from(document.querySelectorAll('#shortcuts-modal-body .shortcuts-row')).some(
          (r) => r.textContent.includes('Start new linked session') && r.textContent.includes('Alt+L')
        );
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
        await tick();
        const afterModal = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await tick();
        // Unbound draft-new-* root renders link-act, refuses broken conversation://draft-new-* link, and shows toast
        const draftLinkBtn = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="draft-new-123"] .ide-row-act.link-act');
        const hasDraftLinkBtn = Boolean(draftLinkBtn);
        draftLinkBtn?.click();
        await tick();
        const unboundToast = (document.getElementById('toast-stack')?.textContent || '').includes('Wait a moment for this session to finish starting');
        const afterUnboundDraft = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        st.rows = st.rows.filter((r) => r.id !== 'draft-new-123');
        window.__theoTestWs.renderSidebar();
        await tick();
        return { afterDvorak, afterAltGr, afterShiftAlt, blockedByGate, blockedByPin, afterLocks, hasShortcutRow, afterModal, hasDraftLinkBtn, unboundToast, afterUnboundDraft };
      })()`);
      assert.deepStrictEqual(
        altGuards,
        {
          afterDvorak: OTHER,
          afterAltGr: OTHER,
          afterShiftAlt: OTHER,
          blockedByGate: true,
          blockedByPin: true,
          afterLocks: OTHER,
          hasShortcutRow: true,
          afterModal: OTHER,
          hasDraftLinkBtn: true,
          unboundToast: true,
          afterUnboundDraft: OTHER
        },
        `#123 Alt+L guards, lock gates, unbound draft toast & shortcuts sheet verified: ${JSON.stringify(altGuards)}`
      );

      // Archived row guard: switch to Archived filter, verify arc-123 has no .link-act and ignores Alt+L, then return to All.
      await evalJs(`document.querySelector('#history-desktop [data-history-toggle]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="arc-123"]'))`, 'archived row arc-123 drawn');
      const arcCheck = await evalJs(`(async () => {
        const arcRow = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="arc-123"]');
        const hasLinkBtn = Boolean(arcRow?.querySelector('.ide-row-act.link-act'));
        arcRow?.focus();
        arcRow?.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 0));
        const selAfterArc = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        return { hasLinkBtn, selAfterArc };
      })()`);
      assert.deepStrictEqual(arcCheck, { hasLinkBtn: false, selAfterArc: OTHER }, `#123 archived row omits link-act and ignores Alt+L: ${JSON.stringify(arcCheck)}`);
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"]'))`, 'back on All filter after archived check');

      // Context menu shows Alt+L hint on New Linked Session
      const ctxHint = await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"] [data-sess-ctx-menu]')?.click();
        const item = document.querySelector('#ide-context-menu [data-ctx-menu-act="new-linked"]');
        const hint = item?.querySelector('.meta-timestamp')?.textContent?.trim() || '';
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return hint;
      })()`);
      assert.strictEqual(ctxHint, 'Alt+L', '#123 context menu New Linked Session displays Alt+L shortcut');
      assert.strictEqual(
        await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId`),
        OTHER,
        '#123 selection still OTHER right before real Alt+L'
      );

      // Real Alt+L on focused SOLO_PLAN row branches directly under SOLO_PLAN
      await evalJs(`(() => {
        const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${SOLO_PLAN}"]');
        row?.focus();
        row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
        return true;
      })()`);
      await waitCond(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.selectedThreadId === '__new__' && p.newSessionParentId === '${SOLO_PLAN}'; })()`,
        'Alt+L opens linked draft under SOLO_PLAN'
      );
      assert.deepStrictEqual(await groupIds('ungrouped'), [SOLO_PLAN, '>__new__'], '#123 Alt+L places linked draft directly under SOLO_PLAN');

      // macOS Option+L (key '¬', code 'KeyL', altKey: true) when focused on fence-123 (or its inner button) branches & strips backticks
      await evalJs(`(() => {
        const pinBtn = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="fence-123"] .ide-row-act.pin-act');
        pinBtn?.focus();
        pinBtn?.dispatchEvent(new KeyboardEvent('keydown', { key: '¬', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
        return true;
      })()`);
      await waitCond(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.selectedThreadId === '__new__' && p.newSessionParentId === 'fence-123'; })()`,
        'macOS Option+L on inner row button branches under fence-123'
      );
      const fenceVal = await evalJs(`document.getElementById('composer-input')?.value || ''`);
      assert.strictEqual(fenceVal.includes('\`'), false, `#123 parent title backticks stripped from Context link: ${fenceVal}`);
      assert.ok(fenceVal.includes('Context: [Plan: Fence ts plan 123](conversation://fence-123)'), `#123 sanitized Context link present: ${fenceVal}`);

      // Alt+L on __new__ row itself is a safe no-op; narrow sidebar (html.sidebar-narrow) hides .link-act cleanly
      const narrowAndNoop = await evalJs(`(async () => {
        const newRow = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]');
        newRow?.focus();
        newRow?.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 0));
        const parentStillFence = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId;
        document.documentElement.classList.add('sidebar-narrow');
        const btn = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${PLAN}"] .ide-row-act.link-act');
        const hiddenWhenNarrow = btn ? getComputedStyle(btn).display === 'none' : false;
        document.documentElement.classList.remove('sidebar-narrow');
        const shownAtDefault = btn ? getComputedStyle(btn).display !== 'none' : false;
        return { parentStillFence, hiddenWhenNarrow, shownAtDefault };
      })()`);
      assert.deepStrictEqual(
        narrowAndNoop,
        { parentStillFence: 'fence-123', hiddenWhenNarrow: true, shownAtDefault: true },
        `#123 narrow sidebar & __new__ Alt+L no-op verified: ${JSON.stringify(narrowAndNoop)}`
      );

      // 7. Linked draft visibility across search, status filters, Open filter with closed parent, Chat ⋯ Link under Plan…,
      //    setSessionParent collapsed-group expansion, and mobile search/Active filter.
      // 7a. Desktop search matching PLAN renders >__new__ directly under PLAN; non-matching search hides >__new__ (no stray orphan).
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${PLAN}"] .ide-row-act.link-act')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId === '${PLAN}'`, 'linked draft under PLAN for filter tests');
      await evalJs(`(() => {
        const s = document.getElementById('ide-sidebar-search');
        s.value = 'Parent Plan';
        s.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-flat-root="1"] .ide-tree-row[data-ide-open-session="__new__"]'))`, 'search matching PLAN shows linked draft');
      const searchMatchIds = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-tree [data-flat-root="1"] .ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + r.dataset.ideOpenSession)`);
      assert.deepStrictEqual(searchMatchIds, [PLAN, '>__new__'], '#123 desktop search matching parent renders linked draft directly beneath parent');
      await evalJs(`(() => {
        const s = document.getElementById('ide-sidebar-search');
        s.value = 'Sibling Session';
        s.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')`, 'search hiding parent hides linked draft');
      await evalJs(`(() => {
        const s = document.getElementById('ide-sidebar-search');
        s.value = '';
        s.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row[data-ide-open-session="__new__"]'))`, 'cleared search restores grouped linked draft');

      // 7b. Desktop status filter (Running): visible running parent nests >__new__; Input filter hiding parent hides >__new__.
      await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        const pRow = st.rows.find((r) => r.id === '${PLAN}');
        if (pRow) { pRow.status = 'working'; pRow.category = 'working'; }
        window.__theoTestWs.renderSidebar();
        return true;
      })()`);
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="working"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row[data-ide-open-session="__new__"]'))`, 'Running filter shows linked draft under running parent');
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, '>__new__'], '#123 Running filter nests linked draft beneath visible running parent');
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="needs_input"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')`, 'Input filter hiding parent hides linked draft');
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row[data-ide-open-session="__new__"]'))`, 'back on All filter');

      // 7c. Desktop Open filter with genuinely closed parent (fence-123): starting linked session keeps fence-123 visible and nests >__new__ beneath it.
      await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="fence-123"] .ide-row-act.link-act')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId === 'fence-123'`, 'linked draft under closed parent fence-123');
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="open"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row[data-ide-open-session="fence-123"]'))`, 'Open filter retains closed parent of linked draft');
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, OTHER, 'fence-123', '>__new__'], '#123 Open filter nests linked draft under closed parent instead of detaching orphan');
      await evalJs(`document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]'))`, 'restored All filter');

      // 7d. Chat ⋯ menu #btn-chat-more-link on __new__ opens #link-parent-modal (both unlinked & already-linked drafts).
      await evalJs(`document.getElementById('btn-chat-more')?.click()`);
      await waitCond(`document.getElementById('chat-more-menu')?.hidden === false`, 'chat more menu opened');
      const moreLinkLinkedText = await evalJs(`document.querySelector('#btn-chat-more-link span:first-child')?.textContent?.trim() || ''`);
      assert.strictEqual(moreLinkLinkedText, 'Change Parent Plan…', '#123 chat more link says Change Parent Plan… on linked draft');
      await evalJs(`document.getElementById('btn-chat-more-link')?.click()`);
      await waitCond(`document.getElementById('link-parent-modal')?.hidden === false`, 'chat more link opens link-parent-modal instead of detaching');
      assert.strictEqual(
        await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId`),
        'fence-123',
        '#123 opening link modal from chat more menu does not detach draft'
      );
      await evalJs(`document.querySelector('#link-parent-list [data-link-parent-pick="${SOLO_PLAN}"]')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId === '${SOLO_PLAN}'`, 'link modal moved draft under SOLO_PLAN');
      assert.deepStrictEqual(await groupIds('ungrouped'), [SOLO_PLAN, '>__new__'], '#123 link modal moved __new__ beneath SOLO_PLAN');

      // Detach via link modal Unlink option, then re-link unlinked new draft via #btn-chat-more-link -> Link under Plan…
      await evalJs(`document.getElementById('btn-chat-more')?.click()`);
      await waitCond(`document.getElementById('chat-more-menu')?.hidden === false`, 'chat more menu opened for detach');
      await evalJs(`document.getElementById('btn-chat-more-link')?.click()`);
      await waitCond(`document.getElementById('link-parent-modal')?.hidden === false`, 'link modal opened for detach');
      await evalJs(`document.querySelector('#link-parent-list [data-link-parent-pick=""]')?.click()`);
      await waitCond(`!JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId && !document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')`, 'link modal Unlink detaches draft');

      await evalJs(`document.getElementById('btn-chat-more')?.click()`);
      await waitCond(`document.getElementById('chat-more-menu')?.hidden === false`, 'chat more menu opened on unlinked draft');
      const moreLinkUnlinked = await evalJs(`(() => { const b = document.getElementById('btn-chat-more-link'); return { hidden: Boolean(b?.hidden), text: b?.querySelector('span:first-child')?.textContent?.trim() || '' }; })()`);
      assert.deepStrictEqual(moreLinkUnlinked, { hidden: false, text: 'Link under Plan…' }, '#123 unlinked new draft exposes Link under Plan… in chat more menu');
      await evalJs(`document.getElementById('btn-chat-more-link')?.click()`);
      await waitCond(`document.getElementById('link-parent-modal')?.hidden === false`, 'unlinked draft opens link-parent-modal');
      await evalJs(`document.querySelector('#link-parent-list [data-link-parent-pick="${PLAN}"]')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId === '${PLAN}'`, 'unlinked draft linked under PLAN');
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, '>__new__', `>${KID}`, OTHER, 'fence-123'], '#123 linked draft appears under PLAN after linking via chat more menu');

      // 7e. setSessionParent expands manually collapsed target group (ungrouped) and nests existing session under SOLO_PLAN.
      await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] [data-group-act="toggle"]')?.click()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]')?.classList.contains('collapsed')`, 'collapsed ungrouped before setSessionParent');
      await evalJs(`(() => {
        const b = document.createElement('button');
        b.setAttribute('data-sess-act', 'link-parent');
        b.setAttribute('data-id', '${OTHER}');
        document.body.appendChild(b);
        b.click();
        b.remove();
        return true;
      })()`);
      await waitCond(`document.getElementById('link-parent-modal')?.hidden === false`, 'link modal opened for OTHER');
      await evalJs(`document.querySelector('#link-parent-list [data-link-parent-pick="${SOLO_PLAN}"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]')?.classList.contains('collapsed') && Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-tree-row.is-sub-row[data-ide-open-session="${OTHER}"]'))`, 'setSessionParent expanded collapsed ungrouped and nested OTHER');
      assert.deepStrictEqual(await groupIds('ungrouped'), [SOLO_PLAN, `>${OTHER}`], '#123 setSessionParent expanded collapsed group and placed child under SOLO_PLAN');

      // Unlink from the same row. The standalone row gets its create action back.
      const otherRow = `#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${OTHER}"]`;
      const childAction = await evalJs(`(() => {
        const b = document.querySelector('${otherRow} .ide-row-act.link-act');
        return [b?.dataset.sessAct, b?.dataset.microTip, b?.getAttribute('aria-label')];
      })()`);
      assert.deepStrictEqual(childAction, ['unlink-parent', 'Unlink from parent', 'Unlink from parent']);
      const childPt = await pointAt(otherRow);
      await mouse('mouseMoved', childPt.x, childPt.y);
      await sleep(80);
      const unlinkPt = await pointAt(otherRow + ' [data-sess-act="unlink-parent"]');
      await mouse('mouseMoved', unlinkPt.x, unlinkPt.y);
      await mouse('mousePressed', unlinkPt.x, unlinkPt.y, 'left');
      await mouse('mouseReleased', unlinkPt.x, unlinkPt.y, 'left');
      await waitCond(`Boolean(document.querySelector('${otherRow}:not(.is-sub-row) [data-sess-act="new-linked"]')) &&
        window.__theoTestWs.getState().rows.find(r => r.id === '${OTHER}')?.parentId === ''`, 'inline unlink restores standalone session');
      await mouse('mouseMoved', 900, 650);

      // 7f. Mobile Sessions view: search matching PLAN and Active filter show linked draft card below parent card.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await phoneBack();
      await waitCond(`Boolean(document.querySelector('#sessions-full-list .session-card.is-sub-card.is-linked-draft[data-session-id="__new__"]'))`, 'mobile linked draft shown before search/Active checks');
      await evalJs(`(() => {
        const inp = document.getElementById('sess-search-input');
        inp.value = 'Parent Plan';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#sessions-full-list .session-card.is-sub-card.is-linked-draft[data-session-id="__new__"]'))`, 'mobile search matching parent shows linked draft');
      const mobSearchIds = await evalJs(`Array.from(document.querySelectorAll('#sessions-full-list .session-card')).map((c) => (c.classList.contains('is-sub-card') ? '>' : '') + c.dataset.sessionId)`);
      assert.deepStrictEqual(mobSearchIds, [PLAN, '>__new__'], '#123 mobile search matching parent nests linked draft below parent');
      await evalJs(`(() => {
        const inp = document.getElementById('sess-search-input');
        inp.value = 'NoSuchSessionXYZ';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`!document.querySelector('#sessions-full-list .session-card[data-session-id="__new__"]')`, 'mobile non-matching search hides linked draft');
      await evalJs(`(() => {
        const inp = document.getElementById('sess-search-input');
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#sessions-full-list [data-session-group="g123-plan"] .session-card[data-session-id="__new__"]'))`, 'mobile search cleared');
      await evalJs(`document.getElementById('phone-more').click()`);
      await waitCond(`document.querySelector('#phone-filters[open] #btn-sess-active-toggle')?.offsetWidth > 0`, 'Active in Filters');
      await evalJs(`document.getElementById('btn-sess-active-toggle').click()`);
      await waitCond(`Boolean(document.querySelector('#sessions-full-list .session-card.is-sub-card.is-linked-draft[data-session-id="__new__"]'))`, 'mobile Active toggle keeps linked draft under active parent');
      // The phone's Active results are flat across groups. Verify actual
      // adjacency before checking the membership of the original group.
      const phoneActiveIds = await evalJs(`Array.from(document.querySelectorAll('#sessions-full-list .session-card')).map((c) => (c.classList.contains('is-sub-card') ? '>' : '') + c.dataset.sessionId)`);
      assert.strictEqual(phoneActiveIds.indexOf('>__new__'), phoneActiveIds.indexOf(PLAN) + 1, '#123 draft immediately follows active parent');
      const mobActiveIds = phoneActiveIds.filter(id => [PLAN, '>__new__', KID, '>'+KID, OTHER, 'fence-123'].includes(id));
      assert.deepStrictEqual(mobActiveIds, [PLAN, '>__new__'], '#123 mobile Active toggle nests linked draft below active parent');

      // 8. Red-team round 1 coverage: Smart Fold, Drafts filter (empty __new__), modal candidate scoping, and parked upgrade seam (empty newDraftTabProv).
      // Reset back to desktop All sessions for section 8
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      const reloadWithSetup = async (setupExpr, readyExpr, label) => {
        await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
        await waitCond(`location.pathname.endsWith('/manifest.json')`, `unload before ${label}`);
        await evalJs(setupExpr);
        await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
        await waitCond(`!location.pathname.endsWith('/manifest.json') && (${readyExpr})`, label);
      };
      await reloadWithSetup(
        `((snap) => {
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          p.activeTab = 'chat';
          p.sessActiveOnly = false;
          p.smartFoldGroups = true;
          p.selectedThreadId = '${PLAN}';
          p.openEditorTabs = ['${PLAN}', '${OTHER}', '${SOLO_PLAN}'];
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          return true;
        })(${JSON.stringify(mockState)})`,
        `document.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length >= 2`,
        'boot Smart Fold test'
      );

      // 8a. Smart Fold keeps the open draft on its own when the parent has no local tab.
      //     setSessionParent into a Smart-Fold-collapsed group clears smartFoldOverrides and expands the group.
      await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        if (!st.rows.some((r) => r.id === 'fence-123')) {
          st.rows.push({ id: 'fence-123', title: 'Fence ts plan 123', provider: 'claude', group: 'g123-plan', at: (st.rows.find((r) => r.id === '${PLAN}')?.at || Date.now()) - 15000, deviceId: '${DEV}', status: 'completed' });
        }
        window.__theoTestWs.renderSidebar();
        return true;
      })()`);
      await evalJs(`(() => {
        window.__theoTestWs.openNewLinkedSession('fence-123', 'claude');
        return true;
      })()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="__new__"]'))`, 'Open linked draft visible');
      assert.strictEqual(await evalJs(`!!document.querySelector('#ide-sidebar-tree [data-ide-open-session="fence-123"]')`), false, 'Closed parent remains hidden');
      assert.deepStrictEqual(
        await groupIds('g123-plan'),
        ['__new__', PLAN, OTHER],
        '#123 Smart Fold shows the linked draft as a standalone row'
      );
      // Fold g123-plan under Smart Fold, then link SOLO_PLAN under PLAN -> g123-plan expands immediately
      await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] [data-group-act="toggle"]')?.click()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"]')?.classList.contains('collapsed')`, 'g123-plan folded under Smart Fold');
      await evalJs(`(() => {
        const b = document.createElement('button');
        b.setAttribute('data-sess-act', 'link-parent');
        b.setAttribute('data-id', '${SOLO_PLAN}');
        document.body.appendChild(b);
        b.click();
        b.remove();
        return true;
      })()`);
      await waitCond(`document.getElementById('link-parent-modal')?.hidden === false`, 'link modal opened for SOLO_PLAN');
      await evalJs(`document.querySelector('#link-parent-list [data-link-parent-pick="${PLAN}"]')?.click()`);
      await waitCond(`!document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"]')?.classList.contains('collapsed') && Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row.is-sub-row[data-ide-open-session="${SOLO_PLAN}"]'))`, 'setSessionParent clears Smart Fold override and expands g123-plan');

      // 8b. Drafts filter keeps an empty linked __new__ visible under its parent when another session holds a draft.
      await reloadWithSetup(
        `(() => {
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          p.smartFoldGroups = false;
          p.selectedThreadId = '${OTHER}';
          p.composerMode = 'reply';
          p.newSessionParentId = '';
          p.sidebarFilter = 'all';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
          const d = JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{"v":1,"items":{}}');
          d.items = d.items || {};
          d.items['${PLAN}'] = { text: 'Parent draft keeping filter active', refs: [], at: Date.now() };
          delete d.items['__new__'];
          localStorage.setItem('theo_composer_drafts_v1', JSON.stringify(d));
          sessionStorage.setItem('__theo_test_keep_drafts', '1');
          return true;
        })()`,
        `document.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length >= 3`,
        'boot for Drafts filter test'
      );
      await evalJs(`(() => {
        window.__theoTestWs.openNewLinkedSession('${PLAN}', 'claude');
        const inp = document.getElementById('composer-input');
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('blur', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`!document.getElementById('ide-drafts-chip')?.hidden`, 'Drafts chip visible from PLAN draft');
      await evalJs(`document.getElementById('ide-drafts-chip')?.click()`);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]'))`, 'empty linked draft remains visible in Drafts filter');
      assert.deepStrictEqual(await groupIds('g123-plan'), [PLAN, '>__new__'], '#123 Drafts filter keeps empty linked __new__ beneath PLAN');
      await evalJs(`document.getElementById('ide-drafts-chip')?.click()`);
      await waitCond(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').sidebarFilter === 'all'`, 'exit Drafts filter');

      // 8c. Modal candidate scoping: KID (child of PLAN) and SOLO_PLAN (linked under PLAN in 8a) are excluded when linking PLAN,
      //     and hidden Desktop / other-host rows appear when unfiltered but are excluded when Hide Desktop & device filter are active.
      const modalRowsPayload = await evalJs(`(() => {
        const st = window.__theoTestWs.getState();
        const extra = [
          { id: 'desk-123', title: 'Desktop Hidden 123', provider: 'claude', claudeDesktop: true, origin: 'claude_desktop', at: Date.now() - 5000, deviceId: '${DEV}', status: 'completed' },
          { id: 'host2-123', title: 'Other Host 123', provider: 'claude', at: Date.now() - 4000, deviceId: 'other-host-123', status: 'completed' },
          { id: 'root-123', title: 'Visible Root 123', provider: 'claude', at: Date.now() - 3000, deviceId: '${DEV}', status: 'completed' }
        ];
        const soloRow = st.rows.find((r) => r && r.id === '${SOLO_PLAN}');
        if (soloRow) soloRow.parentId = '${PLAN}';
        for (const row of extra) {
          if (!st.rows.some((r) => r && r.id === row.id)) st.rows.push(row);
        }
        window.__theoTestWs.renderSidebar();
        const b = document.createElement('button');
        b.setAttribute('data-sess-act', 'link-parent');
        b.setAttribute('data-id', '${PLAN}');
        document.body.appendChild(b);
        b.click();
        b.remove();
        const picks = Array.from(document.querySelectorAll('#link-parent-list [data-link-parent-pick]')).map((el) => el.getAttribute('data-link-parent-pick'));
        document.getElementById('link-parent-close')?.click();
        return {
          before: {
            hasKid: picks.includes('${KID}'),
            hasSolo: picks.includes('${SOLO_PLAN}'),
            hasDesktop: picks.includes('desk-123'),
            hasOtherHost: picks.includes('host2-123'),
            hasRoot: picks.includes('root-123')
          },
          rows: st.rows
        };
      })()`);
      assert.deepStrictEqual(
        modalRowsPayload.before,
        { hasKid: false, hasSolo: false, hasDesktop: true, hasOtherHost: true, hasRoot: true },
        `#123 unfiltered link modal excludes own children/linked children and includes Desktop/other-host/root: ${JSON.stringify(modalRowsPayload.before)}`
      );
      await reloadWithSetup(
        `(() => {
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          p.hideClaudeDesktop = true;
          p.selectedDeviceFilter = '${DEV}';
          sessionStorage.removeItem('__theo_test_keep_drafts');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
          return true;
        })()`,
        `Boolean(window.__theoIngestHostState && document.querySelector('#ide-sidebar-tree .ide-tree-row'))`,
        'boot with Hide Desktop and device filter'
      );
      const modalScopeFiltered = await evalJs(`((rows) => {
        window.__theoIngestHostState({
          generatedAt: new Date().toISOString(),
          device: { id: '${DEV}', name: 'Build PC 123', online: true },
          devices: [
            { id: '${DEV}', name: 'Build PC 123', online: true },
            { id: 'other-host-123', name: 'Other PC 123', online: true }
          ],
          providers: {
            antigravity: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'antigravity:default', email: 'dev@example.com', active: true }] },
            claude: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'claude:default', email: 'dev@example.com', active: true }] }
          },
          groups: [{ id: 'g123-plan', name: 'Plan Group 123' }],
          rows
        }, '${DEV}');
        const b = document.createElement('button');
        b.setAttribute('data-sess-act', 'link-parent');
        b.setAttribute('data-id', '${PLAN}');
        document.body.appendChild(b);
        b.click();
        b.remove();
        const picks = Array.from(document.querySelectorAll('#link-parent-list [data-link-parent-pick]')).map((el) => el.getAttribute('data-link-parent-pick'));
        document.getElementById('link-parent-close')?.click();
        return {
          hasKid: picks.includes('${KID}'),
          hasSolo: picks.includes('${SOLO_PLAN}'),
          hasDesktop: picks.includes('desk-123'),
          hasOtherHost: picks.includes('host2-123'),
          hasRoot: picks.includes('root-123')
        };
      })(${JSON.stringify(modalRowsPayload.rows)})`);
      assert.deepStrictEqual(
        modalScopeFiltered,
        { hasKid: false, hasSolo: false, hasDesktop: false, hasOtherHost: false, hasRoot: true },
        `#123 filtered link modal excludes hidden Desktop, other-host, and child rows: ${JSON.stringify(modalScopeFiltered)}`
      );

      // 8d. Upgrade seam: parked linked draft persisted with empty newDraftTabProv ('') still renders beneath parent via fallback provider.
      await reloadWithSetup(
        `((snap) => {
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            composerMode: 'reply',
            selectedThreadId: '${OTHER}',
            openEditorTabs: ['${OTHER}', '${PLAN}'],
            newDraftTabProv: '',
            newDraftTabClosed: false,
            sidebarFilter: 'all',
            theme: 'dark',
            themeUserSet: true
          }));
          localStorage.setItem('theo_composer_drafts_v1', JSON.stringify({
            v: 1,
            items: { __new__: { text: 'Parked upgrade draft 123', refs: [], parentId: '${PLAN}', groupId: 'g123-plan', at: Date.now() } }
          }));
          sessionStorage.setItem('__theo_test_keep_drafts', '1');
          return true;
        })(${JSON.stringify(mockState)})`,
        `Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="g123-plan"] .ide-tree-row.is-sub-row.is-linked-draft[data-ide-open-session="__new__"]'))`,
        'parked upgrade draft with empty newDraftTabProv renders under PLAN'
      );
      assert.strictEqual(
        await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv || ''`),
        'claude',
        '#123 parked upgrade draft inherits parent provider when newDraftTabProv is empty'
      );

      // A child row offers Unlink in place of New Linked Session.
      await openRowMenu(KID);
      const unlinkMenu = '#ide-context-menu:not([hidden]) #session-main [data-sess-act="unlink-parent"]';
      await waitCond(`Boolean(document.querySelector('${unlinkMenu}'))`, 'child menu Unlink');
      assert.strictEqual(await evalJs(`document.querySelector('${unlinkMenu}').textContent.trim()`), 'Unlink');
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#ide-context-menu [data-ctx-menu-act="new-linked"]'))`), false);
      const menuPt = await pointAt(unlinkMenu);
      await mouse('mouseMoved', menuPt.x, menuPt.y);
      await mouse('mousePressed', menuPt.x, menuPt.y, 'left');
      await mouse('mouseReleased', menuPt.x, menuPt.y, 'left');
      await waitCond(`window.__theoTestWs.getState().rows.find(r => r.id === '${KID}')?.parentId === '' &&
        Boolean(document.querySelector('.ide-tree-row:not(.is-sub-row)[data-ide-open-session="${KID}"]'))`, 'menu unlink restores standalone session');

      console.log('[PASS] Adversarial #123: linked draft renders directly below parent before typing or sending, with 1-click inline New linked session action & Alt+L shortcut (0-child & multi-child parents, pointer hover, empty box, provider switch, filters, search, Active/Running/Open/Drafts/SmartFold filters, chat Link under Plan modal & scoping, setSessionParent collapsed/SmartFold group expand, parked upgrade seam, split pane, title update, parked reopen, child-of-child, Inbox exit, narrow sidebar, keyboard guards, backtick sanitization, mobile Sessions card, close & detach)');
    } finally {
      srv.mockStatePayload = prevState;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 650, button: 'none' }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); sessionStorage.removeItem('__theo_test_keep_drafts'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
    }
  }
};
