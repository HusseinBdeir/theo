'use strict';

// Adversarial #125: cold-catalog SYNTHETIC_DRAFT_MODELS Hydrogen placeholder enum parity (owner 2026-12-13:
// "do the recommendation", Session A = #1 from f0c76255). Holds:
//   1. Before the PC's live Antigravity catalog hydrates (no antigravityModelCatalog in state), scoped draft and
//      per-session picks of Gemini 4 Hydrogen map each effort tier to the exact proto enum agy.exe and theo-hub
//      use: low -> MODEL_PLACEHOLDER_M527, medium -> MODEL_PLACEHOLDER_M526, high -> MODEL_PLACEHOLDER_M525 (also
//      default cliModel), xhigh -> MODEL_PLACEHOLDER_M528.
//   2. Every SYNTHETIC_DRAFT_MODELS.antigravity entry is internally consistent with normalizeDisplayModel:
//      normalizeDisplayModel(cfg.cliModel, 'antigravity') === cfg.displayLabel across every supported tier.
//   3. End-to-end cold-catalog Grouping buttons ("Session A = #1 (S, Hydrogen High). Session B = #2 (S, Hydrogen Low).")
//      and per-thread setModel dispatches send MODEL_PLACEHOLDER_M525 for Hydrogen High and MODEL_PLACEHOLDER_M527
//      for Hydrogen Low without polluting prefs.selectedModelByProvider.antigravity.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now125 = Date.now();
    const DEV125 = 'pc125';
    const PLAN_ID = 'p125-plan-root';
    const AGY_ID = 'p125-idle-agy';

    const rows125 = [
      {
        id: PLAN_ID,
        title: 'Hydrogen cold-catalog grouping check 125',
        provider: 'claude',
        folder: 'theo',
        model: 'Claude Opus 5.5',
        status: 'idle',
        dot: 'idle',
        at: now125 - 1000,
        updatedAt: now125 - 1000,
        lastWorkedAt: now125 - 1000,
        deviceId: DEV125,
        deviceName: 'Host125'
      },
      {
        id: AGY_ID,
        title: 'Existing Antigravity session 125',
        provider: 'antigravity',
        folder: 'theo',
        model: 'Gemini 4 Argon (High)',
        status: 'idle',
        dot: 'idle',
        at: now125 - 2000,
        updatedAt: now125 - 2000,
        lastWorkedAt: now125 - 2000,
        deviceId: DEV125,
        deviceName: 'Host125'
      }
    ];

    // Cold Antigravity catalog on purpose: omit antigravityModelCatalog so SYNTHETIC_DRAFT_MODELS bridges picks.
    const coldSnap125 = {
      ok: true,
      generatedAt: now125,
      device: { id: DEV125, name: 'Host125', role: 'host' },
      devices: [{ id: DEV125, name: 'Host125', online: true, local: true, sessionCount: rows125.length, lastSeen: now125 }],
      groups: [],
      workspaces: [{ id: 'w125-theo', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV125, branch: 'main', dirtyCount: 0 }],
      rows: rows125,
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: {
          active: true,
          available: true,
          signedIn: true,
          account: { email: 'agy125@example.com', available: true },
          accounts: [
            {
              id: 'antigravity:agy125@example.com',
              active: true,
              available: true,
              account: { email: 'agy125@example.com', available: true }
            }
          ]
        },
        claude: {
          active: true,
          available: true,
          signedIn: true,
          account: { email: 'cl125@example.com', available: true },
          accounts: [
            {
              id: 'claude:cl125@example.com',
              active: true,
              available: true,
              account: { email: 'cl125@example.com', available: true }
            }
          ]
        }
      }
    };

    const groupingReply125 = [
      '### Proactive Note',
      '',
      '1. **Verify cold-catalog Hydrogen High draft routing**: keep High on M525. Impact: Moderate. Timing: Now. Build: S (js/models.js).',
      '2. **Verify cold-catalog Hydrogen Low draft routing**: keep Low on M527. Impact: Moderate. Timing: Now. Build: S (js/models.js).',
      '',
      'Recommended grouping: Session A = #1 (S, Hydrogen High). Session B = #2 (S, Hydrogen Low).'
    ].join('\n');

    const thrMap125 = {
      [PLAN_ID]: {
        id: PLAN_ID,
        provider: 'claude',
        title: 'Hydrogen cold-catalog grouping check 125',
        folder: 'theo',
        model: 'Claude Opus 5.5',
        status: 'idle',
        updatedAt: now125 - 1000,
        messages: [
          { id: 'p125-u1', role: 'user', text: 'Audit Hydrogen enums', createdAt: new Date(now125 - 5000).toISOString(), status: 'DONE', toolCalls: [] },
          { id: 'p125-a1', role: 'assistant', text: groupingReply125, createdAt: new Date(now125 - 4000).toISOString(), status: 'DONE', toolCalls: [] }
        ]
      },
      [AGY_ID]: {
        id: AGY_ID,
        provider: 'antigravity',
        title: 'Existing Antigravity session 125',
        folder: 'theo',
        model: 'Gemini 4 Argon (High)',
        status: 'idle',
        updatedAt: now125 - 2000,
        messages: [
          { id: 'p125-u2', role: 'user', text: 'Hello', createdAt: new Date(now125 - 5000).toISOString(), status: 'DONE', toolCalls: [] }
        ]
      }
    };

    srv.mockStatePayload = coldSnap125;
    srv.mockThreadHandler = (sp) => thrMap125[sp.get('id')] || null;

    const waitCond125 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(
        `JSON.stringify({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '', btns: document.querySelectorAll('#chat-stream .turn-grouping-btn').length, streamLen: (document.getElementById('chat-stream')?.innerText || '').length })`
      ).catch(() => '');
      throw new Error(`Adversarial #125 timeout: ${label} ${diag}`);
    };

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, thrs, planId, agyId) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('__theo_test_keep_drafts');
        sessionStorage.removeItem('theo_grouping_fills_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          theme: 'dark',
          themeUserSet: true,
          desktopWorkbenchBootV92: true,
          selectedThreadId: planId,
          composerMode: 'reply',
          openEditorTabs: [planId, agyId],
          closedEditorTabIds: [],
          selectedModelByProvider: { antigravity: 'gemini-4-argon', claude: 'claude-opus-5-5' },
          selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' }
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(coldSnap125)}, ${JSON.stringify(thrMap125)}, ${JSON.stringify(PLAN_ID)}, ${JSON.stringify(AGY_ID)})`);

      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond125(`Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        window.__theoLastQuarantinedCmd = null;
        return window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true;
      })()`);
      await waitCond125(`document.querySelectorAll('#chat-stream .turn-grouping-btn').length === 2`, 'grouping buttons on cold catalog');

      // 1 & 2. Verify all SYNTHETIC_DRAFT_MODELS.antigravity tiers on a cold live catalog + round-trip display parity.
      const synthAudit = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const specs = [
          ['gemini-4-hydrogen', 'low', 'MODEL_PLACEHOLDER_M527', 'Gemini 4 Hydrogen (Low)'],
          ['gemini-4-hydrogen', 'medium', 'MODEL_PLACEHOLDER_M526', 'Gemini 4 Hydrogen (Medium)'],
          ['gemini-4-hydrogen', 'high', 'MODEL_PLACEHOLDER_M525', 'Gemini 4 Hydrogen (High)'],
          ['gemini-4-hydrogen', 'xhigh', 'MODEL_PLACEHOLDER_M528', 'Gemini 4 Hydrogen (XHigh)'],
          ['gemini-4-hydrogen', '', 'MODEL_PLACEHOLDER_M525', 'Gemini 4 Hydrogen (High)'],
          ['gemini-4-carbon', 'low', 'MODEL_PLACEHOLDER_M438', 'Gemini 4 Carbon (Low)'],
          ['gemini-4-carbon', 'medium', 'MODEL_PLACEHOLDER_M437', 'Gemini 4 Carbon (Medium)'],
          ['gemini-4-carbon', 'high', 'MODEL_PLACEHOLDER_M427', 'Gemini 4 Carbon (High)'],
          ['orchestrator-carbon', '', 'MODEL_PLACEHOLDER_M667', 'Orchestrator (Carbon)'],
          ['orchestrator-argon', '', 'MODEL_PLACEHOLDER_M681', 'Orchestrator (Argon)'],
          ['claude-opus-5-5', 'low', 'MODEL_PLACEHOLDER_M400', 'Claude Opus 5.5 (Low)'],
          ['claude-opus-5-5', 'medium', 'MODEL_PLACEHOLDER_M401', 'Claude Opus 5.5 (Medium)'],
          ['claude-opus-5-5', 'high', 'MODEL_PLACEHOLDER_M402', 'Claude Opus 5.5 (High)'],
          ['claude-sonnet-5-5', 'low', 'MODEL_PLACEHOLDER_M403', 'Claude Sonnet 5.5 (Low)'],
          ['claude-sonnet-5-5', 'medium', 'MODEL_PLACEHOLDER_M404', 'Claude Sonnet 5.5 (Medium)'],
          ['claude-sonnet-5-5', 'high', 'MODEL_PLACEHOLDER_M405', 'Claude Sonnet 5.5 (High)']
        ];
        const dispatchedSetModels = [];
        const results = [];
        await api.withMockRemoteDispatchForTest(async () => {
          const stRows = window.__theoTestWs.getState()?.rows || [];
          const agyRow = stRows.find((x) => x && x.id === ${JSON.stringify(AGY_ID)});
          for (const [modelId, effort, wantCli, wantLabel] of specs) {
            if (api.getPrefs()?.threadModelConfig) delete api.getPrefs().threadModelConfig[${JSON.stringify(AGY_ID)}];
            if (agyRow) {
              agyRow.model = 'Gemini 4 Argon (High)';
              delete agyRow.hostModel;
              delete agyRow.effort;
            }
            const applied = api.setSessionModelConfig({
              provider: 'antigravity',
              threadId: ${JSON.stringify(AGY_ID)},
              modelId,
              effort,
              persistProviderDefault: false
            });
            results.push({
              modelId,
              reqEffort: effort,
              cliModel: applied.cliModel,
              displayLabel: applied.displayLabel,
              normalizedFromCli: api.normalizeDisplayModel(applied.cliModel, 'antigravity'),
              wantCli,
              wantLabel,
              didPersistDefault: applied.didPersistDefault
            });
          }
        }, async (cmd) => {
          dispatchedSetModels.push({
            action: cmd.action,
            model: cmd.model,
            effort: cmd.effort,
            displayModel: cmd.displayModel
          });
          return { ok: true, mode: 'mock' };
        });
        const defaultAgyAfter = api.getPrefs()?.selectedModelByProvider?.antigravity || '';
        return { results, dispatchedSetModels, defaultAgyAfter };
      })()`);

      // The seeded 'gemini-4-argon' (the old built-in default, retired 2026-12-13) boots as the new one, Carbon.
      assert.strictEqual(
        synthAudit.defaultAgyAfter,
        'gemini-4-carbon',
        `#125 scoped cold-catalog picks must never overwrite default antigravity model: ${synthAudit.defaultAgyAfter}`
      );
      for (const r of synthAudit.results) {
        assert.strictEqual(
          r.cliModel,
          r.wantCli,
          `#125 ${r.modelId} (${r.reqEffort || 'default'}) expected cliModel ${r.wantCli}, got ${r.cliModel}`
        );
        assert.strictEqual(
          r.displayLabel,
          r.wantLabel,
          `#125 ${r.modelId} (${r.reqEffort || 'default'}) expected displayLabel ${r.wantLabel}, got ${r.displayLabel}`
        );
        assert.strictEqual(
          r.normalizedFromCli,
          r.displayLabel,
          `#125 normalizeDisplayModel(${r.cliModel}) = ${r.normalizedFromCli} disagreed with ${r.displayLabel}`
        );
        assert.strictEqual(r.didPersistDefault, false);
      }
      const hydLowCmd = synthAudit.dispatchedSetModels[0];
      const hydHighCmd = synthAudit.dispatchedSetModels[2];
      assert.deepStrictEqual(
        hydLowCmd,
        { action: 'setModel', model: 'MODEL_PLACEHOLDER_M527', effort: 'low', displayModel: 'Gemini 4 Hydrogen (Low)' },
        `#125 setModel for Hydrogen Low must dispatch M527: ${JSON.stringify(hydLowCmd)}`
      );
      assert.deepStrictEqual(
        hydHighCmd,
        { action: 'setModel', model: 'MODEL_PLACEHOLDER_M525', effort: 'high', displayModel: 'Gemini 4 Hydrogen (High)' },
        `#125 setModel for Hydrogen High must dispatch M525: ${JSON.stringify(hydHighCmd)}`
      );

      // 3. Click Session A (Hydrogen High) and Session B (Hydrogen Low) grouping buttons on the cold catalog and verify
      //    the new draft composer chip, effective cliModel, and outgoing send payload.
      await evalJs(`(() => { document.querySelectorAll('#chat-stream .turn-grouping-btn')[0]?.click(); return true; })()`);
      await waitCond125(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__'`, 'Session A draft view');
      await sleep(60);
      const cfgA = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const cfg = api.getEffectiveSessionModelConfig(null, 'antigravity', true);
        return {
          cliModel: cfg.cliModel,
          effort: cfg.effort,
          displayLabel: cfg.displayLabel,
          pill: document.getElementById('composer-model-label')?.textContent?.trim() || ''
        };
      })()`);

      assert.strictEqual(cfgA.cliModel, 'MODEL_PLACEHOLDER_M525', `#125 Grouping Session A (Hydrogen High): ${JSON.stringify(cfgA)}`);
      assert.strictEqual(cfgA.effort, 'high');
      assert.strictEqual(cfgA.displayLabel, 'Gemini 4 Hydrogen (High)');
      assert.ok(/Hydrogen.*High/i.test(cfgA.pill), `#125 Expected Hydrogen High composer pill, got ${cfgA.pill}`);

      // Return to the plan tab via the sidebar row and click Session B (Hydrogen Low), then send via quarantined transport.
      await evalJs(`(() => { document.querySelector('[data-ide-open-session="p125-plan-root"]')?.click(); return true; })()`);
      await waitCond125(
        `window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === 'p125-plan-root' && document.querySelectorAll('#chat-stream .turn-grouping-btn').length === 2`,
        'return to plan root for Session B'
      );
      await evalJs(`(() => { document.querySelectorAll('#chat-stream .turn-grouping-btn')[1]?.click(); return true; })()`);
      await waitCond125(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__'`, 'Session B draft view');
      await sleep(60);

      const flowB = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const cfg = api.getEffectiveSessionModelConfig(null, 'antigravity', true);
        const pill = document.getElementById('composer-model-label')?.textContent?.trim() || '';
        window.__theoLastQuarantinedCmd = null;
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 40));
        const sent = window.__theoLastQuarantinedCmd
          ? {
              type: window.__theoLastQuarantinedCmd.type,
              provider: window.__theoLastQuarantinedCmd.provider,
              model: window.__theoLastQuarantinedCmd.model,
              effort: window.__theoLastQuarantinedCmd.effort,
              displayModel: window.__theoLastQuarantinedCmd.displayModel
            }
          : null;
        return { cliModel: cfg.cliModel, effort: cfg.effort, displayLabel: cfg.displayLabel, pill, sent };
      })()`);

      assert.strictEqual(flowB.cliModel, 'MODEL_PLACEHOLDER_M527', `#125 Grouping Session B (Hydrogen Low): ${JSON.stringify(flowB)}`);
      assert.strictEqual(flowB.effort, 'low');
      assert.strictEqual(flowB.displayLabel, 'Gemini 4 Hydrogen (Low)');
      assert.ok(/Hydrogen.*Low/i.test(flowB.pill), `#125 Expected Hydrogen Low composer pill, got ${flowB.pill}`);
      assert.deepStrictEqual(
        flowB.sent,
        {
          type: 'send',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M527',
          effort: 'low',
          displayModel: 'Gemini 4 Hydrogen (Low)'
        },
        `#125 Cold-catalog send for Hydrogen Low draft must transmit MODEL_PLACEHOLDER_M527: ${JSON.stringify(flowB.sent)}`
      );

      console.log(
        '[PASS] Adversarial #125: cold-catalog SYNTHETIC_DRAFT_MODELS Hydrogen placeholder enum parity ' +
          '(High=M525, Medium=M526, Low=M527, XHigh=M528, round-trip normalizeDisplayModel parity, Grouping draft & send)'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try {
          sessionStorage.removeItem('theo_pinned_nav_v1');
          sessionStorage.removeItem('theo_grouping_fills_v1');
        } catch {}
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
