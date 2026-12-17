'use strict';

// THEO universal session manager, Wave 1 Burst Lab (phone app side): a repeatable synthetic baseline.
//
// node scripts/verify_session_burst.cjs
// node scripts/verify_session_burst.cjs --bursts 1,5,10,20 --repeats 2 --slow-ms 2500 --viewport both --json out.json
//
// The real app runs in a headless browser, from this checkout, against no PC. For bursts of 1, 5, 10 and 20
// conversations it opens each conversation, types a prompt, taps Send and goes straight to the next one, while the
// answers of the earlier sends are still out (one provider answers slowly). The taps are the app's own: the composer,
// its Send button, the session rows.
//
// Nothing is sent anywhere. A headless page hands every command to the app's own quarantine door
// (js/transport.js dispatchRemoteCommand: `S.isHeadlessBrowser`), where this script's stand-in answers after a set
// delay. The page is seeded from localStorage, the only server is this script's file server on 127.0.0.1, every
// other request and every socket to another host is refused and counted, and the run fails on any.
//
// Measured in the page, on its own monotonic clock (performance.now), per send:
//   handler    the tap's synchronous work (the time the page cannot take another tap)
//   message    tap -> the prompt is in the transcript
//   painted    tap -> the frame after that (an upper bound on the paint, in whole frames)
//   composer   tap -> the box is empty and enabled again
//   door       tap -> the command reaches the transport door (where it would leave the device)
//   switch     tapping a session row -> that session is the open one
// Asserted: one send per conversation, to that conversation, with that conversation's prompt and provider; every
// prompt still shown in its own conversation after all answers; nothing requested outside this script's server.
// Reported, not asserted: the timings against the plan's targets (this is the baseline they are tested against).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const gate = require('./_gate_browser.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const BURSTS = String(arg('bursts', '1,5,10,20')).split(',').map(Number).filter((n) => n > 0 && n <= 40);
const REPEATS = Math.max(1, Number(arg('repeats', 2)));
const SLOW_MS = Math.max(50, Number(arg('slow-ms', 2500)));
const FAST_MS = Math.max(1, Number(arg('fast-ms', 30)));
const VIEWPORT = String(arg('viewport', 'both'));
const JSON_OUT = arg('json', '');
const SLOW_PROVIDER = 'antigravity';
const DEVICE_ID = 'host-burst-lab';
// The plan's targets for the phone app.
const PAINT_TARGET_MS = 50;

const VIEWPORTS = {
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
  phone: { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
function percentile(values, p) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.min(v.length - 1, Math.ceil((p / 100) * v.length) - 1)];
}
const dist = (values) => {
  const v = values.filter((x) => Number.isFinite(x));
  return { n: v.length, p50: round(percentile(v, 50)), p95: round(percentile(v, 95)), max: round(v.length ? Math.max(...v) : NaN) };
};

// The app's files from this checkout, and nothing else. A request the page should never make is counted.
function startFileServer() {
  const seen = { files: 0, api: [], store: 0 };
  const srv = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/store') {
        seen.store += 1;
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: true, found: false, docs: {} }));
        return;
      }
      if (u.pathname.startsWith('/api/')) {
        if (seen.api.length < 50) seen.api.push(u.pathname);
        res.writeHead(u.pathname === '/api/ping' ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(u.pathname === '/api/ping' ? { ok: true, service: 'theo-burst-lab', authRequired: false } : { ok: false, error: 'No PC in the burst lab' }));
        return;
      }
      let rel = decodeURIComponent(u.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const filePath = path.resolve(REPO_ROOT, `.${rel}`);
      if (req.method !== 'GET' || !filePath.startsWith(REPO_ROOT + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      seen.files += 1;
      res.writeHead(200, { 'Content-Type': gate.MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });
  return new Promise((resolve, reject) => {
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, seen }));
  });
}

