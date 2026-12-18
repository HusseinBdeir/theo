'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #124: Codex sessions are started and steered from THEO (owner 2026-12-13, Codex plan Phase 5: "Start
// and steer Codex sessions (`+ Codex`, send, streaming, stop, model picker, approval cards)").
//   (a) a Codex draft starts only where a session can: + New Session, then the Model Selector's ChatGPT tab (owner
//       2026-12-13: one New Session button, the provider chosen in the selector), with a signed-in Codex account and
//       a PC that says it runs Codex (`device.capabilities`); otherwise the tab shows the accounts and why, and the
//       draft stays as it was; the tabs fit the desktop selector and a 390 px phone;
//   (b) a new Codex session: the ChatGPT tab lit, the Codex account, Codex's own model list in the picker (never
//       Antigravity's), and a message that goes out as Codex with the model and effort picked;
//   (c) its run streams as a Codex session that takes messages (the row, the live reply, Steer, Stop), and its next
//       message, Steer and Stop go out naming Codex;
//   (d) what Codex asks before it acts is a card answered under its own request id, as Codex;
//   (e) a Codex session THEO cannot send to (its PC says read-only, or says nothing: an older build) still opens
//       read-only with the PC's reason, and no message, steer, stop or answer for it leaves the phone;
//   (f) the command door's table is the PC's own (theo-hub remote.js), row for row;
//   (g) a Codex draft stays Codex's: shown and sent as Codex from Home, kept (tab and text, nothing sent as any
//       provider) when its PC goes away, kept or dropped at boot by the saved copy of the PCs; `+ Codex` counts only
//       connected PCs and the PC chosen for new sessions, and a new session goes to a connected PC that runs Codex;
//   (h) No and Deny on a Codex card, the Inbox card (choices only), a model pick and Queue Next all name Codex;
//   (i) a session is read-only again by its PC's word after a run, a running session THEO cannot reach has no
//       Stop, and words from the PC (a model's name, a read-only reason) are shown as words.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep, repoRoot }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const NOW = Date.now();
    const PC = { id: 'pc-124', name: 'Workstation 124' };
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
    const row = (id, provider, title, extra = {}) => ({
      id,
      title,
      provider,
      folder: 'ledger-demo',
      model: provider === 'codex' ? 'gpt-test-large' : 'Model',
      status: 'idle',
      dot: 'idle',
      at: NOW - 1000,
      updatedAt: NOW - 1000,
      deviceId: PC.id,
      deviceName: PC.name,
      ...extra
    });
    const CODEX_CATALOG = {
      updatedAt: NOW,
      models: [
        { id: 'gpt-test-large', model: 'gpt-test-large', label: 'GPT Test Large', description: 'The big one', isDefault: true, efforts: ['low', 'medium', 'high', 'ultra'], defaultEffort: 'medium' },
        { id: 'gpt-test-small', model: 'gpt-test-small', label: 'GPT Test Small', description: 'The quick one', isDefault: false, efforts: ['low'], defaultEffort: 'low' }
      ]
    };
    const CARD_ID = 'codexreq-abc124-0';
    const approvalCard = {
      id: CARD_ID,
      approvalId: CARD_ID,
      provider: 'codex',
      sessionId: 'p124-codex-run',
      title: 'A Codex session THEO runs',
      toolName: 'Command',
      detail: 'Allow this command? echo fake-ran',
      codePreview: 'echo fake-ran',
      description: 'In C:\\work\\ledger-demo',
      isToolPermission: true,
      writeInPlaceholder: '',
      isMultiSelect: false,
      options: ['Yes', 'Yes, and do not ask again for echo fake-ran', 'No'],
      questions: [
        {
          question: 'Allow this command?',
          header: 'Command',
          codePreview: 'echo fake-ran',
          description: 'In C:\\work\\ledger-demo',
          isToolPermission: true,
          choicesOnly: true,
          writeInPlaceholder: '',
          isMultiSelect: false,
          options: [
            { id: 'allow', text: 'Yes', description: 'This once', isRecommended: true },
            { id: 'allow_always', text: 'Yes, and do not ask again for echo fake-ran', description: 'Codex keeps this rule for this account on this PC', isRecommended: false },
            { id: 'deny', text: 'No', description: 'Codex does not do this', isRecommended: false }
          ]
        }
      ],
      inputs: {},
      suggestions: [],
      kind: 'question',
      createdAt: NOW - 500
    };
    const stateWith = ({ codexAccount = true, codexPc = true, approvals = [] } = {}) => ({
      ok: true,
      groups: [],
      device: { ...PC, capabilities: codexPc ? ['antigravity', 'claude', 'codex'] : ['antigravity', 'claude'] },
      devices: [{ ...PC, online: true, local: true, capabilities: codexPc ? ['antigravity', 'claude', 'codex'] : ['antigravity', 'claude'] }],
      rows: [
        row('p124-claude', 'claude', 'A Claude session 124'),
        row('p124-codex-run', 'codex', 'A Codex session THEO runs', { readOnly: false }),
        row('p124-codex-own', 'codex', 'A Codex session from a terminal', { readOnly: true }),
        row('p124-codex-old', 'codex', 'A Codex session of an older PC'),
        row('p124-codex-other', 'codex', 'A Codex session on the other account', {
          readOnly: false,
          accountMark: { accountId: 'codex:second124@example.com', label: 'Personal', email: 'second124@example.com', exact: true }
        })
      ],
      approvals,
      topSessions: [],
      providers: {
        antigravity: providerOf('antigravity', 'agy124@example.com', 'Google AI Pro'),
        claude: providerOf('claude', 'claude124@example.com', 'Claude Max'),
        ...(codexAccount ? { codex: providerOf('codex', 'codex124@example.com', 'ChatGPT Plus') } : {})
      },
      codexModelCatalog: CODEX_CATALOG
    });
    const thread = (id, title, extra = {}) => ({
      id,
      provider: 'codex',
      title,
      folder: 'ledger-demo',
      model: 'gpt-test-large',
      status: 'idle',
      updatedAt: NOW - 1000,
      messages: [
        { id: `${id}-u1`, role: 'user', text: 'An earlier question', createdAt: new Date(NOW - 5000).toISOString(), status: 'DONE', toolCalls: [] },
        { id: `${id}-a1`, role: 'assistant', text: 'An earlier Codex answer.', createdAt: new Date(NOW - 4000).toISOString(), status: 'DONE', toolCalls: [] }
      ],
      ...extra
    });
    const OWN_REASON = "This Codex session was started in Codex's own folder, outside THEO, so THEO shows it read-only. Start a new Codex session here to work from the phone.";
    srv.mockThreadHandler = (sp) => {
      const id = sp.get('id');
      if (id === 'p124-codex-run') return thread(id, 'A Codex session THEO runs', { readOnly: false });
      if (id === 'p124-codex-own') return thread(id, 'A Codex session from a terminal', { readOnly: true, readOnlyReason: OWN_REASON });
      if (id === 'p124-codex-old') return thread(id, 'A Codex session of an older PC', { readOnly: true });
      return null;
    };
    const shot = async (name) => {
      if (!process.env.THEO_PWA_SHOT_DIR) return;
      const img = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, name), Buffer.from(img.data, 'base64'));
    };
    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      throw new Error(`Adversarial #124 timeout: ${label}`);
    };
    const boot = async (width, height, mobile, prefs, readyExpr) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, prefs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(prefs)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState())`, 'boot state');
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__sent124 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          const { attachments, ...plain } = cmd || {};
          window.__sent124.push(JSON.parse(JSON.stringify(plain)));
          return { ok: true, mode: 'quarantined', ...(cmd && cmd.type === 'send' && cmd.newSession && !window.__noId124 ? { id: 'p124-new', threadId: 'p124-new', provider: 'codex' } : {}) };
        };
        return true;
      })()`);
      await evalJs(`(() => window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true)()`);
      await waitCond(readyExpr || `(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'p124-codex-run')`, 'rows from the PC');
    };
    const sent = async () => {
      await sleep(250);
      return evalJs(`(() => { const s = (window.__sent124 || []).slice(); if (window.__sent124) window.__sent124.length = 0; return s; })()`);
    };
    const DESKTOP = { activeTab: 'chat', theme: 'dark', themeUserSet: true, selectedThreadId: '__home__', sidebarProvider: 'all' };
    // One + New Session button starts a draft; its provider is chosen in the Model Selector, where Codex is the
    // ChatGPT tab (owner 2026-12-13, v155.67.0).
    const PREFS_JS = `window.__theoTestWs.getModelRecommenderApi().getPrefs()`;
    const openSelector = async () => {
      await evalJs(`(() => { const p = document.getElementById('model-picker-popover'); if (!p || p.hidden) document.getElementById('composer-model-btn').click(); return true; })()`);
      await waitCond(`(() => { const p = document.getElementById('model-picker-popover'); return Boolean(p && !p.hidden && document.querySelector('#model-picker-providers [data-picker-provider="codex"]')); })()`, 'the Model Selector with its provider tabs');
    };
    const closeSelector = async () => {
      await evalJs(`(() => { const p = document.getElementById('model-picker-popover'); if (p && !p.hidden) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
      await sleep(80);
    };
    const tapChatGptTab = () => evalJs(`(() => { document.querySelector('#model-picker-providers [data-picker-provider="codex"]').click(); return true; })()`);
    const newSessionDraft = async () => {
      await evalJs(`(() => {
        const rail = document.getElementById('rail-new-session');
        const btn = rail && !rail.hidden && rail.offsetParent !== null ? rail : document.getElementById('btn-sess-new-session');
        btn.click();
        return true;
      })()`);
      await waitCond(`/^new-/.test(${PREFS_JS}.composerMode || '')`, 'a new-session draft');
    };
    const startCodexDraft = async () => {
      await newSessionDraft();
      await openSelector();
      await tapChatGptTab();
      await waitCond(`${PREFS_JS}.composerMode === 'new-codex'`, 'the Codex draft');
      await closeSelector();
    };

    try {
      // ---- (f) The command door's table is the PC's own ----
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      const hubRemote = path.resolve(repoRoot, '..', 'theo-hub', 'remote.js');
      if (fs.existsSync(hubRemote)) {
        // The PC's tables, read from its source (three frozen object literals of strings).
        const src = fs.readFileSync(hubRemote, 'utf8');
        const table = (name) => {
          const m = new RegExp(`const ${name} = Object\\.freeze\\(\\{([\\s\\S]*?)\\}\\);`).exec(src);
          assert.ok(m, `#124 theo-hub remote.js still holds ${name}`);
          return Object.fromEntries([...m[1].matchAll(/(\w+):\s*'([a-z_]+)'/g)].map((x) => [x[1], x[2]]));
        };
        const engine = table('ENGINE_COMMAND_KEYS');
        const actions = table('ENGINE_SESSION_ACTION_KEYS');
        const accounts = table('ACCOUNT_COMMAND_KEYS');
        assert.ok(Object.keys(engine).length >= 9 && Object.keys(actions).length >= 4 && Object.keys(accounts).length >= 10, '#124 the tables were read');
        const cmds = [
          ...Object.keys(engine).map((type) => ({ cmd: { type }, want: engine[type] })),
          { cmd: { type: 'send', steer: true }, want: 'steer_running_turn' },
          { cmd: { type: 'sendPrompt', steer: true }, want: 'steer_running_turn' },
          ...Object.keys(actions).map((a) => ({ cmd: { type: 'sessionAction', subAction: a, action: a }, want: actions[a] })),
          ...Object.keys(actions).map((a) => ({ cmd: { type: 'sessionAction', action: a }, want: actions[a] })),
          ...Object.keys(actions).map((a) => ({ cmd: { type: 'sessionAction', subAction: a, action: 'compact' }, want: '' })),
          ...Object.keys(accounts).map((a) => ({ cmd: { type: 'sessionAction', subAction: a }, want: accounts[a] })),
          { cmd: { type: 'editUserMessage' }, want: '' },
          { cmd: { type: 'sessionAction', subAction: 'compact' }, want: '' },
          { cmd: { type: 'sessionAction', subAction: 'accountNewSession' }, want: '' },
          { cmd: { type: 'requestThread' }, want: 'open_session_and_draft' },
          { cmd: { type: 'searchSessions' }, want: 'session_content_search' },
          { cmd: { type: 'sessionAction', subAction: 'archive' }, want: 'session_rename_archive_groups' }
        ];
        const got = await evalJs(`(${JSON.stringify(cmds.map((c) => c.cmd))}).map((c) => window.__theoTestWs.commandFeatureKey(c))`);
        assert.deepStrictEqual(got, cmds.map((c) => c.want), `#124 every command reads the same feature on the phone as on the PC: ${JSON.stringify(cmds.map((c, i) => [c.cmd, c.want, got[i]]).filter((x) => x[1] !== x[2]))}`);
      }

      // ---- (a) ChatGPT in the Model Selector starts a Codex draft only where a session can start ----
      await newSessionDraft();
      await openSelector();
      const tabs = await evalJs(`(() => {
        const wrap = document.getElementById('model-picker-providers');
        const box = document.getElementById('model-picker-popover').getBoundingClientRect();
        return Array.from(wrap.querySelectorAll('[data-picker-provider]')).map((b) => {
          const r = b.getBoundingClientRect();
          return { prov: b.dataset.pickerProvider, text: (b.textContent || '').trim(), inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 };
        });
      })()`);
      assert.deepStrictEqual(tabs.map((t) => [t.prov, t.text, t.inside]), [['codex', 'ChatGPT', true], ['claude', 'Claude', true], ['antigravity', 'Gemini', true]], `#124 the Model Selector's three provider tabs: ${JSON.stringify(tabs)}`);
      await closeSelector();

      // A PC that does not run Codex (an older build signs in to Codex but starts nothing), or no Codex account:
      // the tab shows the accounts and why, the draft stays as it was, and the entry itself refuses in words.
      for (const [label, opts, words] of [
        ['a PC that does not list Codex', { codexPc: false }, /No connected PC runs Codex/],
        ['no Codex account', { codexAccount: false }, /Sign in to Codex/]
      ]) {
        srv.mockStatePayload = stateWith(opts);
        await boot(1440, 900, false, DESKTOP);
        await sleep(200);
        await newSessionDraft();
        await openSelector();
        const before = await evalJs(`${PREFS_JS}.composerMode`);
        await sent();
        await tapChatGptTab();
        await sleep(200);
        const gate = await evalJs(`(() => {
          const panel = document.querySelector('#model-picker-body .vs-model-codex-soon');
          const out = {
            can: window.__theoTestWs.canStartProviderSession('codex'),
            mode: ${PREFS_JS}.composerMode,
            panel: panel ? (panel.textContent || '').replace(/\\s+/g, ' ').trim() : '',
            models: document.querySelectorAll('#model-picker-body [data-select-ai-model]').length,
            tab: document.querySelector('#model-picker-providers [aria-selected="true"]')?.dataset?.pickerProvider || ''
          };
          window.__theoTestWs.enterNewSessionMode('codex');
          out.modeAfterEntry = ${PREFS_JS}.composerMode;
          out.toasts = Array.from(document.querySelectorAll('#toast-stack .toast-msg')).map((t) => t.textContent || '').join(' | ');
          return out;
        })()`);
        assert.deepStrictEqual([gate.can, gate.mode, gate.models, gate.tab, gate.modeAfterEntry], [false, before, 0, 'codex', before], `#124 ${label}: no Codex draft is started: ${JSON.stringify(gate)}`);
        assert.ok(words.test(gate.panel) && /ChatGPT/.test(gate.panel), `#124 ${label}: the tab says why: ${gate.panel}`);
        assert.ok(words.test(gate.toasts), `#124 ${label}: the refusal says why: ${gate.toasts}`);
        assert.deepStrictEqual((await sent()).length, 0, `#124 ${label}: nothing was sent`);
        await closeSelector();
      }

      // ---- (b) A new Codex session ----
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === true`, 'Codex can start');
      await startCodexDraft();
      const draft = await evalJs(`(() => ({
        launchpad: document.querySelector('.new-session-launchpad')?.dataset?.launchpadProv || '',
        modelLabel: (document.getElementById('composer-model-label')?.textContent || '').trim(),
        readOnly: document.getElementById('chat-composer-form').classList.contains('is-read-only'),
        lastProv: ${PREFS_JS}.lastNewSessionProvider
      }))()`);
      assert.deepStrictEqual([draft.launchpad, draft.lastProv, draft.readOnly], ['codex', 'codex', false], `#124 the ChatGPT tab makes the draft a Codex one, its box open: ${JSON.stringify(draft)}`);
      assert.ok(/GPT Test Large/.test(draft.modelLabel), `#124 a new Codex draft is on Codex's default model: ${JSON.stringify(draft)}`);
      // The picker: the ChatGPT tab lit, the signed-in Codex account, Codex's own models and efforts (a deeper Codex
      // effort the control does not know is left out), and no recommendation of another provider's.
      await evalJs(`(() => { document.getElementById('composer-model-btn').click(); return true; })()`);
      await waitCond(`(() => { const p = document.getElementById('model-picker-popover'); return Boolean(p && !p.hidden && p.querySelector('[data-select-ai-model]')); })()`, 'the model picker');
      const picker = await evalJs(`(() => {
        const body = document.getElementById('model-picker-body');
        return {
          title: document.getElementById('model-popover-title').textContent,
          models: Array.from(body.querySelectorAll('[data-select-ai-model]')).map((b) => [b.dataset.selectAiModel, b.dataset.modelProv]),
          combos: Array.from(body.querySelectorAll('[data-select-model-combo]')).map((b) => b.dataset.selectModelCombo),
          tab: document.querySelector('#model-picker-providers [aria-selected="true"]')?.dataset?.pickerProvider || '',
          accounts: Array.from(document.querySelectorAll('#model-picker-accounts .vs-model-acct-pill')).map((el) => [(el.textContent || '').trim(), el.classList.contains('active')]),
          recShown: Boolean(document.getElementById('model-picker-rec') && !document.getElementById('model-picker-rec').hidden),
          text: body.innerText
        };
      })()`);
      assert.deepStrictEqual(
        [picker.title, picker.tab, picker.models, picker.accounts.length, picker.accounts.every((a) => !a[1]), picker.recShown],
        ['Account & Model', 'codex', [['gpt-test-large', 'codex'], ['gpt-test-small', 'codex']], 1, true, false],
        `#124 the picker lists Codex's own models: ${JSON.stringify(picker)}`
      );
      assert.ok(!/Gemini|Opus|Sonnet|Orchestrator/i.test(picker.text), `#124 and none of another provider's: ${picker.text.slice(0, 300)}`);
      assert.deepStrictEqual(picker.combos, ['gpt-test-large:low', 'gpt-test-large:medium', 'gpt-test-large:high', 'gpt-test-small:low'], `#124 each model with the efforts it takes: ${JSON.stringify(picker.combos)}`);
      await shot('codex-model-selector-desktop.png');
      await evalJs(`(() => { document.querySelector('#model-picker-body [data-select-model-combo="gpt-test-large:high"]').click(); return true; })()`);
      await waitCond(`/GPT Test Large \\(High\\)/.test(document.getElementById('composer-model-label')?.textContent || '')`, 'the picked model on the composer');
      await evalJs(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
      await sent();
      // The message goes out as Codex, a new session, with the model and effort picked.
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = 'start a codex session 124';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })()`);
      const firstSend = (await sent()).filter((c) => c.type === 'send');
      assert.strictEqual(firstSend.length, 1, `#124 one message went out: ${JSON.stringify(firstSend)}`);
      assert.deepStrictEqual(
        [firstSend[0].provider, firstSend[0].newSession, firstSend[0].model, firstSend[0].effort, firstSend[0].prompt, firstSend[0].mode, /^draft-new-/.test(firstSend[0].draftThreadId || '')],
        ['codex', true, 'gpt-test-large', 'high', 'start a codex session 124', undefined, true],
        `#124 the new session's message names Codex, its model and effort: ${JSON.stringify(firstSend[0])}`
      );

      assert.strictEqual(firstSend[0].targetDeviceId, 'pc-124', `#124 the PC that starts it is named, never left to "auto": ${JSON.stringify(firstSend[0])}`);

      // ---- (c) The run streams as a Codex session that takes messages ----
      const draftId = firstSend[0].draftThreadId;
      await evalJs(`((draftId) => {
        const frame = (extra) => window.__theoTestWs.handleStreamDelta({ type: 'stream_delta', provider: 'codex', runKey: draftId, draftId, threadId: 'p124-new', realThreadId: 'p124-new', deviceId: 'pc-124', deviceName: 'Workstation 124', title: 'start a codex session 124', folder: 'ledger-demo', model: 'GPT Test Large', steerable: true, pendingPermissionCount: 0, toolSteps: [], ...extra });
        frame({ status: 'working', textDelta: 'Working on it', fullText: 'Working on it' });
        frame({ status: 'working', textDelta: ' in Codex.', fullText: 'Working on it in Codex.' });
        return true;
      })(${JSON.stringify(draftId)})`);
      await waitCond(`/Working on it in Codex\\./.test(document.getElementById('chat-stream')?.innerText || '')`, 'the live Codex reply');
      const live = await evalJs(`(() => {
        const r = (window.__theoTestWs.getState()?.rows || []).find((x) => x.id === 'p124-new');
        return {
          row: r ? [r.provider, r.status, r.readOnly] : null,
          selected: window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId,
          readOnly: window.__theoTestWs.isReadOnlySession('p124-new'),
          boxShut: document.getElementById('chat-composer-form').classList.contains('is-read-only'),
          steerBtn: (() => { const b = document.getElementById('composer-steer-btn'); return Boolean(b && !b.hidden && b.offsetParent !== null); })(),
          badgeCodex: (document.getElementById('chat-prov-badge')?.innerHTML || '').includes('M4.75 6.25')
        };
      })()`);
      assert.deepStrictEqual(live.row, ['codex', 'working', false], `#124 the run's row is a Codex row that takes messages: ${JSON.stringify(live)}`);
      assert.deepStrictEqual([live.selected, live.readOnly, live.boxShut, live.badgeCodex], ['p124-new', false, false, true], `#124 the new session is shown as Codex with its box open: ${JSON.stringify(live)}`);
      await shot('codex-session-streaming-desktop.png');
      // Steer into the running turn, then Stop: both name Codex and the session.
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = 'also check the tests';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
      await waitCond(`(() => { const b = document.getElementById('composer-steer-btn'); return Boolean(b && !b.hidden && b.offsetParent !== null); })()`, 'Steer offered on a running Codex turn');
      await evalJs(`(() => { document.getElementById('composer-steer-btn').click(); return true; })()`);
      const steer = (await sent()).filter((c) => c.type === 'send');
      assert.deepStrictEqual(steer.map((c) => [c.provider, c.threadId, c.steer, c.prompt, c.newSession]), [['codex', 'p124-new', true, 'also check the tests', false]], `#124 Steer goes into the Codex turn: ${JSON.stringify(steer)}`);
      await evalJs(`(() => { (document.getElementById('btn-chat-stop') || document.querySelector('#composer-send-btn.is-stop'))?.click(); return true; })()`);
      const stop = (await sent()).filter((c) => c.type === 'sessionAction' && c.subAction === 'interrupt');
      assert.deepStrictEqual(stop.map((c) => [c.provider, c.threadId]), [['codex', 'p124-new']], `#124 Stop goes to the Codex session: ${JSON.stringify(stop)}`);

      // A session THEO runs, opened from the list: its box is open and a reply goes out as Codex.
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-codex-run"]').click(); return true; })()`);
      await waitCond(`/An earlier Codex answer/.test(document.getElementById('chat-stream')?.innerText || '')`, 'the runnable Codex session');
      await sent();
      const openBox = await evalJs(`(() => {
        const form = document.getElementById('chat-composer-form');
        const inp = document.getElementById('composer-input');
        inp.value = 'a reply to codex 124';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        form.requestSubmit();
        return { shut: form.classList.contains('is-read-only'), note: !document.getElementById('composer-readonly-note').hidden };
      })()`);
      assert.deepStrictEqual(openBox, { shut: false, note: false }, '#124 a Codex session THEO runs has its message box');
      const reply = (await sent()).filter((c) => c.type === 'send');
      assert.deepStrictEqual(reply.map((c) => [c.provider, c.threadId, c.newSession, c.prompt]), [['codex', 'p124-codex-run', false, 'a reply to codex 124']], `#124 a reply goes out as Codex: ${JSON.stringify(reply)}`);
      const pill = await evalJs(`(() => { const el = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-codex-other"] .acct-pill'); return el ? el.textContent.trim() : null; })()`);
      assert.strictEqual(pill, 'Personal', '#124 a Codex session on another Codex account carries its account pill');

      // ---- (d) What Codex asks is a card answered under its own request, as Codex ----
      srv.mockStatePayload = stateWith({ approvals: [approvalCard] });
      await evalJs(`(() => window.__theoTestWs.syncData({ force: true }))()`);
      await waitCond(`(window.__theoTestWs.getState()?.approvals || []).some((a) => a.id === ${JSON.stringify(CARD_ID)} && a.provider === 'codex')`, 'the Codex request kept by the app');
      await waitCond(`/Allow this command\\?/.test(document.getElementById('chat-question-dock')?.innerText || '')`, 'the Codex request in the question panel');
      const dock = await evalJs(`(() => {
        const d = document.getElementById('chat-question-dock');
        return { text: d.innerText, codex: /echo fake-ran/.test(d.innerText) };
      })()`);
      assert.ok(dock.codex && /Yes/.test(dock.text) && /do not ask again for echo fake-ran/.test(dock.text) && /\bNo\b/.test(dock.text), `#124 the card says what will run and offers Yes, Yes and do not ask again, No: ${dock.text.slice(0, 400)}`);
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#chat-question-dock [data-q-writein-input]'))`), false, '#124 a Codex request takes one of its choices: no box for typed words');
      await shot('codex-approval-card-desktop.png');
      await sent();
      // The first option is Yes: picked, then sent with the card's own Submit.
      const picked = await evalJs(`(() => {
        const opt = document.querySelector('#chat-question-dock [data-q-opt-toggle][data-opt-idx="0"]');
        if (!opt) return null;
        opt.click();
        return (opt.textContent || '').replace(/\\s+/g, ' ').trim();
      })()`);
      assert.ok(/^Yes\b/.test(String(picked || '')) && !/do not ask again/.test(String(picked || '')), `#124 the first option is Yes: ${JSON.stringify(picked)}`);
      await waitCond(`Boolean(document.querySelector('#chat-question-dock [data-q-submit]:not([disabled])'))`, 'Submit on the Codex request');
      await evalJs(`(() => { document.querySelector('#chat-question-dock [data-q-submit]').click(); return true; })()`);
      await waitCond(`(window.__sent124 || []).some((c) => c.type === 'answerQuestion')`, 'the answer to leave');
      const answers = (await sent()).filter((c) => c.type === 'answerQuestion');
      assert.strictEqual(answers.length, 1, `#124 one answer went out: ${JSON.stringify(answers)}`);
      assert.deepStrictEqual(
        [answers[0].provider, answers[0].approvalId, answers[0].sessionId, answers[0].isToolPermission, answers[0].selectedOptionIds],
        ['codex', CARD_ID, 'p124-codex-run', true, ['allow']],
        `#124 the answer names Codex, the request's own id and the option picked: ${JSON.stringify(answers[0])}`
      );

      // ---- (e) A Codex session THEO cannot send to stays read-only, with the PC's reason ----
      srv.mockStatePayload = stateWith();
      await evalJs(`(() => window.__theoTestWs.syncData({ force: true }))()`);
      for (const [id, note] of [
        ['p124-codex-own', /started in Codex's own folder, outside THEO/],
        ['p124-codex-old', /read-only here/]
      ]) {
        await evalJs(`((id) => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="' + id + '"]').click(); return true; })(${JSON.stringify(id)})`);
        await waitCond(`document.getElementById('chat-composer-form').classList.contains('is-read-only') && window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(id)}`, `${id} read-only`);
        await waitCond(`/An earlier Codex answer/.test(document.getElementById('chat-stream')?.innerText || '')`, `${id} history`);
        await sent();
        const ro = await evalJs(`(async (id) => {
          const d = window.__theoTestWs.dispatchRemoteCommand;
          const inp = document.getElementById('composer-input');
          inp.value = 'never sent 124';
          document.getElementById('chat-composer-form').requestSubmit();
          await new Promise((r) => setTimeout(r, 300));
          const out = [];
          for (const cmd of [
            { type: 'send', provider: 'codex', threadId: id, prompt: 'x' },
            { type: 'send', threadId: id, prompt: 'x' },
            { type: 'send', provider: 'claude', threadId: id, prompt: 'x', steer: true },
            { type: 'sessionAction', subAction: 'interrupt', action: 'interrupt', provider: 'codex', id },
            { type: 'answerQuestion', provider: 'codex', approvalId: 'codexreq-x', sessionId: id, isToolPermission: true, selectedOptionIds: ['allow'] },
            { type: 'queueFollowUp', provider: 'codex', threadId: id, prompt: 'x' },
            { type: 'sessionAction', subAction: 'setModel', provider: 'codex', id, sessionId: id, model: 'gpt-test-small' }
          ]) out.push((await d(cmd)).blocked || 'sent');
          return { note: document.getElementById('composer-readonly-note').innerText, isRo: window.__theoTestWs.isReadOnlySession(id), out, sent: window.__sent124.map((c) => c.type) };
        })(${JSON.stringify(id)})`);
        assert.ok(ro.isRo && note.test(ro.note), `#124 ${id} is read-only and says why: ${JSON.stringify(ro.note)}`);
        assert.ok(/Continue in Claude Code/.test(ro.note), `#124 ${id} still offers Continue in Claude Code: ${JSON.stringify(ro.note)}`);
        assert.deepStrictEqual(ro.out, new Array(7).fill('provider-not-live'), `#124 no engine command for ${id} leaves the phone: ${JSON.stringify(ro)}`);
        assert.deepStrictEqual(ro.sent, [], `#124 and nothing was sent: ${JSON.stringify(ro.sent)}`);
        await evalJs(`(() => { document.getElementById('composer-input').value = ''; return true; })()`);
      }
      await shot('codex-read-only-reason-desktop.png');

      // ---- (g) A Codex draft stays Codex's; + Codex follows the PCs that are there (red-team 2026-12-13) ----
      const prefsJs = `window.__theoTestWs.getModelRecommenderApi().getPrefs()`;
      const typeDraft = (text) =>
        evalJs(`((text) => { const inp = document.getElementById('composer-input'); inp.focus(); inp.value = text; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })(${JSON.stringify(text)})`);
      const pressSend = () => evalJs(`(() => { document.getElementById('chat-composer-form').requestSubmit(); return true; })()`);
      const view = () =>
        evalJs(`(() => {
          const p = ${prefsJs};
          return {
            mode: p.composerMode,
            sel: p.selectedThreadId,
            box: document.getElementById('composer-input').value,
            can: window.__theoTestWs.canStartProviderSession('codex'),
            hidden: !window.__theoTestWs.canStartProviderSession('codex'),
            model: (document.getElementById('composer-model-label')?.textContent || '').trim(),
            toasts: Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map((t) => t.textContent || '').join(' | ')
          };
        })()`);
      const syncTo = async (state) => {
        srv.mockStatePayload = state;
        await evalJs(`(() => window.__theoTestWs.syncData({ force: true }))()`);
      };
      const sends = (list) => list.filter((c) => c.type === 'send');
      const openCodexDraft = async (text) => {
        await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === true`, 'Codex can start');
        await startCodexDraft();
        await typeDraft(text);
        await sleep(600);
      };
      const goHome = async (text) => {
        await evalJs(`(() => { window.__theoTestWs.openHomeTab(); return true; })()`);
        await waitCond(`${prefsJs}.selectedThreadId === '__home__' && ${prefsJs}.composerMode !== 'new-codex'`, 'Home');
        await waitCond(`document.getElementById('composer-input').value === ${JSON.stringify(text)}`, 'the draft shown on Home');
      };

      // Typed for Codex, then Home: Home shows it as Codex's, Enter there opens its own view and sends nothing; sent
      // from that view it goes out as Codex.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await openCodexDraft('a codex draft 124');
      await goHome('a codex draft 124');
      const onHome = await view();
      assert.ok(/GPT Test Large/.test(onHome.model), `#124 Home shows a Codex draft on Codex's model: ${JSON.stringify(onHome)}`);
      await sent();
      await pressSend();
      await waitCond(`${prefsJs}.composerMode === 'new-codex'`, 'Enter on Home opens the Codex view');
      const backInView = await view();
      assert.deepStrictEqual([sends(await sent()).length, backInView.box], [0, 'a codex draft 124'], `#124 a Codex draft on Home is not sent from Home: ${JSON.stringify(backInView)}`);
      await pressSend();
      assert.deepStrictEqual(sends(await sent()).map((c) => [c.provider, c.newSession, c.prompt]), [['codex', true, 'a codex draft 124']], '#124 and goes out as Codex from its own view');

      // The PC that runs Codex goes away while the draft is being typed: the tab and the text stay, nothing is sent
      // as Codex or as anything else (from the tab, or from Home), and the owner is told once.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await openCodexDraft('typed before the PC left');
      await syncTo(stateWith({ codexPc: false }));
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === false`, 'Codex gone');
      await sleep(300);
      const gone = await view();
      assert.deepStrictEqual([gone.mode, gone.sel, gone.box], ['new-codex', '__new__', 'typed before the PC left'], `#124 the Codex tab and its text stay when its PC goes: ${JSON.stringify(gone)}`);
      assert.ok(/No connected PC runs Codex[^|]*Your draft is kept/.test(gone.toasts), `#124 the owner is told: ${gone.toasts}`);
      await syncTo(stateWith({ codexPc: false }));
      await syncTo(stateWith({ codexPc: false }));
      await sleep(200);
      assert.strictEqual(await evalJs(`Array.from(document.querySelectorAll('#toast-stack .toast-msg')).filter((t) => /Your draft is kept/.test(t.textContent || '')).length`), 1, '#124 told once, not on every sync');
      await sent();
      await pressSend();
      const goneTab = await view();
      assert.deepStrictEqual([sends(await sent()).length, goneTab.mode, goneTab.box], [0, 'new-codex', 'typed before the PC left'], `#124 nothing is sent from the tab with no PC to start it: ${JSON.stringify(goneTab)}`);
      await goHome('typed before the PC left');
      await pressSend();
      const goneHome = await view();
      assert.deepStrictEqual([(await sent()).length, goneHome.box, goneHome.mode === 'new-antigravity' || goneHome.mode === 'new-claude'], [0, 'typed before the PC left', false], `#124 nor from Home, as any provider: ${JSON.stringify(goneHome)}`);
      // The PC comes back: the same draft goes out as Codex.
      await syncTo(stateWith());
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === true`, 'Codex back');
      await pressSend();
      await waitCond(`${prefsJs}.composerMode === 'new-codex'`, 'the Codex view again');
      await sent();
      await pressSend();
      assert.deepStrictEqual(sends(await sent()).map((c) => [c.provider, c.newSession, c.prompt]), [['codex', true, 'typed before the PC left']], '#124 the kept draft goes out as Codex once a PC can start it');

      // A PC that is off starts nothing, whatever it ran when last seen; another connected PC that runs Codex takes
      // the new session; a PC chosen for new sessions that does not run Codex is not offered one.
      const OFF_PC = { id: 'pc-124-off', name: 'Old PC 124', online: false, capabilities: ['antigravity', 'claude', 'codex'] };
      const OTHER_PC = { id: 'pc-124-b', name: 'Second PC 124', online: true, capabilities: ['antigravity', 'claude', 'codex'] };
      const withDevices = (extra, opts) => {
        const s = stateWith(opts);
        s.devices = [...s.devices, ...extra];
        return s;
      };
      srv.mockStatePayload = withDevices([OFF_PC], { codexPc: false });
      await boot(1440, 900, false, DESKTOP);
      await sleep(300);
      const offOnly = await view();
      assert.deepStrictEqual([offOnly.can, offOnly.hidden], [false, true], `#124 a PC that is off offers no + Codex: ${JSON.stringify(offOnly)}`);
      await syncTo(withDevices([OFF_PC, OTHER_PC], { codexPc: false }));
      await openCodexDraft('for the second pc');
      await sent();
      // (This PC answers without the session's id: it stays a draft, as before its first frame.)
      await evalJs(`(() => { window.__noId124 = true; return true; })()`);
      await pressSend();
      const toOther = sends(await sent());
      assert.deepStrictEqual(toOther.map((c) => [c.provider, c.newSession, c.targetDeviceId]), [['codex', true, 'pc-124-b']], '#124 a new Codex session goes to the connected PC that runs Codex');
      // Stop before the session has its id goes to that PC too, not to the linked one.
      const otherDraft = toOther[0].draftThreadId;
      await evalJs(`((id) => { window.__theoTestWs.stopActiveSession(id); return true; })(${JSON.stringify(otherDraft)})`);
      await waitCond(`(window.__sent124 || []).some((c) => c.type === 'sessionAction' && c.subAction === 'interrupt')`, 'Stop on the draft to leave');
      const stopDraft = (await sent()).filter((c) => c.type === 'sessionAction' && c.subAction === 'interrupt');
      assert.deepStrictEqual(stopDraft.map((c) => [c.provider, c.draftThreadId, c.targetDeviceId]), [['codex', otherDraft, 'pc-124-b']], `#124 Stop on a session still starting goes to the PC it was sent to: ${JSON.stringify(stopDraft)}`);
      // Once it has its id and no row from its PC yet: Steer and Stop still go there.
      await evalJs(`(() => { window.__noId124 = false; return true; })()`);
      await openCodexDraft('again for the second pc');
      await sent();
      await pressSend();
      const second = sends(await sent());
      assert.deepStrictEqual(second.map((c) => [c.provider, c.targetDeviceId]), [['codex', 'pc-124-b']], '#124 the second session goes there too');
      // Its first frame names it (a frame that does not say which PC it came from, as before that PC's row).
      await evalJs(`((draftId) => {
        window.__theoTestWs.handleStreamDelta({ type: 'stream_delta', provider: 'codex', runKey: draftId, draftId, threadId: 'p124-new', realThreadId: 'p124-new', title: 'again for the second pc', folder: 'ledger-demo', model: 'GPT Test Large', steerable: true, pendingPermissionCount: 0, toolSteps: [], status: 'working', textDelta: 'On it.', fullText: 'On it.' });
        return true;
      })(${JSON.stringify(second[0].draftThreadId)})`);
      await waitCond(`Boolean(window.__theoTestWs.getThreadsCache()['p124-new'])`, 'the session known under its own id');
      assert.strictEqual(await evalJs(`(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'p124-new' && r.deviceId)`), false, '#124 (its PC has sent no row for it yet)');
      // A copy of its history arrives (it replaces the cached entry whole): the session still knows the PC it was
      // started on, which is where its commands and its history reads go.
      const prevThreads124 = srv.mockThreadHandler;
      srv.mockThreadHandler = (sp) => (sp.get('id') === 'p124-new' ? thread('p124-new', 'again for the second pc', { readOnly: false }) : prevThreads124(sp));
      await evalJs(`(async () => { await window.__theoTestWs.fetchThreadDetail('p124-new', 'codex', { deviceId: 'pc-124' }); return true; })()`);
      await waitCond(`(() => { const t = window.__theoTestWs.getThreadsCache()['p124-new']; return Boolean(t && Number(t._fetchedAt || 0) > 0 && (t.messages || []).some((m) => /An earlier Codex answer/.test(m.text || ''))); })()`, 'a copy of the history in the cache');
      srv.mockThreadHandler = prevThreads124;
      assert.strictEqual(await evalJs(`window.__theoTestWs.sessionStartDeviceOf('p124-new')`), 'pc-124-b', '#124 the session keeps the PC it was started on when a copy of its history replaces the cached one');
      await sent();
      await evalJs(`(async () => {
        await window.__theoTestWs.dispatchRemoteCommand({ type: 'send', provider: 'codex', threadId: 'p124-new', steer: true, prompt: 'a steer for the second pc' });
        await window.__theoTestWs.stopActiveSession('p124-new');
        return true;
      })()`);
      const afterId = await sent();
      assert.deepStrictEqual(
        afterId.filter((c) => c.type === 'send' || c.type === 'sessionAction').map((c) => [c.type, c.provider, c.threadId, c.targetDeviceId]),
        [['send', 'codex', 'p124-new', 'pc-124-b'], ['sessionAction', 'codex', 'p124-new', 'pc-124-b']],
        `#124 Steer and Stop go to the PC the session was started on: ${JSON.stringify(afterId)}`
      );
      // Its history is asked of that PC too: the read on the relay link names it (a stand-in socket, as #116: nothing
      // leaves the page), and it is kept across a reload (saved under its own key).
      assert.deepStrictEqual(await evalJs(`JSON.parse(localStorage.getItem('theo_session_start_devices_v1') || '[]').filter((p) => p[0] === 'p124-new')`), [['p124-new', 'pc-124-b']], '#124 the PC a session was started on is saved');
      await evalJs(`(() => {
        window.__ws124 = null;
        window.__RealWs124 = window.WebSocket;
        window.WebSocket = class {
          constructor(url) {
            this.url = url;
            this.readyState = 0;
            this.sent = [];
            this.handlers = {};
            window.__ws124 = this;
            setTimeout(() => { this.readyState = 1; this.emit('open', {}); }, 0);
          }
          addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
          send(data) { this.sent.push(String(data)); }
          close() { if (this.readyState !== 3) { this.readyState = 3; this.emit('close', { code: 1000 }); } }
          emit(type, ev) { (this.handlers[type] || []).forEach((fn) => fn(ev)); }
          deliver(frame) { this.emit('message', { data: JSON.stringify(frame) }); }
        };
        window.__THEO_MOCK_BRIDGE_TOKEN = 'token-124';
        window.__THEO_ALLOW_MOCK_WS = true;
        window.__theoTestWs.connectEdgeWs();
        return true;
      })()`);
      await waitCond(`Boolean(window.__ws124 && window.__ws124.sent.some((s) => s.includes('auth_client')))`, 'the page signs in on the stand-in relay socket');
      await evalJs(`(() => {
        window.__ws124.deliver({ type: 'auth_ok', role: 'client', devices: [], cachedSnapshots: {} });
        window.__ws124.sent.length = 0;
        window.__theoTestWs.fetchThreadDetail('p124-new', 'codex');
        return true;
      })()`);
      await waitCond(`window.__ws124.sent.some((s) => s.includes('p124-new') && s.includes('rpc_cmd'))`, 'the history read on the relay link');
      const readFrame = await evalJs(`JSON.parse(window.__ws124.sent.find((s) => s.includes('p124-new') && s.includes('rpc_cmd')))`);
      assert.deepStrictEqual([readFrame.type, readFrame.cmd && readFrame.cmd.type, readFrame.cmd && readFrame.cmd.id, readFrame.targetDeviceId], ['rpc_cmd', 'getThread', 'p124-new', 'pc-124-b'], `#124 the session's history is asked of the PC it was started on: ${JSON.stringify(readFrame)}`);
      await evalJs(`(() => {
        window.__THEO_ALLOW_MOCK_WS = false;
        try { window.__theoTestWs.disconnectAll?.(); } catch {}
        if (window.__RealWs124) { window.WebSocket = window.__RealWs124; delete window.__RealWs124; }
        delete window.__ws124;
        delete window.__THEO_MOCK_BRIDGE_TOKEN;
        return true;
      })()`);
      srv.mockStatePayload = withDevices([OTHER_PC], { codexPc: false });
      await boot(1440, 900, false, { ...DESKTOP, composerTargetDevice: 'pc-124' });
      await sleep(300);
      const chosen = await evalJs(`(() => {
        window.__theoTestWs.enterNewSessionMode('codex');
        return {
          can: window.__theoTestWs.canStartProviderSession('codex'),
          hidden: !window.__theoTestWs.canStartProviderSession('codex'),
          mode: ${prefsJs}.composerMode,
          toasts: Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map((t) => t.textContent || '').join(' | ')
        };
      })()`);
      assert.deepStrictEqual([chosen.can, chosen.hidden, chosen.mode === 'new-codex'], [false, true, false], `#124 a PC chosen for new sessions that does not run Codex is offered none: ${JSON.stringify(chosen)}`);
      assert.ok(/chosen for new sessions does not run Codex/.test(chosen.toasts), `#124 and the refusal says so: ${chosen.toasts}`);
      await boot(1440, 900, false, { ...DESKTOP, composerTargetDevice: 'pc-124-b' });
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === true`, 'a Codex session for a chosen PC that runs Codex');

      // A Codex draft kept as a tab, its PC gone, then the session shown is archived elsewhere and no tab is left:
      // Home is shown (never a box with no tab that sends as Antigravity), with no notice about Codex, and Send from
      // there sends nothing.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-claude"]').click(); return true; })()`);
      await waitCond(`${prefsJs}.selectedThreadId === 'p124-claude'`, 'the Claude session open');
      await openCodexDraft('a kept codex draft');
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-claude"]').click(); return true; })()`);
      await waitCond(`${prefsJs}.selectedThreadId === 'p124-claude' && ${prefsJs}.composerMode === 'reply'`, 'back on the Claude session, the draft kept');
      const archivedState = stateWith({ codexPc: false });
      for (const r of archivedState.rows) if (r.id === 'p124-claude') r.archived = true;
      await syncTo(archivedState);
      await waitCond(`${prefsJs}.selectedThreadId !== 'p124-claude'`, 'the archived session left');
      await sleep(300);
      const noTab = await view();
      assert.deepStrictEqual([noTab.sel, noTab.mode, /Codex/.test(noTab.toasts)], ['__home__', 'reply', false], `#124 with the kept Codex tab not startable, Home is shown and nothing is said: ${JSON.stringify(noTab)}`);
      await sent();
      await pressSend();
      const noTabSent = await sent();
      const noTabAfter = await view();
      assert.deepStrictEqual([sends(noTabSent).length, noTabAfter.box], [0, 'a kept codex draft'], `#124 and the kept draft is not sent as anything: ${JSON.stringify(noTabAfter)}`);

      // A grouping button on a Codex reply, with no PC to start a Codex session now: the refusal is said and nothing
      // is filled into the open session's own reply box.
      const GROUPING_REPLY = [
        'Done.',
        '',
        '**Suggestions (not built):**',
        '1. A first idea. Impact: Moderate. Timing: Now. Build: S (one file)',
        '2. A second idea. Impact: Low. Timing: Now. Build: S (one file)',
        '',
        'Recommended grouping: Session A = #1 + #2 (same file, one release).'
      ].join('\n');
      srv.mockThreadHandler = (sp) =>
        sp.get('id') === 'p124-codex-run'
          ? thread('p124-codex-run', 'A Codex session THEO runs', {
              readOnly: false,
              messages: [
                { id: 'p124-g-u1', role: 'user', text: 'An earlier question', createdAt: new Date(NOW - 5000).toISOString(), status: 'DONE', toolCalls: [] },
                { id: 'p124-g-a1', role: 'assistant', text: GROUPING_REPLY, createdAt: new Date(NOW - 4000).toISOString(), status: 'DONE', toolCalls: [] }
              ]
            })
          : null;
      srv.mockStatePayload = withDevices([OTHER_PC], { codexPc: false });
      await boot(1440, 900, false, { ...DESKTOP, composerTargetDevice: 'pc-124' });
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-codex-run"]').click(); return true; })()`);
      await waitCond(`Boolean(document.querySelector('#chat-stream [data-grouping-start]'))`, 'the grouping button on the Codex reply');
      await evalJs(`(() => { document.querySelector('#chat-stream [data-grouping-start]').click(); return true; })()`);
      await sleep(400);
      const grouped = await view();
      assert.deepStrictEqual([grouped.sel, grouped.mode, grouped.box], ['p124-codex-run', 'reply', ''], `#124 a grouping button with no PC for Codex fills nothing into the open session's box: ${JSON.stringify(grouped)}`);
      assert.ok(/chosen for new sessions does not run Codex/.test(grouped.toasts), `#124 and says why: ${grouped.toasts}`);
      srv.mockThreadHandler = (sp) => {
        const id = sp.get('id');
        if (id === 'p124-codex-run') return thread(id, 'A Codex session THEO runs', { readOnly: false });
        if (id === 'p124-codex-own') return thread(id, 'A Codex session from a terminal', { readOnly: true, readOnlyReason: OWN_REASON });
        if (id === 'p124-codex-old') return thread(id, 'A Codex session of an older PC', { readOnly: true });
        return null;
      };

      // + New Session with a Codex draft in the box (the provider used last was Claude): the draft stays Codex's.
      const railNew = () => evalJs(`(() => { document.getElementById('rail-new-session').click(); return true; })()`);
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, { ...DESKTOP, lastNewSessionProvider: 'claude' });
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === true`, 'Codex can start');
      await evalJs(`(() => { window.__theoTestWs.enterNewSessionMode('codex'); return true; })()`);
      await waitCond(`${prefsJs}.composerMode === 'new-codex'`, 'a Codex draft opened another way than the selector');
      await typeDraft('a codex draft and the new session button');
      await railNew();
      await sleep(300);
      const afterNew = await view();
      assert.deepStrictEqual([afterNew.mode, afterNew.box], ['new-codex', 'a codex draft and the new session button'], `#124 + New Session keeps a Codex draft Codex's: ${JSON.stringify(afterNew)}`);
      // The same once its PC is gone, from the open draft and from another session it was kept beside: nothing opens
      // as another provider's draft, and nothing is sent.
      await syncTo(stateWith({ codexPc: false }));
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === false`, 'Codex gone under the open draft');
      await sleep(700);
      await railNew();
      await sleep(300);
      const goneOpen = await view();
      assert.deepStrictEqual([goneOpen.mode, goneOpen.box], ['new-codex', 'a codex draft and the new session button'], `#124 with no PC for Codex, + New Session leaves the open Codex draft as it is: ${JSON.stringify(goneOpen)}`);
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-claude"]').click(); return true; })()`);
      await waitCond(`${prefsJs}.selectedThreadId === 'p124-claude' && ${prefsJs}.composerMode === 'reply'`, 'the Codex draft kept beside a Claude session');
      await sent();
      await railNew();
      await sleep(300);
      const goneKept = await evalJs(`({ mode: ${prefsJs}.composerMode, sel: ${prefsJs}.selectedThreadId, draftProv: ${prefsJs}.newDraftTabProv })`);
      assert.deepStrictEqual([goneKept.mode, goneKept.sel, goneKept.draftProv], ['reply', 'p124-claude', 'codex'], `#124 + New Session does not open a kept Codex draft as another provider's: ${JSON.stringify(goneKept)}`);
      await pressSend();
      assert.strictEqual(sends(await sent()).length, 0, '#124 and nothing is sent');

      // The ChatGPT tab on a Claude draft that has text and a link: the text and the link stay, the model is
      // Codex's; back on the Claude tab the model is Claude's again, never a Codex one.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await evalJs(`(() => { window.__theoTestWs.enterNewSessionMode('claude', { parentId: 'p124-claude' }); return true; })()`);
      await waitCond(`${prefsJs}.composerMode === 'new-claude'`, 'a linked Claude draft');
      await typeDraft('typed as a claude draft');
      const claudeLabel = (await view()).model;
      await openSelector();
      await tapChatGptTab();
      await waitCond(`${prefsJs}.composerMode === 'new-codex'`, 'the Claude draft made a Codex one');
      const switched = await evalJs(`({ box: document.getElementById('composer-input').value, parent: ${prefsJs}.newSessionParentId, model: (document.getElementById('composer-model-label')?.textContent || '').trim() })`);
      assert.deepStrictEqual([switched.box, switched.parent, /GPT Test/.test(switched.model)], ['typed as a claude draft', 'p124-claude', true], `#124 the ChatGPT tab keeps the draft's text and link and puts it on a Codex model: ${JSON.stringify(switched)}`);
      await evalJs(`(() => { document.querySelector('#model-picker-providers [data-picker-provider="claude"]').click(); return true; })()`);
      await waitCond(`${prefsJs}.composerMode === 'new-claude'`, 'back to a Claude draft');
      const back = await evalJs(`({ box: document.getElementById('composer-input').value, parent: ${prefsJs}.newSessionParentId, model: (document.getElementById('composer-model-label')?.textContent || '').trim() })`);
      assert.deepStrictEqual([back.box, back.parent, /GPT/.test(back.model), back.model === claudeLabel], ['typed as a claude draft', 'p124-claude', false, true], `#124 back on the Claude tab the model is Claude's again: ${JSON.stringify(back)} (was ${claudeLabel})`);
      await closeSelector();
      await sent();
      await pressSend();
      const asClaude = sends(await sent());
      assert.deepStrictEqual(asClaude.map((c) => [c.provider, c.newSession, c.parentId, /gpt/i.test(String(c.model || ''))]), [['claude', true, 'p124-claude', false]], `#124 and it goes out as Claude with no Codex model: ${JSON.stringify(asClaude)}`);

      // The ChatGPT tab from Home, with text in Home's box: a Codex draft with that text.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await typeDraft('typed on home, then chatgpt');
      await sleep(600);
      await openSelector();
      await tapChatGptTab();
      await waitCond(`${prefsJs}.composerMode === 'new-codex'`, 'a Codex draft from Home');
      await closeSelector();
      const fromHome = await view();
      assert.deepStrictEqual([fromHome.box, /GPT Test/.test(fromHome.model)], ['typed on home, then chatgpt', true], `#124 the ChatGPT tab on Home makes a Codex draft of Home's text: ${JSON.stringify(fromHome)}`);
      // No recommendation in a Codex draft: the recommender compares Gemini and Claude models, so no strip or card
      // offers to switch the draft to another provider's.
      await typeDraft('refactor the ledger posting module and write the tests for every branch of it');
      await sleep(900);
      await evalJs(`(() => { document.getElementById('composer-model-btn').click(); return true; })()`);
      await waitCond(`(() => { const p = document.getElementById('model-picker-popover'); return Boolean(p && !p.hidden); })()`, 'the selector for Compare');
      await evalJs(`(() => { document.getElementById('btn-model-picker-recommend').click(); return true; })()`);
      await sleep(300);
      const noRec = await evalJs(`(() => {
        const strip = document.getElementById('composer-mismatch-strip');
        const cardEl = document.getElementById('composer-recommend-card');
        return {
          strip: Boolean(strip && !strip.hidden && (strip.textContent || '').trim()),
          card: Boolean(cardEl && !cardEl.hidden && (cardEl.textContent || '').trim()),
          pickerRec: !document.getElementById('model-picker-rec').hidden,
          mode: ${prefsJs}.composerMode,
          toasts: Array.from(document.querySelectorAll('#toast-stack .toast-msg')).map((t) => t.textContent || '').join(' | ')
        };
      })()`);
      assert.deepStrictEqual([noRec.strip, noRec.card, noRec.pickerRec, noRec.mode], [false, false, false, 'new-codex'], `#124 a Codex draft gets no recommendation strip or card: ${JSON.stringify(noRec)}`);
      assert.ok(/Recommendations compare Gemini and Claude/.test(noRec.toasts), `#124 Compare says why: ${noRec.toasts}`);
      await closeSelector();
      await sent();
      await pressSend();
      assert.deepStrictEqual(sends(await sent()).map((c) => [c.provider, c.newSession]), [['codex', true]], '#124 and the draft goes out as Codex');

      // A saved Codex new-session tab at boot: kept while the saved copy of the PCs says one can start, else a reply
      // on a real chat (never another provider's new session).
      const SAVED_TAB = { ...DESKTOP, composerMode: 'new-codex', selectedThreadId: '__new__', lastReplyThreadId: 'p124-claude' };
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, SAVED_TAB);
      await sleep(300);
      const bootKept = await view();
      assert.deepStrictEqual([bootKept.mode, bootKept.sel], ['new-codex', '__new__'], `#124 a saved Codex tab is kept where a PC can start it: ${JSON.stringify(bootKept)}`);
      srv.mockStatePayload = stateWith({ codexPc: false });
      await boot(1440, 900, false, SAVED_TAB);
      await sleep(300);
      const bootDropped = await view();
      assert.deepStrictEqual([bootDropped.mode, bootDropped.sel === '__new__'], ['reply', false], `#124 with no PC to start it the saved tab is a reply on a real chat: ${JSON.stringify(bootDropped)}`);

      // ---- (h) The rest of a session THEO runs: No and Deny on its card, the Inbox card, a model pick, Queue Next ----
      const openRun = async () => {
        await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-codex-run"]').click(); return true; })()`);
        await waitCond(`/An earlier Codex answer/.test(document.getElementById('chat-stream')?.innerText || '')`, 'the runnable Codex session');
      };
      const cardWith = (id) => ({ ...approvalCard, id, approvalId: id });
      const refuses = (c) => c.skipped === true || ['skip', 'reject', 'deny'].includes(c.decision) || (Array.isArray(c.selectedOptionIds) && c.selectedOptionIds.includes('deny'));
      for (const [how, cardId] of [['No', 'codexreq-abc124-1'], ['Deny', 'codexreq-abc124-2']]) {
        srv.mockStatePayload = stateWith({ approvals: [cardWith(cardId)] });
        await boot(1440, 900, false, DESKTOP);
        await openRun();
        await waitCond(`/Allow this command\\?/.test(document.getElementById('chat-question-dock')?.innerText || '')`, `the Codex request for ${how}`);
        await sent();
        if (how === 'No') {
          await evalJs(`(() => { document.querySelector('#chat-question-dock [data-q-opt-toggle][data-opt-idx="2"]').click(); return true; })()`);
          await waitCond(`Boolean(document.querySelector('#chat-question-dock [data-q-submit]:not([disabled])'))`, 'Submit after No');
          await evalJs(`(() => { document.querySelector('#chat-question-dock [data-q-submit]').click(); return true; })()`);
        } else {
          await evalJs(`(() => { document.querySelector('#chat-question-dock [data-q-skip]').click(); return true; })()`);
        }
        await waitCond(`(window.__sent124 || []).some((c) => c.type === 'answerQuestion')`, `the ${how} answer to leave`);
        const refusal = (await sent()).filter((c) => c.type === 'answerQuestion');
        assert.deepStrictEqual(refusal.map((c) => [c.provider, c.approvalId, c.sessionId, refuses(c)]), [['codex', cardId, 'p124-codex-run', true]], `#124 ${how} on the Codex card is a refusal under its own id: ${JSON.stringify(refusal)}`);
        if (how === 'No') assert.deepStrictEqual(refusal[0].selectedOptionIds, ['deny'], '#124 No names its option');
      }
      // The same request in the Inbox: its card takes a choice only (no box for typed words) and answers as Codex.
      const INBOX_CARD = 'codexreq-abc124-3';
      srv.mockStatePayload = stateWith({ approvals: [cardWith(INBOX_CARD)] });
      await boot(1440, 900, false, DESKTOP);
      await waitCond(`document.getElementById('ide-needs-you-row')?.hidden === false`, 'the Needs-you row');
      await evalJs(`(() => { document.getElementById('ide-needs-you-row').click(); return true; })()`);
      await waitCond(`Boolean(document.querySelector('#ide-inbox-detail [data-q-opt-toggle]'))`, 'the Codex request in the Inbox');
      const inboxCard = await evalJs(`(() => {
        const d = document.getElementById('ide-inbox-detail');
        return {
          opts: Array.from(d.querySelectorAll('[data-q-opt-toggle]')).map((b) => (b.textContent || '').replace(/\\s+/g, ' ').trim()),
          writeIn: Boolean(d.querySelector('[data-q-writein-input]')),
          text: d.innerText
        };
      })()`);
      assert.deepStrictEqual([inboxCard.opts.length, inboxCard.writeIn, /echo fake-ran/.test(inboxCard.text)], [3, false, true], `#124 the Inbox card: three choices, the command, no box for typed words: ${JSON.stringify(inboxCard)}`);
      await sent();
      await evalJs(`(() => { document.querySelector('#ide-inbox-detail [data-q-opt-toggle][data-opt-idx="0"]').click(); return true; })()`);
      await waitCond(`Boolean(document.querySelector('#ide-inbox-detail [data-q-submit]:not([disabled])'))`, 'Submit in the Inbox');
      await evalJs(`(() => { document.querySelector('#ide-inbox-detail [data-q-submit]').click(); return true; })()`);
      await waitCond(`(window.__sent124 || []).some((c) => c.type === 'answerQuestion')`, 'the Inbox answer to leave');
      const inboxAnswer = (await sent()).filter((c) => c.type === 'answerQuestion');
      assert.deepStrictEqual(inboxAnswer.map((c) => [c.provider, c.approvalId, c.sessionId, c.isToolPermission, c.selectedOptionIds]), [['codex', INBOX_CARD, 'p124-codex-run', true, ['allow']]], `#124 the Inbox answer names Codex and the request: ${JSON.stringify(inboxAnswer)}`);

      // A model picked for the session, and a message queued behind its running turn, both name Codex.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await openRun();
      await sent();
      await evalJs(`(() => { document.getElementById('composer-model-btn').click(); return true; })()`);
      await waitCond(`(() => { const p = document.getElementById('model-picker-popover'); return Boolean(p && !p.hidden && p.querySelector('[data-select-model-combo="gpt-test-small:low"]')); })()`, 'the session model picker');
      await evalJs(`(() => { document.querySelector('#model-picker-body [data-select-model-combo="gpt-test-small:low"]').click(); return true; })()`);
      await waitCond(`(window.__sent124 || []).some((c) => c.type === 'sessionAction' && c.subAction === 'setModel')`, 'the model pick to leave');
      const picks = (await sent()).filter((c) => c.type === 'sessionAction' && c.subAction === 'setModel');
      assert.deepStrictEqual(picks.map((c) => [c.provider, c.threadId, c.model, c.effort]), [['codex', 'p124-codex-run', 'gpt-test-small', 'low']], `#124 a model picked for a Codex session is sent as Codex: ${JSON.stringify(picks)}`);
      await evalJs(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
      await evalJs(`(() => {
        window.__theoTestWs.handleStreamDelta({ type: 'stream_delta', provider: 'codex', runKey: 'p124-codex-run', threadId: 'p124-codex-run', realThreadId: 'p124-codex-run', deviceId: 'pc-124', deviceName: 'Workstation 124', title: 'A Codex session THEO runs', folder: 'ledger-demo', model: 'GPT Test Small', steerable: true, pendingPermissionCount: 0, toolSteps: [], status: 'working', textDelta: 'Busy.', fullText: 'Busy.' });
        return true;
      })()`);
      await waitCond(`window.__theoTestWs.isSessionActivelyRunning('p124-codex-run')`, 'the Codex session running');
      await typeDraft('queued behind codex 124');
      await sent();
      await pressSend();
      await waitCond(`(window.__sent124 || []).some((c) => c.type === 'queueFollowUp')`, 'Queue Next to leave');
      const queuedCmds = await sent();
      assert.deepStrictEqual(queuedCmds.filter((c) => c.type === 'queueFollowUp').map((c) => [c.provider, c.threadId, c.prompt]), [['codex', 'p124-codex-run', 'queued behind codex 124']], `#124 Queue Next behind a Codex turn names Codex: ${JSON.stringify(queuedCmds)}`);
      assert.strictEqual(sends(queuedCmds).length, 0, '#124 and is not sent as a message');

      // ---- (i) Read-only again after a run; no Stop on a session THEO cannot reach; hostile words stay words ----
      // A session of Codex's own folder shown running: no Stop is drawn for it (a session THEO runs has one).
      const runningState = stateWith();
      for (const r of runningState.rows) if (r.id === 'p124-codex-own' || r.id === 'p124-codex-run') Object.assign(r, { status: 'working', dot: 'running' });
      srv.mockStatePayload = runningState;
      await boot(1440, 900, false, DESKTOP);
      await waitCond(`Boolean(document.querySelector('#ide-sidebar-tree [data-sess-act="stop"][data-id="p124-codex-run"]'))`, 'Stop on the running session THEO runs');
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-sess-act="stop"][data-id="p124-codex-own"]'))`), false, '#124 no Stop on a running session THEO cannot send to');
      // Stop asked for it another way (a shortcut, a command) is refused in words: the row is not drawn as stopped.
      await sent();
      await evalJs(`(async () => { await window.__theoTestWs.stopActiveSession('p124-codex-own'); return true; })()`);
      await sleep(200);
      const notStopped = await evalJs(`(() => {
        const r = (window.__theoTestWs.getState()?.rows || []).find((x) => x.id === 'p124-codex-own');
        return { label: r ? String(r.statusLabel || '') : null, status: r ? r.status : null, toasts: Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map((t) => t.textContent || '').join(' | ') };
      })()`);
      assert.deepStrictEqual([notStopped.label === 'Stopped', notStopped.status, (await sent()).length], [false, 'working', 0], `#124 Stop on a session THEO cannot reach changes and sends nothing: ${JSON.stringify(notStopped)}`);
      assert.ok(/Not stopped\./.test(notStopped.toasts) && !/Stopped session/.test(notStopped.toasts), `#124 and says so: ${notStopped.toasts}`);
      // A live Codex frame for a session, then the PC's word that it is read-only: read-only again.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-codex-own"]').click(); return true; })()`);
      await waitCond(`document.getElementById('chat-composer-form').classList.contains('is-read-only') && ${prefsJs}.selectedThreadId === 'p124-codex-own'`, 'the read-only session');
      await evalJs(`(() => {
        const frame = (extra) => window.__theoTestWs.handleStreamDelta({ type: 'stream_delta', provider: 'codex', runKey: 'p124-codex-own', threadId: 'p124-codex-own', realThreadId: 'p124-codex-own', deviceId: 'pc-124', deviceName: 'Workstation 124', title: 'A Codex session from a terminal', folder: 'ledger-demo', model: 'GPT Test Large', steerable: false, pendingPermissionCount: 0, toolSteps: [], ...extra });
        frame({ status: 'working', textDelta: 'A run.', fullText: 'A run.' });
        const whileRunning = window.__theoTestWs.isReadOnlySession('p124-codex-own');
        frame({ status: 'completed', fullText: 'A run.' });
        window.__ro124 = whileRunning;
        return true;
      })()`);
      assert.strictEqual(await evalJs(`window.__ro124`), false, '#124 a session THEO is running takes messages while it runs');
      await syncTo(stateWith());
      await waitCond(`window.__theoTestWs.isReadOnlySession('p124-codex-own') === true && document.getElementById('chat-composer-form').classList.contains('is-read-only')`, 'read-only again by the PC\'s word');
      // Words from the PC (a model's name, the reason a session is read-only) are shown as words.
      const HOSTILE = '<img src=x onerror="window.__xss124=1">';
      const hostileState = stateWith();
      hostileState.codexModelCatalog = { updatedAt: NOW + 5000, models: [{ id: 'gpt-test-large', model: 'gpt-test-large', label: `${HOSTILE}Big`, description: HOSTILE, isDefault: true, efforts: ['low'], defaultEffort: 'low' }] };
      srv.mockStatePayload = hostileState;
      srv.mockThreadHandler = (sp) => (sp.get('id') === 'p124-codex-own' ? thread('p124-codex-own', 'A Codex session from a terminal', { readOnly: true, readOnlyReason: `${HOSTILE} read-only for this reason` }) : null);
      await boot(1440, 900, false, DESKTOP);
      await waitCond(`window.__theoTestWs.canStartProviderSession('codex') === true`, 'Codex can start for the hostile list');
      await startCodexDraft();
      await evalJs(`(() => { document.getElementById('composer-model-btn').click(); return true; })()`);
      await waitCond(`(() => { const p = document.getElementById('model-picker-popover'); return Boolean(p && !p.hidden && p.querySelector('[data-select-ai-model]')); })()`, 'the picker with the hostile list');
      const hostilePicker = await evalJs(`({ imgs: document.querySelectorAll('img[src="x"]').length, ran: window.__xss124 === 1, shown: (document.getElementById('model-picker-body').innerText || '').includes('<img') })`);
      assert.deepStrictEqual(hostilePicker, { imgs: 0, ran: false, shown: true }, `#124 a model's name from the PC is shown as words: ${JSON.stringify(hostilePicker)}`);
      await evalJs(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p124-codex-own"]').click(); return true; })()`);
      await waitCond(`(document.getElementById('composer-readonly-note')?.innerText || '').includes('read-only for this reason')`, 'the hostile reason');
      const hostileNote = await evalJs(`({ imgs: document.querySelectorAll('img[src="x"]').length, ran: window.__xss124 === 1, shown: (document.getElementById('composer-readonly-note').innerText || '').includes('<img') })`);
      assert.deepStrictEqual(hostileNote, { imgs: 0, ran: false, shown: true }, `#124 the PC's reason is shown as words: ${JSON.stringify(hostileNote)}`);
      srv.mockThreadHandler = (sp) => {
        const id = sp.get('id');
        if (id === 'p124-codex-run') return thread(id, 'A Codex session THEO runs', { readOnly: false });
        return null;
      };

      // ---- (a) again, on the phone: + New Session, then ChatGPT in the Model Selector, all inside the screen ----
      srv.mockStatePayload = stateWith();
      await boot(390, 844, true, { activeTab: 'sessions', theme: 'dark', themeUserSet: true, selectedThreadId: '__home__', sessProvider: 'all' });
      await waitCond(`(() => { const b = document.getElementById('btn-sess-new-session'); return Boolean(b && !b.hidden && b.offsetParent !== null); })()`, 'the phone + New Session');
      await newSessionDraft();
      await openSelector();
      await tapChatGptTab();
      await waitCond(`${PREFS_JS}.composerMode === 'new-codex' && Boolean(document.querySelector('#model-picker-body [data-select-ai-model]'))`, 'the phone Codex draft with Codex models');
      await sleep(300);
      const phone = await evalJs(`(() => {
        const pop = document.getElementById('model-picker-popover').getBoundingClientRect();
        const tabs = Array.from(document.querySelectorAll('#model-picker-providers [data-picker-provider]')).map((b) => {
          const r = b.getBoundingClientRect();
          return { prov: b.dataset.pickerProvider, on: b.getAttribute('aria-selected') === 'true', inside: r.left >= -0.5 && r.right <= window.innerWidth + 0.5 };
        });
        return {
          tabs,
          popInside: pop.left >= -0.5 && pop.right <= window.innerWidth + 0.5,
          models: Array.from(document.querySelectorAll('#model-picker-body [data-select-ai-model]')).map((b) => b.dataset.selectAiModel),
          rec: !document.getElementById('model-picker-rec').hidden,
          overflow: document.documentElement.scrollWidth > window.innerWidth
        };
      })()`);
      assert.strictEqual(phone.rec, false, `#124 a Codex draft gets no recommendation of another provider's model, right after the tab is tapped: ${JSON.stringify(phone)}`);
      assert.deepStrictEqual([phone.tabs.map((t) => [t.prov, t.on, t.inside]), phone.popInside, phone.models, phone.overflow], [[['codex', true, true], ['claude', false, true], ['antigravity', false, true]], true, ['gpt-test-large', 'gpt-test-small'], false], `#124 the phone's selector holds the three tabs and Codex's models inside 390 px: ${JSON.stringify(phone)}`);
      await shot('codex-model-selector-phone.png');
      await closeSelector();

      console.log(
        '[PASS] Adversarial #124: Codex sessions are started and steered: the Model Selector\'s ChatGPT tab starts a ' +
          'Codex draft only with a Codex account and a PC that runs Codex, and says why otherwise (desktop and a 390 px ' +
          'phone); a new session with Codex\'s own model list goes out as Codex; its run streams as a Codex session that takes messages, with Steer and Stop naming ' +
          'Codex; a request is answered under its own id as Codex; a session its PC cannot send to stays read-only with ' +
          'the PC\'s reason and nothing for it leaves the phone; the command table is the PC\'s own; a Codex draft ' +
          'stays Codex\'s (on Home, when its PC goes away, at boot) and is never sent as another provider; a PC that ' +
          'is off or not the one chosen starts no Codex session, another connected one takes the session; No, Deny, the ' +
          'Inbox card, a model pick and Queue Next name Codex; no Stop on a session THEO cannot reach; words from ' +
          'the PC stay words'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        delete window.__THEO_TEST_QUARANTINE_RES;
        delete window.__sent124;
        delete window.__noId124;
        if (window.__RealWs124) { window.WebSocket = window.__RealWs124; delete window.__RealWs124; }
        delete window.__ws124;
        delete window.__THEO_MOCK_BRIDGE_TOKEN;
        window.__THEO_ALLOW_MOCK_WS = false;
        localStorage.removeItem('theo_session_start_devices_v1');
        delete window.__ro124;
        document.documentElement.style.removeProperty('--ide-sidebar-w');
        document.documentElement.classList.remove('sidebar-narrow');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
