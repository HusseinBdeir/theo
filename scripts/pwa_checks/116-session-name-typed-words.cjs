'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// The PC's one name cleaner, from theo-hub found as the suite finds it (THEO_HUB_ROOT, the sibling checkout, the main
// one). A session worktree's sibling must be at theo-hub origin/main or newer, as for the parity guard.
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
  throw new Error(`#116 theo-hub data.js not found under ${cands.join(', ')}. Set THEO_HUB_ROOT.`);
}

// Adversarial #116: a session's name is the words typed, from the draft to the real row (2026-12-12, from the owner's
// "the side bar is lagging a bit ... the locations are moving"; session 2155d3d9's ideas #1 and #2). Holds:
//   1. The page's namer (sidebar.js sessionTitleFromPrompt) drops the send's "[Repo: …]" / "[File: …]" mention lines
//      as whole lines, by the PC's rules: wherever they sit, with any spaces around them, beside a Context line, a
//      prompt of only mentions named after them, a mention typed inside a line or spelled otherwise kept, linear on
//      hostile input. Every prompt the page can send is named exactly as theo-hub data.js cleanSessionTitleText names
//      it (loaded and run here); the PC's own extra rules (engine wrappers) are for text the page never sends.
//   2. A send with an @workspace chip and an @file chip: the PC is sent one marked line per chip above the typed
//      words, and the new session's draft tab is named by the typed words alone, never "theo (bhfirms/theo) …".
//   3. A stand-in row for a running session the list does not show yet keeps the PC's whole name (the PC names at
//      120 characters; the stand-in cut at 64, so a long name grew when the real row landed), and never passes 120.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep, repoRoot }) {
    const hub116 = loadHubSessionTitleCleaner(repoRoot);
    assert.strictEqual(typeof hub116.clean, 'function', `#116 ${hub116.file} has cleanSessionTitleText`);
    const prevState116 = srv.mockStatePayload;
    const prevThreadHandler116 = srv.mockThreadHandler;
    const now116 = Date.now();
    const ROW = 'a1160001-0000-4000-8000-000000000001';
    const LIVE_A = 'a1160002-0000-4000-8000-000000000002';
    const LIVE_B = 'a1160003-0000-4000-8000-000000000003';
    const DEV = 'dev-116';
    const LONG_NAME = 'Build #1 and #2 from "the side bar is lagging a bit, if you check the two images you would notice" (Session A)';
    const TOO_LONG = `${'word '.repeat(30)}end`;
    srv.mockStatePayload = {
      ok: true,
      groups: [],
      rows: [{ id: ROW, provider: 'claude', title: 'An open session 116', folder: 'theo', model: 'Claude Opus 4.6', status: 'completed', dot: 'idle', open: true, at: now116 - 60000, deviceId: DEV, deviceName: 'PC 116' }],
      workspaces: [{ id: 'w116-theo', name: 'theo', path: 'C:/x/bhfirms/theo', branch: 'main', dirtyCount: 0 }],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 4.6'] }
      }
    };
    srv.mockThreadHandler = (sp) =>
      sp.get('id') === ROW
        ? { id: ROW, provider: 'claude', title: 'An open session 116', model: 'Claude Opus 4.6', messages: [{ id: 'u116', role: 'user', text: 'hello', toolCalls: [] }] }
        : null;
    const waitCond116 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(`JSON.stringify({ val: document.getElementById('composer-input')?.value || '', chips: document.querySelectorAll('#composer-attachments .composer-attach-chip, #composer-attachments [data-remove-attach]').length, sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '' })`).catch(() => '');
      throw new Error(`Adversarial #116 timeout: ${label} ${diag}`);
    };

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'new-claude',
          selectedThreadId: '__new__',
          openEditorTabs: [${JSON.stringify(ROW)}],
          sidebarFilter: 'all',
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond116(
        `Boolean(document.getElementById('composer-send-btn')) && Boolean(window.__theoGrouping && window.__theoGrouping.promptTitle) && Boolean(window.__theoTestWs && window.__theoTestWs.getState)`,
        'boot + namer hook'
      );

      // 1. The namer's rules (the same cases and names as theo-hub test/session-title.test.cjs).
      const rules116 = await evalJs(`(() => {
        const T = window.__theoGrouping.promptTitle;
        const link = 'Context: [Plan: Bazooka client page insights](conversation://8598f232-dbd0-4b86-9836-5b8f93532237)';
        const timed = (s) => { const t0 = performance.now(); T(s); return performance.now() - t0; };
        const hostile = [
          '[Repo:' + ' '.repeat(200000),
          ('[Repo:' + ' '.repeat(1999) + '\\n').repeat(30),
          '[Repo: x'.repeat(30000) + ']',
          '[File: '.repeat(30000) + 'x]',
          '\\n[Repo: a]'.repeat(20000) + 'x',
          String.fromCharCode(0x2028).repeat(65536),
          '[Repo: theo (bhfirms/theo)]\\n' + String.fromCharCode(0x2028).repeat(65530) + 'x',
          (String.fromCharCode(0x2029) + ' ').repeat(32768)
        ];
        return {
          repo: T('[Repo: theo (bhfirms/theo)]\\ncommence phase 8'),
          several: T('[Repo: theo (bhfirms/theo)]\\n[File: js/chat.js]\\r\\n[Repo: isabi-app (bhfirms/isabi-app)]\\nfix the tabs'),
          withContext: T('[Repo: theo (bhfirms/theo)]\\n' + link + '\\n\\ncommence phase 8'),
          after: T('fix the tabs\\n  [File: js/chat.js]  \\n'),
          withFiles: T('[Repo: theo (bhfirms/theo)]\\nwhy?\\n\\n[Attached Files saved on workstation]:\\n- a.png: \`C:/x/a.png\`'),
          inline: T('look at [Repo: theo] first'),
          sameLine: T('[Repo: theo] look at this'),
          unknown: T('[Folder: theo]\\nship it'),
          broken: T('[Repo: a [b] c]\\nship it'),
          empty: T('[Repo:]\\nship it'),
          onlyRepo: T('[Repo: theo (bhfirms/theo)]'),
          onlyMentions: T('[Repo: theo (bhfirms/theo)]\\n[File: js/chat.js]\\n'),
          mentionsAndContext: T('[Repo: theo (bhfirms/theo)]\\n' + link + '\\n\\n'),
          noBreakSpaces: T('\\u00a0[Repo: theo (bhfirms/theo)]\\u3000\\nfix it'),
          noBreakOnly: T('[File: notes.md]\\u00a0'),
          contextSameLine: T(link + ' [Repo: theo]\\nfix it'),
          otherCase: T('[repo: theo]\\n[FILE: x]\\nship it'),
          slowMs: Math.round(Math.max(...hostile.map(timed)))
        };
      })()`);
      const slowMs116 = rules116.slowMs;
      delete rules116.slowMs;
      assert.deepStrictEqual(
        rules116,
        {
          repo: 'commence phase 8',
          several: 'fix the tabs',
          withContext: 'commence phase 8',
          after: 'fix the tabs',
          withFiles: 'why?',
          inline: 'look at [Repo: theo] first',
          sameLine: '[Repo: theo] look at this',
          unknown: '[Folder: theo] ship it',
          broken: '[Repo: a [b] c] ship it',
          empty: '[Repo:] ship it',
          onlyRepo: 'theo (bhfirms/theo)',
          onlyMentions: 'theo (bhfirms/theo), js/chat.js',
          mentionsAndContext: 'Plan: Bazooka client page insights',
          noBreakSpaces: 'fix it',
          noBreakOnly: 'notes.md',
          contextSameLine: 'fix it',
          otherCase: '[repo: theo] [FILE: x] ship it'
        },
        JSON.stringify(rules116)
      );
      assert.ok(slowMs116 < 200, `#116 the namer is linear on hostile input (${slowMs116} ms)`);
      // The same name as the PC's own cleaner for every kind of prompt the page sends, and for that name again.
      const link116 = 'Context: [Plan: Bazooka client page insights](conversation://8598f232-dbd0-4b86-9836-5b8f93532237)';
      const corpus116 = [
        'commence phase 8',
        '[Repo: theo (bhfirms/theo)]\ncommence phase 8',
        '[Repo: theo (bhfirms/theo)]\n[File: js/chat.js]\r\n[Repo: isabi-app (bhfirms/isabi-app)]\nfix the tabs',
        `[Repo: theo (bhfirms/theo)]\n${link116}\n\ncommence phase 8`,
        `${link116}\n\n[Repo: theo]\n`,
        `Commence Phase 9: built\n\n${link116}`,
        `${link116}\n\n[@Phase 5 recommendation #2](conversation://aa50313c-0000) is it done?\n\n[Referenced Session Context]:\n### x\ny`,
        '[Repo: theo (bhfirms/theo)]\nwhy?\n\n[Attached Files saved on workstation]:\n- a.png: `C:/x/a.png`',
        '[Repo: theo (bhfirms/theo)]\nPlease inspect the attached file(s): a.png',
        '[Repo: theo (bhfirms/theo)]',
        '[Repo: theo (bhfirms/theo)]\n[File: js/chat.js]\n',
        '\u00a0[Repo: theo]\u3000\nfix it',
        '[File: notes.md]\u00a0',
        `${link116} [Repo: theo]\nfix it`,
        '[repo: theo]\n[FILE: x]\nship it',
        'look at [Repo: theo] first',
        '[Repo: theo] look at this',
        '[Repo: a [b] c]\nship it',
        '[Repo:]\nship it',
        '[Folder: theo]\nship it',
        'Fix [the] "quoted" bits',
        `[Repo: theo (bhfirms/theo)]\n${'word '.repeat(40)}`,
        '[File: notes\nv2]',
        '[Repo:\n]',
        `[Repo:${String.fromCharCode(0x2028)}x]`,
        `[Repo:${' '.repeat(2001)}x]`,
        'fix it\n[File: notes\nv2]'
      ];
      const phone116 = await evalJs(`((list) => list.map((p) => { const a = window.__theoGrouping.promptTitle(p); return [a, window.__theoGrouping.promptTitle(a)]; }))(${JSON.stringify(corpus116)})`);
      const staleHub116 = `(${hub116.file}; a sibling theo-hub older than its origin/main names differently: fast-forward it)`;
      corpus116.forEach((p, i) => {
        const pc = hub116.clean(p);
        assert.strictEqual(phone116[i][0], pc, `#116 the page names ${JSON.stringify(p)} as the PC does ${staleHub116}`);
        assert.strictEqual(phone116[i][1], hub116.clean(pc), `#116 the page names the name ${JSON.stringify(pc)} again as the PC does`);
        assert.strictEqual(hub116.clean(pc), pc, `#116 the PC's name for ${JSON.stringify(p)} stays the same when cleaned again`);
      });

      // 2. A send with an @workspace chip (the command palette's Attach) and an @file chip (a step's @ Mention).
      await evalJs(`(() => {
        const repoBtn = document.createElement('button');
        repoBtn.type = 'button';
        repoBtn.dataset.cmdAttachRepo = 'theo';
        repoBtn.dataset.cmdRepoPath = 'C:\\\\x\\\\bhfirms\\\\theo';
        document.body.appendChild(repoBtn);
        repoBtn.click();
        repoBtn.remove();
        const fileBtn = document.createElement('button');
        fileBtn.type = 'button';
        fileBtn.dataset.stepMentionFile = 'js/chat.js';
        document.body.appendChild(fileBtn);
        fileBtn.click();
        fileBtn.remove();
        return true;
      })()`);
      await waitCond116(`document.querySelectorAll('[data-remove-attach]').length === 2`, 'two chips in the box');
      await evalJs(`(() => {
        window.__s116Gate = null;
        window.__s116Send = null;
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          if (!cmd || cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
          window.__s116Send = { draft: cmd.draftThreadId || '', prompt: String(cmd.prompt || '') };
          await new Promise((r) => { window.__s116Gate = r; });
          return { ok: false, mode: 'edge_ws', noRetry: true, error: 'Check #116 ended' };
        };
        const inp = document.getElementById('composer-input');
        inp.value = 'commence phase 8';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn').click();
        return true;
      })()`);
      await waitCond116(`Boolean(window.__s116Send && window.__s116Send.draft)`, 'send dispatched');
      const sent116 = await evalJs(`window.__s116Send`);
      assert.strictEqual(
        sent116.prompt,
        '[Repo: theo (bhfirms/theo)]\n[File: js/chat.js]\ncommence phase 8',
        `#116 the PC is sent one marked line per chip above the typed words: ${JSON.stringify(sent116)}`
      );
      await waitCond116(
        `Boolean(document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${sent116.draft}"]'))`,
        'draft tab drawn'
      );
      const draftName116 = await evalJs(`(() => {
        const tab = (document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${sent116.draft}"]')?.textContent || '').replace(/\\s+/g, ' ').trim();
        const cached = window.__theoTestWs.getThreadsCache()[${JSON.stringify(sent116.draft)}]?.title || '';
        return { tab, cached };
      })()`);
      assert.strictEqual(draftName116.cached, 'commence phase 8', `#116 the draft is named by the typed words: ${JSON.stringify(draftName116)}`);
      assert.ok(draftName116.tab.includes('commence phase 8') && !/bhfirms|Repo|File:/.test(draftName116.tab), JSON.stringify(draftName116));
      // A picture of the named draft for a hand-off (THEO_SESSION_NAME_SHOT_DIR), taken while the send is held.
      const shotDir116 = process.env.THEO_SESSION_NAME_SHOT_DIR || '';
      if (shotDir116) {
        fs.mkdirSync(shotDir116, { recursive: true });
        await sleep(250);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(shotDir116, 'draft-named-by-typed-words.png'), Buffer.from(shot.data, 'base64'));
      }
      await evalJs(`(() => { const g = window.__s116Gate; window.__s116Gate = null; if (g) g(); return true; })()`);
      await waitCond116(`!document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="${sent116.draft}"]')`, 'failed send removes its draft tab');

      // 3. Stand-in rows from live frames over a stand-in Edge socket (as #109: nothing leaves the page).
      await evalJs(`(() => {
        window.__ws116 = null;
        window.__RealWs116 = window.WebSocket;
        window.WebSocket = class {
          constructor(url) {
            this.url = url;
            this.readyState = 0;
            this.sent = [];
            this.handlers = {};
            window.__ws116 = this;
            setTimeout(() => { this.readyState = 1; this.emit('open', {}); }, 0);
          }
          addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
          send(data) { this.sent.push(String(data)); }
          close() { if (this.readyState !== 3) { this.readyState = 3; this.emit('close', { code: 1000 }); } }
          emit(type, ev) { (this.handlers[type] || []).forEach((fn) => fn(ev)); }
          deliver(frame) { this.emit('message', { data: JSON.stringify(frame) }); }
        };
        window.__THEO_MOCK_BRIDGE_TOKEN = 'token-116';
        window.__THEO_ALLOW_MOCK_WS = true;
        window.__theoTestWs.connectEdgeWs();
        return true;
      })()`);
      await waitCond116(`Boolean(window.__ws116 && window.__ws116.sent.some((s) => s.includes('auth_client')))`, 'the page signs in on the Edge socket');
      await evalJs(`(() => { window.__ws116.deliver({ type: 'auth_ok', role: 'client', devices: [], cachedSnapshots: {} }); return true; })()`);
      const frame116 = (id, title, status) =>
        evalJs(`((f) => { window.__ws116.deliver(f); return true; })(${JSON.stringify({
          type: 'stream_delta',
          provider: 'claude',
          threadId: id,
          realThreadId: id,
          status,
          title,
          textDelta: status === 'working' ? 'Working…' : '',
          fullText: 'Working…',
          deviceId: DEV,
          deviceName: 'PC 116'
        })})`);
      await frame116(LIVE_A, LONG_NAME, 'working');
      await frame116(LIVE_B, TOO_LONG, 'working');
      await waitCond116(
        `(() => { const rows = window.__theoTestWs.getState()?.rows || []; return rows.some((r) => r.id === ${JSON.stringify(LIVE_A)}) && rows.some((r) => r.id === ${JSON.stringify(LIVE_B)}); })()`,
        'stand-in rows made'
      );
      const standIn116 = await evalJs(`(() => {
        const rows = window.__theoTestWs.getState()?.rows || [];
        const cache = window.__theoTestWs.getThreadsCache();
        const pick = (id) => ({ row: rows.find((r) => r.id === id)?.title || '', thread: cache[id]?.title || '' });
        return { a: pick(${JSON.stringify(LIVE_A)}), b: pick(${JSON.stringify(LIVE_B)}) };
      })()`);
      assert.ok(LONG_NAME.length > 64 && LONG_NAME.length <= 120, `fixture: ${LONG_NAME.length}`);
      assert.deepStrictEqual(
        standIn116,
        { a: { row: LONG_NAME, thread: LONG_NAME }, b: { row: TOO_LONG.slice(0, 120), thread: TOO_LONG.slice(0, 120) } },
        `#116 a stand-in row and its thread keep the PC's whole name, never past its 120: ${JSON.stringify(standIn116)}`
      );
      if (shotDir116) {
        await evalJs(`(() => { document.querySelector('.ide-tree-row[data-ide-open-session="${LIVE_A}"]')?.scrollIntoView({ block: 'center' }); return true; })()`);
        await sleep(250);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(shotDir116, 'stand-in-row-whole-name.png'), Buffer.from(shot.data, 'base64'));
      }
      await frame116(LIVE_A, LONG_NAME, 'done');
      await frame116(LIVE_B, TOO_LONG, 'done');

      console.log('[PASS] Adversarial #116: a session is named by the words typed: the send marks each @workspace / @file chip as its own "[Repo: …]" / "[File: …]" line, which the namer drops as a whole line by the PC\'s rules (a mentions-only prompt named after them); a stand-in row keeps the PC\'s 120-character name');
    } finally {
      srv.mockStatePayload = prevState116;
      srv.mockThreadHandler = prevThreadHandler116;
      await evalJs(`(() => {
        const g = window.__s116Gate;
        window.__s116Gate = null;
        if (g) g();
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__THEO_ALLOW_MOCK_WS = false;
        try { window.__theoTestWs.disconnectAll?.(); } catch {}
        if (window.__RealWs116) { window.WebSocket = window.__RealWs116; delete window.__RealWs116; }
        delete window.__THEO_MOCK_BRIDGE_TOKEN;
        try { window.__theoTestWs.getLiveStreams().clear(); } catch {}
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
      await sleep(150);
    }
  }
};