// N conversations on one PC, three in four on the fast provider and one in four on the slow one (the second,
// sixth, ...), as in the Hub lab. A burst of one is the idle case.
function buildSeed(burst) {
  const nowMs = Date.now();
  const sid = (i) => `burst-${String(i + 1).padStart(2, '0')}-${randomUUID().slice(0, 8)}`;
  const rows = Array.from({ length: burst }, (_, i) => {
    const provider = i % 4 === 1 ? SLOW_PROVIDER : 'claude';
    return {
      id: sid(i),
      title: `Burst conversation ${i + 1}`,
      provider,
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'idle',
      folder: 'theo',
      branch: 'main',
      model: provider === 'claude' ? 'Claude Opus 5.5' : 'Gemini 4 Carbon (High)',
      usedTokens: 48000,
      limitTokens: 1000000,
      open: true,
      updatedAt: Math.floor(nowMs / 1000) - 60 * (i + 1),
      lastWorkedAt: nowMs - 60000 * (i + 1),
      at: nowMs - 60000 * (i + 1),
      deviceId: DEVICE_ID,
      deviceName: 'Burst Lab PC'
    };
  });
  const threads = {};
  for (const r of rows) {
    threads[r.id] = {
      id: r.id,
      provider: r.provider,
      title: r.title,
      model: r.model,
      status: 'completed',
      messages: [
        { id: `${r.id}-u`, role: 'user', text: `Earlier question in ${r.title}`, createdAt: new Date(r.lastWorkedAt - 5000).toISOString(), toolCalls: [] },
        { id: `${r.id}-a`, role: 'assistant', text: `Earlier answer in ${r.title}.`, createdAt: new Date(r.lastWorkedAt).toISOString(), toolCalls: [] }
      ]
    };
  }
  const state = {
    generatedAt: nowMs,
    device: { id: DEVICE_ID, name: 'Burst Lab PC', role: 'host', online: true },
    devices: [{ id: DEVICE_ID, name: 'Burst Lab PC', online: true, local: true, sessionCount: rows.length, lastSeen: nowMs }],
    providers: {
      antigravity: { signedIn: true, email: 'owner@example.com', active: true, accounts: [{ id: 'antigravity:default', email: 'owner@example.com', active: true }] },
      claude: { signedIn: true, email: 'owner@example.com', active: true, accounts: [{ id: 'claude:default', email: 'owner@example.com', active: true }] }
    },
    groups: [],
    workspaces: [],
    approvals: [],
    rows
  };
  return { state, threads, rows };
}

// Runs in the page before the app's own scripts: the headless mark (so every command goes to the quarantine door),
// a refusal for any socket to another host, and the seed.
function bootScript(seed, viewportName) {
  const prefs = {
    activeTab: 'chat',
    composerMode: 'reply',
    selectedThreadId: seed.rows[0].id,
    lastReplyThreadId: seed.rows[0].id,
    openEditorTabs: seed.rows.map((r) => r.id),
    selectedDeviceFilter: 'all',
    smartFoldGroups: false,
    sound: false,
    desktopWorkbenchBootV92: true,
    theme: viewportName === 'phone' ? 'dark' : 'light',
    themeUserSet: true
  };
  return `
    window.__THEO_HEADLESS_TEST = true;
    window.__burstBlocked = [];
    (() => {
      const local = (u) => { try { const h = new URL(u, location.href).hostname; return h === '127.0.0.1' || h === 'localhost'; } catch { return false; } };
      const NativeWs = window.WebSocket;
      window.WebSocket = function BurstLabWebSocket(url, protocols) {
        if (!local(url)) { window.__burstBlocked.push('ws'); throw new DOMException('burst lab: socket refused', 'SecurityError'); }
        return new NativeWs(url, protocols);
      };
      window.WebSocket.prototype = NativeWs.prototype;
      for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) window.WebSocket[k] = NativeWs[k];
      const NativeEs = window.EventSource;
      if (NativeEs) window.EventSource = function BurstLabEventSource(url, init) {
        if (!local(url)) { window.__burstBlocked.push('sse'); throw new DOMException('burst lab: stream refused', 'SecurityError'); }
        return new NativeEs(url, init);
      };
      if (navigator.sendBeacon) navigator.sendBeacon = () => { window.__burstBlocked.push('beacon'); return false; };
    })();
    if (window === window.top && location.pathname !== '/manifest.json') {
      try {
        if (!localStorage.getItem('theo_remote_cache_v3')) {
          localStorage.setItem('theo_remote_prefs_v1', ${JSON.stringify(JSON.stringify(prefs))});
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: ${JSON.stringify(seed.state)}, snapshot: ${JSON.stringify(seed.state)}, threads: ${JSON.stringify(seed.threads)}, updatedAt: Date.now() }));
        }
      } catch {}
    }
  `;
}

