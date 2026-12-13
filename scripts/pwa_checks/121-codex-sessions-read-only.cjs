'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #121: Codex sessions are listed, opened read-only and searched (owner 2026-12-12, Codex plan Phase 4:
// "A Codex filter, with sessions listed, opened and searchable. Read-only."). A PC lists its Codex sessions as Codex
// rows (theo-hub store.js scanCodexSessions): the desktop sidebar and the phone Sessions list get a Codex choice in their
// provider filter (shown only while Codex has sessions), each row wears the Codex mark and opens its history under
// its own name, the message box gives way to a note that says the session is read-only, and nothing typed there is
// sent. Search asks the PC for Codex hits and lists them as Codex. THEO's own filing (archive, rename) goes to the PC;
// a command through the engine (a reply) never does. The features the app opens for Codex are the PC's own matrix rows.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, repoRoot }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const prevSearch = srv.mockSearchHandler;
    const now = Date.now();
    const row = (id, provider, title, extra = {}) => ({
      id,
      title,
      provider,
      folder: 'ledger-demo',
      model: provider === 'codex' ? 'gpt-6.3-astra' : 'Model',
      status: 'idle',
      dot: 'idle',
      at: now - 1000,
      updatedAt: now - 1000,
      ...extra
    });
    const rows = [
      row('p121-claude', 'claude', 'A Claude session'),
      row('p121-agy', 'antigravity', 'An Antigravity session'),
      row('p121-codex-a', 'codex', 'Ledger rule in Codex'),
      row('p121-codex-b', 'codex', 'A Codex turn that failed', { status: 'failed', dot: 'failed' })
    ];
    srv.mockStatePayload = {
      ok: true,
      groups: [],
      rows,
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
    const searched = [];
    srv.mockThreadHandler = (sp) =>
      sp.get('id') === 'p121-codex-a'
        ? {
            id: 'p121-codex-a',
            provider: 'codex',
            title: 'Ledger rule in Codex',
            readOnly: true,
            folder: 'ledger-demo',
            model: 'gpt-6.3-astra',
            status: 'idle',
            updatedAt: now - 1000,
            messages: [
              { id: 'u1', role: 'user', text: 'Explain the ledger rule please', createdAt: new Date(now - 5000).toISOString(), status: 'DONE', toolCalls: [] },
              {
                id: 'a1',
                role: 'assistant',
                text: 'The ledger rule: every **debit** has a matching credit.',
                createdAt: new Date(now - 4000).toISOString(),
                status: 'DONE',
                toolCalls: [{ id: 'call_1', name: 'run_command', kind: 'cmd', label: 'Ran command', summary: 'echo ledger-check', snippet: '$ echo ledger-check\nledger-check' }]
              }
            ]
          }
        : null;
    srv.mockSearchHandler = (sp) => {
      searched.push({ q: sp.get('q'), provider: sp.get('provider') || '' });
      const hits = [
        { sessionId: 'p121-codex-a', provider: 'codex', title: 'Ledger rule in Codex', matchCount: 1, hasUserHit: true, bestHit: { messageId: 'u1', role: 'user', snippet: 'Explain the needle121 rule' }, hits: [] },
        { sessionId: 'p121-claude', provider: 'claude', title: 'A Claude session', matchCount: 1, hasUserHit: true, bestHit: { messageId: 'c1', role: 'user', snippet: 'a needle121 in Claude' }, hits: [] }
      ];
      const want = sp.get('provider') || 'all';
      return { ok: true, results: want === 'all' ? hits : hits.filter((h) => h.provider === want), offlineHosts: [] };
    };
    // THEO_PWA_SHOT_DIR (as other checks): a picture of the read-only view and of the phone list, for the hand-off.
    const shot = async (name) => {
      if (!process.env.THEO_PWA_SHOT_DIR) return;
      const img = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, name), Buffer.from(img.data, 'base64'));
    };
    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Adversarial #121 timeout: ${label}`);
    };
    const boot = async (width, height, mobile, prefs) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      await evalJs(`((snap, prefs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(prefs)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; return true; })()`);
      await evalJs(`(() => window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true)()`);
      await waitCond(`(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'p121-codex-a')`, 'Codex rows from the PC');
    };
    try {
      // 0. The features the app opens for Codex are the PC's own matrix rows that say 'impl' for Codex.
      await boot(1440, 900, false, { activeTab: 'chat', theme: 'dark', themeUserSet: true, selectedThreadId: '__home__', sidebarProvider: 'all' });
      const open = await evalJs(`(() => {
        const w = window.__theoTestWs;
        return { features: (w.openFeatures && w.openFeatures().codex) || null };
      })()`);
      const hubCap = path.resolve(repoRoot, '..', 'theo-hub', 'compat', 'provider-capabilities.cjs');
      if (fs.existsSync(hubCap)) {
        const cap = require(hubCap);
        const impl = Object.keys(cap.CAPABILITY_MATRIX).filter((k) => cap.CAPABILITY_MATRIX[k].codex?.status === 'impl').sort();
        assert.deepStrictEqual(open.features ? [...open.features].sort() : null, impl, '#121 the app opens for Codex exactly the rows the PC built for it');
      }

      // 1. Desktop sidebar: a Codex choice in the provider bar, its count, the Codex mark on each row.
      await waitCond(`(() => { const b = document.querySelector('#ide-provider-bar [data-side-prov="codex"]'); return Boolean(b && !b.hidden && document.getElementById('ide-provider-bar').hidden === false); })()`, 'Codex filter button');
      const bar = await evalJs(`(() => {
        const btn = document.querySelector('#ide-provider-bar [data-side-prov="codex"]');
        const rowEl = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p121-codex-a"]');
        return {
          count: btn.querySelector('.ide-prov-count')?.textContent || '',
          glyph: (btn.querySelector('.prov-glyph')?.innerHTML || '').includes('M4.75 6.25'),
          rowProv: rowEl ? rowEl.getAttribute('data-session-prov') : null,
          rowGlyph: rowEl ? rowEl.innerHTML.includes('M4.75 6.25') : false,
          columns: getComputedStyle(document.getElementById('ide-provider-bar')).gridAutoColumns
        };
      })()`);
      assert.deepStrictEqual([bar.count, bar.glyph, bar.rowProv, bar.rowGlyph], ['2', true, 'codex', true], `#121 the Codex filter button and rows: ${JSON.stringify(bar)}`);
      await evalJs(`(() => { document.querySelector('#ide-provider-bar [data-side-prov="codex"]').click(); return true; })()`);
      await waitCond(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p121-claude"]').length === 0`, 'Codex filter applied');
      const scoped = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')).map((el) => el.getAttribute('data-ide-open-session')).filter((id) => /^p121-/.test(id)).filter((id, i, a) => a.indexOf(id) === i).sort()`);
      assert.deepStrictEqual(scoped, ['p121-codex-a', 'p121-codex-b'], `#121 the Codex filter shows only Codex sessions: ${JSON.stringify(scoped)}`);

      // 2. Opening a Codex session: its history under its own name, the message box replaced by the read-only note.
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p121-codex-a"]').click(); return true; })()`);
      await waitCond(`/every \\*?\\*?debit|matching credit/.test(document.getElementById('chat-stream')?.innerText || '')`, 'Codex history shown', 8000);
      const view = await evalJs(`(() => {
        const form = document.getElementById('chat-composer-form');
        const note = document.getElementById('composer-readonly-note');
        const box = document.getElementById('composer-box');
        return {
          readOnly: form.classList.contains('is-read-only'),
          note: note && !note.hidden ? note.innerText : '',
          boxShown: Boolean(box && box.offsetParent !== null),
          badgeCodex: (document.getElementById('chat-prov-badge')?.innerHTML || '').includes('M4.75 6.25'),
          stream: document.getElementById('chat-stream')?.innerText || '',
          cached: (window.__theoTestWs.getThreadsCache() || {})['p121-codex-a']?.provider || ''
        };
      })()`);
      assert.deepStrictEqual(
        [view.readOnly, /Codex session, read-only here/.test(view.note), view.boxShown, view.badgeCodex, view.cached],
        [true, true, false, true, 'codex'],
        `#121 a Codex session opens read-only under its own name: ${JSON.stringify({ ...view, stream: view.stream.slice(0, 200) })}`
      );
      await shot('codex-read-only-desktop.png');
      assert.ok(/Explain the ledger rule please/.test(view.stream) && /echo ledger-check|Ran command|1 command/.test(view.stream), `#121 its prompt and command step show: ${view.stream.slice(0, 400)}`);

      // 3. Nothing typed for a Codex session is sent; THEO's own filing and a history read go to the PC.
      await evalJs(`(() => {
        window.__sent121 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => { window.__sent121.push({ type: cmd.type, provider: cmd.provider === undefined ? null : cmd.provider, subAction: cmd.subAction || '' }); return { ok: true, mode: 'quarantined' }; };
        const inp = document.getElementById('composer-input');
        inp.value = 'reply-121 should never be sent';
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })()`);
      await new Promise((r) => setTimeout(r, 400));
      const afterSubmit = await evalJs(`({ sent: window.__sent121.slice(), kept: document.getElementById('composer-input').value })`);
      assert.deepStrictEqual(afterSubmit.sent, [], `#121 a reply typed in a Codex session is never sent: ${JSON.stringify(afterSubmit)}`);
      assert.strictEqual(afterSubmit.kept, 'reply-121 should never be sent', '#121 and the text stays in the box');
      const cmds = await evalJs(`(async () => {
        const d = window.__theoTestWs.dispatchRemoteCommand;
        const out = {};
        out.send = await d({ type: 'send', provider: 'codex', threadId: 'p121-codex-a', prompt: 'hello' });
        // The same reply naming no provider, or a live one: refused by the session's own provider (red-team 2026-12-12).
        out.sendBare = await d({ type: 'send', threadId: 'p121-codex-a', prompt: 'hello' });
        out.sendAgy = await d({ type: 'send', provider: 'antigravity', threadId: 'p121-codex-a', prompt: 'hello' });
        out.groupNew = await d({ type: 'sessionAction', subAction: 'groupCreate', provider: 'codex', ids: ['p121-codex-a'], name: 'Codex work' });
        out.interrupt = await d({ type: 'interrupt', provider: 'codex', threadId: 'p121-codex-a' });
        out.archive = await d({ type: 'sessionAction', subAction: 'archive', provider: 'codex', id: 'p121-codex-a', ids: ['p121-codex-a'], value: true });
        out.rename = await d({ type: 'sessionAction', subAction: 'rename', provider: 'codex', id: 'p121-codex-a', name: 'Renamed 121' });
        out.history = await d({ type: 'requestThread', provider: 'codex', threadId: 'p121-codex-a' });
        await new Promise((r) => setTimeout(r, 250));
        out.sent = window.__sent121.slice();
        return out;
      })()`);
      assert.deepStrictEqual(
        [cmds.send.blocked, cmds.interrupt.blocked, cmds.sendBare.blocked, cmds.sendAgy.blocked],
        ['provider-not-live', 'provider-not-live', 'provider-not-live', 'provider-not-live'],
        `#121 a reply or a stop through Codex's engine is refused, whatever provider it names: ${JSON.stringify([cmds.send, cmds.interrupt, cmds.sendBare, cmds.sendAgy])}`
      );
      assert.deepStrictEqual(
        cmds.sent.map((c) => [c.type, c.provider, c.subAction]),
        [
          ['sessionAction', 'codex', 'groupCreate'],
          ['sessionAction', 'codex', 'archive'],
          ['sessionAction', 'codex', 'rename'],
          ['requestThread', 'codex', '']
        ],
        `#121 THEO's own filing and a history read of a Codex session go to the PC: ${JSON.stringify(cmds.sent)}`
      );

      // 4. Phone: the Sessions list's Codex choice, Codex cards, and search hits listed as Codex.
      await evalJs(`(() => { delete window.__THEO_TEST_QUARANTINE_RES; delete window.__sent121; return true; })()`);
      await boot(390, 844, true, { activeTab: 'sessions', theme: 'dark', themeUserSet: true, selectedThreadId: '__home__', sessProvider: 'all' });
      await waitCond(`(() => { const b = document.querySelector('#sess-provider-seg [data-prov="codex"]'); return Boolean(b && !b.hidden && !document.getElementById('sess-provider-seg').hidden); })()`, 'phone Codex filter');
      await evalJs(`(() => { document.querySelector('#sess-provider-seg [data-prov="codex"]').click(); return true; })()`);
      await waitCond(`(() => { const ids = Array.from(document.querySelectorAll('.session-card[data-session-id]')).map((el) => el.getAttribute('data-session-id')); return ids.includes('p121-codex-a') && !ids.includes('p121-claude'); })()`, 'phone Codex cards only');
      const cards = await evalJs(`Array.from(document.querySelectorAll('.session-card[data-session-id]')).filter((el) => /^p121-/.test(el.getAttribute('data-session-id'))).map((el) => [el.getAttribute('data-session-id'), el.getAttribute('data-session-prov')]).sort()`);
      assert.deepStrictEqual(cards, [['p121-codex-a', 'codex'], ['p121-codex-b', 'codex']], `#121 phone Codex cards: ${JSON.stringify(cards)}`);
      await shot('codex-sessions-phone.png');
      await evalJs(`(() => { const inp = document.getElementById('sess-search-input'); inp.value = 'needle121'; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await waitCond(`document.querySelectorAll('[data-open-search-hit="p121-codex-a"]').length > 0`, 'Codex search hit', 8000);
      const hits = await evalJs(`Array.from(document.querySelectorAll('[data-open-search-hit]')).map((el) => [el.getAttribute('data-open-search-hit'), el.getAttribute('data-session-prov')]).filter((h) => /^p121-/.test(h[0])).filter((h, i, a) => a.findIndex((x) => x[0] === h[0]) === i).sort()`);
      assert.deepStrictEqual(hits, [['p121-codex-a', 'codex']], `#121 a search filtered to Codex lists the Codex hit as Codex: ${JSON.stringify(hits)}`);
      assert.ok(searched.some((s) => s.q === 'needle121' && s.provider === 'codex'), `#121 the search asked the PC for Codex hits: ${JSON.stringify(searched)}`);

      console.log(
        '[PASS] Adversarial #121: Codex sessions are listed under their own Codex filter and mark (desktop and phone), open ' +
          'read-only under their own name with the message box replaced by a note and nothing typed ever sent, and are ' +
          'searched as Codex; THEO\'s own filing and history reads go to the PC, engine commands never do; the app opens ' +
          'for Codex exactly the rows the PC built'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      srv.mockSearchHandler = prevSearch;
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        delete window.__THEO_TEST_QUARANTINE_RES;
        delete window.__sent121;
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
