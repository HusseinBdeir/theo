'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const {
  openGateBrowserSession,
  openIsolatedPageTarget,
  closeHttpServer
} = require('../scripts/_gate_browser.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startLocalPwaServer(rootDir) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/ping') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, service: 'theo-multi-account-test', authRequired: false }));
          return;
        }
        if (u.pathname === '/api/state') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, state: srv.mockStatePayload || {} }));
          return;
        }
        if (u.pathname === '/api/thread') {
          const id = String(u.searchParams.get('id') || '').trim();
          const thread = (srv.mockThreads && srv.mockThreads[id]) || {
            id,
            provider: 'claude',
            title: id,
            status: 'idle',
            messages: []
          };
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, thread }));
          return;
        }
        if (u.pathname === '/store' && req.method === 'POST') {
          req.resume();
          req.on('end', () => {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, found: false, docs: {} }));
          });
          return;
        }
        const rel = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '');
        const fullPath = path.resolve(rootDir, rel);
        if (!fullPath.startsWith(rootDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        res.end(fs.readFileSync(fullPath));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String(err && err.message ? err.message : err));
      }
    });
    srv.listen(0, '127.0.0.1', () => {
      resolve({
        srv,
        baseUrl: `http://127.0.0.1:${srv.address().port}`
      });
    });
    srv.on('error', reject);
  });
}

// Synthetic account IDs (7-row fixture: 2 Antigravity, 3 Claude Code, 2 Codex; zero real secrets).
const AGY_DEFAULT = 'antigravity:agy-alpha@synthetic.test';
const AGY_STANDBY = 'antigravity:agy-beta@synthetic.test#folder2';
const CLAUDE_DEFAULT = 'claude:claude-alpha@synthetic.test';
const CLAUDE_STANDBY_A = 'claude:claude-beta@synthetic.test#home-b';
const CLAUDE_STANDBY_STALE = 'claude:claude-gamma@synthetic.test#home-c';
const CODEX_DEFAULT = 'codex:shared-dev@synthetic.test#a932ffe9';
const CODEX_STANDBY = 'codex:shared-dev@synthetic.test#b431ae7b';

function buildSevenRowFixtureState(nowMs) {
  const reset5hIso = new Date(nowMs + 2 * 3600_000).toISOString();
  const reset7dIso = new Date(nowMs + 4 * 86400_000).toISOString();
  const expiredIso = new Date(nowMs - 90_000).toISOString();

  const accounts = {
    antigravity: [
      {
        id: AGY_DEFAULT,
        provider: 'antigravity',
        active: true,
        available: true,
        runningCount: 1,
        startsInOwnFolder: true,
        quotaUpdatedAt: nowMs - 45_000,
        usageStale: false,
        nickname: 'Alpha',
        account: { email: 'agy-alpha@synthetic.test', planName: 'Google AI Ultra', nickname: 'Alpha' },
        usage: {
          at: nowMs - 45_000,
          limits: [
            { key: 'g4c', label: 'Gemini 4 Carbon', pct: 42, known: true, resetTime: reset5hIso },
            { key: '3p-c', label: 'Claude Opus 5.5 (3P)', pct: 84, known: true, resetTime: reset5hIso, thirdParty: true }
          ]
        }
      },
      {
        id: AGY_STANDBY,
        provider: 'antigravity',
        active: false,
        available: true,
        runningCount: 2,
        startsInOwnFolder: true,
        quotaUpdatedAt: nowMs - 60_000,
        usageStale: false,
        nickname: 'Beta',
        poolEligibility: {
          gemini: { eligible: true },
          '3p': { eligible: false, reason: '3P disabled on tier' }
        },
        account: { email: 'agy-beta@synthetic.test', planName: 'Google AI Pro', nickname: 'Beta' },
        usage: {
          at: nowMs - 60_000,
          limits: [
            { key: 'g4c', label: 'Gemini 4 Carbon', pct: 18, known: true, resetTime: reset5hIso },
            { key: '3p-c', label: 'Claude Sonnet (3P)', pct: 100, known: true, resetTime: reset5hIso, thirdParty: true }
          ]
        }
      }
    ],
    claude: [
      {
        id: CLAUDE_DEFAULT,
        provider: 'claude',
        active: true,
        available: true,
        // Default login with 0 running chats: UI must show Default and NEVER infer Running.
        runningCount: 0,
        startsInOwnFolder: true,
        quotaUpdatedAt: nowMs - 30_000,
        usageStale: false,
        nickname: 'Primary',
        account: { email: 'claude-alpha@synthetic.test', planName: 'Claude Max 20x', nickname: 'Primary' },
        usage: {
          at: nowMs - 30_000,
          limits: [
            { key: 'five_hour', label: 'Session (5hr)', pct: 94, known: true, resetTime: reset5hIso },
            { key: 'seven_day', label: 'Weekly (7 day)', pct: 76, known: true, resetTime: reset7dIso },
            { key: 'seven_day_opus', label: 'Weekly Opus', pct: 100, known: true, resetTime: reset7dIso }
          ]
        }
      },
      {
        id: CLAUDE_STANDBY_A,
        provider: 'claude',
        active: false,
        available: true,
        runningCount: 2,
        startsInOwnFolder: true,
        quotaUpdatedAt: nowMs - 50_000,
        usageStale: false,
        nickname: 'Research',
        account: { email: 'claude-beta@synthetic.test', planName: 'Claude Max 5x', nickname: 'Research' },
        usage: {
          at: nowMs - 50_000,
          limits: [
            { key: 'five_hour', label: 'Session (5hr)', pct: 24, known: true, resetTime: reset5hIso },
            { key: 'seven_day', label: 'Weekly (7 day)', pct: 31, known: true, resetTime: reset7dIso },
            // Expired reset window -> independent "Window idle" state
            { key: 'seven_day_opus', label: 'Weekly Opus', pct: 64, known: true, resetTime: expiredIso, resetAtMs: nowMs - 90_000 },
            // Unknown pool -> independent "Unknown" state
            { key: 'seven_day_fable', label: 'Weekly Fable', pct: null, known: false }
          ]
        }
      },
      {
        id: CLAUDE_STANDBY_STALE,
        provider: 'claude',
        active: false,
        available: true,
        runningCount: 1,
        startsInOwnFolder: true,
        quotaUpdatedAt: nowMs - 360_000,
        usageStale: true,
        nickname: 'Archive',
        account: { email: 'claude-gamma@synthetic.test', planName: 'Claude Pro', nickname: 'Archive' },
        usage: {
          at: nowMs - 360_000,
          limits: [
            { key: 'five_hour', label: 'Session (5hr)', pct: 12, known: true, resetTime: reset5hIso },
            { key: 'seven_day', label: 'Weekly (7 day)', pct: 15, known: true, resetTime: reset7dIso }
          ]
        }
      }
    ],
    codex: [
      {
        id: CODEX_DEFAULT,
        provider: 'codex',
        active: true,
        available: true,
        runningCount: 1,
        quotaUpdatedAt: nowMs - 40_000,
        usageStale: false,
        account: { email: 'shared-dev@synthetic.test', planName: 'ChatGPT Plus' },
        usage: {
          at: nowMs - 40_000,
          limits: [
            { key: 'five_hour', label: 'Session (5hr)', pct: 35, known: true, resetTime: reset5hIso },
            { key: 'seven_day', label: 'Weekly (7 day)', pct: 28, known: true, resetTime: reset7dIso }
          ]
        }
      },
      {
        id: CODEX_STANDBY,
        provider: 'codex',
        active: false,
        available: true,
        runningCount: 3,
        quotaUpdatedAt: nowMs - 35_000,
        usageStale: false,
        workspaceName: 'Studio',
        account: { email: 'shared-dev@synthetic.test', planName: 'ChatGPT Business', workspaceName: 'Studio' },
        usage: {
          at: nowMs - 35_000,
          limits: [
            { key: 'five_hour', label: 'Session (5hr)', pct: 14, known: true, resetTime: reset5hIso },
            { key: 'seven_day', label: 'Weekly (7 day)', pct: 19, known: true, resetTime: reset7dIso }
          ]
        }
      }
    ]
  };

  return {
    hostId: 'host-alpha',
    hostName: 'Alpha Workstation',
    deviceId: 'host-alpha',
    deviceName: 'Alpha Workstation',
    updatedAt: nowMs,
    openFeatures: ['codex_provider', 'codex_new_session', 'codex_account_signin', 'session_account_pill', 'start_on_chosen_account'],
    device: {
      id: 'host-alpha',
      name: 'Alpha Workstation',
      online: true,
      capabilities: ['antigravity', 'claude', 'codex']
    },
    devices: [
      {
        id: 'host-alpha',
        name: 'Alpha Workstation',
        online: true,
        capabilities: ['antigravity', 'claude', 'codex'],
        openFeatures: ['codex_provider', 'codex_new_session', 'codex_account_signin', 'session_account_pill', 'start_on_chosen_account']
      }
    ],
    claudeOrchestrationMode: 'manual',
    providers: {
      antigravity: {
        activeAccount: { email: 'agy-alpha@synthetic.test', planName: 'Google AI Ultra' },
        accounts: accounts.antigravity,
        usage: accounts.antigravity[0].usage
      },
      claude: {
        activeAccount: { email: 'claude-alpha@synthetic.test', planName: 'Claude Max 20x' },
        accounts: accounts.claude,
        usage: accounts.claude[0].usage
      },
      codex: {
        activeAccount: { email: 'shared-dev@synthetic.test', planName: 'ChatGPT Plus' },
        accounts: accounts.codex,
        usage: accounts.codex[0].usage
      }
    },
    rows: [
      {
        id: 'sess-agy-bound',
        provider: 'antigravity',
        title: 'Pinned Gemini Beta Work',
        group: 'theo',
        folder: 'theo',
        status: 'working',
        model: 'Gemini 4 Carbon (High)',
        accountId: AGY_STANDBY,
        accountMark: { label: 'Beta', title: `Running on ${AGY_STANDBY}` },
        deviceId: 'host-alpha',
        deviceName: 'Alpha Workstation',
        updatedAt: nowMs - 10_000
      },
      {
        id: 'sess-claude-bound',
        provider: 'claude',
        title: 'Pinned Claude Research Work',
        group: 'theo',
        folder: 'theo',
        status: 'working',
        model: 'Claude Opus 5.5',
        accountId: CLAUDE_STANDBY_A,
        accountMark: { label: 'Research', title: `Running on ${CLAUDE_STANDBY_A}` },
        deviceId: 'host-alpha',
        deviceName: 'Alpha Workstation',
        updatedAt: nowMs - 8_000
      },
      {
        id: 'sess-codex-bound',
        provider: 'codex',
        title: 'Pinned Codex Studio Work',
        group: 'theo',
        folder: 'theo',
        status: 'working',
        model: 'GPT-6.3-Astra',
        accountId: CODEX_STANDBY,
        accountMark: { label: 'Studio', title: `Running on ${CODEX_STANDBY}` },
        deviceId: 'host-alpha',
        deviceName: 'Alpha Workstation',
        updatedAt: nowMs - 6_000
      }
    ]
  };
}