// The page side of the lab: the PC's stand-in at the quarantine door, and one measured send.
const PAGE_LAB = `(() => {
  const lab = window.__burst = { cmds: [], longTasks: [], cfg: null };
  const raf = () => new Promise((r) => requestAnimationFrame(() => r(performance.now())));
  const until = async (fn, ms) => {
    const end = performance.now() + ms;
    for (;;) {
      if (fn()) return true;
      if (performance.now() > end) return false;
      await new Promise((r) => setTimeout(r, 4));
    }
  };
  lab.until = until;
  lab.selected = () => String(window.__theoTestWs?.getPrefs?.()?.selectedThreadId || JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '');
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) lab.longTasks.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] });
  } catch {}
  lab.install = (cfg) => {
    lab.cfg = cfg;
    window.__THEO_TEST_QUARANTINE_RES = (cmd) => {
      const prompt = String(cmd.prompt || '');
      const rec = {
        type: String(cmd.type || ''), sub: String(cmd.subAction || ''), id: String(cmd.id || ''), threadId: String(cmd.threadId || ''),
        provider: String(cmd.provider || ''), target: String(cmd.targetDeviceId || ''), newSession: Boolean(cmd.newSession), steer: Boolean(cmd.steer),
        ordinal: cmd.type === 'send' ? Number((prompt.match(/synthetic burst prompt #(\\d+)/) || [])[1] || 0) : 0,
        marked: cmd.type === 'send' ? prompt.includes(cfg.marker) : false,
        at: performance.now(), replyAt: null
      };
      lab.cmds.push(rec);
      if (rec.type !== 'send') return { ok: true, mode: 'quarantined' };
      const delay = rec.provider === cfg.slowProvider ? cfg.slowMs : cfg.fastMs;
      return new Promise((resolve) => setTimeout(() => {
        rec.replyAt = performance.now();
        resolve({ ok: true, mode: 'edge_ws', out: { ok: true, provider: rec.provider, id: rec.threadId, threadId: rec.threadId, deviceId: cfg.deviceId, streaming: true, executionMode: 'direct' } });
      }, delay));
    };
    return true;
  };
  const rowOf = (sid) => document.querySelector('.ide-tree-row[data-ide-open-session="' + sid + '"]') ||
    document.querySelector('.session-card[data-session-id="' + sid + '"]') ||
    document.querySelector('[data-session-id="' + sid + '"], [data-open-tab-id="' + sid + '"], [data-tab-id="' + sid + '"]');
  const bubbles = () => Array.from(document.querySelectorAll('#chat-stream .turn-bubble.user'));
  lab.open = async (sid) => {
    if (lab.selected() === sid && document.getElementById('composer-input')?.getClientRects().length) return { ok: true, ms: 0, how: 'already' };
    const el = rowOf(sid);
    const t0 = performance.now();
    if (el) el.click();
    else if (window.__theoTestWs?.applyNotificationNav) window.__theoTestWs.applyNotificationNav({ threadId: sid, tab: 'chat' });
    const ok = await until(() => lab.selected() === sid && Boolean(document.getElementById('composer-input')?.getClientRects().length), 4000);
    return { ok, ms: performance.now() - t0, how: el ? 'row' : 'nav' };
  };
  lab.send = async (sid, ordinal) => {
    const opened = await lab.open(sid);
    if (!opened.ok) return { sid, ordinal, error: 'session did not open', selected: lab.selected() };
    const text = lab.cfg.marker + ' synthetic burst prompt #' + ordinal;
    const inp = document.getElementById('composer-input');
    const btn = document.getElementById('composer-send-btn');
    inp.focus();
    inp.value = text;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    await raf();
    const stream = document.getElementById('chat-stream');
    const has = () => bubbles().some((b) => (b.textContent || '').includes(text));
    const free = () => inp.value === '' && !inp.disabled;
    const doorCount = lab.cmds.length;
    let tDom = null, tComposer = null, tDoor = null;
    const mo = new MutationObserver(() => { if (tDom === null && has()) tDom = performance.now(); });
    mo.observe(stream, { childList: true, subtree: true, characterData: true });
    const frames = [];
    let stop = false;
    const tick = () => {
      const t = performance.now();
      if (tDom === null && has()) tDom = t;
      if (tComposer === null && free()) tComposer = t;
      frames.push({ t, dom: tDom !== null });
      if (!stop) requestAnimationFrame(tick);
    };
    const t0 = performance.now();
    btn.click();
    const tHandler = performance.now();
    if (tDom === null && has()) tDom = tHandler;
    if (tComposer === null && free()) tComposer = tHandler;
    requestAnimationFrame(tick);
    const sendAt = () => lab.cmds.slice(doorCount).find((c) => c.type === 'send');
    await until(() => {
      if (tDom === null && has()) tDom = performance.now();
      if (tComposer === null && free()) tComposer = performance.now();
      if (tDoor === null && sendAt()) tDoor = sendAt().at;
      const firstDom = frames.findIndex((f) => f.dom);
      return tDom !== null && tComposer !== null && tDoor !== null && firstDom >= 0 && frames.length > firstDom + 1;
    }, 5000);
    stop = true;
    mo.disconnect();
    const firstDom = frames.findIndex((f) => f.dom);
    const painted = firstDom >= 0 && frames[firstDom + 1] ? frames[firstDom + 1].t : null;
    const span = (t) => (t === null ? null : t - t0);
    return {
      sid, ordinal, switchMs: opened.ms, how: opened.how,
      handlerMs: tHandler - t0, messageMs: span(tDom), paintedMs: span(painted), composerMs: span(tComposer), doorMs: span(tDoor),
      stillSelected: lab.selected() === sid
    };
  };
  // After every answer is in: each conversation shows its own prompt once, and no other conversation's.
  lab.revisit = async (sid, ordinal) => {
    const opened = await lab.open(sid);
    const own = lab.cfg.marker + ' synthetic burst prompt #' + ordinal;
    await until(() => bubbles().some((b) => (b.textContent || '').includes(own)), 1500);
    const shown = bubbles().map((b) => b.textContent || '').filter((t) => t.includes(lab.cfg.marker))
      .map((t) => Number((t.match(/synthetic burst prompt #(\\d+)/) || [])[1] || 0));
    return {
      sid, opened: opened.ok,
      own: shown.filter((n) => n === ordinal).length,
      foreign: shown.filter((n) => n !== ordinal).length,
      failed: Boolean(document.querySelector('#chat-stream .turn-send-failed, #chat-stream [data-delivery-state="failed"]')),
      boxText: (document.getElementById('composer-input')?.value || '').length
    };
  };
  return true;
})()`;

