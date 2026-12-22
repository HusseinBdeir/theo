'use strict';

// Adversarial #150: Claude Opus 5.6 is THEO's default Claude model and Sonnet 5.6 its Sonnet (owner 2026-12-21:
// "update your models and your model recommendations. i feel that opus 5.6 is currently the best model and i assume
// using it on xhigh is optimal"). Holds on a cold catalog (no claudeModelCatalog from the PC yet):
//   1. A saved Opus 5.5 default and an empty one boot as Opus 5.6 at XHigh (the picker offers each family's newest
//      version only).
//   2. Names: claude-opus-5-6 is "Claude Opus 5.6", claude-sonnet-5-6 "Claude Sonnet 5.6" (never "Sonnet 4.6"),
//      Opus 5.5 keeps its own name, and a bare or unnamed Claude model reads as Opus 5.6.
//   3. Grouping labels: "Opus 5.6 Extra High" and a bare "Opus Extra High" start Opus 5.6 at XHigh, "Opus 5.5 Extra
//      High" still starts Opus 5.5, "Sonnet 5.6 XHigh" starts Sonnet 5.6 at XHigh, and an Antigravity Opus 5.6 (which
//      Antigravity does not offer) is refused.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now150 = Date.now();
    const DEV150 = 'pc150';
    const signedIn150 = (prov, email) => ({
      active: true,
      available: true,
      signedIn: true,
      account: { email, available: true },
      accounts: [{ id: `${prov}:${email}`, active: true, available: true, account: { email, available: true } }]
    });
    // Cold on purpose: no claudeModelCatalog, so the picker is the app's own cold-boot catalog.
    const coldSnap150 = {
      ok: true,
      generatedAt: now150,
      device: { id: DEV150, name: 'Host150', role: 'host' },
      devices: [{ id: DEV150, name: 'Host150', online: true, local: true, sessionCount: 0, lastSeen: now150 }],
      groups: [],
      workspaces: [{ id: 'w150-theo', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV150, branch: 'main', dirtyCount: 0 }],
      rows: [],
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: signedIn150('antigravity', 'agy150@example.com'),
        claude: signedIn150('claude', 'cl150@example.com')
      }
    };
    srv.mockStatePayload = coldSnap150;
    srv.mockThreadHandler = () => null;

    const waitCond150 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      throw new Error(`Adversarial #150 timeout: ${label}`);
    };

    // Boot a fresh page on the given saved prefs and return the Claude default it settles on.
    const boot150 = async (claudeSaved, explicit) => {
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((claudeSaved, explicit) => {
        localStorage.removeItem('theo_composer_drafts_v1');
        // An absent cache makes the suite seed its own preferences on navigation, replacing ours.
        const snap = ${JSON.stringify(coldSnap150)};
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, updatedAt: Date.now() }));
        const prefs = {
          activeTab: 'chat',
          theme: 'dark',
          themeUserSet: true,
          desktopWorkbenchBootV92: true,
          selectedModelByProvider: { antigravity: 'gemini-4-carbon', claude: claudeSaved },
          selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' }
        };
        if (explicit !== null) prefs.modelSelectionExplicit = { antigravity: false, claude: explicit };
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        return true;
      })(${JSON.stringify(claudeSaved)}, ${JSON.stringify(explicit)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond150(
        `Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi && window.__theoTestWs.getState())`,
        'boot state'
      );
      return evalJs(`(() => {
        const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
        return {
          claude: p.selectedModelByProvider?.claude || '',
          effort: p.selectedThinkingEffort?.claude || '',
          explicit: Boolean(p.modelSelectionExplicit?.claude),
          liveClaude: Boolean(window.__theoTestWs.getState()?.claudeModelCatalog)
        };
      })()`);
    };

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);

      // 1. A saved provider default can still say "explicit" after the picker stops offering 5.5.
      // Only a version scoped to the draft or chat should keep launching it on a 5.6 host.
      const saved150 = await boot150('claude-opus-5-5', true);
      assert.strictEqual(saved150.explicit, true, '#150 the saved provider choice reached the page');
      const launches = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const launch = (draftOverride = null) => {
          const cfg = api.getEffectiveSessionModelConfig(null, 'claude', true, { draftOverride });
          return [cfg.cliModel, cfg.effort];
        };
        const cold = launch();
        const opus = (v) => ({
          modelId: 'claude-opus-5-' + v, label: 'Claude Opus 5.' + v, family: 'opus',
          efforts: ['high', 'xhigh'], inClientPicker: true
        });
        const old = opus(5), current = opus(6);
        api.ingestLiveClaudeCatalog({ activeDefaultModelId: current.modelId, models: [old, current] });
        const live = launch();
        const scoped = launch({ provider: 'claude', modelId: old.modelId, effort: 'high' });
        api.ingestLiveClaudeCatalog({ activeDefaultModelId: old.modelId, models: [old] });
        return { cold, live, scoped, olderHost: launch() };
      })()`);
      assert.deepStrictEqual(launches, {
        cold: ['claude-opus-5-6', 'xhigh'],
        live: ['claude-opus-5-6', 'xhigh'],
        scoped: ['claude-opus-5-5', 'high'],
        olderHost: ['claude-opus-5-5', 'xhigh']
      }, `#150 saved Opus 5.5 and named drafts: ${JSON.stringify(launches)}`);

      await boot150('claude-sonnet-5-6', true);
      const sonnet = await evalJs(`window.__theoTestWs.getModelRecommenderApi()
        .getEffectiveSessionModelConfig(null, 'claude', true).cliModel`);
      assert.strictEqual(sonnet, 'claude-sonnet-5-6', '#150 an explicit Sonnet preference stays on Sonnet');

      const legacy = await boot150('claude-opus-5-5', null);
      assert.strictEqual(legacy.liveClaude, false, `#150 the page must be cold: ${JSON.stringify(legacy)}`);
      assert.deepStrictEqual(
        { claude: legacy.claude, effort: legacy.effort, explicit: legacy.explicit },
        { claude: 'claude-opus-5-6', effort: 'xhigh', explicit: false },
        `#150 the old Opus 5.5 default boots as Opus 5.6 XHigh: ${JSON.stringify(legacy)}`
      );
      const fresh = await boot150('', null);
      assert.strictEqual(fresh.claude, 'claude-opus-5-6', `#150 no saved model boots as Opus 5.6: ${JSON.stringify(fresh)}`);

      // 2. Names.
      const names = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const n = (raw) => api.normalizeDisplayModel(raw, 'claude');
        return {
          o56: n('claude-opus-5-6'),
          s56: n('claude-sonnet-5-6'),
          o55: n('claude-opus-5-5'),
          s55: n('claude-sonnet-5-5'),
          bare: n('opus'),
          none: n('')
        };
      })()`);
      assert.deepStrictEqual(
        names,
        {
          o56: 'Claude Opus 5.6',
          s56: 'Claude Sonnet 5.6',
          o55: 'Claude Opus 5.5',
          s55: 'Claude Sonnet 5.5',
          bare: 'Claude Opus 5.6',
          none: 'Claude Opus 5.6'
        },
        `#150 Claude model names: ${JSON.stringify(names)}`
      );

      // 2b. A session that ran on a named version keeps that version for its next message (red-team 2026-12-21:
      //     "Opus 5.5" and "Sonnet 5.5" fell through to the newest model); an unversioned Opus is Opus 5.6.
      const next = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const cli = (model) => {
          const cfg = api.getEffectiveSessionModelConfig({ id: 'p150-' + model, provider: 'claude', model }, 'claude', false);
          return cfg ? cfg.cliModel : null;
        };
        return { o55: cli('Opus 5.5'), s55: cli('Sonnet 5.5'), o55slug: cli('claude-opus-5-5[1m]'), o56: cli('Opus 5.6'), bare: cli('Opus') };
      })()`);
      assert.deepStrictEqual(
        next,
        { o55: 'claude-opus-5-5', s55: 'claude-sonnet-5-5', o55slug: 'claude-opus-5-5', o56: 'claude-opus-5-6', bare: 'claude-opus-5-6' },
        `#150 a session's named model is the one its next message runs on: ${JSON.stringify(next)}`
      );

      // 3. Grouping labels.
      const labels = await evalJs(`(() => {
        const g = window.__theoGrouping;
        if (!g || typeof g.parseModel !== 'function') return { error: 'no grouping hooks' };
        const pick = (s) => {
          const r = g.parseModel(s);
          return r ? [r.provider, r.modelId, r.effort] : null;
        };
        return {
          o56: pick('Opus 5.6 Extra High'),
          bare: pick('Opus Extra High'),
          o55: pick('Opus 5.5 Extra High'),
          s56: pick('Sonnet 5.6 XHigh'),
          sBare: pick('Sonnet High'),
          s55: pick('Sonnet 5.5 High'),
          agy: pick('Antigravity Opus 5.6 High')
        };
      })()`);
      assert.deepStrictEqual(
        labels,
        {
          o56: ['claude', 'claude-opus-5-6', 'xhigh'],
          bare: ['claude', 'claude-opus-5-6', 'xhigh'],
          o55: ['claude', 'claude-opus-5-5', 'xhigh'],
          s56: ['claude', 'claude-sonnet-5-6', 'xhigh'],
          sBare: ['claude', 'claude-sonnet-5-6', 'high'],
          s55: ['claude', 'claude-sonnet-5-5', 'high'],
          agy: null
        },
        `#150 grouping model labels: ${JSON.stringify(labels)}`
      );

      console.log('[PASS] Adversarial #150: Opus 5.6 (XHigh) is the default Claude model, Opus and Sonnet 5.6 keep their names, and grouping labels start them');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await evalJs(`(() => {
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