test('Multi-Account Wave 2 E: 7-row visibility, Default vs simultaneous Running N, per-pool freshness/eligibility, device context, and pinned/unpinned starts', async () => {
  const { srv, baseUrl } = await startLocalPwaServer(REPO_ROOT);
  const browser = await openGateBrowserSession({
    label: 'theo-wave2-e-ui',
    rootDir: REPO_ROOT,
    skipBrowserSlot: true
  });
  const page = await openIsolatedPageTarget(browser.cdp);
  const { cdp } = browser;
  const { sessionId } = page;

  const evalJs = async (expression) => {
    const res = await cdp.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true
      },
      sessionId
    );
    if (res && res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        JSON.stringify(res.exceptionDetails);
      throw new Error(`Page evaluation error: ${desc}`);
    }
    return res?.result?.value;
  };

  const waitCond = async (expr, label, timeoutMs = 8000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await evalJs(expr)) return true;
      await sleep(40);
    }
    throw new Error(`Timed out waiting for: ${label}`);
  };

  const bootViewport = async ({ width, height, mobile, state, prefs = {}, threads = {} }) => {
    srv.mockStatePayload = state;
    srv.mockThreads = threads;
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(mobile) }, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 2, mobile: Boolean(mobile) },
      sessionId
    );
    await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
    await sleep(160);
    const mergedPrefs = {
      theme: 'dark',
      themeUserSet: true,
      desktopWorkbenchBootV92: true,
      hideThirdPartyQuota: false,
      accountSortByHeadroom: false,
      claudeOrchestrationMode: 'manual',
      accountOrder: [
        AGY_DEFAULT,
        AGY_STANDBY,
        CLAUDE_DEFAULT,
        CLAUDE_STANDBY_A,
        CLAUDE_STANDBY_STALE,
        CODEX_DEFAULT,
        CODEX_STANDBY
      ],
      selectedThreadId: 'sess-claude-bound',
      openEditorTabs: ['sess-claude-bound'],
      activeTab: mobile ? 'pulse' : 'chat',
      ...prefs
    };
    await evalJs(`((snap, p, th) => {
      window.__MFG_HEADLESS_TEST = true;
      sessionStorage.clear();
      localStorage.clear();
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: th, updatedAt: Date.now() }));
      return true;
    })(${JSON.stringify(state)}, ${JSON.stringify(mergedPrefs)}, ${JSON.stringify(threads)})`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
    await waitCond(
      `Boolean(window.__theoTestWs && typeof window.__theoTestWs.getState === 'function')`,
      '__theoTestWs ready'
    );
    await evalJs(`(() => {
      window.__MFG_HEADLESS_TEST = true;
      window.__capturedCmds = [];
      window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
        window.__capturedCmds.push(JSON.parse(JSON.stringify(cmd)));
        return { ok: true, mode: 'quarantined', threadId: cmd.threadId || 'new-synth-thread' };
      };
      return true;
    })()`);
  };

  try {
    const nowMs = Date.now();
    const baseState = buildSevenRowFixtureState(nowMs);
    const seededThreads = {
      'sess-agy-bound': {
        id: 'sess-agy-bound',
        provider: 'antigravity',
        title: 'Pinned Gemini Beta Work',
        accountId: AGY_STANDBY,
        status: 'working',
        model: 'Gemini 4 Carbon (High)',
        messages: [{ id: 'm1', role: 'user', text: 'Audit Gemini folder isolation.', status: 'DONE', toolCalls: [] }]
      },
      'sess-claude-bound': {
        id: 'sess-claude-bound',
        provider: 'claude',
        title: 'Pinned Claude Research Work',
        accountId: CLAUDE_STANDBY_A,
        status: 'working',
        model: 'Claude Opus 5.5',
        messages: [{ id: 'm2', role: 'user', text: 'Audit Claude pin continuity.', status: 'DONE', toolCalls: [] }]
      },
      'sess-codex-bound': {
        id: 'sess-codex-bound',
        provider: 'codex',
        title: 'Pinned Codex Studio Work',
        accountId: CODEX_STANDBY,
        status: 'working',
        model: 'GPT-6.3-Astra',
        messages: [{ id: 'm3', role: 'user', text: 'Audit Codex opaque workspace binding.', status: 'DONE', toolCalls: [] }]
      }
    };

    // =========================================================================
    // 1. Desktop 1440x900: 7-row collapsed & expanded visibility, Default vs simultaneous Running N, layout stability
    // =========================================================================
    await bootViewport({
      width: 1440,
      height: 900,
      mobile: false,
      state: baseState,
      prefs: { sideAcctExpanded: {}, quotaCardCollapsed: {
        [AGY_DEFAULT]: true,
        [AGY_STANDBY]: true,
        [CLAUDE_DEFAULT]: true,
        [CLAUDE_STANDBY_A]: true,
        [CLAUDE_STANDBY_STALE]: true,
        [CODEX_DEFAULT]: true,
        [CODEX_STANDBY]: true
      } },
      threads: seededThreads
    });
    await waitCond(
      `document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 7`,
      '7 desktop sidebar account rows rendered'
    );

    const desktopCollapsed = await evalJs(`(() => {
      const cards = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card'));
      const side = document.getElementById('ide-explorer-sidebar');
      const sr = side.getBoundingClientRect();
      return {
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        sideOverflow: cards.some((c) => c.querySelector('.ide-acct-row').getBoundingClientRect().right > sr.right + 1),
        planClipped: cards.some((c) => {
          const p = c.querySelector('.ide-acct-plan');
          return Boolean(p && p.scrollWidth > p.clientWidth + 1);
        }),
        sessionPills: Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-row')).map((r) => ({
          id: r.getAttribute('data-ide-thread') || r.querySelector('[data-sess-ctx-menu]')?.getAttribute('data-sess-ctx-menu') || '',
          pill: r.querySelector('.acct-pill')?.textContent.trim() || ''
        })).filter((x) => x.id),
        rows: cards.map((c) => ({
          id: c.dataset.quotaCardId,
          prov: c.dataset.accountProv,
          collapsed: c.classList.contains('collapsed'),
          plan: c.querySelector('.ide-acct-plan')?.textContent.trim() || '',
          identity: c.querySelector('.ide-acct-role-text')?.textContent.trim() || '',
          identityWidth: Math.round(c.querySelector('.ide-acct-role')?.getBoundingClientRect().width || 0),
          hasDefault: Boolean(c.querySelector('[data-acct-badge="default"]')),
          runningText: c.querySelector('[data-acct-badge="running"]')?.textContent.trim() || '',
          eligText: c.querySelector('[data-acct-badge="eligibility"]')?.textContent.trim() || '',
          poolBadges: Array.from(c.querySelectorAll('[data-pool-summary]')).map((b) => b.textContent.trim()),
          worst: c.querySelector('.ide-acct-worst')?.textContent.trim() || ''
        }))
      };
    })()`);

    assert.equal(desktopCollapsed.docOverflowX, false, 'Zero horizontal page overflow at 1440x900');
    assert.equal(desktopCollapsed.sideOverflow, false, 'Zero sidebar row overflow at 1440x900');
    assert.equal(desktopCollapsed.planClipped, false, 'Plan labels unclipped at 1440x900');
    assert.equal(desktopCollapsed.rows.length, 7, 'All 7 connected rows visible on desktop sidebar');
    assert.ok(desktopCollapsed.rows.every((r) => r.collapsed), 'All 7 rows start collapsed');
    assert.ok(
      desktopCollapsed.rows.every((r) => r.identity.length > 0 && r.identityWidth > 0),
      `Every collapsed row must display a visible identity: ${JSON.stringify(desktopCollapsed.rows)}`
    );

    // Same-email Codex accounts must have distinct visible identities even when collapsed.
    const codexRows = desktopCollapsed.rows.filter((r) => r.prov === 'codex');
    assert.equal(codexRows.length, 2);
    assert.notEqual(
      `${codexRows[0].plan}|${codexRows[0].identity}`,
      `${codexRows[1].plan}|${codexRows[1].identity}`,
      `Same-email Codex identities must be distinguishable when collapsed: ${JSON.stringify(codexRows)}`
    );

    // Default vs Running N strict separation, including two simultaneous running per provider!
    const byId = Object.fromEntries(desktopCollapsed.rows.map((r) => [r.id, r]));
    assert.equal(byId[AGY_DEFAULT].hasDefault, true);
    assert.equal(byId[AGY_DEFAULT].runningText, 'Running 1');
    assert.equal(byId[AGY_STANDBY].hasDefault, false);
    assert.equal(byId[AGY_STANDBY].runningText, 'Running 2');
    assert.equal(byId[AGY_STANDBY].eligText, 'Gemini only');
    assert.ok(byId[AGY_STANDBY].poolBadges.includes('3P Ineligible'));

    // CRITICAL: CLAUDE_DEFAULT is active: true with runningCount: 0 -> Default MUST be true, Running MUST be empty!
    assert.equal(byId[CLAUDE_DEFAULT].hasDefault, true);
    assert.equal(byId[CLAUDE_DEFAULT].runningText, '', 'Must NEVER infer Running from active/Default when runningCount === 0');
    assert.equal(byId[CLAUDE_STANDBY_A].hasDefault, false);
    assert.equal(byId[CLAUDE_STANDBY_A].runningText, 'Running 2');
    assert.ok(byId[CLAUDE_STANDBY_A].poolBadges.includes('Opus Idle'), `Expected Opus Idle on ${JSON.stringify(byId[CLAUDE_STANDBY_A])}`);
    assert.ok(byId[CLAUDE_STANDBY_A].poolBadges.includes('Fable ?'), `Expected Fable ? on ${JSON.stringify(byId[CLAUDE_STANDBY_A])}`);
    assert.equal(byId[CLAUDE_STANDBY_STALE].hasDefault, false);
    assert.equal(byId[CLAUDE_STANDBY_STALE].runningText, 'Running 1');
    assert.equal(byId[CLAUDE_STANDBY_STALE].worst, 'Stale');

    assert.equal(byId[CODEX_DEFAULT].hasDefault, true);
    assert.equal(byId[CODEX_DEFAULT].runningText, 'Running 1');
    assert.equal(byId[CODEX_STANDBY].hasDefault, false);
    assert.equal(byId[CODEX_STANDBY].runningText, 'Running 3');

    // Bound session pills rendered for all 3 providers (Gemini, Claude, Codex)
    assert.deepEqual(
      desktopCollapsed.sessionPills.sort((a, b) => a.id.localeCompare(b.id)),
      [
        { id: 'sess-agy-bound', pill: 'Beta' },
        { id: 'sess-claude-bound', pill: 'Research' },
        { id: 'sess-codex-bound', pill: 'Studio' }
      ]
    );

    assert.ok(codexRows.every(row => !row.identity.includes('#')), 'Workspace names replace opaque suffixes');
    const groups = await evalJs(`(() => {
      const side = document.getElementById('ide-sidebar-accounts');
      const codex = side.querySelector('[data-acct-group="codex"]');
      const summary = [...side.querySelectorAll('[data-quota-card-id="${CODEX_STANDBY}"] .acct-window')].map(w => w.textContent.trim());
      codex.click();
      const folded = [codex.getAttribute('aria-expanded'), side.querySelectorAll('.acct-entry').length, !!side.querySelector('[data-account-prov="codex"]')];
      codex.click();
      return { summary, folded, restored: side.querySelectorAll('.acct-entry').length };
    })()`);
    assert.deepEqual(groups, {summary: ['5h 14%', '7d 19%'], folded: ['false', 5, false], restored: 7});

    // Narrow 240px sidebar + hover stability (0px layout shift) + expanded independent pool chips
    const hoverAndExpandCheck = await evalJs(`(async () => {
      const side = document.getElementById('ide-sidebar-accounts');
      const open = (id) => {
        side.querySelector('[data-side-acct-toggle="' + id + '"]').click();
        const selected = side.querySelector('.is-expanded');
        if (selected?.dataset.quotaCardId !== id || side.querySelectorAll('.acct-preview:popover-open').length !== 1 || Array.from(side.querySelectorAll('.acct-entry')).filter(c => c.offsetWidth).length !== 7)
          throw new Error('Expected one floating preview over the intact list');
        return selected;
      };
      const back = () => side.querySelector('.is-expanded [data-side-acct-toggle]').click();
      const staleCard = open(${JSON.stringify(CLAUDE_STANDBY_STALE)});
      const staleBarCount = staleCard.querySelectorAll('.ide-qfill').length;
      const staleLabels = (staleCard.querySelector('.acct-preview').innerText.match(/Stale/g) || []).length;
      const refresh = staleCard.querySelector('[data-refresh-usage]');
      refresh.click();
      side.querySelector('[data-refresh-usage]').click();
      await new Promise((r) => setTimeout(r, 100));
      const refreshes = window.__capturedCmds.filter(c => c.action === 'accountRefresh');
      side.querySelector('.is-expanded button').dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
      const restored = document.activeElement?.dataset.sideAcctToggle;
      const claudeCard = open(${JSON.stringify(CLAUDE_STANDBY_A)});
      const claudePools = Array.from(claudeCard.querySelectorAll('[data-pool-status]')).map(el => el.dataset.poolStatus);
      back();
      const agyCard = open(${JSON.stringify(AGY_STANDBY)});
      const rowRect = agyCard.querySelector('.ide-acct-row').getBoundingClientRect();
      const qstackRect = agyCard.querySelector('.ide-qstack').getBoundingClientRect();

      const agyPools = Array.from(agyCard.querySelectorAll('[data-pool-status]')).map((el) => el.getAttribute('data-pool-status'));
      // Open Account Details modal too and verify all 7 identities render
      window.__theoTestWs.getState();
      document.querySelector('[data-acct-ctx-menu="${AGY_STANDBY}"]')?.click();
      document.querySelector('[data-acct-menu-act="details"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const modalCount = document.querySelectorAll('#acct-details-body [data-details-account-id]').length;
      const boundaryErrs = window.__theoTestWs.getBoundaryErrors();
      document.getElementById('acct-details-close')?.click();

      // Narrow 240px check
      document.documentElement.style.setProperty('--ide-sidebar-w', '240px');
      document.documentElement.classList.add('sidebar-narrow');
      await new Promise((r) => setTimeout(r, 40));
      const sideRect = document.getElementById('ide-explorer-sidebar').getBoundingClientRect();
      const narrowOverflow = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-row')).some(
        (r) => r.getBoundingClientRect().right > sideRect.right + 1
      );
      document.documentElement.style.removeProperty('--ide-sidebar-w');
      document.documentElement.classList.remove('sidebar-narrow');

      return {
        besideRow: qstackRect.left >= rowRect.right,
        agyPools,
        claudePools, staleBarCount, staleLabels, restored, refreshes,
        modalCount,
        boundaryErrs,
        narrowOverflow
      };
    })()`);

    assert.deepEqual(hoverAndExpandCheck.boundaryErrs, {}, 'Zero render boundary errors allowed');

    assert.ok(hoverAndExpandCheck.besideRow, 'Preview should be beside the hovered row');
    assert.deepEqual(hoverAndExpandCheck.agyPools, ['gemini:fresh', '3p:ineligible']);
    assert.deepEqual(hoverAndExpandCheck.claudePools, ['core:fresh', 'opus:reset', 'fable:unknown']);
    assert.equal(hoverAndExpandCheck.staleBarCount, 0, 'No live meters for stale readings');
    assert.equal(hoverAndExpandCheck.staleLabels, 1);
    assert.equal(hoverAndExpandCheck.restored, CLAUDE_STANDBY_STALE);
    assert.deepEqual(hoverAndExpandCheck.refreshes.map(c => [c.accountId, c.provider, c.targetDeviceId]),
      [[CLAUDE_STANDBY_STALE, 'claude', 'host-alpha']]);
    assert.equal(await evalJs(`document.querySelectorAll('.acct-preview').length`), 0, 'Actions menu dismisses preview');
    assert.equal(hoverAndExpandCheck.modalCount, 7, 'Account Details modal must list all 7 connected identities');
    assert.equal(hoverAndExpandCheck.narrowOverflow, false, 'Zero overflow in 240px narrow sidebar');

    // =========================================================================
    // 2. 5-minute usageStale freshness boundary, independent per-pool staleness, headroom sort, and single-row update isolation
    // =========================================================================
    const freshnessAndSortProbe = await evalJs(`(() => {
      const api = window.__theoTestWs.getModelRecommenderApi();
      const t0 = 1_800_000_000_000;
      const freshAtBoundary = api.isAccountUsageStale(
        { quotaUpdatedAt: t0 - 299_000, usageStale: false, usage: { at: t0 - 299_000, limits: [{ pct: 20 }] } },
        t0
      );
      const staleOver5Min = api.isAccountUsageStale(
        { quotaUpdatedAt: t0 - 301_000, usageStale: false, usage: { at: t0 - 301_000, limits: [{ pct: 20 }] } },
        t0
      );
      const staleHostFlag = api.isAccountUsageStale(
        { quotaUpdatedAt: t0 - 10_000, usageStale: true, usage: { at: t0 - 10_000, limits: [{ pct: 20 }] } },
        t0
      );
      // Independent per-pool staleness on Antigravity: Gemini fresh, 3P stale
      const perPoolInfo = api.inspectAccountUsageCard(
        {
          id: 'antigravity:split-pool@synthetic.test',
          active: false,
          available: true,
          runningCount: 0,
          quotaUpdatedAt: t0 - 20_000,
          usageStale: false,
          account: { email: 'split-pool@synthetic.test', planName: 'AI Ultra' },
          usage: {
            at: t0 - 20_000,
            limits: [
              { key: 'g4c', label: 'Gemini 4 Carbon', pct: 25, known: true, updatedAt: t0 - 20_000 },
              { key: '3p', label: 'Claude Opus (3P)', pct: 10, known: true, thirdParty: true, usageStale: true }
            ]
          }
        },
        'antigravity',
        { nowMs: t0 }
      );

      // Turn on By-headroom sort: stale CLAUDE_STANDBY_STALE (15% stale -> fake 85% headroom) must NOT outrank fresh CLAUDE_STANDBY_A (31% fresh -> 69% real headroom)!
      const prefs = api.getPrefs();
      document.activeElement?.blur();
      prefs.accountSortByHeadroom = true;
      window.__theoTestWs.renderAll();
      const claudeOrderedIds = (api.getOrderedPulseQuotaCards().ordered || [])
        .filter((x) => x.provKey === 'claude')
        .map((x) => x.acct.id);
      prefs.accountSortByHeadroom = false;
      window.__theoTestWs.renderAll();

      // Update only CLAUDE_STANDBY_STALE to fresh 22% and confirm sibling DOM text is untouched
      const st = window.__theoTestWs.getState();
      const beforeSiblingWorst = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${CLAUDE_STANDBY_A}"] .ide-acct-worst')?.textContent.trim();
      const target = st.providers.claude.accounts.find((a) => a.id === ${JSON.stringify(CLAUDE_STANDBY_STALE)});
      target.usageStale = false;
      target.quotaUpdatedAt = Date.now();
      target.usage.at = Date.now();
      target.usage.limits[0].pct = 22;
      target.usage.limits[1].pct = 22;
      window.__theoTestWs.renderSidebar();
      const updatedWorst = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${CLAUDE_STANDBY_STALE}"] .ide-acct-worst')?.textContent.trim();
      const afterSiblingWorst = document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${CLAUDE_STANDBY_A}"] .ide-acct-worst')?.textContent.trim();
      // Restore stale state for mobile Pulse verification
      target.usageStale = true;
      target.quotaUpdatedAt = Date.now() - 360_000;
      target.usage.at = Date.now() - 360_000;
      window.__theoTestWs.renderSidebar();

      return {
        freshAtBoundary,
        staleOver5Min,
        staleHostFlag,
        splitPools: perPoolInfo.pools.map((p) => ({ key: p.key, stale: p.stale, eligible: p.eligible, pct: p.usedPct })),
        claudeOrderedIds,
        beforeSiblingWorst,
        afterSiblingWorst,
        updatedWorst
      };
    })()`);

    assert.equal(freshnessAndSortProbe.freshAtBoundary, false, '4m59s reading must be fresh');
    assert.equal(freshnessAndSortProbe.staleOver5Min, true, '5m01s reading must be stale');
    assert.equal(freshnessAndSortProbe.staleHostFlag, true, 'Host usageStale: true must force stale even within 5m');
    assert.deepEqual(freshnessAndSortProbe.splitPools, [
      { key: 'gemini', stale: false, eligible: true, pct: 25 },
      { key: '3p', stale: true, eligible: true, pct: 10 }
    ]);
    assert.equal(
      freshnessAndSortProbe.claudeOrderedIds.indexOf(CLAUDE_STANDBY_A) <
        freshnessAndSortProbe.claudeOrderedIds.indexOf(CLAUDE_STANDBY_STALE),
      true,
      `Fresh 31% account must sort ahead of stale 15% account under headroom sort: ${JSON.stringify(freshnessAndSortProbe.claudeOrderedIds)}`
    );
    assert.equal(freshnessAndSortProbe.updatedWorst, '22%');
    assert.equal(freshnessAndSortProbe.afterSiblingWorst, freshnessAndSortProbe.beforeSiblingWorst);

    const checkOrderEditor = async (opener, root) => {
      const result = await evalJs(`(async () => {
        const ids = () => [...document.querySelectorAll('${root} [data-quota-card-id]')].map(c => c.dataset.quotaCardId);
        const before = ids();
        const dialog = document.querySelector('#account-order');
        const edit = () => {
          document.getElementById('${opener}').click();
          const up = selector => dialog.querySelector('[data-order-group="1"] ' + selector + ' [data-order-step="-1"]').click();
          up('[data-order-row="2"]');
          up('[data-order-row="1"]');
          up('.order-provider');
        };
        window.__capturedCmds.length = 0;
        edit();
        dialog.querySelector('[data-order-cancel]').click();
        const cancelled = ids();
        edit();
        const fits = dialog.scrollWidth <= dialog.clientWidth && dialog.getBoundingClientRect().width <= innerWidth;
        dialog.querySelector('[data-order-save]').click();
        await new Promise(r => setTimeout(r, 50));
        return {before, cancelled, saved: ids(), fits, commands: window.__capturedCmds.filter(c => c.action?.startsWith('account'))};
      })()`);
      assert.deepEqual(result.cancelled, result.before);
      assert.ok(result.fits);
      const expected = [CLAUDE_STANDBY_STALE, CLAUDE_DEFAULT, CLAUDE_STANDBY_A, AGY_DEFAULT, AGY_STANDBY, CODEX_DEFAULT, CODEX_STANDBY];
      assert.deepEqual(result.saved, expected);
      assert.deepEqual(result.commands.map(c => [c.action, c.targetDeviceId, c.orderedIds]), [['accountReorder', 'host-alpha', expected]]);
    };
    await checkOrderEditor('ide-acct-order-btn', '#ide-sidebar-accounts');

    // =========================================================================
    // 3. Mobile 390x844 Pulse: default 7-card view (3 expanded + 4 collapsed) AND all-7-collapsed view show identity, Default, Running N, eligibility, and per-pool summary; 0px overflow
    // =========================================================================
    await bootViewport({
      width: 390,
      height: 844,
      mobile: true,
      state: baseState,
      prefs: {
        activeTab: 'pulse'
      },
      threads: seededThreads
    });
    await waitCond(
      `document.querySelectorAll('#pulse-quota-grid .quota-card').length === 7`,
      '7 mobile Pulse quota cards rendered'
    );

    const mobilePulse = await evalJs(`(async () => {
      const initialCards = Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card'));
      const initialExpandedCount = initialCards.filter((c) => !c.classList.contains('collapsed')).length;
      // Collapse the 3 expanded default cards via live DOM clicks (re-querying after each re-render)
      let guard = 0;
      while (guard++ < 10) {
        const openBtn = document.querySelector('#pulse-quota-grid .quota-card:not(.collapsed) [data-quota-collapse]');
        if (!openBtn) break;
        openBtn.click();
      }
      await new Promise((r) => setTimeout(r, 40));
      const cards = Array.from(document.querySelectorAll('#pulse-quota-grid .quota-card'));
      return {
        initialExpandedCount,
        docOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        titleClipped: cards.some((c) => {
          const t = c.querySelector('.quota-title-name');
          return Boolean(t && t.scrollWidth > t.clientWidth + 1);
        }),
        cards: cards.map((c) => ({
          id: c.dataset.quotaCardId,
          collapsed: c.classList.contains('collapsed'),
          ident: c.querySelector('.quota-collapsed-ident')?.textContent.trim() || '',
          hasDefault: Boolean(c.querySelector('[data-acct-badge="default"]')),
          running: c.querySelector('[data-acct-badge="running"]')?.textContent.trim() || '',
          elig: c.querySelector('[data-acct-badge="eligibility"]')?.textContent.trim() || '',
          pools: Array.from(c.querySelectorAll('.quota-pool-mini')).map((p) => p.textContent.trim())
        }))
      };
    })()`);

    assert.equal(mobilePulse.initialExpandedCount, 0, 'Phone starts with the full account list');
    assert.equal(await evalJs(`(() => {
      const grid = document.getElementById('pulse-quota-grid');
      const card = grid.querySelector('[data-quota-card-id="${CLAUDE_STANDBY_STALE}"]');
      card.querySelector('[data-quota-collapse]').click();
      const detail = grid.querySelector('.phone-detail');
      const valid = detail && detail.querySelector('[data-refresh-usage]') && !detail.querySelector('.q-fill') &&
        grid.scrollWidth <= grid.clientWidth && Array.from(grid.children).filter(c => c.offsetWidth).length === 1;
      detail.querySelector('[data-quota-collapse]').click();
      return valid && Array.from(grid.querySelectorAll('.quota-card')).filter(c => c.offsetWidth).length === 7 &&
        grid.querySelectorAll('.acct-group').length === 3;
    })()`), true);
    assert.equal(mobilePulse.docOverflowX, false, 'Zero horizontal overflow on 390x844 mobile Pulse');
    assert.equal(mobilePulse.titleClipped, false, 'Provider titles unclipped on 390x844 mobile Pulse');
    assert.equal(mobilePulse.cards.length, 7);
    assert.ok(mobilePulse.cards.every((c) => c.collapsed && c.ident.length > 0 && c.pools.length > 0));
    const pulseById = Object.fromEntries(mobilePulse.cards.map((c) => [c.id, c]));
    assert.equal(pulseById[CLAUDE_DEFAULT].hasDefault, true);
    assert.equal(pulseById[CLAUDE_DEFAULT].running, '', 'Mobile Pulse must not show Running on Default with runningCount 0');
    assert.equal(pulseById[CLAUDE_STANDBY_A].running, 'Running 2');
    assert.ok(pulseById[CLAUDE_STANDBY_A].pools.some((p) => p.includes('Opus: Window idle')));
    assert.ok(pulseById[CLAUDE_STANDBY_A].pools.some((p) => p.includes('Fable: Unknown')));
    assert.ok(pulseById[CLAUDE_STANDBY_STALE].pools.some((p) => p.includes('Stale')));
    assert.notEqual(pulseById[CODEX_DEFAULT].ident, pulseById[CODEX_STANDBY].ident);

    await checkOrderEditor('pulse-acct-order-btn', '#pulse-quota-grid');

    // =========================================================================
    // 4. Desktop 1440x900: Manual default, omit unpinned accountId, preserve explicit pins, own-folder Gemini & Claude starts, zero login switch
    // =========================================================================
    await bootViewport({
      width: 1440,
      height: 900,
      mobile: false,
      state: baseState,
      prefs: {},
      threads: seededThreads
    });
    await waitCond(
      `document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 7`,
      '7 desktop accounts ready for start & routing checks'
    );

    // 4a. Unpinned starts across Claude (even with default at 94%!), Antigravity, and Codex omit accountId and send zero accountSwitch
    const unpinnedStarts = await evalJs(`(async () => {
      const api = window.__theoTestWs.getModelRecommenderApi();
      const prefs = api.getPrefs();
      const results = {};

      for (const [prov, pickModel, pickEffort] of [
        ['claude', 'claude-sonnet-4-6', 'high'],
        ['antigravity', 'gemini-4-carbon', 'high'],
        ['codex', 'GPT-6.3-Astra', 'high']
      ]) {
        window.__capturedCmds.length = 0;
        window.__theoTestWs.enterNewSessionMode(prov, { groupId: 'theo' });
        // Explicitly select a model/effort manually WITHOUT pinning an account
        api.setSessionModelConfig({ threadId: '__new__', provider: prov, modelId: pickModel, effort: pickEffort });
        const inp = document.getElementById('composer-input');
        inp.value = 'Run unpinned turn on ' + prov;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn').click();
        await new Promise((r) => setTimeout(r, 80));
        results[prov] = window.__capturedCmds.slice();
      }
      return {
        orchestrationMode: prefs.claudeOrchestrationMode,
        results
      };
    })()`);

    assert.equal(unpinnedStarts.orchestrationMode, 'manual', 'Manual mode must remain default');
    for (const prov of ['claude', 'antigravity', 'codex']) {
      const cmds = unpinnedStarts.results[prov];
      const switchCmds = cmds.filter((c) => c.action === 'accountSwitch' || c.action === 'accountNewSession');
      const sendCmd = cmds.find((c) => c.type === 'send' && c.newSession === true);
      assert.equal(switchCmds.length, 0, `Unpinned ${prov} start must emit zero accountSwitch/accountNewSession commands`);
      assert.ok(sendCmd, `Expected newSession send command for ${prov}: ${JSON.stringify(cmds)}`);
      assert.equal(
        Object.prototype.hasOwnProperty.call(sendCmd, 'accountId'),
        false,
        `Unpinned ${prov} start must omit accountId even after manual model selection (got ${JSON.stringify(sendCmd)})`
      );
    }

    // 4b. Explicit pins (Gemini standby, Gemini default, Claude standby, Codex same-email #suffix) + model/effort change preservation + unpin via Auto pill + sidebar "New Session with Account"
    const pinnedStarts = await evalJs(`(async () => {
      const api = window.__theoTestWs.getModelRecommenderApi();
      const out = {};

      const runPinned = async (key, prov, targetAcctId, viaMenu, nextModel, nextEffort) => {
        window.__capturedCmds.length = 0;
        if (viaMenu) {
          document.querySelector('[data-acct-ctx-menu="' + targetAcctId + '"]')?.click();
          document.querySelector('[data-acct-menu-act="new-session"]')?.click();
        } else {
          window.__theoTestWs.enterNewSessionMode(prov, { groupId: 'theo' });
          document.getElementById('composer-model-btn')?.click();
          const pill = document.querySelector(
            '#model-picker-popover [data-picker-select-account="' +
              targetAcctId +
              '"], #model-picker-popover [data-picker-select-codex-account="' +
              targetAcctId +
              '"]'
          );
          pill?.click();
        }
        await new Promise((r) => setTimeout(r, 40));
        // Change model and effort AFTER pinning: explicit pin MUST survive!
        if (nextModel) {
          api.setSessionModelConfig({ threadId: '__new__', provider: prov, modelId: nextModel, effort: nextEffort || '' });
        }
        const draftOverride = JSON.parse(JSON.stringify(api.getNewDraftModelOverride()));
        const inp = document.getElementById('composer-input');
        inp.value = 'Run pinned turn ' + key;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn').click();
        await new Promise((r) => setTimeout(r, 80));
        out[key] = {
          draftOverride,
          cmds: window.__capturedCmds.slice()
        };
      };

      await runPinned('agyStandbyPicker', 'antigravity', ${JSON.stringify(AGY_STANDBY)}, false, 'gemini-4-carbon', 'high');
      await runPinned('agyDefaultMenu', 'antigravity', ${JSON.stringify(AGY_DEFAULT)}, true, 'gemini-4-carbon', 'high');
      await runPinned('claudeStandbyPicker', 'claude', ${JSON.stringify(CLAUDE_STANDBY_A)}, false, 'claude-sonnet-4-6', 'high');
      await runPinned('claudeMenu', 'claude', ${JSON.stringify(CLAUDE_STANDBY_STALE)}, true, '', '');
      await runPinned('codexStandbyPicker', 'codex', ${JSON.stringify(CODEX_STANDBY)}, false, 'GPT-6.3-Astra', 'high');
      await runPinned('codexMenu', 'codex', ${JSON.stringify(CODEX_STANDBY)}, true, 'GPT-6.3-Astra', 'medium');

      // Test unpinning via Auto pill [data-picker-clear-account] keeps model/effort and omits accountId
      window.__capturedCmds.length = 0;
      window.__theoTestWs.enterNewSessionMode('claude', { groupId: 'theo' });
      api.pinAccountForNewSession('claude', ${JSON.stringify(CLAUDE_STANDBY_A)});
      api.setSessionModelConfig({ threadId: '__new__', provider: 'claude', modelId: 'claude-sonnet-4-6', effort: 'medium' });
      document.getElementById('composer-model-btn')?.click();
      document.querySelector('#model-picker-popover [data-picker-clear-account]')?.click();
      const afterUnpinOverride = JSON.parse(JSON.stringify(api.getNewDraftModelOverride()));
      const inp = document.getElementById('composer-input');
      inp.value = 'Turn after clicking Auto unpin';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('composer-send-btn').click();
      await new Promise((r) => setTimeout(r, 80));
      out.unpinnedViaAuto = {
        afterUnpinOverride,
        cmds: window.__capturedCmds.slice()
      };

      // Existing bound session: Model Picker shows bound account as read-only and blocks cross-account switching
      window.__capturedCmds.length = 0;
      document.querySelector('#ide-sidebar-tree [data-sess-ctx-menu="sess-agy-bound"]')?.closest('.ide-tree-row')?.click();
      await new Promise((r) => setTimeout(r, 60));
      document.getElementById('composer-model-btn')?.click();
      const boundActivePill = document.querySelector('#model-picker-popover .vs-model-acct-pill.active');
      const boundReadonlyCount = document.querySelectorAll('#model-picker-popover .vs-model-acct-pill.is-readonly').length;
      const boundSwitchBtns = document.querySelectorAll('#model-picker-popover [data-picker-select-account]').length;
      out.boundExisting = {
        activeText: boundActivePill?.textContent.replace(/\s+/g, ' ').trim() || '',
        readonlyCount: boundReadonlyCount,
        switchBtnCount: boundSwitchBtns,
        cmds: window.__capturedCmds.slice()
      };

      return out;
    })()`);

    for (const [k, expectedAcct, expectOwnFolder] of [
      ['agyStandbyPicker', AGY_STANDBY, true],
      ['agyDefaultMenu', AGY_DEFAULT, true],
      ['claudeStandbyPicker', CLAUDE_STANDBY_A, true],
      ['claudeMenu', CLAUDE_STANDBY_STALE, true],
      ['codexStandbyPicker', CODEX_STANDBY, false],
      ['codexMenu', CODEX_STANDBY, false]
    ]) {
      const entry = pinnedStarts[k];
      const switches = entry.cmds.filter((c) => c.action === 'accountSwitch' || c.action === 'accountNewSession');
      const sendCmd = entry.cmds.find((c) => c.type === 'send' && c.newSession === true);
      assert.equal(switches.length, 0, `${k} must emit zero accountSwitch/accountNewSession login switches`);
      assert.ok(sendCmd, `${k} must emit newSession send: ${JSON.stringify(entry.cmds)}`);
      assert.equal(sendCmd.accountId, expectedAcct, `${k} must preserve exact opaque accountId`);
      if (expectOwnFolder) {
        assert.equal(sendCmd.expectOwnFolder, true, `${k} must request own-folder isolated start (expectOwnFolder: true)`);
      }
    }

    const autoUnpinSend = pinnedStarts.unpinnedViaAuto.cmds.find((c) => c.type === 'send' && c.newSession === true);
    assert.ok(autoUnpinSend);
    assert.equal(Object.prototype.hasOwnProperty.call(autoUnpinSend, 'accountId'), false, 'Clicking Auto unpin must omit accountId');
    assert.ok(
      /sonnet/i.test(String(autoUnpinSend.displayModel || autoUnpinSend.model || '')),
      `Unpinning must keep chosen Sonnet model on send (got ${JSON.stringify(autoUnpinSend)})`
    );
    assert.equal(autoUnpinSend.effort, 'medium', 'Unpinning must keep chosen effort on send');
    assert.ok(pinnedStarts.boundExisting.activeText.includes('Beta'), `Bound Gemini session must highlight its bound Beta account: ${JSON.stringify(pinnedStarts.boundExisting)}`);
    assert.equal(pinnedStarts.boundExisting.readonlyCount, 2, 'Existing bound session must render account pills as read-only');
    assert.equal(pinnedStarts.boundExisting.switchBtnCount, 0, 'Existing bound session must expose zero switchable account pills');

    // =========================================================================
    // 5. Device context isolation, session provider filter independence, signed-out configured account, and XSS safety
    // =========================================================================
    const contextAndSignedOutProbe = await evalJs(`(async () => {
      const api = window.__theoTestWs.getModelRecommenderApi();
      const prefs = api.getPrefs();
      const st = window.__theoTestWs.getState();

      // Add configured signed-out Claude account + XSS nickname payload on host-alpha
      st.providers.claude.accounts.push({
        id: 'claude:signed-out@synthetic.test#slot4',
        provider: 'claude',
        active: false,
        available: false,
        signedOut: true,
        signInNeeded: true,
        runningCount: 0,
        nickname: '<img src=x onerror="window.__xssHit=1">',
        account: { email: 'signed-out@synthetic.test', planName: 'Claude Pro', nickname: '<img src=x onerror="window.__xssHit=1">' },
        usage: { limits: [] }
      });

      // Session provider filter ('claude') must NOT hide Antigravity/Codex accounts in Account & Usage
      window.__theoTestWs.renderAll();
      document.querySelector('#ide-sidebar-providers [data-ide-prov="claude"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const countUnderSessionFilter = document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length;
      const signedOutCardVisible = Boolean(
        document.querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="claude:signed-out@synthetic.test#slot4"]')
      );
      document.querySelector('#ide-sidebar-providers [data-ide-prov="all"]')?.click();

      // Refusal to set signed-out account as default or pin for new session
      window.__capturedCmds.length = 0;
      const switchSignedOutOk = await api.switchAccountFromUi({
        provider: 'claude',
        accountId: 'claude:signed-out@synthetic.test#slot4'
      });
      const pinSignedOut = api.pinAccountForNewSession('claude', 'claude:signed-out@synthetic.test#slot4');
      const cmdsDuringSignedOutRefusal = window.__capturedCmds.length;

      // Multi-device snapshot isolation: register host-beta with 2 distinct accounts
      const now2 = Date.now();
      st.devices.push({
        id: 'host-beta',
        name: 'Beta Laptop',
        online: true,
        capabilities: ['antigravity', 'claude', 'codex'],
        openFeatures: ['codex_provider', 'codex_new_session', 'session_account_pill', 'start_on_chosen_account']
      });
      st.hostSnapshotsByDevice = {
        'host-alpha': {
          hostId: 'host-alpha',
          hostName: 'Alpha Workstation',
          online: true,
          updatedAt: now2,
          providers: st.providers
        },
        'host-beta': {
          hostId: 'host-beta',
          hostName: 'Beta Laptop',
          online: true,
          updatedAt: now2,
          providers: {
            antigravity: {
              accounts: [
                {
                  id: 'antigravity:beta-only@synthetic.test',
                  provider: 'antigravity',
                  active: true,
                  available: true,
                  runningCount: 1,
                  quotaUpdatedAt: now2 - 10_000,
                  usageStale: false,
                  account: { email: 'beta-only@synthetic.test', planName: 'AI Pro' },
                  usage: { at: now2 - 10_000, limits: [{ key: 'g4c', label: 'Gemini 4 Carbon', pct: 11, known: true }] }
                }
              ]
            },
            claude: {
              accounts: [
                {
                  id: 'claude:beta-only@synthetic.test#b1',
                  provider: 'claude',
                  active: true,
                  available: true,
                  runningCount: 0,
                  quotaUpdatedAt: now2 - 10_000,
                  usageStale: false,
                  account: { email: 'beta-only@synthetic.test', planName: 'Claude Pro' },
                  usage: { at: now2 - 10_000, limits: [{ key: 'five_hour', label: 'Session (5hr)', pct: 16, known: true }] }
                }
              ]
            },
            codex: { accounts: [] }
          }
        }
      };

      prefs.selectedDeviceFilter = 'host-beta';
      window.__theoTestWs.renderAll();
      await new Promise((r) => setTimeout(r, 40));
      const betaSidebarIds = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map(
        (c) => c.dataset.quotaCardId
      );

      // Composer target device scoping when global filter is 'all'
      prefs.selectedDeviceFilter = 'all';
      prefs.composerTargetDevice = 'host-beta';
      window.__theoTestWs.enterNewSessionMode('claude', { groupId: 'theo' });
      document.getElementById('composer-model-btn')?.click();
      const composerPickerPills = Array.from(
        document.querySelectorAll('#model-picker-popover [data-picker-select-account]')
      ).map((el) => el.getAttribute('data-picker-select-account'));

      // Offline / stale device snapshot check: host-gamma is offline so its accounts must display as stale
      st.devices.push({
        id: 'host-gamma',
        name: 'Gamma Offline Rig',
        online: false,
        capabilities: ['antigravity', 'claude']
      });
      st.hostSnapshotsByDevice['host-gamma'] = {
        hostId: 'host-gamma',
        hostName: 'Gamma Offline Rig',
        online: false,
        updatedAt: now2 - 10_000,
        providers: {
          claude: {
            accounts: [
              {
                id: 'claude:gamma-offline@synthetic.test',
                provider: 'claude',
                active: true,
                available: true,
                runningCount: 0,
                quotaUpdatedAt: now2 - 10_000,
                usageStale: false,
                account: { email: 'gamma-offline@synthetic.test', planName: 'Claude Max' },
                usage: { at: now2 - 10_000, limits: [{ key: 'five_hour', label: 'Session (5hr)', pct: 5, known: true }] }
              }
            ]
          }
        }
      };
      prefs.selectedDeviceFilter = 'host-gamma';
      window.__theoTestWs.renderAll();
      await new Promise((r) => setTimeout(r, 40));
      const gammaOfflineWorst = document
        .querySelector('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="claude:gamma-offline@synthetic.test"] .ide-acct-worst')
        ?.textContent.trim();

      prefs.selectedDeviceFilter = 'all';
      prefs.composerTargetDevice = '';
      window.__theoTestWs.renderAll();

      return {
        countUnderSessionFilter,
        signedOutCardVisible,
        xssHit: Boolean(window.__xssHit),
        switchSignedOutOk: switchSignedOutOk?.ok ?? Boolean(switchSignedOutOk),
        pinSignedOutOk: pinSignedOut.ok,
        cmdsDuringSignedOutRefusal,
        betaSidebarIds,
        composerPickerPills,
        gammaOfflineWorst
      };
    })()`);

    assert.equal(contextAndSignedOutProbe.countUnderSessionFilter, 8, '7 signed-in + 1 configured signed-out must stay visible under session provider filter');
    assert.equal(contextAndSignedOutProbe.signedOutCardVisible, true, 'Configured signed-out identity must remain visible alongside signed-in siblings');
    assert.equal(contextAndSignedOutProbe.xssHit, false, 'XSS payload in account nickname must never execute');
    assert.equal(contextAndSignedOutProbe.switchSignedOutOk, false, 'Signed-out account must refuse Set Default');
    assert.equal(contextAndSignedOutProbe.pinSignedOutOk, false, 'Signed-out account must refuse New Session pinning');
    assert.equal(contextAndSignedOutProbe.cmdsDuringSignedOutRefusal, 0, 'Refused signed-out operations must send zero network commands');
    assert.deepEqual(contextAndSignedOutProbe.betaSidebarIds, [
      'antigravity:beta-only@synthetic.test',
      'claude:beta-only@synthetic.test#b1'
    ]);
    assert.deepEqual(
      contextAndSignedOutProbe.composerPickerPills,
      ['claude:beta-only@synthetic.test#b1'],
      'Model picker account pills must respect composerTargetDevice'
    );
    assert.equal(
      contextAndSignedOutProbe.gammaOfflineWorst,
      'Stale',
      'Offline device snapshot must render usage readings as Stale rather than fresh headroom'
    );

    // =========================================================================
    // 6. Red-Team Negative & Boundary Checks:
    //    - Reset countdowns rendered for resetTime/resetAt/resetAtMs + expired pct:100 pinnable with unknown headroom
    //    - Explicit Codex/Claude/Gemini pin preserved when account flips to signedOut before Send (fail-closed, never omits accountId)
    //    - Replies on bound sessions emit zero accountSwitch
    //    - Cross-device "New Session with Account" + fail-closed before enterNewSessionMode on non-own-folder/exhausted
    //    - Positive clock skew (+1.5s) fresh + "Probe now" succeeds; >5m online cached snapshot without usage.at stale; pct:104 -> 100% Exhausted
    //    - Cross-device reorder isolation, signed-out sibling reorder enabled, and legacy autoPrestaged draft sanitization
    // =========================================================================
    const redTeamBoundaryProbe = await evalJs(`(async () => {
      const api = window.__theoTestWs.getModelRecommenderApi();
      const prefs = api.getPrefs();
      const st = window.__theoTestWs.getState();
      const nowRT = Date.now();
      const toastTexts = () =>
        Array.from(document.querySelectorAll('#toast-stack .toast-msg')).map((t) => t.textContent.trim());
      const clearToasts = () => {
        for (const t of document.querySelectorAll('#toast-stack .toast-msg')) t.remove();
      };

      // (a) Reset countdowns on resetTime bars (expanded sidebar + collapsed Pulse summary) + expired pct:100 headroom & pinning

      const prevTabRT = prefs.activeTab;
      prefs.activeTab = 'pulse';
      window.__theoTestWs.renderAll();
      await new Promise((r) => setTimeout(r, 40));
      document.querySelector('[data-side-acct-toggle="${AGY_DEFAULT}"]').click();
      const agyDefaultResetTexts = Array.from(
        document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card[data-quota-card-id="${AGY_DEFAULT}"] .ide-qrst')
      ).map((el) => el.textContent.trim());
      const pulseCollapsedSummaryText = Array.from(
        document.querySelectorAll('#pulse-quota-grid .quota-card[data-quota-card-id="${AGY_STANDBY}"] .quota-pool-mini')
      )
        .map((el) => el.textContent.trim())
        .join(' | ');
      prefs.activeTab = prevTabRT || 'chat';
      window.__theoTestWs.renderAll();

      // Mutate CLAUDE_DEFAULT bars to pct:100 with expired resetTime: must remain pinnable with unknown headroom.
      const claudeDefSnap = st.hostSnapshotsByDevice['host-alpha'].providers.claude.accounts.find((a) => a.id === ${JSON.stringify(CLAUDE_DEFAULT)});
      const savedDefLimits = JSON.parse(JSON.stringify(claudeDefSnap.usage.limits));
      const expiredIsoRT = new Date(nowRT - 30_000).toISOString();
      claudeDefSnap.usage.limits = [
        { key: 'five_hour', label: 'Session (5hr)', pct: 100, known: true, resetTime: expiredIsoRT },
        { key: 'seven_day', label: 'Weekly (7 day)', pct: 100, known: true, resetTime: expiredIsoRT }
      ];
      document.activeElement?.blur();
      prefs.accountSortByHeadroom = true;
      window.__theoTestWs.renderAll();
      const expiredTopClaudeId = (api.getOrderedPulseQuotaCards().ordered || []).find((x) => x.provKey === 'claude')?.acct?.id || '';
      const expiredBalance = api.inspectAccountUsageCard(claudeDefSnap, 'claude').pools[0].remainingPct;
      const mixedBalance = api.extractAccountPoolSnapshot({
        provider: 'claude', limits: [claudeDefSnap.usage.limits[0], { key: 'weekly', pct: 35 }]
      }, nowRT).claudeOpus.remainingPct;
      const pinExpired100 = api.pinAccountForNewSession('claude', ${JSON.stringify(CLAUDE_DEFAULT)});
      const canPin = (pct) => {
        claudeDefSnap.usage.limits = [{ key: 'session', pct }, { key: 'weekly', pct: 99 }];
        return api.pinAccountForNewSession('claude', claudeDefSnap.id, { checkOnly: true }).ok;
      };
      const nearLimit = canPin(95);
      const atLimit = canPin(100);
      const staleMix = (pct) => api.extractAccountPoolSnapshot({
        provider: 'claude', limits: [{ key: 'session', pct: 4, stale: true }, { key: 'weekly', pct }]
      }, nowRT).claudeOpus.remainingPct;
      const unknownMixed = staleMix(20);
      const exhaustedMixed = staleMix(100);
      prefs.accountSortByHeadroom = false;
      claudeDefSnap.usage.limits = savedDefLimits;
      window.__theoTestWs.renderAll();

      // (b) Explicit Codex & Claude pin preserved if pinned account flips to signedOut:true BEFORE clicking Send (fail closed!)
      window.__capturedCmds.length = 0;
      window.__theoTestWs.enterNewSessionMode('codex', { groupId: 'theo' });
      document.getElementById('composer-model-btn')?.click();
      // Unpinned Codex picker must NOT have two aria-pressed="true" buttons
      const unpinnedPressedCount = document.querySelectorAll('#model-picker-accounts [aria-pressed="true"]').length;
      document.querySelector('#model-picker-popover [data-picker-select-codex-account="${CODEX_STANDBY}"]')?.click();
      const pinnedPressedCount = document.querySelectorAll('#model-picker-accounts [aria-pressed="true"]').length;
      const codexStandbySnap = st.hostSnapshotsByDevice['host-alpha'].providers.codex.accounts.find((a) => a.id === ${JSON.stringify(CODEX_STANDBY)});
      codexStandbySnap.signedOut = true;
      codexStandbySnap.available = false;
      window.__theoTestWs.renderAll();
      const inp = document.getElementById('composer-input');
      inp.value = 'Must keep explicit Codex pin even when account signed out';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('composer-send-btn').click();
      await new Promise((r) => setTimeout(r, 80));
      const codexSignedOutSend = window.__capturedCmds.find((c) => c.type === 'send' && c.newSession === true);
      codexStandbySnap.signedOut = false;
      codexStandbySnap.available = true;
      window.__theoTestWs.renderAll();

      // Reply on bound existing session emits zero accountSwitch
      window.__capturedCmds.length = 0;
      document.querySelector('#ide-sidebar-tree [data-sess-ctx-menu="sess-claude-bound"]')?.closest('.ide-tree-row')?.click();
      await new Promise((r) => setTimeout(r, 60));
      inp.value = 'Reply on bound Claude session';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('composer-send-btn').click();
      await new Promise((r) => setTimeout(r, 80));
      const boundReplySwitches = window.__capturedCmds.filter((c) => c.action === 'accountSwitch' || c.action === 'accountNewSession').length;

      // (c) Cross-device "New Session with Account" (selectedDeviceFilter=host-beta vs composerTargetDevice=host-alpha)
      //     and fail-closed refusal when startsInOwnFolder===false (must NOT enter unpinned new-session mode!)
      prefs.selectedDeviceFilter = 'host-beta';
      prefs.composerTargetDevice = 'host-alpha';
      const betaClaude = st.hostSnapshotsByDevice['host-beta'].providers.claude.accounts[0];
      betaClaude.nickname = 'BetaWork';
      betaClaude.account.nickname = 'BetaWork';
      betaClaude.startsInOwnFolder = false;
      window.__theoTestWs.renderAll();
      await new Promise((r) => setTimeout(r, 40));
      clearToasts();
      document.querySelector('[data-acct-ctx-menu="claude:beta-only@synthetic.test#b1"]')?.click();
      document.querySelector('[data-acct-menu-act="new-session"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const modeAfterRefusedPin = prefs.composerMode;
      const refusedToasts = toastTexts().join(' | ');

      // Now enable startsInOwnFolder on host-beta and confirm cross-device menu click pins & syncs composerTargetDevice
      betaClaude.startsInOwnFolder = true;
      window.__theoTestWs.renderAll();
      clearToasts();
      document.querySelector('[data-acct-ctx-menu="claude:beta-only@synthetic.test#b1"]')?.click();
      document.querySelector('[data-acct-menu-act="new-session"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const pinnedBetaOverride = JSON.parse(JSON.stringify(api.getNewDraftModelOverride()));
      const syncedComposerTarget = prefs.composerTargetDevice;
      const acceptedToasts = toastTexts().join(' | ');

      // (d) Cross-device reorder isolation: reordering on host-beta does NOT clobber host-alpha appState.accountOrder
      const alphaOrderBefore = JSON.parse(JSON.stringify(st.accountOrder || []));
      await window.__theoTestWs.reorderPulseQuotaCard('claude:beta-only@synthetic.test#b1', {
        direction: 'up',
        provider: 'claude'
      });
      const alphaOrderAfter = JSON.parse(JSON.stringify(st.accountOrder || []));

      // Restore filter to all (host-alpha, which still has configured signed-out sibling claude:signed-out@synthetic.test#slot4)
      prefs.selectedDeviceFilter = 'all';
      prefs.composerTargetDevice = '';
      window.__theoTestWs.renderAll();
      await new Promise((r) => setTimeout(r, 40));
      const draggableWithSignedOutSibling = document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card[draggable="true"]').length;

      // (e) Clock skew (+1.5s fresh vs +120s stale), usage.at:0 with fresh quotaUpdatedAt, >5m online snapshot without usage.at, and pct:104 -> 100% Exhausted
      const tNow = Date.now();
      const skewFresh = !api.isAccountUsageStale(
        { usageStale: false, usage: { at: tNow + 1500, limits: [{ pct: 20 }] } },
        tNow
      );
      const skewWildStale = api.isAccountUsageStale(
        { usageStale: false, usage: { at: tNow + 120_000, limits: [{ pct: 20 }] } },
        tNow
      );
      const zeroAtFreshQuotaUpdated = !api.isAccountUsageStale(
        { usageStale: false, quotaUpdatedAt: tNow - 10_000, usage: { at: 0, limits: [{ pct: 20 }] } },
        tNow
      );
      const overageInfo = api.inspectAccountUsageCard(
        {
          id: 'claude:overage@synthetic.test',
          active: false,
          available: true,
          quotaUpdatedAt: tNow - 5000,
          usageStale: false,
          account: { email: 'overage@synthetic.test', plan: 'Claude Pro' },
          usage: { at: tNow - 5000, limits: [{ key: 'five_hour', label: 'Session (5hr)', pct: 104, known: true }] }
        },
        'claude',
        { nowMs: tNow }
      );
      // >5m online cached snapshot whose account omits usage.at / quotaUpdatedAt must evaluate stale
      st.devices.push({ id: 'host-delta', name: 'Delta Cached Host', online: true, capabilities: ['claude'] });
      st.hostSnapshotsByDevice['host-delta'] = {
        hostId: 'host-delta',
        hostName: 'Delta Cached Host',
        online: true,
        generatedAt: tNow - 360_000,
        providers: {
          claude: {
            accounts: [
              {
                id: 'claude:delta-cached@synthetic.test',
                provider: 'claude',
                active: true,
                available: true,
                usageStale: false,
                account: { email: 'delta-cached@synthetic.test', plan: 'Claude Max' },
                usage: { limits: [{ key: 'five_hour', label: 'Session (5hr)', pct: 10, known: true }] }
              }
            ]
          }
        }
      };
      const deltaCtx = api.getContextualProviders({ surface: 'accounts', deviceId: 'host-delta', nowMs: tNow });
      const deltaInspected = api.inspectAccountUsageCard(
        deltaCtx.providers.claude.accounts[0],
        'claude',
        { nowMs: tNow, snapshotStale: deltaCtx.snapshotStale, snapshotAt: deltaCtx.snapshotAt }
      );

      // "Probe now" under +1.5s positive host clock skew succeeds
      clearToasts();
      await api.withMockRemoteDispatchForTest(
        async () => {
          await api.probeStandbyAccountQuota(${JSON.stringify(CLAUDE_STANDBY_STALE)}, 'claude');
        },
        async () => {
          const target = st.hostSnapshotsByDevice['host-alpha'].providers.claude.accounts.find(
            (a) => a.id === ${JSON.stringify(CLAUDE_STANDBY_STALE)}
          );
          const futureAt = Date.now() + 1500;
          target.usageStale = false;
          target.quotaUpdatedAt = futureAt;
          target.usage.at = futureAt;
          target.usage.limits = [
            { key: 'five_hour', label: 'Session (5hr)', pct: 20, known: true },
            { key: 'seven_day', label: 'Weekly (7 day)', pct: 25, known: true }
          ];
          return { ok: true, mode: 'edge_ws' };
        }
      );
      const probeToasts = toastTexts().join(' | ');

      return {
        agyDefaultResetTexts,
        pulseCollapsedSummaryText,
        expiredTopClaudeId, expiredBalance, mixedBalance, nearLimit, atLimit, unknownMixed, exhaustedMixed,
        pinExpired100Ok: pinExpired100.ok,
        unpinnedPressedCount,
        pinnedPressedCount,
        codexSignedOutSendAcct: codexSignedOutSend?.accountId || '',
        boundReplySwitches,
        modeAfterRefusedPin,
        refusedToasts,
        pinnedBetaOverride,
        syncedComposerTarget,
        acceptedToasts,
        alphaOrderUnchanged: JSON.stringify(alphaOrderBefore) === JSON.stringify(alphaOrderAfter),
        draggableWithSignedOutSibling,
        skewFresh,
        skewWildStale,
        zeroAtFreshQuotaUpdated,
        overagePoolState: overageInfo.pools[0]?.state,
        overagePoolPct: overageInfo.pools[0]?.usedPct,
        deltaSnapshotStale: deltaCtx.snapshotStale,
        deltaAccountStale: deltaInspected.accountUsageStale,
        probeToasts
      };
    })()`);

    // Navigate to manifest.json first (so pagehide doesn't overwrite localStorage), write pre-upgrade draft store, then boot PWA
    await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
    await sleep(120);
    await evalJs(`(() => {
      sessionStorage.setItem('__theo_test_keep_drafts', '1');
      const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      p.selectedThreadId = '__home__';
      p.composerMode = 'reply';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
      localStorage.setItem(
        'theo_composer_drafts_v1',
        JSON.stringify({
          v: 1,
          items: {
            __new__: {
              text: 'Legacy draft prompt',
              provider: 'claude',
              modelOverride: {
                provider: 'claude',
                modelId: 'claude-sonnet-4-6',
                effort: 'high',
                accountId: ${JSON.stringify(CLAUDE_STANDBY_A)},
                ownFolder: true,
                autoPrestaged: true
              },
              at: Date.now()
            }
          }
        })
      );
      return true;
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
    await waitCond(
      `Boolean(window.__theoTestWs && typeof window.__theoTestWs.getModelRecommenderApi === 'function')`,
      'reloaded with pre-upgrade draft store'
    );
    const sanitizedLegacyOverride = await evalJs(`(() => {
      window.__theoTestWs.enterNewSessionMode('claude', { inPlace: true });
      return window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride();
    })()`);

    assert.ok(
      redTeamBoundaryProbe.agyDefaultResetTexts.length >= 2 &&
        redTeamBoundaryProbe.agyDefaultResetTexts.every((t) => /^Resets in /i.test(t)),
      `Expanded resetTime bars must render Resets in ... countdowns: ${JSON.stringify(redTeamBoundaryProbe.agyDefaultResetTexts)}`
    );
    assert.ok(
      /Resets in /i.test(redTeamBoundaryProbe.pulseCollapsedSummaryText),
      `Collapsed Pulse pool summary must include reset countdown: ${redTeamBoundaryProbe.pulseCollapsedSummaryText}`
    );
    assert.equal(redTeamBoundaryProbe.nearLimit, true, 'Advisory thresholds must allow explicit pins with remaining quota');
    assert.equal(redTeamBoundaryProbe.atLimit, false, 'Known exhaustion must block this pin');
    assert.equal(redTeamBoundaryProbe.unknownMixed, null);
    assert.equal(redTeamBoundaryProbe.exhaustedMixed, 0);
    assert.equal(redTeamBoundaryProbe.expiredBalance, null);
    assert.equal(redTeamBoundaryProbe.mixedBalance, null);
    assert.equal(redTeamBoundaryProbe.expiredTopClaudeId, CLAUDE_STANDBY_A, 'A measured balance must outrank expired quota');
    assert.equal(redTeamBoundaryProbe.pinExpired100Ok, true, 'Expired pct:100 account must remain pinnable');
    assert.equal(redTeamBoundaryProbe.unpinnedPressedCount, 1, 'Unpinned Codex picker must mark only the default account pill');
    assert.equal(redTeamBoundaryProbe.pinnedPressedCount, 1, 'Pinned Codex picker must mark only the pinned account pill');
    assert.equal(
      redTeamBoundaryProbe.codexSignedOutSendAcct,
      CODEX_STANDBY,
      'Explicitly pinned Codex account that flips to signedOut before Send must still be sent so host fails closed'
    );
    assert.equal(redTeamBoundaryProbe.boundReplySwitches, 0, 'Replies on bound sessions must emit zero accountSwitch commands');
    assert.equal(redTeamBoundaryProbe.modeAfterRefusedPin, 'reply', 'Refused sidebar pin must NOT leave an unpinned new-session draft open');
    assert.ok(/BetaWork/.test(redTeamBoundaryProbe.refusedToasts), `Refused pin toast must name displayName: ${redTeamBoundaryProbe.refusedToasts}`);
    assert.equal(redTeamBoundaryProbe.pinnedBetaOverride?.accountId, 'claude:beta-only@synthetic.test#b1');
    assert.equal(redTeamBoundaryProbe.syncedComposerTarget, 'host-beta', 'Cross-device sidebar pin must align composerTargetDevice to the account host');
    assert.ok(/BetaWork/.test(redTeamBoundaryProbe.acceptedToasts), `Accepted pin toast must name displayName: ${redTeamBoundaryProbe.acceptedToasts}`);
    assert.equal(redTeamBoundaryProbe.alphaOrderUnchanged, true, 'Reordering accounts on host-beta must not clobber host-alpha accountOrder');
    assert.ok(redTeamBoundaryProbe.draggableWithSignedOutSibling >= 7, 'Configured signed-out sibling must not disable desktop drag reorder');
    assert.equal(redTeamBoundaryProbe.skewFresh, true, '+1.5s positive host clock skew must stay fresh');
    assert.equal(redTeamBoundaryProbe.skewWildStale, true, '+120s future timestamp beyond skew tolerance must be stale');
    assert.equal(redTeamBoundaryProbe.zeroAtFreshQuotaUpdated, true, 'usage.at:0 with fresh quotaUpdatedAt must stay fresh');
    assert.equal(redTeamBoundaryProbe.overagePoolState, 'exhausted', 'pct > 100 must evaluate as exhausted rather than unknown');
    assert.equal(redTeamBoundaryProbe.overagePoolPct, 100, 'pct > 100 must clamp to 100%');
    assert.equal(redTeamBoundaryProbe.deltaSnapshotStale, true, '>5m cached online snapshot without per-account timestamps must be stale');
    assert.equal(redTeamBoundaryProbe.deltaAccountStale, true, 'Account in >5m cached snapshot without usage.at must be stale');
    assert.ok(/Probed Archive: 75% remaining/.test(redTeamBoundaryProbe.probeToasts), `Probe now must succeed under +1.5s host clock skew: ${redTeamBoundaryProbe.probeToasts}`);
    assert.equal(Boolean(sanitizedLegacyOverride?.accountId), false, 'Legacy autoPrestaged draft override must strip accountId on reload');
    assert.equal(sanitizedLegacyOverride?.modelId, 'claude-sonnet-4-6', 'Legacy draft override must preserve explicit modelId while stripping autoPrestaged accountId');
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
    await closeHttpServer(srv).catch(() => {});
  }
});
