'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #104: "Say yes" on the release tiers card and the tier-ready push (owner 2026-12-11, "#3"). A ready
// tier the card offers for the owner's yes (the report names a setting that holds it, no other PC's miss in it, not
// live) carries a Say yes button; a tap, or a tap on that tier's ready push (tag isabi-tier-ready-<tier>), opens a
// new session with the switch request filled in and sends nothing. Since 2026-12-12 the request is one isabi command,
// `tier_shadow_report.py --switch <tier> --live <the tiers live now>` (it counts again with ISABI_TIERS unset, needs the
// tier ready and the same tiers live, and dates both pins itself), then the tier checks and the tools lane; a live tier
// stays named in --live. A later tap replaces an unedited request this tab wrote with today's words (one copy) and brings it to
// the front from Pulse; an edited one is brought to the front as it is. Any other new-session draft (the owner's text,
// another tier's request, a linked Antigravity draft with its own model) is left exactly as it is, with a toast
// (red-team 2026-12-11, rounds 1 to 3). The service worker posts one push tap up to 4 times: one draft, no jump back
// to Pulse; the same list item tapped again after 5 s acts again; a hidden window acts only once in view and never on
// a tap another window took. An unclicked push never fills. A tier this page does not offer opens the card; a fresh state that offers it within
// 15 s opens the draft, unless the owner moved on or pressed a key. No button while the drill is owed, for a tier
// the setting does not name, a held-back or a live tier; a stale button only says so. Names are text. Phone: the
// button sits inside 12..378 px.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState104 = srv.mockStatePayload;
    const now104 = Date.now();
    const apiHits104 = [];
    const tiers104 = (over = {}) => ({
      v: 1,
      asOf: now104 - 40 * 60 * 1000,
      evidence: 16,
      batches: 17,
      shared: 5,
      bar: { batches: 15, tierBatches: 10, liveExitBatches: 10 },
      tiers: [
        { key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0, ready: true },
        { key: 'local', name: 'One industry', shadow: 1, misses: 0 },
        { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }
      ],
      missCount: 0,
      drill: { ok: 1, devices: 2, sentAt: now104 - 20 * 3600 * 1000 },
      switchSetting: 'cosmetic',
      ...over
    });
    const state104 = (tiers) => ({
      ok: true,
      groups: [],
      rows: [
        { id: 'r104-a', title: 'Say yes card', provider: 'claude', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', open: true, unread: false, at: now104 - 60000 }
      ],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      },
      releaseQueue: {
        v: 1, lock: null, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], leftOut: [], shipped: [],
        changedAt: now104 - 60000,
        ...(tiers ? { tiers } : {})
      }
    });
    const request104 = (name, key, shadow, liveKeys = 'none', liveNames = 'none') => [
      `Yes: switch the ${name} release tier on.`,
      '',
      `The ISABI release card reads it ready for my yes: 16 full runs that shipped, ${shadow} ${name} batches in shadow, 0 misses. Live now: ${liveNames}.`,
      '',
      `1. In isabi, on a fresh branch from main, run \`python build/tier_shadow_report.py --switch ${key} --live ${liveKeys}\`. It counts again with ISABI_TIERS unset and writes both pins, dated, only if ${name} still reads ready and the same tiers are live. If it refuses, stop and tell me why.`,
      '2. If it asks about the phone drill, ask me whether the drill push reached my phone. Only if I say it did, run the command it prints, with my answer as `--drill-word`; if it did not, stop and tell me (the drill runs again first). Never answer that for me.',
      '3. Run `python build/verify_release_tiers.py`, commit both files in one change, then ship it through the tools lane. If `TIERS_DEFAULT` changes on main before it ships, stop and ask me.'
    ].join('\n');
    const toastSeen104 = (text) => `[...document.querySelectorAll('#toast-stack .toast')].some((t) => t.textContent.includes(${JSON.stringify(text)}))`;
    const clearToasts104 = () => evalJs(`(() => { document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove()); return true; })()`);
    const stored104 = () => evalJs(`(() => { const d = JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}'); return d?.items?.__new__ || null; })()`);
    const waitCond104 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      const diag = await evalJs(`(() => ({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId, tab: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab, box: (document.getElementById('composer-input')?.value || '').slice(0, 80) }))()`).catch(() => null);
      throw new Error(`Adversarial #104 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    const sync104 = async (payload) => {
      srv.mockStatePayload = payload;
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
    };
    const prefs104 = () => evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}')`);
    const box104 = () => evalJs(`document.getElementById('composer-input')?.value || ''`);
    const openPop104 = () => evalJs(`(() => { const s = document.getElementById('ide-sec-release'); if (s.hidden) document.getElementById('ide-status-release')?.click(); return true; })()`);
    // The owner's own words in the new-session box, typed and given the box's 400 ms to save.
    const typeNew104 = async (text) => {
      await evalJs(`((text) => {
        const inp = document.getElementById('composer-input');
        inp.value = text;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })(${JSON.stringify(text)})`);
      await new Promise((r) => setTimeout(r, 550));
    };
    const openRow104 = () => evalJs(`(() => { window.__theoTestWs.applyNotificationNav({ tab: 'chat', threadId: 'r104-a', clicked: true }); return true; })()`);
    const tap104 = (ts, clicked = true, key = 'cosmetic') => evalJs(`((ts, clicked, key) => window.__theoTestWs.applyNotificationNav({ type: 'theo-nav', id: 'isabi-rel-tier-ready-' + key, tag: 'isabi-tier-ready-' + key, tab: 'pulse', url: './?tab=pulse', clicked, ts }))(${ts}, ${clicked}, ${JSON.stringify(key)})`);
    // A fresh page on the ready state, with the prefs and the saved drafts given (none: no draft at all).
    const boot104 = async (prefsOver = {}, drafts = null) => {
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      // The app page must be gone first: its own unload saves its drafts over anything written while it lingers.
      await waitCond104(`location.pathname.endsWith('/manifest.json') && document.readyState === 'complete'`, 'off the app page');
      await new Promise((r) => setTimeout(r, 150));
      srv.mockStatePayload = state104(tiers104());
      await evalJs(`((snap, prefsOver, drafts) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        // The harness empties saved drafts at every load unless a check opts in (as #53 does).
        if (drafts) sessionStorage.setItem('__theo_test_keep_drafts', '1');
        else sessionStorage.removeItem('__theo_test_keep_drafts');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_outbox_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(Object.assign({ activeTab: 'chat', composerMode: 'reply', selectedThreadId: 'r104-a', openEditorTabs: ['r104-a'], theme: 'dark', themeUserSet: true }, prefsOver)));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        if (drafts) localStorage.setItem('theo_composer_drafts_v1', JSON.stringify({ v: 1, items: drafts }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(prefsOver)}, ${JSON.stringify(drafts)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond104(`Boolean(document.getElementById('mobile-sync-btn'))`, 'boot sync btn');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      await waitCond104(`!document.getElementById('ide-status-release')?.hidden`, 'release item after boot');
    };
    try {
      srv.mockRequestLog = (p) => apiHits104.push(p);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await boot104();
      const cosmetic104 = request104('Cosmetic', 'cosmetic', 10);

      // 1. The ready tier's row carries one Say yes inside the popover; the rows short of the bar carry none.
      await waitCond104(`!document.getElementById('ide-status-release')?.hidden`, 'release item for the ready tier');
      await openPop104();
      await waitCond104(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes]'))`, 'Say yes in the popover');
      const pop104 = await evalJs(`(() => {
        const pop = document.getElementById('ide-sec-release').getBoundingClientRect();
        const rows = [...document.querySelectorAll('#ide-sidebar-release .ide-rl-tier-row')];
        return rows.map((r) => {
          const b = [...r.querySelectorAll('[data-tier-yes]')];
          const br = b[0]?.getBoundingClientRect();
          return { title: (r.querySelector('.ide-bg-title')?.textContent || '').trim(), n: b.length, text: b[0] ? b[0].textContent.trim() : '', key: b[0]?.dataset.tierYes || '', tip: b[0]?.getAttribute('data-micro-tip') || '', inRight: Boolean(b[0]?.closest('.ide-bg-right')), inside: br ? br.left >= pop.left && br.right <= pop.right && br.width > 0 : null };
        });
      })()`);
      assert.deepStrictEqual(pop104.map((r) => [r.title, r.n]), [['Cosmetic', 1], ['One industry', 0], ['Cross-industry visual', 0], ['Phone notice drill', 0]], `#104 one Say yes, on the ready row: ${JSON.stringify(pop104)}`);
      assert.ok(pop104[0].text === 'Say yes' && pop104[0].key === 'cosmetic' && pop104[0].inRight && pop104[0].inside, `#104 the button: ${JSON.stringify(pop104[0])}`);
      assert.strictEqual(pop104[0].tip, 'Opens a new session with the request to switch Cosmetic on filled in. Nothing is sent until you tap Send.');
      if (process.env.THEO_PWA_SHOT_DIR) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-say-yes-desktop-popover.png'), Buffer.from(shot.data, 'base64'));
      }

      // 2. A tap: a new Claude Code session with the request filled in, the popover closed, nothing sent.
      const sessIds104 = `[...new Set([...document.querySelectorAll('[data-ide-open-session]')].map((el) => el.getAttribute('data-ide-open-session')).filter((id) => id && id !== '__new__' && !id.startsWith('draft-new-')))].sort().join(',')`;
      const rowsBefore104 = await evalJs(sessIds104);
      await evalJs(`(() => { document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]').click(); return true; })()`);
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic release tier on.')`, 'request filled in');
      const yes104 = await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        const drafts = JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}');
        return { sel: p.selectedThreadId, mode: p.composerMode, tab: p.activeTab, parent: p.newSessionParentId || '', box: document.getElementById('composer-input').value, saved: drafts?.items?.__new__?.text || '', popHidden: document.getElementById('ide-sec-release').hidden, outbox: JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]').length };
      })()`);
      assert.ok(yes104.sel === '__new__' && yes104.mode === 'new-claude' && yes104.tab === 'chat' && !yes104.parent, `#104 a new session: ${JSON.stringify(yes104)}`);
      assert.strictEqual(yes104.box, cosmetic104, '#104 the request, word for word');
      assert.ok(yes104.saved === cosmetic104 && yes104.popHidden && yes104.outbox === 0, `#104 saved as a draft, popover closed, nothing queued: ${JSON.stringify(yes104)}`);
      await new Promise((r) => setTimeout(r, 400));
      assert.ok(!apiHits104.some((p) => p === '/api/send'), `#104 nothing sent: ${JSON.stringify(apiHits104)}`);
      assert.strictEqual(await evalJs(sessIds104), rowsBefore104, `#104 no session made: ${await evalJs(`JSON.stringify([...document.querySelectorAll('[data-ide-open-session]')].map((el) => el.getAttribute('data-ide-open-session')))`)}`);

      // 3. A second tap adds nothing; once the counts move, a tap replaces the tier's own request (one copy). A draft
      //    of the owner's own is left exactly as it is, with a toast; so is another tier's request (one tier a draft).
      const clickYes104 = (key) => evalJs(`((key) => { const s = document.getElementById('ide-sec-release'); if (s.hidden) document.getElementById('ide-status-release')?.click(); document.querySelector('#ide-sidebar-release [data-tier-yes="' + key + '"]').click(); return true; })(${JSON.stringify(key)})`);
      await clickYes104('cosmetic');
      await new Promise((r) => setTimeout(r, 250));
      assert.strictEqual(await box104(), cosmetic104, '#104 a second tap adds nothing');
      await sync104(state104(tiers104({ tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 11, misses: 0, ready: true }, { key: 'local', name: 'One industry', shadow: 1, misses: 0 }, { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }] })));
      await openPop104();
      await waitCond104(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('11 in shadow')`, 'counts moved');
      await clickYes104('cosmetic');
      await waitCond104(`(document.getElementById('composer-input')?.value || '').includes('11 Cosmetic batches')`, 'request renewed');
      assert.strictEqual(await box104(), request104('Cosmetic', 'cosmetic', 11), '#104 a tap after the counts move replaces the request, one copy');
      await sync104(state104(tiers104()));
      // Red-team round 2: a tap from Pulse with the request still open brings the chat to the front.
      await evalJs(`(() => { window.__theoTestWs.applyNotificationNav({ tab: 'pulse', clicked: true }); return true; })()`);
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse'`, 'on Pulse with the request open');
      await openPop104();
      await waitCond104(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('10 in shadow')`, 'counts back');
      await clickYes104('cosmetic');
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat' && (document.getElementById('composer-input')?.value || '') === ${JSON.stringify(cosmetic104)}`, 'a tap from Pulse shows the request');
      assert.strictEqual((await prefs104()).selectedThreadId, '__new__', '#104 the same draft, now in front');
      // An edited request is the owner's text: kept through a tap and a push tap, with a toast.
      const edited104 = cosmetic104.replace('Never answer that for me.', 'Never answer that for me. The drill reached my phone on 12-10.');
      await typeNew104(edited104);
      await clearToasts104();
      await clickYes104('cosmetic');
      await waitCond104(toastSeen104('Your Cosmetic yes draft is kept as it is. Send it, or clear it for fresh words.'), 'edited request kept (button)');
      assert.strictEqual(await box104(), edited104, '#104 an edited request is never replaced');
      // Red-team round 3: a push tap from Pulse shows that edited request, unchanged, rather than the card.
      await evalJs(`(() => { window.__theoTestWs.applyNotificationNav({ tab: 'pulse', clicked: true }); return true; })()`);
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse'`, 'on Pulse with the edited request');
      await clearToasts104();
      await tap104(Date.now());
      await waitCond104(`${toastSeen104('Your Cosmetic yes draft is kept as it is.')} && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'edited request shown (push)');
      await waitCond104(`(document.getElementById('composer-input')?.value || '') === ${JSON.stringify(edited104)}`, 'the edited draft in front');
      assert.strictEqual((await stored104())?.text, edited104, '#104 a push tap keeps the edited request too');
      await typeNew104('');
      await clickYes104('cosmetic');
      await waitCond104(`(document.getElementById('composer-input')?.value || '') === ${JSON.stringify(cosmetic104)}`, 'cleared draft takes the request again');
      await typeNew104('My own note on the tier.');
      const linkBefore104 = await prefs104();
      await clearToasts104();
      await clickYes104('cosmetic');
      await waitCond104(toastSeen104('Your new-session draft is kept as it is. Send or clear it, then Say yes.'), 'owner draft kept toast');
      const kept104 = await prefs104();
      assert.strictEqual(await box104(), 'My own note on the tier.', '#104 the owner draft is left as it is');
      assert.ok(kept104.selectedThreadId === '__new__' && kept104.composerMode === linkBefore104.composerMode && (kept104.newSessionParentId || '') === (linkBefore104.newSessionParentId || ''), `#104 the draft's session left alone: ${JSON.stringify(kept104)}`);
      // Two tiers ready: each yes pins its own tier; a draft holding one tier's yes refuses the other's.
      await typeNew104('');
      await sync104(state104(tiers104({
        tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0, ready: true }, { key: 'local', name: 'One industry', shadow: 10, misses: 0, ready: true }, { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }],
        switchSetting: 'cosmetic,local'
      })));
      await openPop104();
      await waitCond104(`document.querySelectorAll('#ide-sidebar-release [data-tier-yes]').length === 2`, 'two ready tiers');
      await clickYes104('cosmetic');
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic')`, 'first tier request');
      assert.strictEqual(await box104(), cosmetic104, '#104 one tier\'s yes pins only that tier');
      await new Promise((r) => setTimeout(r, 450));
      await clearToasts104();
      await clickYes104('local');
      await waitCond104(toastSeen104('Your new-session draft holds the Cosmetic yes. Send or clear it first: one tier at a time.'), 'second tier refused');
      assert.strictEqual(await box104(), cosmetic104, '#104 a second tier never joins the first tier\'s draft');
      await typeNew104('');
      await sync104(state104(tiers104()));
      await openPop104();
      await waitCond104(`document.querySelectorAll('#ide-sidebar-release [data-tier-yes]').length === 1`, 'back to one ready tier');

      // 4. A push tap is the Say yes: one draft though the worker posts it 4 times, and no jump back to Pulse.
      await typeNew104('');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session');
      const t1 = Date.now();
      for (let i = 0; i < 4; i += 1) assert.strictEqual(await tap104(t1), true, '#104 a tap is handled');
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic')`, 'push tap fills');
      await new Promise((r) => setTimeout(r, 300));
      const push104 = await prefs104();
      assert.ok(push104.selectedThreadId === '__new__' && push104.activeTab === 'chat', `#104 the push tap opened the draft and stayed: ${JSON.stringify(push104)}`);
      assert.strictEqual(await box104(), cosmetic104, '#104 one request from four posts');
      // The same list item tapped again later (same stamp, past 5 s) is a new tap.
      await typeNew104('');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session (1b)');
      await new Promise((r) => setTimeout(r, Math.max(0, t1 + 5200 - Date.now())));
      await tap104(t1);
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic')`, 'a later tap of the same item acts again');
      // A window out of view leaves the shared draft alone until it comes into view (8 s).
      await typeNew104('');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session (1c)');
      await evalJs(`(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); return true; })()`);
      assert.strictEqual(await tap104(Date.now()), true, '#104 a hidden window takes the tap');
      await new Promise((r) => setTimeout(r, 600));
      const hidden104 = await prefs104();
      assert.ok(hidden104.selectedThreadId === 'r104-a' && hidden104.activeTab === 'chat', `#104 a hidden window writes no draft: ${JSON.stringify(hidden104)}`);
      await evalJs(`(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); return true; })()`);
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic') && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '__new__'`, 'in view: the draft opens');
      // A tap another window already took (its shared mark) does nothing here when this window comes into view.
      await typeNew104('');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session (1d)');
      const t2 = Date.now();
      await evalJs(`((ts) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); return true; })(${t2})`);
      await tap104(t2);
      await evalJs(`((ts) => { localStorage.setItem('theo_tier_yes_tap_taken_v1', 'cosmetic|' + ts); delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); return true; })(${t2})`);
      await new Promise((r) => setTimeout(r, 600));
      const taken104 = await prefs104();
      assert.ok(taken104.selectedThreadId === 'r104-a' && taken104.activeTab === 'chat', `#104 a tap another window took does nothing here: ${JSON.stringify(taken104)}`);

      // 5. An unclicked push (the app resumed after it came) only shows Pulse: no draft.
      await typeNew104('');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session (2)');
      await tap104(Date.now(), false);
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse'`, 'unclicked push shows Pulse');
      const unclicked104 = await evalJs(`(() => ({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId, saved: JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}')?.items?.__new__?.text || '' }))()`);
      assert.ok(unclicked104.sel === 'r104-a' && !unclicked104.saved.includes('Yes: switch'), `#104 an unclicked push fills nothing: ${JSON.stringify(unclicked104)}`);

      // 6. A tap on a tier this page does not offer (a cold start's cached state, the drill still owed) opens the card;
      //    a fresh state that offers it within 15 s opens the draft. The owner moving on first cancels that.
      await sync104(state104(tiers104({ drill: undefined, switchSetting: undefined, waitsForDrill: true })));
      await openPop104();
      await waitCond104(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('phone drill first') && !document.querySelector('#ide-sidebar-release [data-tier-yes]')`, 'not offered state');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'on a session before the cold tap');
      await tap104(Date.now());
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse' && Boolean(document.querySelector('#pulse-release-tiers-card.is-open'))`, 'card opened for a tier not offered');
      assert.strictEqual((await prefs104()).selectedThreadId, 'r104-a', '#104 no draft from a state that does not offer it');
      await sync104(state104(tiers104()));
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic') && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '__new__'`, 'fresh state opens the draft', 8000);
      await typeNew104('');
      await sync104(state104(tiers104({ drill: undefined, switchSetting: undefined, waitsForDrill: true })));
      await openPop104();
      await waitCond104(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('phone drill first') && !document.querySelector('#ide-sidebar-release [data-tier-yes]')`, 'not offered again');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session (3)');
      await tap104(Date.now());
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse'`, 'card for the second cold tap');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'the owner moved on');
      await sync104(state104(tiers104()));
      await new Promise((r) => setTimeout(r, 1500));
      const moved104 = await evalJs(`(() => ({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId, saved: JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}')?.items?.__new__?.text || '' }))()`);
      assert.ok(moved104.sel === 'r104-a' && !moved104.saved.includes('Yes: switch'), `#104 moving on cancels the wait: ${JSON.stringify(moved104)}`);
      // A key pressed while the card waits (typing in the palette or a search) cancels it too.
      await sync104(state104(tiers104({ drill: undefined, switchSetting: undefined, waitsForDrill: true })));
      await openPop104();
      await waitCond104(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('phone drill first') && !document.querySelector('#ide-sidebar-release [data-tier-yes]')`, 'not offered (key)');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'on a session before the key tap');
      await tap104(Date.now());
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse'`, 'card for the key tap');
      await evalJs(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); return true; })()`);
      await sync104(state104(tiers104()));
      await new Promise((r) => setTimeout(r, 1500));
      const keyed104 = await evalJs(`(() => ({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId, saved: JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}')?.items?.__new__?.text || '' }))()`);
      assert.ok(keyed104.sel === 'r104-a' && !keyed104.saved.includes('Yes: switch'), `#104 a key press cancels the wait: ${JSON.stringify(keyed104)}`);

      // 7. Which tiers get a yes: none while the drill is owed or for a tier the setting does not name; none on a live
      //    tier; a tier ready beside a live one writes both (report order). A tier name is text.
      const buttons104 = async (tiers, label) => {
        await sync104(state104(tiers));
        await openPop104();
        await waitCond104(`Boolean(document.querySelector('#ide-sidebar-release .ide-rl-tiers-head'))`, label);
        await new Promise((r) => setTimeout(r, 150));
        return evalJs(`[...document.querySelectorAll('#ide-sidebar-release [data-tier-yes]')].map((b) => b.dataset.tierYes)`);
      };
      assert.deepStrictEqual(await buttons104(tiers104({ switchSetting: undefined, waitsForDrill: true }), 'drill owed'), [], '#104 no yes while the drill is owed');
      assert.deepStrictEqual(await buttons104(tiers104({ switchSetting: 'local' }), 'setting names another tier'), [], '#104 no yes for a tier the setting does not name');
      // Held back: another PC's copy holds a miss in the ready tier (the real fleet merge, as in #98 2b).
      const ingest104 = (devId, tiers) => evalJs(`((devId, tiers) => {
        const now = Date.now();
        window.__theoIngestHostState({
          device: { id: devId, name: devId, online: true }, deviceId: devId, deviceName: devId, online: true, generatedAt: now, rows: [],
          releaseQueue: { v: 1, changedAt: now - 3600000, lock: null, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], leftOut: [], shipped: [], ...(tiers ? { tiers } : {}) }
        }, devId);
        return true;
      })(${JSON.stringify(devId)}, ${JSON.stringify(tiers)})`);
      await sync104(state104(tiers104()));
      await ingest104('pc-a104', tiers104());
      await ingest104('pc-b104', {
        v: 1, asOf: now104 - 3600 * 1000, evidence: 2, batches: 2, shared: 1,
        tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 1, misses: 1 }],
        missCount: 1,
        misses: [{ at: now104 - 3600 * 1000, version: '19.6.581', tier: 'cosmetic', gate: 'isabi-app/build/verify_y.mjs' }]
      });
      await openPop104();
      await waitCond104(`Boolean(document.querySelector('#ide-sidebar-release .ide-rl-caption.is-alert'))`, 'held back');
      assert.deepStrictEqual(await evalJs(`[...document.querySelectorAll('#ide-sidebar-release [data-tier-yes]')].map((b) => b.dataset.tierYes)`), [], '#104 no yes on a held-back tier');
      await ingest104('pc-a104', null);
      await ingest104('pc-b104', null);
      await waitCond104(`!document.querySelector('#ide-sidebar-release .ide-rl-caption.is-alert')`, 'held back cleared');
      const liveAnd104 = tiers104({
        tiers: [
          { key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0, live: true, liveBatches: 3 },
          { key: 'local', name: 'One industry "x" <img src=x onerror="window.__xss104=1">', shadow: 10, misses: 0, ready: true },
          { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }
        ],
        switchSetting: 'cosmetic,local'
      });
      assert.deepStrictEqual(await buttons104(liveAnd104, 'live and ready'), ['local'], '#104 a yes for the ready tier only, none on the live one');
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#ide-sidebar-release img')) || Boolean(window.__xss104)`), false, '#104 the name is text');
      await openRow104();
      await openPop104();
      await evalJs(`(() => { document.querySelector('#ide-sidebar-release [data-tier-yes="local"]').click(); return true; })()`);
      await waitCond104(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the One industry')`, 'live tier kept in the setting');
      assert.strictEqual(await box104(), request104('One industry "x" <img src=x onerror="window.__xss104=1">', 'local', 10, 'cosmetic', 'Cosmetic'), '#104 the live tier is named in --live, so the switch keeps it on and refuses if it changed');
      await typeNew104('');

      // 8. A stale button (the card moved on before the tap) only says so: no draft.
      await sync104(state104(tiers104({ switchSetting: undefined, waitsForDrill: true })));
      await openPop104();
      await waitCond104(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('phone drill first') && !document.querySelector('#ide-sidebar-release [data-tier-yes]')`, 'not offered for the stale button');
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'back on a session (4)');
      await new Promise((r) => setTimeout(r, 300));
      await evalJs(`(() => { const b = document.createElement('button'); b.type = 'button'; b.dataset.tierYes = 'cosmetic'; b.id = 'stale-yes-104'; document.body.appendChild(b); b.click(); b.remove(); return true; })()`);
      await waitCond104(`[...document.querySelectorAll('#toast-stack .toast')].some((t) => t.textContent.includes('does not read ready for your yes any more'))`, 'stale button toast');
      assert.strictEqual((await prefs104()).selectedThreadId, 'r104-a', '#104 a stale button opens no draft');

      // 8b. Red-team 2026-12-11: a linked Antigravity draft with its own model (a "+ Phase N" start) stays exactly as it
      //     is through a Say yes and a push tap: text, parent link, provider, model; only a toast says why.
      const seeded104 = { text: 'Phase 6 prompt the owner is writing', refs: [], at: Date.now(), parentId: 'r104-a', modelOverride: { provider: 'antigravity', modelId: 'gemini-4-carbon', effort: 'high' } };
      await boot104({ composerMode: 'new-antigravity', selectedThreadId: '__new__', newSessionParentId: 'r104-a', newDraftTabProv: 'antigravity' }, { __new__: seeded104 });
      await waitCond104(`(document.getElementById('composer-input')?.value || '') === ${JSON.stringify(seeded104.text)}`, 'seeded draft in the box');
      const seedPrefs104 = await prefs104();
      await clickYes104('cosmetic');
      await waitCond104(toastSeen104('Your new-session draft is kept as it is.'), 'seeded draft kept (button)');
      // (Pulse itself is drawn only once this reloaded page pairs again; the tap's own steps are what count here.)
      await clearToasts104();
      await tap104(Date.now());
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse' && ${toastSeen104('Your new-session draft is kept as it is.')}`, 'seeded draft: the push keeps it and shows Pulse');
      await new Promise((r) => setTimeout(r, 700));
      const after104 = await prefs104();
      const storedAfter104 = await stored104();
      assert.ok(
        after104.selectedThreadId === '__new__' && after104.composerMode === 'new-antigravity' && after104.newSessionParentId === 'r104-a' &&
          (after104.newSessionGroupId || '') === (seedPrefs104.newSessionGroupId || ''),
        `#104 the linked draft's session is untouched: ${JSON.stringify(after104)}`
      );
      assert.ok(
        storedAfter104 && storedAfter104.text === seeded104.text && storedAfter104.parentId === 'r104-a' && storedAfter104.modelOverride?.provider === 'antigravity' && storedAfter104.modelOverride?.modelId === 'gemini-4-carbon',
        `#104 the stored draft keeps its text, link and model: ${JSON.stringify(storedAfter104)}`
      );
      // The same draft seen from another session (not in the new-session box): still kept.
      await openRow104();
      await waitCond104(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r104-a'`, 'seeded: on a session');
      await clearToasts104();
      await clickYes104('cosmetic');
      await waitCond104(toastSeen104('Your new-session draft is kept as it is.'), 'seeded draft kept from a session');
      const stored2104 = await stored104();
      assert.ok((await prefs104()).selectedThreadId === 'r104-a' && stored2104?.text === seeded104.text && stored2104?.modelOverride?.modelId === 'gemini-4-carbon', `#104 kept from a session too: ${JSON.stringify(stored2104)}`);
      await boot104();

      // 9. Phone Pulse: the button inside 12..378 px; a tap opens the draft.
      await sync104(state104(tiers104()));
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await evalJs(`(() => { document.querySelector('[data-tab="pulse"]')?.click(); return true; })()`);
      await waitCond104(`Boolean(document.querySelector('#pulse-release-tiers-card.is-open [data-tier-yes="cosmetic"]'))`, 'phone card button');
      const mob104 = await evalJs(`(() => {
        const b = document.querySelector('#pulse-release-tiers-card [data-tier-yes="cosmetic"]').getBoundingClientRect();
        return { left: b.left, right: b.right, h: b.height, overflow: document.documentElement.scrollWidth > window.innerWidth };
      })()`);
      assert.ok(mob104.left >= 12 && mob104.right <= 378 && mob104.h > 0 && !mob104.overflow, `#104 phone button bounds: ${JSON.stringify(mob104)}`);
      if (process.env.THEO_PWA_SHOT_DIR) {
        await evalJs(`(() => { document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove()); document.getElementById('pulse-release-tiers-card')?.scrollIntoView({ block: 'center' }); return true; })()`);
        await new Promise((r) => setTimeout(r, 150));
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-say-yes-phone-card.png'), Buffer.from(shot.data, 'base64'));
      }
      await evalJs(`(() => { document.querySelector('#pulse-release-tiers-card [data-tier-yes="cosmetic"]').click(); return true; })()`);
      await waitCond104(`(document.getElementById('composer-input')?.value || '') === ${JSON.stringify(cosmetic104)} && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'phone tap opens the draft');
      if (process.env.THEO_PWA_SHOT_DIR) {
        await new Promise((r) => setTimeout(r, 300));
        await evalJs(`(() => { document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove()); const i = document.getElementById('composer-input'); if (i) i.scrollTop = 0; return true; })()`);
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-say-yes-phone-draft.png'), Buffer.from(shot.data, 'base64'));
      }
      assert.ok(!apiHits104.some((p) => p === '/api/send'), `#104 nothing sent at all: ${JSON.stringify(apiHits104)}`);
      console.log('[PASS] Adversarial #104: Say yes on a ready tier (one button on its row, inside the popover and the phone card; a tap opens a new Claude Code session with the switch request filled in word for word (one command, tier_shadow_report.py --switch with the tiers live named), saved as a draft, nothing sent; a second tap adds nothing, a tap after the counts move renews it, a tap from Pulse brings it to the front; the owner\'s draft, an edited request (brought to the front as it is), another tier\'s request and a linked Antigravity draft with its own model are left untouched with a toast; a push tap is the same yes, one draft from four posts, no jump back, the same item again after 5 s acts, a hidden window acts only once in view and never on a tap another window took; an unclicked push fills nothing; a tier not offered opens the card and a fresh offer within 15 s opens the draft unless the owner moved on or pressed a key; no yes while the drill is owed, for a tier the setting does not name, a tier another PC\'s miss holds back or a live tier; a live tier stays on in the setting; a stale button says so; names as text)');
    } finally {
      srv.mockStatePayload = prevState104;
      srv.mockRequestLog = null;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); sessionStorage.removeItem('__theo_test_keep_drafts'); sessionStorage.removeItem('theo_tier_yes_fills_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_tier_yes_tap_taken_v1');
        // Each Say yes noted its request's first line for the send that carries it (js/chat.js noteTierYesPending).
        try {
          const pend = JSON.parse(localStorage.getItem('theo_grouping_pending_v1') || '[]');
          if (Array.isArray(pend)) localStorage.setItem('theo_grouping_pending_v1', JSON.stringify(pend.filter((p) => !String(p?.key || '').startsWith('isabi-tier-yes:'))));
        } catch {}
        return true;
      })()`).catch(() => {});
    }
  }
};
