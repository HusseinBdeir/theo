'use strict';

// Adversarial #103: Steer beside Queue Next (owner 2026-12-11: "why is it only queue why not steer? there should be
// both options"; the PC side is theo-hub test/steer-running-turn.test.cjs). A running Claude turn the PC marks
// `steerable` offers Steer (button, Ctrl+Enter, and on the queued strip) beside Queue; a steer is a `send` with
// `steer: true`, never a queueFollowUp or a forced interrupt; the PC's "queued instead" answer shows the queued strip,
// a failure gives the text back; an unsteerable run offers only Queue while a steerable Antigravity hub run offers Steer;
// a steer in the transcript shows a Steered tag and no edit; Steer and Queue fit side by side on a phone.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState103 = srv.mockStatePayload;
    const prevThreadHandler103 = srv.mockThreadHandler;
    const now103 = Date.now();
    srv.mockStatePayload = {
      generatedAt: new Date(now103).toISOString(),
      device: { id: 'host-103', name: 'Build PC', online: true },
      providers: {
        antigravity: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'antigravity:default', email: 'dev@example.com', active: true }] },
        claude: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'claude:default', email: 'dev@example.com', active: true }] }
      },
      groups: [],
      rows: [
        { id: 'st103-claude', title: 'Steerable run', provider: 'claude', folder: 'theo', status: 'working', dot: 'running', category: 'working', open: true, at: now103 - 1000, deviceId: 'host-103', steerable: true },
        { id: 'st103-agy-hub', title: 'Antigravity hub run', provider: 'antigravity', model: 'Gemini 4 Carbon (High)', folder: 'theo', status: 'working', dot: 'running', category: 'working', open: true, at: now103 - 1500, deviceId: 'host-103', steerable: true },
        { id: 'st103-agy', title: 'Antigravity run', provider: 'antigravity', folder: 'theo', status: 'working', dot: 'running', category: 'working', open: true, at: now103 - 2000, deviceId: 'host-103' }
      ]
    };
    const thrMap103 = {
      'st103-claude': {
        id: 'st103-claude',
        provider: 'claude',
        title: 'Steerable run',
        model: 'Claude Opus 5.5',
        status: 'working',
        messages: [
          { id: 'u103-1', role: 'user', text: 'Fix the chart', createdAt: new Date(now103 - 9000).toISOString(), toolCalls: [], turnOrdinal: 0, editable: true },
          { id: 'a103-1', role: 'assistant', text: 'Looking at the chart code.', createdAt: new Date(now103 - 8000).toISOString(), toolCalls: [] },
          { id: 'q103-1', role: 'user', kind: 'steer', text: 'also check the legend', createdAt: new Date(now103 - 7000).toISOString(), toolCalls: [], editable: false },
          { id: 'a103-2', role: 'assistant', text: 'Checking the legend next.', createdAt: new Date(now103 - 6000).toISOString(), toolCalls: [] }
        ]
      },
      'st103-agy-hub': {
        id: 'st103-agy-hub',
        provider: 'antigravity',
        title: 'Antigravity hub run',
        model: 'Gemini 4 Carbon (High)',
        status: 'working',
        messages: [{ id: 'u103-ah', role: 'user', text: 'Steerable Antigravity task', createdAt: new Date(now103 - 5500).toISOString(), toolCalls: [] }]
      },
      'st103-agy': {
        id: 'st103-agy',
        provider: 'antigravity',
        title: 'Antigravity run',
        model: 'Orchestrator (Carbon)',
        status: 'working',
        messages: [{ id: 'u103-a', role: 'user', text: 'Long Antigravity task', createdAt: new Date(now103 - 5000).toISOString(), toolCalls: [] }]
      }
    };
    srv.mockThreadHandler = (sp) => thrMap103[sp.get('id')] || null;
    const sleep103 = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitCond103 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep103(50);
      }
      const diag = await evalJs(`({
        steer: document.getElementById('composer-steer-btn')?.hidden,
        send: document.getElementById('composer-send-btn')?.className || '',
        strip: (document.getElementById('composer-queued-strip')?.textContent || '').replace(/\\s+/g, ' ').trim(),
        cmds: (window.__st103Cmds || []).map((c) => c.type + (c.steer ? ':steer' : '')),
        toasts: (document.getElementById('toast-stack')?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 300)
      })`).catch(() => null);
      throw new Error(`Adversarial #103 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    // Every command the page sends, and the PC's answer to the next one (the headless send hook).
    const reply103 = (out) =>
      evalJs(`((out) => {
        window.__st103Cmds = window.__st103Cmds || [];
        window.__st103Out = out;
        window.__THEO_TEST_QUARANTINE_RES = (cmd) => {
          window.__st103Cmds.push(JSON.parse(JSON.stringify(cmd)));
          const o = window.__st103Out;
          if (o && o.fail) return { ok: false, error: o.fail };
          return o && o.out ? { ok: true, mode: 'edge_ws', out: o.out } : { ok: true, mode: 'quarantined' };
        };
        return true;
      })(${JSON.stringify(out || null)})`);
    const cmds103 = () => evalJs(`(window.__st103Cmds || []).map((c) => ({ type: c.type, steer: Boolean(c.steer), queued: Boolean(c.steerQueued), force: Boolean(c.forceInterrupt), prompt: c.prompt || '', id: c.threadId || c.id || '' }))`);
    const clearCmds103 = () => evalJs(`(() => { window.__st103Cmds = []; return true; })()`);
    const type103 = (text) =>
      evalJs(`((t) => { const inp = document.getElementById('composer-input'); inp.value = t; inp.dispatchEvent(new Event('input', { bubbles: true })); return true; })(${JSON.stringify(text)})`);
    const steerShown103 = `(() => { const b = document.getElementById('composer-steer-btn'); return Boolean(b && !b.hidden && b.getClientRects().length > 0); })()`;
    const userBubbleHas103 = (text) =>
      `Array.from(document.querySelectorAll('#chat-stream .turn-bubble.user')).some((b) => (b.textContent || '').includes(${JSON.stringify(text)}))`;
    const openSession103 = (sid) =>
      evalJs(`(() => { const el = document.querySelector('.ide-tree-row[data-ide-open-session=${JSON.stringify(sid)}]'); el?.click(); return Boolean(el); })()`);

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep103(250);
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_remote_outbox_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: 'st103-claude',
          openEditorTabs: ['st103-claude', 'st103-agy-hub', 'st103-agy'],
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thrMap103)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond103(`Boolean(document.getElementById('mobile-sync-btn'))`, 'boot sync btn');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      await waitCond103(userBubbleHas103('also check the legend'), 'the transcript steer is drawn');

      // 1. A steer from the transcript: a user bubble with a Steered mark and no edit; the prompt before it keeps its
      //    edit. The mark shows without hovering (never inside the hover-only foot), on its own line under the bubble.
      const tag103 = await evalJs(`(() => {
        const row = document.querySelector('#chat-stream [data-turn-anchor="q103-1"]');
        const mark = row?.querySelector('.turn-steer-mark') || null;
        const bubble = row?.querySelector('.turn-bubble.user') || null;
        let shown = Boolean(mark && mark.getClientRects().length > 0);
        for (let el = mark; shown && el && el !== row; el = el.parentElement) {
          const cs = getComputedStyle(el);
          if (Number(cs.opacity) < 1 || cs.visibility === 'hidden' || cs.display === 'none') shown = false;
        }
        return {
          tag: (mark?.textContent || '').trim(),
          shown,
          inFoot: Boolean(mark?.closest('.turn-foot')),
          underBubble: Boolean(mark && bubble && mark.getBoundingClientRect().top >= bubble.getBoundingClientRect().bottom - 1),
          steerEdit: Boolean(document.querySelector('#chat-stream [data-edit-user-turn="q103-1"]')),
          promptEdit: Boolean(document.querySelector('#chat-stream [data-edit-user-turn="u103-1"]')),
          tags: document.querySelectorAll('#chat-stream .turn-steer-mark').length
        };
      })()`);
      assert.deepStrictEqual(
        tag103,
        { tag: 'Steered', shown: true, inFoot: false, underBubble: true, steerEdit: false, promptEdit: true, tags: 1 },
        `#103 transcript steer: ${JSON.stringify(tag103)}`
      );

      // 2. Empty box: Stop, no Steer. Typed text: Queue on the send button and Steer beside it, both with tips, no title
      await waitCond103(`document.getElementById('composer-send-btn')?.classList.contains('is-stop')`, 'running session starts in Stop mode');
      assert.strictEqual(await evalJs(steerShown103), false, '#103 no Steer with an empty box');
      await type103('Use the blue palette');
      await waitCond103(steerShown103, 'Steer shows beside Queue');
      const pair103 = await evalJs(`(() => {
        const s = document.getElementById('composer-steer-btn');
        const q = document.getElementById('composer-send-btn');
        return {
          queue: q.classList.contains('is-queue'),
          steerTip: s.getAttribute('data-micro-tip') || '',
          queueTip: q.getAttribute('data-micro-tip') || '',
          steerLeftOfQueue: s.getBoundingClientRect().right <= q.getBoundingClientRect().left + 1,
          titles: s.hasAttribute('title') || q.hasAttribute('title')
        };
      })()`);
      assert.deepStrictEqual(
        pair103,
        { queue: true, steerTip: 'Steer: send into the running turn now (Ctrl+Enter)', queueTip: 'Queue: send when this turn ends (Enter)', steerLeftOfQueue: true, titles: false },
        `#103 Steer and Queue side by side: ${JSON.stringify(pair103)}`
      );

      // 3. Steer: one send with steer:true (no queue, no interrupt), the box empties, a pending Steered bubble shows
      await reply103({ out: { ok: true, steered: true } });
      await clearCmds103();
      await evalJs(`(() => { document.getElementById('composer-steer-btn').click(); return true; })()`);
      await waitCond103(`(window.__st103Cmds || []).length >= 1`, 'steer dispatched');
      await waitCond103(userBubbleHas103('Use the blue palette'), 'pending steer bubble');
      let sent103 = await cmds103();
      assert.deepStrictEqual(sent103, [{ type: 'send', steer: true, queued: false, force: false, prompt: 'Use the blue palette', id: 'st103-claude' }], `#103 Steer sends a steer: ${JSON.stringify(sent103)}`);
      const after103 = await evalJs(`({
        box: document.getElementById('composer-input').value,
        strip: document.getElementById('composer-queued-strip').hidden,
        tags: document.querySelectorAll('#chat-stream .turn-steer-mark').length
      })`);
      assert.deepStrictEqual(after103, { box: '', strip: true, tags: 2 }, `#103 after a steer: ${JSON.stringify(after103)}`);

      // 4. Ctrl+Enter steers; plain Enter still queues
      await clearCmds103();
      await type103('Also the axis labels');
      await waitCond103(steerShown103, 'Steer shows again');
      await evalJs(`(() => { document.getElementById('composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); return true; })()`);
      await waitCond103(`(window.__st103Cmds || []).length >= 1`, 'Ctrl+Enter dispatched');
      sent103 = await cmds103();
      assert.deepStrictEqual(sent103.map((c) => [c.type, c.steer]), [['send', true]], `#103 Ctrl+Enter steers: ${JSON.stringify(sent103)}`);
      await reply103(null);
      await clearCmds103();
      await type103('Then write the summary');
      await evalJs(`(() => { document.getElementById('composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
      await waitCond103(`!document.getElementById('composer-queued-strip').hidden`, 'Enter queues');
      sent103 = await cmds103();
      assert.deepStrictEqual(sent103.map((c) => [c.type, c.steer]), [['queueFollowUp', false]], `#103 Enter queues: ${JSON.stringify(sent103)}`);

      // 5. The queued strip offers Steer for a run that can take it: one send with steerQueued (the PC checks and empties
      //    its slot in the same step; red-team R1), no separate cancel
      await waitCond103(`Boolean(document.querySelector('#composer-queued-strip [data-queued-act="steer"]'))`, 'queued strip offers Steer');
      await reply103({ out: { ok: true, steered: true } });
      await clearCmds103();
      await evalJs(`(() => { document.querySelector('#composer-queued-strip [data-queued-act="steer"]').click(); return true; })()`);
      await waitCond103(`(window.__st103Cmds || []).some((c) => c.type === 'send')`, 'queued message steered');
      await waitCond103(`document.getElementById('composer-queued-strip').hidden`, 'strip clears after the steer');
      await waitCond103(userBubbleHas103('Then write the summary'), 'strip steer bubble');
      sent103 = await cmds103();
      assert.deepStrictEqual(
        sent103.map((c) => [c.type, c.steer, c.queued, c.prompt]),
        [['send', true, true, 'Then write the summary']],
        `#103 strip Steer: ${JSON.stringify(sent103)}`
      );
      // 5b. A failed strip Steer sends nothing more and the strip comes back as it was
      await reply103(null);
      await type103('Second queued');
      await evalJs(`(() => { document.getElementById('composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
      await waitCond103(`(document.querySelector('#composer-queued-strip:not([hidden]) .composer-queued-text')?.textContent || '') === 'Second queued'`, 'second message queued');
      // A PC that refuses the Steer still holds the message: the app shows that copy from its next sync on.
      const held103 = srv.mockStatePayload.rows.find((r) => r.id === 'st103-claude');
      assert.ok(held103, '#103 the running session is in the PC\'s list');
      held103.queuedFollowUp = { prompt: 'Second queued', provider: 'claude', paused: false, updatedAt: Date.now() };
      await reply103({ fail: 'Simulated strip steer failure' });
      await clearCmds103();
      await evalJs(`(() => { document.querySelector('#composer-queued-strip [data-queued-act="steer"]').click(); return true; })()`);
      await waitCond103(`(window.__st103Cmds || []).length >= 1`, 'failed strip steer dispatched');
      await waitCond103(`(document.querySelector('#composer-queued-strip:not([hidden]) .composer-queued-text')?.textContent || '') === 'Second queued'`, 'strip back after a failed steer');
      assert.strictEqual(await evalJs(userBubbleHas103('Second queued')), false, '#103 a failed strip steer leaves no bubble');
      await sleep103(250);
      assert.strictEqual(await evalJs(`(document.querySelector('#composer-queued-strip:not([hidden]) .composer-queued-text')?.textContent || '')`), 'Second queued', '#103 and the strip stays');
      delete held103.queuedFollowUp;
      // 5c. The PC had already sent it as the next turn: nothing more, no bubble, the strip goes
      await reply103(null);
      await type103('Third queued');
      await evalJs(`(() => { document.getElementById('composer-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()`);
      await waitCond103(`Boolean(document.querySelector('#composer-queued-strip:not([hidden]) [data-queued-act="steer"]')) && (document.querySelector('#composer-queued-strip .composer-queued-text')?.textContent || '') === 'Third queued'`, 'third message queued');
      await reply103({ out: { ok: true, steered: false, queued: false, alreadyGone: true } });
      await clearCmds103();
      await evalJs(`(() => { document.querySelector('#composer-queued-strip [data-queued-act="steer"]').click(); return true; })()`);
      await waitCond103(`(window.__st103Cmds || []).some((c) => c.type === 'send' && c.steerQueued)`, 'already-gone strip steer dispatched');
      await waitCond103(`document.getElementById('composer-queued-strip').hidden`, 'strip goes when the message already went');
      await sleep103(150);
      assert.strictEqual(await evalJs(userBubbleHas103('Third queued')), false, '#103 a message the PC already sent gets no steer bubble');
      await reply103(null);

      // 6. The PC could not steer it (the turn ended a moment before): the queued strip shows it, no pending bubble
      await reply103({ out: { ok: true, steered: false, queued: true, steerUnavailable: 'pipe_closed', queuedFollowUp: { prompt: 'Late thought', provider: 'claude', paused: false, updatedAt: Date.now() + 1000 } } });
      await clearCmds103();
      await type103('Late thought');
      await waitCond103(steerShown103, 'Steer shows for the late one');
      await evalJs(`(() => { document.getElementById('composer-steer-btn').click(); return true; })()`);
      await waitCond103(`!document.getElementById('composer-queued-strip').hidden && (document.querySelector('#composer-queued-strip .composer-queued-text')?.textContent || '') === 'Late thought'`, 'queued instead');
      await sleep103(150);
      assert.strictEqual(await evalJs(userBubbleHas103('Late thought')), false, '#103 a steer the PC queued leaves no pending bubble');
      await reply103(null);
      await evalJs(`(() => { document.querySelector('#composer-queued-strip [data-queued-act="cancel"]')?.click(); return true; })()`);
      await waitCond103(`document.getElementById('composer-queued-strip').hidden`, 'strip cancelled');

      // 7. A failed steer gives the text back to the box and leaves no bubble
      await reply103({ fail: 'Simulated steer failure' });
      await type103('Lost words?');
      await waitCond103(steerShown103, 'Steer shows before the failure');
      await evalJs(`(() => { document.getElementById('composer-steer-btn').click(); return true; })()`);
      await waitCond103(`document.getElementById('composer-input').value === 'Lost words?'`, 'text back after a failed steer');
      assert.strictEqual(await evalJs(userBubbleHas103('Lost words?')), false, '#103 a failed steer leaves no bubble');
      await reply103(null);
      await type103('');

      // 8. An unsteerable running session: Queue only, and no Steer on its queued strip
      assert.ok(await openSession103('st103-agy'), '#103 open the Antigravity session');
      await waitCond103(`String(window.__theoTestWs?.getPrefs?.()?.selectedThreadId || document.querySelector('.ide-tree-row.active')?.dataset?.ideOpenSession || '') === 'st103-agy' || ${userBubbleHas103('Long Antigravity task')}`, 'Antigravity session open');
      await type103('Queue this for Antigravity');
      await waitCond103(`document.getElementById('composer-send-btn')?.classList.contains('is-queue')`, 'Antigravity: Queue shows');
      assert.strictEqual(await evalJs(steerShown103), false, '#103 no Steer for a run the PC cannot steer');
      await clearCmds103();
      await evalJs(`(() => { document.getElementById('composer-send-btn').click(); return true; })()`);
      await waitCond103(`!document.getElementById('composer-queued-strip').hidden`, 'Antigravity: queued');
      assert.strictEqual(await evalJs(`Boolean(document.querySelector('#composer-queued-strip [data-queued-act="steer"]'))`), false, '#103 no Steer on a queued strip the run cannot take');
      await evalJs(`(() => { document.querySelector('#composer-queued-strip [data-queued-act="cancel"]')?.click(); return true; })()`);

      // 8b. A steerable Antigravity hub session (Gemini / Carbon / GPT-OSS): Steer shows and sends steer:true
      assert.ok(await openSession103('st103-agy-hub'), '#103 open the steerable Antigravity hub session');
      await waitCond103(`String(window.__theoTestWs?.getPrefs?.()?.selectedThreadId || document.querySelector('.ide-tree-row.active')?.dataset?.ideOpenSession || '') === 'st103-agy-hub' || ${userBubbleHas103('Steerable Antigravity task')}`, 'Antigravity hub session open');
      await reply103({ out: { ok: true, steered: true } });
      await clearCmds103();
      await type103('Steer Carbon mid-turn');
      await waitCond103(steerShown103, 'Antigravity hub: Steer shows');
      await evalJs(`(() => { document.getElementById('composer-steer-btn').click(); return true; })()`);
      await waitCond103(`(window.__st103Cmds || []).length >= 1`, 'Antigravity hub steer dispatched');
      const agySteerSent103 = await cmds103();
      assert.deepStrictEqual(
        agySteerSent103.map((c) => [c.type, c.steer, c.id, c.prompt]),
        [['send', true, 'st103-agy-hub', 'Steer Carbon mid-turn']],
        `#103 Antigravity hub Steer: ${JSON.stringify(agySteerSent103)}`
      );
      await reply103(null);

      // 9. Phone: Steer and Queue fit side by side inside the composer, neither cut off nor overlapping
      assert.ok(await openSession103('st103-claude'), '#103 back to the steerable session');
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId);
      await sleep103(300);
      await type103('Phone steer');
      await waitCond103(steerShown103, 'phone: Steer shows');
      const fit103 = await evalJs(`(() => {
        const box = document.getElementById('composer-box').getBoundingClientRect();
        const s = document.getElementById('composer-steer-btn').getBoundingClientRect();
        const q = document.getElementById('composer-send-btn').getBoundingClientRect();
        return {
          inside: s.left >= box.left - 0.5 && q.right <= box.right + 0.5 && s.right <= window.innerWidth && q.right <= window.innerWidth,
          apart: s.right <= q.left + 0.5,
          sameRow: Math.abs((s.top + s.bottom) / 2 - (q.top + q.bottom) / 2) < 4
        };
      })()`);
      assert.deepStrictEqual(fit103, { inside: true, apart: true, sameRow: true }, `#103 phone layout: ${JSON.stringify(fit103)}`);
      await type103('');

      console.log('[PASS] Adversarial #103: a running Claude turn the PC can steer offers Steer (button, Ctrl+Enter, the queued strip) beside Queue; Steer sends one send with steer:true (never a queue or an interrupt) and shows a pending Steered bubble; the strip\'s Steer is one send with steerQueued (no separate cancel), comes back on a failure and sends nothing when the PC had already sent the message; the PC\'s queued-instead answer shows the queued strip, a failure gives the text back; Enter still queues; an Antigravity run offers only Queue; a transcript steer shows a Steered tag and no edit; Steer and Queue fit side by side on a phone');
    } finally {
      srv.mockStatePayload = prevState103;
      srv.mockThreadHandler = prevThreadHandler103;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        window.__st103Cmds = [];
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
