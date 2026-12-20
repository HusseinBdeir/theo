'use strict';

// Adversarial #136: + New Session keeps a kept Claude or Antigravity draft's provider and workspace scope
// (owners 2026-12-13/14: Build #3 + Build #1 "Keep a kept draft's workspace scope (`Scope: <repo>`) when + New Session
// reopens it" + Split View unfocused `__new__` pane check).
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
      workspaces: [
        { id: 'theo', name: 'theo', path: 'C:/Users/hbdei/bhfirms/theo', group: 'THEO', branch: 'main', dirtyCount: 1 },
        { id: 'isabi-app', name: 'isabi-app', path: 'C:/Users/hbdei/bhfirms/isabi-app', group: 'ISABI', branch: 'main', dirtyCount: 0 }
      ],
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
    const captureSends = () => evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__sent136 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          const { attachments, ...plain } = cmd || {};
          window.__sent136.push(JSON.parse(JSON.stringify(plain)));
          return { ok: true, mode: 'quarantined', ...(cmd && cmd.type === 'send' && cmd.newSession ? { id: 'p136-sent', threadId: 'p136-sent', provider: cmd.provider } : {}) };
        };
        return true;
      })()`);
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
      await captureSends();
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
        const saved = (JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}')?.items || {}).__new__ || null;
        return {
          sel: p.selectedThreadId,
          mode: p.composerMode,
          draftProv: p.newDraftTabProv,
          lastProv: p.lastNewSessionProvider || '',
          parent: p.newSessionParentId || '',
          group: p.newSessionGroupId || '',
          repo: p.composerRepoPrefix || '',
          savedRepo: saved?.repoPrefix || '',
          folderPill: (document.getElementById('chat-folder-pill')?.textContent || '').trim(),
          repoSel: document.getElementById('composer-repo-select')?.value || '',
          splitOpen: Boolean(p.splitViewOpen),
          splitLeft: p.splitLeftThreadId || '',
          splitRight: p.splitRightThreadId || '',
          splitFocus: p.splitFocusedPane || '',
          closed: Boolean(p.newDraftTabClosed),
          box: document.getElementById('composer-input')?.value || '',
          model: (document.getElementById('composer-model-label')?.textContent || '').trim()
        };
      })()`);

    try {
      // 1. Parked Claude draft (with text, link, model override and repoPrefix) keeps Claude and Scope: theo when
      //    lastNewSessionProvider is Antigravity or Codex and reply mode changed composerRepoPrefix.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p136-agy', groupId: 'grp-136', repoPrefix: 'theo' });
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
      // Park the Claude draft by opening an Antigravity session and change reply scope to isabi-app.
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-agy"]').click();
        ${PREFS_JS}.composerRepoPrefix = 'isabi-app';
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-agy' && ${PREFS_JS}.composerMode === 'reply'`, 'parked Claude draft beside p136-agy');

      // New Session leaves the linked draft behind. Only the parent action resumes it.
      const resumeLinked = () => evalJs(`(() => {
        document.querySelector('[data-sess-act="new-linked"][data-id="p136-agy"]').click();
        return true;
      })()`);
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'standalone session from #rail-new-session');
      const root = await readDraftView();
      assert.deepStrictEqual([root.mode, root.parent, root.group, root.repo, root.box],
        ['new-antigravity', '', '', '', ''], `#136 no linked Claude state on New Session: ${JSON.stringify(root)}`);
      await evalJs(`sessionStorage.setItem('__theo_test_keep_drafts', '1'); window.__prePark136 = 1`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`!window.__prePark136 && Boolean(document.querySelector('[data-sess-act="new-linked"][data-id="p136-agy"]'))`, 'saved linked draft after reload');
      await evalJs(`sessionStorage.removeItem('__theo_test_keep_drafts')`);
      await captureSends();
      await resumeLinked();
      const claudeFromRail = await readDraftView();
      assert.deepStrictEqual(
        [
          claudeFromRail.mode,
          claudeFromRail.draftProv,
          claudeFromRail.lastProv,
          claudeFromRail.parent,
          claudeFromRail.group,
          claudeFromRail.repo,
          claudeFromRail.savedRepo,
          claudeFromRail.folderPill,
          claudeFromRail.repoSel,
          claudeFromRail.box,
          claudeFromRail.model
        ],
        ['new-claude', 'claude', 'antigravity', 'p136-agy', 'grp-136', 'theo', 'theo', 'Scope: theo', 'theo', 'kept claude draft 136', 'Claude Sonnet 5.5 (Medium)'],
        `#136 New linked session restores a parked Claude draft's provider, link, workspace scope, text and model: ${JSON.stringify(claudeFromRail)}`
      );

      // Park again with lastNewSessionProvider set to 'codex' and empty composerRepoPrefix, then reopen via + and send.
      await evalJs(`(() => {
        ${PREFS_JS}.lastNewSessionProvider = 'codex';
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-claude"]').click();
        ${PREFS_JS}.composerRepoPrefix = '';
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-claude'`, 'parked Claude draft beside p136-claude');
      await evalJs(`(() => { document.getElementById('ide-editor-tabs-add').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'standalone session from #ide-editor-tabs-add');
      const codex = await readDraftView();
      assert.deepStrictEqual([codex.mode, codex.parent, codex.repo, codex.box],
        ['new-codex', '', '', ''], `#136 tab plus starts standalone Codex: ${JSON.stringify(codex)}`);
      await resumeLinked();
      const claudeFromAdd = await readDraftView();
      assert.deepStrictEqual(
        [claudeFromAdd.mode, claudeFromAdd.repo, claudeFromAdd.folderPill, claudeFromAdd.box, claudeFromAdd.model],
        ['new-claude', 'theo', 'Scope: theo', 'kept claude draft 136', 'Claude Sonnet 5.5 (Medium)'],
        `#136 New linked session restores a parked Claude draft and scope even when lastNewSessionProvider is codex: ${JSON.stringify(claudeFromAdd)}`
      );
      await takeSends();
      await submitBox();
      const claudeSent = await takeSends();
      assert.deepStrictEqual(
        claudeSent.map((c) => [c.provider, c.newSession, c.prompt, c.model, c.effort, c.parentId, c.group, c.workspace]),
        [['claude', true, 'kept claude draft 136', 'claude-sonnet-5-5', 'medium', 'p136-agy', 'grp-136', 'theo']],
        `#136 kept Claude draft is sent as Claude with its model, link and workspace: ${JSON.stringify(claudeSent)}`
      );

      // After send cleared __new__, + New Session opens an empty unscoped session even if reply mode held a repo.
      await evalJs(`(() => { ${PREFS_JS}.composerRepoPrefix = 'isabi-app'; document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'empty new session after send');
      const afterSendNew = await readDraftView();
      assert.deepStrictEqual(
        [afterSendNew.repo, afterSendNew.savedRepo, afterSendNew.folderPill, afterSendNew.box],
        ['', '', 'Workspace', ''],
        `#136 empty new session after send stays unscoped: ${JSON.stringify(afterSendNew)}`
      );

      // 2. Parked Antigravity draft scoped via #composer-repo-select keeps Antigravity and Scope: theo when lastNewSessionProvider is Claude.
      await boot({ prefs: { lastNewSessionProvider: 'claude', composerRepoPrefix: '' } });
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
        const sel = document.getElementById('composer-repo-select');
        sel.value = 'theo';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      const afterSelectAgy = await readDraftView();
      assert.deepStrictEqual(
        [afterSelectAgy.repo, afterSelectAgy.savedRepo, afterSelectAgy.folderPill],
        ['theo', 'theo', 'Scope: theo'],
        `#136 #composer-repo-select immediately syncs saved repoPrefix on an existing draft: ${JSON.stringify(afterSelectAgy)}`
      );
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-claude"]').click();
        ${PREFS_JS}.composerRepoPrefix = '';
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-claude'`, 'parked Antigravity draft beside p136-claude');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'reopened kept Antigravity draft');
      const agyReopened = await readDraftView();
      assert.deepStrictEqual(
        [agyReopened.mode, agyReopened.draftProv, agyReopened.lastProv, agyReopened.repo, agyReopened.folderPill, agyReopened.box, agyReopened.model],
        ['new-antigravity', 'antigravity', 'claude', 'theo', 'Scope: theo', 'kept agy draft 136', 'Gemini 4 Hydrogen (High)'],
        `#136 + New Session keeps a parked Antigravity draft's provider, workspace scope and model when lastNewSessionProvider is claude: ${JSON.stringify(agyReopened)}`
      );
      await takeSends();
      await submitBox();
      const agySent = await takeSends();
      assert.deepStrictEqual(
        agySent.map((c) => [c.provider, c.newSession, c.prompt, c.workspace]),
        [['antigravity', true, 'kept agy draft 136', 'theo']],
        `#136 kept Antigravity draft is sent as Antigravity with workspace scope: ${JSON.stringify(agySent)}`
      );

      // 3. @repo mention pick, open draft (<400ms), hidden draft tab (x), and Home keep provider and Scope: theo;
      //    once cleared (or empty), + New Session opens unscoped again, and fresh Home text stays Antigravity & unscoped.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude');
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'open Claude draft');
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        const txt = 'unflushed claude draft 136 @theo';
        inp.focus();
        inp.value = txt;
        inp.setSelectionRange(txt.length, txt.length);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(
        `!document.getElementById('composer-slash-popover')?.hidden && [...document.querySelectorAll('#composer-slash-popover [data-slash-pick]')].some((b) => b.querySelector('.slash-pop-lbl')?.textContent?.trim() === '@theo')`,
        '@theo mention item rendered'
      );
      await evalJs(`(() => {
        const btn = [...document.querySelectorAll('#composer-slash-popover [data-slash-pick]')].find(
          (b) => b.querySelector('.slash-pop-lbl')?.textContent?.trim() === '@theo'
        );
        btn.click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerRepoPrefix === 'theo'`, '@theo applied repoPrefix');
      // Click #rail-new-session immediately (before 400ms debounce) while already in new-claude.
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      const openUnflushed = await readDraftView();
      assert.deepStrictEqual(
        [openUnflushed.mode, openUnflushed.repo, openUnflushed.savedRepo, openUnflushed.folderPill, openUnflushed.box.trim()],
        ['new-claude', 'theo', 'theo', 'Scope: theo', 'unflushed claude draft 136'],
        `#136 + New Session on an already-open Claude draft with @repo and unflushed text keeps Claude and Scope: theo: ${JSON.stringify(openUnflushed)}`
      );

      // Close the new-session tab with x (hides the tab, keeps its text and scope), then click #rail-new-session -> returns as Claude with Scope: theo.
      await evalJs(`(() => {
        document.querySelector('#ide-editor-tabs [data-close-editor-tab="__new__"]').click();
        ${PREFS_JS}.composerRepoPrefix = 'isabi-app';
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.newDraftTabClosed === true && ${PREFS_JS}.selectedThreadId !== '__new__'`, 'new-session tab hidden via x');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'hidden Claude draft brought back');
      const fromHidden = await readDraftView();
      assert.deepStrictEqual(
        [fromHidden.mode, fromHidden.closed, fromHidden.repo, fromHidden.folderPill, fromHidden.box.trim()],
        ['new-claude', false, 'theo', 'Scope: theo', 'unflushed claude draft 136'],
        `#136 + New Session brings back a hidden Claude draft with Scope: theo: ${JSON.stringify(fromHidden)}`
      );

      // Move to Home while the scoped Claude draft still holds text -> + New Session from Home opens it as Claude with Scope: theo.
      await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'on Home with kept Claude draft');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'Claude draft opened from Home via + New Session');
      const fromHomeKept = await readDraftView();
      assert.deepStrictEqual(
        [fromHomeKept.mode, fromHomeKept.repo, fromHomeKept.folderPill, fromHomeKept.box.trim()],
        ['new-claude', 'theo', 'Scope: theo', 'unflushed claude draft 136'],
        `#136 + New Session from Home keeps a kept Claude draft and Scope: theo: ${JSON.stringify(fromHomeKept)}`
      );

      // Clear text + attachment refs and immediately click #rail-new-session (before 400ms debounce) -> empty draft falls back to lastNewSessionProvider ('antigravity') and clears scope.
      await evalJs(`(() => {
        document.querySelectorAll('#composer-attachments [data-remove-attach]').forEach((b) => b.click());
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-claude"]').click();
        document.getElementById('rail-new-session').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'empty draft + New Session');
      const afterClear = await readDraftView();
      assert.deepStrictEqual(
        [afterClear.mode, afterClear.repo, afterClear.savedRepo, afterClear.folderPill, afterClear.box],
        ['new-antigravity', '', '', 'Workspace', ''],
        `#136 once the kept draft is emptied, + New Session opens lastNewSessionProvider unscoped: ${JSON.stringify(afterClear)}`
      );

      // Leave an empty scoped Claude tab for Home, type fresh text on Home (<400ms), and click #rail-new-session -> Home's fresh text stays Antigravity & unscoped.
      await typeInBox('');
      await evalJs(`(() => {
        ${PREFS_JS}.lastNewSessionProvider = 'claude';
        window.__theoTestWs.enterNewSessionMode('claude', { repoPrefix: 'theo' });
        window.__theoTestWs.openHomeTab();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'Home after empty scoped Claude tab');
      await typeInBox('fresh text started on home 136');
      // Group "+" launcher (<400ms after Home typing) must also flush Home text first and never inherit the abandoned scope.
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree [data-group-act="new-in-group"][data-group-id="grp-136"]')?.click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'Home fresh text promoted via group +');
      const homeFreshGroup = await readDraftView();
      assert.deepStrictEqual(
        [homeFreshGroup.mode, homeFreshGroup.repo, homeFreshGroup.savedRepo, homeFreshGroup.folderPill, homeFreshGroup.box],
        ['new-antigravity', '', '', 'Workspace', 'fresh text started on home 136'],
        `#136 fresh text started on Home stays Antigravity and unscoped when group + opens within 400ms: ${JSON.stringify(homeFreshGroup)}`
      );
      await typeInBox('');
      await evalJs(`(() => {
        ${PREFS_JS}.lastNewSessionProvider = 'claude';
        window.__theoTestWs.enterNewSessionMode('claude', { repoPrefix: 'theo' });
        window.__theoTestWs.openHomeTab();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'Home after empty scoped Claude tab (2)');
      await typeInBox('fresh text started on home 136');
      await evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'Home fresh text promoted via + New Session');
      const homeFresh = await readDraftView();
      assert.deepStrictEqual(
        [homeFresh.mode, homeFresh.repo, homeFresh.savedRepo, homeFresh.folderPill, homeFresh.box],
        ['new-antigravity', '', '', 'Workspace', 'fresh text started on home 136'],
        `#136 fresh text started on Home stays Antigravity and unscoped after an abandoned scoped draft: ${JSON.stringify(homeFresh)}`
      );

      // A kept Antigravity draft with Scope: theo sitting on Home redirects Send to new-antigravity with Scope: theo instead of sending unscoped;
      // clearing the box on Home and letting the save run drops the kept draft's scope so fresh text on Home sends unscoped.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('antigravity', { repoPrefix: 'theo' });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-antigravity'`, 'scoped agy draft before Home');
      await typeInBox('kept scoped agy on home 136');
      await sleep(480);
      await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'on Home with kept scoped agy draft');
      await takeSends();
      await submitBox();
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'Home Send opened kept scoped agy draft');
      const sentFromHomeRedirect = await takeSends();
      assert.strictEqual(sentFromHomeRedirect.length, 0, `#136 Home Send must open the scoped draft for confirmation first: ${JSON.stringify(sentFromHomeRedirect)}`);
      const homeScopedReopened = await readDraftView();
      assert.deepStrictEqual(
        [homeScopedReopened.mode, homeScopedReopened.repo, homeScopedReopened.folderPill, homeScopedReopened.box],
        ['new-antigravity', 'theo', 'Scope: theo', 'kept scoped agy on home 136'],
        `#136 Home Send reopens kept scoped Antigravity draft with Scope: theo: ${JSON.stringify(homeScopedReopened)}`
      );
      await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__home__'`, 'back on Home to clear kept scoped draft');
      await typeInBox('');
      await sleep(480);
      const afterClearOnHome = await readDraftView();
      assert.deepStrictEqual(
        [afterClearOnHome.repo, afterClearOnHome.folderPill],
        ['', 'Workspace'],
        `#136 clearing kept scoped draft on Home drops its scope: ${JSON.stringify(afterClearOnHome)}`
      );
      await typeInBox('fresh after clear on home 136');
      await sleep(480);
      await takeSends();
      await submitBox();
      const sentFreshHome = await takeSends();
      assert.deepStrictEqual(
        sentFreshHome.map((c) => [c.provider, c.newSession, c.prompt, c.workspace]),
        [['antigravity', true, 'fresh after clear on home 136', undefined]],
        `#136 fresh text typed on Home after clearing a kept scoped draft sends unscoped: ${JSON.stringify(sentFreshHome)}`
      );

      // 3b. Reload with a parked scoped Claude draft in storage while lastNewSessionProvider is Antigravity and prefs.composerRepoPrefix cleared -> + New Session keeps Claude and Scope: theo.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude', { repoPrefix: 'theo' });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'Claude draft before reload');
      await typeInBox('reloaded claude draft 136');
      await sleep(480);
      await evalJs(`(() => {
        document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p136-agy"]').click();
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        p.composerRepoPrefix = '';
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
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
        [afterReload.mode, afterReload.repo, afterReload.savedRepo, afterReload.folderPill, afterReload.box],
        ['new-claude', 'theo', 'theo', 'Scope: theo', 'reloaded claude draft 136'],
        `#136 + New Session after reload keeps a parked Claude draft as Claude with Scope: theo: ${JSON.stringify(afterReload)}`
      );

      // 3b-legacy: Pre-upgrade stored draft (no repoPrefix key on items.__new__) keeps prefs.composerRepoPrefix
      // across SW reload when reopening via the parked tab OR + New Session.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        localStorage.setItem('theo_composer_drafts_v1', JSON.stringify({
          v: 1,
          items: { __new__: { text: 'legacy 136', refs: [], at: Date.now() } }
        }));
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        p.composerRepoPrefix = 'theo';
        p.newDraftTabProv = 'claude';
        p.newDraftTabClosed = false;
        p.selectedThreadId = 'p136-agy';
        p.openEditorTabs = ['p136-agy', 'p136-claude'];
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
        sessionStorage.setItem('__theo_test_keep_drafts', '1');
        window.__preLegacy136 = 1;
        return true;
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`!window.__preLegacy136 && Boolean(window.__theoTestWs && document.querySelector('#ide-editor-tabs [data-editor-tab-id="__new__"]'))`, 'reloaded with legacy draft');
      await evalJs(`(() => {
        sessionStorage.removeItem('__theo_test_keep_drafts');
        document.querySelector('#ide-editor-tabs [data-editor-tab-id="__new__"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'reopened legacy draft via parked tab');
      const legacyParked = await readDraftView();
      assert.deepStrictEqual(
        [legacyParked.mode, legacyParked.repo, legacyParked.folderPill, legacyParked.box],
        ['new-claude', 'theo', 'Scope: theo', 'legacy 136'],
        `#136 legacy pre-upgrade draft reopened from parked tab keeps Scope: theo: ${JSON.stringify(legacyParked)}`
      );

      // 3c. Split View with __new__ in the unfocused pane: direct tab/pane focus and explicit linked resume keep
      //     provider, model, link, text and Scope: theo.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p136-agy', groupId: 'grp-136', repoPrefix: 'theo' });
        window.__theoTestWs.getModelRecommenderApi().setSessionModelConfig({
          provider: 'claude',
          modelId: 'claude-sonnet-5-5',
          effort: 'medium',
          persistProviderDefault: false
        });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'Claude draft entered for Split View');
      await typeInBox('split claude draft 136');
      await sleep(480);
      await evalJs(`(() => {
        const tab = document.querySelector('#ide-editor-tabs [data-editor-tab-id="p136-agy"]');
        tab.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true }));
        return true;
      })()`);
      await waitCond(
        `${PREFS_JS}.splitViewOpen === true && ${PREFS_JS}.splitLeftThreadId === '__new__' && ${PREFS_JS}.splitRightThreadId === 'p136-agy' && ${PREFS_JS}.selectedThreadId === 'p136-agy'`,
        'Split View active with unfocused __new__ left pane'
      );
      const splitHeadLeft = await evalJs(`(document.querySelector('#split-pane-head-left .split-pane-title')?.textContent || '').trim()`);
      assert.strictEqual(
        splitHeadLeft,
        'New Claude Code Session',
        `#136 unfocused Split View __new__ pane renders Claude title: ${splitHeadLeft}`
      );
      await evalJs(`(() => {
        ${PREFS_JS}.lastNewSessionProvider = 'antigravity';
        ${PREFS_JS}.composerRepoPrefix = 'isabi-app';
        document.getElementById('rail-new-session').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__' && ${PREFS_JS}.splitFocusedPane === 'left'`, 'focused __new__ split pane from #rail-new-session');
      const splitRoot = await readDraftView();
      assert.deepStrictEqual([splitRoot.mode, splitRoot.parent, splitRoot.repo, splitRoot.box],
        ['new-antigravity', '', '', ''], `#136 fresh split session: ${JSON.stringify(splitRoot)}`);
      await resumeLinked();
      const splitFromRail = await readDraftView();
      assert.deepStrictEqual(
        [
          splitFromRail.splitOpen,
          splitFromRail.splitLeft,
          splitFromRail.splitRight,
          splitFromRail.splitFocus,
          splitFromRail.mode,
          splitFromRail.model,
          splitFromRail.parent,
          splitFromRail.group,
          splitFromRail.repo,
          splitFromRail.folderPill,
          splitFromRail.box
        ],
        [true, '__new__', 'p136-agy', 'left', 'new-claude', 'Claude Sonnet 5.5 (Medium)', 'p136-agy', 'grp-136', 'theo', 'Scope: theo', 'split claude draft 136'],
        `#136 New linked session restores Split View __new__ pane with Claude, model, link and Scope: theo: ${JSON.stringify(splitFromRail)}`
      );
      // Focus p136-agy pane again, clear composerRepoPrefix, then focus __new__ directly via its editor tab.
      await evalJs(`(() => {
        document.querySelector('#ide-editor-tabs [data-editor-tab-id="p136-agy"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-agy' && ${PREFS_JS}.splitFocusedPane === 'right'`, 'focused right split pane');
      await evalJs(`(() => {
        ${PREFS_JS}.composerRepoPrefix = 'isabi-app';
        document.querySelector('#ide-editor-tabs [data-editor-tab-id="__new__"]').click();
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__' && ${PREFS_JS}.splitFocusedPane === 'left'`, 'focused left __new__ split pane via tab');
      const splitDirectFocus = await readDraftView();
      assert.deepStrictEqual(
        [splitDirectFocus.mode, splitDirectFocus.repo, splitDirectFocus.folderPill, splitDirectFocus.box],
        ['new-claude', 'theo', 'Scope: theo', 'split claude draft 136'],
        `#136 direct Split View pane focus restores Scope: theo: ${JSON.stringify(splitDirectFocus)}`
      );

      // 4. Phone (390x844): #btn-sess-new-session on the Sessions tab reopens a kept scoped Claude draft as Claude with Scope: theo and sends it.
      await boot({
        width: 390,
        height: 844,
        mobile: true,
        prefs: { activeTab: 'chat', selectedThreadId: 'p136-agy', lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' }
      });
      await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('claude', { repoPrefix: 'theo' });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'phone Claude draft');
      await typeInBox('phone claude draft 136');
      await sleep(480);
      const backToSessions = async () => {
        await waitCond(`document.querySelector('#view-chat [data-phone-back]')?.offsetWidth > 0`, 'visible chat Back');
        await evalJs(`document.querySelector('#view-chat [data-phone-back]').click()`);
        await waitCond(`document.getElementById('btn-sess-new-session').offsetWidth > 0`, 'visible New in Sessions');
      };
      const sendOnPhone = async () => {
        await waitCond(`document.getElementById('composer-send-btn').offsetWidth > 0`, 'visible Send');
        await evalJs(`document.getElementById('composer-send-btn').click()`);
      };
      // Park the draft, visit an Antigravity session, then reopen with New.
      await backToSessions();
      await waitCond(`document.querySelector('#sessions-full-list [data-session-id="p136-agy"]')?.offsetWidth > 0`, 'phone sessions list');
      await evalJs(`(() => {
        document.querySelector('#sessions-full-list [data-session-id="p136-agy"]').click();
        ${PREFS_JS}.composerRepoPrefix = '';
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'p136-agy' && ${PREFS_JS}.composerMode === 'reply'`, 'phone p136-agy opened');
      await backToSessions();
      await waitCond(`(() => { const b = document.getElementById('btn-sess-new-session'); return Boolean(b && !b.hidden && b.offsetParent !== null); })()`, 'phone + New Session button visible');
      await evalJs(`(() => { document.getElementById('btn-sess-new-session').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === '__new__'`, 'phone reopened kept Claude draft');
      await waitCond(`document.getElementById('phone-auto').offsetWidth > 0 && /theo/i.test(document.getElementById('phone-auto').innerText)`, 'restored workspace on setup button');
      const phoneDraft = await evalJs(`(() => {
        const p = ${PREFS_JS};
        return {
          mode: p.composerMode,
          repo: p.composerRepoPrefix || '',
          folderPill: (document.getElementById('chat-folder-pill')?.textContent || '').trim(),
          box: document.getElementById('composer-input')?.value || '',
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      })()`);
      assert.deepStrictEqual(
        [phoneDraft.mode, phoneDraft.repo, phoneDraft.folderPill, phoneDraft.box, phoneDraft.overflowX],
        ['new-claude', 'theo', 'Scope: theo', 'phone claude draft 136', 0],
        `#136 phone #btn-sess-new-session reopens a kept Claude draft with Scope: theo and 0px overflow: ${JSON.stringify(phoneDraft)}`
      );
      await takeSends();
      await sendOnPhone();
      const phoneSent = await takeSends();
      assert.deepStrictEqual(
        phoneSent.map((c) => [c.provider, c.newSession, c.prompt, c.workspace]),
        [['claude', true, 'phone claude draft 136', 'theo']],
        `#136 phone kept Claude draft sends as Claude with workspace scope: ${JSON.stringify(phoneSent)}`
      );

      // Phone, while a linked draft is still open and before its debounced save.
      await boot({ width: 390, height: 844, mobile: true, prefs: { activeTab: 'chat', lastNewSessionProvider: 'codex' } });
      await evalJs(`window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p136-agy', repoPrefix: 'theo' })`);
      await typeInBox('unsent linked text');
      await backToSessions();
      await evalJs(`document.getElementById('btn-sess-new-session').click()`);
      const phoneRoot = await readDraftView();
      assert.deepStrictEqual([phoneRoot.mode, phoneRoot.parent, phoneRoot.repo, phoneRoot.box],
        ['new-codex', '', '', ''], `#136 phone standalone: ${JSON.stringify(phoneRoot)}`);
      await typeInBox('independent request');
      await takeSends();
      await sendOnPhone();
      const independent = await takeSends();
      assert.deepStrictEqual(independent.map(c => [c.provider, c.newSession, c.prompt, c.parentId || '', c.workspace || '']),
        [['codex', true, 'independent request', '', '']], `#136 standalone send: ${JSON.stringify(independent)}`);

      // Older builds remembered the linked provider as the standalone default.
      await boot({ prefs: { lastNewSessionProvider: 'claude' } });
      await evalJs(`window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p136-agy' })`);
      await evalJs(`document.getElementById('rail-new-session').click()`);
      const empty = await readDraftView();
      assert.deepStrictEqual([empty.mode, empty.parent, empty.box], ['new-antigravity', '', ''],
        `#136 empty linked composer returns to the source provider: ${JSON.stringify(empty)}`);

      // 5. Failed-send rollback on a scoped new-session draft restores composerRepoPrefix and savedRepo.
      await boot({ prefs: { lastNewSessionProvider: 'antigravity', composerRepoPrefix: '' } });
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: false, noRetry: true, error: 'Simulated send failure 136' });
        window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p136-agy', groupId: 'grp-136', repoPrefix: 'theo' });
        return true;
      })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, 'Claude draft before failed send');
      await typeInBox('rollback scoped draft 136');
      await submitBox();
      await waitCond(`(document.getElementById('composer-input')?.value || '').includes('rollback scoped draft 136') && ${PREFS_JS}.selectedThreadId === '__new__'`, 'failed send rolled back');
      const afterFail = await readDraftView();
      assert.deepStrictEqual(
        [afterFail.mode, afterFail.parent, afterFail.group, afterFail.repo, afterFail.savedRepo, afterFail.folderPill, afterFail.box],
        ['new-claude', 'p136-agy', 'grp-136', 'theo', 'theo', 'Scope: theo', 'rollback scoped draft 136'],
        `#136 failed-send rollback keeps Scope: theo in prefs and stored draft: ${JSON.stringify(afterFail)}`
      );

      console.log(
        "[PASS] Adversarial #136: New Session separates linked drafts from standalone sends and preserves draft provider, model, text and scope across tabs, Split View, Home and phone"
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
