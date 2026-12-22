'use strict';

// Known-delay headless client timing and rendering checks.
// Serves THEO_PWA_ROOT when set (defaulting to this repo root) while always using this
// worktree's own isolated _gate_browser.cjs harness. Loopback-only, zero external requests,
// zero real sends, zero personal profile access, and zero raw IDs/prompts/paths in reports.

const test = require('node:test');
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
} = require('../scripts/_gate_browser.cjs');

const OWN_ROOT = path.resolve(__dirname, '..');
const APP_ROOT = process.env.THEO_PWA_ROOT ? path.resolve(process.env.THEO_PWA_ROOT) : OWN_ROOT;
const TOLERANCE_MS = 150;

if (!fs.existsSync(path.join(APP_ROOT, 'index.html'))) {
  throw new Error('Configured THEO_PWA_ROOT is missing index.html');
}

// In isolated worktrees under <hostHome>/.theo/wt/... with an isolated USERPROFILE,
// point _gate_browser.cjs at the host's real _browser_slot.mjs seat manager when unset.
if (!process.env.ISABI_APP_SRC) {
  const marker = `${path.sep}.theo${path.sep}`;
  const idx = OWN_ROOT.indexOf(marker);
  if (idx > 0) {
    const candidate = path.join(OWN_ROOT.slice(0, idx), 'bhfirms', 'isabi-app');
    if (fs.existsSync(path.join(candidate, 'build', '_browser_slot.mjs'))) {
      process.env.ISABI_APP_SRC = candidate;
    }
  }
}

function startLoopbackServer(appRootDir, handlers) {
  const resolvedRoot = path.resolve(appRootDir);
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/ping') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, service: 'theo-frd-fixture', authRequired: false }));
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
        if (
          (fp !== resolvedRoot && !fp.startsWith(resolvedRoot + path.sep)) ||
          !fs.existsSync(fp) ||
          !fs.statSync(fp).isFile()
        ) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fp).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        if (rel === '/js/transport.js') {
          // The quarantined wire below bypasses waitForDelivery. Feed its synthetic
          // receipt to the real reporter and collect only the final timing projection.
          const source = fs.readFileSync(fp, 'utf8');
          const install = 'S.responseReporter = createResponseReporter(responseRequest,';
          res.end(source.replace(install, `
            window.__frdReports = [];
            window.__frdBind = (draft, real, cmd) => {
              S.responseReporter.begin(cmd, performance.now());
              return S.bindDraftThreadToRealSession(draft, real, 'claude', {certain:true, cmdId:cmd});
            };
            window.__frdReceipt = r => S.responseReporter.receipt(r.cmdId, r.deviceId, r);
            S.responseReporter = createResponseReporter((device, data) => {
              for (const { firstText, paint, reason } of data.items)
                window.__frdReports.push({ firstText, paint, reason });
            },`));
          return;
        }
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

function buildRealisticMessages(prefix, provider, baseTs, turnCount = 36) {
  const messages = [];
  for (let i = 0; i < turnCount; i++) {
    const turnTs = baseTs - (turnCount - i) * 45000;
    messages.push({
      id: `${prefix}-u-${i}`,
      role: 'user',
      text: `Review batch ${i + 1} timing stages, receipt ordering, and bounded counters.`,
      createdAt: new Date(turnTs).toISOString(),
      status: 'DONE',
      toolCalls: []
    });
    const progressText = `Inspecting batch ${i + 1} state transitions and verifying monotonic durations.`;
    const answerText = [
      `### Batch ${i + 1} summary`,
      '',
      `- Checked monotonic stage ordering and bounded counters for slice ${i + 1}.`,
      `- Confirmed receipt revision handling and clean scroll preservation.`,
      '',
      '| Stage | Window (ms) | Status |',
      '| --- | --- | --- |',
      `| receipt | ${18 + (i % 9)} | ok |`,
      `| paint | ${24 + (i % 11)} | ok |`,
      '',
      '```js',
      `function checkSlice${i + 1}(start, end) {`,
      '  return typeof start === "number" && typeof end === "number" && end >= start ? end - start : null;',
      '}',
      '```'
    ].join('\n');
    const useSegments = provider === 'codex';
    messages.push({
      id: `${prefix}-a-${i}`,
      role: 'assistant',
      text: useSegments ? `${progressText}\n\n${answerText}` : answerText,
      ...(useSegments
        ? {
            publicSegments: [
              { id: `${prefix}-seg-p-${i}`, kind: 'progress', text: progressText },
              { id: `${prefix}-seg-a-${i}`, kind: 'answer', text: answerText }
            ]
          }
        : {}),
      thinking: `Validating slice ${i + 1} invariants and layout bounds.`,
      createdAt: new Date(turnTs + 12000).toISOString(),
      status: 'DONE',
      turnDurationSec: 9 + (i % 7),
      toolCalls: [
        {
          id: `${prefix}-tc-r-${i}`,
          name: 'read_file',
          kind: 'read',
          label: 'Read',
          file: `src/module_${(i % 8) + 1}.js`,
          summary: `Read lines 1-120 of src/module_${(i % 8) + 1}.js`,
          state: 'done',
          durationMs: 18 + (i % 6)
        },
        {
          id: `${prefix}-tc-c-${i}`,
          name: 'run_command',
          kind: 'command',
          label: 'Run',
          command: `node --test suite_${(i % 5) + 1}.test.cjs`,
          output: `ok 1 - slice ${i + 1} passed\n1..1`,
          exitCode: 0,
          state: 'done',
          durationMs: 140 + (i % 30)
        },
        ...(i % 3 === 0
          ? [
              {
                id: `${prefix}-tc-e-${i}`,
                name: 'edit_file',
                kind: 'edit',
                label: 'Edit',
                file: `src/module_${(i % 8) + 1}.js`,
                addedLines: 4,
                removedLines: 2,
                diff: '@@ -10,4 +10,6 @@\n-  const tol = 250;\n+  const tol = 150;\n+  const ok = delta <= tol;',
                state: 'done'
              }
            ]
          : [])
      ]
    });
  }
  return messages;
}

function buildFixtureDataset() {
  const NOW = Date.now();
  const PC = {
    id: 'pc-fixture-host',
    name: 'Fixture Host',
    capabilities: ['antigravity', 'claude', 'codex'],
    online: true,
    local: true,
    lastSeen: NOW
  };
  const makeAccountCard = (prov, label, email, plan) => {
    const account = { name: 'fixture-user', email, plan, available: true, signedOut: false };
    return {
      account,
      card: {
        id: `${prov}:${email}`,
        provider: prov,
        label,
        active: true,
        collapsed: false,
        addedAt: NOW - 86400000,
        account,
        usage: null,
        usageMessage: ''
      }
    };
  };
  const claudeAcc = makeAccountCard('claude', 'Claude Code', 'claude-fixture@example.com', 'Claude Max');
  const codexAcc = makeAccountCard('codex', 'Codex', 'codex-fixture@example.com', 'ChatGPT Pro');
  const agyAcc = makeAccountCard('antigravity', 'Antigravity', 'agy-fixture@example.com', 'Google AI Pro');

  const primarySpecs = [
    { id: 'frd-early', title: 'Reply before start', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)', turns: 8 },
    { id: 'frd-tools', title: 'Realistic Tools & In-Place Receipt', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)', turns: 36 },
    { id: 'frd-stale', title: 'Delayed Omitted Duplicate OutOfOrder', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)', turns: 36 },
    { id: 'frd-seq-no-cmd', title: 'Lower Seq Guard Before Timing', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)', turns: 16 },
    { id: 'frd-codex-seg', title: 'Codex Transcript Commentary Segments', provider: 'codex', model: 'GPT-6.3 Astra (XHigh)', readOnly: false, turns: 36 },
    { id: 'frd-codex-delta', title: 'Codex Live Stream Commentary Protocol', provider: 'codex', model: 'GPT-6.3 Astra (XHigh)', readOnly: false, turns: 24 },
    { id: 'frd-resume-detail', title: 'Resumed Two-Step Thread Detail', provider: 'claude', model: 'Claude Opus 5.5 (XHigh)', turns: 36 }
  ];

  const provList = ['codex', 'claude', 'antigravity'];
  const modelMap = {
    codex: 'GPT-6.3 Astra (XHigh)',
    claude: 'Claude Opus 5.5 (XHigh)',
    antigravity: 'Gemini 4 Carbon (High)'
  };
  const fillerRows = Array.from({ length: 12 }, (_, idx) => {
    const prov = provList[idx % provList.length];
    return {
      id: `frd-bg-${idx + 1}`,
      title: `Background Session ${idx + 1}`,
      provider: prov,
      model: modelMap[prov],
      ...(prov === 'codex' ? { readOnly: false } : {}),
      folder: 'theo',
      status: 'idle',
      dot: 'idle',
      open: idx < 3,
      at: NOW - (idx + 20) * 60000,
      updatedAt: NOW - (idx + 20) * 60000,
      deviceId: PC.id,
      deviceName: PC.name
    };
  });

  const rows = [
    ...primarySpecs.map((s, idx) => ({
      id: s.id,
      title: s.title,
      provider: s.provider,
      model: s.model,
      ...(s.readOnly === false ? { readOnly: false } : {}),
      accountMark: { label: 'FixtureAcct', exact: true },
      releaseMark: { text: 'Live', glyph: 'live', cls: 'rel-live' },
      folder: 'theo',
      status: 'idle',
      dot: 'idle',
      open: true,
      at: NOW - (idx + 1) * 5000,
      updatedAt: NOW - (idx + 1) * 5000,
      deviceId: PC.id,
      deviceName: PC.name
    })),
    ...fillerRows
  ];

  const threads = {};
  for (const s of primarySpecs) {
    threads[s.id] = {
      id: s.id,
      provider: s.provider,
      title: s.title,
      ...(s.readOnly === false ? { readOnly: false } : {}),
      status: 'idle',
      deviceId: PC.id,
      deviceName: PC.name,
      updatedAt: NOW - 3000,
      messages: buildRealisticMessages(s.id, s.provider, NOW - 15000, s.turns)
    };
  }

  const snap = {
    ok: true,
    generatedAt: NOW,
    device: { ...PC, role: 'host' },
    devices: [PC],
    workspaces: [{ id: 'theo', name: 'theo', path: 'C:/fixture/theo' }],
    groups: [],
    approvals: [],
    topSessions: [],
    rows,
    providers: {
      claude: { id: 'claude', label: 'Claude Code', signedIn: true, account: claudeAcc.account, usage: null, usageMessage: '', accounts: [claudeAcc.card] },
      codex: { id: 'codex', label: 'Codex', signedIn: true, account: codexAcc.account, usage: null, usageMessage: '', accounts: [codexAcc.card] },
      antigravity: { id: 'antigravity', label: 'Antigravity', signedIn: true, account: agyAcc.account, usage: null, usageMessage: '', accounts: [agyAcc.card] }
    }
  };

  const secrets = [
    PC.id,
    claudeAcc.account.email,
    codexAcc.account.email,
    agyAcc.account.email,
    'C:/fixture/theo',
    ...primarySpecs.map((s) => s.id)
  ];

  return { PC, snap, threads, primaryIds: primarySpecs.map((s) => s.id), secrets };
}

