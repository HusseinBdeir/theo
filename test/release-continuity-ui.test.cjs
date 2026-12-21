'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { openGateBrowserSession, openIsolatedPageTarget } = require('../scripts/_gate_browser.cjs');

function loadTransportHelpers() {
  const window = {
    location: { protocol: 'https:', hostname: 'theo.example', search: '', hash: '' },
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };
  const document = {
    hidden: false,
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const S = {
    esc: (s) =>
      String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    STORAGE_KEYS: { PREFS: 'p', CACHE: 'c', OUTBOX: 'o', DEVID: 'd' },
    prefs: {},
    appState: { rows: [] },
    threadsCache: {},
    workspacesDetailCache: {},
    claudeModeState: {},
    loadJson: (_k, d) => d,
    saveJson() {},
    keepsProviderRecord: () => true,
    rankByFreq: (arr) => arr,
    compareRowsPinnedFirst: (a, b) => Number(b.at || 0) - Number(a.at || 0)
  };
  const regSrc = `
    const mods = [];
    window.__theoRegisterModule = (name, fn) => mods.push([name, fn]);
    window.__theoConsumeModules = () => mods;
  `;
  const ctx = vm.createContext({
    window,
    location: window.location,
    document,
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URL,
    URLSearchParams,
    Map,
    Set,
    WeakMap,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    Error,
    Promise,
    JSON,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    queueMicrotask,
    console
  });
  vm.runInContext(regSrc, ctx);
  const transportSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'transport.js'), 'utf8');
  vm.runInContext(transportSrc, ctx, { filename: 'transport.js' });
  for (const [, init] of window.__theoConsumeModules()) init(S);
  return S;
}

test('Release continuity transport contract: normalization, sanitization and out-of-order rules', () => {
  const S = loadTransportHelpers();
  assert.equal(S.normalizeReleaseContinuity(undefined), undefined);
  assert.equal(S.normalizeReleaseContinuity(null), null);

  // Malformed non-object becomes unknown so corrupt evidence never stays silent or leaves running claimed.
  const malformed = S.normalizeReleaseContinuity('bad-payload');
  assert.equal(malformed.state, 'unknown');
  assert.equal(malformed.known, false);
  assert.equal(malformed.terminal, false);

  // Private paths, links and CLI flags are stripped from reason, version and token.
  const tok = '20261221T111518Z-24b64504c91a';
  const norm = S.normalizeReleaseContinuity({
    token: tok,
    state: 'BLOCKED',
    observedAt: 1797938118000,
    nextAt: 0,
    reason: 'Failed in C:\\Users\\hbdei\\.theo\\isabi-ship-requests\\tok\\supervise.json via -u build/release_continuity.py --preflight-first --token=sec https://internal.example/run?k=9',
    version: 'v155.127.0'
  });
  assert.equal(norm.state, 'blocked');
  assert.equal(norm.known, true);
  assert.equal(norm.terminal, true);
  assert.equal(norm.noticeId, `${tok}:blocked`);
  assert.equal(norm.version, 'v155.127.0');
  assert.doesNotMatch(norm.reason, /hbdei|supervise\.json|release_continuity|--preflight|--token|internal\.example/);
  assert.match(norm.reason, /\[path removed\]/);
  assert.match(norm.reason, /\[arg removed\]/);
  assert.match(norm.reason, /\[link removed\]/);

  const badVer = S.normalizeReleaseContinuity({
    token: tok,
    state: 'verified',
    observedAt: 1797938118000,
    version: 'C:\\secret\\v1.json'
  });
  assert.equal(badVer.version, undefined);

  // Same token: terminal beats non-terminal even if an out-of-order packet carries a later timestamp.
  const verified = S.normalizeReleaseContinuity({
    token: tok,
    state: 'verified',
    observedAt: 2000,
    noticeId: `${tok}:verified`
  });
  const lateReleasing = S.normalizeReleaseContinuity({
    token: tok,
    state: 'releasing',
    observedAt: 2500
  });
  assert.equal(S.pickWinningReleaseContinuity(verified, lateReleasing).state, 'verified');

  // Same token non-terminal: older observedAt rejected.
  const newerStep = S.normalizeReleaseContinuity({ token: tok, state: 'verifying', observedAt: 3000 });
  const olderStep = S.normalizeReleaseContinuity({ token: tok, state: 'queued', observedAt: 2100 });
  assert.equal(S.pickWinningReleaseContinuity(newerStep, olderStep).state, 'verifying');

  // Newer token supersedes prior terminal token, while a delayed older token cannot overwrite it.
  const tok2 = '20261221T121518Z-99aabbccdde0';
  const nextReq = S.normalizeReleaseContinuity({ token: tok2, state: 'waiting', observedAt: 5000 });
  assert.equal(S.pickWinningReleaseContinuity(verified, nextReq).token, tok2);
  assert.equal(S.pickWinningReleaseContinuity(nextReq, verified).token, tok2);

  // Non-authoritative (relay/store/peer) snapshot omitting releaseContinuity keeps the persisted terminal notice.
  assert.equal(
    S.pickWinningReleaseContinuity(verified, undefined, { allowOmittedClear: false, isOutOfOrderSnap: true }).noticeId,
    `${tok}:verified`
  );
  // Authoritative live owning-host clear resets cleanly.
  assert.equal(
    S.pickWinningReleaseContinuity(verified, undefined, { allowOmittedClear: true, allowExplicitClear: true }),
    undefined
  );
});

