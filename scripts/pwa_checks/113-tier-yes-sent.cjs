'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #113: "Yes sent" on the release tier row (owner 2026-12-12, "#2"). A Say yes tap notes its request
// (nothing recorded); the new-session send that carries it is recorded against its real session and sent to the store
// once (`grouping_starts`, key isabi-tier-yes:<tier>|<hash of the setting>). From then on the tier's row reads "Yes
// sent" instead of Say yes, and the button opens that session; a push tap opens it too, with a toast, and fills no
// second draft. Another device learns it from the store and flips its row. It stays on a Held row, goes once the tier
// is live, does not count for a yes given while other tiers were live, and lapses after 3 days. A send queued for a
// PC reads "Yes sent" without a session to open until its result names one. The request is the one isabi command
// (`tier_shadow_report.py --switch <tier> --live <tiers>`). Phone: the button sits inside 12..378 px.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState113 = srv.mockStatePayload;
    const prevThreads113 = srv.mockThreadHandler;
    const now113 = Date.now();
    const tiers113 = (over = {}) => ({
      v: 1,
      asOf: now113 - 40 * 60 * 1000,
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
      drill: { ok: 1, devices: 2, sentAt: now113 - 20 * 3600 * 1000 },
      switchSetting: 'cosmetic',
      ...over
    });
    const baseRow113 = { provider: 'claude', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', unread: false };
    const state113 = (tiers, yesRows = []) => ({
      ok: true,
      groups: [],
      rows: [
        { ...baseRow113, id: 'r113-a', title: 'Tier card', open: true, at: now113 - 60000 },
        ...yesRows.map((id) => ({ ...baseRow113, id, title: 'Yes: switch the Cosmetic release tier on.', open: true, at: now113 - 1000 }))
      ],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      },
      releaseQueue: {
        v: 1, lock: null, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], leftOut: [], shipped: [],
        changedAt: now113 - 60000,
        ...(tiers ? { tiers } : {})
      }
    });
    const thread113 = (id) => ({ id, provider: 'claude', title: 'Yes: switch the Cosmetic release tier on.', model: 'Claude Opus 5.5', messages: [{ id: `u-${id}`, role: 'user', text: 'Yes: switch the Cosmetic release tier on.', toolCalls: [] }] });
    const waitCond113 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      const diag = await evalJs(`(() => ({ sel: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId, tab: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab, box: (document.getElementById('composer-input')?.value || '').slice(0, 60), starts: Object.keys(window.__theoGrouping?.starts?.() || {}), drafts: window.__theoGrouping?.draftStarts?.(), pop: (document.getElementById('ide-sidebar-release')?.textContent || '').replace(/\\s+/g, ' ').slice(0, 300) }))()`).catch(() => null);
      throw new Error(`Adversarial #113 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    const sync113 = async (payload) => {
      srv.mockStatePayload = payload;
      await evalJs(`(() => { document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
    };
    const prefs113 = () => evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}')`);
    const openPop113 = () => evalJs(`(() => { const s = document.getElementById('ide-sec-release'); if (s.hidden) document.getElementById('ide-status-release')?.click(); return true; })()`);
    const openRow113 = async (label) => {
      await evalJs(`(() => { window.__theoTestWs.applyNotificationNav({ tab: 'chat', threadId: 'r113-a', clicked: true }); return true; })()`);
      await waitCond113(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'r113-a'`, label);
    };
    const tap113 = (ts) => evalJs(`((ts) => window.__theoTestWs.applyNotificationNav({ type: 'theo-nav', id: 'isabi-rel-tier-ready-cosmetic', tag: 'isabi-tier-ready-cosmetic', tab: 'pulse', url: './?tab=pulse', clicked: true, ts }))(${ts})`);
    const toastSeen113 = (text) => `[...document.querySelectorAll('#toast-stack .toast')].some((t) => t.textContent.includes(${JSON.stringify(text)}))`;
    const clearToasts113 = () => evalJs(`(() => { document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove()); return true; })()`);
    // The tier rows of the popover: title, sub, the Say yes and Yes sent buttons.
    const rowsOf113 = (root = '#ide-sidebar-release') => evalJs(`(() => [...document.querySelectorAll(${JSON.stringify(`${root} .ide-rl-tier-row`)})].map((r) => {
      const sent = r.querySelector('[data-tier-yes-sent]');
      return {
        title: (r.querySelector('.ide-bg-title')?.textContent || '').trim(),
        sub: (r.querySelector('.ide-bg-sub')?.textContent || '').trim(),
        yes: r.querySelectorAll('[data-tier-yes]').length,
        sent: sent ? { text: sent.textContent.trim(), open: sent.getAttribute('data-ide-open-session') || '', prov: sent.getAttribute('data-session-prov') || '', disabled: sent.getAttribute('aria-disabled') === 'true', tip: sent.getAttribute('data-micro-tip') || '' } : null
      };
    }))()`);
    const sendNew113 = (res) => evalJs(`((res) => {
      window.__theoLastQuarantinedCmd = null;
      window.__THEO_TEST_QUARANTINE_RES = () => Promise.resolve(res);
      document.getElementById('composer-send-btn')?.click();
      return true;
    })(${JSON.stringify(res)})`);
    let saved113 = null;
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await waitCond113(`location.pathname.endsWith('/manifest.json') && document.readyState === 'complete'`, 'off the app page');
      await new Promise((r) => setTimeout(r, 150));
      srv.mockStatePayload = state113(tiers113());
      srv.mockThreadHandler = (sp) => (String(sp.get('id') || '').startsWith('t113-') ? thread113(sp.get('id')) : null);
      saved113 = await evalJs(`((snap, storeUrl) => {
        const keep = {};
        for (const k of ['theo_grouping_starts_v1', 'theo_grouping_pending_v1', 'theo_grouping_held_v1']) keep[k] = localStorage.getItem(k);
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_tier_yes_fills_v1');
        sessionStorage.removeItem('__theo_test_keep_drafts');
        for (const k of ['theo_composer_drafts_v1', 'theo_remote_outbox_v1', 'theo_grouping_starts_v1', 'theo_grouping_pending_v1', 'theo_grouping_held_v1', 'theo_tier_yes_tap_taken_v1']) localStorage.removeItem(k);
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'chat', composerMode: 'reply', selectedThreadId: 'r113-a', openEditorTabs: ['r113-a'], theme: 'dark', themeUserSet: true, cloudUrl: storeUrl, cloudKey: 'mock-cloud-key-113' }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
        return keep;
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(`${baseUrl}/mock-store-113`)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond113(`Boolean(document.getElementById('mobile-sync-btn')) && Boolean(window.__theoGrouping)`, 'boot + grouping hook');
      // The store: an in-page stand-in that merges `grouping_starts` like the Worker (newest start wins).
      await evalJs(`(() => {
        window.__theoStore113 = { items: {}, calls: [] };
        window.__origFetch113 = window.fetch;
        window.fetch = async (url, init) => {
          const u = String(url || '');
          if (!u.includes('/mock-store-113')) return window.__origFetch113(url, init);
          let b = {};
          try { b = JSON.parse(String(init?.body || '{}')); } catch {}
          const st = window.__theoStore113;
          st.calls.push(b);
          const doc = () => ({ items: JSON.parse(JSON.stringify(st.items)), updatedAt: Math.max(0, ...Object.values(st.items).map((e) => e.at)) });
          const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
          if (b.op === 'patch' && b.patch && b.patch.grouping_starts) {
            for (const [k, e] of Object.entries(b.patch.grouping_starts.items || {})) {
              const cur = st.items[k];
              if (!cur || e.at > cur.at || (e.at === cur.at && e.threadId > cur.threadId)) st.items[k] = e;
            }
            return json({ ok: true, serverTime: new Date().toISOString(), grouping_starts: doc() });
          }
          return json({ ok: true, serverTime: new Date().toISOString(), docs: Object.keys(st.items).length ? { grouping_starts: doc() } : {} });
        };
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoGrouping.reload();
        document.getElementById('mobile-sync-btn')?.click();
        return true;
      })()`);
      await waitCond113(`!document.getElementById('ide-status-release')?.hidden`, 'release item for the ready tier');

      // 1. A Say yes tap notes the request (one command, the tiers live named) and records nothing.
      await openPop113();
      await waitCond113(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]'))`, 'Say yes offered');
      await evalJs(`(() => { document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]').click(); return true; })()`);
      await waitCond113(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic release tier on.')`, 'request filled in');
      const tap1 = await evalJs(`(() => {
        const G = window.__theoGrouping;
        const p = G.pending().filter((x) => String(x.key).startsWith('isabi-tier-yes:'));
        return { pending: p, head: G.lineHash('Yes: switch the Cosmetic release tier on.'), starts: G.starts(), patches: window.__theoStore113.calls.filter((c) => c.op === 'patch').length, box: document.getElementById('composer-input').value };
      })()`);
      assert.ok(tap1.pending.length === 1 && /^isabi-tier-yes:cosmetic\|[a-z0-9]{14}$/.test(tap1.pending[0].key) && tap1.pending[0].head === tap1.head, `#113 the tap notes the request's first line: ${JSON.stringify(tap1)}`);
      assert.ok(Object.keys(tap1.starts).length === 0 && tap1.patches === 0, `#113 a tap records nothing: ${JSON.stringify(tap1)}`);
      assert.ok(tap1.box.includes('`python build/tier_shadow_report.py --switch cosmetic --live none`') && tap1.box.includes('Live now: none.') && tap1.box.includes('Only if I say it did, run the command it prints, with my answer as `--drill-word`') && !/[—→]/.test(tap1.box), `#113 the request is the one command: ${tap1.box}`);
      const key113 = tap1.pending[0].key;

      // 2. The send that carries it: recorded against the real session and sent to the store once.
      await sendNew113({ ok: true, mode: 'local_ws', out: { ok: true, id: 't113-yes' } });
      await waitCond113(`window.__theoGrouping.starts()[${JSON.stringify(key113)}]?.threadId === 't113-yes' && !window.__theoGrouping.starts()[${JSON.stringify(key113)}]?.unsent && Boolean(window.__theoStore113.items[${JSON.stringify(key113)}])`, 'yes recorded and stored');
      const stored1 = await evalJs(`(() => { const p = window.__theoStore113.calls.filter((c) => c.op === 'patch'); return { n: p.length, keys: Object.keys(p[0]?.patch?.grouping_starts?.items || {}), entry: window.__theoStore113.items[${JSON.stringify(key113)}] }; })()`);
      assert.ok(stored1.n === 1 && stored1.keys.length === 1 && stored1.keys[0] === key113 && stored1.entry.threadId === 't113-yes' && stored1.entry.provider === 'claude', `#113 one store patch for the yes: ${JSON.stringify(stored1)}`);
      await sync113(state113(tiers113(), ['t113-yes']));

      // 3. The row reads "Yes sent" and opens that session; no Say yes anywhere; the caption says so.
      await openPop113();
      await waitCond113(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes-sent="cosmetic"]'))`, 'Yes sent on the row');
      const rows3 = await rowsOf113();
      const caption3 = await evalJs(`[...document.querySelectorAll('#ide-sidebar-release .ide-rl-caption.is-ready')].map((c) => c.textContent.trim())`);
      assert.deepStrictEqual(rows3[0], { title: 'Cosmetic', sub: '10 in shadow, bar met · 0 misses · yes sent', yes: 0, sent: { text: 'Yes sent', open: 't113-yes', prov: 'claude', disabled: false, tip: 'Your yes for Cosmetic is sent. Opens that session.' } }, `#113 the Cosmetic row: ${JSON.stringify(rows3)}`);
      assert.ok(rows3.every((r) => r.yes === 0) && rows3.slice(1).every((r) => !r.sent), `#113 no Say yes, Yes sent only on its tier: ${JSON.stringify(rows3)}`);
      assert.deepStrictEqual(caption3, ['Yes sent: Cosmetic goes on once it ships'], `#113 caption: ${JSON.stringify(caption3)}`);
      if (process.env.THEO_PWA_SHOT_DIR) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-yes-sent-desktop-popover.png'), Buffer.from(shot.data, 'base64'));
      }
      await openRow113('on another session before the Yes sent tap');
      await openPop113();
      await waitCond113(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes-sent="cosmetic"]'))`, 'Yes sent again in the popover');
      await evalJs(`(() => { document.querySelector('#ide-sidebar-release [data-tier-yes-sent="cosmetic"]').click(); return true; })()`);
      await waitCond113(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 't113-yes' && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'Yes sent opens the session');
      assert.strictEqual(await evalJs(`document.getElementById('ide-sec-release').hidden`), true, '#113 the popover closes on the tap');

      // 4. A push tap opens that session too, with a toast; no second draft.
      await openRow113('on another session before the push tap');
      await clearToasts113();
      await tap113(Date.now());
      await waitCond113(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 't113-yes' && ${toastSeen113('Your yes for Cosmetic is sent already: this is its session.')}`, 'push tap opens the sent session');
      const push4 = await evalJs(`(() => ({ mode: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').composerMode, draft: JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}')?.items?.__new__?.text || '' }))()`);
      assert.ok(push4.mode === 'reply' && !push4.draft.includes('Yes: switch'), `#113 no second draft from the push: ${JSON.stringify(push4)}`);

      // 5. Another device (a fresh page on the local bridge, no grouping bar on screen): nothing known until the store
      //    says so; the tiers card asks the store by itself and the row flips in place (red-team 2026-12-12).
      const held5 = await evalJs(`(() => { window.__theoStore113.held = window.__theoStore113.items; window.__theoStore113.items = {}; localStorage.removeItem('theo_grouping_starts_v1'); localStorage.removeItem('theo_grouping_pending_v1'); window.__theoGrouping.reload(); return Object.keys(window.__theoStore113.held).length; })()`);
      assert.strictEqual(held5, 1, '#113 the store holds the one yes');
      await openRow113('on a session as the other device');
      await sync113(state113(tiers113(), ['t113-yes']));
      await openPop113();
      await waitCond113(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]')) && !document.querySelector('#ide-sidebar-release [data-tier-yes-sent]')`, 'the other device offers Say yes before it knows');
      const reads5 = await evalJs(`(() => { window.__theoStore113.items = window.__theoStore113.held; window.__theoGrouping.reload(); return window.__theoStore113.calls.filter((c) => c.op === 'get_docs' && Array.isArray(c.keys) && c.keys.join() === 'grouping_starts').length; })()`);
      await sync113(state113(tiers113(), ['t113-yes']));
      await openPop113();
      await waitCond113(`document.querySelector('#ide-sidebar-release [data-tier-yes-sent="cosmetic"]')?.getAttribute('data-ide-open-session') === 't113-yes' && !document.querySelector('#ide-sidebar-release [data-tier-yes]')`, 'the card reads the store and flips the row to Yes sent');
      const reads5b = await evalJs(`window.__theoStore113.calls.filter((c) => c.op === 'get_docs' && Array.isArray(c.keys) && c.keys.join() === 'grouping_starts').length`);
      assert.ok(reads5b > reads5, `#113 the card itself asked the store (${reads5} -> ${reads5b} reads)`);

      // 6. A Held row (the count not every PC's) keeps Yes sent; once live, it is gone.
      await sync113(state113(tiers113({
        tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0 }, { key: 'local', name: 'One industry', shadow: 1, misses: 0 }, { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }],
        switchSetting: '', held: { kind: 'stale', pc: 'PcB', at: now113 - 26 * 3600 * 1000 }, heldReady: ['cosmetic']
      }), ['t113-yes']));
      await openPop113();
      await waitCond113(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes("waits for every PC's count")`, 'held row');
      const rows6 = await rowsOf113();
      assert.ok(rows6[0].title === 'Cosmetic' && rows6[0].sent?.open === 't113-yes' && rows6[0].yes === 0, `#113 a Held row keeps Yes sent: ${JSON.stringify(rows6)}`);
      // (One industry ready beside it keeps the desktop item up: a live tier alone is no news.)
      await sync113(state113(tiers113({
        tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0, live: true, liveBatches: 1 }, { key: 'local', name: 'One industry', shadow: 10, misses: 0, ready: true }, { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }],
        switchSetting: 'cosmetic,local'
      }), ['t113-yes']));
      await openPop113();
      await waitCond113(`(document.getElementById('ide-sidebar-release')?.textContent || '').includes('1 of 10 live batches')`, 'live row');
      const rows6b = await rowsOf113();
      assert.ok(rows6b[0].title === 'Cosmetic' && rows6b[0].yes === 0 && !rows6b[0].sent && rows6b[1].yes === 1 && !rows6b[1].sent, `#113 a live tier has neither button: ${JSON.stringify(rows6b)}`);

      // 7. A yes given while other tiers were live does not count for another setting; a yes past 3 days lapses.
      await sync113(state113(tiers113({
        tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0, ready: true }, { key: 'local', name: 'One industry', shadow: 10, misses: 0, live: true, liveBatches: 2 }, { key: 'propagation', name: 'Cross-industry visual', shadow: 4, misses: 0 }],
        switchSetting: 'cosmetic,local'
      }), ['t113-yes']));
      await openPop113();
      await waitCond113(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]')) && !document.querySelector('#ide-sidebar-release [data-tier-yes-sent]')`, 'another setting: Say yes again');
      await evalJs(`((key) => {
        const old = Date.now() - 3 * 86400000 - 60000;
        window.__theoStore113.items[key] = { ...window.__theoStore113.items[key], at: old };
        const raw = JSON.parse(localStorage.getItem('theo_grouping_starts_v1') || '{"v":1,"items":{}}');
        raw.items[key] = { ...raw.items[key], at: old };
        localStorage.setItem('theo_grouping_starts_v1', JSON.stringify(raw));
        window.__theoGrouping.reload();
        return true;
      })(${JSON.stringify(key113)})`);
      await sync113(state113(tiers113(), ['t113-yes']));
      await openPop113();
      // The previous setting also offers Cosmetic. Wait for the refreshed
      // setting and its rendered row before testing expiry and clicking.
      await waitCond113(`window.__theoTestWs.getState()?.releaseQueue?.tiers?.switchSetting === 'cosmetic' &&
        document.getElementById('ide-sidebar-release')?.textContent.includes('1 of 10 in shadow')`, 'cosmetic-only setting restored');
      await waitCond113(`Boolean(document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]')) && !document.querySelector('#ide-sidebar-release [data-tier-yes-sent]')`, 'a yes past 3 days lapses');

      // 8. A send queued for a PC: "Yes sent" with no session to open (a push tap says it waits) until its result
      //    names the session.
      await evalJs(`(() => { document.querySelector('#ide-sidebar-release [data-tier-yes="cosmetic"]').click(); return true; })()`);
      await waitCond113(`(document.getElementById('composer-input')?.value || '').startsWith('Yes: switch the Cosmetic release tier on.')`, 'request filled in again');
      await sendNew113({ ok: true, mode: 'cloud', id: 'cmd-113q' });
      await waitCond113(`Object.values(window.__theoGrouping.draftStarts()).some((l) => l.some((k) => k.key === ${JSON.stringify(key113)}))`, 'queued send held');
      await evalJs(`(() => { window.__theoGrouping.clearPendingBind(); return true; })()`);
      await openRow113('on a session after the queued send');
      await sync113(state113(tiers113(), ['t113-yes']));
      await openPop113();
      await waitCond113(`document.querySelector('#ide-sidebar-release [data-tier-yes-sent="cosmetic"]')?.getAttribute('aria-disabled') === 'true'`, 'queued: Yes sent, nothing to open');
      const rows8 = await rowsOf113();
      assert.deepStrictEqual(rows8[0].sent, { text: 'Yes sent', open: '', prov: '', disabled: true, tip: 'Your yes for Cosmetic is sent and waits for a PC to start its session.' }, `#113 queued yes: ${JSON.stringify(rows8)}`);
      await openRow113('on a session before the queued push tap');
      await clearToasts113();
      await tap113(Date.now());
      await waitCond113(`${toastSeen113('Your yes for Cosmetic is sent and waits for a PC to start its session.')} && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'pulse'`, 'queued push tap: toast and the card');
      assert.strictEqual((await prefs113()).selectedThreadId, 'r113-a', '#113 a queued yes opens no draft');
      // The command id the page keeps for that send (as #80 reads it), then its result naming the session.
      const cmd8 = await evalJs(`(window.__theoGrouping.held().find((h) => h.keys.some((k) => k.key === ${JSON.stringify(key113)}))?.cmdId) || ''`);
      assert.ok(cmd8, '#113 the queued send keeps its command id');
      await evalJs(`((id) => { window.__theoGrouping.resolveQueue({ results: { [id]: { ok: true, id, result: { ok: true, id: 't113-yes2' } } } }); return true; })(${JSON.stringify(cmd8)})`);
      await sync113(state113(tiers113(), ['t113-yes', 't113-yes2']));
      await openPop113();
      await waitCond113(`document.querySelector('#ide-sidebar-release [data-tier-yes-sent="cosmetic"]')?.getAttribute('data-ide-open-session') === 't113-yes2'`, 'the queue result names the session');

      // 9. Phone Pulse: Yes sent inside 12..378 px, the card's line says so; a tap opens the session.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await evalJs(`(() => { document.querySelector('[data-tab="pulse"]')?.click(); return true; })()`);
      await waitCond113(`Boolean(document.querySelector('#pulse-release-tiers-card.is-open [data-tier-yes-sent="cosmetic"]'))`, 'phone card Yes sent');
      const mob9 = await evalJs(`(() => {
        const b = document.querySelector('#pulse-release-tiers-card [data-tier-yes-sent="cosmetic"]').getBoundingClientRect();
        return { left: b.left, right: b.right, h: b.height, overflow: document.documentElement.scrollWidth > window.innerWidth, head: (document.querySelector('#pulse-release-tiers-card .meta-timestamp')?.textContent || '').trim() };
      })()`);
      assert.ok(mob9.left >= 12 && mob9.right <= 378 && mob9.h > 0 && !mob9.overflow, `#113 phone button bounds: ${JSON.stringify(mob9)}`);
      assert.ok(mob9.head.startsWith('Cosmetic yes sent · '), `#113 the card's line: ${mob9.head}`);
      if (process.env.THEO_PWA_SHOT_DIR) {
        await evalJs(`(() => { document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove()); document.getElementById('pulse-release-tiers-card')?.scrollIntoView({ block: 'center' }); return true; })()`);
        await new Promise((r) => setTimeout(r, 150));
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-yes-sent-phone-card.png'), Buffer.from(shot.data, 'base64'));
      }
      await evalJs(`(() => { document.querySelector('#pulse-release-tiers-card [data-tier-yes-sent="cosmetic"]').click(); return true; })()`);
      await waitCond113(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 't113-yes2' && JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').activeTab === 'chat'`, 'phone tap opens the session');
      console.log('[PASS] Adversarial #113: Yes sent on the release tier row (a Say yes tap notes the one-command request and records nothing; the send that carries it is recorded against its real session and stored once; the row then reads Yes sent, opens that session from the popover and the phone card, a push tap opens it with a toast and no second draft; another device flips from Say yes to Yes sent through the store; a Held row keeps it, a live tier has neither; a yes for another live set or past 3 days offers Say yes again; a send queued for a PC reads Yes sent with nothing to open until its result names the session; phone button inside 12..378 px)');
    } finally {
      srv.mockStatePayload = prevState113;
      srv.mockThreadHandler = prevThreads113;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`((keep) => {
        if (window.__origFetch113) window.fetch = window.__origFetch113;
        window.__THEO_TEST_QUARANTINE_RES = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); sessionStorage.removeItem('theo_tier_yes_fills_v1'); } catch {}
        for (const k of ['theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_composer_drafts_v1', 'theo_remote_outbox_v1', 'theo_tier_yes_tap_taken_v1']) localStorage.removeItem(k);
        for (const [k, v] of Object.entries(keep || {})) {
          if (v === null || v === undefined) localStorage.removeItem(k);
          else localStorage.setItem(k, v);
        }
        window.__theoGrouping?.reload?.();
        return true;
      })(${JSON.stringify(saved113 || {})})`).catch(() => {});
    }
  }
};
