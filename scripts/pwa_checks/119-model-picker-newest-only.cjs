'use strict';

// Adversarial #119: the Account & Model picker lists each model once, at the newest version the PC offers (owner
// 2026-12-12: "For the accounts and models for any account, gemini, claude, gpt let them show the latest version of any
// model instead of all the selections").
//   1. The rule (js/models.js latestModelVersionsOnly): a model is its name without the version number and the maker's
//      word; the newest version stays; a name with no version number is never folded; two rows of one version keep the
//      PC's default; GPT names fold by version and a Codex line stays its own model.
//   2. Claude picker: Opus 4.6 / 4.7, Sonnet 4.6 and Haiku 4.5 are gone; Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable 5.2
//      stay, with their thinking chips.
//   3. Antigravity picker: the older Gemini Carbon, Gemini Flash and Claude Opus rows are gone; Carbon and Hydrogen
//      (two models), both Orchestrators, the newest Claude rows and both GPT-OSS sizes stay.
//   4. The Compare / Recommend candidates name only models the picker shows.
//   5. A chat already on an older version keeps it: its picker checks nothing and opens the Thinking bar, and the
//      composer still names its model.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const now119 = Date.now();
    const agy119 = (modelId, label, baseLabel, extra = {}) => ({
      modelId,
      slugId: `${baseLabel}-${extra.effortTier || 'x'}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-'),
      label,
      baseLabel,
      supportsThinking: true,
      inClientPicker: true,
      maxContextTokens: 512000,
      quotaRemainingFraction: 0.7,
      ...extra
    });
    const agyModels = [
      agy119('MODEL_PLACEHOLDER_M667', 'Orchestrator (Carbon)', 'Orchestrator (Carbon)', { isOrchestrator: true, supportsThinking: false }),
      agy119('MODEL_PLACEHOLDER_M681', 'Orchestrator (Argon)', 'Orchestrator (Argon)', { isOrchestrator: true, supportsThinking: false }),
      agy119('MODEL_PLACEHOLDER_M427', 'Gemini 4 Carbon (High)', 'Gemini 4 Carbon', { isFirstPartyGemini: true, effortTier: 'high' }),
      agy119('MODEL_PLACEHOLDER_M438', 'Gemini 4 Carbon (Low)', 'Gemini 4 Carbon', { isFirstPartyGemini: true, effortTier: 'low' }),
      agy119('MODEL_PLACEHOLDER_M350', 'Gemini 3.5 Carbon (High)', 'Gemini 3.5 Carbon', { isFirstPartyGemini: true, effortTier: 'high' }),
      agy119('MODEL_PLACEHOLDER_M525', 'Gemini 4 Hydrogen (High)', 'Gemini 4 Hydrogen', { isFirstPartyGemini: true, effortTier: 'high' }),
      agy119('MODEL_PLACEHOLDER_M318', 'Gemini 3.8 Flash (High)', 'Gemini 3.8 Flash', { isFirstPartyGemini: true, effortTier: 'high' }),
      agy119('MODEL_PLACEHOLDER_M300', 'Gemini 3 Flash (High)', 'Gemini 3 Flash', { isFirstPartyGemini: true, effortTier: 'high' }),
      agy119('MODEL_PLACEHOLDER_M402', 'Claude Opus 5.5 (High)', 'Claude Opus 5.5', { isClaudeLike: true, effortTier: 'high', maxContextTokens: 840000 }),
      agy119('MODEL_PLACEHOLDER_M26', 'Claude Opus 4.6 (Thinking)', 'Claude Opus 4.6', { isClaudeLike: true, maxContextTokens: 200000 }),
      agy119('MODEL_PLACEHOLDER_M35', 'Claude Sonnet 4.6 (Thinking)', 'Claude Sonnet 4.6', { isClaudeLike: true, maxContextTokens: 200000 }),
      agy119('MODEL_OPENAI_GPT_OSS_120B_MEDIUM', 'GPT-OSS 120B (Medium)', 'GPT-OSS 120B (Medium)', { supportsThinking: false, maxContextTokens: 128000 }),
      agy119('MODEL_OPENAI_GPT_OSS_20B_MEDIUM', 'GPT-OSS 20B (Medium)', 'GPT-OSS 20B (Medium)', { supportsThinking: false, maxContextTokens: 128000 })
    ].map((m, i) => ({ ...m, sortOrder: i }));
    const cl119 = (modelId, label, family, efforts, extra = {}) => ({
      modelId,
      label,
      displayName: label,
      family,
      efforts,
      supports1m: true,
      contextLimit: 1000000,
      inClientPicker: true,
      ...extra
    });
    const claudeModels = [
      cl119('claude-opus-5-5[1m]', 'Claude Opus 5.5 (1M)', 'opus', ['low', 'medium', 'high', 'xhigh']),
      cl119('claude-opus-5-5', 'Claude Opus 5.5', 'opus', ['low', 'medium', 'high', 'xhigh'], { defaultEffort: 'xhigh', isLatest: true }),
      cl119('claude-sonnet-5-5', 'Claude Sonnet 5.5', 'sonnet', ['low', 'medium', 'high', 'xhigh'], { isLatest: true }),
      cl119('claude-haiku-5-5', 'Claude Haiku 5.5', 'haiku', ['low', 'medium', 'high', 'xhigh'], { isLatest: true }),
      cl119('claude-fable-5-2', 'Fable 5.2', 'fable', ['low', 'medium', 'high', 'xhigh'], { isLatest: true }),
      cl119('claude-opus-4-7', 'Claude Opus 4.7 (1M)', 'opus', ['low', 'medium', 'high', 'xhigh']),
      cl119('claude-opus-4-6', 'Claude Opus 4.6', 'opus', ['low', 'medium', 'high']),
      cl119('claude-haiku-4-5', 'Claude Haiku 4.5', 'haiku', [], { supportsThinking: false, supports1m: false, contextLimit: 200000 }),
      cl119('claude-sonnet-4-6', 'Claude Sonnet 4.6', 'sonnet', ['low', 'medium', 'high'])
    ];
    const limits119 = (pct) => [
      { key: 'gemini-weekly', label: 'Weekly (7 day)', pool: 'gemini', pct, reset: now119 + 4 * 86400000 },
      { key: '3p-weekly', label: 'Claude & GPT (7 day)', pool: '3p', pct, reset: now119 + 4 * 86400000 }
    ];
    const snap119 = {
      generatedAt: new Date(now119).toISOString(),
      device: { id: 'host-119', name: 'Host119', online: true },
      devices: [{ id: 'host-119', name: 'Host119', online: true, local: true, pwaReady: { ready: true, vscodeOpen: false } }],
      groups: [],
      antigravityModelCatalog: {
        source: 'live-rpc',
        updatedAt: now119,
        activeDefaultModelId: 'MODEL_PLACEHOLDER_M427',
        activeDefaultLabel: 'Gemini 4 Carbon (High)',
        models: agyModels
      },
      claudeModelCatalog: {
        updatedAt: now119,
        activeDefaultModelId: 'claude-opus-5-5',
        activeDefaultLabel: 'Claude Opus 5.5',
        latestPerFamily: { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' },
        models: claudeModels
      },
      providers: {
        antigravity: {
          active: true,
          available: true,
          account: { email: 'agy119@example.com', available: true, plan: 'Google AI Ultra (20x)' },
          usage: { allLimits: limits119(20) },
          accounts: [
            {
              id: 'antigravity:agy119@example.com',
              active: true,
              available: true,
              nickname: 'Agy119',
              account: { email: 'agy119@example.com', available: true, plan: 'Google AI Ultra (20x)' },
              usage: { allLimits: limits119(20) }
            }
          ]
        },
        claude: {
          active: true,
          available: true,
          account: { email: 'cl119@example.com', available: true, plan: 'Claude Ultra (10x)' },
          usage: { allLimits: [{ key: 'claude-weekly', label: 'Weekly (7 day)', pct: 30, reset: now119 + 4 * 86400000 }] },
          accounts: [
            {
              id: 'claude:cl119@example.com',
              active: true,
              available: true,
              nickname: 'cl119',
              account: { email: 'cl119@example.com', available: true, plan: 'Claude Ultra (10x)' },
              usage: { allLimits: [{ key: 'claude-weekly', label: 'Weekly (7 day)', pct: 30, reset: now119 + 4 * 86400000 }] }
            }
          ]
        }
      },
      rows: [
        {
          id: 'p119-old-opus',
          provider: 'claude',
          title: 'Chat119 on an older Opus',
          model: 'Claude Opus 4.6 (High)',
          status: 'completed',
          deviceId: 'host-119',
          open: true,
          at: now119 - 3000
        }
      ]
    };

    // Opens the composer's picker and reads what it lists.
    const readPickerJs = `(async () => {
      const pop = document.getElementById('model-picker-popover');
      if (pop && !pop.hidden) document.getElementById('btn-close-model-picker')?.click();
      await new Promise((r) => setTimeout(r, 30));
      document.getElementById('composer-model-btn')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const body = document.getElementById('model-picker-body');
      const rows = Array.from(body?.querySelectorAll('.vs-model-family-row, .vs-model-single-btn') || []);
      const out = {
        open: document.getElementById('model-picker-popover')?.hidden === false,
        names: rows.map((r) => r.querySelector('.vs-model-item-name')?.textContent?.trim() || ''),
        ids: rows.map((r) => (r.querySelector('[data-select-ai-model]') || r).getAttribute('data-select-ai-model') || ''),
        chips: Object.fromEntries(rows.map((r) => [
          r.querySelector('.vs-model-item-name')?.textContent?.trim() || '',
          Array.from(r.querySelectorAll('.vs-model-eff-chip')).map((b) => b.textContent.trim())
        ])),
        checked: Array.from(body?.querySelectorAll('.vs-model-family-btn.active .vs-model-item-name, .vs-model-single-btn.active .vs-model-item-name') || []).map((el) => el.textContent.trim()),
        thinkingBar: Boolean(body?.querySelector('.vs-model-effort-bar')),
        composerLabel: document.getElementById('composer-model-label')?.textContent?.trim() || ''
      };
      document.getElementById('btn-close-model-picker')?.click();
      await new Promise((r) => setTimeout(r, 20));
      return out;
    })()`;
    const seedAndLoad = async (prefs) => {
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(120);
      await evalJs(`((snapJson, prefsJson) => {
        const snap = JSON.parse(snapJson);
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        localStorage.setItem('theo_remote_prefs_v1', prefsJson);
      })(${JSON.stringify(JSON.stringify(snap119))}, ${JSON.stringify(JSON.stringify(prefs))})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await sleep(650);
    };
    const basePrefs = {
      theme: 'dark',
      themeUserSet: true,
      activeTab: 'chat',
      desktopWorkbenchBootV92: true,
      selectedModelByProvider: { antigravity: 'gemini-4-carbon', claude: 'claude-opus-5-5' },
      selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' },
      edgeAccessKey: '9'.repeat(64)
    };
    const sorted = (a) => a.slice().sort();

    try {
      srv.mockStatePayload = snap119;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

      // 1. The rule.
      await seedAndLoad({ ...basePrefs, selectedThreadId: '__new__', composerMode: 'new-claude' });
      const rule = await evalJs(`(() => {
        const keep = window.__theoTestWs.getModelRecommenderApi().latestModelVersionsOnly;
        const run = (labels, extra = {}) => keep(labels.map((label, i) => ({ id: 'm' + i, label, ...(extra[label] || {}) }))).map((m) => m.label);
        return {
          claude: run(['Claude Opus 4.6', 'Claude Opus 5.5', 'Claude Opus 4.7 (1M)', 'Claude Sonnet 4.6', 'Claude Sonnet 5.5', 'Fable 5.2']),
          noMakerWord: run(['Opus 4.6 [1m]', 'Claude Opus 5.5']),
          gemini: run(['Gemini 3 Flash', 'Gemini 3.8 Flash', 'Gemini 2.5 Flash Lite', 'Gemini 4 Carbon', 'Gemini 3.5 Carbon', 'Gemini 4 Hydrogen']),
          gpt: run(['GPT-5.1', 'GPT-5.2', 'GPT-5.2 Codex', 'GPT-5.1 Codex', 'GPT-OSS 120B', 'GPT-OSS 20B']),
          noVersion: run(['Orchestrator (Carbon)', 'Orchestrator (Argon)', 'Custom Model', 'Claude 4']),
          tieDefault: keep([{ id: 'a', label: 'Claude Opus 5.5 (1M)' }, { id: 'b', label: 'Claude Opus 5.5', isDefault: true }]).map((m) => m.id),
          tieFirst: keep([{ id: 'a', label: 'Claude Opus 5.5 (1M)' }, { id: 'b', label: 'Claude Opus 5.5' }]).map((m) => m.id),
          tenAboveNine: run(['Gemini 9.9 Pro', 'Gemini 10 Pro']),
          empty: keep(null).length
        };
      })()`);
      assert.deepStrictEqual(rule.claude, ['Claude Opus 5.5', 'Claude Sonnet 5.5', 'Fable 5.2'], JSON.stringify(rule));
      assert.deepStrictEqual(rule.noMakerWord, ['Claude Opus 5.5'], 'a copy without the maker word is the same model');
      assert.deepStrictEqual(rule.gemini, ['Gemini 3.8 Flash', 'Gemini 2.5 Flash Lite', 'Gemini 4 Carbon', 'Gemini 4 Hydrogen'], JSON.stringify(rule.gemini));
      assert.deepStrictEqual(rule.gpt, ['GPT-5.2', 'GPT-5.2 Codex', 'GPT-OSS 120B', 'GPT-OSS 20B'], JSON.stringify(rule.gpt));
      assert.deepStrictEqual(rule.noVersion, ['Orchestrator (Carbon)', 'Orchestrator (Argon)', 'Custom Model', 'Claude 4'], 'a name with no version number is never folded');
      assert.deepStrictEqual(rule.tieDefault, ['b'], 'two rows of one version keep the PC default');
      assert.deepStrictEqual(rule.tieFirst, ['a'], 'two rows of one version, no default: the first the PC lists');
      assert.deepStrictEqual(rule.tenAboveNine, ['Gemini 10 Pro'], 'versions compare as numbers');
      assert.strictEqual(rule.empty, 0);

      // 2. Claude picker on a new chat.
      const claudePick = await evalJs(readPickerJs);
      assert.strictEqual(claudePick.open, true, 'the picker opened');
      assert.deepStrictEqual(sorted(claudePick.ids), sorted(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']), JSON.stringify(claudePick.names));
      assert.deepStrictEqual(claudePick.chips['Claude Opus 5.5'], ['Low', 'Medium', 'High', 'XHigh'], JSON.stringify(claudePick.chips));
      assert.deepStrictEqual(claudePick.checked, ['Claude Opus 5.5'], JSON.stringify(claudePick.checked));

      // The paired report can move offered versions but never adds a button, changes a pick,
      // transfers a predecessor's rank, or removes models that have no score yet.
      const ranked = await evalJs(`(async () => {
        const $ = id => document.getElementById(id);
        const report = {
          version:1, at:Date.now()/1000, missing:[], gaps:[], checked:{}, changes:[], scores:[],
          models:{}, tasks:{code:[],review:[]}
        };
        const keys = ['claude-absent-8','claude-opus-4-7','claude-haiku-5-5','claude-fable-5-2','claude-sonnet-5-5'];
        for (const key of keys) {
          report.models[key] = {provider:key.includes('sonnet') ? 'gemini' : 'claude', rates:null};
          report.tasks.code.push([key,'high',2,1,true]);
        }
        report.tasks.review = report.tasks.code.slice().reverse();
        const read = () => window.__theoTestWs.readModelGuide({
          connMode:'local',localBridgeBase:location.origin,
          authFetchLocal:async () => new Response(JSON.stringify({ok:true,content:JSON.stringify(report)}))
        });
        const ids = () => Array.from($('model-picker-body').querySelectorAll('[data-select-ai-model]'), b=>b.dataset.selectAiModel);
        const before = $('composer-model-label').textContent;
        const draft = $('composer-input').value;
        $('composer-input').value = 'Review the diff';
        $('composer-model-btn').click();
        const task = $('picker-task');
        const choose = k => { task.value=k; task.dispatchEvent(new Event('change')); };
        report.at -= 10000;
        await read();
        const stale = $('picker-ranking').hidden;
        report.at += 10000;
        await read();
        const review = ids();
        const inferred = task.value;
        const visible = !$('picker-ranking').hidden;
        choose('code');
        const coding = ids();
        const groups = Array.from($('model-picker-body').querySelectorAll('[data-model-group]'), h=>h.dataset.modelGroup);
        const added = {modelId:'claude-new-7',label:'Claude New 7',inClientPicker:true,efforts:['high']};
        const cat = ${JSON.stringify(snap119.claudeModelCatalog)};
        cat.updatedAt = Date.now()+2000;
        cat.models = cat.models.filter(m=>!m.modelId.includes('haiku')).concat(added);
        window.__theoTestWs.getModelRecommenderApi().ingestLiveClaudeCatalog(cat);
        choose('code');
        const updated = ids();
        report.at += 10;
        report.models[added.modelId] = {provider:'claude', rates:null};
        report.tasks.code.unshift([added.modelId,'high',2,2,true]);
        await read();
        const reranked = ids();
        const unchanged = before === $('composer-model-label').textContent && $('composer-input').value === 'Review the diff';
        $('btn-close-model-picker').click();
        $('composer-input').value = draft;
        return {stale, visible, inferred, review, coding, groups, updated, reranked, unchanged};
      })()`);
      assert.ok(ranked.stale && ranked.visible && ranked.unchanged, JSON.stringify(ranked));
      assert.strictEqual(ranked.inferred, 'review');
      assert.deepStrictEqual(ranked.groups, ['matches','other']);
      assert.deepStrictEqual(ranked.review.slice(0,2), ['claude-fable-5-2','claude-haiku-5-5']);
      assert.deepStrictEqual(ranked.coding, ['claude-haiku-5-5','claude-fable-5-2','claude-opus-5-5','claude-sonnet-5-5']);
      assert.deepStrictEqual(ranked.updated, ['claude-fable-5-2','claude-opus-5-5','claude-sonnet-5-5','claude-new-7']);
      assert.deepStrictEqual(ranked.reranked, ['claude-new-7','claude-fable-5-2','claude-opus-5-5','claude-sonnet-5-5']);

      // 3. Antigravity picker on a new chat.
      await seedAndLoad({ ...basePrefs, selectedThreadId: '__new__', composerMode: 'new-antigravity' });
      const agyPick = await evalJs(readPickerJs);
      assert.strictEqual(agyPick.open, true, 'the Antigravity picker opened');
      assert.deepStrictEqual(
        sorted(agyPick.names),
        sorted([
          'Orchestrator (Carbon)',
          'Orchestrator (Argon)',
          'Gemini 4 Carbon',
          'Gemini 4 Hydrogen',
          'Gemini 3.8 Flash',
          'Claude Opus 5.5',
          'Claude Sonnet 4.6 (Thinking)',
          'GPT-OSS 120B (Medium)',
          'GPT-OSS 20B (Medium)'
        ]),
        JSON.stringify(agyPick.names)
      );
      assert.deepStrictEqual(agyPick.chips['Gemini 4 Carbon'], ['Low', 'High'], 'Carbon keeps its own thinking chips');

      // 4. Shared recommendation & pool comparison rows name only models the newest-version picker shows.
      const recCheck = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const readGuide = window.__theoTestWs.readModelGuide;
        const noGuide = api.recommendAccountAndModel({ promptText: 'Refactor the sync module across files', attachments: [] });
        const mkGuide = (modelId) => {
          const ts = Date.now();
          const cand = { model: modelId, provider: 'claude', effort: 'high', confidence: 'compared', evidence: [] };
          const tasks = {};
          const decisions = {};
          for (const k of ['code', 'systems', 'ui', 'visual', 'quick', 'reason', 'review']) {
            tasks[k] = [[modelId, 'high', 2, 1, true]];
            decisions[k] = {
              schemaVersion: 2, policyVersion: 1, task: k, decisionAtMs: ts - 1000,
              workload: 'none', hostId: 'host-119', catalogRevision: 'rev-c', evidenceRevision: 'rev-e',
              status: 'ok', best: cand, bestAvailable: cand, reasonCodes: [], excluded: []
            };
          }
          const allow = { [modelId]: 'allowed' };
          return {
            version: 1, at: ts / 1000, missing: [], gaps: [], checked: {}, changes: [], scores: [],
            models: { [modelId]: { provider: 'claude', rates: null } },
            tasks,
            decisionVersion: 2,
            decisions,
            restrictions: { 'llm-training': allow, 'llm-pretraining': allow, 'specialized-kernels': allow }
          };
        };
        const liveHost = { id: 'host-119', name: 'Host119', online: true };
        await readGuide({
          connMode: 'local', localBridgeBase: location.origin, localWsDevice: liveHost,
          authFetchLocal: async () => new Response(JSON.stringify({ ok: true, guide: mkGuide('claude-opus-4-6') }))
        });
        const hiddenOld = api.recommendAccountAndModel({ promptText: 'Refactor the sync module across files', attachments: [] });
        await readGuide({
          connMode: 'local', localBridgeBase: location.origin, localWsDevice: liveHost,
          authFetchLocal: async () => new Response(JSON.stringify({ ok: true, guide: mkGuide('claude-opus-5-5') }))
        });
        const newestRec = api.recommendAccountAndModel({ promptText: 'Refactor the sync module across files', attachments: [] });
        const fmt = api.formatModelRecommendationText(newestRec);
        return {
          noGuideCount: (noGuide?.candidates || []).length,
          hiddenOldCount: (hiddenOld?.candidates || []).length,
          recNames: Array.from(new Set((newestRec?.candidates || []).map((c) => c.provider + ':' + c.modelLabel))),
          poolNames: Array.from(new Set((fmt?.accountComparisons || []).map((c) => c.provider + ':' + c.modelLabel)))
        };
      })()`);
      assert.strictEqual(recCheck.noGuideCount, 0, `no local scoring without live guide: ${JSON.stringify(recCheck)}`);
      assert.strictEqual(recCheck.hiddenOldCount, 0, `hidden older model must not match picker candidates: ${JSON.stringify(recCheck)}`);
      assert.deepStrictEqual(recCheck.recNames, ['claude:Claude Opus 5.5'], `the newest Opus is the shared candidate: ${JSON.stringify(recCheck)}`);
      for (const old of [
        'antigravity:Gemini 3.5 Carbon',
        'antigravity:Gemini 3 Flash',
        'antigravity:Claude Opus 4.6 (Thinking)',
        'claude:Claude Opus 5.5 (1M)',
        'claude:Claude Opus 4.7 (1M)',
        'claude:Claude Opus 4.6',
        'claude:Claude Sonnet 4.6',
        'claude:Claude Haiku 4.5'
      ]) {
        assert.ok(!recCheck.poolNames.includes(old), `a pool comparison names a version the picker hides (${old}): ${JSON.stringify(recCheck)}`);
      }

      // 5. A chat already on an older version keeps it.
      await seedAndLoad({ ...basePrefs, selectedThreadId: 'p119-old-opus', composerMode: 'reply', lastReplyThreadId: 'p119-old-opus' });
      const oldPick = await evalJs(readPickerJs);
      assert.strictEqual(oldPick.open, true, 'the picker opened on the older chat');
      assert.ok(!oldPick.ids.includes('claude-opus-4-6'), `the older version is not offered: ${JSON.stringify(oldPick.ids)}`);
      assert.deepStrictEqual(oldPick.checked, [], 'nothing listed is checked for a chat on an unlisted version');
      assert.strictEqual(oldPick.thinkingBar, true, 'the Thinking bar opens so the chat keeps its effort control');
      assert.ok(/Opus 4\.6/.test(oldPick.composerLabel), `the composer still names the chat's model: ${oldPick.composerLabel}`);

      console.log('[PASS] Adversarial #119: the model picker and its candidates list each model once, at its newest version');
    } finally {
      srv.mockStatePayload = prevState;
    }
  }
};