function browserFixture() {
  window.failures = [];
  window.addEventListener('error', (e) => window.failures.push(e.error?.stack || e.message));
  window.addEventListener('unhandledrejection', (e) => window.failures.push(e.reason?.stack || String(e.reason)));
  localStorage.setItem(
    'theo_remote_prefs_v1',
    JSON.stringify({ activeTab: 'chat', selectedThreadId: 'thread-1', edgeAccessKey: 'fixture' })
  );
  window.__THEO_ALLOW_MOCK_WS = true;
  window.__THEO_MOCK_BRIDGE_TOKEN = 'fixture';

  const define = Object.defineProperties;
  Object.defineProperties = function (target, props) {
    if (target === window && props?.__theoRegisterModule) {
      Object.defineProperties = define;
      const register = props.__theoRegisterModule.value;
      props = {
        ...props,
        __theoRegisterModule: {
          ...props.__theoRegisterModule,
          value: (name, fn) =>
            register(name, name === 'views' ? (S) => { window.fixtureS = S; return fn(S); } : fn)
        }
      };
    }
    return define.call(Object, target, props);
  };

  const device = { id: 'theo-laptop', name: 'Work host', online: true };
  const baseNow = Date.now();
  const makeRow = (id, title, extra = {}) => ({
    id,
    provider: 'claude',
    title,
    group: 'isabi',
    folder: 'isabi',
    status: 'idle',
    open: true,
    deviceId: device.id,
    deviceName: device.name,
    at: baseNow - 60000,
    updatedAt: baseNow - 60000,
    ...extra
  });
  window.device = device;
  window.rows = [makeRow('thread-1', 'Trading December release'), makeRow('thread-2', 'Payroll audit')];
  window.threads = {
    'thread-1': {
      id: 'thread-1',
      provider: 'claude',
      title: 'Trading December release',
      folder: 'isabi',
      status: 'idle',
      updatedAt: baseNow - 60000,
      messages: [
        { id: 'u-1', role: 'user', text: 'Run preflight and ship Trading batch.', createdAt: new Date(baseNow - 120000).toISOString() },
        {
          id: 'a-1',
          role: 'assistant',
          text: 'Authorized release request recorded. You can close this session while supervision completes.',
          createdAt: new Date(baseNow - 60000).toISOString()
        }
      ]
    },
    'thread-2': {
      id: 'thread-2',
      provider: 'claude',
      title: 'Payroll audit',
      folder: 'isabi',
      status: 'idle',
      updatedAt: baseNow - 60000,
      messages: [{ id: 'u-2', role: 'user', text: 'Check shifts.', createdAt: new Date(baseNow - 60000).toISOString() }]
    }
  };
  window.sentFrames = [];
  window.snapClock = () => Date.now();
  const snapshot = (overrideRows, generatedAt = window.snapClock()) => ({
    device: { ...window.device },
    rows: overrideRows || window.rows,
    generatedAt
  });

  window.sockets = [];
  window.WebSocket = class extends EventTarget {
    constructor() {
      super();
      this.readyState = 1;
      window.activeSocket = this;
      window.sockets.push(this);
      window.pushState = (overrideRows, generatedAt, extra = {}) =>
        this.reply({ type: 'state', state: snapshot(overrideRows, generatedAt), ...extra });
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    reply(frame) {
      if (this.readyState !== 1) return;
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }));
    }
    send(raw) {
      const frame = JSON.parse(raw);
      window.sentFrames.push(frame);
      if (frame.type === 'auth') {
        this.reply({ type: 'auth_ok', device: { ...window.device }, state: snapshot() });
      } else if (frame.cmd?.type === 'getThread' || frame.type === 'get_thread') {
        const tid = frame.cmd?.id || frame.cmd?.threadId || frame.threadId || 'thread-1';
        this.reply({ type: 'rpc_res', reqId: frame.reqId, result: window.threads[tid] || null });
      }
    }
    close() {
      this.readyState = 3;
      this.dispatchEvent(new Event('close'));
    }
  };

  window.$q = (sel) => document.querySelector(sel);
  window.$all = (sel) => [...document.querySelectorAll(sel)];
}

