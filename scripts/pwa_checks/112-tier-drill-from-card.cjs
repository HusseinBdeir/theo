'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #112: the release tiers card runs the phone notice drill (owner 2026-12-12, "#2"), and a PC THEO pairs
// that never said a word holds the fleet count (owner 2026-12-12, "#1"). Each PC's copy of the tiers names itself as
// the release room does (`pc`), says whether its THEO service takes the drill from the card (`canDrill`) and whether a
// drill it was asked for is on its way (`drillAsk`). A drill row (Owed, Again, "Drill on <PC>") carries Send drill for
// the PC it is about: the chosen copy's PC, the PC an unreceived drill was sent from, or the PC the row names. A tap
// sends one live-only sessionAction `releaseTierDrill` to that PC alone and reads "Asking" until that PC's line says
// Asked (its request waits for the push) or Sent (pushed, not counted yet); a stale button for a PC no longer offered
// sends nothing. A refusal puts the button back with the PC's words, as text. No button for a copy whose service does
// not take the drill (older theo-hub), an offline PC, or a drill already counted. The Fleet count row words the two new
// reasons: `unheard` (a paired PC with no row and no word) and `paired` (THEO's list of paired PCs not read). Phone: the
// button sits inside 12..378 px on the Pulse card.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState112 = srv.mockStatePayload;
    const now112 = Date.now();
    const tiers112 = (over = {}) => ({
      v: 1,
      asOf: now112 - 30 * 60 * 1000,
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
      waitsForDrill: true,
      pc: 'Theo',
      canDrill: true,
      ...over
    });
    // The other PC's copy: fewer runs, so the Theo copy is the one shown.
    const laptop112 = (over = {}) => ({
      v: 1, asOf: now112 - 3600 * 1000, evidence: 2, batches: 2, shared: 1,
      tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 1, misses: 0 }],
      missCount: 0, pc: 'Laptop', canDrill: true, ...over
    });
    const state112 = {
      ok: true,
      groups: [],
      rows: [{ id: 'r112-a', title: 'Drill card', provider: 'claude', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', open: true, unread: false, at: now112 - 60000 }],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      },
      releaseQueue: {
        v: 1, lock: null, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], leftOut: [], shipped: [],
        changedAt: now112 - 60000,
        // The mock host's own copy: an older theo-hub (no pc, no canDrill), the fewest runs.
        tiers: { v: 1, asOf: now112 - 7200 * 1000, evidence: 1, batches: 1, shared: 1, tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 0, misses: 0 }], missCount: 0 }
      }
    };
    const waitCond112 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      const diag = await evalJs(`(() => [...document.querySelectorAll('#ide-sidebar-release .ide-rl-tier-row')].map((r) => (r.querySelector('.ide-bg-title')?.textContent || '') + ' | ' + (r.querySelector('.ide-bg-sub')?.textContent || '') + ' | ' + (r.querySelector('.ide-bg-right')?.textContent || '').trim()))()`).catch(() => null);
      throw new Error(`Adversarial #112 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    const ingest112 = (devId, tiers, online = true) => evalJs(`((devId, tiers, online) => {
      const now = Date.now();
      window.__theoIngestHostState({
        device: { id: devId, name: devId, online }, deviceId: devId, deviceName: devId, online, generatedAt: now, rows: [],
        releaseQueue: { v: 1, changedAt: now - 3600000, lock: null, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], leftOut: [], shipped: [], ...(tiers ? { tiers } : {}) }
      }, devId);
      return true;
    })(${JSON.stringify(devId)}, ${JSON.stringify(tiers)}, ${JSON.stringify(online)})`);
    const openPop112 = () => evalJs(`(() => { const s = document.getElementById('ide-sec-release'); if (s.hidden) document.getElementById('ide-status-release')?.click(); return true; })()`);
    // Each tier row of the popover: its title, its buttons (text, PC) and its pills.
    const rows112 = () => evalJs(`(() => [...document.querySelectorAll('#ide-sidebar-release .ide-rl-tier-row')].map((r) => ({
      title: (r.querySelector('.ide-bg-title')?.textContent || '').trim(),
      sub: (r.querySelector('.ide-bg-sub')?.textContent || '').trim(),
      drill: [...r.querySelectorAll('[data-tier-drill]')].map((b) => [b.textContent.trim(), b.dataset.tierDrill]),
      pills: [...r.querySelectorAll('.ide-rl-wake-pill')].map((p) => p.textContent.trim()),
      tip: r.querySelector('[data-tier-drill]')?.getAttribute('data-micro-tip') || '',
      rowTip: r.getAttribute('data-micro-tip') || ''
    })))()`);
    const drillRow112 = async (title) => (await rows112()).find((r) => r.title === title) || null;
    const show112 = async (a, b, label, aOnline = true, bOnline = true) => {
      // Laptop first: the state taken last is the app's current host, which always reads online.
      await ingest112('pc-b112', b, bOnline);
      await ingest112('pc-a112', a, aOnline);
      await waitCond112(`!document.getElementById('ide-status-release')?.hidden`, `release item (${label})`);
      await openPop112();
      await waitCond112(`Boolean(document.querySelector('#ide-sidebar-release .ide-rl-tier-row'))`, label);
      await new Promise((r) => setTimeout(r, 200));
    };
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await waitCond112(`location.pathname.endsWith('/manifest.json') && document.readyState === 'complete'`, 'off the app page');
      srv.mockStatePayload = state112;
      await evalJs(`((snap) => {
        localStorage.removeItem('theo_remote_outbox_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'chat', composerMode: 'reply', selectedThreadId: 'r112-a', openEditorTabs: ['r112-a'], theme: 'dark', themeUserSet: true }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(state112)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond112(`Boolean(document.getElementById('mobile-sync-btn'))`, 'boot sync btn');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      // The mock host's own copy is no news, so the release item shows only once the PCs' copies below arrive.
      await waitCond112(`(window.__theoTestWs?.getState?.()?.rows || []).some((r) => r && r.id === 'r112-a')`, 'state after boot');

      // 1. Owed: one Send drill, on the drill row, for the shown copy's PC (Theo), inside the popover.
      await show112(tiers112(), laptop112(), 'owed');
      const owed112 = await rows112();
      const btns112 = owed112.filter((r) => r.drill.length);
      assert.deepStrictEqual(btns112.map((r) => [r.title, r.drill]), [['Phone notice drill', [['Send drill', 'pc-a112']]]], `#112 one Send drill, for Theo: ${JSON.stringify(owed112)}`);
      assert.ok(/Asks Theo's THEO service to send the drill now/.test(btns112[0].tip) && /sweep-drill/.test(btns112[0].tip), `#112 the button says what it does: ${btns112[0].tip}`);
      const inside112 = await evalJs(`(() => {
        const pop = document.getElementById('ide-sec-release').getBoundingClientRect();
        const b = document.querySelector('#ide-sidebar-release [data-tier-drill]').getBoundingClientRect();
        return b.left >= pop.left && b.right <= pop.right && b.width > 0 && Boolean(document.querySelector('#ide-sidebar-release [data-tier-drill]').closest('.ide-bg-right'));
      })()`);
      assert.strictEqual(inside112, true, '#112 the button sits on the row\'s right, inside the popover');
      if (process.env.THEO_PWA_SHOT_DIR) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-drill-desktop-popover.png'), Buffer.from(shot.data, 'base64'));
      }

      // 2. A tap: one live-only command to that PC alone, "Asking" at once; a stale button sends nothing more; a
      //    refusal puts the button back with the PC's words, as text.
      const tap112 = await evalJs(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (fn, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(10); } return fn(); };
        const row = () => [...document.querySelectorAll('#ide-sidebar-release .ide-rl-tier-row')].find((r) => (r.querySelector('.ide-bg-title')?.textContent || '').trim() === 'Phone notice drill');
        const ctl = () => ({ btns: [...(row()?.querySelectorAll('[data-tier-drill]') || [])].map((b) => b.textContent.trim()), pills: [...(row()?.querySelectorAll('.ide-rl-wake-pill') || [])].map((p) => p.textContent.trim()) });
        const toast = () => [...document.querySelectorAll('#toast-stack .toast')].map((t) => t.textContent.trim()).join(' | ');
        const clearToasts = () => document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove());
        const sent = [];
        let answer = { ok: true, changed: true, subAction: 'releaseTierDrill', key: 'isabi-rel-sweep-drill-20261212T120000Z-abcdef' };
        const prevHook = window.__THEO_TEST_QUARANTINE_RES;
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => { sent.push(cmd); await wait(200); return { ok: true, mode: 'edge_ws', out: answer }; };
        const out = {};
        try {
          clearToasts();
          document.querySelector('#ide-sidebar-release [data-tier-drill="pc-a112"]').click();
          out.askingInTime = await until(() => ctl().pills.includes('Asking'), 400);
          out.asking = ctl();
          await wait(450);
          out.okToast = toast();
          // A stale button for the same PC (the card moved on: it reads Asking now) sends nothing.
          const b = document.createElement('button'); b.type = 'button'; b.dataset.tierDrill = 'pc-a112'; document.body.appendChild(b); b.click(); b.remove();
          await wait(300);
          out.staleToast = toast();
          out.afterStale = ctl();
          out.sentAfterStale = sent.length;
          out.sent = sent.map((c) => [c.type, c.subAction, c.targetDeviceId, c.liveOnly === true]);
        } finally {
          window.__THEO_TEST_QUARANTINE_RES = prevHook;
        }
        return out;
      })()`);
      assert.strictEqual(tap112.askingInTime, true, `#112 the row reads Asking while the command is out: ${JSON.stringify(tap112.asking)}`);
      assert.deepStrictEqual(tap112.asking, { btns: [], pills: ['Asking'] }, '#112 nothing more to press meanwhile');
      assert.ok(/The drill is on its way/.test(tap112.okToast), `#112 the toast says it is on its way: ${tap112.okToast}`);
      assert.deepStrictEqual(tap112.sent, [['sessionAction', 'releaseTierDrill', 'pc-a112', true]], '#112 one live-only command, to that PC alone');
      assert.ok(tap112.sentAfterStale === 1 && /does not offer the drill from here any more/.test(tap112.staleToast), `#112 a stale button sends nothing: ${tap112.staleToast}`);
      // The PC's line: asked, then sent, then counted (Done, no button).
      await show112(tiers112({ drillAsk: { state: 'asked', at: Date.now() } }), laptop112(), 'asked');
      assert.deepStrictEqual((await drillRow112('Phone notice drill')).pills, ['Asked'], '#112 the PC\'s line says the drill is asked');
      await show112(tiers112({ drillAsk: { state: 'sent', at: Date.now() } }), laptop112(), 'sent');
      assert.deepStrictEqual((await drillRow112('Phone notice drill')).pills, ['Sent'], '#112 then sent, until its report counts it');
      // An old word (an offline PC's last copy) ages out: asked 30 min, sent 10 min; the button is back.
      await show112(tiers112({ drillAsk: { state: 'asked', at: Date.now() - 31 * 60 * 1000 } }), laptop112(), 'asked long ago');
      const aged112 = await drillRow112('Phone notice drill');
      assert.ok(!aged112.pills.length && aged112.drill.length === 1, `#112 an asked word 31 min old is no word: ${JSON.stringify(aged112)}`);
      await show112(tiers112({ drill: { ok: 1, devices: 1, sentAt: Date.now() - 60000 }, waitsForDrill: undefined, switchSetting: 'cosmetic' }), laptop112(), 'counted');
      const done112 = await drillRow112('Phone notice drill');
      assert.ok(done112 && /Reached 1 of 1 THEO devices/.test(done112.sub) && !done112.drill.length && !done112.pills.length, `#112 counted: Done, nothing to press: ${JSON.stringify(done112)}`);
      // A refusal: the button comes back with the PC's words, escaped.
      await show112(tiers112(), laptop112(), 'owed again');
      const refused112 = await evalJs(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const prevHook = window.__THEO_TEST_QUARANTINE_RES;
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'edge_ws', out: { ok: true, changed: false, subAction: 'releaseTierDrill', waiting: true, error: 'A drill asked of this PC still waits <img src=x onerror="window.__xss112=1">' } });
        try {
          document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove());
          document.querySelector('#ide-sidebar-release [data-tier-drill="pc-a112"]').click();
          await wait(500);
        } finally {
          window.__THEO_TEST_QUARANTINE_RES = prevHook;
        }
        const row = [...document.querySelectorAll('#ide-sidebar-release .ide-rl-tier-row')].find((r) => (r.querySelector('.ide-bg-title')?.textContent || '').trim() === 'Phone notice drill');
        return {
          btns: [...row.querySelectorAll('[data-tier-drill]')].map((b) => b.textContent.trim()),
          toast: [...document.querySelectorAll('#toast-stack .toast')].map((t) => t.textContent.trim()).join(' | '),
          xss: Boolean(window.__xss112) || Boolean(document.querySelector('#toast-stack img'))
        };
      })()`);
      assert.ok(refused112.btns.length === 1 && /still waits/.test(refused112.toast) && !refused112.xss, `#112 a refusal: button back, the PC's words as text: ${JSON.stringify(refused112)}`);

      // 3. The row's PC: an unreceived drill sent from Laptop asks Laptop; "Drill on Laptop" asks Laptop.
      await show112(tiers112({ drill: { ok: 0, devices: 1, sentAt: Date.now() - 60000, own: false, pc: 'Laptop' } }), laptop112(), 'failed elsewhere');
      const again112 = await drillRow112('Phone notice drill');
      assert.deepStrictEqual(again112.drill, [['Send drill', 'pc-b112']], `#112 Again asks the PC the drill was sent from: ${JSON.stringify(again112)}`);
      await show112(tiers112({ drill: { ok: 2, devices: 2, sentAt: Date.now() - 60000 }, waitsForDrill: undefined, switchSetting: 'cosmetic', drillFailedOn: [{ pc: 'Laptop', at: Date.now() - 120000 }] }), laptop112(), 'failed on laptop');
      const on112 = await rows112();
      assert.deepStrictEqual(on112.filter((r) => r.drill.length).map((r) => [r.title, r.drill]), [['Drill on Laptop', [['Send drill', 'pc-b112']]]], `#112 Drill on Laptop asks Laptop: ${JSON.stringify(on112)}`);

      // 4. No button where the PC cannot take it: an older theo-hub copy, an offline PC, a PC with no copy.
      await show112(tiers112({ canDrill: undefined }), laptop112(), 'older hub');
      const old112 = await drillRow112('Phone notice drill');
      assert.deepStrictEqual(old112.drill, [], '#112 a copy whose service does not take the drill offers none');
      assert.strictEqual(old112.rowTip, 'python build/release_batch.py sweep-drill', '#112 and its tip names only the command');
      await show112(tiers112({ drill: { ok: 0, devices: 1, sentAt: Date.now() - 60000, own: false, pc: 'Laptop' } }), laptop112(), 'laptop offline', true, false);
      // The fleet list a host reports says Laptop is offline (as the store's presence does).
      const setLaptopOnline112 = (online) => evalJs(`((online) => { const st = window.__theoTestWs.getState(); st.devices = [{ id: 'pc-b112', name: 'pc-b112', online }]; window.__theoTestWs.renderSidebar(); return true; })(${online})`);
      await setLaptopOnline112(false);
      await new Promise((r) => setTimeout(r, 250));
      assert.deepStrictEqual((await drillRow112('Phone notice drill')).drill, [], '#112 an offline PC offers none');
      await setLaptopOnline112(true);
      await show112(tiers112({ drill: { ok: 0, devices: 1, sentAt: Date.now() - 60000, own: false, pc: 'Desk' } }), laptop112(), 'no copy of the PC');
      assert.deepStrictEqual((await drillRow112('Phone notice drill')).drill, [], '#112 a PC with no copy on the line offers none');

      // 5. #1: the Fleet count row words a paired PC that never said a word, and THEO's list not read.
      const held112 = async (held, label) => {
        await show112(tiers112({ tiers: [{ key: 'cosmetic', name: 'Cosmetic', shadow: 10, misses: 0 }, { key: 'local', name: 'One industry', shadow: 1, misses: 0 }], held, heldReady: ['cosmetic'] }), laptop112(), label);
        return drillRow112('Fleet count');
      };
      const unheard112 = await held112({ kind: 'unheard', pc: 'Laptop' }, 'unheard');
      assert.ok(unheard112 && unheard112.sub === 'Laptop never said a word', `#112 unheard: ${JSON.stringify(unheard112)}`);
      const unheardTip112 = await evalJs(`[...document.querySelectorAll('#ide-sidebar-release .ide-rl-tier-row')].find((r) => (r.querySelector('.ide-bg-title')?.textContent || '').trim() === 'Fleet count')?.getAttribute('data-micro-tip') || ''`);
      assert.ok(/THEO pairs Laptop, but its THEO service has never told the release room/.test(unheardTip112), `#112 unheard tip: ${unheardTip112}`);
      assert.strictEqual((await drillRow112('Cosmetic')).sub.includes("waits for every PC's count"), true, '#112 the tier reads Held for the count');
      const paired112 = await held112({ kind: 'paired' }, 'paired');
      assert.ok(paired112 && paired112.sub === "THEO's list of paired PCs is not read", `#112 paired: ${JSON.stringify(paired112)}`);

      // 6. Phone Pulse: the button inside 12..378 px.
      await show112(tiers112(), laptop112(), 'owed (phone)');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await evalJs(`(() => { window.__theoTestWs.applyNotificationNav({ tab: 'pulse', clicked: true }); return true; })()`);
      await waitCond112(`Boolean(document.querySelector('#pulse-release-tiers-card [data-tier-drill="pc-a112"]'))`, 'phone card button');
      const mob112 = await evalJs(`(() => {
        const card = document.getElementById('pulse-release-tiers-card');
        if (!card.classList.contains('is-open')) card.querySelector('[data-pulse-tiers-toggle]')?.click();
        const b = document.querySelector('#pulse-release-tiers-card [data-tier-drill="pc-a112"]').getBoundingClientRect();
        return { left: b.left, right: b.right, h: b.height, overflow: document.documentElement.scrollWidth > window.innerWidth };
      })()`);
      assert.ok(mob112.left >= 12 && mob112.right <= 378 && mob112.h > 0 && !mob112.overflow, `#112 phone button bounds: ${JSON.stringify(mob112)}`);
      if (process.env.THEO_PWA_SHOT_DIR) {
        await evalJs(`(() => { document.querySelectorAll('#toast-stack .toast').forEach((t) => t.remove()); document.getElementById('pulse-release-tiers-card')?.scrollIntoView({ block: 'center' }); return true; })()`);
        await new Promise((r) => setTimeout(r, 150));
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'tier-drill-phone-card.png'), Buffer.from(shot.data, 'base64'));
      }
      console.log('[PASS] Adversarial #112: Send drill on the release tiers card (one button on the drill row for the PC it is about: the shown copy\'s PC, the PC an unreceived drill was sent from, or the PC a "Drill on" row names; a tap sends one live-only releaseTierDrill to that PC alone and reads Asking, then the PC\'s own Asked and Sent until its report counts it; a stale button sends nothing; a refusal puts the button back with the PC\'s words as text; none for an older theo-hub copy, an offline PC or a PC with no copy; inside the popover and the phone card); the Fleet count row words a paired PC that never said a word and THEO\'s list of paired PCs not read');
    } finally {
      srv.mockStatePayload = prevState112;
      await ingest112('pc-a112', null).catch(() => {});
      await ingest112('pc-b112', null).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
