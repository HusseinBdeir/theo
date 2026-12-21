'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #137: a Codex session's ask level and a new session's Codex account are chosen on the phone (owner
// 2026-12-13: "Choose how much a Codex session asks" and "Pick the Codex account for a new session").
//   (a) the pill's command has its own row, the same on the phone as on the PC;
//   (b) a new Codex draft: the composer pill (Full access by default, the owner's word: "all commands should be
//       allowed for chatgpt"), its menu of four levels with what each means and what the no-ask levels are not, and
//       the account pills as buttons; a pick of either sends nothing by itself, and the first message
//       names the account picked and the level shown;
//   (c) a session that exists: the pill shows its PC's word; a pick goes to the PC as its own command and the pill
//       shows the PC's answer (the level it will run at, with why when that is not the one picked); a refusal puts
//       the pill back; a message never names a level, and one typed right after a pick waits for the pick;
//   (d) no pill where no choice can be made: a read-only Codex session, a Codex session of a PC on a build before the
//       levels, another provider's session, a draft on a PC that takes no level (its message then names none);
//   (e) an account picked and then signed out is not named: the message starts on the active one, as the pills show;
//   (f) a locked app opens no menu; words from the PC are shown as words; on a phone setup identifies the level and its menu
//       is a sheet inside the screen.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const NOW = Date.now();
    const PC = { id: 'pc-137', name: 'Workstation 137' };
    const ACCT_A = 'codex:first137@example.com';
    const ACCT_B = 'codex:second137@example.com';
    const TOO_WIDE = 'Codex still asks each time here: this session\'s folder is too wide to work in freely. Start a session in a project folder to use "Work in folder".';
    const card = (prov, email, plan, extra = {}) => ({
      id: `${prov}:${email}`,
      provider: prov,
      label: { antigravity: 'Antigravity', claude: 'Claude Code', codex: 'Codex' }[prov],
      active: true,
      collapsed: false,
      addedAt: NOW - 86400000,
      account: { name: email.split('@')[0], email, plan, available: true, signedOut: false },
      usage: null,
      usageMessage: '',
      ...extra
    });
    const providerOf = (prov, cards) => ({ id: prov, label: cards[0].label, account: cards[0].account, usage: null, usageMessage: '', accounts: cards });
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
    const stateWith = ({ levels = true, second = true, rows = null } = {}) => ({
      ok: true,
      groups: [],
      device: { ...PC, capabilities: ['antigravity', 'claude', 'codex'] },
      devices: [{ ...PC, online: true, local: true, capabilities: ['antigravity', 'claude', 'codex'] }],
      rows: rows || [
        row('p137-claude', 'claude', 'A Claude session 137', {sessionAccess:'full'}),
        row('p137-agy', 'antigravity', 'An Antigravity session 137', {sessionAccess:'full'}),
        row('p137-run', 'codex', 'A Codex session THEO runs 137', { readOnly: false, codexAccess: 'ask', accountMark: { exact: true, label: 'Work', accountId: ACCT_A, selection: 'pinned' } }),
        row('p137-wide', 'codex', 'A Codex session in a wide folder 137', { readOnly: false, codexAccess: 'ask', codexAccessNote: TOO_WIDE, folder: '<img src=x onerror="window.__xss137=1">' }),
        row('p137-own', 'codex', 'A Codex session from a terminal 137', { readOnly: true }),
        row('p137-old', 'codex', 'A Codex session of an older PC 137', { readOnly: false }),
        row('p137-full', 'codex', 'A Codex session at the default 137', { readOnly: false, codexAccess: 'full' })
      ],
      approvals: [],
      topSessions: [],
      providers: {
        antigravity: providerOf('antigravity', [card('antigravity', 'agy137@example.com', 'Google AI Pro')]),
        claude: providerOf('claude', [card('claude', 'claude137@example.com', 'Claude Max')]),
        codex: providerOf('codex', [
          card('codex', 'first137@example.com', 'ChatGPT Plus', { nickname: 'longmanufacturingusername137' }),
          ...(second ? [card('codex', 'second137@example.com', 'ChatGPT Pro', { active: false, nickname: 'Personal' })] : [])
        ])
      },
      codexModelCatalog: {
        updatedAt: NOW,
        models: [{ id: 'gpt-test-large', model: 'gpt-test-large', label: 'GPT Test Large', description: 'The big one', isDefault: true, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }],
        ...(levels ? { accessLevels: ['full', 'ask', 'folder', 'read', 'made-up'] } : {})
      }
    });
    const thread = (id, title, extra = {}) => ({
      id,
      provider: 'codex',
      title,
      folder: 'ledger-demo',
      model: 'gpt-test-large',
      status: 'idle',
      updatedAt: NOW - 1000,
      readOnly: false,
      messages: [
        { id: `${id}-u1`, role: 'user', text: 'An earlier question 137', createdAt: new Date(NOW - 5000).toISOString(), status: 'DONE', toolCalls: [] },
        { id: `${id}-a1`, role: 'assistant', text: `An earlier answer in ${id}.`, createdAt: new Date(NOW - 4000).toISOString(), status: 'DONE', toolCalls: [] }
      ],
      ...extra
    });
    srv.mockThreadHandler = (sp) => {
      const id = sp.get('id');
      if (id === 'p137-run') return thread(id, 'A Codex session THEO runs 137', { codexAccess: 'ask' });
      if (id === 'p137-wide') return thread(id, 'A Codex session in a wide folder 137', { codexAccess: 'ask', codexAccessNote: TOO_WIDE });
      if (id === 'p137-own') return thread(id, 'A Codex session from a terminal 137', { readOnly: true });
      if (id === 'p137-old') return thread(id, 'A Codex session of an older PC 137');
      if (id === 'p137-full') return thread(id, 'A Codex session at the default 137', { codexAccess: 'full' });
      if (id === 'p137-agy') return { ...thread(id, 'An Antigravity session 137'), provider:'antigravity' };
      if (id === 'p137-claude') return { ...thread(id, 'A Claude session 137'), provider: 'claude' };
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
      throw new Error(`Adversarial #137 timeout: ${label}`);
    };
    const boot = async (width, height, mobile, prefs) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, prefs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        // The prior desktop account move is waiting for a host receipt. A
        // fresh phone fixture starts from its own confirmed account mark.
        if (${mobile}) sessionStorage.removeItem('theo.pendingCodexMoves.v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(prefs)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState())`, 'boot state');
      // What the PC answers the pill's command with is set per step (`__pill137`); every command is recorded with
      // the moment it left and the moment it was answered.
      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__sent137 = [];
        window.__pill137 = null;
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          const { attachments, ...plain } = cmd || {};
          const rec = { ...JSON.parse(JSON.stringify(plain)), leftAt: performance.now(), answeredAt: 0 };
          window.__sent137.push(rec);
          if (cmd && cmd.type === 'sessionAction' && ['setSessionAccess','setCodexAccess'].includes(cmd.subAction)) {
            const plan = window.__pill137 || {};
            if (plan.delayMs) await new Promise((r) => setTimeout(r, plan.delayMs));
            rec.answeredAt = performance.now();
            if (plan.refuse) return { ok: false, noRetry: true, error: plan.refuse };
            if (plan.noLink) return { ok: false, mode: 'no_live_link' };
            if (plan.noAnswer) return { ok: true, mode: 'quarantined' };
            return { ok: true, mode: 'quarantined', out: { ok: true, subAction: cmd.subAction, provider: cmd.provider, id: cmd.id, access: plan.access || cmd.access, wanted: cmd.access, ...(plan.note ? { note: plan.note } : {}), running: Boolean(plan.running) } };
          }
          rec.answeredAt = performance.now();
          return { ok: true, mode: 'quarantined', ...(cmd && cmd.type === 'send' && cmd.newSession ? { id: 'p137-new', threadId: 'p137-new', provider: 'codex' } : {}) };
        };
        return true;
      })()`);
      await evalJs(`(() => window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true)()`);
      await waitCond(`(window.__theoTestWs.getState()?.rows || []).length > 0`, 'rows from the PC');
    };
    const sent = async () => {
      await sleep(250);
      return evalJs(`(() => { const s = (window.__sent137 || []).slice(); if (window.__sent137) window.__sent137.length = 0; return s; })()`);
    };
    const DESKTOP = { activeTab: 'chat', theme: 'dark', themeUserSet: true, selectedThreadId: '__home__', sidebarProvider: 'all' };
    const PREFS_JS = `window.__theoTestWs.getModelRecommenderApi().getPrefs()`;
    const toastsJs = `Array.from(document.querySelectorAll('#toast-stack .toast-msg')).map((t) => t.textContent || '').join(' | ')`;
    // The pill as the owner sees it: shown or not, its words, its tone.
    const pill = () =>
      evalJs(`(() => {
        const b = document.getElementById('composer-codex-access-btn');
        const shown = Boolean(b && !b.hidden && b.offsetParent !== null);
        const vis = (sel) => { const el = b && b.querySelector(sel); return Boolean(el && getComputedStyle(el).display !== 'none'); };
        return {
          shown,
          level: shown ? b.dataset.curCodexAccess : '',
          long: shown ? (b.querySelector('.agy-mode-long')?.textContent || '') : '',
          short: shown ? (b.querySelector('.agy-mode-short')?.textContent || '') : '',
          longShown: shown && vis('.agy-mode-long'),
          shortShown: shown && vis('.agy-mode-short'),
          cls: shown ? ['is-full', 'is-ask', 'is-folder', 'is-read'].filter((c) => b.classList.contains(c)).join(',') : '',
          tip: shown ? b.dataset.microTip || '' : '',
          claude: (() => { const c = document.getElementById('composer-claude-mode-btn'); return Boolean(c && !c.hidden && c.offsetParent !== null); })(),
          agy: (() => { const a = document.getElementById('composer-agy-mode-btn'); return Boolean(a && !a.hidden && a.offsetParent !== null); })()
        };
      })()`);
    const menu = () =>
      evalJs(`(() => {
        const m = document.getElementById('ide-context-menu');
        const open = Boolean(m && !m.hidden && m.querySelector('[data-codex-access-set]'));
        if (!open) return { open: false };
        const box = m.getBoundingClientRect();
        return {
          open: true,
          sheet: m.classList.contains('is-phone-sheet'),
          inside: box.left >= -0.5 && box.top >= -0.5 && box.right <= window.innerWidth + 0.5 && box.bottom <= window.innerHeight + 0.5,
          head: m.querySelector('.ctx-access-head')?.textContent || '',
          items: Array.from(m.querySelectorAll('[data-codex-access-set]')).map((b) => [b.dataset.codexAccessSet, b.querySelector('.ctx-access-title')?.textContent || '', b.querySelector('.ctx-access-desc')?.textContent || '', b.getAttribute('aria-checked')]),
          note: m.querySelector('.ctx-access-note')?.textContent || '',
          limit: m.querySelector('.ctx-access-limit')?.textContent || '',
          elements: m.querySelectorAll('img, script, iframe').length
        };
      })()`);
    const tapPill = async () => {
      await evalJs(`(() => { document.getElementById('composer-codex-access-btn').click(); return true; })()`);
      await sleep(80);
    };
    const pick = async (level) => {
      if (!(await menu()).open) await tapPill();
      await waitCond(`Boolean(document.querySelector('#ide-context-menu [data-codex-access-set="${level}"]'))`, `the menu's ${level} row`);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-codex-access-set="${level}"]').click(); return true; })()`);
      await sleep(120);
    };
    const openSession = async (id, words) => {
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${id}"]').click(); return true; })()`);
      await waitCond(`${JSON.stringify(words)}.length === 0 || (document.getElementById('chat-stream')?.innerText || '').includes(${JSON.stringify(words)})`, `session ${id} open`);
      await sleep(120);
    };
    const newCodexDraft = async () => {
      await evalJs(`(() => {
        const rail = document.getElementById('rail-new-session');
        const btn = rail && !rail.hidden && rail.offsetParent !== null ? rail : document.getElementById('btn-sess-new-session');
        btn.click();
        return true;
      })()`);
      await waitCond(`/^new-/.test(${PREFS_JS}.composerMode || '')`, 'a new-session draft');
      await evalJs(`(() => { const p = document.getElementById('model-picker-popover'); if (!p || p.hidden) document.getElementById('composer-model-btn').click(); return true; })()`);
      await waitCond(`Boolean(document.querySelector('#model-picker-providers [data-picker-provider="codex"]'))`, 'the Model Selector');
      await evalJs(`(() => { document.querySelector('#model-picker-providers [data-picker-provider="codex"]').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-codex'`, 'the Codex draft');
    };
    const checkAuto = async (active) => {
      const state = await evalJs(`(() => {
        const btn = document.querySelector('#model-picker-accounts [data-picker-clear-account="codex"]');
        return btn && [btn.offsetWidth > 0, btn.classList.contains('active'), btn.getAttribute('aria-pressed')];
      })()`);
      assert.deepStrictEqual(state, [true, active, String(active)], '#137 Auto is visible and reflects the account pin');
    };
    const acctPills = () =>
      evalJs(`Array.from(document.querySelectorAll('#model-picker-accounts .vs-model-acct-pill')).map((el) => ({ id: el.dataset.pickerSelectCodexAccount || '', tag: el.tagName, text: (el.textContent || '').trim(), active: el.classList.contains('active'), pressed: el.getAttribute('aria-pressed') }))`);
    const closeSelector = async () => {
      await evalJs(`(() => { const p = document.getElementById('model-picker-popover'); if (p && !p.hidden) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; })()`);
      await sleep(80);
    };
    const typeAndSend = (words) =>
      evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = ${JSON.stringify(words)};
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })()`);

    try {
      // ---- (a) The pill's command has its own row ----
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      const keys = await evalJs(`[
        window.__theoTestWs.commandFeatureKey({ type: 'sessionAction', subAction: 'setCodexAccess', action: 'setCodexAccess' }),
        window.__theoTestWs.commandFeatureKey({ type: 'sessionAction', action: 'setCodexAccess' }),
        window.__theoTestWs.commandFeatureKey({ type: 'sessionAction', subAction: 'setCodexAccess', action: 'compact' })
      ]`);
      assert.deepStrictEqual(keys, ['composer_mode_pill', 'composer_mode_pill', ''], `#137 the pill's command reads its own row: ${JSON.stringify(keys)}`);

      // ---- (b) A new Codex draft: the pill, its menu, the account pills ----
      await newCodexDraft();
      await checkAuto(true);
      const accts0 = await acctPills();
      assert.ok(accts0.every((acct) => !acct.text.includes('Default')), '#137 the host login is not a routing choice');
      assert.ok(await evalJs(`(() => {
        const [long, short] = document.querySelectorAll('#model-picker-accounts .vs-model-acct-name');
        return parseFloat(getComputedStyle(long).fontSize) < parseFloat(getComputedStyle(short).fontSize)
          && long.scrollWidth > long.clientWidth && long.closest('button').dataset.microTip.includes(long.textContent);
      })()`), '#137 a long account name shrinks and keeps its full tooltip');
      assert.deepStrictEqual(
        accts0.map((a) => [a.id, a.tag, a.active, a.pressed]),
        [[ACCT_A, 'BUTTON', false, 'false'], [ACCT_B, 'BUTTON', false, 'false']],
        `#137 a Codex draft's account pills are buttons, neither marked in Auto: ${JSON.stringify(accts0)}`
      );
      assert.ok(/Personal/.test(accts0[1].text), `#137 a standby is named by its label: ${JSON.stringify(accts0)}`);
      await sent();
      await evalJs(`(() => { document.querySelector('#model-picker-accounts [data-picker-select-codex-account="${ACCT_B}"]').click(); return true; })()`);
      await sleep(150);
      await checkAuto(false);
      const accts1 = await acctPills();
      assert.deepStrictEqual(accts1.map((a) => [a.id, a.active, a.pressed]), [[ACCT_A, false, 'false'], [ACCT_B, true, 'true']], `#137 the picked account is the one marked: ${JSON.stringify(accts1)}`);
      await evalJs(`document.querySelector('#model-picker-accounts [data-picker-clear-account="codex"]').click()`);
      await checkAuto(true);
      assert.deepStrictEqual(await acctPills(), accts0, '#137 Auto removes the manual selection');
      assert.ok(!await evalJs(`window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride()?.accountId`));
      await evalJs(`document.querySelector('#model-picker-accounts [data-picker-select-codex-account="${ACCT_B}"]').click()`);
      await checkAuto(false);
      const pickState = await evalJs(`({ ov: window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride(), mode: ${PREFS_JS}.composerMode, toasts: ${toastsJs}, popOpen: document.getElementById('model-picker-popover').hidden === false })`);
      assert.deepStrictEqual([pickState.ov?.provider, pickState.ov?.accountId, pickState.mode, pickState.popOpen], ['codex', ACCT_B, 'new-codex', true], `#137 the pick is kept on the draft, which stays a Codex draft: ${JSON.stringify(pickState)}`);
      assert.ok(/starts on Personal \(Codex\); the active account stays as it is/.test(pickState.toasts), `#137 and says what it does: ${pickState.toasts}`);
      assert.deepStrictEqual(await sent(), [], '#137 picking an account sends nothing (no switch of the active account)');
      await closeSelector();

      const p0 = await pill();
      assert.deepStrictEqual([p0.shown, p0.level, p0.long, p0.cls, p0.claude, p0.agy], [true, 'full', 'Full access', 'is-full', false, false], `#137 a new Codex draft has its own pill, Full access first (the owner's default), and no other provider's: ${JSON.stringify(p0)}`);
      await tapPill();
      const m0 = await menu();
      assert.deepStrictEqual([m0.open, m0.sheet, m0.inside, m0.head], [true, false, true, 'How much Codex asks'], `#137 the pill opens its menu: ${JSON.stringify(m0)}`);
      assert.deepStrictEqual(m0.items.map((i) => [i[0], i[1], i[3]]), [['full', 'Full access', 'true'], ['ask', 'Ask each time', 'false'], ['folder', 'Work in folder', 'false'], ['read', 'Read only', 'false']], `#137 four levels, the one in use marked: ${JSON.stringify(m0.items)}`);
      const [dFull, dAsk, dFolder, dRead] = m0.items.map((i) => i[2]);
      assert.ok(m0.items.every((i) => i[2].length > 20) && /every command without asking, anywhere on this PC/.test(dFull) && /asks before each command/.test(dAsk) && /keeps their writes inside/.test(dFolder) && /blocks their file writes/.test(dRead), `#137 each says what it means: ${JSON.stringify(m0.items)}`);
      // And what it does not do: the two sandboxed levels still read files and reach the network, and neither
      // promises that nothing on the PC can change.
      assert.ok(/still asks/.test(dFolder) && [dFolder, dRead].every((d) => /without asking/.test(d) && /use the network/.test(d) && /read (other|your) files/.test(d) && !/cannot change|changes nothing/.test(d)), `#137 the sandboxed levels say what they leave open: ${JSON.stringify(m0.items)}`);
      // The menu never promises a wall: the levels that stop asking guard against accidents (owner 2026-12-14).
      assert.ok(/guard against accidents/.test(m0.limit) && /not a security wall/.test(m0.limit) && /read your files, use the network and reach other programs on this PC, THEO included, which can run anything/.test(m0.limit), `#137 the menu says what the sandboxed levels are not: ${m0.limit}`);
      await tapPill();
      assert.strictEqual((await menu()).open, false, '#137 a second tap on the pill closes its menu');
      await pick('folder');
      const p1 = await pill();
      assert.deepStrictEqual([p1.level, p1.long, p1.cls, (await menu()).open], ['folder', 'Work in folder', 'is-folder', false], `#137 the pill shows the level picked: ${JSON.stringify(p1)}`);
      const draftPick = await evalJs(`({ saved: ${PREFS_JS}.codexAccessMode, stored: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').codexAccessMode, toasts: ${toastsJs} })`);
      assert.deepStrictEqual([draftPick.saved, draftPick.stored], ['folder', 'folder'], `#137 a draft's level is kept on this device: ${JSON.stringify(draftPick)}`);
      assert.ok(/Work in folder: Codex runs commands without asking\. Its sandbox keeps their writes inside/.test(draftPick.toasts) && !/cannot change/.test(draftPick.toasts), `#137 the pick says what it means: ${draftPick.toasts}`);
      assert.deepStrictEqual(await sent(), [], '#137 a draft\'s level sends nothing by itself');
      await shot('codex-access-pill-desktop.png');
      await tapPill();
      await shot('codex-access-menu-desktop.png');
      await tapPill();

      // The first message names the account picked and the level shown.
      await typeAndSend('start a codex session 137');
      const first = (await sent()).filter((c) => c.type === 'send');
      assert.strictEqual(first.length, 1, `#137 one message went out: ${JSON.stringify(first)}`);
      assert.deepStrictEqual(
        [first[0].provider, first[0].newSession, first[0].accountId, first[0].codexAccess, first[0].expectOwnFolder, first[0].prompt, first[0].targetDeviceId],
        ['codex', true, ACCT_B, 'folder', undefined, 'start a codex session 137', PC.id],
        `#137 the new session's message names its account and its level: ${JSON.stringify(first[0])}`
      );
      const afterSend = await pill();
      assert.deepStrictEqual([afterSend.shown, afterSend.level], [true, 'folder'], `#137 the session just started shows the level it was sent with: ${JSON.stringify(afterSend)}`);

      // ---- (c) A session that exists ----
      await openSession('p137-run', 'An earlier answer in p137-run.');
      const r0 = await pill();
      assert.deepStrictEqual([r0.shown, r0.level, r0.long], [true, 'ask', 'Ask each time'], `#137 a session shows its PC's level: ${JSON.stringify(r0)}`);
      await sent();
      await pick('read');
      const setRead = (await sent()).filter((c) => c.type === 'sessionAction');
      assert.deepStrictEqual(
        setRead.map((c) => [c.subAction, c.action, c.threadId, c.sessionId, c.provider, c.access, c.targetDeviceId, c.liveOnly]),
        [['setCodexAccess', 'setCodexAccess', 'p137-run', 'p137-run', 'codex', 'read', PC.id, true]],
        `#137 the pick goes to the PC as its own command, over a live link only: ${JSON.stringify(setRead)}`
      );
      const r1 = await pill();
      assert.deepStrictEqual([r1.level, r1.long, r1.cls], ['read', 'Read only', 'is-read'], `#137 the pill shows the PC's answer: ${JSON.stringify(r1)}`);
      // A list from the PC that still says the old level (it left before the pick arrived) does not flip the pill back.
      await evalJs(`(() => window.__theoTestWs.syncData({ force: true }))()`);
      await sleep(250);
      assert.strictEqual((await pill()).level, 'read', '#137 an older list does not undo a pick the PC just took');
      // A message typed right after a pick waits for the pick (the PC hears the level first), and never names a
      // level or an account itself.
      await evalJs(`(() => { window.__pill137 = { delayMs: 500 }; return true; })()`);
      await pick('folder');
      await typeAndSend('right after the pick 137');
      await sleep(900);
      const order = (await sent()).filter((c) => c.type === 'send' || c.type === 'queueFollowUp' || c.subAction === 'setCodexAccess');
      assert.deepStrictEqual(order.map((c) => c.subAction || c.type), ['setCodexAccess', 'send'], `#137 both went out, the pick first: ${JSON.stringify(order)}`);
      assert.ok(order[1].leftAt >= order[0].answeredAt && order[0].answeredAt > 0, `#137 the message left only once the PC had answered the pick: ${JSON.stringify(order.map((c) => [c.leftAt, c.answeredAt]))}`);
      assert.deepStrictEqual([order[1].provider, order[1].threadId, order[1].newSession, 'codexAccess' in order[1], order[1].accountId], ['codex', 'p137-run', false, false, undefined], `#137 a message to a session names no level and no account: ${JSON.stringify(order[1])}`);
      assert.strictEqual((await pill()).level, 'folder');

      // A pick the PC does not take holds back the message typed right after it: it would run at the level the owner
      // had just moved away from. Nothing is sent or queued, and the words stay in the box.
      for (const plan of [{ refuse: 'THEO could not save that choice on this PC.', delayMs: 300 }, { noLink: true, delayMs: 300 }, { noAnswer: true, delayMs: 300 }]) {
        await evalJs(`((plan) => { window.__pill137 = plan; for (const t of document.querySelectorAll('#toast-stack .toast-msg')) t.remove(); return true; })(${JSON.stringify(plan)})`);
        await pick('read');
        await typeAndSend('must not go out 137');
        await sleep(700);
        const held = (await sent()).filter((c) => c.type === 'send' || c.type === 'queueFollowUp');
        const box = await evalJs(`({ text: document.getElementById('composer-input').value, toasts: ${toastsJs} })`);
        // (The pill goes back to the PC's own list, which on this stand-in PC still says Ask each time.)
        assert.deepStrictEqual([held, box.text, (await pill()).level], [[], 'must not go out 137', 'ask'], `#137 with ${JSON.stringify(plan)} the message is held back and the pill shows the PC's word: ${JSON.stringify({ held, box })}`);
        assert.ok(/did not change, so your message was not sent/.test(box.toasts), `#137 and the owner is told: ${box.toasts}`);
      }
      await evalJs(`(() => { const inp = document.getElementById('composer-input'); inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

      // A turn that is running keeps its level: the pick says it applies from the next message.
      await evalJs(`(() => { window.__pill137 = { running: true }; for (const t of document.querySelectorAll('#toast-stack .toast-msg')) t.remove(); return true; })()`);
      await pick('folder');
      await sleep(200);
      assert.ok(/Work in folder: .*From the next message\./.test(await evalJs(toastsJs)), `#137 a pick during a turn says when it applies: ${await evalJs(toastsJs)}`);

      // A refusal puts the pill back and says why.
      await evalJs(`(() => { window.__pill137 = { refuse: 'THEO could not save that choice on this PC.' }; return true; })()`);
      await pick('read');
      await sleep(250);
      const refused = await pill();
      assert.deepStrictEqual([refused.level, /could not save that choice/.test(await evalJs(toastsJs))], ['ask', true], `#137 a refused pick puts the pill back and says why: ${JSON.stringify(refused)}`);
      // No live link to the PC, or an answer that names no level (a PC on an older build): the pill stays on the
      // PC's word. A pick is never left to land later.
      for (const [plan, words] of [[{ noLink: true }, /not reachable right now/], [{ noAnswer: true }, /Could not change how much this session asks/]]) {
        await evalJs(`((plan) => { window.__pill137 = plan; for (const t of document.querySelectorAll('#toast-stack .toast-msg')) t.remove(); return true; })(${JSON.stringify(plan)})`);
        await pick('folder');
        await sleep(250);
        const kept = await pill();
        assert.deepStrictEqual([kept.level, words.test(await evalJs(toastsJs))], ['ask', true], `#137 with ${JSON.stringify(plan)} the pill stays on the PC's word and says why: ${JSON.stringify(kept)} ${await evalJs(toastsJs)}`);
      }

      // "Work in folder" in a folder too wide for it: the PC answers Ask each time and why; the pill shows that.
      await openSession('p137-wide', 'An earlier answer in p137-wide.');
      const w0 = await pill();
      assert.deepStrictEqual([w0.level, w0.tip], ['ask', TOO_WIDE], `#137 a level held back says why on the pill: ${JSON.stringify(w0)}`);
      await tapPill();
      const wm = await menu();
      assert.deepStrictEqual([wm.note, wm.elements], [TOO_WIDE, 0], `#137 and in its menu, as words: ${JSON.stringify(wm)}`);
      assert.ok(wm.items[2][2].includes('<img src=x onerror='), `#137 a folder name from the PC is shown as words: ${JSON.stringify(wm.items[2])}`);
      await evalJs(`(() => { window.__pill137 = { access: 'ask', note: ${JSON.stringify(TOO_WIDE)} }; for (const t of document.querySelectorAll('#toast-stack .toast-msg')) t.remove(); return true; })()`);
      await sent();
      await pick('folder');
      await sleep(250);
      const w1 = await pill();
      const wideSent = (await sent()).filter((c) => c.subAction === 'setCodexAccess');
      assert.deepStrictEqual([wideSent.map((c) => [c.sessionId, c.access]), w1.level, w1.tip, (await evalJs(toastsJs)).includes('too wide')], [[['p137-wide', 'folder']], 'ask', TOO_WIDE, true], `#137 the pill shows the level the PC will run, with why: ${JSON.stringify({ wideSent, w1 })}`);
      assert.strictEqual(await evalJs(`window.__xss137 || 0`), 0, '#137 nothing from the PC ran as markup');

      // A session at the default reads Full access, and the pill restricts it like any other pick.
      await evalJs(`(() => { window.__pill137 = null; return true; })()`);
      await openSession('p137-full', 'An earlier answer in p137-full.');
      const f0 = await pill();
      assert.deepStrictEqual([f0.shown, f0.level, f0.long, f0.cls], [true, 'full', 'Full access', 'is-full'], `#137 a session at the default shows Full access: ${JSON.stringify(f0)}`);
      await sent();
      await pick('ask');
      const fullToAsk = (await sent()).filter((c) => c.subAction === 'setCodexAccess');
      assert.deepStrictEqual([fullToAsk.map((c) => [c.sessionId, c.access, c.liveOnly]), (await pill()).level], [[['p137-full', 'ask', true]], 'ask'], `#137 the pill restricts a session at the default: ${JSON.stringify(fullToAsk)}`);

      // ---- (d) No pill where no choice can be made ----
      await evalJs(`(() => { window.__pill137 = null; return true; })()`);
      for (const [id, words, what] of [
        ['p137-own', 'An earlier answer in p137-own.', 'a read-only Codex session'],
        ['p137-old', 'An earlier answer in p137-old.', 'a Codex session of a PC on a build before the levels']
      ]) {
        await openSession(id, words);
        const none = await pill();
        assert.deepStrictEqual([none.shown, none.claude, none.agy], [false, false, false], `#137 ${what} has no pill: ${JSON.stringify(none)}`);
      }
      await openSession('p137-claude', 'An earlier answer in p137-claude.');
      const onClaude = await pill();
      assert.deepStrictEqual([onClaude.shown, onClaude.claude], [false, true], `#137 a Claude session keeps its own pill and has no Codex one: ${JSON.stringify(onClaude)}`);
      await evalJs('window.__pill137 = null');
      for (const [provider, id] of [['claude','p137-claude'], ['antigravity','p137-agy']]) {
        if (id === 'p137-agy') await openSession(id, 'An earlier answer in p137-agy.');
        const selector = '[data-session-access-open="'+provider+'"]';
        assert.match(await evalJs(`document.querySelector('${selector}').innerText`), /Full access/);
        await evalJs(`document.querySelector('${selector}').click()`);
        await evalJs(`document.querySelector('[data-session-access-set="auto"]').click()`);
        await sleep(160);
        assert.match(await evalJs(`document.querySelector('${selector}').innerText`), /Auto/);
        const writes = (await sent()).filter(c => ['setSessionAccess','setClaudePermissionMode'].includes(c.subAction || c.type));
        assert.deepStrictEqual(writes.map(c => [c.sessionId,c.provider,c.access,c.targetDeviceId,c.liveOnly]), [[id,provider,'auto',PC.id,true]]);
      }
      // The command itself is refused for a session THEO only reads, whatever calls it.
      const forced = await evalJs(`window.__theoTestWs.dispatchRemoteCommand({ type: 'sessionAction', subAction: 'setCodexAccess', action: 'setCodexAccess', id: 'p137-own', sessionId: 'p137-own', provider: 'codex', access: 'folder' }).then((r) => ({ ok: r && r.ok, blocked: r && r.blocked }))`);
      assert.deepStrictEqual([forced.ok, (await sent()).filter((c) => c.subAction === 'setCodexAccess').length], [false, 0], `#137 a level is never sent for a read-only session: ${JSON.stringify(forced)}`);

      // ---- (e) A picked account that signed out is not named; a level the PC does not take is not offered ----
      await newCodexDraft();
      await evalJs(`(() => { document.querySelector('#model-picker-accounts [data-picker-select-codex-account="${ACCT_B}"]').click(); return true; })()`);
      await sleep(120);
      srv.mockStatePayload = stateWith({ second: false });
      await evalJs(`(() => window.__theoTestWs.syncData({ force: true }))()`);
      await waitCond(`document.querySelectorAll('#model-picker-accounts .vs-model-acct-pill').length === 1`, 'the signed-out account gone from the pills');
      await checkAuto(true);
      const acctsGone = await acctPills();
      assert.deepStrictEqual(acctsGone.map((a) => [a.id, a.active]), [[ACCT_A, false]], `#137 with the picked account gone the picker returns to Auto: ${JSON.stringify(acctsGone)}`);
      await closeSelector();
      assert.strictEqual((await pill()).level, 'full', '#137 a new draft starts with its own default');
      await sent();
      await typeAndSend('after the account left 137');
      const noAcct = (await sent()).filter((c) => c.type === 'send');
      assert.deepStrictEqual(noAcct.map((c) => [c.provider, c.newSession, c.accountId, c.codexAccess]), [['codex', true, undefined, 'full']], `#137 the message names no account that is gone: ${JSON.stringify(noAcct)}`);

      // A PC that takes no level (a build before the pill): no pill on a draft, and the message names none.
      srv.mockStatePayload = stateWith({ levels: false });
      srv.mockStatePayload.providers.codex.accounts.forEach((card, i) => {
        card.quotaUpdatedAt = Date.now();
        card.eligible = true;
        card.usage = { allLimits: [{ key: 'codex-primary', label: '5h limit', pct: i ? 4 : 100, reset: NOW + 3600000 }] };
      });
      await boot(1440, 900, false, { ...DESKTOP, codexAccessMode: 'folder' });
      await newCodexDraft();
      await closeSelector();
      const oldPreview = await evalJs("document.querySelector('#composer-account-btn').textContent.trim()");
      assert.match(oldPreview, /Personal.*Auto preview/i);
      const noLevels = await pill();
      assert.strictEqual(noLevels.shown, false, `#137 a draft on a PC that takes no level has no pill: ${JSON.stringify(noLevels)}`);
      await typeAndSend('on an older pc 137');
      const older = (await sent()).filter((c) => c.type === 'send');
      assert.strictEqual(older[0]?.accountId, undefined, 'a preview never pins the account');
      assert.deepStrictEqual(older.map((c) => [c.provider, c.newSession, 'codexAccess' in c]), [['codex', true, false]], `#137 and its message names none: ${JSON.stringify(older)}`);

      // Switch an existing thread without touching the model, draft or default account.
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await openSession('p137-run', 'An earlier answer in p137-run.');
      const accounts = async (selector = '#composer-account-btn') => {
        await waitCond(`document.querySelector('${selector}')?.offsetWidth > 0`, 'account launcher ' + selector);
        await evalJs(`document.querySelector('${selector}').click()`);
        await sleep(120);
        assert.strictEqual(await evalJs("document.querySelector('#model-picker-body').offsetWidth"), 0);
        assert.ok(await evalJs("document.querySelector('[data-switch-codex]:not(:disabled)')?.offsetWidth > 0"));
      };
      const choose = async () => {
        await evalJs(`document.querySelector('[data-switch-codex="${ACCT_B}"]').click()`);
        await sleep(100);
        assert.match(await evalJs("document.querySelector('#composer-account-btn').textContent"), /Personal.*Next send/i);
      };
      await accounts();
      await shot('session-accounts-desktop.png');
      await choose();
      await accounts();
      await evalJs(`document.querySelector('[data-switch-codex=""]').click()`);
      assert.doesNotMatch(await evalJs("document.querySelector('#composer-account-btn').textContent"), /Next send/);
      await accounts();
      await choose();
      await sent();
      await typeAndSend('use second account 137');
      const switched = (await sent()).filter(c => c.type === 'send');
      assert.deepStrictEqual(switched.map(c => [c.threadId, c.newSession, c.switchFromAccountId, c.accountId]),
        [['p137-run', false, ACCT_A, ACCT_B]]);

      // ---- (f) A locked app opens no menu; on a phone setup identifies the level and its menu is a sheet ----
      srv.mockStatePayload = stateWith();
      await boot(1440, 900, false, DESKTOP);
      await openSession('p137-run', 'An earlier answer in p137-run.');
      await evalJs(`(() => { const o = document.getElementById('pin-overlay'); if (o) o.hidden = false; return true; })()`);
      await tapPill();
      const locked = await menu();
      await evalJs(`(() => { const o = document.getElementById('pin-overlay'); if (o) o.hidden = true; return true; })()`);
      assert.strictEqual(locked.open, false, '#137 a locked app opens no menu');

      const setup = async () => {
        await waitCond(`document.querySelector('#phone-auto')?.offsetWidth > 0`, 'phone setup');
        await evalJs(`document.querySelector('#phone-auto').click()`);
        await waitCond(`document.querySelector('#phone-setup-access')?.offsetWidth > 0`, 'Codex access in setup');
        assert.ok(await evalJs("document.querySelector('#model-picker-body').offsetWidth > 0"));
        return evalJs("document.querySelector('#phone-setup-access').innerText");
      };
      await boot(390, 844, true, { ...DESKTOP, selectedThreadId: 'p137-full' });
      await waitCond(`document.querySelector('#phone-access-label')?.offsetWidth > 0`, 'default Full access stays visible');
      assert.match(await evalJs("document.querySelector('#phone-access-label').innerText"), /full/i);
      assert.match(await setup(), /full access/i);
      await closeSelector();
      await boot(390, 844, true, { ...DESKTOP, selectedThreadId: 'p137-run' });
      assert.match(await setup(), /ask each time/i);
      assert.match(await evalJs("document.querySelector('#phone-setup-account').innerText"), /longmanufacturingusername137.*Pinned/i);
      await accounts('#phone-setup-account');
      await shot('session-accounts-phone.png');
      await closeSelector();
      assert.match(await setup(), /ask each time/i);
      const overflow = await evalJs(`document.documentElement.scrollWidth - window.innerWidth`);
      assert.ok(overflow <= 0, `#137 the composer row still fits a 390 px phone: ${overflow}`);
      await evalJs("document.querySelector('#phone-setup-access').click()");
      await waitCond(`(() => {
        const menu = document.getElementById('ide-context-menu');
        return !menu.hidden && menu.offsetWidth > 0 && menu.getAnimations().every(a => a.playState !== 'running');
      })()`, 'phone access sheet settled');
      assert.ok(await evalJs("document.getElementById('model-picker-popover').hidden"), 'setup gives way to access');
      const sheet = await menu();
      assert.deepStrictEqual([sheet.open, sheet.sheet, sheet.inside, sheet.items.length, /not a security wall/.test(sheet.limit)], [true, true, true, 4, true], `#137 on a phone the menu is a sheet inside the screen, its limit shown: ${JSON.stringify(sheet)}`);
      // The limit line is on the screen without scrolling the sheet.
      const limitSeen = await evalJs(`(() => { const m = document.getElementById('ide-context-menu'); const l = m.querySelector('.ctx-access-limit').getBoundingClientRect(); const b = m.getBoundingClientRect(); return l.top >= b.top - 0.5 && l.bottom <= Math.min(b.bottom, window.innerHeight) + 0.5 && m.scrollHeight <= m.clientHeight + 1; })()`);
      assert.strictEqual(limitSeen, true, '#137 on a phone the limit line shows without scrolling the sheet');
      await shot('codex-access-menu-phone.png');
      await pick('folder');
      assert.strictEqual((await menu()).open, false, '#137 access sheet closes after a pick');
      assert.match(await setup(), /work in folder/i);
      await closeSelector();
      assert.deepStrictEqual((await sent()).filter(c => c.subAction === 'setCodexAccess').map(c => [c.threadId, c.sessionId, c.access, c.targetDeviceId, c.liveOnly]),
        [['p137-run', 'p137-run', 'folder', PC.id, true]], '#137 only the chosen level reaches the original session');

      console.log('[PASS] Adversarial #137: a Codex session\'s ask level is chosen on its own composer pill and kept by its PC, and a new Codex session starts on the account picked for it');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await evalJs(`(() => { window.__THEO_TEST_QUARANTINE_RES = null; window.__pill137 = null; return true; })()`).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId).catch(() => {});
    }
  }
};
