'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #114: a provider this app does not run is refused, never shown or sent as Antigravity (owner
// 2026-12-12, Codex plan Phase 2: "Add codex to the provider list and make every two-way branch refuse an unknown
// provider"). Until this check the app read every provider name two ways: Claude, else Antigravity. A PC on a newer
// build may list a Codex session, and a typo or a later provider is just as possible: its row was drawn as an
// Antigravity session, and a tap sent Antigravity commands for it. Now a provider name is read by one rule
// (js/models.js liveProviderOf): Codex is known and not live, anything else is unknown, and both are left out where
// they come in (a PC's snapshot, the saved copy read at boot) and refused where they would go out (the command door).
// A row from before providers were named (no provider at all) is still an Antigravity row.
// Since Codex Phase 4 a Codex row, top session and history are kept as Codex (listed and opened read-only: #121);
// everything else of Codex (requests, a sign-in, a live frame, a command through its engine) is still refused here,
// and any name THEO does not know is refused everywhere.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, repoRoot }) {
    const prevState114 = srv.mockStatePayload;
    const now114 = Date.now();
    const row114 = (id, provider, title) => ({
      id,
      title,
      ...(provider === undefined ? {} : { provider }),
      folder: 'bhfirms/theo',
      model: 'Model',
      status: 'idle',
      dot: 'idle',
      at: now114,
      updatedAt: now114
    });
    const rows114 = [
      row114('p114-claude', 'claude', 'A Claude session'),
      row114('p114-agy', 'antigravity', 'An Antigravity session'),
      row114('p114-legacy', undefined, 'A session from before providers were named'),
      row114('p114-codex', 'codex', 'A Codex session from a newer PC'),
      row114('p114-bogus', 'gemini-cli', 'A session of a provider nobody knows'),
      // Another spelling of a provider the app runs: the code compares with the exact word, so it is left out too.
      row114('p114-case', 'Claude', 'A Claude session written with a capital')
    ];
    srv.mockStatePayload = {
      ok: true,
      groups: [],
      rows: rows114,
      // A request and a waiting sign-in ride the same snapshot as the rows: both pass the same door.
      approvals: [
        { id: 'a114-codex', approvalId: 'a114-codex', sessionId: 'p114-codex', provider: 'codex', toolName: 'Bash', command: 'echo codex-114', title: 'Codex wants to run a command' },
        { id: 'a114-bogus', approvalId: 'a114-bogus', sessionId: 'p114-bogus', provider: 'gemini-cli', toolName: 'Bash', command: 'echo bogus-114', title: 'Nobody knows this one' },
        { id: 'a114-claude', approvalId: 'a114-claude', sessionId: 'p114-claude', provider: 'claude', toolName: 'Bash', command: 'echo claude-114', title: 'Claude wants to run a command' }
      ],
      // A Codex sign-in is offered since Codex plan Phase 3 (#118): the waiting sign-in left out here is a name THEO
      // does not know.
      pendingAccountLogin: { active: true, provider: 'gemini-cli', label: 'Bogus sign-in', startedAt: now114, hostId: 'pc-114' },
      topSessions: [
        { id: 'p114-codex', provider: 'codex', title: 'A Codex session from a newer PC', tokens: 9000 },
        { id: 'p114-claude', provider: 'claude', title: 'A Claude session', tokens: 8000 }
      ],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
    const waitCond114 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Adversarial #114 timeout: ${label}`);
    };
    const listed114 = `(() => {
      const rows = (window.__theoTestWs.getState()?.rows || []);
      return {
        ids: rows.map((r) => r.id).sort(),
        providers: Object.fromEntries(rows.map((r) => [r.id, r.provider === undefined ? null : r.provider])),
        approvals: (window.__theoTestWs.getState()?.approvals || []).map((a) => a.id).sort(),
        pendingLogin: window.__theoTestWs.getState()?.pendingAccountLogin || null,
        top: (window.__theoTestWs.getState()?.topSessions || []).map((r) => r.id).sort(),
        savedHistories: Object.keys(window.__theoTestWs.getThreadsCache() || {}).filter((k) => /^t114-saved-/.test(k)).sort(),
        composerMode: window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode,
        selected: window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId,
        approvalEls: Array.from(document.querySelectorAll('[data-app-id], [data-inbox-approval], [data-approval-id]'))
          .map((el) => el.getAttribute('data-app-id') || el.getAttribute('data-inbox-approval') || el.getAttribute('data-approval-id'))
          .filter((id) => /a114-/.test(id || ''))
          .filter((id, i, a) => a.indexOf(id) === i)
          .sort(),
        drawn: Array.from(document.querySelectorAll('[data-session-id], [data-thread-id], [data-id]'))
          .map((el) => el.getAttribute('data-session-id') || el.getAttribute('data-thread-id') || el.getAttribute('data-id'))
          .filter((id) => /^p114-/.test(id || ''))
          .filter((id, i, a) => a.indexOf(id) === i)
          .sort(),
        text: document.body.innerText
      };
    })()`;
    try {
      // 0. The rule itself, read from the page, and held equal to the PC's rule when its checkout sits beside this one.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      // 1. The saved copy read at boot holds a Codex row and an unknown one (written by a newer app): both are left out
      // before the first frame from a PC arrives.
      await evalJs(`((snap) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'sessions', theme: 'dark', themeUserSet: true, composerMode: 'new-codex', selectedThreadId: '__new__', lastReplyThreadId: 'p114-claude', openEditorTabs: ['p114-claude'] }));
        // The saved histories ride the same copy: one of a refused provider is dropped at boot, the others kept.
        const savedThreads = {
          't114-saved-codex': { id: 't114-saved-codex', provider: 'codex', title: 'saved codex', messages: [{ id: 's1', role: 'user', text: 'saved-codex-114' }] },
          't114-saved-bogus': { id: 't114-saved-bogus', provider: 'gemini-cli', title: 'saved bogus', messages: [{ id: 's2', role: 'user', text: 'saved-bogus-114' }] },
          't114-saved-claude': { id: 't114-saved-claude', provider: 'claude', title: 'saved claude', messages: [{ id: 's3', role: 'user', text: 'saved-claude-114' }] },
          't114-saved-legacy': { id: 't114-saved-legacy', title: 'saved legacy', messages: [{ id: 's4', role: 'user', text: 'saved-legacy-114' }] }
        };
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: savedThreads, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond114(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; return true; })()`);
      const boot114 = await evalJs(listed114);
      assert.deepStrictEqual(
        [boot114.top, boot114.composerMode, boot114.selected === '__new__'],
        [['p114-claude', 'p114-codex'], 'reply', false],
        `#114 the saved copy's Codex top session is left out, and a saved composer mode for another provider is a reply on a real chat, never the new-session tab (which would send as a new Antigravity session): ${JSON.stringify([boot114.top, boot114.composerMode, boot114.selected])}`
      );
      assert.deepStrictEqual(
        boot114.savedHistories,
        ['t114-saved-claude', 't114-saved-codex', 't114-saved-legacy'],
        `#114 the saved histories of a refused provider are dropped at boot, the others kept: ${JSON.stringify(boot114.savedHistories)}`
      );
      assert.deepStrictEqual(
        [boot114.approvals, boot114.pendingLogin],
        // A Codex request is kept as Codex's since Codex Phase 5 (what Codex asks before it acts: #124).
        [['a114-claude', 'a114-codex'], null],
        `#114 the saved copy's unknown request and its unknown provider's sign-in are left out at boot, its Codex request kept: ${JSON.stringify([boot114.approvals, boot114.pendingLogin])}`
      );
      assert.deepStrictEqual(
        boot114.ids,
        ['p114-agy', 'p114-claude', 'p114-codex', 'p114-legacy'],
        `#114 the saved copy's unknown rows are left out at boot, its Codex row kept as Codex: ${JSON.stringify(boot114.ids)}`
      );

      const samples114 = ['claude', 'antigravity', 'agy', ' Claude ', 'AGY', 'codex', 'Codex', 'bogus', 'all', '', null, 0, 5, 'constructor', '__proto__'];
      const page114 = await evalJs(`((vals) => vals.map((v) => [window.__theoTestWs.liveProviderOf(v), window.__theoTestWs.knownProvider(v)]))(${JSON.stringify(samples114)})`);
      const want114 = [
        ['claude', 'claude'],
        ['antigravity', 'antigravity'],
        ['antigravity', 'antigravity'],
        ['claude', 'claude'],
        ['antigravity', 'antigravity'],
        ['unknown', 'codex'],
        ['unknown', 'codex'],
        ['unknown', ''],
        ['unknown', ''],
        ['antigravity', ''],
        ['antigravity', ''],
        ['antigravity', ''],
        ['unknown', ''],
        ['unknown', ''],
        ['unknown', '']
      ];
      // What it answers for a refused name is refused again when read again, and by the doors: never '' (which
      // reads as no provider, so Antigravity, one step later).
      const again114 = await evalJs(`(() => { const w = window.__theoTestWs; const r = w.liveProviderOf('codex'); return [r, w.liveProviderOf(r), w.liveProviderOf(r || ''), Boolean(r)]; })()`);
      assert.deepStrictEqual(again114, ['unknown', 'unknown', 'unknown', true], `#114 a refused name stays refused when read again: ${JSON.stringify(again114)}`);
      assert.deepStrictEqual(page114, want114, `#114 the provider reader: ${JSON.stringify(page114)}`);
      const hubCap114 = path.resolve(repoRoot, '..', 'theo-hub', 'compat', 'provider-capabilities.cjs');
      if (fs.existsSync(hubCap114)) {
        const cap114 = require(hubCap114);
        assert.deepStrictEqual(
          page114.map((p) => p[0]),
          samples114.map((v) => cap114.liveProviderOf(v)),
          '#114 the app reads a provider name exactly as the PC does (theo-hub compat/provider-capabilities.cjs liveProviderOf)'
        );
        assert.deepStrictEqual(
          page114.map((p) => p[1]),
          samples114.map((v) => cap114.knownProvider(v)),
          '#114 the app knows exactly the providers the PC knows'
        );
        cap114.resetRefusedProviders();
      }

      // 2. A PC's snapshot with the same rows: the list holds the four this app runs, each under its own provider; the
      // Codex row and the unknown one are neither in the state nor drawn anywhere, and no Antigravity row wears their
      // titles.
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true; })()`);
      await waitCond114(`(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'p114-claude')`, 'rows from the PC');
      await new Promise((r) => setTimeout(r, 300));
      const live114 = await evalJs(listed114);
      assert.deepStrictEqual(
        live114.ids,
        ['p114-agy', 'p114-claude', 'p114-codex', 'p114-legacy'],
        `#114 a PC's unknown rows are left out of the list, its Codex row listed: ${JSON.stringify(live114.ids)}`
      );
      assert.strictEqual(live114.providers['p114-codex'], 'codex', '#114 the Codex row is a Codex row, never an Antigravity one');
      assert.ok(
        !live114.drawn.includes('p114-bogus') && !live114.drawn.includes('p114-case'),
        `#114 no unknown row is drawn: ${JSON.stringify(live114.drawn)}`
      );
      assert.ok(!/A session of a provider nobody knows/.test(live114.text), '#114 the unknown title shows nowhere on the page');
      assert.ok(/A session from before providers were named/.test(live114.text), '#114 a row with no provider is still listed');
      // The requests and the waiting sign-in of those providers: not in the state, no card or button anywhere, and
      // nothing offered as an Antigravity approval or sign-in. Claude's own request is still there.
      assert.deepStrictEqual(live114.approvals, ['a114-claude', 'a114-codex'], `#114 the requests of the providers THEO answers them for are kept, an unknown one's left out: ${JSON.stringify(live114.approvals)}`);
      assert.strictEqual(live114.pendingLogin, null, `#114 a sign-in of a provider THEO does not know, waiting on a PC, is not offered: ${JSON.stringify(live114.pendingLogin)}`);
      assert.deepStrictEqual(live114.top, ['p114-claude', 'p114-codex'], `#114 a PC's Codex top session is kept as Codex: ${JSON.stringify(live114.top)}`);
      assert.ok(
        !live114.approvalEls.some((id) => /a114-bogus/.test(id)),
        `#114 no card or button for a refused provider's request: ${JSON.stringify(live114.approvalEls)}`
      );
      assert.ok(!/bogus-114|Nobody knows this one|Bogus sign-in/.test(live114.text), '#114 none of their words show anywhere');
      // A live frame of a run on such a provider (a newer PC's, passed on by the relay or by this PC), a link that
      // names one, and a history read that comes back as one: no row, no live stream, no saved history, no chat.
      const prevThread114 = srv.mockThreadHandler;
      srv.mockThreadHandler = (sp) =>
        sp.get('id') === 't114-codex'
          ? { id: 't114-codex', provider: 'codex', title: 'A Codex history', messages: [{ id: 'm1', role: 'user', text: 'codex-history-114', toolCalls: [] }] }
          : sp.get('id') === 'p114-claude'
            ? { id: 'p114-claude', provider: 'claude', title: 'A Claude session', messages: [{ id: 'm2', role: 'user', text: 'claude-history-114', toolCalls: [] }] }
            : null;
      let door114;
      try {
        door114 = await evalJs(`(async () => {
          const w = window.__theoTestWs;
          const selectedBefore = w.getModelRecommenderApi().getPrefs().selectedThreadId;
          // (A Codex run's frame is taken as Codex's since Codex Phase 5: #124.)
          for (const prov of ['gemini-cli', 'Claude', 'unknown']) {
            w.handleStreamDelta({ type: 'stream_delta', threadId: 's114-' + prov, provider: prov, status: 'working', prompt: 'stream-114', text: 'chunk-114' });
          }
          w.handleStreamDelta({ type: 'stream_delta', threadId: 'p114-claude', provider: 'claude', status: 'working', text: 'live claude chunk' });
          const navTaken = w.applyNotificationNav({ threadId: 'p114-agy', provider: 'codex' });
          await w.fetchThreadDetail('t114-codex', '').catch(() => null);
          // The same read for a live provider is kept: the refusals above are the door's, not a read that never ran.
          await w.fetchThreadDetail('p114-claude', 'claude').catch(() => null);
          await new Promise((r) => setTimeout(r, 200));
          const streams = w.getLiveStreams();
          const out = {
            rows: (w.getState()?.rows || []).map((r) => r.id).sort(),
            refusedStreams: ['gemini-cli', 'Claude', 'unknown'].filter((prov) => streams.has('s114-' + prov)),
            claudeStream: streams.has('p114-claude'),
            cachedRefused: Object.keys(w.getThreadsCache() || {}).filter((id) => /^(s114-|t114-codex)/.test(id)),
            navTaken,
            selectedMoved: w.getModelRecommenderApi().getPrefs().selectedThreadId !== selectedBefore,
            claudeHistory: JSON.stringify((w.getThreadsCache() || {})['p114-claude'] || null).includes('claude-history-114'),
            text: document.body.innerText
          };
          streams.delete('p114-claude');
          // The same link for a live provider is taken: navigation was not blocked for another reason.
          out.navLive = w.applyNotificationNav({ threadId: 'p114-agy', provider: 'antigravity' });
          out.selectedAfterLive = w.getModelRecommenderApi().getPrefs().selectedThreadId;
          return out;
        })()`);
      } finally {
        srv.mockThreadHandler = prevThread114;
      }
      assert.deepStrictEqual(
        [door114.rows, door114.refusedStreams, door114.cachedRefused, door114.navTaken, door114.selectedMoved],
        [['p114-agy', 'p114-claude', 'p114-codex', 'p114-legacy'], [], ['t114-codex'], false, false],
        `#114 a refused provider's stream frame and link add nothing (a Codex history is kept, read-only): ${JSON.stringify({ ...door114, text: undefined })}`
      );
      assert.strictEqual(door114.claudeStream, true, '#114 a live provider\'s frame is still taken');
      assert.deepStrictEqual(
        [door114.claudeHistory, door114.navLive, door114.selectedAfterLive],
        [true, true, 'p114-agy'],
        `#114 a live provider's history and link are still taken: ${JSON.stringify({ ...door114, text: undefined })}`
      );
      assert.ok(!/stream-114|chunk-114/.test(door114.text), '#114 none of the refused frames\' words show anywhere');
      // The new-session tab: asked for a provider the app does not run, nothing changes (it was the Antigravity
      // tab); asked for one it runs, the tab opens.
      const newTab114 = await evalJs(`(async () => {
        const w = window.__theoTestWs;
        const prefs = w.getModelRecommenderApi().getPrefs();
        const before = [prefs.composerMode, prefs.selectedThreadId, prefs.newSessionParentId || ''];
        for (const prov of ['codex', 'gemini-cli', 'unknown']) w.enterNewSessionMode(prov, {});
        const afterRefused = [prefs.composerMode, prefs.selectedThreadId, prefs.newSessionParentId || ''];
        w.enterNewSessionMode('claude', {});
        const afterLive = [prefs.composerMode, prefs.selectedThreadId];
        return { before, afterRefused, afterLive };
      })()`);
      assert.deepStrictEqual(newTab114.afterRefused, newTab114.before, `#114 no new-session tab for a refused provider: ${JSON.stringify(newTab114)}`);
      assert.deepStrictEqual(newTab114.afterLive, ['new-claude', '__new__'], `#114 a live provider's new-session tab still opens: ${JSON.stringify(newTab114)}`);
      // From here every command that gets past the door is caught at the app's own send point (the stand-in the
      // suite gives a headless page instead of a PC), so "nothing was sent" and "it was sent" are both seen.
      await evalJs(`(() => {
        window.__sent114 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => { window.__sent114.push({ type: cmd.type, provider: cmd.provider === undefined ? null : cmd.provider, subAction: cmd.subAction || '' }); return { ok: true, mode: 'quarantined' }; };
        return true;
      })()`);
      const sentNow114 = async () => {
        await new Promise((r) => setTimeout(r, 250));
        return evalJs(`(() => { const s = window.__sent114.slice(); window.__sent114.length = 0; return s; })()`);
      };
      // A sign-in for a provider THEO does not know starts nothing, whoever asks for it. (A Codex account is added from
      // the phone since Codex plan Phase 3: #118.)
      const signInTry114 = await evalJs(`(async () => {
        const w = window.__theoTestWs;
        await w.startAccountSignIn('Codex', 'x', { id: 'pc-114', name: 'PC' });
        await w.startAccountSignIn('gemini-cli', 'x', { id: 'pc-114', name: 'PC' });
        await w.startAccountSignIn('unknown', 'x', { id: 'pc-114', name: 'PC' });
        await new Promise((r) => setTimeout(r, 150));
        const modal = document.getElementById('acct-signin-modal');
        return { modalShown: Boolean(modal && modal.hidden === false) };
      })()`);
      assert.strictEqual(signInTry114.modalShown, false, '#114 no sign-in sheet opens for a provider the app does not run');
      assert.deepStrictEqual(await sentNow114(), [], '#114 no sign-in step was sent to the PC');

      // 3. The command door: a command that names Codex, or a provider nobody knows, is answered "do not retry" by the
      // app itself; nothing reaches a PC, the cloud queue or the outbox. A command for a live provider still goes.
      const outboxBefore114 = await evalJs(`JSON.stringify(Object.keys(localStorage).filter((k) => /outbox/i.test(k)).map((k) => [k, (localStorage.getItem(k) || '').length]))`);
      const sent114 = await evalJs(`(async () => {
        const d = window.__theoTestWs.dispatchRemoteCommand;
        // A message to Codex passes the app's door since Codex Phase 5 (#124); a command Phase 5 did not build (an
        // edit of a sent message) is still refused for Codex.
        const codex = await d({ type: 'editUserMessage', provider: 'codex', threadId: 'p114-codex', messageId: 'm1', prompt: 'hello' });
        const codexAction = await d({ type: 'sessionAction', subAction: 'archive', provider: 'Codex', id: 'p114-codex', threadId: 'p114-codex' });
        const bogus = await d({ type: 'send', provider: 'gemini-cli', threadId: 'p114-bogus', prompt: 'hello' });
        const signIn = await d({ type: 'sessionAction', subAction: 'accountSignIn', provider: 'codex' });
        const spelled = await d({ type: 'send', provider: 'Claude', threadId: 'p114-case', prompt: 'hello' });
        return { codex, codexAction, bogus, signIn, spelled };
      })()`);
      for (const [name, res] of Object.entries(sent114)) {
        assert.deepStrictEqual(
          [res && res.ok, res && res.noRetry],
          [false, true],
          `#114 ${name}: refused as do-not-retry: ${JSON.stringify(res)}`
        );
      }
      assert.strictEqual(sent114.codex.blocked, 'provider-not-live', JSON.stringify(sent114.codex));
      assert.ok(/not available for Codex sessions yet/.test(sent114.codex.error), sent114.codex.error);
      assert.strictEqual(sent114.bogus.blocked, 'provider-unknown', JSON.stringify(sent114.bogus));
      assert.strictEqual(sent114.spelled.blocked, 'provider-unknown', JSON.stringify(sent114.spelled));
      // Archive is open to Codex (Phase 4), so 'Codex' here is a wrong spelling of a provider the door takes, refused
      // as unknown, the PC's own answer (theo-hub readProviderAtDoor).
      assert.strictEqual(sent114.codexAction.blocked, 'provider-unknown', JSON.stringify(sent114.codexAction));
      assert.ok(/does not know the provider "gemini-cli"/.test(sent114.bogus.error), sent114.bogus.error);
      assert.deepStrictEqual(await sentNow114(), [], '#114 nothing was sent to the PC');
      const outboxAfter114 = await evalJs(`JSON.stringify(Object.keys(localStorage).filter((k) => /outbox/i.test(k)).map((k) => [k, (localStorage.getItem(k) || '').length]))`);
      assert.strictEqual(outboxAfter114, outboxBefore114, '#114 nothing was put in the outbox');
      // The list filter 'all', a command with no provider name and a live provider are not refused by the door: each
      // goes on to the PC, named as it was.
      const passes114 = await evalJs(`(async () => {
        const d = window.__theoTestWs.dispatchRemoteCommand;
        const out = [];
        for (const cmd of [
          { type: 'requestThread', provider: 'all', threadId: 'p114-claude' },
          { type: 'requestThread', threadId: 'p114-legacy' },
          { type: 'requestThread', provider: '', threadId: 'p114-legacy' },
          { type: 'requestThread', provider: 'claude', threadId: 'p114-claude' },
          { type: 'requestThread', provider: 'antigravity', threadId: 'p114-agy' }
        ]) {
          const res = await d(cmd).catch((e) => ({ threw: String(e && e.message || e) }));
          out.push(String((res && res.blocked) || ''));
        }
        return out;
      })()`);
      assert.ok(
        passes114.length === 5 && passes114.every((b) => !/^provider-/.test(b)),
        `#114 'all', no provider and the live providers pass the door: ${JSON.stringify(passes114)}`
      );
      const went114 = await sentNow114();
      assert.deepStrictEqual(
        went114.map((c) => [c.type, c.provider]),
        [
          ['requestThread', 'all'],
          ['requestThread', null],
          ['requestThread', ''],
          ['requestThread', 'claude'],
          ['requestThread', 'antigravity']
        ],
        `#114 all five commands reached the PC: ${JSON.stringify(went114)}`
      );

      console.log(
        '[PASS] Adversarial #114: a provider THEO does not run is refused, never shown or sent as Antigravity ' +
          '(Codex is known and not live, any other name is unknown; the saved copy at boot and a PC snapshot leave ' +
          'an unknown provider\'s rows, top sessions and histories, and every refused provider\'s requests and waiting sign-in, out of the state and the page while a row with no provider stays an Antigravity row and a Codex row stays Codex; a live frame or a link adds nothing; a command ' +
          'naming one is answered do-not-retry by the app with nothing sent, queued or put in the outbox; the reader ' +
          'answers as the PC rule does)'
      );
    } finally {
      srv.mockStatePayload = prevState114;
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        delete window.__THEO_TEST_QUARANTINE_RES;
        delete window.__sent114;
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