async function openFixturePage(cdp, { phone, width, height, scale = 1 }) {
  const page = await openIsolatedPageTarget(cdp);
  const send = (method, params) => cdp.send(method, params, page.sessionId);
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(`${expression} -> ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    }
    return r.result.value;
  };
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${browserFixture})()` });
  await send('Emulation.setDeviceMetricsOverride', { width, height, mobile: phone, deviceScaleFactor: scale });
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.navigate', { url: pathToFileURL(path.resolve(__dirname, '../index.html')).href });
  for (let i = 0; i < 100 && !(await js('!!window.__theoTestWs')); i++) {
    await new Promise((r) => setTimeout(r, 40));
  }
  await js(`
    __theoTestWs.connectLocalWs('http://fixture.invalid');
    Object.assign(__theoTestWs.getThreadsCache(), window.threads);
  `);
  await new Promise((r) => setTimeout(r, 60));
  if (phone) {
    await js(`$q('[data-phone-go="sessions"]')?.click(); __theoTestWs.renderAll()`);
    await js(`$q('.session-card[data-session-id="thread-1"]')?.click(); __theoTestWs.renderAll()`);
  } else {
    await js(`__theoTestWs.renderAll()`);
    await js(`$q('.ide-tree-row[data-ide-open-session="thread-1"]')?.click(); __theoTestWs.renderAll()`);
  }
  assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
  return { page, send, js };
}

async function assertNoHorizontalOverflow(js, selector) {
  const box = await js(`(() => {
    const el = $q(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      shown: el.offsetWidth > 0 && !el.hidden,
      wide: el.scrollWidth - el.clientWidth,
      left: r.left,
      right: r.right,
      vw: innerWidth,
      page: document.documentElement.scrollWidth - innerWidth
    };
  })()`);
  assert.ok(
    box && box.shown && box.wide <= 1 && box.left >= -1 && box.right <= box.vw + 1 && box.page <= 1,
    `${selector} overflow: ${JSON.stringify(box)}`
  );
}

