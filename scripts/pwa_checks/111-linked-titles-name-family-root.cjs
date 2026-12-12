'use strict';

// Adversarial #111: a new linked session's draft names its family by the root's short title, so names never pile up
// (2026-12-12, from the owner's "the side bar is lagging a bit ... the locations are moving": rows read "Build #1 from
// "Build #3 and #4 from Context: Plan: Hospitality…""). Holds:
//   1. The short title (sidebar.js familyShortTitle): THEO's Context line and session-link markup dropped, THEO's own
//      grouping heads peeled back to the words they quote (older bracket- and quote-stripped titles too), a typed
//      sentence that merely starts "Build … from" never peeled, an 80-character cut on a word.
//   2. A grouping button under a reply in a linked session that was itself started from a grouping: the draft's first
//      line (the new session's name) quotes the family root's short title; the Context line still names and links
//      the session the reply is in, without nested links.
//   3. New Linked Session from the row menu of a linked row whose root has a piled title: the draft's Context line
//      names the root's short title.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState111 = srv.mockStatePayload;
    const prevThreadHandler111 = srv.mockThreadHandler;
    const now111 = Date.now();
    const ROOT = 'a1110001-0000-4000-8000-000000000001';
    const KID = 'a1110002-0000-4000-8000-000000000002';
    const PILED_ROOT_TITLE =
      'Build #1 and #2 from "Build #1 and #2 from Build #2 from Context: Plan: Release pipeline browser suite scoping(conversation://6603a4b4-4239-4a57-8325-c96794b1496…';
    const KID_TITLE = 'Build #3 from "Release pipeline browser suite scoping" (Session A of its recommended grouping: one release).';
    const reply111 = [
      'Shipped.',
      '',
      '**Suggestions (not built):**',
      '1. Keep the newest list per PC. Impact: Moderate. Timing: Now. Build: M (js/transport.js)',
      '2. One clean title. Impact: Moderate. Timing: Now. Build: S (store.js)',
      '',
      'Recommended grouping: Session A = #1 alone. Session B = #2 alone.'
    ].join('\n');
    const baseRow111 = { provider: 'claude', folder: 'theo', model: 'Claude Opus 4.6', status: 'completed', dot: 'idle', group: 'grp111' };
    const rows111 = [
      { ...baseRow111, id: ROOT, title: PILED_ROOT_TITLE, open: true, at: now111 - 90000 },
      { ...baseRow111, id: KID, title: KID_TITLE, open: true, parentId: ROOT, parentUpdatedAt: now111 - 20000, at: now111 - 20000 }
    ];
    const thrMap111 = {
      [ROOT]: { id: ROOT, provider: 'claude', title: PILED_ROOT_TITLE, model: 'Claude Opus 4.6', messages: [{ id: 'u111-r', role: 'user', text: 'Plan', toolCalls: [] }] },
      [KID]: {
        id: KID,
        provider: 'claude',
        title: KID_TITLE,
        model: 'Claude Opus 4.6',
        messages: [
          { id: 'u111-0', role: 'user', text: 'Next?', toolCalls: [] },
          { id: 'a111-0', role: 'assistant', text: reply111, toolCalls: [] }
        ]
      }
    };
    srv.mockStatePayload = {
      ok: true,
      groups: [{ id: 'grp111', name: 'Titles 111' }],
      groupOrder: ['grp111'],
      rows: rows111,
      workspaces: [{ id: 'w111-theo', name: 'theo', path: 'C:/x/bhfirms/theo', branch: 'main', dirtyCount: 0 }],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 4.6'] }
      }
    };
    srv.mockThreadHandler = (sp) => thrMap111[sp.get('id')] || null;
    const waitCond111 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(`JSON.stringify({ val: document.getElementById('composer-input')?.value || '', btns: document.querySelectorAll('#chat-stream .turn-grouping-btn').length, sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '' })`).catch(() => '');
      throw new Error(`Adversarial #111 timeout: ${label} ${diag}`);
    };
    const mouse111 = (type, x, y, button = 'none') =>
      cdp.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: button === 'none' ? 0 : 1 }, sessionId);
    const pointAt111 = (sel) =>
      evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2) }; })()`);

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: ${JSON.stringify(KID)},
          openEditorTabs: [${JSON.stringify(ROOT)}, ${JSON.stringify(KID)}],
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thrMap111)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond111(`Boolean(document.getElementById('mobile-sync-btn')) && Boolean(window.__theoGrouping && window.__theoGrouping.familyTitle)`, 'boot + grouping hook');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);

      // 1. The short title.
      const rules111 = await evalJs(`(() => {
        const F = window.__theoGrouping.familyTitle;
        const long = 'word '.repeat(30).trim();
        return {
          plain: F('top up manufacturing app'),
          context: F('Context: [Plan: Bazooka client page insights](conversation://8598f232-dbd0) commence phase 8'),
          contextOnly: F('Context: [Plan: Hospitality POS And Inventory System](conversation://868fd219-6742-44f8-87ee-926b5eb8b512)'),
          nested: F('Context: [Plan: Context: Plan: Hospitality POS And Inventory System(conversation://868fd219-6742-44f8-87ee-926b5eb8b512…'),
          head: F('Build #1 from "top up manufacturing app" (Session A of its recommended grouping: a small, separate fix)'),
          phaseHead: F('Build Phase 2 and #1 from "the side bar is lagging a bit" (Session B of its recommended grouping: both about titles)'),
          piled: F(${JSON.stringify(PILED_ROOT_TITLE)}),
          piledContext: F('Build #1 from "Build #3 and #4 from Context: Plan: Hospitality POS And Inventory System(conversation://868fd219-6742-44…'),
          mention: F('Build #2 from "Build #1 from @this i already answered on the phone so why is it still showing?(conversation://c04e0677-84d7…'),
          cutWhere: F('Build #1 from "Context: Plan: Build #1 from Build #1 from Theo PWA sessions closing automatically (Session A of its rec…'),
          typedBuild: F('Build Phase 2 from scratch with a cleaner schema'),
          typedFrom: F('Build #1 from scratch please'),
          typedQuote: F('Build #1 from "scratch" please'),
          typedNested: F('Build #1 from "Build #2 from "X" (Session A of its recommended grouping)" again'),
          promptName: window.__theoGrouping.promptTitle(${JSON.stringify(`Context: [Plan: Bazooka client page insights](conversation://8598f232-dbd0)\n\n[@Phase 5 rec](conversation://aa50) is it done?\n\n[Referenced Session Context]:\nx`)}),
          promptOnlyContext: window.__theoGrouping.promptTitle(${JSON.stringify('Context: [Plan: Bazooka client page insights](conversation://8598f232-dbd0)\n\n')}),
          promptLong: window.__theoGrouping.promptTitle('word '.repeat(40)).length,
          promptHostileMs: (() => { const t0 = performance.now(); window.__theoGrouping.promptTitle('x ' + '['.repeat(200000)); return performance.now() - t0 < 200; })(),
          planPrefix: F('Plan: Bazooka client page insights'),
          long: F(long),
          noPeel: F('Build #1 from "Root idea" (Session A of its recommended grouping).', { peel: false, max: 120 }),
          empty: F(''),
          brackets: F('Fix [the] "quoted" bits')
        };
      })()`);
      assert.deepStrictEqual(
        rules111,
        {
          plain: 'top up manufacturing app',
          context: 'commence phase 8',
          contextOnly: 'Hospitality POS And Inventory System',
          nested: 'Hospitality POS And Inventory System',
          head: 'top up manufacturing app',
          phaseHead: 'the side bar is lagging a bit',
          piled: 'Release pipeline browser suite scoping',
          piledContext: 'Hospitality POS And Inventory System',
          mention: '@this i already answered on the phone so why is it still showing?',
          cutWhere: 'Theo PWA sessions closing automatically',
          typedBuild: 'Build Phase 2 from scratch with a cleaner schema',
          typedFrom: 'Build #1 from scratch please',
          typedQuote: 'Build #1 from scratch please',
          typedNested: 'Build #1 from Build #2 from X (Session A of its recommended grouping) again',
          promptName: '@Phase 5 rec is it done?',
          promptOnlyContext: 'Plan: Bazooka client page insights',
          promptLong: 120,
          promptHostileMs: true,
          planPrefix: 'Bazooka client page insights',
          long: `${'word '.repeat(15).trim()}…`,
          noPeel: 'Build #1 from Root idea (Session A of its recommended grouping).',
          empty: '',
          brackets: 'Fix the quoted bits'
        },
        JSON.stringify(rules111)
      );
      assert.ok(rules111.long.length <= 80, JSON.stringify(rules111.long));

      // 2. A grouping button in the linked session: its name quotes the family root's short title.
      await waitCond111(`document.querySelectorAll('#chat-stream .turn-grouping-btn').length === 2`, 'grouping buttons drawn');
      await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.querySelectorAll('#chat-stream .turn-grouping-btn')[1]?.click(); return true; })()`);
      await waitCond111(`(document.getElementById('composer-input')?.value || '').startsWith('Build #2 from')`, 'Session B fill');
      const fill111 = await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        return { val: document.getElementById('composer-input')?.value || '', parent: p.newSessionParentId || '', cmd: window.__theoLastQuarantinedCmd || null };
      })()`);
      const lines111 = fill111.val.split('\n');
      assert.strictEqual(
        lines111[0],
        'Build #2 from "Release pipeline browser suite scoping" (Session B of its recommended grouping).',
        JSON.stringify(fill111)
      );
      assert.strictEqual(
        lines111[lines111.length - 1],
        `Context: [Build #3 from Release pipeline browser suite scoping (Session A of its recommended grouping: one release).](conversation://${KID})`,
        JSON.stringify(fill111)
      );
      assert.strictEqual((fill111.val.match(/conversation:\/\//g) || []).length, 1, 'one link, to the source session');
      assert.deepStrictEqual({ parent: fill111.parent, cmd: fill111.cmd }, { parent: ROOT, cmd: null }, JSON.stringify(fill111));

      // 3. New Linked Session from the row menu of the linked row: the Context line names the root's short title.
      await evalJs(`(() => { const i = document.getElementById('composer-input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      const rowPt = await pointAt111(`.ide-tree-row[data-ide-open-session="${KID}"]`);
      assert.ok(rowPt, '#111 the linked row is drawn');
      await mouse111('mouseMoved', rowPt.x, rowPt.y);
      await mouse111('mousePressed', rowPt.x, rowPt.y, 'right');
      await mouse111('mouseReleased', rowPt.x, rowPt.y, 'right');
      await waitCond111(`Boolean(document.querySelector('[data-ctx-menu-act="new-linked"]'))`, 'New Linked Session in the row menu');
      const itemPt = await pointAt111('[data-ctx-menu-act="new-linked"]');
      await mouse111('mouseMoved', itemPt.x, itemPt.y);
      await mouse111('mousePressed', itemPt.x, itemPt.y, 'left');
      await mouse111('mouseReleased', itemPt.x, itemPt.y, 'left');
      await waitCond111(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.selectedThreadId === '__new__' && p.newSessionParentId === ${JSON.stringify(ROOT)} && (document.getElementById('composer-input')?.value || '').startsWith('Context: [Plan: '); })()`,
        'new linked draft open'
      );
      const linked111 = await evalJs(`document.getElementById('composer-input')?.value || ''`);
      assert.strictEqual(linked111, `Context: [Plan: Release pipeline browser suite scoping](conversation://${ROOT})\n\n`, JSON.stringify(linked111));

      // 4. Sent, the draft is named as the PC will name the session (its typed words, by the PC's rules), never the
      //    raw "Context: [Plan: …](conversa" first. The send is held, then fails, so nothing is left behind.
      await evalJs(`(() => {
        window.__s111Gate = null;
        window.__s111Send = null;
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          if (!cmd || cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
          window.__s111Send = { draft: cmd.draftThreadId || '' };
          await new Promise((r) => { window.__s111Gate = r; });
          return { ok: false, mode: 'edge_ws', noRetry: true, error: 'Check #111 ended' };
        };
        const inp = document.getElementById('composer-input');
        inp.value = (inp.value || '') + 'commence phase 8';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn').click();
        return true;
      })()`);
      await waitCond111(`Boolean(window.__s111Send && window.__s111Send.draft)`, 'send dispatched');
      const draft111 = await evalJs(`window.__s111Send.draft`);
      await waitCond111(
        `Boolean(document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${draft111}"]'))`,
        'draft tab drawn'
      );
      const draftName111 = await evalJs(`(document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${draft111}"]')?.textContent || '').replace(/\\s+/g, ' ').trim()`);
      assert.ok(draftName111.includes('commence phase 8'), JSON.stringify(draftName111));
      assert.ok(!/Context|conversa/.test(draftName111), JSON.stringify(draftName111));
      await evalJs(`(() => { const g = window.__s111Gate; window.__s111Gate = null; if (g) g(); return true; })()`);
      await waitCond111(`!document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${draft111}"]')`, 'failed send removes its draft tab');

      console.log('[PASS] Adversarial #111: a new linked session names its family by the root\'s short title (grouping head, New Linked Session); THEO\'s Context lines and grouping heads never pile up in a name');
    } finally {
      srv.mockStatePayload = prevState111;
      srv.mockThreadHandler = prevThreadHandler111;
      await mouse111('mouseMoved', 2, 2).catch(() => {});
      await evalJs(`(() => {
        const g = window.__s111Gate;
        window.__s111Gate = null;
        if (g) g();
        window.__THEO_TEST_QUARANTINE_RES = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        document.querySelectorAll('.ide-ctx-menu, [data-ctx-menu]').forEach((m) => m.remove?.());
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
