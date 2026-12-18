'use strict';

// Adversarial #127: an Orchestrator (Carbon) session stays on Orchestrator (Carbon) across replies recorded by
// Antigravity as Gemini 4 Neon (High) (owner 2026-12-13: "i moved to carbon orchestrator high. why did it move me back
// to neon?", "do the recommendation"). Holds:
//   1. An Orchestrator (Carbon) session whose replies came from Gemini 4 Neon (High) shows "Orchestrator (Carbon)" as
//      its model on the card, shows the reply sub-model only as "Ran on: Gemini 4 Neon", shows no "Next:", and renders
//      no .session-neon-pill on the card, desktop sidebar tree row, or #chat-neon-pill header.
//   2. Opening that session keeps #composer-model-label on "Orchestrator (Carbon)" (cold and live catalogs alike), and
//      sending a follow-up dispatches MODEL_PLACEHOLDER_M667 ("Orchestrator (Carbon)") with empty effort — never Neon.
//   3. Against an older PC that echoes Neon/Hydrogen as row.model without orchestratorModel, a session started or sent
//      on Orchestrator (Carbon) from this page keeps Orchestrator (Carbon) across newer Neon replies and reloads, and
//      settles into the PC's row model once an updated PC reports orchestratorModel.
//   4. Picking Gemini 4 Carbon (High) on the orchestrator session stages "Next: Gemini 4 Carbon", and once the session
//      runs on Carbon High the card shows "Gemini 4 Carbon (High)" alone; a genuine non-orchestrator Neon session still
//      shows .session-neon-pill and #chat-neon-pill; 390x844 phone cards do not overflow horizontally.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState127 = srv.mockStatePayload;
    const prevThreadHandler127 = srv.mockThreadHandler;
    const now127 = Date.now();
    const ORCH_S = 'a1270001-0000-4000-8000-000000000001';
    const NEON_S = 'a1270002-0000-4000-8000-000000000002';
    const LEGACY_S = 'a1270003-0000-4000-8000-000000000003';
    const T0 = now127 - 90000;

    const agyCatalog127 = {
      updatedAt: now127,
      serverUpdatedAt: now127,
      source: 'check-127',
      activeDefaultModelId: 'MODEL_PLACEHOLDER_M667',
      activeDefaultLabel: 'Orchestrator (Carbon)',
      orchestratorPlannerModelId: 'MODEL_PLACEHOLDER_M427',
      models: [
        {
          modelId: 'MODEL_PLACEHOLDER_M667',
          slugId: 'gemini-pro-orchestrator',
          label: 'Orchestrator (Carbon)',
          baseLabel: 'Orchestrator (Carbon)',
          isFirstPartyGemini: true,
          isOrchestrator: true,
          isNeon: false,
          supportsThinking: false,
          inClientPicker: true,
          sortOrder: 0
        },
        {
          modelId: 'MODEL_PLACEHOLDER_M427',
          slugId: 'gemini-4-carbon-high',
          label: 'Gemini 4 Carbon (High)',
          baseLabel: 'Gemini 4 Carbon',
          effortTier: 'high',
          isFirstPartyGemini: true,
          isOrchestrator: false,
          isNeon: false,
          supportsThinking: true,
          inClientPicker: true,
          sortOrder: 1
        },
        {
          modelId: 'MODEL_PLACEHOLDER_M532',
          slugId: 'gemini-4-neon-high',
          label: 'Gemini 4 Neon (High)',
          baseLabel: 'Gemini 4 Neon',
          effortTier: 'high',
          isFirstPartyGemini: true,
          isOrchestrator: false,
          isNeon: true,
          supportsThinking: true,
          inClientPicker: true,
          sortOrder: 2
        },
        {
          modelId: 'MODEL_PLACEHOLDER_M537',
          slugId: 'gemini-pro-orchestrator-neon',
          label: 'Orchestrator (Neon)',
          baseLabel: 'Orchestrator (Neon)',
          isFirstPartyGemini: true,
          isOrchestrator: true,
          isNeon: true,
          supportsThinking: false,
          inClientPicker: true,
          sortOrder: 3
        }
      ]
    };

    const DEV127 = 'pc127';
    let seq127 = 0;
    const baseRow127 = {
      provider: 'antigravity',
      deviceId: DEV127,
      deviceName: 'Host127',
      folder: 'theo',
      branch: 'main',
      status: 'completed',
      dot: 'idle',
      at: T0,
      usedTokens: 48000,
      limitTokens: 512000
    };

    const stateWith127 = (orchPatch = {}, neonPatch = {}, legacyPatch = {}) => {
      seq127 += 1;
      const genMs = now127 + seq127 * 1000;
      return {
        ok: true,
        generatedAt: new Date(genMs).toISOString(),
        device: { id: DEV127, name: 'Host127', role: 'host' },
        devices: [{ id: DEV127, name: 'Host127', online: true, local: true, sessionCount: 3, lastSeen: genMs }],
        groups: [],
        groupOrder: [],
        rows: [
        {
          ...baseRow127,
          id: ORCH_S,
          title: 'Build #1 check 127',
          model: 'Orchestrator (Carbon)',
          orchestratorModel: 'Orchestrator (Carbon)',
          ranModel: 'Gemini 4 Neon (High)',
          ranModelAt: T0,
          modelUpdatedAt: T0,
          neonWarning: false,
          ...orchPatch
        },
        {
          ...baseRow127,
          id: NEON_S,
          title: 'Direct Neon check 127',
          model: 'Gemini 4 Neon (High)',
          ranModel: 'Gemini 4 Neon (High)',
          ranModelAt: T0,
          modelUpdatedAt: T0,
          neonWarning: true,
          ...neonPatch
        },
        {
          ...baseRow127,
          id: LEGACY_S,
          title: 'Older PC orchestrator check 127',
          model: 'Gemini 4 Carbon (High)',
          ranModel: 'Gemini 4 Carbon (High)',
          ranModelAt: T0,
          modelUpdatedAt: T0,
          neonWarning: false,
          ...legacyPatch
        }
      ],
      workspaces: [{ id: 'w127-theo', name: 'theo', path: 'C:/x/bhfirms/theo', branch: 'main', dirtyCount: 0 }],
      approvals: [],
      antigravityModelCatalog: agyCatalog127,
        providers: {
          antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Orchestrator (Carbon)', 'Gemini 4 Carbon (High)', 'Orchestrator (Neon)'] },
          claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
        }
      };
    };

    const thr127 = {
      [ORCH_S]: {
        id: ORCH_S,
        provider: 'antigravity',
        title: 'Build #1 check 127',
        model: 'Orchestrator (Carbon)',
        contextWindow: { provider: 'antigravity', modelLabel: 'Orchestrator (Carbon)', usedTokens: 48000, limitTokens: 512000, pct: 9 },
        messages: [
          { id: 'u127-1', role: 'user', text: 'Start Build #1', toolCalls: [] },
          { id: 'a127-1', role: 'assistant', text: 'Done on orchestrator.', toolCalls: [] }
        ]
      },
      [NEON_S]: {
        id: NEON_S,
        provider: 'antigravity',
        title: 'Direct Neon check 127',
        model: 'Gemini 4 Neon (High)',
        messages: [{ id: 'u127-n', role: 'user', text: 'Direct Neon', toolCalls: [] }]
      },
      [LEGACY_S]: {
        id: LEGACY_S,
        provider: 'antigravity',
        title: 'Older PC orchestrator check 127',
        model: 'Gemini 4 Carbon (High)',
        messages: [{ id: 'u127-l', role: 'user', text: 'Initial prompt', toolCalls: [] }]
      }
    };

    srv.mockStatePayload = stateWith127();
    srv.mockThreadHandler = (sp) => thr127[sp.get('id')] || null;

    const waitCond127 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      throw new Error(`Adversarial #127 timeout: ${label}`);
    };

    const syncTo127 = async (orchPatch, label, neonPatch = {}, legacyPatch = {}) => {
      srv.mockStatePayload = stateWith127(orchPatch, neonPatch, legacyPatch);
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      const targetAt = Number(orchPatch.modelUpdatedAt || legacyPatch.modelUpdatedAt || T0);
      const targetId = orchPatch.modelUpdatedAt ? ORCH_S : legacyPatch.modelUpdatedAt ? LEGACY_S : ORCH_S;
      await waitCond127(
        `(() => { const r = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(targetId)}); return Boolean(r && Number(r.modelUpdatedAt) === ${targetAt}); })()`,
        label
      );
      await evalJs(`(() => { window.__theoTestWs.renderAll(); return true; })()`);
    };

    const readCard127 = (id) =>
      evalJs(`(() => {
        const el = document.querySelector('#view-sessions .session-card[data-session-id="${id}"]');
        if (!el) return null;
        if (el.closest('.phone-home')) {
          el.querySelector('[data-sess-ctx-menu]').click();
          const sheet = document.querySelector('#ide-context-menu.is-phone-sheet:not([hidden])');
          const text = sheet.querySelector('.ctx-sheet-meta').textContent;
          const parts = text.split(' · ');
          const rightEdge = Math.max(sheet.getBoundingClientRect().right, el.getBoundingClientRect().right);
          sheet.querySelector('[data-ctx-sheet-close]').click();
          return { text, rightEdge, neonPill: Boolean(el.querySelector('.session-neon-pill')),
            ranPill: parts.find(x => x.startsWith('Ran on:')) || '',
            nextPill: parts.find(x => x.startsWith('Next:')) || '' };
        }
        return {
          text: el.textContent.replace(/\\s+/g, ' ').trim(),
          neonPill: Boolean(el.querySelector('.session-neon-pill')),
          ranPill: (el.querySelector('.sess-ran-model')?.textContent || '').trim(),
          nextPill: (el.querySelector('.sess-next-model')?.textContent || '').trim(),
          rightEdge: Math.round(el.getBoundingClientRect().right)
        };
      })()`);

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('__theo_test_keep_drafts');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions',
          desktopWorkbenchBootV92: true,
          composerMode: 'reply',
          selectedThreadId: ${JSON.stringify(ORCH_S)},
          openEditorTabs: [${JSON.stringify(ORCH_S)}, ${JSON.stringify(NEON_S)}, ${JSON.stringify(LEGACY_S)}],
          closedEditorTabIds: [],
          sidebarProvider: 'all',
          sessProvider: 'all',
          sessStatus: 'all',
          sessActiveOnly: false,
          sessDraftsOnly: false,
          selectedDeviceFilter: 'all',
          composerRepoPrefix: '',
          smartFoldGroups: false,
          threadModelConfig: {},
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thr127)})`);

      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond127(`Boolean(document.getElementById('mobile-sync-btn')) && Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi)`, 'boot');
      await evalJs(`((cat) => { window.__theoTestWs.getModelRecommenderApi().ingestLiveAntigravityCatalog(cat); return true; })(${JSON.stringify(agyCatalog127)})`);
      await syncTo127({ modelUpdatedAt: T0 }, 'initial sync');

      // 1. Phone Sessions card: Orchestrator (Carbon) primary model, "Ran on: Gemini 4 Neon", no Next, no Neon pill;
      //    genuine direct Neon session still shows its Neon pill; 390px layout stays within viewport.
      const orchCard0 = await readCard127(ORCH_S);
      const neonCard0 = await readCard127(NEON_S);
      assert.ok(orchCard0 && orchCard0.text.includes('Orchestrator (Carbon)'), JSON.stringify(orchCard0));
      assert.strictEqual(orchCard0.ranPill, 'Ran on: Gemini 4 Neon', JSON.stringify(orchCard0));
      assert.strictEqual(orchCard0.nextPill, '', JSON.stringify(orchCard0));
      assert.strictEqual(orchCard0.neonPill, false, 'Orchestrator session must not show .session-neon-pill on card');
      assert.ok(orchCard0.rightEdge <= 390, `Card right edge must fit 390px viewport: ${orchCard0.rightEdge}`);
      assert.strictEqual(neonCard0?.neonPill, true, 'Direct Neon session must keep .session-neon-pill');

      // 2. Desktop workbench: no .session-neon-pill in sidebar tree or #chat-neon-pill header, composer shows
      //    "Orchestrator (Carbon)", and sending a follow-up dispatches MODEL_PLACEHOLDER_M667 (never Neon).
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 860, deviceScaleFactor: 1, mobile: false }, sessionId);
      await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        document.querySelector('#view-sessions .session-card[data-session-id=${JSON.stringify(ORCH_S)}] .sess-left')?.click();
        const dl = Date.now() + 4000;
        while (Date.now() < dl && api.getPrefs().selectedThreadId !== ${JSON.stringify(ORCH_S)}) {
          await new Promise((r) => setTimeout(r, 25));
        }
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await waitCond127(
        `((document.getElementById('composer-model-label')?.textContent || '').trim() === 'Orchestrator (Carbon)')`,
        'desktop composer Orchestrator (Carbon) label'
      );

      const desktopState = await evalJs(`(() => {
        const orchTreeNeon = Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session=${JSON.stringify(ORCH_S)}] .session-neon-pill'));
        const directTreeNeon = Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session=${JSON.stringify(NEON_S)}] .session-neon-pill'));
        const chatNeonHidden = document.getElementById('chat-neon-pill')?.hidden === true;
        const compLabel = (document.getElementById('composer-model-label')?.textContent || '').trim();
        return { orchTreeNeon, directTreeNeon, chatNeonHidden, compLabel };
      })()`);
      assert.deepStrictEqual(
        desktopState,
        { orchTreeNeon: false, directTreeNeon: true, chatNeonHidden: true, compLabel: 'Orchestrator (Carbon)' },
        JSON.stringify(desktopState)
      );

      const followUpSent = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        let captured = null;
        await api.withMockRemoteDispatchForTest(
          async () => {
            const inp = document.getElementById('composer-input');
            inp.value = 'Follow-up turn stays on orchestrator';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.getElementById('composer-send-btn').click();
            const dl = Date.now() + 4000;
            while (!captured && Date.now() < dl) {
              await new Promise((r) => setTimeout(r, 25));
            }
          },
          async (cmd) => {
            if (cmd && cmd.type === 'send') captured = cmd;
            return { ok: true, mode: 'local', id: 'cmd-127-1', out: { ok: true, id: ${JSON.stringify(ORCH_S)} } };
          }
        );
        return captured ? { model: captured.model, displayModel: captured.displayModel, effort: captured.effort } : null;
      })()`);
      assert.deepStrictEqual(
        followUpSent,
        { model: 'MODEL_PLACEHOLDER_M667', displayModel: 'Orchestrator (Carbon)', effort: '' },
        `Follow-up must stay on Orchestrator (Carbon): ${JSON.stringify(followUpSent)}`
      );

      // 3. Older / un-updated PC fallback: sending on Orchestrator (Carbon) sets orchestratorLaunched, so even if an
      //    un-updated PC echoes Neon High without orchestratorModel across replies and a reload, the session stays on
      //    Orchestrator (Carbon), then settles cleanly when an updated PC reports orchestratorModel.
      const legacySendDiag = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const cardEl = document.querySelector('#view-sessions .session-card[data-session-id=${JSON.stringify(LEGACY_S)}] .sess-left');
        cardEl?.click();
        const dlOpen = Date.now() + 4000;
        while (Date.now() < dlOpen && api.getPrefs().selectedThreadId !== ${JSON.stringify(LEGACY_S)}) {
          await new Promise((r) => setTimeout(r, 25));
        }
        await api.withMockRemoteDispatchForTest(
          async () => {
            api.setSessionModelConfig({ threadId: ${JSON.stringify(LEGACY_S)}, provider: 'antigravity', modelId: 'orchestrator-carbon' });
            window.__theoTestWs.renderAll();
          },
          async () => ({ ok: true, mode: 'local', id: 'cmd-127-setm' })
        );
        let sentCmd = null;
        await api.withMockRemoteDispatchForTest(
          async () => {
            const inp = document.getElementById('composer-input');
            inp.value = 'Run next step on Orchestrator (Carbon)';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.getElementById('composer-send-btn').click();
            const dlSend = Date.now() + 4000;
            while (!sentCmd && Date.now() < dlSend) {
              await new Promise((r) => setTimeout(r, 25));
            }
          },
          async (cmd) => {
            if (cmd && cmd.type === 'send') sentCmd = cmd;
            return { ok: true, mode: 'local', id: 'cmd-127-2', out: { ok: true, id: ${JSON.stringify(LEGACY_S)} } };
          }
        );
        const p = api.getPrefs();
        return {
          cardFound: Boolean(cardEl),
          sel: p.selectedThreadId,
          sentId: sentCmd?.id || '',
          sentModel: sentCmd?.model || '',
          orchLaunched: Boolean(p.threadModelConfig?.[${JSON.stringify(LEGACY_S)}]?.orchestratorLaunched)
        };
      })()`);
      assert.deepStrictEqual(
        legacySendDiag,
        {
          cardFound: true,
          sel: LEGACY_S,
          sentId: LEGACY_S,
          sentModel: 'MODEL_PLACEHOLDER_M667',
          orchLaunched: true
        },
        `Step 3 legacy send must target LEGACY_S and mark orchestratorLaunched: ${JSON.stringify(legacySendDiag)}`
      );

      const olderReplyAt = Date.now() + 25000;
      await syncTo127(
        {},
        'un-updated PC echoes Neon without orchestratorModel',
        {},
        { model: 'Gemini 4 Neon (High)', ranModel: 'Gemini 4 Neon (High)', ranModelAt: olderReplyAt, modelUpdatedAt: olderReplyAt, neonWarning: true }
      );
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond127(`Boolean(document.getElementById('mobile-sync-btn')) && Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi)`, 'reboot');
      const coldBootLegacy = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const row = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(LEGACY_S)});
        const cfg = api.getEffectiveSessionModelConfig(row, 'antigravity', false);
        return {
          stands: Boolean(api.savedSessionModelPick(row, 'antigravity')),
          cliModel: cfg.cliModel,
          displayLabel: cfg.displayLabel,
          rowOrchModel: row?.orchestratorModel || ''
        };
      })()`);
      assert.deepStrictEqual(
        coldBootLegacy,
        { stands: true, cliModel: 'MODEL_PLACEHOLDER_M667', displayLabel: 'Orchestrator (Carbon)', rowOrchModel: '' },
        `Cold-boot cache before /api/state arrives must strip optimistic orchestratorModel and keep Orchestrator (Carbon): ${JSON.stringify(coldBootLegacy)}`
      );
      await evalJs(`((cat) => { window.__theoTestWs.getModelRecommenderApi().ingestLiveAntigravityCatalog(cat); return true; })(${JSON.stringify(agyCatalog127)})`);
      const olderReplyAt2 = olderReplyAt + 1000;
      await syncTo127(
        {},
        'un-updated PC list after reload',
        {},
        { model: 'Gemini 4 Neon (High)', ranModel: 'Gemini 4 Neon (High)', ranModelAt: olderReplyAt2, modelUpdatedAt: olderReplyAt2, neonWarning: true }
      );

      const legacyAfterReload = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const row = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(LEGACY_S)});
        const cfg = api.getEffectiveSessionModelConfig(row, 'antigravity', false);
        return {
          stands: Boolean(api.savedSessionModelPick(row, 'antigravity')),
          cliModel: cfg.cliModel,
          displayLabel: cfg.displayLabel,
          neonPill: api.shouldShowSessionNeonPill(row, 'antigravity')
        };
      })()`);
      assert.deepStrictEqual(
        legacyAfterReload,
        { stands: true, cliModel: 'MODEL_PLACEHOLDER_M667', displayLabel: 'Orchestrator (Carbon)', neonPill: false },
        `Older-PC echo must stay on Orchestrator (Carbon) across reload: ${JSON.stringify(legacyAfterReload)}`
      );

      const updatedPcAt = olderReplyAt + 15000;
      await syncTo127(
        {},
        'updated PC confirms orchestratorModel',
        {},
        {
          model: 'Orchestrator (Carbon)',
          orchestratorModel: 'Orchestrator (Carbon)',
          ranModel: 'Gemini 4 Neon (High)',
          ranModelAt: updatedPcAt,
          modelUpdatedAt: updatedPcAt,
          neonWarning: false
        }
      );
      const settledOnUpdatedPc = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const row = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(LEGACY_S)});
        const cfg = api.getEffectiveSessionModelConfig(row, 'antigravity', false);
        return {
          stands: Boolean(api.savedSessionModelPick(row, 'antigravity')),
          cliModel: cfg.cliModel,
          displayLabel: cfg.displayLabel,
          neonPill: api.shouldShowSessionNeonPill(row, 'antigravity')
        };
      })()`);
      assert.deepStrictEqual(
        settledOnUpdatedPc,
        { stands: false, cliModel: 'MODEL_PLACEHOLDER_M667', displayLabel: 'Orchestrator (Carbon)', neonPill: false },
        `Updated PC confirmation settles local pick into row model: ${JSON.stringify(settledOnUpdatedPc)}`
      );

      // 4. Switching away from Orchestrator (Carbon) to Gemini 4 Carbon (High): stages "Next: Gemini 4 Carbon", survives
      //    an in-flight stale Orchestrator snapshot immediately after sending without snapping back to Orchestrator, and
      //    settles to "Gemini 4 Carbon (High)" alone once the reply runs on Carbon High.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId);
      await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const p = api.getPrefs();
        p.selectedThreadId = ${JSON.stringify(ORCH_S)};
        document.querySelector('.dock-btn[data-tab="sessions"]')?.click();
        await api.withMockRemoteDispatchForTest(
          async () => {
            api.setSessionModelConfig({ threadId: ${JSON.stringify(ORCH_S)}, provider: 'antigravity', modelId: 'gemini-4-carbon', effort: 'high' });
            window.__theoTestWs.renderAll();
          },
          async () => ({ ok: true, mode: 'local', id: 'cmd-127-stage-c' })
        );
        return true;
      })()`);
      const stagedCard = await readCard127(ORCH_S);
      assert.strictEqual(stagedCard?.nextPill, 'Next: Gemini 4 Carbon', JSON.stringify(stagedCard));
      assert.strictEqual(stagedCard?.neonPill, false, JSON.stringify(stagedCard));

      thr127[ORCH_S].messages = [
        { id: 'u127-1', role: 'user', text: 'Start Build #1', toolCalls: [] },
        { id: 'a127-1', role: 'assistant', text: 'Done on orchestrator.', toolCalls: [] },
        { id: 'u127-2', role: 'user', text: 'Follow-up turn stays on orchestrator', toolCalls: [] },
        { id: 'a127-2', role: 'assistant', text: 'Second orchestrator reply done.', toolCalls: [] }
      ];
      const swSendDiag = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const tc = window.__theoTestWs.getThreadsCache ? window.__theoTestWs.getThreadsCache() : null;
        if (tc && tc[${JSON.stringify(ORCH_S)}]) {
          tc[${JSON.stringify(ORCH_S)}].messages = [
            { id: 'u127-1', role: 'user', text: 'Start Build #1', toolCalls: [] },
            { id: 'a127-1', role: 'assistant', text: 'Done on orchestrator.', toolCalls: [] },
            { id: 'u127-2', role: 'user', text: 'Follow-up turn stays on orchestrator', toolCalls: [] },
            { id: 'a127-2', role: 'assistant', text: 'Second orchestrator reply done.', toolCalls: [] }
          ];
        }
        document.querySelector('#view-sessions .session-card[data-session-id=${JSON.stringify(ORCH_S)}] .sess-left')?.click();
        const dlOpen = Date.now() + 4000;
        while (Date.now() < dlOpen && api.getPrefs().selectedThreadId !== ${JSON.stringify(ORCH_S)}) {
          await new Promise((r) => setTimeout(r, 25));
        }
        window.__theoTestWs.renderAll();
        let captured = null;
        await api.withMockRemoteDispatchForTest(
          async () => {
            const inp = document.getElementById('composer-input');
            inp.value = 'Switch away and run on Carbon High';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.getElementById('composer-send-btn').click();
            const dlSend = Date.now() + 4000;
            while (!captured && Date.now() < dlSend) {
              await new Promise((r) => setTimeout(r, 25));
            }
          },
          async (cmd) => {
            if (cmd && cmd.type === 'send') captured = cmd;
            return { ok: true, mode: 'local', id: 'cmd-127-sw', out: { ok: true, id: ${JSON.stringify(ORCH_S)} } };
          }
        );
        return captured?.type || '';
      })()`);
      assert.strictEqual(swSendDiag, 'send', `Expected direct send on ORCH_S, got: ${swSendDiag}`);

      // Simulate an in-flight snapshot arriving BEFORE the PC processed the switch (still reporting orchestratorModel).
      await syncTo127(
        {
          model: 'Orchestrator (Carbon)',
          orchestratorModel: 'Orchestrator (Carbon)',
          ranModel: 'Gemini 4 Neon (High)',
          ranModelAt: T0 + 1000,
          modelUpdatedAt: T0 + 1000,
          neonWarning: false
        },
        'stale pre-switch snapshot while Carbon High send is in flight'
      );
      const inFlightRowState = await evalJs(`(() => {
        document.querySelector('.dock-btn[data-tab="sessions"]')?.click();
        window.__theoTestWs.renderAll();
        const r = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(ORCH_S)});
        return {
          model: r?.model || '',
          orchestratorModel: r?.orchestratorModel || '',
          chatNeonHidden: document.getElementById('chat-neon-pill')?.hidden === true
        };
      })()`);
      assert.deepStrictEqual(
        inFlightRowState,
        { model: 'Gemini 4 Carbon (High)', orchestratorModel: '', chatNeonHidden: true },
        `applyPendingLocalOverrides must keep model=Gemini 4 Carbon (High) and strip stale orchestratorModel: ${JSON.stringify(inFlightRowState)}`
      );
      const inFlightSwitchCard = await readCard127(ORCH_S);
      assert.ok(
        inFlightSwitchCard &&
          !inFlightSwitchCard.text.includes('Orchestrator (Carbon)') &&
          inFlightSwitchCard.ranPill === '' &&
          inFlightSwitchCard.nextPill === 'Next: Gemini 4 Carbon',
        `Optimistic switch away from Orchestrator must survive stale snapshot without reverting to Orchestrator (Carbon): ${JSON.stringify(inFlightSwitchCard)}`
      );
      assert.strictEqual(inFlightSwitchCard.neonPill, false, JSON.stringify(inFlightSwitchCard));

      const carbonRunAt = updatedPcAt + 20000;
      await syncTo127(
        {
          model: 'Gemini 4 Carbon (High)',
          orchestratorModel: undefined,
          ranModel: 'Gemini 4 Carbon (High)',
          ranModelAt: carbonRunAt,
          modelUpdatedAt: carbonRunAt,
          neonWarning: false
        },
        'switched session runs on Carbon High'
      );
      const carbonCard = await readCard127(ORCH_S);
      assert.ok(carbonCard && carbonCard.text.includes('Gemini 4 Carbon (High)'), JSON.stringify(carbonCard));
      assert.strictEqual(carbonCard.ranPill, '', JSON.stringify(carbonCard));
      assert.strictEqual(carbonCard.nextPill, '', JSON.stringify(carbonCard));
      assert.strictEqual(carbonCard.neonPill, false, JSON.stringify(carbonCard));

      // 5. Explicit Orchestrator (Neon) new-session launch dispatches allowNeon: true + MODEL_PLACEHOLDER_M537, and
      //    yields cleanly if the PC reports an authoritative different orchestratorModel.
      const orchNeonSent = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const p = api.getPrefs();
        (document.getElementById('btn-sess-new-session') || document.getElementById('btn-sess-new-agy'))?.click();
        const dlNew = Date.now() + 4000;
        while (Date.now() < dlNew && p.selectedThreadId !== '__new__') {
          await new Promise((r) => setTimeout(r, 25));
        }
        p.composerMode = 'new-antigravity';
        window.__theoTestWs.renderAll();
        api.setSessionModelConfig({ threadId: '__new__', provider: 'antigravity', modelId: 'orchestrator-neon' });
        window.__theoTestWs.renderAll();
        let captured = null;
        await api.withMockRemoteDispatchForTest(
          async () => {
            const inp = document.getElementById('composer-input');
            inp.value = 'Explicitly start on Orchestrator (Neon)';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            document.getElementById('composer-send-btn').click();
            const dlSend = Date.now() + 4000;
            while (!captured && Date.now() < dlSend) {
              await new Promise((r) => setTimeout(r, 25));
            }
          },
          async (cmd) => {
            if (cmd && cmd.type === 'send') captured = cmd;
            return { ok: true, mode: 'local', id: 'cmd-127-on', out: { ok: true, id: 'orch-neon-real-127' } };
          }
        );
        const draftTid = p.selectedThreadId;
        const yieldRow = {
          id: draftTid,
          provider: 'antigravity',
          model: 'Orchestrator (Carbon)',
          orchestratorModel: 'Orchestrator (Carbon)',
          ranModel: 'Gemini 4 Neon (High)',
          modelUpdatedAt: Date.now() + 30000
        };
        const yieldedPick = api.savedSessionModelPick(yieldRow, 'antigravity', draftTid);
        const yieldedCfg = api.getEffectiveSessionModelConfig(yieldRow, 'antigravity', false);
        return {
          model: captured?.model || '',
          displayModel: captured?.displayModel || '',
          allowNeon: captured?.allowNeon === true,
          yieldedStands: Boolean(yieldedPick),
          yieldedLabel: yieldedCfg.displayLabel
        };
      })()`);
      assert.deepStrictEqual(
        orchNeonSent,
        {
          model: 'MODEL_PLACEHOLDER_M537',
          displayModel: 'Orchestrator (Neon)',
          allowNeon: true,
          yieldedStands: false,
          yieldedLabel: 'Orchestrator (Carbon)'
        },
        `Explicit Orchestrator (Neon) launch must pass allowNeon: true and yield if PC reports another orchestratorModel: ${JSON.stringify(orchNeonSent)}`
      );

      console.log('[PASS] Adversarial #127: an Orchestrator (Carbon) session stays on Orchestrator (Carbon) across replies recorded as Neon, shows Neon only as "Ran on: Gemini 4 Neon" with zero Neon warning pills, and switches away cleanly when asked');
    } finally {
      srv.mockStatePayload = prevState127;
      srv.mockThreadHandler = prevThreadHandler127;
      await evalJs(`(() => {
        try { document.getElementById('btn-close-model-picker')?.click(); } catch {}
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.clearDeviceMetricsOverride', {}, sessionId).catch(() => {});
    }
  }
};
