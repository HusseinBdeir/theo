'use strict';

// Phone and desktop delayed receipt, single-line status, and client timing
// isolated browser verification using the existing _gate_browser.cjs harness (loopback only,
// zero external network requests, zero real sends).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const {
  MIME_TYPES,
  closeHttpServer,
  openGateBrowserSession,
  openIsolatedPageTarget
} = require('./_gate_browser.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');

function startLoopbackServer(rootDir, handlers) {
  const resolvedRoot = path.resolve(rootDir);
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/ping') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, service: 'theo-latency-mock', authRequired: false }));
          return;
        }
        if (u.pathname === '/api/state') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, state: handlers.getState() }));
          return;
        }
        if (u.pathname === '/api/thread') {
          const tid = String(u.searchParams.get('id') || '');
          const th = handlers.getThread(tid);
          res.writeHead(th ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(th ? { ok: true, thread: th } : { ok: false, error: 'not_found' }));
          return;
        }
        let rel = decodeURIComponent(u.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const fp = path.resolve(resolvedRoot, '.' + rel);
        if ((fp !== resolvedRoot && !fp.startsWith(resolvedRoot + path.sep)) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fp).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        fs.createReadStream(fp).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
    srv.on('error', reject);
  });
}

(async () => {
  const NOW = Date.now();
  const PC = { id: 'pc-lat', name: 'Workstation LAT', capabilities: ['claude'], online: true, local: true, lastSeen: NOW };
  const account = { name: 'owner', email: 'lat@example.com', plan: 'Claude Max', available: true, signedOut: false };
  const card = {
    id: 'claude:lat@example.com', provider: 'claude', label: 'Claude Code',
    active: true, collapsed: false, addedAt: NOW - 86400000, account, usage: null, usageMessage: ''
  };
  const snap = {
    ok: true, generatedAt: NOW,
    device: { ...PC, role: 'host' },
    devices: [PC],
    workspaces: [{ id: 'theo', name: 'theo', path: 'C:/fixture/theo' }],
    groups: [],
    approvals: [],
    topSessions: [],
    rows: [
      {
        id: 'lat-open', accountMark: { label: 'Example98', exact: true },
        releaseMark: { text: 'Live', glyph: 'live', cls: 'rel-live' },
        title: 'Latency Check Session', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)',
        folder: 'theo', status: 'idle', dot: 'idle', open: true, at: NOW - 5000, updatedAt: NOW - 5000,
        deviceId: PC.id, deviceName: PC.name
      },
      {
        id: 'lat-second', title: 'Second Session', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)',
        folder: 'theo', status: 'idle', dot: 'idle', open: true, at: NOW - 8000, updatedAt: NOW - 8000,
        deviceId: PC.id, deviceName: PC.name
      }
    ],
    providers: {
      claude: { id: 'claude', label: 'Claude Code', signedIn: true, account, usage: null, usageMessage: '', accounts: [card] }
    }
  };
  const threads = {
    'lat-open': {
      id: 'lat-open', provider: 'claude', title: 'Latency Check Session', status: 'idle', updatedAt: NOW - 2000,
      messages: [
        { id: 'lat-u0', role: 'user', text: 'Initial setup prompt', createdAt: new Date(NOW - 12000).toISOString(), status: 'DONE', toolCalls: [] },
        { id: 'lat-a0', role: 'assistant', text: 'Ready for narrow viewport checks.', createdAt: new Date(NOW - 10000).toISOString(), status: 'DONE', toolCalls: [] }
      ]
    },
    'lat-second': {
      id: 'lat-second', provider: 'claude', title: 'Second Session', status: 'idle', updatedAt: NOW - 3000,
      messages: [
        { id: 'lat2-u0', role: 'user', text: 'Earlier prompt', createdAt: new Date(NOW - 12000).toISOString(), status: 'DONE', toolCalls: [] },
        { id: 'lat2-a0', role: 'assistant', text: 'Earlier reply.', createdAt: new Date(NOW - 10000).toISOString(), status: 'DONE', toolCalls: [] }
      ]
    }
  };

  const { srv, port } = await startLoopbackServer(REPO_ROOT, {
    getState: () => snap,
    getThread: (id) => threads[id] || null
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const gateBrowser = await openGateBrowserSession({ label: 'theo-prompt-latency-narrow', rootDir: REPO_ROOT });
  const target = await openIsolatedPageTarget(gateBrowser.cdp);
  const { cdp } = gateBrowser;
  const { sessionId } = target;

  const consoleErrors = [];
  const pageExceptions = [];
  const leakedExternalUrls = [];

  cdp.onMessage((ev) => {
    if (ev.sessionId !== sessionId) return;
    if (ev.method === 'Runtime.exceptionThrown') {
      const desc = ev.params?.exceptionDetails?.exception?.description || ev.params?.exceptionDetails?.text || 'Unknown exception';
      pageExceptions.push(desc);
    } else if (ev.method === 'Runtime.consoleAPICalled' && ev.params?.type === 'error') {
      const txt = (ev.params.args || []).map((a) => a.value || a.description || '').join(' ');
      if (!txt.includes('favicon')) consoleErrors.push(txt);
    } else if (ev.method === 'Network.requestWillBeSent') {
      const reqUrl = String(ev.params?.request?.url || '');
      if (/^https?:\/\//i.test(reqUrl) && !reqUrl.startsWith('http://127.0.0.1:')) {
        leakedExternalUrls.push(reqUrl);
      }
    }
  });

  const evalJs = async (expression) => {
    const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (res.exceptionDetails) {
      throw new Error(`Runtime.evaluate exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    }
    return res.result ? res.result.value : undefined;
  };
  const waitCond = async (expr, label, timeoutMs = 6000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evalJs(expr)) return true;
      await sleep(40);
    }
    throw new Error(`narrow delayed receipt timeout: ${label}`);
  };

  try {
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] }, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__THEO_HEADLESS_TEST = true;'
    }, sessionId);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
    await sleep(160);
    await evalJs(`((snapIn, threadsIn, prefsIn) => {
      localStorage.removeItem('theo_composer_drafts_v1');
      for (const k of Object.keys(localStorage)) if (k.startsWith('theo_delivery_v1:')) localStorage.removeItem(k);
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsIn));
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snapIn, snapshot: snapIn, threads: threadsIn, updatedAt: Date.now() }));
      return new Promise((resolve) => {
        const gone = indexedDB.deleteDatabase('theo_delivery_outbox_v1');
        gone.onsuccess = gone.onerror = gone.onblocked = () => resolve(true);
      });
    })(${JSON.stringify(snap)}, ${JSON.stringify(threads)}, ${JSON.stringify({
      activeTab: 'chat', composerMode: 'reply', theme: 'dark', themeUserSet: true,
      selectedThreadId: 'lat-open', openEditorTabs: ['lat-open', 'lat-second'],
      selectedModelByProvider: { claude: 'claude-opus-5-5' },
      selectedThinkingEffort: { claude: 'xhigh' }
    })})`);

    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
    await waitCond(`Boolean(window.__theoTestWs && document.getElementById('composer-input') && window.__theoDelivery)`, 'boot 390x844');

    await evalJs(`(() => {
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__latSent = [];
      window.__latRelease = {};
      window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
        if (!cmd || cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
        window.__latSent.push({ id: cmd.id, deliveryVersion: cmd.deliveryVersion, prompt: cmd.prompt, threadId: cmd.threadId || '' });
        return new Promise((resolve) => { window.__latRelease[cmd.id] = resolve; });
      };
      return true;
    })()`);

    await waitCond(`document.querySelectorAll('#chat-stream .turn-bubble').length >= 2`, 'existing thread hydrated');

    // 1. Submit a reply on the 390x844 narrow viewport while holding the PC receipt.
    await evalJs(`(() => {
      const inp = document.getElementById('composer-input');
      inp.focus();
      inp.value = 'Check delayed receipt on narrow screen';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('chat-composer-form').requestSubmit();
      return true;
    })()`);
    await waitCond(`(window.__latSent || []).length === 1`, 'prompt dispatched to quarantine mock');
    const sent = await evalJs(`window.__latSent[0]`);
    assert.equal(sent.deliveryVersion, 1);

    const measureNarrowStatus = (cmdId = sent.id) => evalJs(`((id) => {
      const stream = document.getElementById('chat-stream');
      const composer = document.getElementById('composer-box') || document.getElementById('chat-composer-form');
      const statusEl = document.querySelector('#chat-stream [data-delivery-cmd="' + id + '"], #chat-stream [data-prompt-cmd="' + id + '"]');
      const labelEl = statusEl?.querySelector('.prompt-status-label');
      const timingEl = statusEl?.querySelector('[data-prompt-timings="1"]');
      const checkBtn = statusEl?.querySelector('[data-delivery-action="check"]');
      const cancelBtn = statusEl?.querySelector('[data-delivery-action="cancel"]');
      const toggleBtn = statusEl?.querySelector('[data-delivery-action="toggle-timing"]');
      const rectOf = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) };
      };
      let hitOk = false;
      if (statusEl) {
        const r = statusEl.getBoundingClientRect();
        const cx = r.left + Math.min(r.width / 2, 60);
        const cy = r.top + Math.min(r.height / 2, 16);
        const hit = document.elementFromPoint(cx, cy);
        hitOk = Boolean(hit && (statusEl === hit || statusEl.contains(hit)));
      }
      return {
        vw: window.innerWidth,
        scrollW: document.documentElement.scrollWidth,
        composerFree: !document.getElementById('composer-input')?.disabled && document.getElementById('composer-input')?.value === '',
        streamRect: rectOf(stream),
        composerRect: rectOf(composer),
        statusRect: rectOf(statusEl),
        bubbleRect: rectOf(Array.from(stream.querySelectorAll('.turn-bubble.user')).at(-1)),
        labelRect: rectOf(labelEl),
        footRect: rectOf(statusEl?.previousElementSibling?.querySelector('.turn-foot-user')),
        toggleRect: rectOf(toggleBtn),
        checkRect: rectOf(checkBtn),
        noteRect: rectOf(document.querySelector('#phone-send-note[data-kind="unconfirmed"]:not([hidden]) #phone-send-note-act:not([hidden])')),
        samePrompt: document.getElementById('phone-send-note-act')?.dataset.deliveryKey === id + ':unconfirmed',
        label: labelEl ? labelEl.textContent.trim() : '',
        timingsText: timingEl ? timingEl.textContent.trim() : '',
        hasCheck: Boolean(checkBtn),
        hasCancel: Boolean(cancelBtn),
        expanded: toggleBtn?.getAttribute('aria-expanded') || '',
        delayed: statusEl?.dataset?.deliveryDelayed === '1',
        stage: statusEl?.dataset?.deliveryStage || statusEl?.dataset?.promptStatus || '',
        hitOk
      };
    })(${JSON.stringify(cmdId)})`);

    const initial = await measureNarrowStatus();
    assert.equal(initial.vw, 390);
    assert.ok(initial.scrollW <= 390, `no horizontal overflow on 390px: ${JSON.stringify(initial)}`);
    assert.equal(initial.composerFree, true, 'composer stays free immediately after tap');
    assert.equal(initial.label, 'Sending', `initial label is Sending: ${JSON.stringify(initial)}`);
    assert.ok(initial.statusRect && initial.statusRect.width > 0 && initial.statusRect.height > 0);
    assert.ok(initial.statusRect.left >= 0 && initial.statusRect.right <= 390);
    assert.ok(initial.statusRect.bottom <= initial.composerRect.top + 2, 'visible above composer');
    assert.equal(initial.hitOk, true, 'unobscured on narrow viewport');

    // 2. After 3s without PC confirmation, explains "Waiting for PC confirmation" and offers "Check status" (no second send).
    await waitCond(`Boolean(document.querySelector('#chat-stream [data-delivery-cmd=${JSON.stringify(sent.id)}][data-delivery-delayed="1"]'))`,
      '3-second delayed confirmation explanation', 4000);
    const after3s = await measureNarrowStatus();
    assert.equal(after3s.label, 'Waiting for PC confirmation');
    assert.equal(after3s.hasCheck, true, 'offers Check status against same prompt');
    // The composer owns the action while its notice is open. Dismissing
    // that notice restores the same action next to the waiting message.
    assert.equal(after3s.samePrompt, true);
    assert.ok(after3s.noteRect?.height >= 44 && after3s.noteRect.width >= 44, JSON.stringify(after3s));
    assert.equal(after3s.checkRect.width, 0);
    await evalJs("document.getElementById('phone-send-note-close').click()");
    await waitCond("document.getElementById('phone-send-note').hidden", 'phone note dismissed');
    const inline = await measureNarrowStatus();
    assert.ok(inline.checkRect.height >= 44 && inline.checkRect.width >= 44, JSON.stringify(inline.checkRect));
    assert.ok(after3s.statusRect.right <= 390 && after3s.statusRect.bottom <= after3s.composerRect.top + 2);


    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 860, deviceScaleFactor: 1, mobile: false }, sessionId);
    await sleep(280);
    const desktop = await measureNarrowStatus();
    assert.equal(desktop.vw, 1440);
    assert.ok(desktop.checkRect.top >= desktop.bubbleRect.bottom && desktop.checkRect.top - desktop.bubbleRect.bottom <= 12,
      'the desktop receipt sits directly below the message');
    assert.ok(Math.abs(desktop.checkRect.right - desktop.bubbleRect.right) <= 2);
    assert.ok(desktop.checkRect.left - desktop.labelRect.right <= 16 && desktop.checkRect.left >= desktop.labelRect.right);
    assert.ok(desktop.footRect.width > 0 && desktop.footRect.right <= desktop.bubbleRect.left,
      'the prompt toolbar stays accessible alongside the bubble');
    assert.equal(await evalJs("document.querySelector('#session-activity:is([data-kind=completed],[data-kind=idle])')?.offsetHeight || 0"), 0);
    assert.equal(await evalJs("document.querySelector('#chat-stream [data-delivery-action=check]').matches(':enabled')"), true);
    // A pending prompt on a released session shares its line with the account and hover controls.
    for (const width of [300, 240]) {
      const point = await evalJs(`(() => {
        document.documentElement.style.setProperty('--ide-sidebar-w', '${width}px');
        document.documentElement.classList.toggle('sidebar-narrow', ${width} < 300);
        const row = document.querySelector('.ide-delivery-pill').closest('.ide-tree-row');
        const box = row.getBoundingClientRect();
        return { x: box.left + 12, y: box.top + box.height / 2 };
      })()`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point }, sessionId);
      const layout = await evalJs(`(() => {
        const pill = document.querySelector('.ide-delivery-pill');
        const row = pill.closest('.ide-tree-row');
        const box = selector => row.querySelector(selector).getBoundingClientRect();
        return {
          label: pill.innerText, singleLine: getComputedStyle(pill).whiteSpace === 'nowrap',
          clipped: pill.scrollWidth > pill.clientWidth, hovered: row.matches(':hover'),
          gap: box('.acct-pill').left - box('.rel-live').right,
          overflow: row.scrollWidth - row.clientWidth
        };
      })()`);
      assert.ok(layout.hovered && layout.singleLine && layout.label === 'In transit' && !layout.clipped &&
        layout.gap >= 2 && layout.overflow === 0, `sidebar at ${width}px: ${JSON.stringify(layout)}`);
    }
    await evalJs("document.documentElement.style.removeProperty('--ide-sidebar-w'); document.documentElement.classList.remove('sidebar-narrow')");
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    await sleep(260);
    // Tapping Check status performs a status lookup only and NEVER sends a second copy.
    await evalJs(`(() => { document.querySelector('#chat-stream [data-delivery-action="check"][data-delivery-id=${JSON.stringify(sent.id)}]').click(); return true; })()`);
    await sleep(120);
    assert.equal(await evalJs(`window.__latSent.length`), 1, 'Check status never sends a second copy');

    // 3. Delayed v1 receipts arrive: Received by PC -> Queued with reason -> Starting.
    const corrHex = 'a'.repeat(32);
    await evalJs(`window.__theoDelivery.note(${JSON.stringify(sent.id)}, ${JSON.stringify({
      ok: true, deliveryVersion: 1, cmdId: sent.id, deviceId: PC.id, revision: 1, state: 'received',
      timing: { token: corrHex, route: 'local', ms: { committed: 12, receiptReady: 18 } }
    })})`);
    const onReceipt = await measureNarrowStatus();
    assert.equal(onReceipt.stage, 'received');
    assert.equal(onReceipt.label, 'Received by PC');
    assert.equal(onReceipt.hasCancel, true, 'Cancel preserved before start');
    assert.equal(onReceipt.delayed, false, 'receipt clears delayed warning');

    await evalJs(`window.__theoDelivery.note(${JSON.stringify(sent.id)}, ${JSON.stringify({
      ok: true, deliveryVersion: 1, cmdId: sent.id, deviceId: PC.id, revision: 2, state: 'queued',
      reason: 'Waiting for slot',
      timing: { token: corrHex, route: 'local', ms: { committed: 12, receiptReady: 18, queued: 32, admitted: 272 } }
    })})`);
    const onQueued = await measureNarrowStatus();
    assert.equal(onQueued.stage, 'queued');
    assert.equal(onQueued.label, 'Queued · Waiting for slot');
    assert.equal(onQueued.hasCancel, true);
    assert.ok(onQueued.statusRect.right <= 390);

    await evalJs(`window.__theoDelivery.note(${JSON.stringify(sent.id)}, ${JSON.stringify({
      ok: true, deliveryVersion: 1, cmdId: sent.id, deviceId: PC.id, revision: 3, state: 'starting',
      timing: { token: corrHex, route: 'local', ms: { committed: 12, receiptReady: 18, queued: 32, admitted: 272, providerAccepted: 310 } }
    })})`);
    const onStarting = await measureNarrowStatus();
    assert.equal(onStarting.stage, 'starting');
    assert.equal(onStarting.label, 'Starting');

    // 4. Confirmed start: transitions seamlessly to "Working · Ns" with zero blank gap, zero full-chat rerenders,
    //    zero focus theft, and zero repeated screen-reader live-region announcements across 1s ticks.
    await evalJs(`window.__latRelease[${JSON.stringify(sent.id)}]({
      ok: true, mode: 'local_ws', out: { ok: true, id: 'lat-open', threadId: 'lat-open', provider: 'claude' }
    })`);
    await waitCond(`window.__theoDelivery.threadOf(${JSON.stringify(sent.id)}) === ''`, 'confirmed start settled');
    const afterStart = await measureNarrowStatus();
    assert.equal(afterStart.stage, 'working', `Working status follows confirmed start: ${JSON.stringify(afterStart)}`);
    assert.match(afterStart.label, /^Working · \d+s$/);
    assert.ok(afterStart.toggleRect && afterStart.toggleRect.height >= 44, `44px tap target: ${JSON.stringify(afterStart.toggleRect)}`);
    assert.ok(afterStart.statusRect.right <= 390 && afterStart.statusRect.bottom <= afterStart.composerRect.top + 2);

    // Install DOM & live-region MutationObserver and focus probe across >2.1s of 1s Working timer ticks.
    await evalJs(`(() => {
      const stream = document.getElementById('chat-stream');
      const statusEl = document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent.id)}]');
      const toggleBtn = statusEl.querySelector('[data-delivery-action="toggle-timing"]');
      window.__latStatusRef = statusEl;
      window.__latToggleRef = toggleBtn;
      window.__latMutations = { streamDirectChildren: 0, liveAnnouncements: 0 };
      toggleBtn.focus();
      window.__latObs = new MutationObserver((list) => {
        for (const m of list) {
          if (m.target === stream && m.type === 'childList') window.__latMutations.streamDirectChildren += 1;
          const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          const liveHost = el?.closest?.('[role="status"], [aria-live]');
          if (liveHost && stream.contains(liveHost)) window.__latMutations.liveAnnouncements += 1;
        }
      });
      window.__latObs.observe(stream, { childList: true, subtree: true, characterData: true });
      return true;
    })()`);

    await sleep(2250);
    const ticked = await measureNarrowStatus();
    assert.match(ticked.label, /^Working · [2-9]\d*s$/, `Working timer advances in-place: ${ticked.label}`);
    const tickDiscipline = await evalJs(`(() => {
      window.__latObs.disconnect();
      const statusEl = document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent.id)}]');
      const toggleBtn = statusEl?.querySelector('[data-delivery-action="toggle-timing"]');
      const srEl = statusEl?.querySelector('.prompt-status-sr');
      const elapsedEl = statusEl?.querySelector('[data-prompt-working-elapsed]');
      return {
        sameStatusNode: statusEl === window.__latStatusRef,
        sameToggleNode: toggleBtn === window.__latToggleRef,
        focusKeptOnToggle: document.activeElement === window.__latToggleRef,
        outerRole: statusEl?.getAttribute('role') || '',
        srRole: srEl?.getAttribute('role') || '',
        srText: srEl?.textContent || '',
        elapsedAriaHidden: elapsedEl?.getAttribute('aria-hidden') || '',
        mutations: window.__latMutations
      };
    })()`);
    assert.equal(tickDiscipline.sameStatusNode, true, 'Working container node preserved without setOuterHtml rebuild');
    assert.equal(tickDiscipline.sameToggleNode, true, 'Working toggle button preserved across 1s ticks');
    assert.equal(tickDiscipline.focusKeptOnToggle, true, '1s working timer never steals or drops focus');
    assert.equal(tickDiscipline.outerRole, '', 'outer Working container is not a mutating live region');
    assert.equal(tickDiscipline.srRole, 'status', 'dedicated polite live region announces Working once');
    assert.equal(tickDiscipline.srText, 'Working');
    assert.equal(tickDiscipline.elapsedAriaHidden, 'true', 'elapsed seconds hidden from repeated AT announcements');
    assert.equal(tickDiscipline.mutations.streamDirectChildren, 0, 'zero #chat-stream childList rerenders during 1s ticks');
    assert.equal(tickDiscipline.mutations.liveAnnouncements, 0, 'zero repeated live-region mutations during 1s ticks');

    // Tapping toggle reveals timings in-place without losing focus on the toggle button.
    await evalJs(`(() => { document.querySelector('#chat-stream [data-delivery-action="toggle-timing"][data-delivery-id=${JSON.stringify(sent.id)}]').click(); return true; })()`);
    const expanded = await measureNarrowStatus();
    assert.equal(expanded.expanded, 'true');
    assert.match(expanded.timingsText, /PC receipt .* · Start /);
    assert.ok(expanded.statusRect.right <= 390);
    assert.equal(await evalJs(`document.activeElement === window.__latToggleRef`), true, 'toggle-timing keeps button focus');

    // 5. Streamed activity (thinking + tool call) arrives BEFORE answer text: sendTimings distinguishes activity vs text!
    await evalJs(`(() => {
      window.__theoTestWs.handleStreamDelta({
        provider: 'claude',
        threadId: 'lat-open',
        realThreadId: 'lat-open',
        deviceId: ${JSON.stringify(PC.id)},
        status: 'working',
        thinkingDelta: 'Inspecting workspace timing...',
        fullThinking: 'Inspecting workspace timing...',
        activeTool: 'read_file',
        toolSteps: [{ name: 'read_file', kind: 'read', file: 'js/transport.js', summary: 'Read js/transport.js', state: 'running' }]
      });
      return true;
    })()`);
    await sleep(80);
    let traces = await evalJs(`window.__theoDelivery.traces()`);
    assert.equal(traces.length, 1);
    assert.equal(typeof traces[0].client.firstActivity, 'number', `firstActivity recorded: ${JSON.stringify(traces[0])}`);
    assert.equal(typeof traces[0].client.activityPaint, 'number', `activityPaint recorded: ${JSON.stringify(traces[0])}`);
    assert.equal(traces[0].client.firstText, undefined, 'firstText not set during tool/thinking-only activity');
    assert.equal(traces[0].client.textPaint, undefined, 'textPaint not set before answer text');

    await sleep(160);
    // 6. Streamed answer text arrives and paints: firstText & textPaint recorded distinctly after firstActivity.
    await evalJs(`(() => {
      window.__theoTestWs.handleStreamDelta({
        provider: 'claude',
        threadId: 'lat-open',
        realThreadId: 'lat-open',
        deviceId: ${JSON.stringify(PC.id)},
        status: 'done',
        textDelta: 'Timing verified on narrow viewport.',
        fullText: 'Timing verified on narrow viewport.',
        fullThinking: 'Inspecting workspace timing...',
        activeTool: '',
        toolSteps: [{ name: 'read_file', kind: 'read', file: 'js/transport.js', summary: 'Read js/transport.js', state: 'done' }]
      });
      return true;
    })()`);
    await sleep(80);
    traces = await evalJs(`window.__theoDelivery.traces()`);
    assert.equal(typeof traces[0].client.firstText, 'number', `firstText recorded: ${JSON.stringify(traces[0])}`);
    assert.equal(typeof traces[0].client.textPaint, 'number', `textPaint recorded: ${JSON.stringify(traces[0])}`);
    assert.ok(traces[0].client.firstText > traces[0].client.firstActivity,
      `firstText (${traces[0].client.firstText}) > firstActivity (${traces[0].client.firstActivity})`);
    assert.equal(traces[0].token, corrHex);
    assert.equal(traces[0].route, 'local');
    assert.equal(traces[0].hubRoute, 'local');
    assert.deepEqual(traces[0].hub, { committed: 12, receiptReady: 18, queued: 32, admitted: 272, providerAccepted: 310 });

    const expandedAfterText = await measureNarrowStatus();
    assert.match(expandedAfterText.timingsText, /First response /);

    // 7. Second send (untapped): Working · Ns stops and retires immediately on tool-only output (even before any text),
    //    and composer focus is never stolen.
    await evalJs(`(() => {
      const inp = document.getElementById('composer-input');
      inp.focus();
      inp.value = 'Second prompt tool-output retire check';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('chat-composer-form').requestSubmit();
      return true;
    })()`);
    await waitCond(`(window.__latSent || []).length === 2`, 'second prompt dispatched');
    const sent2 = await evalJs(`window.__latSent[1]`);
    await evalJs(`window.__latRelease[${JSON.stringify(sent2.id)}]({
      ok: true, mode: 'local_ws', out: { ok: true, id: 'lat-open', threadId: 'lat-open', provider: 'claude' }
    })`);
    await waitCond(`window.__theoDelivery.threadOf(${JSON.stringify(sent2.id)}) === ''`, 'second start settled');
    const secondWorking = await measureNarrowStatus(sent2.id);
    assert.equal(secondWorking.stage, 'working');
    await evalJs(`window.__theoTestWs.handleStreamDelta({
      provider:'claude', threadId:'lat-open', deviceId:${JSON.stringify(PC.id)},
      cmdId:${JSON.stringify(sent.id)}, runKey:'previous-run',
      status:'done', fullText:'Delayed first response.'
    })`);
    await sleep(90);
    assert.equal((await measureNarrowStatus(sent2.id)).stage, 'working', 'late answer cannot finish next prompt');
    assert.equal(await evalJs('window.__theoDelivery.traces()[1].client.firstText ?? null'), null);
    await evalJs(`(() => { document.getElementById('composer-input').focus(); return true; })()`);
    await sleep(1100);
    assert.equal(await evalJs(`document.activeElement?.id`), 'composer-input', 'composer focus untouched by Working tick');
    const handoff = await evalJs(`(() => {
      window.__theoTestWs.handleStreamDelta({
        provider: 'claude',
        threadId: 'lat-open',
        realThreadId: 'lat-open',
        deviceId: ${JSON.stringify(PC.id)},
        cmdId: ${JSON.stringify(sent2.id)},
        runKey: 'current-run',
        status: 'working',
        activeTool: 'read_file',
        toolSteps: [{ name: 'read_file', kind: 'read', file: 'js/chat.js', summary: 'Read js/chat.js', state: 'running' }]
      });
      return Boolean(document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent2.id)}]'));
    })()`);
    assert.equal(handoff, true, 'working stays visible until the stream redraw');
    await waitCond(`!document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent2.id)}]')`,
      'untapped Working line retires immediately on tool output');
    assert.equal(await evalJs(`window.__theoDelivery.workingOf('lat-open')`), null, 'working timer stopped on tool output');
    await evalJs(`(() => {
      window.__theoTestWs.handleStreamDelta({
        provider: 'claude',
        threadId: 'lat-open',
        realThreadId: 'lat-open',
        deviceId: ${JSON.stringify(PC.id)},
        status: 'done',
        textDelta: 'Done.',
        fullText: 'Done.'
      });
      return true;
    })()`);

    // 7b. Switch to idle lat-second: Stop/cancel immediately stops and retires Working · Ns.
    await evalJs(`(() => {
      const prefs = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      prefs.selectedThreadId = 'lat-second';
      prefs.composerMode = 'reply';
      window.__theoTestWs.renderAll();
      const inp = document.getElementById('composer-input');
      inp.focus();
      inp.value = 'Third prompt stop retire check';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('chat-composer-form').requestSubmit();
      return true;
    })()`);
    await waitCond(`(window.__latSent || []).length === 3`, 'third prompt dispatched');
    const sent3 = await evalJs(`window.__latSent[2]`);
    await evalJs(`window.__latRelease[${JSON.stringify(sent3.id)}]({
      ok: true, mode: 'local_ws', out: { ok: true, id: 'lat-second', threadId: 'lat-second', provider: 'claude' }
    })`);
    await waitCond(`Boolean(document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent3.id)}]'))`, 'third Working shown');
    await evalJs(`window.__theoTestWs.stopActiveSession('lat-second')`);
    await waitCond(`!document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent3.id)}]')`, 'Stop retires Working immediately');
    assert.equal(await evalJs(`window.__theoDelivery.workingOf('lat-second')`), null, 'working timer stopped on Stop');

    // 7c. accepted: false and started: false restore the draft and never enter Working.
    await evalJs(`(() => {
      const row = (window.__theoTestWs.getState()?.rows || []).find(r => r && r.id === 'lat-second');
      if (row) { row.status = 'idle'; row.statusLabel = 'Idle'; row.dot = 'idle'; }
      window.__theoTestWs.renderAll();
      return true;
    })()`);
    for (const [idx, refusalOut] of [
      [4, { ok: true, accepted: false, error: 'Slot rejected' }],
      [5, { ok: true, started: false, error: 'Runner busy' }]
    ]) {
      const txt = 'Refused prompt #' + idx;
      await evalJs(`((val) => {
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = val;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('chat-composer-form').requestSubmit();
        return true;
      })(${JSON.stringify(txt)})`);
      await waitCond(`(window.__latSent || []).length === ${idx}`, `refused prompt ${idx} dispatched`);
      const refusedCmd = await evalJs(`window.__latSent[${idx - 1}]`);
      await evalJs(`window.__latRelease[${JSON.stringify(refusedCmd.id)}]({
        ok: true, mode: 'local_ws', out: ${JSON.stringify(refusalOut)}
      })`);
      await waitCond(`(document.getElementById('composer-input')?.value || '') === ${JSON.stringify(txt)}`,
        `refused prompt ${idx} restored to composer`);
      assert.equal(await evalJs(`Boolean(document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(refusedCmd.id)}]'))`),
        false, 'refused send never shows Working');
      assert.equal(await evalJs(`window.__theoDelivery.workingOf('lat-second')`), null);
      await evalJs(`(() => {
        const inp = document.getElementById('composer-input');
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
    }

    // 8. Trace viewer & privacy check: numeric deliveryTimings preserved, zero raw IDs/prompts in traces or traceView.
    const legacyTimings = await evalJs(`window.__theoDelivery.timings()`);
    assert.ok(legacyTimings.length === 5 && legacyTimings.every((t) => Object.values(t).every((v) => typeof v === 'number')));
    const view = await evalJs(`window.__theoDelivery.traceView()`);
    assert.equal(view.count, 5);
    const exported = JSON.stringify({ legacyTimings, traces: await evalJs(`window.__theoDelivery.traces()`), view });
    for (const secret of [sent.id, sent2.id, sent3.id, 'lat-open', 'lat-second', PC.id, 'Check delayed receipt', 'Second prompt', 'Third prompt', 'Refused prompt', account.email]) {
      assert.equal(exported.includes(secret), false, `anonymous timing export leaked ${secret}`);
    }

    assert.deepEqual(leakedExternalUrls, [], `no outbound requests: ${JSON.stringify(leakedExternalUrls)}`);
    assert.deepEqual(pageExceptions, [], `no page exceptions: ${JSON.stringify(pageExceptions)}`);
    assert.deepEqual(consoleErrors, [], `no console errors: ${JSON.stringify(consoleErrors)}`);

    console.log('[PASS] Desktop (1440x860) and phone (390x844) single-line status, 3s delayed notice, Check status, Working counter, tap timings, activity vs text paint & anonymous trace viewer');
  } finally {
    await target.close().catch(() => {});
    await gateBrowser.close().catch(() => {});
    await closeHttpServer(srv).catch(() => {});
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
