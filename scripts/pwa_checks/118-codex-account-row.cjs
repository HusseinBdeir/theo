'use strict';

const fs = require('fs');
const path = require('path');

// Opt-in pictures of the Codex rows and the device-code sheet: THEO_CODEX_SHOT_DIR=<folder> node scripts/verify_theo_pwa.cjs
async function shot118(cdp, sessionId, name) {
  const dir = process.env.THEO_CODEX_SHOT_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  const res = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
  fs.writeFileSync(path.join(dir, `${name}.png`), Buffer.from(res.data, 'base64'));
}

// Adversarial #118: Codex accounts on the phone (Codex plan Phase 3, owner 2026-12-12: "Codex sign-in and account
// row"; the owner will hold several ChatGPT subscriptions, so several Codex accounts must work). Since #114 the app knew
// the name 'codex' and refused it everywhere. Now the account features alone open for it, and nothing else does:
//   (a) a PC that sends providers.codex gets a Codex row in the sidebar and a Codex card on Pulse (label Codex, its plan,
//       its own bar tone, a codex:default "+ Sign in" row when nothing is signed in), and a Codex card is never counted
//       as Antigravity in the standby notice; a PC on an older build (no providers.codex) shows no Codex row at all;
//   (b) the add tray offers a Codex tab only when the chosen PC's own state lists providers.codex, and signs in there
//       with a live-only, code-taking accountAdd naming codex;
//   (c) the sign-in sheet for a device-code sign-in shows the code to type on OpenAI's page and the page's link (only
//       a safe https one), with no code field and no Open on PC; the PC's success closes it with "Signed in to Codex";
//   (d) the command door passes Codex for the account steps only (switch, label, remove, reorder, refresh, the sign-in
//       steps) and refuses a Codex send, a new session on a Codex account and any other step; an account id names its
//       provider ('codex:<email>' is Codex) while a session still reads Codex as not live;
//   (e) a Codex account's menu has Use, Rename, Refresh, Details, Move and Remove, never New session or a Claude mode.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState118 = srv.mockStatePayload;
    const NOW = Date.now();
    const PC = { id: 'pc-118', name: 'Workstation 118' };
    const checks118 = [{ id: 'keepalive', ok: true, level: 'required', title: 'Background service', detail: 'Running.' }];
    const device118 = { ...PC, online: true, local: true, pwaReady: { ready: true, signIn: true, vscodeOpen: false, checks: checks118 } };
    const LABEL = { antigravity: 'Antigravity', claude: 'Claude Code', codex: 'Codex' };
    const bar = (label, pct, key, resetInMs) => ({ label, pct, reset: NOW + resetInMs, resetText: '', expired: false, key });
    const card = (prov, email, o = {}) => ({
      id: `${prov}:${email}`,
      provider: prov,
      label: LABEL[prov],
      nickname: o.nickname || '',
      active: o.active !== false,
      hubLive: false,
      collapsed: false,
      addedAt: NOW - 86400000,
      sortOrder: o.sortOrder || 0,
      lastActiveAt: NOW - 60000,
      quotaUpdatedAt: NOW - 30000,
      account: { name: email.split('@')[0], email, plan: o.plan || '', nickname: o.nickname || '', available: true, signedOut: false },
      usage: o.limits ? { at: NOW - 30000, limits: o.limits, allLimits: o.limits } : null,
      usageMessage: o.usageMessage || ''
    });
    const signedOut = (prov) => ({
      id: `${prov}:default`,
      provider: prov,
      label: LABEL[prov],
      active: false,
      account: { name: LABEL[prov], email: '', plan: '', available: false, signedOut: true },
      usage: null,
      usageMessage: 'Not signed in.'
    });
    const providerOf = (prov, accounts) => {
      const head = accounts.find((a) => a.active) || accounts[0];
      return { id: prov, label: LABEL[prov], account: head.account, usage: head.usage, usageMessage: head.usageMessage, accounts };
    };
    const CODEX_A = 'codex:codex118a@example.com';
    const CODEX_B = 'codex:codex118b@example.com';
    const AGY = 'antigravity:agy118@example.com';
    const CLAUDE = 'claude:claude118@example.com';
    const codexBars = [bar('Session (5hr)', 41, 'codex-primary', 3 * 3600000), bar('Weekly (7 day)', 12, 'codex-secondary', 5 * 86400000)];
    const signedInProviders = (withCodex = true) => ({
      antigravity: providerOf('antigravity', [card('antigravity', 'agy118@example.com', { plan: 'Google AI Pro', limits: [bar('Gemini Pro (5h)', 20, 'gemini-pro', 3600000)] })]),
      claude: providerOf('claude', [card('claude', 'claude118@example.com', { plan: 'Claude Max', limits: [bar('Session (5hr)', 30, 'claude-session', 3600000)] })]),
      ...(withCodex
        ? {
            codex: providerOf('codex', [
              card('codex', 'codex118a@example.com', { plan: 'ChatGPT Plus', limits: codexBars }),
              card('codex', 'codex118b@example.com', { plan: 'ChatGPT Pro', active: false, sortOrder: 1, usageMessage: 'Signed in · Standby' })
            ])
          }
        : {})
    });
    const stateWith = (providers, extra = {}) => ({
      ok: true,
      groups: [],
      device: { ...PC },
      devices: [device118],
      rows: [{ id: 'p118-claude', provider: 'claude', title: 'A Claude session 118', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', at: NOW, updatedAt: NOW, deviceId: PC.id, deviceName: PC.name }],
      approvals: [],
      providers,
      accountOrder: [AGY, CLAUDE, CODEX_A, CODEX_B],
      ...extra
    });
    // The sanitised copy of a waiting Codex sign-in the shared state carries (no link, no code).
    const pendingLogin118 = { active: true, provider: 'codex', label: 'Work', deviceCode: true, message: 'Waiting for the code to be entered.', startedAt: NOW, hostId: PC.id };
    srv.mockStatePayload = stateWith(signedInProviders(true), { pendingAccountLogin: pendingLogin118 });

    const waitCond118 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      throw new Error(`Adversarial #118 timeout: ${label}`);
    };
    const syncNow118 = async (expr, label) => {
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true; })()`);
      await waitCond118(expr, label);
      // Pulse draws its cards only while it is the open tab.
      await evalJs(`(() => {
        if (window.__theoTestWs.getModelRecommenderApi().getPrefs().activeTab !== 'pulse') document.querySelector('[data-tab="pulse"]')?.click();
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      await sleep(120);
    };
    const sentNow118 = async () => {
      await sleep(200);
      return evalJs(`(() => { const s = (window.__sent118 || []).slice(); if (window.__sent118) window.__sent118.length = 0; return s; })()`);
    };
    const rowSel = (id) => `#ide-sidebar-accounts [data-quota-card-id="${id}"]`;

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'pulse', theme: 'dark', themeUserSet: true, sidebarFilter: 'all', sideAcctExpanded: {} }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond118(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState() && window.__theoAccountSignIn)`, 'boot state');
      // The saved copy read at boot keeps a waiting Codex sign-in (#114 still leaves out one of a name THEO does not know).
      const bootLogin118 = await evalJs(`(() => { const pl = window.__theoTestWs.getState()?.pendingAccountLogin; return pl ? pl.provider : null; })()`);
      assert.strictEqual(bootLogin118, 'codex', `#118 the saved copy's waiting Codex sign-in is kept at boot: ${JSON.stringify(bootLogin118)}`);
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; return true; })()`);
      await syncNow118(
        `Boolean(window.__theoTestWs.getState()?.providers?.codex) && Boolean(document.querySelector(${JSON.stringify(rowSel(CODEX_A))}))`,
        'Codex rows from the PC'
      );

      // (a) The sidebar rows: a Codex row per account, Codex's own mark and tone, never an Antigravity row.
      const side118 = await evalJs(`(() => {
        const q = (id) => document.querySelector('#ide-sidebar-accounts [data-quota-card-id="' + id + '"]');
        const a = q(${JSON.stringify(CODEX_A)});
        const b = q(${JSON.stringify(CODEX_B)});
        const agy = q(${JSON.stringify(AGY)});
        const standby = document.getElementById('ide-acct-standby-note');
        return {
          ids: Array.from(document.querySelectorAll('#ide-sidebar-accounts [data-quota-card-id]')).map((el) => el.getAttribute('data-quota-card-id')),
          aProv: a ? a.getAttribute('data-account-prov') : '',
          aPlan: a?.querySelector('.ide-acct-plan')?.textContent.trim() || '',
          aLabel: a?.querySelector('[data-side-acct-toggle]')?.getAttribute('aria-label') || '',
          aMicroCodex: a ? a.querySelectorAll('.ide-acct-mfill.codex').length : -1,
          aMicroOther: a ? a.querySelectorAll('.ide-acct-mfill.agy, .ide-acct-mfill.claude').length : -1,
          aMicroBg: a?.querySelector('.ide-acct-mfill.codex') ? getComputedStyle(a.querySelector('.ide-acct-mfill.codex')).backgroundColor : '',
          agyMicroBg: agy?.querySelector('.ide-acct-mfill') ? getComputedStyle(agy.querySelector('.ide-acct-mfill')).backgroundColor : '',
          aGlyphMark: Boolean(a?.querySelector('.prov-glyph svg rect')),
          aGlyphSameAsAgy: (a?.querySelector('.prov-glyph')?.innerHTML || 'a') === (agy?.querySelector('.prov-glyph')?.innerHTML || 'b'),
          bPlan: b?.querySelector('.ide-acct-plan')?.textContent.trim() || '',
          bUseProv: b?.querySelector('[data-account-switch]')?.getAttribute('data-account-prov') || '',
          menuProvs: Array.from(document.querySelectorAll('#ide-sidebar-accounts [data-acct-ctx-menu]')).map((el) => [el.getAttribute('data-acct-ctx-menu'), el.getAttribute('data-acct-prov')]),
          standbyExists: Boolean(standby),
          standbyHidden: Boolean(standby && standby.hidden),
          banner: document.getElementById('ide-pending-login-slot')?.textContent.replace(/\\s+/g, ' ').trim() || '',
          stateLogin: window.__theoTestWs.getState()?.pendingAccountLogin?.provider || null
        };
      })()`);
      assert.deepStrictEqual(side118.ids, [AGY, CLAUDE, CODEX_A, CODEX_B], `#118 the sidebar lists both Codex accounts in the owner's order: ${JSON.stringify(side118.ids)}`);
      assert.deepStrictEqual(
        [side118.aProv, side118.aPlan, /^Codex account/.test(side118.aLabel), side118.bPlan, side118.bUseProv],
        ['codex', 'ChatGPT Plus', true, 'ChatGPT Pro', 'codex'],
        `#118 a Codex row names Codex, its plan, and its Use button names codex: ${JSON.stringify(side118)}`
      );
      assert.deepStrictEqual(
        [side118.aMicroCodex, side118.aMicroOther, side118.aGlyphMark, side118.aGlyphSameAsAgy],
        [2, 0, true, false],
        `#118 a Codex row's two key windows wear the Codex tone and its own mark: ${JSON.stringify(side118)}`
      );
      assert.ok(side118.aMicroBg && side118.agyMicroBg && side118.aMicroBg !== side118.agyMicroBg, `#118 the Codex tone is not Antigravity's: ${side118.aMicroBg} vs ${side118.agyMicroBg}`);
      assert.ok(side118.menuProvs.every(([id, prov]) => prov === id.split(':')[0]), `#118 every row's menu button names its own provider: ${JSON.stringify(side118.menuProvs)}`);
      assert.deepStrictEqual(
        [side118.standbyExists, side118.standbyHidden],
        [true, true],
        '#118 one Antigravity and one Claude account: no standby notice, whatever the two Codex accounts (counted as Antigravity they would make three)'
      );
      assert.deepStrictEqual(
        [side118.stateLogin, /Signing in: Codex \(Work\)/.test(side118.banner), /Antigravity/.test(side118.banner)],
        ['codex', true, false],
        `#118 a Codex sign-in waiting on the PC is offered as Codex, never as Antigravity: ${JSON.stringify(side118.banner)}`
      );
      // Opened, the row shows both windows as bars in the Codex tone.
      await evalJs(`(() => { document.querySelector(${JSON.stringify(rowSel(CODEX_A) + ' [data-side-acct-toggle]')})?.click(); return true; })()`);
      await waitCond118(`Boolean(document.querySelector(${JSON.stringify(rowSel(CODEX_A) + ' .ide-qfill')}))`, 'Codex row opened');
      const sideOpen118 = await evalJs(`(() => {
        const a = document.querySelector(${JSON.stringify(rowSel(CODEX_A))});
        return {
          fills: Array.from(a.querySelectorAll('.ide-qfill')).map((f) => f.className.replace('ide-qfill', '').trim()),
          labels: Array.from(a.querySelectorAll('.ide-qlbl')).map((l) => l.textContent.trim()),
          email: a.querySelector('.ide-acct-email')?.textContent.trim() || ''
        };
      })()`);
      assert.deepStrictEqual(
        sideOpen118,
        { fills: ['codex', 'codex'], labels: ['Session (5hr)', 'Weekly (7 day)'], email: 'codex118a@example.com' },
        `#118 an opened Codex row: two bars in the Codex tone: ${JSON.stringify(sideOpen118)}`
      );

      // (a) Pulse: the same accounts as cards.
      const pulse118 = await evalJs(`(() => {
        const grid = document.getElementById('pulse-quota-grid');
        const c = (id) => grid?.querySelector('[data-quota-card-id="' + id + '"]');
        const a = c(${JSON.stringify(CODEX_A)});
        const b = c(${JSON.stringify(CODEX_B)});
        const agyFill = c(${JSON.stringify(AGY)})?.querySelector('.q-fill');
        const note = document.getElementById('pulse-standby-note');
        return {
          ids: Array.from(grid?.querySelectorAll('[data-quota-card-id]') || []).map((el) => el.getAttribute('data-quota-card-id')),
          title: a?.querySelector('.quota-title-name')?.textContent.trim() || '',
          plan: a?.querySelector('.quota-sub-line .plan-pill')?.textContent.trim() || '',
          fills: a ? Array.from(a.querySelectorAll('.q-fill')).map((f) => f.className.replace('q-fill', '').trim()) : [],
          barLabels: a ? Array.from(a.querySelectorAll('.q-bar-labels > span:first-child')).map((s) => s.textContent.trim()) : [],
          codexBg: a?.querySelector('.q-fill.codex') ? getComputedStyle(a.querySelector('.q-fill.codex')).backgroundImage + '|' + getComputedStyle(a.querySelector('.q-fill.codex')).backgroundColor : '',
          agyBg: agyFill ? getComputedStyle(agyFill).backgroundImage + '|' + getComputedStyle(agyFill).backgroundColor : '',
          bTitle: b?.querySelector('.quota-title-name')?.textContent.trim() || '',
          bUseProv: b?.querySelector('[data-account-switch]')?.getAttribute('data-account-prov') || '',
          provAttrs: Array.from(a?.querySelectorAll('[data-account-prov]') || []).map((el) => el.getAttribute('data-account-prov')),
          noteExists: Boolean(note),
          noteHidden: Boolean(note && note.hidden)
        };
      })()`);
      assert.deepStrictEqual(pulse118.ids, [AGY, CLAUDE, CODEX_A, CODEX_B], `#118 Pulse lists both Codex accounts: ${JSON.stringify(pulse118.ids)}`);
      assert.deepStrictEqual(
        [pulse118.title, pulse118.plan, pulse118.fills, pulse118.barLabels, pulse118.bTitle, pulse118.bUseProv],
        ['Codex', 'ChatGPT Plus', ['codex', 'codex'], ['Session (5hr)', 'Weekly (7 day)'], 'Codex', 'codex'],
        `#118 a Codex card on Pulse: label Codex, its plan, two bars in the Codex tone: ${JSON.stringify(pulse118)}`
      );
      assert.ok(pulse118.provAttrs.length > 0 && pulse118.provAttrs.every((p) => p === 'codex'), `#118 every button on a Codex card names codex: ${JSON.stringify(pulse118.provAttrs)}`);
      assert.ok(pulse118.codexBg && pulse118.agyBg && pulse118.codexBg !== pulse118.agyBg, `#118 Pulse's Codex bar is not Antigravity's blue: ${pulse118.codexBg} vs ${pulse118.agyBg}`);
      assert.deepStrictEqual([pulse118.noteExists, pulse118.noteHidden], [true, true], '#118 no standby notice on Pulse either');
      await shot118(cdp, sessionId, 'codex-accounts-1440');
      // Positive control: the notice itself works here: a second Antigravity account brings it up.
      const control118 = await evalJs(`(async () => {
        const st = window.__theoTestWs.getState();
        const agy = st.providers.antigravity;
        const extra = JSON.parse(JSON.stringify(agy.accounts[0]));
        extra.id = 'antigravity:agy118b@example.com'; extra.active = false; extra.account.email = 'agy118b@example.com';
        agy.accounts.push(extra);
        window.__theoTestWs.renderAll();
        await new Promise((r) => setTimeout(r, 80));
        const note = document.getElementById('ide-acct-standby-note');
        const out = { hidden: Boolean(note && note.hidden), text: note ? note.textContent : '' };
        agy.accounts.pop();
        window.__theoTestWs.renderAll();
        await new Promise((r) => setTimeout(r, 80));
        out.hiddenAgain = Boolean(note && note.hidden);
        return out;
      })()`);
      assert.deepStrictEqual(
        [control118.hidden, /Claude has no standby account/.test(control118.text), control118.hiddenAgain],
        [false, true, true],
        `#118 positive control: two Antigravity accounts against one Claude bring the notice up: ${JSON.stringify(control118)}`
      );

      // From here every command that gets past the door is caught at the app's own send point.
      await evalJs(`(() => {
        window.__sent118 = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          window.__sent118.push({ type: cmd.type, subAction: cmd.subAction || '', provider: cmd.provider === undefined ? null : cmd.provider, accountId: cmd.accountId || '', label: cmd.label === undefined ? null : cmd.label, liveOnly: cmd.liveOnly === true, codeSignIn: cmd.codeSignIn === true, targetDeviceId: cmd.targetDeviceId || '' });
          return { ok: true, mode: 'quarantined' };
        };
        window.__confirm118 = window.confirm;
        window.confirm = () => true;
        return true;
      })()`);

      // (e) A Codex account's menu: no New session, no Claude mode; Claude's keeps both (positive control).
      const menuOf118 = async (id) => {
        await evalJs(`(() => { document.querySelector(${JSON.stringify(`${rowSel(id)} [data-acct-ctx-menu]`)})?.click(); return true; })()`);
        await waitCond118(`(() => { const m = document.getElementById('ide-context-menu'); return Boolean(m && !m.hidden && m.querySelector('[data-acct-menu-act]')); })()`, `menu of ${id}`);
        return evalJs(`(() => {
          const m = document.getElementById('ide-context-menu');
          return {
            acts: Array.from(m.querySelectorAll('[data-acct-menu-act]')).map((b) => b.getAttribute('data-acct-menu-act')),
            moves: Array.from(m.querySelectorAll('[data-account-move]')).map((b) => b.getAttribute('data-account-move')),
            remove: m.querySelectorAll('[data-account-remove]').length,
            provs: Array.from(new Set(Array.from(m.querySelectorAll('[data-account-prov]')).map((b) => b.getAttribute('data-account-prov')))),
            text: m.textContent.replace(/\\s+/g, ' ')
          };
        })()`);
      };
      const menuA118 = await menuOf118(CODEX_A);
      assert.deepStrictEqual(
        [menuA118.acts, menuA118.moves, menuA118.remove, menuA118.provs],
        [['label', 'refresh', 'details'], ['up', 'down'], 1, ['codex']],
        `#118 the active Codex account's menu: Rename, Move, Refresh, Details, Remove; every item names codex: ${JSON.stringify(menuA118)}`
      );
      assert.ok(!/New Session|Claude mode/.test(menuA118.text), `#118 no New session and no Claude mode for a Codex account: ${menuA118.text}`);
      // Refresh from the menu: one accountRefresh naming codex.
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-acct-menu-act="refresh"]')?.click(); return true; })()`);
      const refreshSent118 = (await sentNow118()).filter((c) => c.subAction === 'accountRefresh');
      assert.deepStrictEqual(
        refreshSent118.map((c) => [c.provider, c.accountId]),
        [['codex', CODEX_A]],
        `#118 Refresh names the Codex account: ${JSON.stringify(refreshSent118)}`
      );
      await sleep(400); // the refresh asks the PC for its state again

      const menuB118 = await menuOf118(CODEX_B);
      assert.deepStrictEqual(
        [menuB118.acts, menuB118.provs],
        [['switch', 'label', 'refresh', 'details'], ['codex']],
        `#118 the standby Codex account's menu adds Use: ${JSON.stringify(menuB118)}`
      );
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-acct-menu-act="switch"]')?.click(); return true; })()`);
      const switchSent118 = (await sentNow118()).filter((c) => c.subAction === 'accountSwitch');
      assert.deepStrictEqual(
        switchSent118.map((c) => [c.provider, c.accountId, c.liveOnly]),
        [['codex', CODEX_B, true]],
        `#118 Use switches the Codex account over a live link, naming codex: ${JSON.stringify(switchSent118)}`
      );

      const menuClaude118 = await menuOf118(CLAUDE);
      assert.ok(
        menuClaude118.acts.includes('new-session') && menuClaude118.acts.includes('claude-mode'),
        `#118 positive control: a Claude account's menu still offers New session and its modes: ${JSON.stringify(menuClaude118.acts)}`
      );
      // Details from the menu: the Codex accounts are listed as Codex with their plans.
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-acct-menu-act="details"]')?.click(); return true; })()`);
      await waitCond118(`(() => { const m = document.getElementById('acct-details-modal'); return Boolean(m && !m.hidden); })()`, 'details sheet');
      const details118 = await evalJs(`(() => {
        const items = Array.from(document.querySelectorAll('#acct-details-body .acct-details-item')).map((el) => el.textContent.replace(/\\s+/g, ' ').trim());
        document.getElementById('acct-details-close')?.click();
        return items.filter((t) => /codex118/.test(t));
      })()`);
      assert.ok(
        details118.length === 2 && details118.every((t) => /^Codex/.test(t)) && details118.some((t) => /ChatGPT Plus/.test(t)) && !details118.some((t) => /Antigravity|Google AI/.test(t)),
        `#118 the details sheet names the Codex accounts as Codex: ${JSON.stringify(details118)}`
      );

      // Rename from the menu: the inline form sends accountLabel naming codex.
      await menuOf118(CODEX_A);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-acct-menu-act="label"]')?.click(); return true; })()`);
      await waitCond118(`Boolean(document.querySelector('#ide-sidebar-accounts [data-acct-label-form] .ide-acct-inline-edit'))`, 'label form');
      await evalJs(`(() => {
        const form = document.querySelector('#ide-sidebar-accounts [data-acct-label-form]');
        form.querySelector('.ide-acct-inline-edit').value = 'Personal';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return true;
      })()`);
      const labelSent118 = (await sentNow118()).filter((c) => c.subAction === 'accountLabel');
      assert.deepStrictEqual(
        labelSent118.map((c) => [c.provider, c.accountId, c.label]),
        [['codex', CODEX_A, 'Personal']],
        `#118 Rename names the Codex account: ${JSON.stringify(labelSent118)}`
      );

      // Move from the menu: accountReorder naming codex, with the Codex ids in the order sent.
      await menuOf118(CODEX_A);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-account-move="up"]')?.click(); return true; })()`);
      const moveSent118 = (await sentNow118()).filter((c) => c.subAction === 'accountReorder');
      assert.deepStrictEqual(
        moveSent118.map((c) => [c.provider, c.accountId]),
        [['codex', CODEX_A]],
        `#118 Move names the Codex account: ${JSON.stringify(moveSent118)}`
      );

      // (d) The door itself, read in the page: Codex passes for the account steps only.
      const door118 = await evalJs(`(() => {
        const api = window.__theoAccountSignIn;
        const step = (sub, provider, extra) => api.door({ type: 'sessionAction', action: sub, subAction: sub, provider, ...(extra || {}) });
        const brief = (r) => (r ? r.blocked : null);
        const accountSteps = ['accountAdd', 'accountSignInStatus', 'accountSignInCode', 'accountSignInOpenOnPc', 'accountVerifyContinue', 'accountSignInCancel', 'accountCancelLogin', 'accountSwitch', 'accountLabel', 'accountRemove', 'accountReorder', 'accountRefresh'];
        return {
          passes: accountSteps.map((s) => [s, brief(step(s, 'codex'))]),
          refused: {
            send: brief(api.door({ type: 'send', provider: 'codex', newSession: true, prompt: 'hi' })),
            newSession: brief(step('accountNewSession', 'codex')),
            claudeMode: brief(step('setClaudePermissionMode', 'codex')),
            archive: brief(step('archive', 'codex')),
            mixed: brief(api.door({ type: 'sessionAction', action: 'archive', subAction: 'accountSwitch', provider: 'codex' })),
            notAction: brief(api.door({ type: 'requestThread', subAction: 'accountSwitch', provider: 'codex' })),
            spelled: brief(step('accountSwitch', 'Codex')),
            unknown: brief(step('accountSwitch', 'gemini-cli'))
          },
          refusalShape: api.door({ type: 'send', provider: 'codex', prompt: 'hi' }),
          live: [brief(step('accountSwitch', 'claude')), brief(step('accountNewSession', 'antigravity')), brief(step('accountSwitch', ''))],
          ids: ['codex:a@example.com', 'claude:b@example.com', 'antigravity:c@example.com', 'Codex:d@example.com', 'nobody:e@example.com', 'plain-id', ''].map((id) => api.providerOfAccountId(id)),
          sessionReader: window.__theoTestWs.liveProviderOf('codex'),
          accountReader: ['codex', 'agy', '', 'gemini-cli'].map((v) => api.accountProviderOf(v))
        };
      })()`);
      assert.ok(door118.passes.every(([, b]) => b === null), `#118 every account step passes the door for codex: ${JSON.stringify(door118.passes)}`);
      assert.deepStrictEqual(
        door118.refused,
        {
          send: 'provider-not-live',
          newSession: 'provider-not-live',
          claudeMode: 'provider-not-live',
          archive: 'provider-not-live',
          mixed: 'provider-not-live',
          notAction: 'provider-not-live',
          spelled: 'provider-unknown',
          unknown: 'provider-unknown'
        },
        `#118 a Codex send, a new session on a Codex account and any other step stay refused: ${JSON.stringify(door118.refused)}`
      );
      assert.deepStrictEqual(
        [door118.refusalShape.ok, door118.refusalShape.noRetry, door118.refusalShape.provider, /Codex is not set up in THEO yet/.test(door118.refusalShape.error)],
        [false, true, 'codex', true],
        `#118 the refusal keeps its do-not-retry shape: ${JSON.stringify(door118.refusalShape)}`
      );
      assert.deepStrictEqual(door118.live, [null, null, null], `#118 the live providers' steps still pass: ${JSON.stringify(door118.live)}`);
      assert.deepStrictEqual(
        door118.ids,
        ['codex', 'claude', 'antigravity', 'codex', 'unknown', 'antigravity', 'antigravity'],
        `#118 an account id names its provider, Codex included: ${JSON.stringify(door118.ids)}`
      );
      assert.deepStrictEqual(
        [door118.sessionReader, door118.accountReader],
        ['unknown', ['codex', 'antigravity', 'antigravity', 'unknown']],
        `#118 sessions still read Codex as not live; accounts read it as Codex: ${JSON.stringify([door118.sessionReader, door118.accountReader])}`
      );
      // And through the app's real send point: the refused ones reach no PC, the account step does.
      const real118 = await evalJs(`(async () => {
        const d = window.__theoTestWs.dispatchRemoteCommand;
        const send = await d({ type: 'send', provider: 'codex', newSession: true, prompt: 'hello 118' });
        const newSession = await d({ type: 'sessionAction', action: 'accountNewSession', subAction: 'accountNewSession', provider: 'codex', accountId: ${JSON.stringify(CODEX_A)} });
        const refresh = await d({ type: 'sessionAction', action: 'accountRefresh', subAction: 'accountRefresh', provider: 'codex', accountId: ${JSON.stringify(CODEX_A)} });
        return { send: send && send.blocked, newSession: newSession && newSession.blocked, refresh: Boolean(refresh && refresh.ok) };
      })()`);
      const realSent118 = (await sentNow118()).filter((c) => c.provider === 'codex' || c.type === 'send');
      assert.deepStrictEqual(
        [real118.send, real118.newSession, real118.refresh, realSent118.map((c) => [c.subAction, c.provider])],
        ['provider-not-live', 'provider-not-live', true, [['accountRefresh', 'codex']]],
        `#118 only the account step reached the PC: ${JSON.stringify([real118, realSent118])}`
      );
      await sleep(300);

      // (b) The add tray on a PC that lists Codex: a Codex tab, and a live-only, code-taking accountAdd naming codex.
      await evalJs(`(() => { document.getElementById('ide-acct-add-btn')?.click(); return true; })()`);
      await waitCond118(`Boolean(document.querySelector('[data-add-acct-form] [data-add-tray-prov]'))`, 'add tray');
      const tray118 = await evalJs(`(() => ({
        tabs: Array.from(document.querySelectorAll('[data-add-acct-form] [data-add-tray-prov]')).map((b) => b.getAttribute('data-add-tray-prov')),
        grid: getComputedStyle(document.querySelector('[data-add-acct-form] .ide-add-tray-prov')).gridTemplateColumns.split(' ').length
      }))()`);
      assert.deepStrictEqual(tray118, { tabs: ['antigravity', 'claude', 'codex'], grid: 3 }, `#118 a PC that lists Codex offers a Codex tab: ${JSON.stringify(tray118)}`);
      await evalJs(`(() => { document.querySelector('[data-add-acct-form] [data-add-tray-prov="codex"]')?.click(); return true; })()`);
      await waitCond118(`Boolean(document.querySelector('[data-add-acct-form] [data-add-tray-prov="codex"].active'))`, 'Codex tab chosen');
      await evalJs(`(() => {
        const inp = document.getElementById('ide-add-tray-label') || document.getElementById('acct-modal-add-label');
        if (inp) inp.value = 'Team';
        document.querySelector('[data-add-acct-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return true;
      })()`);
      await waitCond118(`(() => { const m = document.getElementById('acct-signin-modal'); return Boolean(m && !m.hidden); })()`, 'sign-in sheet');
      const addSent118 = (await sentNow118()).filter((c) => c.subAction === 'accountAdd');
      const sheetTitle118 = await evalJs(`document.getElementById('acct-signin-title')?.textContent || ''`);
      assert.deepStrictEqual(
        addSent118.map((c) => [c.provider, c.label, c.liveOnly, c.codeSignIn, c.targetDeviceId]),
        [['codex', 'Team', true, true, PC.id]],
        `#118 the Codex sign-in starts on that PC, live only, from a sheet that shows a code: ${JSON.stringify(addSent118)}`
      );
      assert.strictEqual(sheetTitle118, `Add a Codex account on ${PC.name}`, sheetTitle118);
      await evalJs(`(() => { document.getElementById('acct-signin-close')?.click(); return true; })()`);
      await sentNow118();

      // (c) The sheet for a device-code sign-in, drawn from what the PC answers.
      const sheet118 = await evalJs(`(async () => {
        const api = window.__theoAccountSignIn;
        const body = () => document.getElementById('acct-signin-body');
        const modal = document.getElementById('acct-signin-modal');
        const draw = (pendingOver) => {
          api.set({
            provider: 'codex', label: '', hostId: ${JSON.stringify(PC.id)}, hostName: ${JSON.stringify(PC.name)}, phase: 'pending', error: '', note: '', linkLost: false, pollTimer: null,
            progress: { pending: { active: true, provider: 'codex', deviceCode: true, verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'ABCD-12345', message: 'Waiting for the code <b>to be entered</b>.', startedAt: Date.now(), needsCode: false, ...pendingOver }, lastFailure: null, lastSuccess: null }
          });
          api.render();
        };
        modal.hidden = false;
        draw({});
        const codeEl = body().querySelector('#acct-signin-device-code');
        const link = body().querySelector('a');
        const out = {
          title: document.getElementById('acct-signin-title')?.textContent || '',
          link: link ? link.getAttribute('href') : '',
          rel: link ? link.getAttribute('rel') : '',
          target: link ? link.getAttribute('target') : '',
          code: codeEl ? codeEl.textContent : '',
          codeMono: codeEl ? getComputedStyle(codeEl).fontFamily !== getComputedStyle(body()).fontFamily : false,
          codeSize: codeEl ? parseFloat(getComputedStyle(codeEl).fontSize) : 0,
          inputs: body().querySelectorAll('input, textarea').length,
          openOnPc: body().querySelectorAll('[data-acct-signin-act="open-on-pc"]').length,
          submitCode: body().querySelectorAll('[data-acct-signin-act="submit-code"]').length,
          copyCode: body().querySelectorAll('[data-acct-signin-act="copy-code"]').length,
          copyLink: body().querySelectorAll('[data-acct-signin-act="copy-link"]').length,
          cancel: body().querySelectorAll('[data-acct-signin-act="cancel"]').length,
          text: body().textContent.replace(/\\s+/g, ' '),
          injected: body().querySelectorAll('b, img, script').length,
          overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          titles: modal.querySelectorAll('[title]').length
        };
        // A status poll that brings the same answer leaves the sheet in place (a press on Copy code is never lost).
        api.render();
        out.keptNode = body().querySelector('#acct-signin-device-code') === codeEl;
        // Copy code and Copy link copy the code and the page the code is typed into.
        const copied = [];
        const clip = navigator.clipboard;
        const hadOwn = clip ? Object.prototype.hasOwnProperty.call(clip, 'writeText') : false;
        if (clip) clip.writeText = async (t) => { copied.push(t); };
        body().querySelector('[data-acct-signin-act="copy-code"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        body().querySelector('[data-acct-signin-act="copy-link"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        if (clip && !hadOwn) delete clip.writeText;
        out.copied = copied;
        // Links that are not plain https are never drawn as a link nor offered to copy; the code still shows.
        out.unsafe = [];
        for (const bad of ['http://auth.openai.com/codex/device', 'javascript:alert(1)', 'https://auth.openai.com/codex/device" onmouseover="window.__x118=1', '']) {
          draw({ verificationUrl: bad });
          out.unsafe.push({
            links: body().querySelectorAll('a').length,
            copyLink: body().querySelectorAll('[data-acct-signin-act="copy-link"]').length,
            code: body().querySelector('#acct-signin-device-code')?.textContent || '',
            said: /not one THEO opens/.test(body().textContent)
          });
        }
        // A code with markup is text; no code yet reads as preparing.
        draw({ userCode: '<img src=x onerror="window.__x118=2">' });
        out.codeMarkup = { injected: body().querySelectorAll('img, script').length, text: body().querySelector('#acct-signin-device-code')?.textContent || '' };
        draw({ userCode: '' });
        out.noCode = { text: body().textContent.replace(/\\s+/g, ' '), code: body().querySelectorAll('#acct-signin-device-code').length };
        out.xss = window.__x118 || 0;
        api.set(null);
        modal.hidden = true;
        return out;
      })()`);
      assert.deepStrictEqual(
        [sheet118.title, sheet118.link, sheet118.rel, sheet118.target, sheet118.code],
        [`Add a Codex account on ${PC.name}`, 'https://auth.openai.com/codex/device', 'noopener noreferrer', '_blank', 'ABCD-12345'],
        `#118 the Codex sheet: OpenAI's page as a link and the code: ${JSON.stringify(sheet118)}`
      );
      assert.deepStrictEqual(
        [sheet118.inputs, sheet118.openOnPc, sheet118.submitCode, sheet118.copyCode, sheet118.copyLink, sheet118.cancel],
        [0, 0, 0, 1, 1, 1],
        `#118 no code field and no Open on PC; Copy code, Copy link and Cancel: ${JSON.stringify(sheet118)}`
      );
      assert.ok(sheet118.codeMono && sheet118.codeSize >= 18, `#118 the code is large and monospace: ${JSON.stringify([sheet118.codeMono, sheet118.codeSize])}`);
      assert.ok(
        /Open the ChatGPT sign-in page/.test(sheet118.text) && /Enter this code on that page\. This sheet closes by itself when the account is added\./.test(sheet118.text),
        `#118 the sheet says what to do: ${sheet118.text}`
      );
      assert.ok(/Waiting for the code <b>to be entered<\/b>\./.test(sheet118.text) && sheet118.injected === 0, `#118 the PC's status words are text: ${sheet118.text}`);
      assert.deepStrictEqual([sheet118.overflow, sheet118.titles, sheet118.keptNode], [0, 0, true], `#118 the sheet fits, has no native titles, and a poll keeps it in place: ${JSON.stringify(sheet118)}`);
      assert.deepStrictEqual(sheet118.copied, ['ABCD-12345', 'https://auth.openai.com/codex/device'], `#118 Copy code and Copy link: ${JSON.stringify(sheet118.copied)}`);
      assert.deepStrictEqual(
        sheet118.unsafe.map((u) => [u.links, u.copyLink, u.code]),
        [[0, 0, 'ABCD-12345'], [0, 0, 'ABCD-12345'], [0, 0, 'ABCD-12345'], [0, 0, 'ABCD-12345']],
        `#118 an unsafe or missing link is never a link: ${JSON.stringify(sheet118.unsafe)}`
      );
      assert.ok(sheet118.unsafe.every((u) => u.said), `#118 the sheet says the link is not one THEO opens: ${JSON.stringify(sheet118.unsafe)}`);
      assert.deepStrictEqual(
        [sheet118.codeMarkup.injected, sheet118.codeMarkup.text, sheet118.xss],
        [0, '<img src=x onerror="window.__x118=2">', 0],
        `#118 a code with markup is shown as text: ${JSON.stringify(sheet118.codeMarkup)}`
      );
      assert.ok(/Preparing the sign-in code/.test(sheet118.noCode.text) && sheet118.noCode.code === 0, `#118 no code yet: preparing: ${JSON.stringify(sheet118.noCode)}`);
      if (process.env.THEO_CODEX_SHOT_DIR) {
        await evalJs(`(() => {
          window.__theoAccountSignIn.set({ provider: 'codex', label: '', hostId: ${JSON.stringify(PC.id)}, hostName: ${JSON.stringify(PC.name)}, phase: 'pending', error: '', note: '', linkLost: false, pollTimer: null,
            progress: { pending: { active: true, provider: 'codex', deviceCode: true, verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'ABCD-12345', message: 'Waiting for the code to be entered.', needsCode: false } } });
          window.__theoAccountSignIn.render();
          document.getElementById('acct-signin-modal').hidden = false;
          return true;
        })()`);
        await sleep(150);
        await shot118(cdp, sessionId, 'codex-device-code-sheet-1440');
        await evalJs(`(() => { window.__theoAccountSignIn.set(null); document.getElementById('acct-signin-modal').hidden = true; return true; })()`);
      }

      // The whole sign-in, as the PC answers it: the code shows, then the PC's success closes the sheet.
      await evalJs(`(() => {
        window.__acct118 = { done: false };
        const pending = { active: true, provider: 'codex', deviceCode: true, verificationUrl: 'https://auth.openai.com/codex/device', userCode: 'WXYZ-67890', message: 'Waiting for the code to be entered.', startedAt: Date.now(), needsCode: false };
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          window.__sent118.push({ type: cmd.type, subAction: cmd.subAction || '', provider: cmd.provider === undefined ? null : cmd.provider, liveOnly: cmd.liveOnly === true, codeSignIn: cmd.codeSignIn === true, targetDeviceId: cmd.targetDeviceId || '' });
          if (cmd.subAction === 'accountAdd') return { ok: true, mode: 'edge_ws', out: { ok: true, started: true, progress: { pending, lastFailure: null, lastSuccess: null } } };
          if (cmd.subAction === 'accountSignInStatus') {
            return window.__acct118.done
              ? { ok: true, mode: 'edge_ws', out: { ok: true, progress: { pending: null, lastFailure: null, lastSuccess: { provider: 'codex', email: 'codex118c@example.com', at: Date.now() } } } }
              : { ok: true, mode: 'edge_ws', out: { ok: true, progress: { pending, lastFailure: null, lastSuccess: null } } };
          }
          return { ok: true, mode: 'quarantined' };
        };
        window.__theoAccountSignIn.start('codex', 'Team', { id: ${JSON.stringify(PC.id)}, name: ${JSON.stringify(PC.name)} });
        return true;
      })()`);
      await waitCond118(`(document.getElementById('acct-signin-device-code')?.textContent || '') === 'WXYZ-67890'`, 'the PC\'s code on the sheet');
      await evalJs(`(() => { window.__acct118.done = true; return true; })()`);
      await waitCond118(`(() => { const m = document.getElementById('acct-signin-modal'); return Boolean(m && m.hidden) && !window.__theoAccountSignIn.get(); })()`, 'sheet closed on success', 8000);
      const done118 = await evalJs(`(() => Array.from(document.querySelectorAll('#toast-stack .toast')).map((t) => t.textContent.replace(/\\s+/g, ' ').trim()))()`);
      assert.ok(
        done118.some((t) => t.includes(`Signed in to Codex on ${PC.name} as codex118c@example.com`)),
        `#118 the PC's success closes the sheet with "Signed in to Codex": ${JSON.stringify(done118)}`
      );
      const flowSent118 = (await sentNow118()).filter((c) => /^account/.test(c.subAction));
      assert.ok(
        flowSent118.length >= 2 && flowSent118[0].subAction === 'accountAdd' && flowSent118[0].provider === 'codex' && flowSent118.every((c) => c.liveOnly && c.targetDeviceId === PC.id && c.provider !== 'antigravity'),
        `#118 every sign-in step went live to that PC, none as Antigravity: ${JSON.stringify(flowSent118)}`
      );
      await sleep(500); // the success asks the PC for its state again
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          window.__sent118.push({ type: cmd.type, subAction: cmd.subAction || '', provider: cmd.provider === undefined ? null : cmd.provider, accountId: cmd.accountId || '', liveOnly: cmd.liveOnly === true });
          return { ok: true, mode: 'quarantined' };
        };
        return true;
      })()`);

      // Remove from the menu (confirmed): accountRemove naming codex, live only.
      await sentNow118();
      await menuOf118(CODEX_B);
      await evalJs(`(() => { document.querySelector('#ide-context-menu [data-account-remove]')?.click(); return true; })()`);
      const removeSent118 = (await sentNow118()).filter((c) => c.subAction === 'accountRemove');
      assert.deepStrictEqual(
        removeSent118.map((c) => [c.provider, c.accountId, c.liveOnly]),
        [['codex', CODEX_B, true]],
        `#118 Remove names the Codex account: ${JSON.stringify(removeSent118)}`
      );

      // (a) Nothing signed in: each provider's default row, Codex's too, with its + Sign in.
      srv.mockStatePayload = stateWith(
        { antigravity: providerOf('antigravity', [signedOut('antigravity')]), claude: providerOf('claude', [signedOut('claude')]), codex: providerOf('codex', [signedOut('codex')]) },
        { accountOrder: [], pendingAccountLogin: null }
      );
      await syncNow118(
        `(window.__theoTestWs.getState()?.providers?.codex?.accounts || []).some((a) => a.id === 'codex:default') && Boolean(document.querySelector('#ide-sidebar-accounts [data-quota-card-id="codex:default"]'))`,
        'the signed-out rows'
      );
      const defaults118 = await evalJs(`(() => {
        const row = document.querySelector('#ide-sidebar-accounts [data-quota-card-id="codex:default"]');
        const pulseCard = document.querySelector('#pulse-quota-grid [data-quota-card-id="codex:default"]');
        return {
          sideIds: Array.from(document.querySelectorAll('#ide-sidebar-accounts [data-quota-card-id]')).map((el) => el.getAttribute('data-quota-card-id')),
          sideLabel: row?.querySelector('.ide-acct-plan')?.textContent.trim() || '',
          sideAdd: row?.querySelector('[data-account-add-remote]')?.getAttribute('data-account-add-remote') || '',
          sideGlyph: Boolean(row?.querySelector('.prov-glyph svg rect')),
          pulseTitle: pulseCard?.querySelector('.quota-title-name')?.textContent.trim() || '',
          pulseText: pulseCard?.textContent.replace(/\\s+/g, ' ').trim() || '',
          pulseAdd: pulseCard?.querySelector('[data-account-add-remote]')?.getAttribute('data-account-add-remote') || ''
        };
      })()`);
      assert.deepStrictEqual(
        [defaults118.sideIds, defaults118.sideLabel, defaults118.sideAdd, defaults118.sideGlyph, defaults118.pulseTitle, defaults118.pulseAdd],
        [['antigravity:default', 'claude:default', 'codex:default'], 'Codex', 'codex', true, 'Codex', 'codex'],
        `#118 with nothing signed in, Codex has its own + Sign in row: ${JSON.stringify(defaults118)}`
      );
      assert.ok(/Not signed in/.test(defaults118.pulseText) && /Sign in/.test(defaults118.pulseText), defaults118.pulseText);
      // Its + Sign in opens the tray on the Codex tab.
      await evalJs(`(() => { document.querySelector('#ide-sidebar-accounts [data-quota-card-id="codex:default"] [data-account-add-remote]')?.click(); return true; })()`);
      await waitCond118(`Boolean(document.querySelector('[data-add-acct-form] [data-add-tray-prov].active'))`, 'tray from + Sign in');
      const fromRow118 = await evalJs(`document.querySelector('[data-add-acct-form] [data-add-tray-prov].active')?.getAttribute('data-add-tray-prov') || ''`);
      assert.strictEqual(fromRow118, 'codex', `#118 Codex's + Sign in opens the tray on the Codex tab: ${fromRow118}`);
      await evalJs(`(() => { document.querySelector('[data-add-tray-cancel]')?.click(); return true; })()`);

      // (a)(b) A PC on an older build sends no providers.codex: no Codex row, no Codex tab, and a Codex + Sign in asked
      // of it opens the tray on Antigravity.
      srv.mockStatePayload = stateWith(signedInProviders(false), { accountOrder: [AGY, CLAUDE], pendingAccountLogin: null });
      await syncNow118(
        `!window.__theoTestWs.getState()?.providers?.codex && !document.querySelector('#ide-sidebar-accounts [data-quota-card-id^="codex:"]')`,
        'the older PC'
      );
      const older118 = await evalJs(`(async () => {
        const out = {
          side: Array.from(document.querySelectorAll('#ide-sidebar-accounts [data-quota-card-id]')).map((el) => el.getAttribute('data-quota-card-id')),
          pulse: Array.from(document.querySelectorAll('#pulse-quota-grid [data-quota-card-id]')).map((el) => el.getAttribute('data-quota-card-id'))
        };
        document.getElementById('ide-acct-add-btn')?.click();
        await new Promise((r) => setTimeout(r, 60));
        out.tabs = Array.from(document.querySelectorAll('[data-add-acct-form] [data-add-tray-prov]')).map((b) => b.getAttribute('data-add-tray-prov'));
        document.querySelector('[data-add-tray-cancel]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const probe = document.createElement('button');
        probe.dataset.accountAddRemote = 'codex';
        document.getElementById('ide-sidebar-accounts').appendChild(probe);
        probe.click();
        await new Promise((r) => setTimeout(r, 60));
        probe.remove();
        out.askedTabs = Array.from(document.querySelectorAll('[data-add-acct-form] [data-add-tray-prov]')).map((b) => b.getAttribute('data-add-tray-prov'));
        out.askedActive = document.querySelector('[data-add-acct-form] [data-add-tray-prov].active')?.getAttribute('data-add-tray-prov') || '';
        document.querySelector('[data-add-tray-cancel]')?.click();
        return out;
      })()`);
      assert.deepStrictEqual(
        [older118.side, older118.pulse, older118.tabs, older118.askedTabs, older118.askedActive],
        [[AGY, CLAUDE], [AGY, CLAUDE], ['antigravity', 'claude'], ['antigravity', 'claude'], 'antigravity'],
        `#118 a PC with no providers.codex: no Codex row, no Codex tab: ${JSON.stringify(older118)}`
      );
      assert.deepStrictEqual(
        (await sentNow118()).filter((c) => c.provider === 'codex'),
        [],
        '#118 nothing was sent for Codex to the older PC'
      );

      console.log(
        '[PASS] Adversarial #118: Codex accounts on the phone (Codex plan Phase 3): a PC that sends providers.codex gets ' +
          'Codex rows in the sidebar and cards on Pulse (label Codex, plan, two bars in the Codex tone, its own mark; a ' +
          'codex:default + Sign in row when nothing is signed in) and two Codex accounts never count as Antigravity in the ' +
          'standby notice; a waiting Codex sign-in is offered as Codex; the add tray offers a Codex tab only on a PC that ' +
          'lists Codex and starts a live-only code sign-in there; the device-code sheet shows the code and a safe https ' +
          'link only, no code field, and closes on the PC\'s success; Use, Rename, Move, Refresh and Remove name codex ' +
          'while a Codex send, a new session on a Codex account and any other step stay refused at the door; a Codex ' +
          'account\'s menu has no New session or Claude mode; an older PC shows no Codex row or tab'
      );
    } finally {
      srv.mockStatePayload = prevState118;
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        try { window.__theoAccountSignIn?.set(null); } catch {}
        const modal = document.getElementById('acct-signin-modal');
        if (modal) modal.hidden = true;
        document.querySelector('[data-add-tray-cancel]')?.click();
        if (window.__confirm118) window.confirm = window.__confirm118;
        delete window.__confirm118;
        delete window.__THEO_TEST_QUARANTINE_RES;
        delete window.__sent118;
        delete window.__acct118;
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
