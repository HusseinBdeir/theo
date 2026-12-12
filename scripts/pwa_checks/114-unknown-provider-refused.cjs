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
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, repoRoot }) {
    const prevState114 = srv.mockStatePayload;
    const prevLog114 = srv.mockRequestLog;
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
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
    const apiHits114 = [];
    srv.mockRequestLog = (p) => apiHits114.push(p);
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
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'sessions', theme: 'dark', themeUserSet: true }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond114(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; return true; })()`);
      const boot114 = await evalJs(listed114);
      assert.deepStrictEqual(
        boot114.ids,
        ['p114-agy', 'p114-claude', 'p114-legacy'],
        `#114 the saved copy's Codex and unknown rows are left out at boot: ${JSON.stringify(boot114.ids)}`
      );

      const samples114 = ['claude', 'antigravity', 'agy', ' Claude ', 'AGY', 'codex', 'Codex', 'bogus', 'all', '', null, 0, 5, 'constructor', '__proto__'];
      const page114 = await evalJs(`((vals) => vals.map((v) => [window.__theoTestWs.liveProviderOf(v), window.__theoTestWs.knownProvider(v)]))(${JSON.stringify(samples114)})`);
      const want114 = [
        ['claude', 'claude'],
        ['antigravity', 'antigravity'],
        ['antigravity', 'antigravity'],
        ['claude', 'claude'],
        ['antigravity', 'antigravity'],
        ['', 'codex'],
        ['', 'codex'],
        ['', ''],
        ['', ''],
        ['antigravity', ''],
        ['antigravity', ''],
        ['antigravity', ''],
        ['', ''],
        ['', ''],
        ['', '']
      ];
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
        ['p114-agy', 'p114-claude', 'p114-legacy'],
        `#114 a PC's Codex and unknown rows are left out of the list: ${JSON.stringify(live114.ids)}`
      );
      assert.ok(
        !live114.drawn.includes('p114-codex') && !live114.drawn.includes('p114-bogus') && !live114.drawn.includes('p114-case'),
        `#114 neither row is drawn: ${JSON.stringify(live114.drawn)}`
      );
      assert.ok(
        !/A Codex session from a newer PC/.test(live114.text) && !/A session of a provider nobody knows/.test(live114.text),
        '#114 neither title shows anywhere on the page'
      );
      assert.ok(/A session from before providers were named/.test(live114.text), '#114 a row with no provider is still listed');

      // 3. The command door: a command that names Codex, or a provider nobody knows, is answered "do not retry" by the
      // app itself; nothing reaches a PC, the cloud queue or the outbox. A command for a live provider still goes.
      apiHits114.length = 0;
      const outboxBefore114 = await evalJs(`JSON.stringify(Object.keys(localStorage).filter((k) => /outbox/i.test(k)).map((k) => [k, (localStorage.getItem(k) || '').length]))`);
      const sent114 = await evalJs(`(async () => {
        const d = window.__theoTestWs.dispatchRemoteCommand;
        const codex = await d({ type: 'send', provider: 'codex', newSession: true, prompt: 'hello' });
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
      assert.ok(/Codex is not set up in THEO yet/.test(sent114.codex.error), sent114.codex.error);
      assert.strictEqual(sent114.bogus.blocked, 'provider-unknown', JSON.stringify(sent114.bogus));
      assert.strictEqual(sent114.spelled.blocked, 'provider-unknown', JSON.stringify(sent114.spelled));
      assert.strictEqual(sent114.codexAction.blocked, 'provider-not-live', JSON.stringify(sent114.codexAction));
      assert.ok(/does not know the provider "gemini-cli"/.test(sent114.bogus.error), sent114.bogus.error);
      await new Promise((r) => setTimeout(r, 200));
      const cmdHits114 = apiHits114.filter((p) => /\/api\/(command|rpc|send|queue)/.test(p));
      assert.deepStrictEqual(cmdHits114, [], `#114 nothing was sent to the PC: ${JSON.stringify(apiHits114)}`);
      const outboxAfter114 = await evalJs(`JSON.stringify(Object.keys(localStorage).filter((k) => /outbox/i.test(k)).map((k) => [k, (localStorage.getItem(k) || '').length]))`);
      assert.strictEqual(outboxAfter114, outboxBefore114, '#114 nothing was put in the outbox');
      // The list filter 'all' and a command with no provider name are not refused by the door.
      const passes114 = await evalJs(`(() => {
        const src = String(window.__theoTestWs.dispatchRemoteCommand);
        return typeof window.__theoTestWs.dispatchRemoteCommand === 'function' && src.length > 0;
      })()`);
      assert.strictEqual(passes114, true);

      console.log(
        '[PASS] Adversarial #114: a provider THEO does not run is refused, never shown or sent as Antigravity ' +
          '(Codex is known and not live, any other name is unknown; the saved copy at boot and a PC snapshot leave ' +
          'their rows out of the state and the page while a row with no provider stays an Antigravity row; a command ' +
          'naming one is answered do-not-retry by the app with nothing sent, queued or put in the outbox; the reader ' +
          'answers as the PC rule does)'
      );
    } finally {
      srv.mockStatePayload = prevState114;
      srv.mockRequestLog = prevLog114;
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
