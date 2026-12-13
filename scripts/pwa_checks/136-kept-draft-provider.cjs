'use strict';

// Adversarial #136: + New Session keeps a kept Claude or Antigravity draft's provider (owner 2026-12-13:
// "Build #3 ... + New Session keeps a kept Claude or Antigravity draft's provider. A kept Claude draft with text
// opens as whichever provider was used last and is sent as that.").
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const NOW = Date.now();
    const PC = { id: 'pc-136', name: 'Workstation 136' };
    const card = (prov, email, plan) => ({
      id: `${prov}:${email}`,
      provider: prov,
      label: { antigravity: 'Antigravity', claude: 'Claude Code', codex: 'Codex' }[prov],
      active: true,
      collapsed: false,
      addedAt: NOW - 86400000,
      account: { name: email.split('@')[0], email, plan, available: true, signedOut: false },
      usage: null,
      usageMessage: ''
    });
    const providerOf = (prov, email, plan) => {
      const c = card(prov, email, plan);
      return { id: prov, label: c.label, account: c.account, usage: null, usageMessage: '', accounts: [c] };
    };
    const snap136 = {
      ok: true,
      generatedAt: NOW,
      device: { ...PC, role: 'host', capabilities: ['antigravity', 'claude', 'codex'] },
      devices: [{ ...PC, online: true, local: true, capabilities: ['antigravity', 'claude', 'codex'] }],
      groups: [{ id: 'grp-136', name: 'Ops 136', collapsed: false }],
      rows: [
        {
          id: 'p136-agy',
          title: 'Antigravity Session 136',
          provider: 'antigravity',
          group: 'grp-136',
          model: 'Gemini 4 Carbon (High)',
          status: 'idle',
          dot: 'idle',
          open: true,
          at: NOW - 4000,
          updatedAt: NOW - 4000,
          deviceId: PC.id,
          deviceName: PC.name
        },
        {
          id: 'p136-claude',
          title: 'Claude Session 136',
          provider: 'claude',
          model: 'Claude Opus 5.5 (XHigh)',
          status: 'idle',
          dot: 'idle',
          open: true,
          at: NOW - 2000,
          updatedAt: NOW - 2000,
          deviceId: PC.id,
          deviceName: PC.name
        }
      ],
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: providerOf('antigravity', 'agy136@example.com', 'Google AI Pro'),
        claude: providerOf('claude', 'claude136@example.com', 'Claude Max'),
        codex: providerOf('codex', 'codex136@example.com', 'ChatGPT Plus')
      },
      antigravityModelCatalog: {
        updatedAt: NOW,
        models: [
          { modelId: 'MODEL_PLACEHOLDER_M427', label: 'Gemini 4 Carbon (High)', supportsThinking: true, quotaRemainingFraction: 0.8 },
          { modelId: 'MODEL_PLACEHOLDER_M527', label: 'Gemini 4 Hydrogen (High)', supportsThinking: true, quotaRemainingFraction: 0.8 }
        ]
      },
      codexModelCatalog: {
        updatedAt: NOW,
        models: [
          { id: 'gpt-test-136', model: 'gpt-test-136', label: 'GPT Test 136', description: 'Test', isDefault: true, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }
        ]
      }
    };
    srv.mockThreadHandler = (sp) => {
      const id = sp.get('id');
      if (id === 'p136-agy' || id === 'p136-claude') {
        return {
          id,
          provider: id === 'p136-claude' ? 'claude' : 'antigravity',
          title: id === 'p136-claude' ? 'Claude Session 136' : 'Antigravity Session 136',
          status: 'idle',
          updatedAt: NOW - 2000,
          messages: [
            { id: `${id}-u1`, role: 'user', text: 'Earlier prompt 136', createdAt: new Date(NOW - 5000).toISOString(), status: 'DONE', toolCalls: [] },
            { id: `${id}-a1`, role: 'assistant', text: 'Earlier reply 136.', createdAt: new Date(NOW - 4000).toISOString(), status: 'DONE', toolCalls: [] }
          ]
        };
      }
      return null;
    };

    const PREFS_JS = `window.__theoTestWs.getModelRecommenderApi().getPrefs()`;
    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(40);
      }
      throw new Error(`Adversarial #136 timeout: ${label}`);
    };
    const boot = async ({ width = 1440, height = 900, mobile = false, prefs = {} } = {}) => {
      srv.mockStatePayload = snap136;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(160);
      await evalJs(`((snap, prefsIn) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsIn));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(snap136)}, ${JSON.stringify({
        activeTab: mobile ? 'sessions' : 'chat',
        desktopWorkbenchBootV92: true,
        theme: 'dark',
        themeUserSet: true,
        selectedThreadId: 'p136-agy',
        openEditorTabs: ['p136-agy', 'p136-claude'],
        selectedModelByProvider: { antigravity: 'gemini-4-carbon', claude: 'claude-opus-5-5' },
        selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' },
        sidebarProvider: 'all',
        sessProvider: 'all',
        ...prefs
      })})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState() && document.getElementById('composer-input'))`, 'boot state');
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__sent136 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          const { attachments, ...plain } = cmd || {};
          window.__sent136.push(JSON.parse(JSON.stringify(plain)));
          return { ok: true, mode: 'quarantined', ...(cmd && cmd.type === 'send' && cmd.newSession ? { id: 'p136-sent', threadId: 'p136-sent', provider: cmd.provider } : {}) };
        };
        return true;
      })()`);
      await evalJs(`(() => window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true)()`);
      await waitCond(`(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'p136-claude')`, 'rows synced');
    };
    const takeSends = async () => {
      await sleep(160);
      return evalJs(`(() => {
        const list = (window.__sent136 || []).filter((c) => c && c.type === 'send');
        if (window.__sent136) window.__sent136.length = 0;
        return list;
      })()`);
    };
    const typeInBox = (text) =>
      evalJs(`((txt) => {
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = txt;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })(${JSON.stringify(text)})`);
    const submitBox = () =>
      evalJs(`(() => {
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })()`);
    const readDraftView = () =>
      evalJs(`(() => {
        const p = ${PREFS_JS};
        return {
          sel: p.selectedThreadId,
          mode: p.composerMode,
          draftProv: p.newDraftTabProv,
          lastProv: p.lastNewSessionProvider || '',
          parent: p.newSessionParentId || '',
          group: p.newSessionGroupId || '',
          closed: Boolean(p.newDraftTabClosed),
          box: document.getElementById('composer-input')?.value || '',
          model: (document.getElementById('composer-model-label')?.textContent || '').trim()
        };
      })()`);

    try {
      // 1. Parked Claude draft (with text, link and model override) stays Claude when lastNewSessionProvider is Antigravity or Codex.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p136-agy', groupId: 'grp-136' });
        window.__theoTestWs.getModelRecommenderApi().setSessionModelConfig({
          provider: 'claude',
          modelId: 'claude-sonnet-5-5',
          effort: 'medium',
          persistProviderDefault: false
        });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'Claude draft entered');
      await typeInBox('kept claude draft 136');
      await sleep(480);
      // Park the Claude draft by opening an Antigravity session; lastNewSessionProvider remains 'antigravity'.
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-agy"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-agy' && ${PREFS_JS}.composerMode === 'reply'`, 'parked Claude draft beside p136-agy');

      // Press #rail-new-session -> must reopen as Claude (never Antigravity), preserving text, parent, group and Sonnet Medium.
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'reopened kept Claude draft from #rail-new-session');
      const claudeFromRail = await readDraftView();
      assert.deepStrictEqual(
        [claudeFromRail.mode, claudeFromRail.draftProv, claudeFromRail.lastProv, claudeFromRail.parent, claudeFromRail.group, claudeFromRail.box, claudeFromRail.model],
        ['new-claude', 'claude', 'antigravity', 'p136-agy', 'grp-136', 'kept claude draft 136', 'Claude Sonnet 5.5 (Medium)'],
        `#136 #rail-new-session keeps a parked Claude draft's provider, link, text and model: ${JSON.stringify(claudeFromRail)}`
      );

      // Park again with lastNewSessionProvider set to 'codex', then reopen via #ide-editor-tabs-add (+ button) and send.
      await evalJs(`(() => {
        ${PREFS_JS}.lastNewSessionProvider = 'codex';
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-claude"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-claude'`, 'parked Claude draft beside p136-claude');
      await evalJs(`(() => { document.getElementById('ide-editor-tabs-add').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'reopened kept Claude draft from #ide-editor-tabs-add');
      const claudeFromAdd = await readDraftView();
      assert.deepStrictEqual(
        [claudeFromAdd.mode, claudeFromAdd.box, claudeFromAdd.model],
        ['new-claude', 'kept claude draft 136', 'Claude Sonnet 5.5 (Medium)'],
        `#136 #ide-editor-tabs-add keeps a parked Claude draft even when lastNewSessionProvider is codex: ${JSON.stringify(claudeFromAdd)}`
      );
      await takeSends();
      await submitBox();
      const claudeSent = await takeSends();
      assert.deepStrictEqual(
        claudeSent.map((c) => [c.provider, c.newSession, c.prompt, c.model, c.effort, c.parentId, c.group]),
        [['claude', true, 'kept claude draft 136', 'claude-sonnet-5-5', 'medium', 'p136-agy', 'grp-136']],
        `#136 kept Claude draft is sent as Claude with its model and link: ${JSON.stringify(claudeSent)}`
      );

      // 2. Parked Antigravity draft stays Antigravity when lastNewSessionProvider is Claude.
      await boot({ prefs: { lastNewSessionProvider: 'claude' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('antigravity');
        window.__theoTestWs.getModelRecommenderApi().setSessionModelConfig({
          provider: 'antigravity',
          modelId: 'gemini-4-hydrogen',
          effort: 'high',
          persistProviderDefault: false
        });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-antigravity'`, 'Antigravity draft entered');
      await typeInBox('kept agy draft 136');
      await sleep(480);
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-claude"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-claude'`, 'parked Antigravity draft beside p136-claude');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'reopened kept Antigravity draft');
      const agyReopened = await readDraftView();
      assert.deepStrictEqual(
        [agyReopened.mode, agyReopened.draftProv, agyReopened.lastProv, agyReopened.box, agyReopened.model],
        ['new-antigravity', 'antigravity', 'claude', 'kept agy draft 136', 'Gemini 4 Hydrogen (High)'],
        `#136 + New Session keeps a parked Antigravity draft's provider and model when lastNewSessionProvider is claude: ${JSON.stringify(agyReopened)}`
      );
      await takeSends();
      await submitBox();
      const agySent = await takeSends();
      assert.deepStrictEqual(
        agySent.map((c) => [c.provider, c.newSession, c.prompt]),
        [['antigravity', true, 'kept agy draft 136']],
        `#136 kept Antigravity draft is sent as Antigravity: ${JSON.stringify(agySent)}`
      );

      // 3. Open draft in new-session view (before 400ms debounce), hidden draft tab (x), and Home all keep the draft's provider;
      //    once cleared, + New Session uses lastNewSessionProvider again, and fresh Home text stays Antigravity.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude');
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'open Claude draft');
      await typeInBox('unflushed claude draft 136');
      // Click #rail-new-session immediately (before 400ms debounce) while already in new-claude.
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      const openUnflushed = await readDraftView();
      assert.deepStrictEqual(
        [openUnflushed.mode, openUnflushed.box],
        ['new-claude', 'unflushed claude draft 136'],
        `#136 + New Session on an already-open Claude draft with unflushed text keeps it Claude: ${JSON.stringify(openUnflushed)}`
      );

      // Close the new-session tab with x (hides the tab, keeps its text), then click #rail-new-session -> returns as Claude.
      await evalJs(`(() => {
        document.querySelector('#ide-editor-tabs [data-close-editor-tab="__new__"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.newDraftTabClosed === true && ${PREFS_JS}.selectedThreadId !== '__new__'`, 'new-session tab hidden via x');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'hidden Claude draft brought back');
      const fromHidden = await readDraftView();
      assert.deepStrictEqual(
        [fromHidden.mode, fromHidden.closed, fromHidden.box],
        ['new-claude', false, 'unflushed claude draft 136'],
        `#136 + New Session brings back a hidden Claude draft as Claude: ${JSON.stringify(fromHidden)}`
      );

      // Move to Home while the Claude draft still holds text -> + New Session from Home opens it as Claude.
      await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'on Home with kept Claude draft');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'Claude draft opened from Home via + New Session');
      const fromHomeKept = await readDraftView();
      assert.deepStrictEqual(
        [fromHomeKept.mode, fromHomeKept.box],
        ['new-claude', 'unflushed claude draft 136'],
        `#136 + New Session from Home keeps a kept Claude draft as Claude: ${JSON.stringify(fromHomeKept)}`
      );

      // Clear the box and immediately click #rail-new-session (before 400ms debounce) -> empty draft falls back to lastNewSessionProvider ('antigravity').
      await typeInBox('');
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-claude"]').click();
        document.getElementById('rail-new-session').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'empty draft + New Session');
      const afterClear = await readDraftView();
      assert.deepStrictEqual(
        [afterClear.mode, afterClear.box],
        ['new-antigravity', ''],
        `#136 once the kept draft is emptied, + New Session opens lastNewSessionProvider: ${JSON.stringify(afterClear)}`
      );

      // Leave an empty Claude tab for Home, type fresh text on Home (<400ms), and click #rail-new-session -> Home's fresh text stays Antigravity.
      await evalJs(`(() => {
        ${PREFS_JS}.lastNewSessionProvider = 'claude';
        window.__theoTestWs.enterNewSessionMode('claude');
        window.__theoTestWs.openHomeTab();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'Home after empty Claude tab');
      await typeInBox('fresh text started on home 136');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'Home fresh text promoted via + New Session');
      const homeFresh = await readDraftView();
      assert.deepStrictEqual(
        [homeFresh.mode, homeFresh.box],
        ['new-antigravity', 'fresh text started on home 136'],
        `#136 fresh text started on Home stays Antigravity when + New Session is pressed: ${JSON.stringify(homeFresh)}`
      );

      // 3b. Reload with a parked Claude draft in storage while lastNewSessionProvider is Antigravity -> + New Session keeps Claude.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude');
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'Claude draft before reload');
      await typeInBox('reloaded claude draft 136');
      await sleep(480);
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-agy"]').click();
        sessionStorage.setItem('__theo_test_keep_drafts', '1');
        window.__preReload136 = 1;
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-agy'`, 'parked before reload');
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`!window.__preReload136 && Boolean(window.__theoTestWs && document.getElementById('rail-new-session'))`, 'reloaded');
      await evalJs(`(() => { sessionStorage.removeItem('__theo_test_keep_drafts'); document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'reopened Claude draft after reload');
      const afterReload = await readDraftView();
      assert.deepStrictEqual(
        [afterReload.mode, afterReload.box],
        ['new-claude', 'reloaded claude draft 136'],
        `#136 + New Session after reload keeps a parked Claude draft as Claude: ${JSON.stringify(afterReload)}`
      );

      // 4. Phone (390x844): #btn-sess-new-session on the Sessions tab reopens a kept Claude draft as Claude and sends as Claude.
      await boot({
        width: 390,
        height: 844,
        mobile: true,
        prefs: { activeTab: 'chat', selectedThreadId: 'p136-agy', lastNewSessionProvider: 'antigravity' }
      });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude');
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'phone Claude draft');
      await typeInBox('phone claude draft 136');
      await sleep(480);
      // Open an Antigravity session so the Claude draft is parked, then switch to the phone Sessions tab and tap + New Session.
      await evalJs(`(() => {
        document.querySelector('.dock-btn[data-tab="sessions"]').click();
        return true;
      })()`);
      await waitCond(`document.querySelector('#sessions-full-list [data-session-id="p136-agy"]') !== null`, 'phone sessions list');
      await evalJs(`(() => {
        document.querySelector('#sessions-full-list [data-session-id="p136-agy"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-agy' && ${PREFS_JS}.composerMode === 'reply'`, 'phone p136-agy opened');
      await evalJs(`(() => { document.querySelector('.dock-btn[data-tab="sessions"]').click(); return true; })()`);
      await waitCond(`(() => { const b = document.getElementById('btn-sess-new-session'); return Boolean(b && !b.hidden && b.offsetParent !== null); })()`, 'phone + New Session button visible');
      await evalJs(`(() => { document.getElementById('btn-sess-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'phone reopened kept Claude draft');
      const phoneDraft = await evalJs(`(() => {
        const p = ${PREFS_JS};
        return {
          mode: p.composerMode,
          box: document.getElementById('composer-input')?.value || '',
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      })()`);
      assert.deepStrictEqual(
        [phoneDraft.mode, phoneDraft.box, phoneDraft.overflowX],
        ['new-claude', 'phone claude draft 136', 0],
        `#136 phone #btn-sess-new-session reopens a kept Claude draft as Claude with 0px overflow: ${JSON.stringify(phoneDraft)}`
      );
      await takeSends();
      await submitBox();
      const phoneSent = await takeSends();
      assert.deepStrictEqual(
        phoneSent.map((c) => [c.provider, c.newSession, c.prompt]),
        [['claude', true, 'phone claude draft 136']],
        `#136 phone kept Claude draft sends as Claude: ${JSON.stringify(phoneSent)}`
      );

      console.log(
        "[PASS] Adversarial #136: + New Session keeps a kept Claude or Antigravity draft's provider, model, link and text across parked tabs, open drafts, hidden tabs, Home and phone, and sends as that provider"
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        try { sessionStorage.removeItem('__theo_test_keep_drafts'); } catch {}
        delete window.__THEO_TEST_QUARANTINE_RES;
        delete window.__sent136;
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
