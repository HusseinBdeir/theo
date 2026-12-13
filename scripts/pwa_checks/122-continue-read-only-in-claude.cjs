'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// The PC's one name cleaner (theo-hub data.js), found as check #116 finds it.
function loadHubSessionTitleCleaner(repoRoot) {
  const cands = [
    process.env.THEO_HUB_ROOT ? path.resolve(process.env.THEO_HUB_ROOT) : '',
    path.resolve(repoRoot, '..', 'theo-hub'),
    path.join(os.homedir(), 'bhfirms', 'theo-hub')
  ].filter(Boolean);
  for (const c of cands) {
    const p = path.join(c, 'data.js');
    if (fs.existsSync(p)) return { file: p, clean: require(p).cleanSessionTitleText };
  }
  throw new Error(`#122 theo-hub data.js not found under ${cands.join(', ')}. Set THEO_HUB_ROOT.`);
}

// Adversarial #122: "Continue in Claude Code" on a read-only Codex session (owner 2026-12-13, Codex plan idea #2: "one
// tap opens a new linked Claude session with the Codex session as its context, so terminal Codex work can carry on
// from the phone now"). Holds:
//   1. The read-only note of a Codex session (desktop and phone) carries a "Continue in Claude Code" button; on the
//      phone it sits inside the note, which stays inside the screen.
//   2. One tap opens a new Claude Code draft linked under the Codex session, in its group and repo, holding
//      `Continue "<name>" from Codex.` and a Context line that links it. Both namers name the session the same.
//      Sent as is, it goes out as a new Claude session under the Codex one (the PC turns that link and the parent into
//      the Codex session's history: theo-hub remote.js expandCrossSessionContextForSend).
//   3. A Codex session that is itself linked under a plan: the new session goes under that plan (one level) and the
//      draft still names the Codex session. A second tap replaces what the first one wrote; words the owner typed stay.
//   4. A session THEO runs (Claude) gets no such draft; an archived Codex session, or one known only from a search
//      (no row), is named in the draft but not linked (nor grouped, nor saved with a link); a name with code fences
//      reaches the draft without backticks, which would hide the link from the PC's scanner.
//   5. A family whose root is a Codex session: its "New Linked Session" starts as the tapped row's provider (an
//      Antigravity child) or as Claude Code (the Codex root), never refused, never as Codex; the phone's Codex card
//      offers + Linked as the desktop row menu does.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep, repoRoot }) {
    const hub122 = loadHubSessionTitleCleaner(repoRoot);
    assert.strictEqual(typeof hub122.clean, 'function', `#122 ${hub122.file} has cleanSessionTitleText`);
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now = Date.now();
    const DEV = 'pc122';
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
      lastWorkedAt: now - 1000,
      deviceId: DEV,
      deviceName: 'Host122',
      ...extra
    });
    const rows = [
      row('p122-codex', 'codex', 'Ledger rule in Codex', { group: 'g122' }),
      row('p122-kid', 'claude', 'A Claude child 122', { parentId: 'p122-codex', group: 'g122', lastWorkedAt: now - 2000 }),
      row('p122-agy-kid', 'antigravity', 'An Antigravity child 122', { parentId: 'p122-codex', group: 'g122', lastWorkedAt: now - 3000 }),
      row('p122-root', 'claude', 'Plan root 122', { folder: 'theo', lastWorkedAt: now - 4000 }),
      row('p122-codex-kid', 'codex', 'Codex [child] 122', { parentId: 'p122-root', lastWorkedAt: now - 5000 }),
      row('p122-codex-arch', 'codex', 'Archived Codex 122', { archived: true, group: 'g122', lastWorkedAt: now - 6000 })
    ];
    srv.mockStatePayload = {
      ok: true,
      device: { id: DEV, name: 'Host122', role: 'host' },
      devices: [{ id: DEV, name: 'Host122', online: true, local: true, sessionCount: rows.length, lastSeen: now }],
      groups: [{ id: 'g122', name: 'Ledger122', collapsed: false }],
      workspaces: [
        { id: 'w122-ledger', name: 'ledger-demo', path: 'C:/work/ledger-demo', deviceId: DEV, branch: 'main', dirtyCount: 0 },
        { id: 'w122-theo', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV, branch: 'main', dirtyCount: 0 }
      ],
      rows,
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
    srv.mockThreadHandler = (sp) => {
      const r = rows.find((x) => x.id === sp.get('id'));
      if (!r) return null;
      return {
        id: r.id,
        provider: r.provider,
        title: r.title,
        readOnly: r.provider === 'codex',
        folder: r.folder,
        model: r.model,
        status: 'idle',
        updatedAt: now - 1000,
        messages: [
          { id: `${r.id}-u`, role: 'user', text: `Work on ${r.title}`, createdAt: new Date(now - 5000).toISOString(), status: 'DONE', toolCalls: [] },
          { id: `${r.id}-a`, role: 'assistant', text: 'Half done: the parser is written, its tests are not.', createdAt: new Date(now - 4000).toISOString(), status: 'DONE', toolCalls: [] }
        ]
      };
    };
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
        await sleep(50);
      }
      throw new Error(`Adversarial #122 timeout: ${label}`);
    };
    const boot = async (width, height, mobile, prefs) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, prefs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('__theo_test_keep_drafts');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify({
        theme: 'dark',
        themeUserSet: true,
        desktopWorkbenchBootV92: true,
        composerMode: 'reply',
        openEditorTabs: [],
        closedEditorTabIds: [],
        sidebarProvider: 'all',
        sessProvider: 'all',
        sessStatus: 'all',
        sessActiveOnly: false,
        sessDraftsOnly: false,
        selectedDeviceFilter: 'all',
        composerRepoPrefix: '',
        smartFoldGroups: false,
        ...prefs
      })})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; return true; })()`);
      await evalJs(`(() => window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true)()`);
      await waitCond(`(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'p122-codex')`, 'rows from the PC');
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        window.__theoLastQuarantinedCmd = null;
        return true;
      })()`);
    };
    // The note, the button and the new-session state the page holds.
    const look = () =>
      evalJs(`(() => {
        const prefs = window.__theoTestWs.getModelRecommenderApi().getPrefs();
        const form = document.getElementById('chat-composer-form');
        const note = document.getElementById('composer-readonly-note');
        const btn = note && note.querySelector('[data-readonly-continue]');
        const box = document.getElementById('composer-box');
        const inp = document.getElementById('composer-input');
        return {
          selected: prefs.selectedThreadId,
          mode: prefs.composerMode,
          parent: prefs.newSessionParentId || '',
          group: prefs.newSessionGroupId || '',
          repo: prefs.composerRepoPrefix || '',
          readOnly: form.classList.contains('is-read-only'),
          noteShown: Boolean(note && !note.hidden && note.offsetParent !== null),
          btnFor: btn ? btn.getAttribute('data-readonly-continue') : '',
          btnText: btn ? btn.innerText.trim() : '',
          boxShown: Boolean(box && box.offsetParent !== null),
          text: inp ? inp.value : '',
          name: inp ? window.__theoGrouping.promptTitle(inp.value) : ''
        };
      })()`);
    const press = (selector) =>
      evalJs(`(() => {
        const b = document.querySelector(${JSON.stringify(selector)});
        if (!b) return 'missing';
        b.click();
        return 'ok';
      })()`);
    const sendNow = () =>
      evalJs(`(async () => {
        window.__theoLastQuarantinedCmd = null;
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 60 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        const c = window.__theoLastQuarantinedCmd || {};
        return { provider: c.provider || '', newSession: Boolean(c.newSession), prompt: String(c.prompt || ''), parentId: c.parentId || '', group: c.group || '', workspace: c.workspace || '', threadId: c.threadId || '' };
      })()`);
    const promptFor = (name, id) => `Continue "${name}" from Codex.\n\nContext: [${name}](conversation://${id})`;
    try {
      // 1. Desktop: the Codex session's read-only note carries the button.
      await boot(1440, 900, false, { activeTab: 'chat', selectedThreadId: '__home__' });
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p122-codex"]'))`, 'Codex row in the sidebar');
      await press('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p122-codex"]');
      await waitCond(`Boolean(document.querySelector('#composer-readonly-note:not([hidden]) [data-readonly-continue="p122-codex"]'))`, 'the Continue button', 8000);
      await waitCond(`/parser is written/.test(document.getElementById('chat-stream')?.innerText || '')`, 'Codex history shown', 8000);
      const note1 = await look();
      assert.deepStrictEqual(
        [note1.readOnly, note1.noteShown, note1.btnFor, note1.btnText, note1.boxShown],
        [true, true, 'p122-codex', 'Continue in Claude Code', false],
        `#122 a Codex session's note carries Continue in Claude Code: ${JSON.stringify(note1)}`
      );
      await shot('continue-in-claude-desktop-note.png');

      // 2. One tap: a new Claude Code draft under the Codex session, in its group and repo, naming it.
      assert.strictEqual(await press('#composer-readonly-note [data-readonly-continue="p122-codex"]'), 'ok', '#122 the button is there to press');
      await waitCond(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__'`, 'the new-session view');
      await sleep(150);
      const draft1 = await look();
      const want1 = promptFor('Ledger rule in Codex', 'p122-codex');
      assert.deepStrictEqual(
        [draft1.mode, draft1.parent, draft1.group, draft1.repo, draft1.readOnly, draft1.noteShown, draft1.boxShown, draft1.text],
        ['new-claude', 'p122-codex', 'g122', 'ledger-demo', false, false, true, want1],
        `#122 one tap opens a Claude Code draft linked under the Codex session: ${JSON.stringify(draft1)}`
      );
      assert.deepStrictEqual(
        [draft1.name, hub122.clean(want1)],
        ['Continue "Ledger rule in Codex" from Codex.', 'Continue "Ledger rule in Codex" from Codex.'],
        `#122 the page and the PC name the new session the same: ${JSON.stringify([draft1.name, hub122.clean(want1)])}`
      );
      const savedNew = () =>
        evalJs(`(() => { const s = (JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}').items || {}).__new__ || {}; return { text: s.text || '', parentId: s.parentId || '', groupId: s.groupId || '' }; })()`);
      const saved1 = await savedNew();
      assert.deepStrictEqual(
        saved1,
        { text: want1, parentId: 'p122-codex', groupId: 'g122' },
        `#122 the draft is saved at once with its link and group (a reload or a send from Home keeps them): ${JSON.stringify(saved1)}`
      );
      await shot('continue-in-claude-desktop-draft.png');
      const sent1 = await sendNow();
      assert.deepStrictEqual(
        [sent1.provider, sent1.parentId, sent1.group, sent1.workspace, sent1.prompt.includes('Context: [Ledger rule in Codex](conversation://p122-codex)'), sent1.threadId === 'p122-codex'],
        ['claude', 'p122-codex', 'g122', 'ledger-demo', true, false],
        `#122 sent as a new Claude session under the Codex one, never as a reply to it: ${JSON.stringify(sent1)}`
      );

      // 3. A Codex session linked under a plan: under the plan, naming the Codex session; a second tap replaces the
      // first fill; typed words stay.
      const api = `window.__theoTestWs`;
      assert.strictEqual(await evalJs(`${api}.continueReadOnlyInClaude('p122-codex-kid')`), true, '#122 a Codex child opens a draft');
      await sleep(150);
      const draft2 = await look();
      const want2 = promptFor('Codex child 122', 'p122-codex-kid');
      assert.deepStrictEqual(
        [draft2.mode, draft2.parent, draft2.group, draft2.repo, draft2.text],
        ['new-claude', 'p122-root', '', 'ledger-demo', want2],
        `#122 a Codex child: under its plan (one level), naming it, brackets dropped from the link's words: ${JSON.stringify(draft2)}`
      );
      assert.strictEqual(await evalJs(`${api}.continueReadOnlyInClaude('p122-codex')`), true, '#122 a second tap');
      await sleep(150);
      const draft3 = await look();
      assert.deepStrictEqual([draft3.parent, draft3.text], ['p122-codex', want1], `#122 a second tap replaces what the first wrote: ${JSON.stringify(draft3)}`);
      await evalJs(`(() => { const inp = document.getElementById('composer-input'); inp.value = 'my own words 122'; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(500);
      assert.strictEqual(await evalJs(`${api}.continueReadOnlyInClaude('p122-codex-kid')`), true, '#122 a tap over typed words');
      await sleep(150);
      const draft4 = await look();
      assert.deepStrictEqual(
        [draft4.parent, draft4.text],
        ['p122-root', `my own words 122\n\n${want2}`],
        `#122 words the owner typed stay, the draft goes below them: ${JSON.stringify(draft4)}`
      );
      await evalJs(`(() => { const inp = document.getElementById('composer-input'); inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(450);

      // 4. A Claude session gets no draft; an archived Codex session or one known only from a search is named, not linked.
      const before5 = await look();
      assert.strictEqual(await evalJs(`${api}.continueReadOnlyInClaude('p122-kid')`), false, '#122 a session THEO runs is not continued elsewhere');
      const after5 = await look();
      assert.deepStrictEqual([after5.parent, after5.text], [before5.parent, before5.text], `#122 and nothing changed: ${JSON.stringify(after5)}`);
      assert.strictEqual(await evalJs(`${api}.continueReadOnlyInClaude('p122-codex-arch')`), true, '#122 an archived Codex session');
      await sleep(150);
      const draft6 = await look();
      const saved6 = await savedNew();
      assert.deepStrictEqual(
        [draft6.mode, draft6.parent, draft6.group, draft6.text, saved6.parentId, saved6.groupId],
        ['new-claude', '', '', promptFor('Archived Codex 122', 'p122-codex-arch'), '', ''],
        `#122 an archived Codex session is named, not linked, and lends no group: ${JSON.stringify([draft6, saved6])}`
      );
      // Known only from a search, with code fences in its name: the PC's link scanner skips code spans and stops at a
      // fence it cannot close, so the draft carries no backtick (red-team 2026-12-13).
      await evalJs(`(() => {
        ${api}.getThreadsCache()['p122-found'] = { id: 'p122-found', provider: 'codex', title: 'Found \`\`\`ts by\`\` search \`122', folder: 'ledger-demo', messages: [] };
        return true;
      })()`);
      assert.strictEqual(await evalJs(`${api}.continueReadOnlyInClaude('p122-found')`), true, '#122 a Codex session known only from a search');
      await sleep(150);
      const draft7 = await look();
      assert.deepStrictEqual(
        [draft7.mode, draft7.parent, draft7.repo, draft7.text, draft7.text.includes('`')],
        ['new-claude', '', 'ledger-demo', promptFor('Found ts by search 122', 'p122-found'), false],
        `#122 a session with no row is named (no backticks), not linked, in its repo: ${JSON.stringify(draft7)}`
      );

      // 5. A Codex-rooted family's New Linked Session: the tapped row's provider, else Claude Code.
      await evalJs(`${api}.openNewLinkedSession('p122-agy-kid', 'antigravity')`);
      await sleep(150);
      const fam1 = await look();
      assert.deepStrictEqual([fam1.selected, fam1.mode, fam1.parent], ['__new__', 'new-antigravity', 'p122-codex'], `#122 an Antigravity child's New Linked Session: ${JSON.stringify(fam1)}`);
      await evalJs(`${api}.openNewLinkedSession('p122-codex', 'codex')`);
      await sleep(150);
      const fam2 = await look();
      assert.deepStrictEqual(
        [fam2.mode, fam2.parent, /^Context: \[Plan: Ledger rule in Codex\]\(conversation:\/\/p122-codex\)/.test(fam2.text)],
        ['new-claude', 'p122-codex', true],
        `#122 the Codex root's New Linked Session starts as Claude Code: ${JSON.stringify(fam2)}`
      );

      // 1b and 2b. Phone (a touch screen): the note and its button inside the screen; one tap opens the Claude Code draft.
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await boot(390, 844, true, { activeTab: 'sessions', selectedThreadId: '__home__' });
      await waitCond(`Boolean(document.querySelector('.session-card[data-session-id="p122-codex"]'))`, 'phone Codex card');
      // The phone card's action sheet offers New Linked Session on a Codex session, as the desktop row menu does (it starts as Claude Code).
      await press('.session-card[data-session-id="p122-codex"] [data-sess-ctx-menu]');
      await waitCond(`!document.getElementById('ide-context-menu')?.hidden`, 'phone Codex sheet opens');
      const linkedBtn = await evalJs(`Boolean(document.querySelector('#ide-context-menu:not([hidden]) [data-ctx-menu-act="new-linked"]'))`);
      assert.strictEqual(linkedBtn, true, '#122 phone: a Codex card offers New Linked Session');
      await press('#ide-context-sheet-backdrop');
      await waitCond(`Boolean(document.getElementById('ide-context-menu')?.hidden)`, 'phone Codex sheet closes');
      await press('.session-card[data-session-id="p122-codex"]');
      await waitCond(`Boolean(document.querySelector('#composer-readonly-note:not([hidden]) [data-readonly-continue="p122-codex"]'))`, 'phone Continue button', 8000);
      await sleep(200);
      const geo = await evalJs(`(() => {
        const note = document.getElementById('composer-readonly-note').getBoundingClientRect();
        const text = document.querySelector('#composer-readonly-note .composer-readonly-text').getBoundingClientRect();
        const btn = document.querySelector('#composer-readonly-note [data-readonly-continue]').getBoundingClientRect();
        return {
          note: [Math.round(note.left), Math.round(note.right)],
          btn: [Math.round(btn.left), Math.round(btn.right), Math.round(btn.top), Math.round(btn.height)],
          textBottom: Math.round(text.bottom),
          scrollW: document.documentElement.scrollWidth
        };
      })()`);
      assert.ok(
        geo.note[0] >= 0 && geo.note[1] <= 390 && geo.btn[0] >= geo.note[0] && geo.btn[1] <= geo.note[1] && geo.btn[3] >= 30 && geo.btn[2] >= geo.textBottom && geo.scrollW <= 390,
        `#122 phone: the note and its button stay inside the screen, the button below the text at a thumb's height: ${JSON.stringify(geo)}`
      );
      await shot('continue-in-claude-phone.png');
      assert.strictEqual(await press('#composer-readonly-note [data-readonly-continue="p122-codex"]'), 'ok', '#122 phone: the button');
      await waitCond(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__'`, 'phone new-session view');
      await sleep(150);
      const phone1 = await look();
      assert.deepStrictEqual(
        [phone1.mode, phone1.parent, phone1.group, phone1.boxShown, phone1.text],
        ['new-claude', 'p122-codex', 'g122', true, want1],
        `#122 phone: one tap opens the Claude Code draft under the Codex session: ${JSON.stringify(phone1)}`
      );
      await shot('continue-in-claude-phone-draft.png');

      console.log(
        '[PASS] Adversarial #122: a read-only Codex session\'s note offers Continue in Claude Code (desktop and phone, ' +
          'inside the screen); one tap opens a Claude Code draft linked under it (or under its plan), in its group and ' +
          'repo, naming it in a Context line, named alike by the page and the PC, sent as a new Claude session and never ' +
          'as a reply to it; a second tap replaces its own fill and keeps typed words; a Claude session gets none, an ' +
          'archived or row-less Codex session is named (no backticks) but not linked or grouped; a Codex-rooted ' +
          'family\'s New Linked Session starts as the tapped row\'s provider or Claude Code, and the phone card offers it'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      // The next check starts on the desktop screen, as checks 105, 106 and 108 leave it.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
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
