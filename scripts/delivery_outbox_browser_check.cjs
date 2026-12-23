'use strict';

// Delivery protocol v1 in the composer, in a real browser (real IndexedDB, the real send path). Written as a suite
// check (scripts/pwa_checks/README.md) but not numbered yet: the session that integrates it takes a number with
// `pwa-version.py check-number theo`, moves this file to scripts/pwa_checks/<N>-delivery-outbox.cjs and puts that
// number in the PASS line. Until then: `node scripts/run_delivery_outbox_browser_check.cjs`.
//
// Proves: the prompt is committed to IndexedDB before the command leaves; the command offers deliveryVersion 1;
// three new sessions sent one after another each keep their own state while the owner switches tabs; receipts and
// starts arriving out of order land on the right draft; a receipt alone never reads as running; a prompt the browser
// could not save is not sent and goes back in the box; a reload brings back a failed prompt with its file.
module.exports = {
  PASS_LINE: 'Delivery outbox (browser): saved before send, three drafts out of order, tab switching, storage failure, reload with file',
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const NOW = Date.now();
    const PC = { id: 'pc-dlv', name: 'Workstation DLV' };
    const card = (prov, email, plan) => ({
      id: `${prov}:${email}`, provider: prov, label: { antigravity: 'Antigravity', claude: 'Claude Code' }[prov],
      active: true, collapsed: false, addedAt: NOW - 86400000,
      account: { name: email.split('@')[0], email, plan, available: true, signedOut: false }, usage: null, usageMessage: ''
    });
    const providerOf = (prov, email, plan) => {
      const c = card(prov, email, plan);
      return { id: prov, label: c.label, account: c.account, usage: null, usageMessage: '', accounts: [c] };
    };
    const snap = {
      ok: true, generatedAt: NOW,
      device: { ...PC, role: 'host', capabilities: ['antigravity', 'claude'] },
      devices: [{ ...PC, online: true, local: true, capabilities: ['antigravity', 'claude'] }],
      workspaces: [], groups: [],
      rows: [{
        id: 'dlv-open', title: 'Open Session DLV', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)', status: 'idle',
        dot: 'idle', open: true, at: NOW - 4000, updatedAt: NOW - 4000, deviceId: PC.id, deviceName: PC.name
      }],
      approvals: [], topSessions: [],
      providers: {
        antigravity: providerOf('antigravity', 'agy-dlv@example.com', 'Google AI Pro'),
        claude: providerOf('claude', 'claude-dlv@example.com', 'Claude Max')
      }
    };
    srv.mockThreadHandler = (sp) => (sp.get('id') === 'dlv-open'
      ? { id: 'dlv-open', provider: 'claude', title: 'Open Session DLV', status: 'idle', updatedAt: NOW - 2000,
          messages: [{ id: 'dlv-u1', role: 'user', text: 'Earlier prompt', createdAt: new Date(NOW - 5000).toISOString(), status: 'DONE', toolCalls: [] }] }
      : null);
    const PREFS_JS = `window.__theoTestWs.getModelRecommenderApi().getPrefs()`;
    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(40);
      }
      throw new Error(`delivery outbox (browser) timeout: ${label}`);
    };
    // Every send waits in the stand-in PC until the check lets it go, and notes what the outbox held when it left.
    const captureSends = () => evalJs(`(() => {
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__dlvSent = [];
      window.__dlvRelease = {};
      window.__dlvOutbox = () => new Promise((resolve) => {
        const open = indexedDB.open('theo_delivery_outbox_v1', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('outbox', { keyPath: 'cmdId' });
        open.onerror = () => resolve([]);
        open.onsuccess = () => {
          const all = open.result.transaction('outbox', 'readonly').objectStore('outbox').getAll();
          all.onsuccess = () => { open.result.close(); resolve(all.result); };
          all.onerror = () => { open.result.close(); resolve([]); };
        };
      });
      window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
        if (!cmd || cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
        const held = await window.__dlvOutbox();
        const mine = held.find((e) => e.cmdId === cmd.id);
        window.__dlvSent.push({ id: cmd.id, deliveryVersion: cmd.deliveryVersion, prompt: cmd.prompt, draft: cmd.draftThreadId || '',
          savedFirst: Boolean(mine), savedPrompt: mine ? mine.record.rawText : '', savedFiles: mine ? mine.attachments.length : -1 });
        return new Promise((resolve) => { window.__dlvRelease[cmd.id] = resolve; });
      };
      return true;
    })()`);
    const boot = async () => {
      srv.mockStatePayload = snap;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(160);
      await evalJs(`((snapIn, prefsIn) => {
        localStorage.removeItem('theo_composer_drafts_v1');
        for (const k of Object.keys(localStorage)) if (k.startsWith('theo_delivery_v1:')) localStorage.removeItem(k);
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsIn));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snapIn, snapshot: snapIn, threads: {}, updatedAt: Date.now() }));
        return new Promise((resolve) => {
          const gone = indexedDB.deleteDatabase('theo_delivery_outbox_v1');
          gone.onsuccess = gone.onerror = gone.onblocked = () => resolve(true);
        });
      })(${JSON.stringify(snap)}, ${JSON.stringify({
        activeTab: 'chat', desktopWorkbenchBootV92: true, theme: 'dark', themeUserSet: true, selectedThreadId: 'dlv-open',
        openEditorTabs: ['dlv-open'], selectedModelByProvider: { antigravity: 'gemini-4-carbon', claude: 'claude-opus-5-5' },
        selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' }, sidebarProvider: 'all', sessProvider: 'all'
      })})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.getState && window.__theoTestWs.getState() && document.getElementById('composer-input') && window.__theoDelivery)`, 'boot');
      await captureSends();
      await evalJs(`(() => window.__theoTestWs.syncData ? window.__theoTestWs.syncData({ force: true }) : true)()`);
      await waitCond(`(window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'dlv-open')`, 'rows synced');
    };
    const sendNew = async (text) => {
      await evalJs(`(() => { window.__theoTestWs.enterNewSessionMode('claude'); return true; })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-claude'`, `new session box for "${text}"`);
      await evalJs(`((txt) => {
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = txt;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })(${JSON.stringify(text)})`);
      await waitCond(`(window.__dlvSent || []).some((c) => c.prompt === ${JSON.stringify(text)})`, `"${text}" left the page`);
      return evalJs(`window.__dlvSent.find((c) => c.prompt === ${JSON.stringify(text)})`);
    };
    const receipt = (cmdId, state, revision, extra = {}) => ({ ok: true, deliveryVersion: 1, cmdId, deviceId: PC.id, revision, state, ...extra });
    const note = (r) => evalJs(`window.__theoDelivery.note(${JSON.stringify(r.cmdId)}, ${JSON.stringify(r)})`);

    try {
      await boot();

      // 1. Three new sessions, one after another, none waiting for the one before it.
      const sent = [];
      for (const text of ['first prompt dlv', 'second prompt dlv', 'third prompt dlv']) sent.push(await sendNew(text));
      for (const c of sent) {
        assert.strictEqual(c.savedFirst, true, `the outbox held "${c.prompt}" before it left: ${JSON.stringify(c)}`);
        assert.strictEqual(c.savedPrompt, c.prompt);
        assert.strictEqual(c.deliveryVersion, 1, 'the send offers delivery protocol v1');
        assert.ok(/^cmd-/.test(c.id) && c.draft.startsWith('draft-new-'), JSON.stringify(c));
      }
      assert.strictEqual(new Set(sent.map((c) => c.draft)).size, 3, 'three drafts');
      const waiting = await evalJs(`window.__theoDelivery.pending()`);
      assert.deepStrictEqual(waiting.map((b) => b.cmdId).sort(), sent.map((c) => c.id).sort(),
        `each draft waits under its own command: ${JSON.stringify(waiting)}`);
      const stages = await evalJs(`(${JSON.stringify(sent.map((c) => c.draft))}).map((d) => window.__theoDelivery.summary(d)?.stage)`);
      assert.deepStrictEqual(stages, ['transit', 'transit', 'transit'], 'all three are in transit, none blocks another');
      // A new session shows as a tab until the session list has its row: each tab says where its prompt is.
      const tabStages = await evalJs(`(${JSON.stringify(sent.map((c) => c.draft))}).map((d) => {
        const tab = document.querySelector('#ide-editor-tabs [data-editor-tab-id="' + d + '"]');
        return [tab?.dataset.deliveryStage || '', / · In transit$/.test(tab?.dataset.microTip || '')];
      })`);
      assert.deepStrictEqual(tabStages, [['transit', true], ['transit', true], ['transit', true]], `each tab says where its prompt is: ${JSON.stringify(tabStages)}`);

      for (const c of sent) {
        await waitCond(`document.querySelector('[data-local-tab="${c.draft}"]')?.textContent.includes('In transit')`,
          'each pending tab appears in the sidebar');
      }

      // 2. The owner works elsewhere meanwhile: the box is free and an open session stays selected through what follows.
      await evalJs(`(() => { document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="dlv-open"]').click(); return true; })()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'dlv-open'`, 'switched to another session while three sends wait');
      assert.strictEqual(await evalJs(`document.getElementById('composer-input').disabled`), false, 'the box stays usable');

      // 3. Receipts out of order. A receipt is not a start: nothing is bound, nothing reads as running.
      await note(receipt(sent[2].id, 'queued', 1, { reason: 'An earlier turn is running' }));
      await note(receipt(sent[0].id, 'received', 1));
      await note(receipt(sent[1].id, 'starting', 2));
      assert.strictEqual(await note(receipt(sent[1].id, 'received', 1)), false, 'an older revision changes nothing');
      const afterReceipts = await evalJs(`(${JSON.stringify(sent.map((c) => c.draft))}).map((d) => {
        const row = (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === d);
        const dl = window.__theoDelivery.of(d);
        return [window.__theoDelivery.summary(d)?.label, dl?.deviceId, dl?.text, row?.statusLabel || ''];
      })`);
      assert.deepStrictEqual(afterReceipts.map((r) => r[0]), ['Received by PC', 'Starting', 'Queued'], JSON.stringify(afterReceipts));
      assert.ok(afterReceipts.every((r) => r[1] === PC.id), 'the PC that took each prompt is remembered');
      assert.ok(/An earlier turn is running/.test(afterReceipts[2][2]), 'a queued prompt says why');
      assert.ok(afterReceipts.every((r) => r[3] !== 'Running'), `a receipt never reads as running: ${JSON.stringify(afterReceipts)}`);
      assert.strictEqual((await evalJs(`window.__theoDelivery.pending()`)).length, 3, 'no draft is bound by a receipt');

      // 4. The starts come back last-first. Each lands on its own draft, and the open session stays open.
      for (const i of [2, 0, 1]) {
        await evalJs(`window.__dlvRelease[${JSON.stringify(sent[i].id)}]({ ok: true, mode: 'local_ws', out: { ok: true, id: ${JSON.stringify('dlv-real-' + i)}, provider: 'claude' } })`);
        await waitCond(`window.__theoDelivery.threadOf(${JSON.stringify(sent[i].id)}) === ''`, `start ${i} settled`);
      }
      const bound = await evalJs(`(() => {
        const cache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}').threads || {};
        return [0, 1, 2].map((i) => (cache['dlv-real-' + i]?.messages || []).filter((m) => m.role === 'user').map((m) => m.text).join('|'));
      })()`);
      assert.deepStrictEqual(bound, ['first prompt dlv', 'second prompt dlv', 'third prompt dlv'], `every start got its own prompt: ${JSON.stringify(bound)}`);
      assert.strictEqual(await evalJs(`${PREFS_JS}.selectedThreadId`), 'dlv-open', 'a start elsewhere does not pull the owner away');
      assert.strictEqual((await evalJs(`window.__theoDelivery.pending()`)).length, 0);
      assert.deepStrictEqual(await evalJs(`window.__dlvOutbox().then((all) => all.map((e) => e.cmdId))`), [], 'a known start removes its record');
      const times = await evalJs(`window.__theoDelivery.timings()`);
      assert.ok(times.length >= 3 && times.every((t) => Object.values(t).every((v) => typeof v === 'number')), `timings are numbers only: ${JSON.stringify(times)}`);
      assert.ok(times.slice(-3).every((t) => t.saved >= 0 && t.transit >= t.saved), `saved, then sent: ${JSON.stringify(times.slice(-3))}`);

      // 4b. A message to a session the list already shows: its row says where the prompt is, a receipt does not make
      //     it read as running, the verified start does, and the label goes.
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = 'reply prompt dlv';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })()`);
      await waitCond(`(window.__dlvSent || []).some((c) => c.prompt === 'reply prompt dlv')`, 'reply left the page');
      const reply = await evalJs(`window.__dlvSent.find((c) => c.prompt === 'reply prompt dlv')`);
      assert.deepStrictEqual([reply.savedFirst, reply.deliveryVersion, reply.draft], [true, 1, ''], JSON.stringify(reply));
      const rowPill = () => evalJs(`(() => {
        const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="dlv-open"]');
        const st = (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'dlv-open');
        return [row?.querySelector('.ide-delivery-pill')?.textContent.trim() || '', st?.statusLabel || ''];
      })()`);
      await waitCond(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="dlv-open"] .ide-delivery-pill')?.textContent.trim() === 'In transit'`, 'the row says In transit');
      await note(receipt(reply.id, 'received', 1));
      const held = await rowPill();
      assert.strictEqual(held[0], 'Received by PC', `the row follows the receipt: ${JSON.stringify(held)}`);
      assert.notStrictEqual(held[1], 'Running', 'a receipt is not a start');
      const bubble = await evalJs(`(() => {
        const el = document.querySelector('[data-cloud-send][data-delivery-cmd=${JSON.stringify(reply.id)}]');
        return el ? [el.dataset.deliveryStage, el.getAttribute('role'), Boolean(el.querySelector('[data-delivery-action="cancel"]')), el.dataset.deliveryMessage.startsWith('local-')] : null;
      })()`);
      assert.deepStrictEqual(bubble, ['received', 'status', true, true], `the prompt's own status, with Cancel: ${JSON.stringify(bubble)}`);
      await evalJs(`window.__dlvRelease[${JSON.stringify(reply.id)}]({ ok: true, mode: 'local_ws', out: { ok: true, id: 'dlv-open', provider: 'claude' } })`);
      await waitCond(`window.__theoDelivery.threadOf(${JSON.stringify(reply.id)}) === ''`, 'reply start settled');
      const started = await rowPill();
      assert.deepStrictEqual(started, ['', 'Running'], `a verified start reads as running and the label goes: ${JSON.stringify(started)}`);

      // 5. The browser cannot save the prompt anywhere: nothing is sent, and the text is back in the box.
      await evalJs(`(() => {
        window.__dlvSent.length = 0;
        window.__dlvPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); };
        window.__dlvSet = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).startsWith('theo_delivery_v1:')) throw new DOMException('full', 'QuotaExceededError');
          return window.__dlvSet.call(this, k, v);
        };
        window.__theoTestWs.enterNewSessionMode('claude');
        const inp = document.getElementById('composer-input');
        inp.value = 'unsaved prompt dlv';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })()`);
      await waitCond(`(document.getElementById('composer-input')?.value || '') === 'unsaved prompt dlv'`, 'the unsaved prompt is back in the box');
      await sleep(200);
      assert.strictEqual(await evalJs(`window.__dlvSent.length`), 0, 'a prompt this device could not save is not sent');
      await evalJs(`(() => {
        IDBObjectStore.prototype.put = window.__dlvPut;
        Storage.prototype.setItem = window.__dlvSet;
        const inp = document.getElementById('composer-input');
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);

      // 6. A prompt with a file is refused by its PC after the reply was lost; the page reloads. The saved prompt and
      //    its file are still there, and nothing is sent again.
      const sendFile = async provider => {
        await evalJs(`(() => {
          window.__theoTestWs.enterNewSessionMode('${provider}');
          return true;
        })()`);
        await waitCond(`${PREFS_JS}.composerMode === 'new-${provider}'`, 'new session box for the file prompt');
        await evalJs(`(() => {
          const inp = document.getElementById('composer-input');
          const data = new DataTransfer();
          data.items.add(new File(['delivery file body'], 'notes-dlv.txt', { type: 'text/plain' }));
          const file = document.getElementById('composer-file-input') || document.querySelector('#chat-composer-form input[type="file"]');
          file.files = data.files;
          file.dispatchEvent(new Event('change', { bubbles: true }));
          inp.value = 'file prompt dlv';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`);
        await waitCond(`document.querySelectorAll('#composer-attachments [data-remove-attach]').length === 1`, 'file attached');
        await evalJs(`(() => { document.getElementById('chat-composer-form').requestSubmit(); return true; })()`);
        await waitCond(`(window.__dlvSent || []).some((c) => c.prompt === 'file prompt dlv')`, 'file prompt left the page');
        const fileSend = await evalJs(`window.__dlvSent.find((c) => c.prompt === 'file prompt dlv')`);
        assert.strictEqual(fileSend.savedFiles, 1, `the file was saved with the prompt before it left: ${JSON.stringify(fileSend)}`);
        return fileSend;
      };
      const fileSend = await sendFile('claude');
      await evalJs(`window.__dlvRelease[${JSON.stringify(fileSend.id)}]({ ok: false, noRetry: true, blocked: 'delivery_unknown', error: 'Delivery unconfirmed.' })`);
      await waitCond(`window.__theoDelivery.of(${JSON.stringify(fileSend.draft)})?.state === 'checking'`, 'unconfirmed send is being checked');
      await note(receipt(fileSend.id, 'failed', 1, { outcome: { ok: false, error: 'Account signed out' } }));
      await waitCond(`window.__theoDelivery.of(${JSON.stringify(fileSend.draft)})?.state === 'failed'`, 'the PC said it did not start');
      await evalJs(`window.__dlvBefore = 1`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`!window.__dlvBefore && Boolean(window.__theoTestWs && window.__theoDelivery && document.getElementById('composer-input'))`, 'reloaded');
      await captureSends();
      await waitCond(`window.__theoDelivery.of(${JSON.stringify(fileSend.draft)})?.state === 'failed'`, 'the failed prompt is back after the reload');
      const local = `#ide-sidebar-tree [data-local-tab="${fileSend.draft}"]`;
      await waitCond(`document.querySelector('${local}')?.textContent.includes('Saved prompt')`, 'failed prompt in sidebar after reload');
      assert.ok(await evalJs(`document.querySelector('${local}').textContent.includes('file prompt dlv')`), 'prompt title survives reload');
      await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-open-session="dlv-open"]').click()`);
      await waitCond(`${PREFS_JS}.selectedThreadId === 'dlv-open'`, 'another session selected');
      await evalJs(`document.querySelector('${local}').click()`);
      await waitCond(`Boolean(document.querySelector('[data-delivery-action="restore"][data-delivery-id=${JSON.stringify(fileSend.id)}]'))`, 'Restore draft is offered');
      await evalJs(`(() => { document.querySelector('[data-delivery-action="restore"][data-delivery-id=${JSON.stringify(fileSend.id)}]').click(); return true; })()`);
      await waitCond(`(document.getElementById('composer-input')?.value || '') === 'file prompt dlv'`, 'the prompt is back in the box');
      await waitCond(`document.querySelectorAll('#composer-attachments [data-remove-attach]').length === 1`, 'its file is back too');
      await waitCond(`!document.querySelector('${local}, #ide-editor-tabs [data-editor-tab-id="${fileSend.draft}"]')`,
        'restore removes the placeholder from both lists');
      const restoredName = await evalJs(`(document.getElementById('composer-attachments')?.textContent || '')`);
      assert.ok(restoredName.includes('notes-dlv.txt'), `the restored file is the one that was attached: ${restoredName}`);
      await sleep(200);
      assert.strictEqual(await evalJs(`window.__dlvSent.length`), 0, 'a reload sends nothing again');
      assert.deepStrictEqual(await evalJs(`window.__dlvOutbox().then((all) => all.map((e) => e.cmdId))`), [], 'a restored prompt leaves no record behind');

      // A Gemini launch may still bind after the Hub returns a negative identity receipt.
      await boot();
      const gemini = await sendFile('antigravity');
      const outcome = { ok: false, noRetry: true, blocked: 'account_binding_uncertain', draftId: gemini.draft };
      await note(receipt(gemini.id, 'starting', 1));
      await note(receipt(gemini.id, 'failed', 2, { outcome }));
      await evalJs(`window.__dlvRelease[${JSON.stringify(gemini.id)}](${JSON.stringify({ ...outcome, out: outcome })})`);
      await waitCond(`window.__theoDelivery.of(${JSON.stringify(gemini.draft)})?.state === 'checking'`, 'identity pending');
      await evalJs(`(() => { window.__theoTestWs.enterNewSessionMode('antigravity'); return true; })()`);
      await waitCond(`${PREFS_JS}.composerMode === 'new-antigravity'`, 'next Gemini draft');
      assert.strictEqual(await evalJs(`document.getElementById('composer-input').value`), '');
      assert.strictEqual(await evalJs(`document.querySelectorAll('#composer-attachments [data-remove-attach]').length`), 0);
      assert.strictEqual(await evalJs(`window.__dlvSent.length`), 1);
      assert.strictEqual(await evalJs(`window.__theoDelivery.threadOf(${JSON.stringify(gemini.id)})`), gemini.draft);

      console.log(`[PASS] ${module.exports.PASS_LINE}`);
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        if (window.__dlvPut) IDBObjectStore.prototype.put = window.__dlvPut;
        if (window.__dlvSet) Storage.prototype.setItem = window.__dlvSet;
        for (const id of Object.keys(window.__dlvRelease || {})) { try { window.__dlvRelease[id]({ ok: false, noRetry: true, error: 'check ended' }); } catch {} }
        delete window.__THEO_TEST_QUARANTINE_RES;
        delete window.__dlvSent;
        for (const k of Object.keys(localStorage)) if (k.startsWith('theo_delivery_v1:')) localStorage.removeItem(k);
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        try { indexedDB.deleteDatabase('theo_delivery_outbox_v1'); } catch {}
        return true;
      })()`).catch(() => {});
    }
  }
};
