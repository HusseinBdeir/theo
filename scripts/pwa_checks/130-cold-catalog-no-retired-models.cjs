'use strict';

// Adversarial #130: before the PC's live catalog arrives, the Antigravity picker offers what Antigravity's own picker
// offers, Gemini 4 Carbon (the default, M427 at High) and Gemini 4 Hydrogen, never Gemini 4 Argon (M417..M419) or
// Gemini 3.8 Flash (M318..M320), which left the picker on 2026-12-13 and which agy.exe refuses with "invalid model
// selection" (owner 2026-12-13: "i tried using carbon high why did it show invalid model selection? fix this", then
// "Build #1" of da479bf7). Holds on a cold catalog (no antigravityModelCatalog in the PC's state):
//   1. A saved Flash default (even one marked as the owner's choice) boots as the Carbon default; a saved per-session
//      Argon High pick boots as Carbon High (its tier kept), as the PC would send it (theo-hub
//      retiredAntigravityModelFailover).
//   2. The picker lists Carbon (Low, Medium, High) and Hydrogen (Low, Medium, High, XHigh) and nothing retired; each
//      tier's enum is the one agy.exe and theo-hub take, setModel sends it, and normalizeDisplayModel names it back; a
//      retired id picked by name (an older draft, a plan) is Carbon at its tier.
//   3. A session that ran on a retired model (an Argon Low label, a Flash Medium enum) still has that name in its
//      history, but its next message goes out on Carbon at the same tier (M438, M437), never a retired enum or name.
//   4. A new Antigravity session shows and sends Carbon High (M427); a new-session pick naming Argon Low is Carbon Low.
//   5. A grouping line naming "Argon Low" / "3.8 Flash Medium" shows Carbon on its buttons and starts Carbon Low.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now130 = Date.now();
    const DEV130 = 'pc130';
    const ARGON_ID = 'p130-ran-argon-low';
    const FLASH_ID = 'p130-ran-flash-medium';
    const PLAN_ID = 'p130-plan-root';
    const RETIRED_RE = /MODEL_PLACEHOLDER_M(?:41[789]|31[89]|32[02])\b|gemini-4-argon|gemini-3\.8-flash|\bArgon\b|3\.8 Flash/i;

    const row130 = (id, title, model, ageMs) => ({
      id,
      title,
      provider: 'antigravity',
      folder: 'theo',
      model,
      status: 'idle',
      dot: 'idle',
      at: now130 - ageMs,
      updatedAt: now130 - ageMs,
      lastWorkedAt: now130 - ageMs,
      deviceId: DEV130,
      deviceName: 'Host130'
    });
    const rows130 = [
      row130(ARGON_ID, 'Session that ran on Argon Low 130', 'Gemini 4 Argon (Low)', 1000),
      row130(FLASH_ID, 'Session that ran on Flash Medium 130', 'MODEL_PLACEHOLDER_M319', 2000),
      { ...row130(PLAN_ID, 'Plan naming retired models 130', 'Claude Opus 5.5', 3000), provider: 'claude' }
    ];
    const signedIn130 = (prov, email) => ({
      active: true,
      available: true,
      signedIn: true,
      account: { email, available: true },
      accounts: [{ id: `${prov}:${email}`, active: true, available: true, account: { email, available: true } }]
    });
    // Cold on purpose: no antigravityModelCatalog, so the picker is the app's own cold-boot catalog.
    const coldSnap130 = {
      ok: true,
      generatedAt: now130,
      device: { id: DEV130, name: 'Host130', role: 'host' },
      devices: [{ id: DEV130, name: 'Host130', online: true, local: true, sessionCount: rows130.length, lastSeen: now130 }],
      groups: [],
      workspaces: [{ id: 'w130-theo', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV130, branch: 'main', dirtyCount: 0 }],
      rows: rows130,
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: signedIn130('antigravity', 'agy130@example.com'),
        claude: signedIn130('claude', 'cl130@example.com')
      }
    };
    const thread130 = (row) => ({
      id: row.id,
      provider: 'antigravity',
      title: row.title,
      folder: 'theo',
      model: row.model,
      status: 'idle',
      updatedAt: row.updatedAt,
      messages: [
        { id: `${row.id}-u1`, role: 'user', text: 'Hello', createdAt: new Date(row.updatedAt - 3000).toISOString(), status: 'DONE', toolCalls: [] },
        { id: `${row.id}-a1`, role: 'assistant', text: 'Done.', createdAt: new Date(row.updatedAt - 2000).toISOString(), status: 'DONE', toolCalls: [] }
      ]
    });
    const groupingReply130 = [
      '### Proactive Note',
      '',
      '1. **Reply on the session that ran on Argon**: keep its tier. Impact: Moderate. Timing: Now. Build: S (js/models.js).',
      '2. **Reply on the session that ran on Flash**: keep its tier. Impact: Moderate. Timing: Now. Build: S (js/models.js).',
      '',
      'Recommended grouping: Session A = #1 (S, Argon Low). Session B = #2 (S, 3.8 Flash Medium).'
    ].join('\n');
    const thrMap130 = {
      [ARGON_ID]: thread130(rows130[0]),
      [FLASH_ID]: thread130(rows130[1]),
      [PLAN_ID]: {
        ...thread130(rows130[2]),
        provider: 'claude',
        messages: [
          { id: 'p130-u1', role: 'user', text: 'Plan the retired-model replies', createdAt: new Date(now130 - 6000).toISOString(), status: 'DONE', toolCalls: [] },
          { id: 'p130-a1', role: 'assistant', text: groupingReply130, createdAt: new Date(now130 - 5000).toISOString(), status: 'DONE', toolCalls: [] }
        ]
      }
    };

    srv.mockStatePayload = coldSnap130;
    srv.mockThreadHandler = (sp) => thrMap130[sp.get('id')] || null;

    const waitCond130 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(
        `JSON.stringify({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '', pill: document.getElementById('composer-model-label')?.textContent || '' })`
      ).catch(() => '');
      throw new Error(`Adversarial #130 timeout: ${label} ${diag}`);
    };
    // Send what is in the composer through the quarantined transport and return the command it would have sent.
    const sendFromComposer130 = (text) =>
      evalJs(`(async () => {
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        if (!inp) return { error: 'no composer' };
        inp.value = ${JSON.stringify(text)};
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 30));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 50 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 40));
        const c = window.__theoLastQuarantinedCmd;
        return c
          ? { type: c.type, provider: c.provider, model: c.model, effort: c.effort, displayModel: c.displayModel, id: c.id || c.threadId || '' }
          : null;
      })()`);

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, thrs, argonId, flashId, planId) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('__theo_test_keep_drafts');
        sessionStorage.removeItem('theo_grouping_fills_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          theme: 'dark',
          themeUserSet: true,
          desktopWorkbenchBootV92: true,
          selectedThreadId: flashId,
          composerMode: 'reply',
          lastNewSessionProvider: 'antigravity',
          openEditorTabs: [argonId, flashId, planId],
          closedEditorTabIds: [],
          // An owner who once picked Flash as their default, and Argon High for the Flash session.
          selectedModelByProvider: { antigravity: 'gemini-3.8-flash', claude: 'claude-opus-5-5' },
          modelSelectionExplicit: { antigravity: true, claude: true },
          selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' },
          threadModelConfig: {
            [flashId]: { modelId: 'gemini-4-argon', effort: 'high', provider: 'antigravity', updatedAt: Date.now() }
          }
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(coldSnap130)}, ${JSON.stringify(thrMap130)}, ${JSON.stringify(ARGON_ID)}, ${JSON.stringify(FLASH_ID)}, ${JSON.stringify(PLAN_ID)})`);

      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond130(`Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        window.__theoLastQuarantinedCmd = null;
        return window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true;
      })()`);
      await waitCond130(
        `(window.__theoTestWs.getState()?.rows || []).some((r) => r && r.id === ${JSON.stringify(FLASH_ID)}) && !window.__theoTestWs.getState()?.antigravityModelCatalog`,
        'cold rows'
      );

      // 1. Saved retired picks boot as Carbon: the default as the default, a per-session pick at its own tier.
      const boot130 = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const p = api.getPrefs();
        const pick = (p.threadModelConfig || {})[${JSON.stringify(FLASH_ID)}] || null;
        const row = (window.__theoTestWs.getState()?.rows || []).find((r) => r && r.id === ${JSON.stringify(FLASH_ID)});
        const cfg = api.getEffectiveSessionModelConfig(row, 'antigravity', false);
        return {
          defAgy: p.selectedModelByProvider?.antigravity || '',
          pick: pick ? { modelId: pick.modelId, effort: pick.effort } : null,
          cfg: { cliModel: cfg.cliModel, effort: cfg.effort, displayLabel: cfg.displayLabel }
        };
      })()`);
      assert.strictEqual(boot130.defAgy, 'gemini-4-carbon', `#130 a saved Flash default must boot as Carbon: ${JSON.stringify(boot130)}`);
      assert.deepStrictEqual(boot130.pick, { modelId: 'gemini-4-carbon', effort: 'high' }, `#130 a saved Argon High pick boots as Carbon High: ${JSON.stringify(boot130)}`);
      assert.deepStrictEqual(
        boot130.cfg,
        { cliModel: 'MODEL_PLACEHOLDER_M427', effort: 'high', displayLabel: 'Gemini 4 Carbon (High)' },
        `#130 the session's saved pick wins over the tier it ran on: ${JSON.stringify(boot130)}`
      );

      // 2. What the picker offers on the Flash session, and the enum each tier sends.
      await evalJs(`(() => { document.querySelector('[data-ide-open-session=${JSON.stringify(FLASH_ID)}]')?.click(); return true; })()`);
      await waitCond130(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(FLASH_ID)}`, 'open Flash session');
      const picker130 = await evalJs(`(async () => {
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const pop = document.getElementById('model-picker-popover');
        const open = Boolean(pop && pop.hidden === false);
        const agyItems = pop ? Array.from(pop.querySelectorAll('[data-model-prov="antigravity"]')) : [];
        const families = Array.from(new Set(agyItems.map((el) => el.getAttribute('data-select-ai-model') || '').filter(Boolean)));
        const combos = agyItems.map((el) => el.getAttribute('data-select-model-combo') || '').filter((c) => /:./.test(c));
        const itemText = agyItems.map((el) => el.textContent || '').join(' | ') + ' ' + agyItems.map((el) => el.getAttribute('aria-label') || '').join(' | ');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        return { open, families, combos, itemText, closed: pop?.hidden === true };
      })()`);
      assert.strictEqual(picker130.open, true, '#130 the model picker must open');
      assert.deepStrictEqual(picker130.families, ['gemini-4-carbon', 'gemini-4-hydrogen'], `#130 cold picker families: ${JSON.stringify(picker130)}`);
      assert.deepStrictEqual(
        picker130.combos.slice().sort(),
        [
          'gemini-4-carbon:high',
          'gemini-4-carbon:low',
          'gemini-4-carbon:medium',
          'gemini-4-hydrogen:high',
          'gemini-4-hydrogen:low',
          'gemini-4-hydrogen:medium',
          'gemini-4-hydrogen:xhigh'
        ],
        `#130 cold picker tiers: ${JSON.stringify(picker130.combos)}`
      );
      assert.ok(!RETIRED_RE.test(picker130.itemText), `#130 the picker must offer nothing retired: ${picker130.itemText}`);
      assert.strictEqual(picker130.closed, true);

      const tiers130 = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const specs = [
          ['gemini-4-carbon', 'low', 'MODEL_PLACEHOLDER_M438', 'Gemini 4 Carbon (Low)'],
          ['gemini-4-carbon', 'medium', 'MODEL_PLACEHOLDER_M437', 'Gemini 4 Carbon (Medium)'],
          ['gemini-4-carbon', 'high', 'MODEL_PLACEHOLDER_M427', 'Gemini 4 Carbon (High)'],
          ['gemini-4-carbon', '', 'MODEL_PLACEHOLDER_M427', 'Gemini 4 Carbon (High)'],
          ['gemini-4-hydrogen', 'low', 'MODEL_PLACEHOLDER_M527', 'Gemini 4 Hydrogen (Low)'],
          ['gemini-4-hydrogen', 'medium', 'MODEL_PLACEHOLDER_M526', 'Gemini 4 Hydrogen (Medium)'],
          ['gemini-4-hydrogen', 'high', 'MODEL_PLACEHOLDER_M525', 'Gemini 4 Hydrogen (High)'],
          ['gemini-4-hydrogen', 'xhigh', 'MODEL_PLACEHOLDER_M528', 'Gemini 4 Hydrogen (XHigh)'],
          // A retired id asked for by name (an older draft, a plan) is Carbon at its tier, never itself.
          ['gemini-4-argon', 'low', 'MODEL_PLACEHOLDER_M438', 'Gemini 4 Carbon (Low)'],
          ['gemini-3.8-flash', 'medium', 'MODEL_PLACEHOLDER_M437', 'Gemini 4 Carbon (Medium)']
        ];
        const sent = [];
        const results = [];
        await api.withMockRemoteDispatchForTest(async () => {
          for (const [modelId, effort, wantCli, wantLabel] of specs) {
            const tcfg = api.getPrefs().threadModelConfig || {};
            delete tcfg[${JSON.stringify(FLASH_ID)}];
            const applied = api.setSessionModelConfig({
              provider: 'antigravity',
              threadId: ${JSON.stringify(FLASH_ID)},
              modelId,
              effort,
              persistProviderDefault: false
            });
            results.push({
              modelId,
              effort,
              wantCli,
              wantLabel,
              cliModel: applied.cliModel,
              displayLabel: applied.displayLabel,
              named: api.normalizeDisplayModel(applied.cliModel, 'antigravity')
            });
          }
        }, async (cmd) => {
          sent.push({ action: cmd.action, model: cmd.model, displayModel: cmd.displayModel });
          return { ok: true, mode: 'mock' };
        });
        delete (api.getPrefs().threadModelConfig || {})[${JSON.stringify(FLASH_ID)}];
        return { results, sent, defAgy: api.getPrefs().selectedModelByProvider?.antigravity || '' };
      })()`);
      for (const r of tiers130.results) {
        if (r.wantCli) {
          assert.strictEqual(r.cliModel, r.wantCli, `#130 ${r.modelId} (${r.effort || 'default'}): ${JSON.stringify(r)}`);
          assert.strictEqual(r.displayLabel, r.wantLabel, `#130 ${r.modelId} (${r.effort || 'default'}): ${JSON.stringify(r)}`);
        }
        assert.strictEqual(r.named, r.displayLabel, `#130 normalizeDisplayModel(${r.cliModel}) must name ${r.displayLabel}`);
        assert.ok(!RETIRED_RE.test(`${r.cliModel} ${r.displayLabel}`), `#130 nothing retired may be set: ${JSON.stringify(r)}`);
      }
      assert.ok(tiers130.sent.length >= 8, `#130 each pick must reach the PC as setModel: ${JSON.stringify(tiers130.sent)}`);
      for (const c of tiers130.sent) {
        assert.strictEqual(c.action, 'setModel');
        assert.ok(!RETIRED_RE.test(`${c.model} ${c.displayModel}`), `#130 setModel must never name a retired model: ${JSON.stringify(c)}`);
      }
      assert.strictEqual(tiers130.defAgy, 'gemini-4-carbon', '#130 scoped picks must not move the default');

      // 3. Sessions that ran on retired models: their history keeps the name, the next message runs on Carbon at
      //    the same tier.
      const ranOn130 = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const rows = window.__theoTestWs.getState()?.rows || [];
        const cfgOf = (id) => {
          const c = api.getEffectiveSessionModelConfig(rows.find((r) => r && r.id === id), 'antigravity', false);
          return { cliModel: c.cliModel, effort: c.effort, displayLabel: c.displayLabel };
        };
        return {
          argon: cfgOf(${JSON.stringify(ARGON_ID)}),
          flash: cfgOf(${JSON.stringify(FLASH_ID)}),
          flashName: api.normalizeDisplayModel('MODEL_PLACEHOLDER_M319', 'antigravity'),
          argonName: api.normalizeDisplayModel('MODEL_PLACEHOLDER_M419', 'antigravity')
        };
      })()`);
      assert.deepStrictEqual(
        ranOn130.argon,
        { cliModel: 'MODEL_PLACEHOLDER_M438', effort: 'low', displayLabel: 'Gemini 4 Carbon (Low)' },
        `#130 an Argon Low session must reply on Carbon Low: ${JSON.stringify(ranOn130)}`
      );
      assert.deepStrictEqual(
        ranOn130.flash,
        { cliModel: 'MODEL_PLACEHOLDER_M437', effort: 'medium', displayLabel: 'Gemini 4 Carbon (Medium)' },
        `#130 a Flash Medium session must reply on Carbon Medium: ${JSON.stringify(ranOn130)}`
      );
      assert.strictEqual(ranOn130.flashName, 'Gemini 3.8 Flash (Medium)', '#130 a history line that ran on Flash keeps its name');

      // A pick saved by an older build while the session ran on Flash (ranModelAtPick 'gemini-3.8-flash'), with a newer
      // Flash reply dated after it, still stands: the saved key reads as the key that model has now.
      const oldPick130 = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const p = api.getPrefs();
        if (!p.threadModelConfig) p.threadModelConfig = {};
        p.threadModelConfig[${JSON.stringify(FLASH_ID)}] = {
          modelId: 'gemini-4-hydrogen',
          effort: 'xhigh',
          provider: 'antigravity',
          ranModelAtPick: 'gemini-3.8-flash',
          updatedAt: 1000
        };
        const base = (window.__theoTestWs.getState()?.rows || []).find((r) => r && r.id === ${JSON.stringify(FLASH_ID)});
        const row = { ...base, model: 'MODEL_PLACEHOLDER_M319', modelUpdatedAt: 2000 };
        delete row.hostModel;
        delete row.ranModel;
        const c = api.getEffectiveSessionModelConfig(row, 'antigravity', false);
        delete p.threadModelConfig[${JSON.stringify(FLASH_ID)}];
        return { cliModel: c.cliModel, effort: c.effort, displayLabel: c.displayLabel };
      })()`);
      assert.deepStrictEqual(
        oldPick130,
        { cliModel: 'MODEL_PLACEHOLDER_M528', effort: 'xhigh', displayLabel: 'Gemini 4 Hydrogen (XHigh)' },
        `#130 an older build's pick on a Flash session must stand: ${JSON.stringify(oldPick130)}`
      );
      assert.strictEqual(ranOn130.argonName, 'Gemini 4 Argon (Low)', '#130 a history line that ran on Argon keeps its name');

      await evalJs(`(() => { document.querySelector('[data-ide-open-session=${JSON.stringify(ARGON_ID)}]')?.click(); return true; })()`);
      await waitCond130(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(ARGON_ID)}`, 'open Argon session');
      await sleep(60);
      const argonPill130 = await evalJs(`document.getElementById('composer-model-label')?.textContent?.trim() || ''`);
      assert.strictEqual(argonPill130, 'Gemini 4 Carbon (Low)', `#130 the Argon Low session's pill: ${argonPill130}`);
      const argonSend130 = await sendFromComposer130('Reply on the session that ran on Argon (check 130)');
      assert.ok(argonSend130 && argonSend130.type === 'send', `#130 the reply must be sent: ${JSON.stringify(argonSend130)}`);
      assert.strictEqual(argonSend130.provider, 'antigravity');
      assert.strictEqual(argonSend130.model, 'MODEL_PLACEHOLDER_M438', `#130 reply model: ${JSON.stringify(argonSend130)}`);
      assert.strictEqual(argonSend130.effort, 'low');
      assert.ok(!RETIRED_RE.test(`${argonSend130.model} ${argonSend130.displayModel || ''}`), `#130 reply must name nothing retired: ${JSON.stringify(argonSend130)}`);

      // 4. A new Antigravity session: Carbon High.
      await evalJs(`(() => { document.getElementById('btn-sess-new-session')?.click(); return true; })()`);
      await waitCond130(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__' && window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode === 'new-antigravity'`, 'new Antigravity session');
      await sleep(60);
      const newCfg130 = await evalJs(`(() => {
        const c = window.__theoTestWs.getModelRecommenderApi().getEffectiveSessionModelConfig(null, 'antigravity', true);
        return { cliModel: c.cliModel, effort: c.effort, pill: document.getElementById('composer-model-label')?.textContent?.trim() || '' };
      })()`);
      assert.deepStrictEqual(
        newCfg130,
        { cliModel: 'MODEL_PLACEHOLDER_M427', effort: 'high', pill: 'Gemini 4 Carbon (High)' },
        `#130 new Antigravity session on a cold catalog: ${JSON.stringify(newCfg130)}`
      );
      const newSend130 = await sendFromComposer130('New Antigravity session on a cold catalog (check 130)');
      assert.ok(newSend130 && newSend130.type === 'send', `#130 the new session must be sent: ${JSON.stringify(newSend130)}`);
      assert.strictEqual(newSend130.provider, 'antigravity');
      assert.strictEqual(newSend130.model, 'MODEL_PLACEHOLDER_M427', `#130 new session model: ${JSON.stringify(newSend130)}`);
      assert.strictEqual(newSend130.effort, 'high');

      // A new-session pick naming Argon Low (an older draft's saved model, a phase plan) is Carbon Low.
      await evalJs(`(() => { document.getElementById('btn-sess-new-session')?.click(); return true; })()`);
      await waitCond130(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__' && window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode === 'new-antigravity'`, 'new Antigravity session again');
      const newPick130 = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const applied = api.setSessionModelConfig({ provider: 'antigravity', threadId: '__new__', modelId: 'gemini-4-argon', effort: 'low', persistProviderDefault: false });
        const c = api.getEffectiveSessionModelConfig(null, 'antigravity', true);
        const out = {
          applied: applied.cliModel,
          cliModel: c.cliModel,
          effort: c.effort,
          displayLabel: c.displayLabel,
          defAgy: api.getPrefs().selectedModelByProvider?.antigravity || ''
        };
        api.setSessionModelConfig({ provider: 'antigravity', threadId: '__new__', modelId: 'gemini-4-carbon', effort: 'high', persistProviderDefault: false });
        return out;
      })()`);
      assert.deepStrictEqual(
        newPick130,
        { applied: 'MODEL_PLACEHOLDER_M438', cliModel: 'MODEL_PLACEHOLDER_M438', effort: 'low', displayLabel: 'Gemini 4 Carbon (Low)', defAgy: 'gemini-4-carbon' },
        `#130 a new-session Argon Low pick: ${JSON.stringify(newPick130)}`
      );

      // 5. A grouping line naming retired models: Carbon on the buttons, Carbon Low when Session A is tapped.
      await evalJs(`(() => { document.querySelector('[data-ide-open-session=${JSON.stringify(PLAN_ID)}]')?.click(); return true; })()`);
      await waitCond130(
        `window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(PLAN_ID)} && document.querySelectorAll('#chat-stream .turn-grouping-btn').length === 2`,
        'grouping buttons on the plan'
      );
      const groupingBtns130 = await evalJs(`(() => Array.from(document.querySelectorAll('#chat-stream .turn-grouping-btn')).map((b) => ({
        badge: (b.querySelector('.turn-grouping-model')?.textContent || '').trim(),
        tip: b.getAttribute('data-micro-tip') || '',
        aria: b.getAttribute('aria-label') || ''
      })))()`);
      assert.deepStrictEqual(groupingBtns130.map((b) => b.badge), ['Carbon', 'Carbon'], `#130 grouping badges: ${JSON.stringify(groupingBtns130)}`);
      assert.ok(/on Carbon Low\b/.test(groupingBtns130[0].tip) && /on Carbon Medium\b/.test(groupingBtns130[1].tip), JSON.stringify(groupingBtns130));
      for (const b of groupingBtns130) {
        assert.ok(!RETIRED_RE.test(`${b.badge} ${b.tip} ${b.aria}`), `#130 a grouping button must name nothing retired: ${JSON.stringify(b)}`);
      }
      await evalJs(`(() => { document.querySelectorAll('#chat-stream .turn-grouping-btn')[0]?.click(); return true; })()`);
      await waitCond130(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === '__new__'`, 'Session A draft');
      await sleep(60);
      const groupingCfg130 = await evalJs(`(() => {
        const c = window.__theoTestWs.getModelRecommenderApi().getEffectiveSessionModelConfig(null, 'antigravity', true);
        return { cliModel: c.cliModel, effort: c.effort, pill: document.getElementById('composer-model-label')?.textContent?.trim() || '' };
      })()`);
      assert.deepStrictEqual(
        groupingCfg130,
        { cliModel: 'MODEL_PLACEHOLDER_M438', effort: 'low', pill: 'Gemini 4 Carbon (Low)' },
        `#130 Session A (Argon Low) starts on Carbon Low: ${JSON.stringify(groupingCfg130)}`
      );

      console.log(
        '[PASS] Adversarial #130: cold-boot Antigravity catalog is Carbon (default, M427) + Hydrogen with no retired ' +
          'Argon / 3.8 Flash; saved retired picks boot as Carbon and sessions that ran on them reply on Carbon at the same tier'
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