const tokenHex = (ch) => String(ch).repeat(32).slice(0, 32);

function assertWithinTolerance(actual, expected, label, tol = TOLERANCE_MS) {
  assert.equal(typeof actual, 'number', `${label}: expected numeric ms, got ${actual}`);
  assert.equal(typeof expected, 'number', `${label}: expected numeric reference, got ${expected}`);
  const err = Math.abs(actual - expected);
  assert.ok(err <= tol, `${label}: |${actual} - ${expected}| = ${err}ms > ${tol}ms`);
}

async function runViewportSuite(cdp, baseUrl, dataset, viewport) {
  const target = await openIsolatedPageTarget(cdp);
  const { sessionId } = target;
  const consoleErrors = [];
  const pageExceptions = [];
  const leakedExternalUrls = [];

  const detachMsg = cdp.onMessage((ev) => {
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

  const evalJs = async (expression, timeoutMs = 20000) => {
    const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId, timeoutMs);
    if (res.exceptionDetails) {
      throw new Error(`Runtime.evaluate exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    }
    return res.result ? res.result.value : undefined;
  };

  const waitCond = async (expr, label, timeoutMs = 8000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evalJs(expr)) return true;
      await sleep(25);
    }
    throw new Error(`Timeout (${viewport.name}): ${label}`);
  };

  const report = { viewport: viewport.width, domNodes36Turn: 0, cases: {} };
  const promptSecrets = [];
  const cmdSecrets = [];

  try {
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Page.bringToFront', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Network.setBlockedURLs', { urls: ['https://*', 'wss://*'] }, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__THEO_HEADLESS_TEST = true;'
    }, sessionId);

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.scale,
      mobile: viewport.mobile
    }, sessionId);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: viewport.mobile }, sessionId);

    await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
    await sleep(100);
    await evalJs(`((snapIn, threadsIn, prefsIn) => {
      sessionStorage.removeItem('theo_pinned_nav_v1');
      localStorage.removeItem('theo_composer_drafts_v1');
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('theo_delivery_v1:')) localStorage.removeItem(k);
      }
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsIn));
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
        state: snapIn,
        snapshot: snapIn,
        threads: threadsIn,
        updatedAt: Date.now()
      }));
      return new Promise((resolve) => {
        const gone = indexedDB.deleteDatabase('theo_delivery_outbox_v1');
        gone.onsuccess = gone.onerror = gone.onblocked = () => resolve(true);
      });
    })(${JSON.stringify(dataset.snap)}, ${JSON.stringify(dataset.threads)}, ${JSON.stringify({
      activeTab: 'chat',
      composerMode: 'reply',
      theme: 'dark',
      themeUserSet: true,
      selectedThreadId: 'frd-tools',
      openEditorTabs: dataset.primaryIds,
      selectedModelByProvider: { claude: 'claude-opus-5-5', codex: 'gpt-6.3-astra', antigravity: 'gemini-4-carbon-high' },
      selectedThinkingEffort: { claude: 'xhigh', codex: 'xhigh', antigravity: 'high' }
    })})`);

    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
    await waitCond(`Boolean(window.__theoTestWs && window.__theoDelivery && document.getElementById('composer-input'))`, 'boot app');
    await waitCond(`document.querySelectorAll('#chat-stream .turn-bubble').length >= 72`, 'hydrate 36-turn history');
    await sleep(120);

    // Install monotonic client-clock probe and quarantined wire mock.
    await evalJs(`(() => {
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__frdSent = [];
      window.__frdRelease = {};
      window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
        if (!cmd || cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
        const observedWriteAt = window.__frdProbe ? Math.max(0, Math.round(performance.now() - window.__frdProbe.t0)) : 0;
        if (window.__frdProbe) window.__frdProbe.marks.observedWriteAt = observedWriteAt;
        window.__frdSent.push({
          id: cmd.id,
          deliveryVersion: cmd.deliveryVersion,
          threadId: cmd.threadId || '',
          provider: cmd.provider || '',
          observedWriteAt
        });
        return new Promise((resolve) => {
          window.__frdRelease[cmd.id] = resolve;
        });
      };

      function afterNextPaint(cb) {
        requestAnimationFrame(() => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => cb(performance.now());
          ch.port2.postMessage(0);
        });
      }

      function visibleBox(el) {
        if (!el || el.hidden) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }

      function cleanAnswerText(assistantEl) {
        if (!assistantEl) return '';
        const bodyEl = assistantEl.querySelector('.turn-text[data-dp-key="turn-body"]:not(.turn-error)');
        if (!bodyEl || !visibleBox(bodyEl)) return '';
        const clone = bodyEl.cloneNode(true);
        for (const cur of clone.querySelectorAll('.stream-cursor')) cur.remove();
        return String(clone.textContent || '').trim();
      }

      function assistantHasActivityDom(assistantEl) {
        if (!assistantEl || !visibleBox(assistantEl)) return false;
        return [
          assistantEl.querySelector('[data-turn-activity="1"]'),
          assistantEl.querySelector('.code-steps-stack'),
          assistantEl.querySelector('.live-activity-bar, [data-live-act-bar], [data-live-activity-row] [data-toggle-live-trace]'),
          assistantEl.querySelector('[data-stream-think-wrap]:not([hidden])'),
          assistantEl.querySelector('[data-stream-tool-slot]:not([hidden])'),
          assistantEl.querySelector('[data-stream-focus-slot]:not([hidden])'),
          assistantEl.querySelector('[data-stream-steps-slot]:not([hidden])')
        ].some((el) => visibleBox(el));
      }

      window.__frdBeginProbe = (threadId, promptText) => {
        if (window.__frdActiveObs) {
          window.__frdActiveObs.disconnect();
          window.__frdActiveObs = null;
        }
        const stream = document.getElementById('chat-stream');
        const prefs = window.__theoTestWs.getModelRecommenderApi().getPrefs();
        if (prefs.selectedThreadId !== threadId) {
          prefs.selectedThreadId = threadId;
          prefs.composerMode = 'reply';
          window.__theoTestWs.renderAll();
        }
        const baselineAssistants = new Set(stream.querySelectorAll('.turn-bubble.assistant'));
        const baselineAssistantCount = baselineAssistants.size;
        const baselineUsers = new Set(stream.querySelectorAll('.turn-bubble.user'));
        const baselineUserCount = baselineUsers.size;
        const probe = {
          t0: 0,
          cmdId: '',
          domNodesBefore: stream.querySelectorAll('*').length,
          streamChildMutations: 0,
          marks: {
            observedWriteAt: null,
            optimisticUserPaint: null,
            observedReceiptAt: null,
            receiptPaint: null,
            observedReleaseAt: null,
            workingPaint: null,
            observedActivityFrameAt: null,
            domActivityPaint: null,
            observedTextFrameAt: null,
            domAssistantTextPaint: null
          },
          pending: {}
        };
        const elapsedAt = (ts) => Math.max(0, Math.round(ts - probe.t0));
        const latchPaint = (paintKey) => {
          if (probe.marks[paintKey] === null && !probe.pending[paintKey]) {
            probe.pending[paintKey] = true;
            afterNextPaint((ts) => {
              if (probe.marks[paintKey] === null) probe.marks[paintKey] = elapsedAt(ts);
            });
          }
        };

        const scan = () => {
          if (!probe.t0) return;
          const curUsers = stream.querySelectorAll('.turn-bubble.user');
          const newUser = curUsers.length > baselineUserCount
            ? curUsers[curUsers.length - 1]
            : Array.from(curUsers).find((u) => !baselineUsers.has(u));
          if (newUser && visibleBox(newUser)) latchPaint('optimisticUserPaint');

          const recEl = stream.querySelector('.prompt-status-line[data-delivery-cmd]');
          if (recEl && (!probe.cmdId || recEl.dataset.deliveryCmd === probe.cmdId) &&
              ['received', 'queued', 'starting'].includes(recEl.dataset.deliveryStage || '') && visibleBox(recEl)) {
            latchPaint('receiptPaint');
          }
          const workEl = stream.querySelector('.prompt-status-line[data-prompt-status="working"]');
          if (workEl && (!probe.cmdId || workEl.dataset.promptCmd === probe.cmdId) && visibleBox(workEl)) {
            latchPaint('workingPaint');
          }
          const curAssistants = stream.querySelectorAll('.turn-bubble.assistant');
          const newAssistant = curAssistants.length > baselineAssistantCount
            ? curAssistants[curAssistants.length - 1]
            : Array.from(curAssistants).find((a) => !baselineAssistants.has(a));
          if (newAssistant) {
            const ansTxt = cleanAnswerText(newAssistant);
            if (assistantHasActivityDom(newAssistant) || ansTxt.length > 0) latchPaint('domActivityPaint');
            if (ansTxt.length > 0) latchPaint('domAssistantTextPaint');
          }
        };

        const obs = new MutationObserver((list) => {
          for (const m of list) {
            if (m.target === stream && m.type === 'childList') probe.streamChildMutations += 1;
          }
          scan();
        });
        obs.observe(stream, { childList: true, subtree: true, characterData: true, attributes: true });
        window.__frdActiveObs = obs;
        window.__frdProbe = probe;

        const prevLen = window.__frdSent.length;
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = promptText;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        probe.t0 = performance.now();
        document.getElementById('chat-composer-form').requestSubmit();
        scan();
        return { prevLen, domNodesBefore: probe.domNodesBefore };
      };

      window.__frdSnapshotHistoryTurns = () => {
        const stream = document.getElementById('chat-stream');
        window.__frdHistoryRefs = Array.from(stream.querySelectorAll('.turn-bubble.user, .turn-bubble.assistant'));
        window.__frdProbe.streamChildMutations = 0;
        return window.__frdHistoryRefs.length;
      };

      window.__frdCheckHistoryIntact = () => {
        const stream = document.getElementById('chat-stream');
        const nowRefs = Array.from(stream.querySelectorAll('.turn-bubble.user, .turn-bubble.assistant'));
        const prevRefs = window.__frdHistoryRefs || [];
        return {
          sameCount: nowRefs.length === prevRefs.length,
          sameNodes: nowRefs.length === prevRefs.length && nowRefs.every((n, i) => n === prevRefs[i]),
          streamChildMutations: window.__frdProbe.streamChildMutations,
          activeId: document.activeElement?.id || '',
          scrollTop: Math.round(stream.scrollTop)
        };
      };

      window.__frdGeometry = (cmdId) => {
        const stream = document.getElementById('chat-stream');
        const composer = document.getElementById('composer-box') || document.getElementById('chat-composer-form');
        const statusEl = cmdId
          ? document.querySelector('#chat-stream [data-delivery-cmd="' + cmdId + '"], #chat-stream [data-prompt-cmd="' + cmdId + '"]')
          : null;
        const checkBtn = statusEl?.querySelector('[data-delivery-action="check"]');
        const cancelBtn = statusEl?.querySelector('[data-delivery-action="cancel"]');
        const lastAssistant = Array.from(stream.querySelectorAll('.turn-bubble.assistant')).at(-1);
        const ansTxt = cleanAnswerText(lastAssistant);
        const actFold = lastAssistant?.querySelector('[data-turn-activity="1"]');
        const compRect = composer.getBoundingClientRect();
        const statusRect = statusEl ? statusEl.getBoundingClientRect() : null;
        const checkRect = checkBtn ? checkBtn.getBoundingClientRect() : null;
        return {
          vw: window.innerWidth,
          scrollW: document.documentElement.scrollWidth,
          scrollTop: Math.round(stream.scrollTop),
          nearBottom: stream.scrollHeight - stream.scrollTop - stream.clientHeight <= 160,
          activeId: document.activeElement?.id || '',
          composerFree: !document.getElementById('composer-input')?.disabled && document.getElementById('composer-input')?.value === '',
          statusWithinViewport: statusRect ? statusRect.left >= 0 && statusRect.right <= window.innerWidth : true,
          statusAboveComposer: statusRect ? statusRect.bottom <= compRect.top + 2 : true,
          statusStage: statusEl?.dataset?.deliveryStage || statusEl?.dataset?.promptStatus || '',
          statusLabel: statusEl?.querySelector('.prompt-status-label')?.textContent?.trim() || '',
          hasCancel: Boolean(cancelBtn && visibleBox(cancelBtn)),
          checkTargetOk: checkRect ? checkRect.width >= 44 && checkRect.height >= 44 : null,
          hasAnswerBodyDom: ansTxt.length > 0,
          answerBodyText: ansTxt,
          hasActivityFoldDom: Boolean(actFold && visibleBox(actFold)),
          activityFoldOpen: Boolean(actFold?.open)
        };
      };
      return true;
    })()`);

    const sendPrompt = async (threadId, label) => {
      const text = `Prompt ${label} ${viewport.width}`;
      promptSecrets.push(text);
      const { prevLen, domNodesBefore } = await evalJs(`window.__frdBeginProbe(${JSON.stringify(threadId)}, ${JSON.stringify(text)})`);
      await waitCond(`window.__frdSent.length > ${prevLen}`, `${label} send captured`);
      const sent = await evalJs(`(() => {
        const s = window.__frdSent[window.__frdSent.length - 1];
        window.__frdProbe.cmdId = s.id;
        return s;
      })()`);
      cmdSecrets.push(sent.id);
      return { sent, text, domNodesBefore };
    };

    const emitReceipt = (cmdId, payload, stampFirst = false) =>
      evalJs(`(() => {
        const at = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        if (${Boolean(stampFirst)} && window.__frdProbe.marks.observedReceiptAt === null) {
          window.__frdProbe.marks.observedReceiptAt = at;
        }
        const t0 = performance.now();
        window.__theoDelivery.note(${JSON.stringify(cmdId)}, ${JSON.stringify(payload)});
        return { at, syncMs: Math.max(0, Math.round(performance.now() - t0)) };
      })()`);

    const releaseStart = async (cmdId, threadId, provider, mode = 'local_ws') => {
      await evalJs(`(() => {
        window.__frdProbe.marks.observedReleaseAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__frdRelease[${JSON.stringify(cmdId)}]({
          ok: true,
          mode: ${JSON.stringify(mode)},
          out: { ok: true, started: true, id: ${JSON.stringify(threadId)}, threadId: ${JSON.stringify(threadId)}, provider: ${JSON.stringify(provider)} }
        });
        return true;
      })()`);
      await waitCond(`window.__theoDelivery.threadOf(${JSON.stringify(cmdId)}) === ''`, `${threadId} start settled`);
    };

    // Wait two rAF cycles so any scheduled noteStreamPaint frame callback has committed.
    const settleFrames = () =>
      evalJs(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 10))))`);

    // Compare the same history on two checkouts using THEO_PWA_ROOT. Only
    // status rendering is measured here. No start or model call is released.
    if (process.env.THEO_RECEIPT_BENCH === '1') {
      const { sent, domNodesBefore } = await sendPrompt('frd-tools', 'status');
      await sleep(250);
      const samples = await evalJs(`(async () => {
        const id = ${JSON.stringify(sent.id)}, pc = ${JSON.stringify(dataset.PC.id)};
        const samples = [];
        const input = document.getElementById('composer-input');
        input.focus();
        for (let i = 0; i < 90; i++) {
          const state = ['received', 'queued', 'starting'][i % 3];
          const start = performance.now();
          window.__theoDelivery.note(id, { ok: true, deliveryVersion: 1, cmdId: id, deviceId: pc, revision: i + 1, state });
          const done = performance.now();
          const line = document.querySelector('#chat-stream [data-delivery-cmd="' + id + '"]');
          if (!line || line.dataset.deliveryStage !== state || document.activeElement !== input) throw Error('status/focus lost');
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          samples.push([done - start, performance.now() - start]);
        }
        return samples;
      })()`, 90000);
      assert.equal(samples.length, 90);
      assert.deepEqual(leakedExternalUrls, []);
      assert.deepEqual(pageExceptions, []);
      assert.deepEqual(consoleErrors, []);
      const stats = i => {
        const sorted = samples.map(s => s[i]).sort((a, b) => a - b);
        return [44, 80, 89].map(index => +sorted[index].toFixed(1));
      };
      return { width: viewport.width, domNodesBefore, updates: samples.length, syncMs: stats(0), twoFramesMs: stats(1) };
    }

    // =========================================================================
    // SCENARIO 1: Realistic 36-turn history — in-place receipt patching (zero history rebuild),
    // scroll & focus preservation, separate receipt vs release timing, unexpanded Frame 1 activityPaint,
    // and post-start Hub firstTextFlush via firstTextTiming.
    // =========================================================================
    {
      const { sent, domNodesBefore } = await sendPrompt('frd-tools', 's1-tools-receipt-patch');
      report.domNodes36Turn = domNodesBefore;
      assert.ok(domNodesBefore >= 1200, `realistic 36-turn DOM size (${domNodesBefore} nodes)`);
      assert.equal(sent.deliveryVersion, 1);

      // Focus composer and scroll up mid-history to verify receipt patching preserves both focus and scrolled-up position.
      await evalJs(`(() => {
        document.getElementById('composer-input').focus();
        const stream = document.getElementById('chat-stream');
        stream.scrollTop = 240;
        window.__frdSnapshotHistoryTurns();
        return true;
      })()`);

      const tok1 = tokenHex('1');
      await sleep(180);
      const rec1 = await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 1,
        state: 'received',
        timing: { token: tok1, route: 'local', ms: { validated: 3, committed: 14, receiptReady: 22 } }
      }, true);
      await waitCond(`window.__frdProbe.marks.receiptPaint !== null`, 's1 receipt painted');

      const intactAfterReceived = await evalJs(`window.__frdCheckHistoryIntact()`);
      assert.equal(intactAfterReceived.sameNodes, true, 'received patch keeps all 36-turn history DOM nodes untouched');
      assert.equal(intactAfterReceived.streamChildMutations, 0, 'received patch causes zero #chat-stream childList rebuilds');
      assert.equal(intactAfterReceived.activeId, 'composer-input', 'received patch preserves composer focus');
      assert.ok(Math.abs(intactAfterReceived.scrollTop - 240) <= 2, `scrolled-up position preserved (${intactAfterReceived.scrollTop})`);

      // Return to bottom to verify pinned-bottom scroll preservation across queued -> starting -> Working -> stream.
      await evalJs(`(() => {
        const s = document.getElementById('chat-stream');
        s.scrollTop = s.scrollHeight;
        window.__frdSnapshotHistoryTurns();
        return true;
      })()`);

      await sleep(140);
      const rec2 = await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 2,
        state: 'queued',
        reason: 'Runner slot',
        timing: { token: tok1, route: 'local', ms: { validated: 3, committed: 14, receiptReady: 22, queued: 28, admitted: 148 } }
      });

      await sleep(140);
      const rec3 = await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 3,
        state: 'starting',
        timing: { token: tok1, route: 'local', ms: { validated: 3, committed: 14, receiptReady: 22, queued: 28, admitted: 148, providerAccepted: 310 } }
      });

      const intactAfterStarting = await evalJs(`window.__frdCheckHistoryIntact()`);
      assert.equal(intactAfterStarting.sameNodes, true, 'queued & starting patches keep all history DOM nodes untouched');
      assert.equal(intactAfterStarting.streamChildMutations, 0, 'queued & starting patches cause zero #chat-stream childList rebuilds');
      assert.equal(intactAfterStarting.activeId, 'composer-input');

      const gStart = await evalJs(`window.__frdGeometry(${JSON.stringify(sent.id)})`);
      assert.equal(gStart.statusStage, 'starting');
      assert.equal(gStart.hasCancel, true);
      assert.ok(gStart.scrollW <= viewport.width && gStart.statusWithinViewport && gStart.statusAboveComposer && gStart.nearBottom);

      // Separate release step so status redraw is never conflated with wire time.
      await sleep(160);
      await releaseStart(sent.id, 'frd-tools', 'claude', 'local_ws');
      await waitCond(`window.__frdProbe.marks.workingPaint !== null`, 's1 working painted');
      assert.equal(await evalJs(`document.activeElement?.id || ''`), 'composer-input', 'Working transition preserves composer focus');

      // Frame 1 (unexpanded default UI): early thinking + tool step BEFORE any assistant answer text.
      await sleep(320);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedActivityFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-tools',
          realThreadId: 'frd-tools',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s1',
          seq: 1,
          status: 'working',
          thinkingDelta: 'Inspecting timing invariants...',
          fullThinking: 'Inspecting timing invariants...',
          activeTool: 'read_file',
          toolSteps: [{ name: 'read_file', kind: 'read', label: 'Read', file: 'js/transport.js', summary: 'Read js/transport.js', state: 'running' }]
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domActivityPaint !== null`, 's1 tool activity painted');
      await settleFrames();

      const mid1 = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return {
          marks: { ...window.__frdProbe.marks },
          client: { ...tr.client },
          workingGone: !document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent.id)}]')
        };
      })()`);
      assert.equal(mid1.workingGone, true, 'Working retires on tool output');
      assert.equal(mid1.marks.domAssistantTextPaint, null, 'no answer text painted during tool-only phase');
      assert.equal(mid1.client.firstText, undefined, 'firstText unset during tool-only phase');
      assert.equal(mid1.client.textPaint, undefined, 'textPaint unset during tool-only phase');
      assertWithinTolerance(mid1.client.activityPaint, mid1.marks.domActivityPaint, 's1 unexpanded Frame 1 activityPaint');

      // Frame 2: first assistant answer text + Hub firstTextTiming sample (with firstTextFlush).
      await sleep(420);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedTextFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-tools',
          realThreadId: 'frd-tools',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s1',
          seq: 2,
          status: 'working',
          textDelta: 'Verified in-place receipt and separate paint marks.',
          fullText: 'Verified in-place receipt and separate paint marks.',
          fullThinking: 'Inspecting timing invariants...',
          activeTool: '',
          toolSteps: [{ name: 'read_file', kind: 'read', label: 'Read', file: 'js/transport.js', summary: 'Read js/transport.js', state: 'done' }],
          firstTextTiming: {
            token: ${JSON.stringify(tok1)},
            route: 'local',
            ms: { firstActivity: 630, firstOutput: 1045, firstTextFlush: 1061, unallowlistedKey: 999 }
          }
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 's1 assistant text painted');
      await settleFrames();

      // Frame 3: completion frame carrying duplicate/mismatched firstTextTiming samples (must be ignored).
      await evalJs(`(() => {
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-tools',
          realThreadId: 'frd-tools',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s1',
          seq: 3,
          status: 'done',
          textDelta: ' Complete.',
          fullText: 'Verified in-place receipt and separate paint marks. Complete.',
          firstTextTiming: { token: ${JSON.stringify(tok1)}, route: 'local', ms: { firstOutput: 1999, firstTextFlush: 2999 } }
        });
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-tools',
          realThreadId: 'frd-tools',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s1',
          seq: 4,
          status: 'done',
          fullText: 'Verified in-place receipt and separate paint marks. Complete.',
          firstTextTiming: { token: ${JSON.stringify(tok1)}, route: 'relay', ms: { firstRetry: 555 } }
        });
        return true;
      })()`);
      await settleFrames();

      const s1 = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        const cacheStr = JSON.stringify(window.__theoTestWs.getThreadsCache()['frd-tools'] || {});
        return {
          marks: { ...window.__frdProbe.marks },
          client: { ...tr.client },
          hub: { ...tr.hub },
          intervals: { ...tr.intervals },
          leakedTimingField: cacheStr.includes('firstTextTiming'),
          geom: window.__frdGeometry('')
        };
      })()`);

      assert.equal(s1.leakedTimingField, false, 'firstTextTiming stripped before thread cache storage');
      assert.equal(s1.geom.activeId, 'composer-input', 'composer focus kept through stream completion');
      assert.equal(s1.geom.nearBottom, true, 'pinned scroll kept near bottom');
      assert.ok(s1.geom.scrollW <= viewport.width && s1.geom.hasAnswerBodyDom);

      // Interval & timestamp attribution within 150ms against observed monotonic timestamps:
      assertWithinTolerance(s1.client.socketWrite, s1.marks.observedWriteAt, 's1 socketWrite');
      assertWithinTolerance(s1.client.receipt, s1.marks.observedReceiptAt, 's1 receipt');
      assertWithinTolerance(s1.intervals.writeToReceipt, s1.marks.observedReceiptAt - s1.marks.observedWriteAt, 's1 writeToReceipt');
      assertWithinTolerance(s1.intervals.residualReceiptRtt, (s1.marks.observedReceiptAt - s1.marks.observedWriteAt) - 22, 's1 residualReceiptRtt');
      assertWithinTolerance(s1.client.started, s1.marks.observedReleaseAt, 's1 started');
      assertWithinTolerance(s1.intervals.receiptToStarted, s1.marks.observedReleaseAt - s1.marks.observedReceiptAt, 's1 receiptToStarted');
      assertWithinTolerance(s1.client.firstActivity, s1.marks.observedActivityFrameAt, 's1 firstActivity');
      assertWithinTolerance(s1.intervals.startedToActivity, s1.marks.observedActivityFrameAt - s1.marks.observedReleaseAt, 's1 startedToActivity');
      assertWithinTolerance(s1.client.activityPaint, s1.marks.domActivityPaint, 's1 activityPaint');
      assertWithinTolerance(s1.client.firstText, s1.marks.observedTextFrameAt, 's1 firstText');
      assertWithinTolerance(s1.intervals.activityToText, s1.marks.observedTextFrameAt - s1.marks.observedActivityFrameAt, 's1 activityToText');
      assertWithinTolerance(s1.client.textPaint, s1.marks.domAssistantTextPaint, 's1 textPaint');

      assert.equal(s1.hub.providerAccepted, 310);
      assert.equal(s1.hub.firstOutput, 1045, 'first occurrence of firstOutput preserved');
      assert.equal(s1.hub.firstTextFlush, 1061, 'Hub firstTextFlush accepted and first occurrence preserved');
      assert.equal(s1.hub.unallowlistedKey, undefined);
      assert.equal(s1.hub.firstRetry, undefined, 'mismatched route sample ignored');
      assert.equal(s1.intervals.hubAcceptedToText, 735);
      assert.equal(s1.intervals.hubTextToFlush, 16);

      report.cases.toolsAndReceiptPatch = {
        receivedPatchSyncMs: rec1.syncMs,
        queuedPatchSyncMs: rec2.syncMs,
        startingPatchSyncMs: rec3.syncMs,
        historyChildMutationsDuringReceipts: intactAfterReceived.streamChildMutations + intactAfterStarting.streamChildMutations,
        activityPaintErrorMs: Math.abs(s1.client.activityPaint - s1.marks.domActivityPaint),
        textPaintErrorMs: Math.abs(s1.client.textPaint - s1.marks.domAssistantTextPaint),
        hubTextToFlushMs: s1.intervals.hubTextToFlush
      };
    }

    // =========================================================================
    // SCENARIO 2A: Delayed (>3s) receipt, omitted 'received' stage, duplicate & out-of-order
    // receipt revisions, omitted Hub timing stages, stale late-cmdId & cached relay frames,
    // and one-shot terminal status='done' textPaint.
    // =========================================================================
    {
      const { sent } = await sendPrompt('frd-stale', 's2a-delayed-omitted-dup-ooo');
      const sentCountBefore = await evalJs(`window.__frdSent.length`);

      await waitCond(
        `Boolean(document.querySelector('#chat-stream [data-delivery-cmd=${JSON.stringify(sent.id)}][data-delivery-delayed="1"]'))`,
        's2a 3s delayed notice',
        4500
      );
      if (viewport.mobile) {
        // While the notice is up it owns Check status. Dismiss it to check the original in-thread action too.
        const note = await evalJs(`(() => {
          const action = document.querySelector('#phone-send-note[data-kind="unconfirmed"] #phone-send-note-act');
          if (!action) return null;
          const r = action.getBoundingClientRect();
          return [action.dataset.deliveryKey, action.innerText, !action.disabled && r.width >= 44 && r.height >= 44,
            action.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))];
        })()`);
        assert.deepEqual(note, [sent.id + ':unconfirmed', 'Check status', true, true], 'reachable 44px delivery check beside the composer');
        await evalJs(`document.getElementById('phone-send-note-close').click()`);
        await waitCond(`document.getElementById('phone-send-note').hidden`, 'dismissed the notice only');
      }
      const gDelayed = await evalJs(`window.__frdGeometry(${JSON.stringify(sent.id)})`);
      assert.equal(gDelayed.statusLabel, 'Waiting for PC confirmation');
      if (viewport.mobile) assert.equal(gDelayed.checkTargetOk, true, '44px Check status target on 390px');
      await evalJs(`document.querySelector('#chat-stream [data-delivery-action="check"][data-delivery-id=${JSON.stringify(sent.id)}]').click()`);
      await sleep(50);
      assert.equal(await evalJs(`window.__frdSent.length`), sentCountBefore, 'Check status never resends');

      // Omitted 'received': revision 2 ('queued') lands first, omitting providerAccepted & firstTextFlush.
      const tok2 = tokenHex('2');
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 2,
        state: 'queued',
        reason: 'Slot wait',
        timing: { token: tok2, route: 'relay', ms: { committed: 15, receiptReady: 24 } }
      }, true);
      await waitCond(`window.__frdProbe.marks.receiptPaint !== null`, 's2a queued receipt painted');

      // Duplicate revision 2 + out-of-order older revision 1 ('received'): both must be ignored.
      await sleep(90);
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 2,
        state: 'queued',
        reason: 'Duplicate revision',
        timing: { token: tok2, route: 'relay', ms: { committed: 88, receiptReady: 99 } }
      });
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 1,
        state: 'received',
        timing: { token: tok2, route: 'relay', ms: { committed: 77 } }
      });
      const gAfterOoo = await evalJs(`window.__frdGeometry(${JSON.stringify(sent.id)})`);
      assert.equal(gAfterOoo.statusStage, 'queued', 'out-of-order revision 1 must not regress queued stage');
      assert.equal(gAfterOoo.statusLabel, 'Queued · Slot wait', 'duplicate revision 2 must not overwrite reason');

      await sleep(140);
      await releaseStart(sent.id, 'frd-stale', 'claude', 'edge_ws');

      // The optimistic running dot must not make an old host row terminal.
      await evalJs(`(() => {
        const api = window.__theoTestWs;
        const row = api.getState().rows.find(r => r.id === 'frd-stale');
        Object.assign(row, { status: 'completed', dot: 'idle', updatedAt: Date.now() - 60000 });
        api.renderAll();
        return true;
      })()`);
      assert.equal(await evalJs(`!!document.querySelector('#chat-stream [data-prompt-status="working"]')`),
        true, 'a stale completion cannot retire this prompt');

      // Stale late-cmdId frame + stale cached relay thread copy while waiting for current turn response.
      await sleep(100);
      await evalJs(`(() => {
        const cur = window.__theoTestWs.getThreadsCache()['frd-stale'];
        const prevAssistant = [...cur.messages].reverse().find((m) => m && m.role === 'assistant');
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-stale',
          realThreadId: 'frd-stale',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: 'cmd-stale-prev-turn',
          runKey: 'run-stale-prev',
          seq: 9,
          status: 'done',
          fullText: prevAssistant ? prevAssistant.text : 'Old turn'
        });
        window.__theoMergeRemoteThreads(
          {
            'frd-stale': {
              id: 'frd-stale',
              provider: 'claude',
              title: cur.title,
              status: 'idle',
              updatedAt: 1000,
              messages: cur.messages.slice(0, 4)
            }
          },
          { markFresh: true, cached: true }
        );
        return true;
      })()`);
      await sleep(40);
      assert.equal(await evalJs(`Boolean(document.querySelector('#chat-stream [data-prompt-cmd=${JSON.stringify(sent.id)}]'))`), true);

      // One-shot terminal status='done' reply (activity omitted before text): must record BOTH firstText and textPaint.
      await sleep(240);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedTextFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-stale',
          realThreadId: 'frd-stale',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s2a',
          seq: 1,
          status: 'done',
          textDelta: 'One-shot terminal response painted.',
          fullText: 'One-shot terminal response painted.'
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 's2a one-shot done painted');
      await settleFrames();

      const s2a = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { marks: { ...window.__frdProbe.marks }, client: { ...tr.client }, hub: { ...tr.hub }, intervals: { ...tr.intervals } };
      })()`);
      assert.equal(s2a.hub.committed, 15, 'first receipt committed ms preserved');
      assert.equal(s2a.hub.firstTextFlush, undefined, 'omitted firstTextFlush remains absent');
      assert.equal(s2a.intervals.hubAcceptedToText, null, 'missing providerAccepted/firstOutput stays unknown (null)');
      assert.equal(s2a.intervals.hubTextToFlush, null, 'missing firstTextFlush stays unknown (null)');
      assertWithinTolerance(s2a.client.receipt, s2a.marks.observedReceiptAt, 's2a first receipt preserved');
      assertWithinTolerance(s2a.client.firstText, s2a.marks.observedTextFrameAt, 's2a one-shot firstText');
      assertWithinTolerance(s2a.client.textPaint, s2a.marks.domAssistantTextPaint, 's2a one-shot textPaint');

      report.cases.delayedOmittedDuplicateOutOfOrder = {
        oneShotTextPaintErrorMs: Math.abs(s2a.client.textPaint - s2a.marks.domAssistantTextPaint),
        missingHubIntervalsNull: s2a.intervals.hubAcceptedToText === null && s2a.intervals.hubTextToFlush === null
      };
    }

    // =========================================================================
    // SCENARIO 2B: Lower-seq relayed stream_delta without cmdId + whitespace-only textDelta + duplicate frame.
    // Verifies lower-seq guard runs BEFORE firstTextTiming, noteStream, and noteTurnRealActivity.
    // =========================================================================
    {
      const { sent } = await sendPrompt('frd-seq-no-cmd', 's2b-lower-seq-guard');
      const tok2b = tokenHex('5');
      await sleep(90);
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 1,
        state: 'received',
        timing: { token: tok2b, route: 'local', ms: { committed: 8, receiptReady: 14, providerAccepted: 95 } }
      }, true);
      await sleep(90);
      await releaseStart(sent.id, 'frd-seq-no-cmd', 'claude', 'local_ws');

      await evalJs(`window.__frdReceipt({
        cmdId: ${JSON.stringify(sent.id)}, deviceId: ${JSON.stringify(dataset.PC.id)},
        timing: {token: ${JSON.stringify(tok2b)}}, responseGrant: 'a'.repeat(32)
      })`);
      // seq=5 tool-only frame + seq=6 whitespace-only paragraph separator.
      await sleep(110);
      const nowServerTs = Date.now();
      await evalJs(`(() => {
        window.__frdProbe.marks.observedActivityFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-seq-no-cmd',
          realThreadId: 'frd-seq-no-cmd',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s2b',
          seq: 5,
          updatedAt: ${nowServerTs + 50},
          status: 'working',
          activeTool: 'read_file',
          toolSteps: [{ name: 'read_file', kind: 'read', label: 'Read', file: 'js/transport.js', summary: 'Read js/transport.js', state: 'running' }]
        });
        window.__theoTestWs.handleStreamDelta({
          provider: 'claude',
          threadId: 'frd-seq-no-cmd',
          realThreadId: 'frd-seq-no-cmd',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s2b',
          seq: 6,
          updatedAt: ${nowServerTs + 60},
          status: 'working',
          textDelta: '\\n\\n',
          fullText: '   '
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domActivityPaint !== null`, 's2b tool activity painted');
      if (viewport.mobile) {
        const live = await evalJs(`(() => {
          const row = document.querySelector('#chat-stream [data-live-activity-row]');
          const toggle = row?.querySelector('[data-toggle-live-trace]');
          const file = row?.querySelector('button[data-preview-file]');
          const steps = row?.parentElement.querySelector('details.tools-details');
          const target = el => el?.offsetHeight >= 44 && el.offsetWidth >= 44;
          const controls = [target(toggle), target(file), file?.dataset.previewFile];
          toggle?.click();
          const opened = !!steps?.offsetHeight && toggle?.getAttribute('aria-expanded') === 'true';
          toggle?.click();
          return [...controls, opened, steps?.offsetHeight === 0];
        })()`);
        assert.deepEqual(live, [true, true, 'js/transport.js', true, true], 'separate phone controls for the live log and file');
      }

      // Out-of-order lower-seq relayed frame (seq=4 < 6, no cmdId, older updatedAt) with stale text & stale firstTextTiming.
      await sleep(90);
      await evalJs(`window.__theoTestWs.handleStreamDelta({
        provider: 'claude',
        threadId: 'frd-seq-no-cmd',
        realThreadId: 'frd-seq-no-cmd',
        deviceId: ${JSON.stringify(dataset.PC.id)},
        runKey: 'run-s2b',
        seq: 4,
        updatedAt: ${nowServerTs + 40},
        status: 'completed',
        textDelta: 'Stale relayed frame seq 4',
        fullText: 'Stale relayed frame seq 4',
        firstTextTiming: { token: ${JSON.stringify(tok2b)}, route: 'local', ms: { firstOutput: 111, firstTextFlush: 115 } }
      })`);
      await sleep(50);

      const mid2b = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { marks: { ...window.__frdProbe.marks }, client: { ...tr.client }, hub: { ...tr.hub } };
      })()`);
      assert.equal(mid2b.client.firstText, undefined, 'lower-seq & whitespace frames must not stamp firstText');
      assert.equal(mid2b.client.textPaint, undefined, 'lower-seq & whitespace frames must not stamp textPaint');
      assert.equal(mid2b.hub.firstOutput, undefined, 'lower-seq stale firstTextTiming must be ignored');
      assert.equal(mid2b.hub.firstTextFlush, undefined, 'lower-seq stale firstTextFlush must be ignored');
      assert.equal(mid2b.marks.domAssistantTextPaint, null);

      // Real seq=7 text frame + duplicate seq=7 replay + seq=8 completion.
      await sleep(360);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedTextFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        const frame7 = {
          provider: 'claude',
          threadId: 'frd-seq-no-cmd',
          realThreadId: 'frd-seq-no-cmd',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s2b',
          seq: 7,
          updatedAt: ${nowServerTs + 500},
          status: 'working',
          textDelta: 'Fresh ordered answer at seq 7.',
          fullText: 'Fresh ordered answer at seq 7.',
          firstTextTiming: { token: ${JSON.stringify(tok2b)}, route: 'local', ms: { firstOutput: 520, firstTextFlush: 534 } }
        };
        window.__theoTestWs.handleStreamDelta(frame7);
        window.__theoTestWs.handleStreamDelta(frame7);
        // A thread refresh can win the race with the first animation frame.
        // Its wire copy retains message IDs but drops local timing markers.
        const live = window.__theoTestWs.getThreadsCache()[frame7.threadId];
        const detail = JSON.parse(JSON.stringify(live));
        if (detail.messages.at(-1).text !== frame7.fullText) throw Error('text absent before refresh');
        window.__theoMergeRemoteThreads({[frame7.threadId]:detail}, {markFresh:true});
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 's2b real answer painted');
      await evalJs(`window.__theoTestWs.handleStreamDelta({
        provider: 'claude',
        threadId: 'frd-seq-no-cmd',
        realThreadId: 'frd-seq-no-cmd',
        deviceId: ${JSON.stringify(dataset.PC.id)},
        cmdId: ${JSON.stringify(sent.id)},
        runKey: 'run-s2b',
        seq: 8,
        updatedAt: ${nowServerTs + 540},
        status: 'done',
        fullText: 'Fresh ordered answer at seq 7.'
      })`);
      await settleFrames();

      const end2b = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { marks: { ...window.__frdProbe.marks }, client: { ...tr.client }, hub: { ...tr.hub } };
      })()`);
      assertWithinTolerance(end2b.client.firstText, end2b.marks.observedTextFrameAt, 's2b firstText after lower-seq drop');
      assertWithinTolerance(end2b.client.textPaint, end2b.marks.domAssistantTextPaint, 's2b textPaint after lower-seq drop');
      assert.equal(end2b.hub.firstOutput, 520);
      assert.equal(end2b.hub.firstTextFlush, 534);

      // The local trace and the Hub-bound paint must agree for this same
      // visible turn, even after a stale frame, duplicate frame and completion.
      await waitCond('window.__frdReports.length > 0', 's2b response diagnostics report');
      const reports = await evalJs('window.__frdReports');
      assert.equal(reports.length, 1);
      assert.equal(reports[0].reason, undefined);
      assertWithinTolerance(reports[0].firstText, end2b.marks.observedTextFrameAt, 's2b report arrival');
      assertWithinTolerance(reports[0].paint, end2b.marks.domAssistantTextPaint, 's2b report paint');

      report.cases.lowerSeqAndDuplicates = {
        firstTextErrorMs: Math.abs(end2b.client.firstText - end2b.marks.observedTextFrameAt),
        textPaintErrorMs: Math.abs(end2b.client.textPaint - end2b.marks.domAssistantTextPaint),
        hubFirstTextFlushMs: end2b.hub.firstTextFlush
      };
    }

    // =========================================================================
    // SCENARIO 3A: Production Codex transcript commentary protocol (thread_detail with publicSegments):
    // kind='progress' commentary first -> kind='answer' +450ms later.
    // Verifies S.sendTimings separates activity/activityPaint from firstText/textPaint on publicSegments.
    // =========================================================================
    {
      const { sent, text: p3a } = await sendPrompt('frd-codex-seg', 's3a-codex-transcript-segments');
      await sleep(100);
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 1,
        state: 'received',
        timing: { token: tokenHex('3'), route: 'relay', ms: { committed: 11, receiptReady: 18 } }
      }, true);
      await sleep(100);
      await releaseStart(sent.id, 'frd-codex-seg', 'codex', 'edge_ws');

      const commentary = 'Inspecting runner initialization and MCP cache.';
      await sleep(180);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedActivityFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        const cur = window.__theoTestWs.getThreadsCache()['frd-codex-seg'];
        const baseMsgs = cur.messages.filter((m) => !m.optimistic);
        window.__theoIngestThreadDetailFrame({
          threadId: 'frd-codex-seg',
          thread: {
            ...cur,
            status: 'working',
            updatedAt: Date.now() + 1000,
            messages: [
              ...baseMsgs,
              { id: 's3a-u', role: 'user', text: ${JSON.stringify(p3a)}, createdAt: new Date().toISOString(), status: 'DONE', toolCalls: [] },
              {
                id: 's3a-a',
                role: 'assistant',
                text: ${JSON.stringify(commentary)},
                publicSegments: [{ id: 's3a-p1', kind: 'progress', text: ${JSON.stringify(commentary)} }],
                createdAt: new Date().toISOString(),
                isStreaming: true
              }
            ]
          }
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domActivityPaint !== null`, 's3a commentary fold painted');
      await settleFrames();

      const mid3a = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        const legacy = window.__theoDelivery.timings().at(-1);
        return { marks: { ...window.__frdProbe.marks }, client: { ...tr.client }, legacy, geom: window.__frdGeometry('') };
      })()`);
      assert.equal(mid3a.geom.hasActivityFoldDom, true);
      assert.equal(mid3a.geom.hasAnswerBodyDom, false, 'answer body stays empty during progress-only commentary');
      assert.equal(mid3a.marks.domAssistantTextPaint, null);
      assertWithinTolerance(mid3a.client.firstActivity, mid3a.marks.observedActivityFrameAt, 's3a commentary firstActivity (before redraw)');
      assertWithinTolerance(mid3a.client.activityPaint, mid3a.marks.domActivityPaint, 's3a commentary activityPaint');
      assert.equal(mid3a.client.firstText, undefined, 'S.sendTimings does not mark firstText on progress-only publicSegments');
      assert.equal(mid3a.client.textPaint, undefined, 'S.sendTimings does not mark textPaint on progress-only publicSegments');
      const legacyDeliveryTimingsPrematureOnCommentary = typeof mid3a.legacy?.firstText === 'number';
      assert.equal(legacyDeliveryTimingsPrematureOnCommentary, false);

      const answer = 'Startup trace isolated within tolerance.';
      await sleep(450);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedTextFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        const cur = window.__theoTestWs.getThreadsCache()['frd-codex-seg'];
        const baseMsgs = cur.messages.slice(0, -1);
        window.__theoIngestThreadDetailFrame({
          threadId: 'frd-codex-seg',
          thread: {
            ...cur,
            status: 'idle',
            updatedAt: Date.now() + 2000,
            messages: [
              ...baseMsgs,
              {
                id: 's3a-a',
                role: 'assistant',
                text: ${JSON.stringify(commentary + '\n\n' + answer)},
                publicSegments: [
                  { id: 's3a-p1', kind: 'progress', text: ${JSON.stringify(commentary)} },
                  { id: 's3a-a1', kind: 'answer', text: ${JSON.stringify(answer)} }
                ],
                createdAt: new Date().toISOString(),
                status: 'DONE',
                isStreaming: false
              }
            ]
          }
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 's3a answer segment painted');
      await settleFrames();

      const end3a = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { marks: { ...window.__frdProbe.marks }, client: { ...tr.client }, geom: window.__frdGeometry('') };
      })()`);
      assert.equal(end3a.geom.answerBodyText, answer);
      assertWithinTolerance(end3a.client.firstText, end3a.marks.observedTextFrameAt, 's3a answer firstText (before redraw)');
      assertWithinTolerance(end3a.client.textPaint, end3a.marks.domAssistantTextPaint, 's3a answer textPaint');

      report.cases.codexTranscriptCommentary = {
        threadDetailIngressToFirstMarkMs: end3a.client.firstActivity - end3a.marks.observedActivityFrameAt,
        activityPaintErrorMs: Math.abs(end3a.client.activityPaint - end3a.marks.domActivityPaint),
        textPaintErrorMs: Math.abs(end3a.client.textPaint - end3a.marks.domAssistantTextPaint),
        legacyDeliveryTimingsPrematureOnCommentary
      };
    }

    // =========================================================================
    // SCENARIO 3B: Production Codex live stream_delta protocol (codex-runner.js + direct-runner.js):
    // Live agentMessage commentary arrives as unlabelled textDelta/fullText + firstTextTiming (no publicSegments),
    // then settled thread_detail from remote.js supplies publicSegments folding commentary above final answer.
    // =========================================================================
    {
      const { sent, text: p3b } = await sendPrompt('frd-codex-delta', 's3b-codex-live-protocol');
      const tok3b = tokenHex('6');
      await sleep(90);
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 1,
        state: 'received',
        timing: { token: tok3b, route: 'local', ms: { committed: 10, receiptReady: 16, providerAccepted: 120 } }
      }, true);
      await sleep(90);
      await releaseStart(sent.id, 'frd-codex-delta', 'codex', 'local_ws');

      const commentary = 'Checking active tool descriptors before answering.';
      const answer = 'Final Codex answer folded cleanly.';
      await sleep(180);
      const liveCommentaryAt = await evalJs(`(() => {
        const at = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__theoTestWs.handleStreamDelta({
          provider: 'codex',
          threadId: 'frd-codex-delta',
          realThreadId: 'frd-codex-delta',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s3b',
          seq: 1,
          status: 'working',
          textDelta: ${JSON.stringify(commentary)},
          fullText: ${JSON.stringify(commentary)},
          firstTextTiming: { token: ${JSON.stringify(tok3b)}, route: 'local', ms: { firstOutput: 340, firstTextFlush: 352 } }
        });
        return at;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 's3b live unlabelled stream text painted');
      await settleFrames();

      await sleep(360);
      const finalAnswerAt = await evalJs(`(() => {
        const at = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        window.__theoTestWs.handleStreamDelta({
          provider: 'codex',
          threadId: 'frd-codex-delta',
          realThreadId: 'frd-codex-delta',
          deviceId: ${JSON.stringify(dataset.PC.id)},
          cmdId: ${JSON.stringify(sent.id)},
          runKey: 'run-s3b',
          seq: 2,
          status: 'completed',
          textDelta: ${JSON.stringify('\n\n' + answer)},
          fullText: ${JSON.stringify(commentary + '\n\n' + answer)}
        });
        const cur = window.__theoTestWs.getThreadsCache()['frd-codex-delta'];
        const nonStream = cur.messages.filter((m) => !m.isStreaming && !m.optimistic && !String(m.id || '').startsWith('stream-'));
        window.__theoIngestThreadDetailFrame({
          threadId: 'frd-codex-delta',
          thread: {
            ...cur,
            status: 'idle',
            updatedAt: Date.now() + 3000,
            messages: [
              ...nonStream,
              { id: 's3b-u', role: 'user', text: ${JSON.stringify(p3b)}, createdAt: new Date().toISOString(), status: 'DONE', toolCalls: [] },
              {
                id: 's3b-a',
                role: 'assistant',
                text: ${JSON.stringify(commentary + '\n\n' + answer)},
                publicSegments: [
                  { id: 's3b-p1', kind: 'progress', text: ${JSON.stringify(commentary)} },
                  { id: 's3b-a1', kind: 'answer', text: ${JSON.stringify(answer)} }
                ],
                createdAt: new Date().toISOString(),
                status: 'DONE',
                isStreaming: false
              }
            ]
          }
        });
        return at;
      })()`);
      await settleFrames();

      const end3b = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { client: { ...tr.client }, hub: { ...tr.hub }, geom: window.__frdGeometry('') };
      })()`);
      assert.equal(end3b.geom.answerBodyText, answer, 'settled transcript folds commentary out of answer body');
      assert.equal(end3b.geom.hasActivityFoldDom, true);
      assert.equal(end3b.geom.activityFoldOpen, false, 'settled progress fold collapses above answer');
      assertWithinTolerance(end3b.client.firstText, liveCommentaryAt, 's3b live unlabelled stream latches at first streamed text');

      report.cases.codexLiveStreamProtocol = {
        liveStreamLatchesCommentaryBeforeTranscriptPhase: finalAnswerAt - end3b.client.firstText > 200,
        settledFoldSeparatesAnswerCleanly: end3b.geom.answerBodyText === answer && !end3b.geom.activityFoldOpen,
        hubTextToFlushMs: end3b.hub.firstTextFlush - end3b.hub.firstOutput
      };
    }

    // =========================================================================
    // SCENARIO 3C: Two-step thread_detail reconnect recovery (no stream_delta):
    // Step 1 tool-only thread_detail retires Working; Step 2 answer thread_detail must still record firstText & textPaint.
    // =========================================================================
    {
      const { sent, text: p3c } = await sendPrompt('frd-resume-detail', 's3c-reconnect-two-step-detail');
      await sleep(90);
      await emitReceipt(sent.id, {
        ok: true,
        deliveryVersion: 1,
        cmdId: sent.id,
        deviceId: dataset.PC.id,
        revision: 1,
        state: 'received',
        timing: { token: tokenHex('7'), route: 'relay', ms: { committed: 10, receiptReady: 17 } }
      }, true);
      await sleep(90);
      await releaseStart(sent.id, 'frd-resume-detail', 'claude', 'edge_ws');

      await sleep(200);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedActivityFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        const cur = window.__theoTestWs.getThreadsCache()['frd-resume-detail'];
        // Capped history drops one older pair as the persisted user and tool arrive.
        const baseMsgs = cur.messages.filter((m) => !m.optimistic).slice(2);
        window.__theoIngestThreadDetailFrame({
          threadId: 'frd-resume-detail',
          thread: {
            ...cur,
            status: 'working',
            updatedAt: Date.now() + 1000,
            messages: [
              ...baseMsgs,
              { id: 's3c-u', role: 'user', text: ${JSON.stringify(p3c)}, createdAt: new Date().toISOString(), status: 'DONE', toolCalls: [] },
              {
                id: 's3c-a',
                role: 'assistant',
                text: '',
                thinking: 'Reconnected mid-turn...',
                toolCalls: [{ id: 's3c-tc1', name: 'read_file', kind: 'read', label: 'Read', file: 'js/chat.js', summary: 'Read js/chat.js', state: 'running' }],
                createdAt: new Date().toISOString(),
                isStreaming: true
              }
            ]
          }
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domActivityPaint !== null`, 's3c tool detail painted');
      await settleFrames();

      const mid3c = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { client: { ...tr.client } };
      })()`);
      assert.equal(typeof mid3c.client.firstActivity, 'number');
      assert.equal(typeof mid3c.client.activityPaint, 'number');
      assert.equal(mid3c.client.firstText, undefined);
      assert.equal(mid3c.client.textPaint, undefined);

      await sleep(420);
      await evalJs(`(() => {
        window.__frdProbe.marks.observedTextFrameAt = Math.max(0, Math.round(performance.now() - window.__frdProbe.t0));
        const cur = window.__theoTestWs.getThreadsCache()['frd-resume-detail'];
        const baseMsgs = cur.messages.slice(0, -1);
        window.__theoIngestThreadDetailFrame({
          threadId: 'frd-resume-detail',
          thread: {
            ...cur,
            status: 'idle',
            updatedAt: Date.now() + 2000,
            messages: [
              ...baseMsgs,
              {
                id: 's3c-a',
                role: 'assistant',
                text: 'Reconnected final answer painted and timed.',
                thinking: 'Reconnected mid-turn...',
                toolCalls: [{ id: 's3c-tc1', name: 'read_file', kind: 'read', label: 'Read', file: 'js/chat.js', summary: 'Read js/chat.js', state: 'done' }],
                createdAt: new Date().toISOString(),
                status: 'DONE',
                isStreaming: false
              }
            ]
          }
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 's3c answer detail painted');
      await settleFrames();

      const end3c = await evalJs(`(() => {
        const tr = window.__theoDelivery.traces().at(-1);
        return { marks: { ...window.__frdProbe.marks }, client: { ...tr.client } };
      })()`);
      assertWithinTolerance(end3c.client.firstActivity, end3c.marks.observedActivityFrameAt, 's3c reconnect firstActivity (before redraw)');
      assertWithinTolerance(end3c.client.activityPaint, end3c.marks.domActivityPaint, 's3c reconnect activityPaint');
      assertWithinTolerance(end3c.client.firstText, end3c.marks.observedTextFrameAt, 's3c reconnect Step 2 firstText (before redraw)');
      assertWithinTolerance(end3c.client.textPaint, end3c.marks.domAssistantTextPaint, 's3c reconnect Step 2 textPaint');

      report.cases.reconnectTwoStepThreadDetail = {
        threadDetailIngressToFirstTextMarkMs: end3c.client.firstText - end3c.marks.observedTextFrameAt,
        activityPaintErrorMs: Math.abs(end3c.client.activityPaint - end3c.marks.domActivityPaint),
        textPaintErrorMs: Math.abs(end3c.client.textPaint - end3c.marks.domAssistantTextPaint)
      };
    }

    // The first transcript on return can already contain the finished answer.
    // Its persisted user id has replaced the optimistic one before the start RPC.
    {
      const tid = 'frd-early';
      const { sent, text } = await sendPrompt(tid, 'early');
      await evalJs(`(() => {
        const cur = window.__theoTestWs.getThreadsCache()['frd-early'];
        window.__theoIngestThreadDetailFrame({
          threadId: 'frd-early',
          thread: { ...cur, status: 'idle', updatedAt: Date.now(), messages: [
            ...cur.messages.filter(m => !m.optimistic),
            { id: 'persisted-prompt', role: 'user', text: ${JSON.stringify(text)}, createdAt: new Date().toISOString() },
            { id: 'early-output', role: 'assistant', text: 'Already finished', status: 'DONE', createdAt: new Date().toISOString() }
          ] }
        });
        return true;
      })()`);
      await waitCond(`window.__frdProbe.marks.domAssistantTextPaint !== null`, 'early reply rendered');
      await settleFrames();
      const early = await evalJs(`window.__theoDelivery.traces().at(-1).client`);
      await emitReceipt(sent.id, { ok: true, deliveryVersion: 1, cmdId: sent.id, deviceId: dataset.PC.id,
        state: 'received', revision: 1 }, true);
      await releaseStart(sent.id, tid, 'claude');
      await settleFrames();
      assert.equal(await evalJs(`!!document.querySelector('#chat-stream [data-prompt-status="working"]')`),
        false, 'late confirmation must not show Working under a completed response');
      assert.equal(typeof early.textPaint, 'number', 'early reply timed before receipt');
      assert.equal(early.started, undefined);
      const settled = await evalJs(`window.__theoDelivery.traces().at(-1).client`);
      assert.equal(settled.textPaint, early.textPaint);
      assert.ok(settled.textPaint < settled.started);
    }

    // A new chat gets its real ID before the first text, then a refresh
    // replaces both local message IDs before either paint callback runs.
    {
      const sample = await evalJs(`(async () => {
        const api = window.__theoTestWs, threads = api.getThreadsCache();
        const draft = 'draft-new-frd-first', tid = 'frd-bound', cmdId = 'cmd-frd-bind';
        const prefs = api.getModelRecommenderApi().getPrefs();
        const deviceId = ${JSON.stringify(dataset.PC.id)}, token = 'e'.repeat(32);
        const text = 'First answer after binding.';
        threads[draft] = { id:draft, provider:'claude', deviceId, messages:[
          { role:'user', id:'local-first', optimistic:true, optimisticAt:Date.now(), text:'New question' }
        ] };
        prefs.selectedThreadId = draft;
        prefs.composerMode = 'reply';
        const count = window.__frdReports.length;
        const start = performance.now();
        if (!window.__frdBind(draft, tid, cmdId) || !threads[tid] || threads[draft])
          throw Error('new session did not bind');
        prefs.selectedThreadId = tid;
        api.renderAll();
        window.__frdReceipt({cmdId,deviceId,timing:{token},responseGrant:'c'.repeat(32)});
        await new Promise(resolve => setTimeout(resolve,180));
        const frame = { provider:'claude', threadId:tid, realThreadId:tid, deviceId, cmdId,
          runKey:'run-frd-bind', seq:1, updatedAt:Date.now(), status:'working',
          textDelta:text, fullText:text, firstTextTiming:{token,route:'local',ms:{firstOutput:180}} };
        api.handleStreamDelta(frame);
        const detail = JSON.parse(JSON.stringify(threads[tid]));
        detail.messages = [
          {id:'host-user',role:'user',text:'New question'},
          {id:'host-assistant',role:'assistant',text,isStreaming:true}
        ];
        window.__theoMergeRemoteThreads({[tid]:detail}, {markFresh:true});
        if (threads[tid].messages.at(-1).responseRun !== frame.runKey) throw Error('first turn lost identity');
        api.renderAll();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const seen = performance.now() - start;
        const bubble = [...document.querySelectorAll('#chat-stream .turn-bubble.assistant')].at(-1);
        if (!bubble?.innerText.includes(text) || !bubble.checkVisibility() ||
            bubble.getBoundingClientRect().top >= innerHeight || bubble.getBoundingClientRect().bottom <= 0)
          throw Error('new session reply not visible');
        await new Promise(resolve => setTimeout(resolve,550));
        return {seen, reports:window.__frdReports.slice(count)};
      })()`);
      assert.equal(sample.reports.length, 1);
      assert.equal(sample.reports[0].reason, undefined);
      assertWithinTolerance(sample.reports[0].paint, sample.seen, 'new session first paint after binding');
      report.cases.firstBoundReply = { reports:1, errorMs:Math.abs(sample.seen - sample.reports[0].paint) };
    }

    // Privacy & zero-leak audit across client trace exports and fixture report.
    const exportedBundle = await evalJs(`({
      timings: window.__theoDelivery.timings(),
      sendTimings: window.__theoDelivery.sendTimings(),
      traces: window.__theoDelivery.traces(),
      traceView: window.__theoDelivery.traceView()
    })`);
    assert.equal(exportedBundle.traces.length, 7);
    const serialized = JSON.stringify({ exportedBundle, report });
    for (const secret of [...dataset.secrets, ...promptSecrets, ...cmdSecrets, 'cmd-stale-prev-turn']) {
      assert.equal(serialized.includes(secret), false, 'trace/report leaked private identifier');
    }

    assert.deepEqual(leakedExternalUrls, [], `unexpected outbound network: ${leakedExternalUrls.length}`);
    assert.deepEqual(pageExceptions, [], `unexpected page exceptions: ${pageExceptions.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `unexpected console errors: ${consoleErrors.join('; ')}`);

    return report;
  } finally {
    detachMsg();
    await target.close().catch(() => {});
  }
}

test('First response, receipts and reconnects at 390px and 1440px', async (t) => {
  const dataset = buildFixtureDataset();
  const { srv, port } = await startLoopbackServer(APP_ROOT, {
    getState: () => dataset.snap,
    getThread: (id) => dataset.threads[id] || null
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  let gateBrowser = null;

  try {
    gateBrowser = await openGateBrowserSession({
      label: 'theo-first-response-delay-ui',
      rootDir: OWN_ROOT
    });
    const summaries = [];
    for (const vp of [
      { name: 'phone-390x844', width: 390, height: 844, scale: 2, mobile: true },
      { name: 'desktop-1440x860', width: 1440, height: 860, scale: 1, mobile: false }
    ]) {
      await t.test(`${vp.name}: in-place receipts, separate paint/text timing, ordering guards, focus/scroll & commentary within 150ms`, async () => {
        const rep = await runViewportSuite(gateBrowser.cdp, baseUrl, dataset, vp);
        summaries.push(rep);
      });
    }
    t.diagnostic(JSON.stringify({ toleranceMs: TOLERANCE_MS, customAppRoot: APP_ROOT !== OWN_ROOT, viewports: summaries }));
  } finally {
    if (gateBrowser) await gateBrowser.close().catch(() => {});
    await closeHttpServer(srv).catch(() => {});
  }
});