async function runBurst(cdp, baseUrl, burst, viewportName) {
  const seed = buildSeed(burst);
  const marker = `BURSTLAB-${randomUUID()}`;
  const page = await gate.openIsolatedPageTarget(cdp);
  const { sessionId } = page;
  const outside = [];
  const pageErrors = [];
  const off = cdp.onMessage((ev) => {
    if (ev.sessionId !== sessionId) return;
    if (ev.method === 'Fetch.requestPaused') {
      const url = String(ev.params?.request?.url || '');
      const ok = url.startsWith(`${baseUrl}/`) || url === baseUrl || /^(data|blob|about):/.test(url);
      if (!ok) {
        let host = 'unknown';
        try {
          host = new URL(url).host;
        } catch {}
        if (outside.length < 50) outside.push(host);
      }
      cdp.send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', ok ? { requestId: ev.params.requestId } : { requestId: ev.params.requestId, errorReason: 'BlockedByClient' }, sessionId).catch(() => {});
    } else if (ev.method === 'Network.webSocketCreated') {
      const url = String(ev.params?.url || '');
      if (!/^wss?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url) && outside.length < 50) outside.push('ws');
    } else if (ev.method === 'Runtime.exceptionThrown') {
      const d = ev.params?.exceptionDetails;
      if (pageErrors.length < 20) pageErrors.push(String(d?.exception?.description || d?.text || 'exception').split('\n')[0].slice(0, 160));
    }
  });
  const evalJs = async (expression, timeoutMs = 30000) => {
    const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId, timeoutMs);
    if (res.exceptionDetails) throw new Error(`Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    return res.result?.value;
  };
  try {
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', VIEWPORTS[viewportName], sessionId);
    if (VIEWPORTS[viewportName].mobile) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: bootScript(seed, viewportName) }, sessionId);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    const deadline = Date.now() + 15000;
    let booted = false;
    while (Date.now() < deadline && !booted) {
      booted = await evalJs(`Boolean(window.__theoTestWs && document.getElementById('composer-input') && document.getElementById('chat-stream'))`).catch(() => false);
      if (!booted) await sleep(100);
    }
    assert.ok(booted, `the app booted (${viewportName}, burst ${burst})`);
    assert.equal(await evalJs(PAGE_LAB), true);
    await evalJs(`window.__burst.install(${JSON.stringify({ marker, slowProvider: SLOW_PROVIDER, slowMs: SLOW_MS, fastMs: FAST_MS, deviceId: DEVICE_ID })})`);
    await sleep(400); // the first render settles before the first tap is timed

    const sends = [];
    const burstStart = Date.now();
    for (let i = 0; i < seed.rows.length; i++) {
      sends.push(await evalJs(`window.__burst.send(${JSON.stringify(seed.rows[i].id)}, ${i + 1})`));
    }
    const burstMs = Date.now() - burstStart;
    // Every answer comes in (the slow provider's last one included), then each conversation is looked at again.
    const allAnswered = `window.__burst.cmds.filter((c) => c.type === 'send').length >= ${seed.rows.length} && window.__burst.cmds.filter((c) => c.type === 'send').every((c) => c.replyAt !== null)`;
    const answerDeadline = Date.now() + SLOW_MS + 8000;
    while (Date.now() < answerDeadline && !(await evalJs(allAnswered))) await sleep(100);
    await sleep(250);
    const revisits = [];
    for (let i = 0; i < seed.rows.length; i++) {
      revisits.push(await evalJs(`window.__burst.revisit(${JSON.stringify(seed.rows[i].id)}, ${i + 1})`));
    }
    const page$ = await evalJs(`({ cmds: window.__burst.cmds, longTasks: window.__burst.longTasks, blocked: window.__burstBlocked, outbox: (JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]') || []).length })`);
    return { burst, viewport: viewportName, seed, marker, sends, revisits, burstMs, outside, pageErrors, ...page$ };
  } finally {
    off();
    await page.close();
  }
}

function judge(run) {
  const label = `${run.viewport} burst ${run.burst}`;
  const rows = run.seed.rows;
  const sendCmds = run.cmds.filter((c) => c.type === 'send');
  const failures = run.sends.filter((s) => s.error);
  assert.deepEqual(failures, [], `${label}: every conversation opened and took its prompt`);
  assert.equal(sendCmds.length, rows.length, `${label}: one send per conversation reached the door (${sendCmds.length} of ${rows.length})`);
  assert.equal(new Set(sendCmds.map((c) => c.id)).size, sendCmds.length, `${label}: every send has its own command id`);
  let wrongThread = 0;
  let wrongProvider = 0;
  for (let i = 0; i < rows.length; i++) {
    const mine = sendCmds.filter((c) => c.ordinal === i + 1);
    assert.equal(mine.length, 1, `${label}: prompt ${i + 1} was sent once (${mine.length})`);
    if (mine[0].threadId !== rows[i].id) wrongThread += 1;
    if (mine[0].provider !== rows[i].provider) wrongProvider += 1;
    assert.ok(mine[0].marked && /^cmd-[\w.-]{1,120}$/.test(mine[0].id) && !mine[0].newSession && !mine[0].steer, `${label}: prompt ${i + 1} is a plain reply with a stable command id`);
  }
  assert.equal(wrongThread, 0, `${label}: every prompt went to the conversation it was typed in`);
  assert.equal(wrongProvider, 0, `${label}: every prompt named its conversation's provider`);
  assert.ok(sendCmds.every((c) => c.replyAt !== null), `${label}: every send was answered`);
  for (const s of run.sends) {
    assert.ok(Number.isFinite(s.messageMs) && Number.isFinite(s.composerMs) && Number.isFinite(s.doorMs), `${label}: prompt ${s.ordinal} was shown, the box was freed and the command reached the door (${JSON.stringify(s)})`);
  }
  for (const r of run.revisits) {
    assert.deepEqual([r.opened, r.own, r.foreign, r.boxText], [true, 1, 0, 0], `${label}: after all answers a conversation shows its own prompt once, no other's, and an empty box (${JSON.stringify(r)})`);
  }
  assert.equal(run.outbox, 0, `${label}: nothing was left in the offline outbox`);
  assert.deepEqual(run.outside, [], `${label}: nothing was requested outside the lab's own server`);
  assert.deepEqual(run.blocked, [], `${label}: no socket, stream or beacon was attempted`);
  assert.deepEqual(run.pageErrors, [], `${label}: the page threw nothing`);
  const others = {};
  for (const c of run.cmds) if (c.type !== 'send') others[c.sub || c.type] = (others[c.sub || c.type] || 0) + 1;
  return {
    viewport: run.viewport, burst: run.burst, slowProvider: SLOW_PROVIDER, slowMs: SLOW_MS, fastMs: FAST_MS,
    slowSends: sendCmds.filter((c) => c.provider === SLOW_PROVIDER).length,
    // The answers still out when the last prompt of the burst was sent.
    answersOutAtLastSend: sendCmds.filter((c) => c.replyAt > sendCmds[sendCmds.length - 1].at).length - 1,
    handlerMs: run.sends.map((s) => s.handlerMs), messageMs: run.sends.map((s) => s.messageMs), paintedMs: run.sends.map((s) => s.paintedMs),
    composerMs: run.sends.map((s) => s.composerMs), doorMs: run.sends.map((s) => s.doorMs), switchMs: run.sends.filter((s) => s.how !== 'already').map((s) => s.switchMs),
    burstMs: run.burstMs, longTasks: run.longTasks, otherCommands: others
  };
}

function pool(cells) {
  const first = cells[0];
  const all = (key) => cells.flatMap((c) => c[key]);
  const others = {};
  for (const c of cells) for (const [k, v] of Object.entries(c.otherCommands)) others[k] = (others[k] || 0) + v;
  const painted = dist(all('paintedMs'));
  return {
    viewport: first.viewport, burst: first.burst, repeats: cells.length, sends: all('messageMs').length,
    slowProvider: first.slowProvider, slowMs: first.slowMs, slowSends: cells.reduce((n, c) => n + c.slowSends, 0),
    answersOutAtLastSend: Math.max(...cells.map((c) => c.answersOutAtLastSend)),
    handlerMs: dist(all('handlerMs')), messageMs: dist(all('messageMs')), paintedMs: painted, composerMs: dist(all('composerMs')),
    doorMs: dist(all('doorMs')), switchMs: dist(all('switchMs')),
    burstMs: round(percentile(cells.map((c) => c.burstMs), 50)),
    longTasks: { count: all('longTasks').length, maxMs: all('longTasks').length ? Math.max(...all('longTasks')) : 0 },
    otherCommandsPerSend: Object.fromEntries(Object.entries(others).map(([k, v]) => [k, round(v / all('messageMs').length)])),
    meetsPaintTarget: painted.p95 !== null && painted.p95 < PAINT_TARGET_MS
  };
}

const pad = (v, n) => String(v === null || v === undefined ? '-' : v).padStart(n);
function printTable(rows) {
  console.log('');
  console.log('view    burst sends out | handler ms  | message ms  | painted ms (<=) | composer ms | door ms     | switch ms   | long tasks');
  console.log('                        |  p50   p95  |  p50   p95  |  p50   p95  max |  p50   p95  |  p50   p95  |  p50   p95  | n   max ms');
  for (const r of rows) {
    console.log([
      r.viewport.padEnd(7), pad(r.burst, 5), pad(r.sends, 6), pad(r.answersOutAtLastSend, 4), ' |',
      pad(r.handlerMs.p50, 5), pad(r.handlerMs.p95, 6), '  |', pad(r.messageMs.p50, 5), pad(r.messageMs.p95, 6), '  |',
      pad(r.paintedMs.p50, 5), pad(r.paintedMs.p95, 6), pad(r.paintedMs.max, 6), ' |', pad(r.composerMs.p50, 5), pad(r.composerMs.p95, 6), '  |',
      pad(r.doorMs.p50, 5), pad(r.doorMs.p95, 6), '  |', pad(r.switchMs.p50, 5), pad(r.switchMs.p95, 6), '  |', pad(r.longTasks.count, 3), pad(r.longTasks.maxMs, 7)
    ].join(''));
  }
  console.log('');
}

(async () => {
  const t0 = Date.now();
  const names = VIEWPORT === 'both' ? ['desktop', 'phone'] : [VIEWPORT].filter((v) => VIEWPORTS[v]);
  assert.ok(names.length, '--viewport is desktop, phone or both');
  const { srv, port, seen } = await startFileServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  let browser = null;
  const rows = [];
  let build = '';
  try {
    build = String((fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8').match(/\d+\.\d+\.\d+/) || [''])[0]);
  } catch {}
  try {
    browser = await gate.openGateBrowserSession({ label: 'theo-session-burst', rootDir: REPO_ROOT, userDataPrefix: 'theo-burst-edge-' });
    for (const viewportName of names) {
      for (const burst of BURSTS) {
        const cells = [];
        for (let i = 0; i < REPEATS; i++) cells.push(judge(await runBurst(browser.cdp, baseUrl, burst, viewportName)));
        rows.push(pool(cells));
        const last = rows[rows.length - 1];
        console.log(`  ok ${viewportName} burst ${burst} x${REPEATS}: ${last.sends} sends, painted p95 <= ${last.paintedMs.p95} ms, composer p95 ${last.composerMs.p95} ms, ${last.answersOutAtLastSend} answers out at the last send`);
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    await gate.closeHttpServer(srv);
  }
  // The page reads nothing from a PC: only the file server's own files were asked for.
  assert.equal(seen.store, 0, 'the page never asked the store');
  assert.deepEqual(seen.api.filter((p) => p !== '/api/ping'), [], 'the page never asked a PC for anything');
  printTable(rows);

  const findings = [];
  const misses = rows.filter((r) => !r.meetsPaintTarget).map((r) => `${r.viewport}/${r.burst}`);
  findings.push(`tap to message painted p95 under ${PAINT_TARGET_MS} ms (upper bound, whole frames): ${rows.length - misses.length} of ${rows.length} cells${misses.length ? ` (missed: ${misses.join(', ')})` : ''}`);
  const top = Math.max(...BURSTS);
  for (const name of names) {
    const idle = rows.find((r) => r.viewport === name && r.burst === Math.min(...BURSTS));
    const loaded = rows.find((r) => r.viewport === name && r.burst === top);
    if (idle && loaded && idle !== loaded) {
      findings.push(`${name}: tap handler p95 ${idle.handlerMs.p95} ms at burst ${idle.burst} vs ${loaded.handlerMs.p95} ms at burst ${top}; painted p95 ${idle.paintedMs.p95} vs ${loaded.paintedMs.p95} ms; session switch p95 ${loaded.switchMs.p95} ms at burst ${top}`);
    }
  }
  console.log('Findings (baseline, not asserted):');
  for (const f of findings) console.log(`  - ${f}`);
  const report = {
    kind: 'theo-session-burst-baseline', version: 1, side: 'pwa', synthetic: true, build,
    params: { bursts: BURSTS, repeats: REPEATS, slowMs: SLOW_MS, fastMs: FAST_MS, viewports: names, paintTargetMs: PAINT_TARGET_MS },
    rows, findings, filesServed: seen.files, durationMs: Date.now() - t0
  };
  const text = JSON.stringify(report, null, 1);
  assert.ok(!/BURSTLAB-|synthetic burst prompt|owner@example\.com/.test(text), 'the report names no prompt and no account');
  if (JSON_OUT) {
    fs.writeFileSync(path.resolve(JSON_OUT), text);
    console.log(`Report written: ${path.resolve(JSON_OUT)}`);
  }
  console.log(`PASS session burst (phone app${build ? ` ${build}` : ''}): ${rows.reduce((n, r) => n + r.sends, 0)} quarantined sends across bursts ${BURSTS.join('/')} on ${names.join(' and ')}, one send per conversation, bound to its own conversation, nothing left the page (${Math.round((Date.now() - t0) / 100) / 10} s)`);
})().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