async function runSurfaceSuite(cdp, phone) {
  const view = await openFixturePage(
    cdp,
    phone ? { phone: true, width: 390, height: 844 } : { phone: false, width: 1366, height: 768 }
  );
  const { js, send } = view;
  const text = (sel) => js(`$q(${JSON.stringify(sel)})?.innerText || ''`);
  const sidebarText = async (id) => {
    if (phone) {
      await js(`$q('[data-phone-go="sessions"]').click(); __theoTestWs.renderAll()`);
      const t = await text(`.session-card[data-session-id="${id}"]`);
      const hasWorkingDot = await js(`!!$q('.session-card[data-session-id="${id}"] .sess-status-dot.working')`);
      await js(`$q('.session-card[data-session-id="${id}"]')?.click(); __theoTestWs.renderAll()`);
      return { text: t, hasWorkingDot };
    }
    const t = await text(`.ide-tree-row[data-ide-open-session="${id}"]`);
    const tip = await js(`$q('.ide-tree-row[data-ide-open-session="${id}"] [data-rc-pill]')?.getAttribute('aria-label') || ''`);
    const hasWorkingDot = await js(`!!$q('.ide-tree-row[data-ide-open-session="${id}"] .ide-dot.working')`);
    return { text: `${t}\n${tip}`, hasWorkingDot };
  };

  try {
    // 1. Older Hub compatibility: omitted field and null render zero continuity elements and keep prior turns intact.
    for (const val of ['undefined', 'null']) {
      await js(`
        if (${val} === undefined) delete window.rows[0].releaseContinuity;
        else window.rows[0].releaseContinuity = null;
        window.pushState();
      `);
      assert.equal(await js(`$all('[data-rc-pill], .rc-notice').length`), 0, `older Hub (${val})`);
      assert.ok(await js(`!$q('#chat-release-continuity') || $q('#chat-release-continuity').hidden`), `strip hidden (${val})`);
    }
    assert.match(await text('#chat-stream'), /Authorized release request recorded/);

    // 2. All 9 contract states render in original thread and sidebar with last verified time and next action.
    const states = [
      ['waiting', 'Waiting', /Host will recheck availability/],
      ['checking', 'Checking', /Preflight checks in progress/],
      ['retry', 'Retry scheduled', /Automatic retry in 4m/],
      ['queued', 'Queued', /Queued in release line/],
      ['releasing', 'Releasing', /Deploying and syncing release/],
      ['verifying', 'Verifying', /Verifying live deployment/],
      ['verified', 'Verified', /Release complete/],
      ['blocked', 'Blocked', /Review the existing request before retrying/],
      ['cancelled', 'Cancelled', /Cancelled/]
    ];
    let stepSeq = 0;
    for (const [state, label, nextRe] of states) {
      stepSeq += 1;
      const tok = `20261221T11${String(10 + stepSeq).padStart(2, '0')}18Z-${String(stepSeq).padStart(12, '0')}`;
      const isTerm = ['verified', 'blocked', 'cancelled'].includes(state);
      await js(`
        window.rows[0].status = 'idle';
        window.rows[0].releaseContinuity = {
          token: ${JSON.stringify(tok)},
          state: ${JSON.stringify(state)},
          observedAt: Date.now() - 12000,
          nextAt: ${state === 'retry' ? 'Date.now() + 240000' : 'Date.now() + 60000'},
          reason: ${JSON.stringify('Supervisor step ' + state)},
          ${isTerm ? `noticeId: ${JSON.stringify(tok + ':' + state)},` : ''}
          ${state === 'verified' ? `version: 'v155.127.0'` : ''}
        };
        window.pushState();
      `);
      const notice = await text('#chat-release-continuity');
      assert.ok(notice.includes(label), `thread label ${state}: ${notice}`);
      assert.match(notice, /Last verified \d+s ago/);
      assert.match(notice, nextRe);
      if (state === 'verified') assert.ok(notice.includes('v155.127.0'));
      assert.match(await text('#chat-stream'), /Authorized release request recorded/, 'prior messages preserved');
      await assertNoHorizontalOverflow(js, '#chat-release-continuity');

      const side = await sidebarText('thread-1');
      assert.ok(side.text.includes(label), `sidebar label ${state}: ${side.text}`);
      assert.match(side.text, /Last verified/);
      assert.match(side.text, nextRe);
      assert.equal(side.hasWorkingDot, false);
    }

    // 3. Stale >120s fallback WITHIN timer (no incoming snapshot) displaces "running" in thread and sidebar.
    const staleTok = '20261221T113500Z-aaaa11112222';
    await js(`
      window.rows[0].status = 'working';
      window.rows[0].dot = 'running';
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(staleTok)},
        state: 'checking',
        observedAt: Date.now() - 119450,
        nextAt: Date.now() - 5000,
        reason: 'Preflight desktop suite'
      };
      window.pushState();
    `);
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'checking');
    for (let i = 0; i < 45 && (await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`)) !== 'stale'; i++) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'stale');
    const staleNotice = await text('#chat-release-continuity');
    assert.match(staleNotice, /Stale · Checking/);
    assert.match(staleNotice, /No supervisor update for 2m[\s\S]*Live status paused/);
    assert.doesNotMatch(staleNotice, /running/i);
    assert.match(staleNotice, /Last verified 2m ago/);
    assert.match(staleNotice, /Host check overdue/);
    const staleSide = await sidebarText('thread-1');
    assert.match(staleSide.text, /Stale · Checking/);
    assert.doesNotMatch(staleSide.text, /running/i);
    assert.equal(staleSide.hasWorkingDot, false, 'stale evidence must displace working dot');

    // 4. Unknown state & clock skew also displace "running" even after reconnect.
    const unkTok = '20261221T114000Z-bbbb33334444';
    await js(`
      window.rows[0].status = 'working';
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(unkTok)},
        state: 'future_unrecognized_stage',
        observedAt: Date.now(),
        reason: 'Future supervisor phase'
      };
      window.activeSocket.close();
      __theoTestWs.connectLocalWs('http://fixture.invalid');
      __theoTestWs.renderAll();
    `);
    for (let i = 0; i < 30 && (await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`)) !== 'unknown'; i++) {
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.match(await text('#chat-release-continuity'), /Status unknown[\s\S]*Live status paused/);
    assert.doesNotMatch(await text('#chat-release-continuity'), /running/i);
    const unkSide = await sidebarText('thread-1');
    assert.match(unkSide.text, /Status unknown/);
    assert.doesNotMatch(unkSide.text, /running/i);
    assert.equal(unkSide.hasWorkingDot, false);

    // 5. Out-of-order updates and persistent terminal notice while idle and across reconnects (zero duplicates, zero model turns).
    const termTok = '20261221T114500Z-cccc55556666';
    await js(`
      window.rows[0].status = 'idle';
      window.rows[0].open = false;
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(termTok)},
        state: 'releasing',
        observedAt: Date.now() - 20000,
        nextAt: Date.now() + 40000,
        reason: 'Deploying Worker'
      };
      window.pushState(undefined, Date.now());
    `);
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'releasing');

    // Out-of-order older non-terminal frame for the same token must not regress releasing -> waiting.
    await js(`
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(termTok)},
        state: 'waiting',
        observedAt: Date.now() - 50000,
        reason: 'Waiting for browser slot'
      };
      window.pushState(undefined, Date.now() - 30000);
    `);
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'releasing');

    // Terminal completion arrives with noticeId = token + ':verified'.
    await js(`
      window.rows[0].status = 'idle';
      window.rows[0].open = false;
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(termTok)},
        state: 'verified',
        observedAt: Date.now() - 180000,
        nextAt: 0,
        reason: 'Live parity verified once',
        noticeId: ${JSON.stringify(termTok + ':verified')},
        version: 'v155.128.0'
      };
      window.pushState(undefined, Date.now());
    `);
    // Even with observedAt > 120s ago (180s) and tab closed/idle, terminal notice never turns stale and stays visible.
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'verified');
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcNoticeId`), `${termTok}:verified`);

    // Out-of-order non-terminal packet for the same token after terminal is ignored.
    await js(`
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(termTok)},
        state: 'verifying',
        observedAt: Date.now(),
        reason: 'Late packet'
      };
      window.pushState(undefined, Date.now());
    `);
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'verified');

    // Reconnect (including a stale relay cached frame lacking releaseContinuity, then live reconnect) keeps ONE notice.
    await js(`
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(termTok)},
        state: 'verified',
        observedAt: Date.now() - 240000,
        reason: 'Live parity verified once',
        noticeId: ${JSON.stringify(termTok + ':verified')},
        version: 'v155.128.0'
      };
      window.activeSocket.close();
      __theoTestWs.connectLocalWs('http://fixture.invalid');
    `);
    for (let i = 0; i < 30 && !(await js('window.activeSocket?.readyState === 1')); i++) {
      await new Promise((r) => setTimeout(r, 30));
    }
    await js(`
      const cachedRow = { ...window.rows[0] };
      delete cachedRow.releaseContinuity;
      window.pushState([cachedRow, window.rows[1]], Date.now() - 300000, { cached: true });
      window.pushState();
      __theoTestWs.renderAll();
    `);
    assert.equal(await js(`$all('#chat-release-continuity .rc-notice').length`), 1, 'deduplicated single notice');
    assert.equal(await js(`$q('#chat-release-continuity .rc-notice')?.dataset.rcState`), 'verified');
    const idleTermSide = await sidebarText('thread-1');
    assert.match(idleTermSide.text, /Verified/);
    assert.doesNotMatch(idleTermSide.text, /Stale/);

    // 6. Offline behavior: non-terminal clearly reports offline last-known status and displaces running.
    const offTok = '20261221T115000Z-dddd77778888';
    await js(`
      window.rows[0].status = 'working';
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(offTok)},
        state: 'releasing',
        observedAt: Date.now() - 10000,
        nextAt: Date.now() + 50000,
        reason: 'Uploading bundle'
      };
      window.pushState();
    `);
    await send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await js(`__theoTestWs.renderAll()`);
    const offNotice = await text('#chat-release-continuity');
    assert.match(offNotice, /Offline · Releasing/);
    assert.match(offNotice, /Host is offline\. Showing last received release status\./);
    assert.match(offNotice, /Reconnect host/);
    const offSide = await sidebarText('thread-1');
    assert.match(offSide.text, /Offline · Releasing/);
    assert.equal(offSide.hasWorkingDot, false);
    await send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });

    // 7. Sanitization & narrow viewport (320px phone / 200% zoom 640x450 desktop): no XSS, paths, links or args, no overflow.
    const safeTok = '20261221T115500Z-eeee99990000';
    await js(`
      window.rows[0].status = 'idle';
      window.rows[0].releaseContinuity = {
        token: ${JSON.stringify(safeTok)},
        state: 'blocked',
        observedAt: Date.now() - 15000,
        reason: '<img src=x onerror=failures.push(1)> Gate failed in C:\\\\Users\\\\hbdei\\\\bhfirms\\\\isabi\\\\build\\\\release_batch.py --preflight-first https://secret.example/log?token=abc123',
        noticeId: ${JSON.stringify(safeTok + ':blocked')}
      };
      window.pushState();
    `);
    assert.equal(await js(`$all('#chat-release-continuity img, #chat-release-continuity a').length`), 0);
    const safeText = await text('#chat-release-continuity');
    assert.doesNotMatch(safeText, /hbdei|release_batch\.py|--preflight-first|secret\.example|abc123/);
    assert.match(safeText, /\[path removed\]/);
    assert.match(safeText, /\[arg removed\]/);
    assert.match(safeText, /\[link removed\]/);

    if (phone) {
      await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 2, mobile: true });
    } else {
      await send('Emulation.setDeviceMetricsOverride', { width: 640, height: 450, deviceScaleFactor: 2, mobile: false });
    }
    await js(`__theoTestWs.renderAll(); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await assertNoHorizontalOverflow(js, '#chat-release-continuity');
    const fit = await js(`(() => {
      const s = $q('#chat-release-continuity').getBoundingClientRect();
      const c = $q('#composer-input').getBoundingClientRect();
      return { noticeH: s.height, limit: innerHeight * 0.34, top: s.top, compH: c.height, compBottom: c.bottom, vh: innerHeight };
    })()`);
    assert.ok(
      fit.noticeH <= fit.limit + 1 && fit.top >= 0 && fit.compH > 0 && fit.compBottom <= fit.vh + 1,
      `narrow layout fit: ${JSON.stringify(fit)}`
    );

    // Zero model turns or prompt dispatches were ever sent.
    const modelSends = await js(
      `window.sentFrames.filter(f => /send|prompt|steer|dispatch/i.test(String(f.type || f.cmd?.type || ''))).length`
    );
    assert.equal(modelSends, 0, 'zero model turns started');
    assert.deepEqual(await js('window.failures'), []);
    assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
  } finally {
    await view.page.close();
  }
}

test('Release continuity UI across desktop and phone viewports', async (t) => {
  const browser = await openGateBrowserSession({
    label: 'theo-release-continuity-ui'
  });
  try {
    await t.test('desktop: thread notice, tree sidebar, >120s timer, reconnect, offline and 200% zoom', async () => {
      await runSurfaceSuite(browser.cdp, false);
    });
    await t.test('phone: thread notice, Sessions card, >120s timer, reconnect, offline and 320px narrow screen', async () => {
      await runSurfaceSuite(browser.cdp, true);
    });
  } finally {
    await browser.close();
  }
});
