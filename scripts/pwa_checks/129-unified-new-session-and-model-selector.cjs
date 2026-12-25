'use strict';

// Adversarial #129: unified + New Session launcher, launchpad pill-row removal, and 3-provider Model Selector
// (ChatGPT | Claude | Gemini -> Account pills -> Models + thinking levels) (owner 2026-12-13).
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState129 = srv.mockStatePayload;
    const now129 = Date.now();
    const snap129 = {
      generatedAt: now129,
      device: { id: 'host-129', name: 'Host129', role: 'host' },
      devices: [{ id: 'host-129', name: 'Host129', online: true, local: true, sessionCount: 2, lastSeen: now129 }],
      providers: {
        antigravity: {
          available: true,
          accounts: [
            {
              id: 'antigravity:work129@example.com',
              active: true,
              available: true,
              nickname: 'Work129',
              account: { email: 'work129@example.com', available: true, plan: 'Google AI Pro' },
              usage: { allLimits: [{ key: 'gemini', label: 'Gemini', pct: 20, reset: now129 + 3600000 }] }
            },
            {
              id: 'antigravity:personal129@example.com',
              active: false,
              available: true,
              nickname: 'Personal129',
              account: { email: 'personal129@example.com', available: true, plan: 'Google AI Pro' },
              usage: { allLimits: [{ key: 'gemini', label: 'Gemini', pct: 5, reset: now129 + 3600000 }] }
            }
          ]
        },
        claude: {
          available: true,
          accounts: [
            {
              id: 'claude:main129@example.com',
              active: true,
              available: true,
              nickname: 'ClaudeMain',
              account: { email: 'main129@example.com', available: true, plan: 'Claude Max' },
              usage: { allLimits: [{ key: 'claude-weekly', label: 'Weekly (7 day)', pct: 35, reset: now129 + 86400000 }] }
            },
            {
              id: 'claude:standby129@example.com',
              active: false,
              available: true,
              startsInOwnFolder: true,
              nickname: 'ClaudeStandby',
              account: { email: 'standby129@example.com', available: true, plan: 'Claude Max' },
              usage: { allLimits: [{ key: 'claude-weekly', label: 'Weekly (7 day)', pct: 10, reset: now129 + 86400000 }] }
            }
          ]
        },
        codex: {
          available: true,
          accounts: [
            {
              id: 'codex:biz129@example.com#ws1',
              active: true,
              available: true,
              nickname: 'WorkChatGPT',
              workspaceName: 'BHFIRMS',
              account: { email: 'biz129@example.com', available: true, plan: 'ChatGPT Team', workspaceName: 'BHFIRMS' },
              usage: { allLimits: [{ key: 'codex-primary', label: '5h limit', pct: 12, reset: now129 + 3600000 }] }
            }
          ]
        }
      },
      antigravityModelCatalog: {
        updatedAt: now129,
        models: [
          { modelId: 'MODEL_PLACEHOLDER_M427', label: 'Gemini 4 Carbon (High)', supportsThinking: true, quotaRemainingFraction: 0.8 },
          { modelId: 'MODEL_PLACEHOLDER_M527', label: 'Gemini 4 Hydrogen (High)', supportsThinking: true, quotaRemainingFraction: 0.8 },
          { modelId: 'MODEL_PLACEHOLDER_M667', label: 'Orchestrator (Carbon)', isOrchestrator: true, supportsThinking: false }
        ]
      },
      groups: [{ id: 'grp-129', name: 'Ops Group 129', collapsed: false }],
      workspaces: [{ id: 'theo', name: 'theo', dirtyCount: 2 }],
      approvals: [],
      rows: [
        {
          id: 'sess-129-parent',
          title: 'Parent Session 129',
          provider: 'antigravity',
          group: 'grp-129',
          model: 'Gemini 4 Carbon (High)',
          status: 'completed',
          open: true,
          at: now129 - 5000,
          deviceId: 'host-129'
        },
        {
          id: 'sess-129-existing',
          title: 'Existing Claude Session 129',
          provider: 'claude',
          model: 'Claude Opus 5.5 (XHigh)',
          status: 'completed',
          open: true,
          at: now129 - 3000,
          deviceId: 'host-129'
        }
      ]
    };

    const boot129 = async ({ width, height, mobile, activeTab = 'chat', selectedThreadId = '__new__', composerMode = 'new-antigravity', extraPrefs = {} }) => {
      srv.mockStatePayload = snap129;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(100);
      await evalJs(`((s, prefsIn) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsIn));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
          state: s,
          snapshot: s,
          threads: {
            'sess-129-parent': { id: 'sess-129-parent', provider: 'antigravity', title: 'Parent Session 129', messages: [] },
            'sess-129-existing': { id: 'sess-129-existing', provider: 'claude', title: 'Existing Claude Session 129', messages: [] }
          },
          updatedAt: Date.now()
        }));
        return true;
      })(${JSON.stringify(snap129)}, ${JSON.stringify({
        activeTab,
        desktopWorkbenchBootV92: true,
        selectedThreadId,
        composerMode,
        openEditorTabs: ['sess-129-parent', 'sess-129-existing'],
        selectedModelByProvider: { antigravity: 'gemini-4-carbon', claude: 'claude-opus-5-5' },
        selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' },
        theme: 'dark',
        themeUserSet: true,
        edgeAccessKey: '9'.repeat(64),
        ...extraPrefs
      })})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      let ready = false;
      for (let i = 0; i < 60 && !ready; i++) {
        await sleep(80);
        ready = await evalJs(`document.readyState === 'complete' && Boolean(document.getElementById('composer-model-btn'))`).catch(() => false);
      }
      assert.strictEqual(ready, true, `#129 boot ready (${width}x${height})`);
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'quarantined' });
        window.__theoLastQuarantinedCmd = null;
        return true;
      })()`);
    };

    try {
      // 1-5 & 6-7 on Desktop (1440x900)
      await boot129({
        width: 1440,
        height: 900,
        mobile: false,
        extraPrefs: { newSessionGroupId: 'grp-129', newSessionParentId: 'sess-129-parent', lastNewSessionProvider: 'codex' }
      });

      const desk129 = await evalJs(`(async () => {
        const railLaunchBtns = document.querySelectorAll('#ide-explorer-sidebar .rail-launchers button:not([hidden])');
        const oldLaunchers = document.querySelectorAll('#rail-new-agy, #rail-new-claude, #btn-sess-new-agy, #btn-sess-new-claude').length;
        const lpPillRowsNew = document.querySelectorAll('#chat-stream .lp-prov-switch, #chat-stream .lp-scope-row, #chat-stream .lp-opus-route-row, #chat-stream .lp-recent-row').length;
        const groupChipText = document.querySelector('#chat-stream .lp-group-chip-lbl')?.textContent?.trim() || '';

        const inp = document.getElementById('composer-input');
        inp.value = 'Draft across provider tabs 129';
        inp.dispatchEvent(new Event('input', { bubbles: true }));

        // Open Model Selector -> check ChatGPT | Claude | Gemini tabs + Gemini-only account pills
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const provTabs = Array.from(document.querySelectorAll('#model-picker-providers [data-picker-provider]')).map((b) => ({
          prov: b.dataset.pickerProvider,
          label: b.textContent.trim(),
          selected: b.getAttribute('aria-selected') === 'true'
        }));
        const gemAcctProvs = Array.from(document.querySelectorAll('#model-picker-accounts [data-picker-select-account]')).map((b) => b.dataset.pickerAcctProv);

        // Switch to Claude tab -> only Claude accounts & Claude models + thinking levels, popover stays open, draft + parent + group preserved
        document.querySelector('#model-picker-providers [data-picker-provider="claude"]')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const claudeAcctProvs = Array.from(document.querySelectorAll('#model-picker-accounts [data-picker-select-account]')).map((b) => b.dataset.pickerAcctProv);
        const claudeModelsCount = document.querySelectorAll('#model-picker-body [data-select-ai-model^="claude-"]').length;
        const popOpenAfterClaudeTab = document.getElementById('model-picker-popover')?.hidden === false;
        const draftAfterTab = inp.value;
        const prefsAfterClaudeTab = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

        // Pick standby Claude account (own folder) + Claude Sonnet 5.6 Medium (the newest Sonnet; 5.5 left the picker 2026-12-21) -> closes popover and stages accountId + model on send
        document.querySelector('#model-picker-accounts [data-picker-select-account="claude:standby129@example.com"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        document.querySelector('#model-picker-body [data-select-model-combo="claude-sonnet-5-6:medium"]')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const popClosedAfterPick = document.getElementById('model-picker-popover')?.hidden === true;
        const pillAfterPick = document.getElementById('composer-model-label')?.textContent?.trim() || '';

        // Re-open, switch to ChatGPT tab -> read-only Codex accounts + the reason no Codex session can start here (this PC
        // lists no Codex engine; check #124 covers a PC that does), zero model buttons, zero composerMode/command mutation
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 35));
        window.__theoLastQuarantinedCmd = null;
        document.querySelector('#model-picker-providers [data-picker-provider="codex"]')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const codexCardText = document.querySelector('#model-picker-body .vs-model-codex-soon')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
        const codexClickableAccts = document.querySelectorAll('#model-picker-accounts [data-picker-select-account]').length;
        const codexReadonlyAccts = Array.from(document.querySelectorAll('#model-picker-accounts .vs-model-acct-pill.is-readonly')).map((el) => el.textContent.trim());
        const codexModelButtons = document.querySelectorAll('#model-picker-body [data-select-ai-model], #model-picker-body [data-select-model-combo]').length;
        // Red-team fix: syncComposerRecommendationUi while ChatGPT preview is open must keep #model-picker-rec hidden
        window.__theoTestWs?.getModelRecommenderApi?.()?.renderModelPickerRecommendation?.('');
        const codexRecHiddenAfterSync = document.getElementById('model-picker-rec')?.hidden === true;
        const modeAfterCodexTab = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').composerMode || '';
        const cmdAfterCodexTab = window.__theoLastQuarantinedCmd;

        // Close and re-open -> resets preview back to Claude (active live provider)
        document.getElementById('btn-close-model-picker')?.click();
        await new Promise((r) => setTimeout(r, 25));
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const activeTabAfterReopen = document.querySelector('#model-picker-providers [aria-selected="true"]')?.dataset?.pickerProvider || '';

        // PIN lock blocks [data-picker-provider]
        const pinOverlay = document.getElementById('pin-overlay');
        if (pinOverlay) pinOverlay.hidden = false;
        document.querySelector('#model-picker-providers [data-picker-provider="antigravity"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const activeTabAfterPin = document.querySelector('#model-picker-providers [aria-selected="true"]')?.dataset?.pickerProvider || '';
        if (pinOverlay) pinOverlay.hidden = true;
        document.getElementById('btn-close-model-picker')?.click();

        // Dispatch prompt -> carries staged Claude Sonnet 5.6 Medium + standby129 accountId
        document.getElementById('chat-composer-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 60));
        const sentCmd = window.__theoLastQuarantinedCmd;

        // Existing sessions expose the same provider tabs.
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="sess-129-existing"]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const existingProvider = document.querySelector('#model-picker-providers [aria-selected="true"]')?.dataset.pickerProvider;
        document.getElementById('btn-close-model-picker')?.click();

        // Open Home -> zero launchpad pill rows
        window.__theoTestWs.openHomeTab();
        await new Promise((r) => setTimeout(r, 50));
        const lpPillRowsHome = document.querySelectorAll('#home-launchpad-slot .lp-prov-switch, #home-launchpad-slot .lp-scope-row, #home-launchpad-slot .lp-opus-route-row, #home-launchpad-slot .lp-recent-row').length;
        const homeLpSecHidden = document.getElementById('home-launchpad-sec')?.hidden === true;

        return {
          railCount: railLaunchBtns.length,
          railId: railLaunchBtns[0]?.id || '',
          oldLaunchers,
          lpPillRowsNew,
          groupChipText,
          provTabs,
          gemAcctProvs,
          claudeAcctProvs,
          claudeModelsCount,
          popOpenAfterClaudeTab,
          draftAfterTab,
          prefsAfterClaudeTab: {
            mode: prefsAfterClaudeTab.composerMode,
            lastNew: prefsAfterClaudeTab.lastNewSessionProvider,
            parent: prefsAfterClaudeTab.newSessionParentId,
            group: prefsAfterClaudeTab.newSessionGroupId
          },
          popClosedAfterPick,
          pillAfterPick,
          codexCardText,
          codexClickableAccts,
          codexReadonlyAccts,
          codexModelButtons,
          codexRecHiddenAfterSync,
          modeAfterCodexTab,
          cmdAfterCodexTab,
          activeTabAfterReopen,
          activeTabAfterPin,
          sentCmd,
          existingProvider,
          lpPillRowsHome,
          homeLpSecHidden,
          titleCount: document.querySelectorAll('[title]').length,
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      })()`);

      assert.strictEqual(desk129.railCount, 1, `Expected 1 sidebar New Session button, got ${desk129.railCount}`);
      assert.strictEqual(desk129.railId, 'rail-new-session');
      assert.strictEqual(desk129.oldLaunchers, 0, 'Old + Antigravity / + Claude Code buttons must not exist');
      assert.strictEqual(desk129.lpPillRowsNew, 0, 'New session canvas must have zero launchpad pill rows');
      assert.strictEqual(desk129.groupChipText, 'Ops Group 129', 'Grouped new session must retain its group chip');
      assert.deepStrictEqual(
        desk129.provTabs,
        [
          { prov: 'codex', label: 'ChatGPT', selected: false },
          { prov: 'claude', label: 'Claude', selected: false },
          { prov: 'antigravity', label: 'Gemini', selected: true }
        ],
        `Unexpected provider tabs: ${JSON.stringify(desk129.provTabs)}`
      );
      assert.deepStrictEqual(desk129.gemAcctProvs, ['antigravity', 'antigravity']);
      assert.deepStrictEqual(desk129.claudeAcctProvs, ['claude', 'claude']);
      assert.ok(desk129.claudeModelsCount >= 2, 'Claude tab must render Claude models');
      assert.strictEqual(desk129.popOpenAfterClaudeTab, true);
      assert.strictEqual(desk129.draftAfterTab, 'Draft across provider tabs 129');
      assert.deepStrictEqual(desk129.prefsAfterClaudeTab, {
        mode: 'new-claude',
        lastNew: 'codex',
        parent: 'sess-129-parent',
        group: 'grp-129'
      });
      assert.strictEqual(desk129.popClosedAfterPick, true);
      assert.strictEqual(desk129.pillAfterPick, 'Claude Sonnet 5.6 (Medium)');
      assert.ok(desk129.codexCardText.includes('No connected PC runs Codex') && desk129.codexCardText.includes('ChatGPT'), desk129.codexCardText);
      assert.strictEqual(desk129.codexClickableAccts, 0, 'ChatGPT preview must not render clickable account switch pills');
      assert.strictEqual(desk129.codexReadonlyAccts.length, 1, `Expected 1 read-only ChatGPT account pill: ${JSON.stringify(desk129.codexReadonlyAccts)}`);
      assert.ok(desk129.codexReadonlyAccts[0].includes('WorkChatGPT'), desk129.codexReadonlyAccts[0]);
      assert.strictEqual(desk129.codexModelButtons, 0, 'ChatGPT preview must not render clickable model buttons');
      assert.strictEqual(desk129.codexRecHiddenAfterSync, true, 'ChatGPT preview must keep #model-picker-rec hidden even after sync');
      assert.strictEqual(desk129.modeAfterCodexTab, 'new-claude', 'ChatGPT preview must not mutate composerMode');
      assert.strictEqual(desk129.cmdAfterCodexTab, null, 'ChatGPT preview must dispatch zero commands');
      assert.strictEqual(desk129.activeTabAfterReopen, 'claude', 'Re-opening picker must reset preview back to active live provider');
      assert.strictEqual(desk129.activeTabAfterPin, 'claude', 'PIN lock must block provider tab clicks');
      assert.strictEqual(desk129.sentCmd?.provider, 'claude');
      assert.strictEqual(desk129.sentCmd?.accountId, 'claude:standby129@example.com');
      assert.strictEqual(desk129.sentCmd?.model, 'claude-sonnet-5-6');
      assert.strictEqual(desk129.sentCmd?.effort, 'medium');
      assert.strictEqual(desk129.existingProvider, 'claude');
      assert.strictEqual(desk129.lpPillRowsHome, 0, 'Home must have zero launchpad pill rows');
      assert.strictEqual(desk129.homeLpSecHidden, true, 'Home empty launchpad section must be hidden');
      assert.strictEqual(desk129.titleCount, 0);
      assert.strictEqual(desk129.overflowX, 0);

      for (const [width, target] of [[1440, 'antigravity'], [390, 'antigravity'], [320, 'antigravity'], [1440, 'codex']]) {
        if (target === 'codex') {
          snap129.devices[0].capabilities = snap129.device.capabilities = ['codex', 'antigravity', 'claude'];
          snap129.codexModelCatalog = { updatedAt: now129, models: [
            { id: 'gpt-test', model: 'gpt-test', label: 'GPT Test', isDefault: true, efforts: ['high'], defaultEffort: 'high' }
          ] };
        }
        await boot129({ width, height: width === 1440 ? 900 : 680, mobile: width < 600,
          selectedThreadId: 'sess-129-existing', composerMode: 'reply' });
        const linked = await evalJs(`(async () => {
          const byId = id => document.getElementById(id);
          const setup = byId('${width < 600 ? 'phone-auto' : 'composer-model-btn'}');
          if (!setup.offsetWidth) throw Error('#129 hidden model launcher at ${width}px');
          setup.click();
          const tabs = () => Array.from(document.querySelectorAll('#model-picker-providers [data-picker-provider]'));
          const visible = tabs().filter(t => t.offsetWidth && t.scrollWidth <= t.clientWidth).length;
          const prefs = () => JSON.parse(localStorage.getItem('theo_remote_prefs_v1'));
          tabs()[1].click();
          if ('${target}' !== 'codex') tabs()[0].click(); // A PC without Codex leaves the chat untouched.
          const before = prefs().selectedThreadId;
          tabs().find(t => t.dataset.pickerProvider === '${target}').click();
          await new Promise(r => setTimeout(r, 100));
          return { visible, before, mode: prefs().composerMode, parent: prefs().newSessionParentId,
            context: byId('composer-input').value.includes('conversation://sess-129-existing'),
            open: !byId('model-picker-popover').hidden, sent: !!window.__theoLastQuarantinedCmd,
            models: !!document.querySelector('#model-picker-body [data-model-prov="${target}"]') };
        })()`);
        assert.deepStrictEqual(linked, { visible: 3, before: 'sess-129-existing', mode: 'new-' + target,
          parent: 'sess-129-existing', context: true, open: true, sent: false, models: true }, JSON.stringify({width, linked}));
      }

      // 8. Phone (390x844): unified New Session in Sessions toolbar + responsive Model Selector + 0px overflow
      await boot129({
        width: 390,
        height: 844,
        mobile: true,
        activeTab: 'sessions',
        selectedThreadId: '__new__',
        composerMode: 'new-antigravity'
      });

      const phone129 = await evalJs(`(async () => {
        const sessBtns = document.querySelectorAll('#sess-new-btns button:not([hidden])');
        const btnId = sessBtns[0]?.id || '';
        if (!sessBtns[0]?.offsetWidth) throw Error('#129 New hidden');
        sessBtns[0].click();
        await new Promise((r) => setTimeout(r, 60));
        const setup = document.getElementById('phone-auto');
        if (!setup.offsetWidth) throw Error('#129 setup hidden');
        setup.click();
        await new Promise((r) => setTimeout(r, 40));
        const pop = document.getElementById('model-picker-popover');
        const popR = pop?.getBoundingClientRect();
        const tabsCount = document.querySelectorAll('#model-picker-providers [data-picker-provider]').length;
        const overflowOpen = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const popClamped = Boolean(popR && popR.left >= 0 && popR.right <= window.innerWidth + 0.5);
        document.getElementById('btn-close-model-picker')?.click();
        return {
          sessBtnCount: sessBtns.length,
          btnId,
          tabsCount,
          overflowOpen,
          popClamped,
          titleCount: document.querySelectorAll('[title]').length
        };
      })()`);

      assert.strictEqual(phone129.sessBtnCount, 1, `Expected 1 Sessions New Session button, got ${phone129.sessBtnCount}`);
      assert.strictEqual(phone129.btnId, 'btn-sess-new-session');
      assert.strictEqual(phone129.tabsCount, 3);
      assert.strictEqual(phone129.overflowOpen, 0, `Phone 390x844 must have 0px overflow (got ${phone129.overflowOpen})`);
      assert.strictEqual(phone129.popClamped, true, 'Phone Model Selector popover must fit inside 390px viewport');
      assert.strictEqual(phone129.titleCount, 0);

      const [main, standby] = snap129.providers.claude.accounts;
      snap129.providers.claude.accountPreviews = [['claude-opus-5-6', 'xhigh', standby.id]];
      await boot129({ width: 1440, height: 900, mobile: false, composerMode: 'new-claude' });
      const status = () => evalJs("document.querySelector('#composer-account-btn').textContent.trim()");
      assert.match(await status(), /standby.*Auto preview/i);
      await evalJs("document.querySelector('#composer-account-btn').click()");
      await sleep(90);
      await evalJs("document.querySelector('#model-picker-accounts [data-picker-select-account]').click()");
      await sleep(90);
      assert.match(await status(), /Pinned/);
      await evalJs("document.querySelector('#model-picker-accounts [data-picker-clear-account]').click()");
      await sleep(90);
      assert.match(await status(), /Auto preview/);
      const reply = { width: 390, height: 844, mobile: true, selectedThreadId: 'sess-129-existing', composerMode: 'reply' };
      snap129.rows[1].accountMark = { accountId: main.id, label: 'Main129', exact: true };
      await boot129(reply);
      assert.match(await status(), /main.*Session/i);
      snap129.rows[1].accountMark = { accountId: standby.id, label: 'Standby129', exact: true };
      await boot129(reply);
      assert.match(await evalJs("document.querySelector('#session-account-events summary').textContent"), /Account change detected.*→/);
      snap129.rows[1].accountMark = { accountId: standby.id, label: 'Standby129', exact: true,
        follows: true, switches: [{ from: main.id, to: standby.id, at: now129 },
          { from: main.id, to: standby.id, at: now129, renewal: true }] };
      await boot129({ width: 390, height: 844, mobile: true, selectedThreadId: 'sess-129-existing', composerMode: 'reply' });
      assert.match(await status(), /standby.*Session/i);
      assert.ok(await evalJs("document.querySelector('#phone-auto').offsetWidth > 0"));
      assert.match(await evalJs("document.querySelector('#session-account-events summary').textContent"), /renews sooner.*→/);
      assert.match(await evalJs("document.querySelector('#session-account-events div').textContent"), /quota switch.*→/);
      assert.match(await evalJs("document.querySelector('#composer-account-btn').getAttribute('aria-label')"), /move it between turns/);
      await evalJs("document.querySelector('#phone-auto').click()");
      await sleep(100);
      assert.ok(await evalJs("document.querySelector('#phone-setup-account')?.offsetWidth > 0"));
      assert.match(await evalJs("document.querySelector('#phone-setup-account').innerText"), /standby/i);
      await evalJs("document.querySelector('#phone-setup-account').click()");
      await sleep(100);
      assert.ok(await evalJs("document.querySelector('#model-picker-accounts [data-account-continue]')?.offsetWidth > 0"),
        '#129 continue on a separate account through setup');
      await evalJs("document.querySelector('[data-account-continue]').click()");
      await sleep(100);
      assert.match(await status(), /Auto/);
      assert.ok(await evalJs("document.querySelector('#composer-input').value.includes('conversation://sess-129-existing')"));

      console.log('[PASS] Adversarial #129: unified + New Session launcher, launchpad pill-row removal, and 3-provider Model Selector (ChatGPT | Claude | Gemini -> Account pills -> Models + thinking) verified across desktop and phone');
    } finally {
      srv.mockStatePayload = prevState129;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
