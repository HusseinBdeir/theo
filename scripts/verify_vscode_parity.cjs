'use strict';

/**
 * Automated VS Code Extension (theo-hub) vs THEO PWA Side-by-Side Parity Gate
 *
 * Launches a local static server serving:
 *   1. `/hub`      — theo-hub/resources/hub.html + hub.css + hub.js with VS Code Graphite CSS vars & acquireVsCodeApi shim
 *   2. `/...`      — THEO PWA static shell + mock /api/ping, /api/state, /api/thread
 *   3. `/compare`  — Side-by-side 1740x900 harness (Extension 300px | PWA 1440px)
 *
 * Verifies geometric, colour, state, control-icon, and markdown parity between the extension and PWA,
 * runs an in-page planted-regression self-test, and optionally saves a visual screenshot (--screenshot <path>).
 */

const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');

const THEO_ROOT = path.resolve(__dirname, '..');
const HUB_RESOURCES = process.env.THEO_HUB_ROOT
  ? path.resolve(process.env.THEO_HUB_ROOT, 'resources')
  : [
      path.resolve(THEO_ROOT, '..', 'theo-hub', 'resources'),
      path.join(require('os').homedir(), 'bhfirms', 'theo-hub', 'resources')
    ].find((p) => fs.existsSync(p)) || path.resolve(THEO_ROOT, '..', 'theo-hub', 'resources');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function findEdgeBinary() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find msedge.exe or chrome.exe for VS Code parity verification');
}

async function waitForJson(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for CDP endpoint: ${url}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 12000);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        }
      });
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

function buildParityFixture(now = Date.now()) {
  const mkLimitsAgy = (p1, p2) => [
    { label: 'Gemini 4 Carbon', usedPercent: p1, pct: p1, reset: now + 3600000, known: true },
    { label: 'Claude Opus 4.7', usedPercent: p2, pct: p2, reset: now + 7200000, known: true }
  ];
  const mkLimitsClaude = (p1, p2) => [
    { label: 'Session (5hr)', usedPercent: p1, pct: p1, reset: now + 3600000, known: true },
    { label: 'Weekly (7 day)', usedPercent: p2, pct: p2, reset: now + 86400000, known: true }
  ];

  const providers = {
    antigravity: {
      active: true,
      usage: { limits: mkLimitsAgy(24, 38) },
      account: { available: true, email: 'hussein@example.com', plan: 'Google AI Ultra' },
      accounts: [
        {
          id: 'antigravity:hussein@example.com',
          provider: 'antigravity',
          active: true,
          nickname: 'Work',
          collapsed: false,
          account: { available: true, email: 'hussein@example.com', plan: 'Google AI Ultra' },
          usage: { limits: mkLimitsAgy(24, 38) }
        },
        {
          id: 'antigravity:personal@example.com',
          provider: 'antigravity',
          active: false,
          nickname: 'Personal',
          collapsed: true,
          account: { available: true, email: 'personal@example.com', plan: 'Google AI Pro' },
          usage: { limits: mkLimitsAgy(62, 19) }
        }
      ]
    },
    claude: {
      active: true,
      usage: { limits: mkLimitsClaude(18, 44) },
      account: { available: true, email: 'claude-work@example.com', plan: 'Claude Max' },
      accounts: [
        {
          id: 'claude:claude-work@example.com',
          provider: 'claude',
          active: true,
          nickname: 'Primary',
          collapsed: false,
          account: { available: true, email: 'claude-work@example.com', plan: 'Claude Max' },
          usage: { limits: mkLimitsClaude(18, 44) }
        },
        {
          id: 'claude:claude-alt@example.com',
          provider: 'claude',
          active: false,
          nickname: 'Backup',
          collapsed: true,
          account: { available: true, email: 'claude-alt@example.com', plan: 'Claude Pro' },
          usage: { limits: mkLimitsClaude(5, 12) }
        }
      ]
    }
  };

  const groups = [
    { id: 'grp-later', name: 'Later', collapsed: true },
    { id: 'grp-boxmind', name: 'BoxMind', collapsed: false }
  ];

  const bgTasksActive = [
    { id: 'task-run-1', fullId: 'task-run-1', kind: 'command', state: 'running', summary: 'npm run verify:parity', startedAt: now - 15000 },
    { id: 'agent-run-1', fullId: 'agent-run-1', kind: 'subagent', state: 'running', subagentRole: 'Codebase Auditor', startedAt: now - 42000 }
  ];

  const rows = [
    {
      id: 'sess-run',
      key: 'antigravity:sess-run',
      provider: 'antigravity',
      title: 'VS Code Parity Audit & UI Polish',
      status: 'working',
      category: 'working',
      active: true,
      dot: 'running',
      open: true,
      _serverOpen: true,
      pinned: true,
      pinnedAt: now - 1000,
      at: now - 2000,
      lastWorkedAt: now - 2000,
      timeLabel: 'now',
      folder: 'theo',
      branch: 'main',
      model: 'Gemini 4 Argon',
      bgTask: { state: 'running', count: 2 },
      bgTasks: bgTasksActive
    },
    {
      id: 'sess-wait',
      key: 'claude:sess-wait',
      provider: 'claude',
      title: 'Account Switch & Fleet Sync',
      status: 'waiting',
      category: 'needs_input',
      dot: 'waiting',
      open: true,
      _serverOpen: true,
      unread: false,
      at: now - 120000,
      lastWorkedAt: now - 120000,
      timeLabel: '2m',
      folder: 'isabi-app',
      branch: 'main',
      model: 'Claude Opus 4.7',
      pendingQuestion: {
        questions: [{ id: 'q1', header: 'Deploy', question: 'Ship v101 now?', options: [{ label: 'Yes' }, { label: 'Hold' }] }]
      }
    },
    {
      id: 'sess-unread',
      key: 'antigravity:sess-unread',
      provider: 'antigravity',
      title: 'Fix Sidebar Header Spacing',
      status: 'idle',
      category: 'completed',
      dot: 'unread',
      open: false,
      unread: true,
      at: now - 300000,
      lastWorkedAt: now - 300000,
      timeLabel: '5m',
      folder: 'theo-hub',
      branch: 'main',
      model: 'Gemini 4 Carbon'
    },
    {
      id: 'sess-closed',
      key: 'claude:sess-closed',
      provider: 'claude',
      title: 'Closed Idle History Entry',
      status: 'idle',
      category: 'completed',
      dot: 'closed',
      open: false,
      unread: false,
      at: now - 900000,
      lastWorkedAt: now - 900000,
      timeLabel: '15m',
      folder: 'memory',
      branch: 'main'
    },
    {
      id: 'sess-boxmind',
      key: 'claude:sess-boxmind',
      provider: 'claude',
      title: 'Quarterly Ledger Reconciliation',
      status: 'idle',
      category: 'completed',
      dot: 'unread',
      open: true,
      unread: true,
      group: 'grp-boxmind',
      pinned: true,
      pinnedAt: now - 600000,
      at: now - 600000,
      lastWorkedAt: now - 600000,
      timeLabel: '10m',
      folder: 'boxmind',
      branch: 'main'
    },
    {
      id: 'sess-later',
      key: 'antigravity:sess-later',
      provider: 'antigravity',
      title: 'Hospitality Inventory Sync',
      status: 'idle',
      category: 'completed',
      dot: 'idle',
      group: 'grp-later',
      at: now - 1800000,
      lastWorkedAt: now - 1800000,
      timeLabel: '30m',
      folder: 'isabi-app'
    },
    {
      id: 'sess-desktop',
      key: 'claude:sess-desktop',
      provider: 'claude',
      title: 'Desktop Claude Planning Thread',
      status: 'idle',
      category: 'completed',
      dot: 'closed',
      claudeDesktop: true,
      origin: 'desktop',
      claudeOrigin: 'desktop',
      at: now - 2400000,
      lastWorkedAt: now - 2400000,
      timeLabel: '40m'
    },
    {
      id: 'sess-arc',
      key: 'antigravity:sess-arc',
      provider: 'antigravity',
      title: 'Archived Old Session',
      status: 'idle',
      category: 'completed',
      dot: 'closed',
      archived: true,
      at: now - 7200000,
      lastWorkedAt: now - 7200000,
      timeLabel: '2h'
    }
  ];

  const parityHostPower = {
    onBattery: false,
    batteryPct: 84,
    quietHost: false,
    quietUpdatedAt: now - 300000,
    quietExpiresAt: 0,
    quietExpirySupported: true
  };

  const statePayload = {
    generatedAt: now,
    bridge: { active: true, attachFailed: false, reload: false, message: '', skipMessage: '' },
    hostPower: { ...parityHostPower },
    device: { id: 'parity-host', name: 'Workstation', role: 'primary', hostPower: { ...parityHostPower } },
    connection: { hostname: 'WORKSTATION', localPort: 4318, edgeConnected: true },
    devices: [
      { id: 'parity-host', name: 'Workstation', online: true, local: true, lastSeenAt: now, sessionCount: rows.length, hostPower: { ...parityHostPower } }
    ],
    providers,
    accountOrder: [
      'antigravity:hussein@example.com',
      'antigravity:personal@example.com',
      'claude:claude-work@example.com',
      'claude:claude-alt@example.com'
    ],
    groups,
    rows,
    total: rows.length,
    summary: { running: 1, waiting: 1, unread: 2, open: 3 },
    summaryByProvider: {
      antigravity: { count: 4 },
      claude: { count: 4 }
    },
    filter: { statuses: [], tabStates: [], activeOnly: false },
    collapsed: {
      accounts: {
        'antigravity:personal@example.com': true,
        'claude:claude-alt@example.com': true
      }
    }
  };

  const threadMessages = [
    {
      id: 'm1',
      role: 'user',
      ts: now - 60000,
      text: 'Make sure THEO PWA matches the VS Code extension pixel for pixel with `--until`.'
    },
    {
      id: 'm2',
      role: 'assistant',
      ts: now - 10000,
      text: [
        '## Visual & Structural Alignment',
        '',
        'Updated `js/sidebar.js`, `css/theo.css`, and `index.html` for 1:1 Graphite parity.',
        '',
        '### Key Checks',
        '- Stacked vertical account reorder arrows (`up`/`down`) inside 15px column',
        '- Inline code pills and borderless tables (`#121314` reading area, `#191A1B` sidebar)',
        '',
        '```python',
        'print("ok")',
        '```',
        '',
        '#### Verification Matrix',
        '| Surface | Extension | PWA |',
        '|---|---|---|',
        '| Sidebar | `#191A1B` | `#191A1B` |',
        '| Session row | `28px` | `28px` |'
      ].join('\n')
    }
  ];

  return { statePayload, threadMessages };
}

function buildHubHtmlShim() {
  const rawHtml = fs.readFileSync(path.join(HUB_RESOURCES, 'hub.html'), 'utf8');
  const cssVars = `<style>
    :root {
      --vscode-foreground: #CCCCCC;
      --vscode-descriptionForeground: #9D9D9D;
      --vscode-sideBar-background: #191A1B;
      --vscode-sideBarSectionHeader-border: rgba(255, 255, 255, 0.075);
      --vscode-widget-border: rgba(255, 255, 255, 0.075);
      --vscode-list-hoverBackground: rgba(255, 255, 255, 0.08);
      --vscode-toolbar-hoverBackground: rgba(255, 255, 255, 0.14);
      --vscode-list-activeSelectionBackground: rgba(255, 255, 255, 0.14);
      --vscode-list-activeSelectionForeground: #EDEDED;
      --vscode-badge-background: #3B82F6;
      --vscode-badge-foreground: #111114;
      --vscode-input-background: #1F2021;
      --vscode-input-foreground: #CCCCCC;
      --vscode-input-border: rgba(255, 255, 255, 0.075);
      --vscode-menu-background: #1F2021;
      --vscode-menu-foreground: #CCCCCC;
      --vscode-menu-border: #303134;
      --vscode-menu-selectionBackground: #3B82F6;
      --vscode-menu-selectionForeground: #111114;
      --vscode-progressBar-background: #3B82F6;
      --vscode-textLink-foreground: #4DAAFC;
      --vscode-errorForeground: #F85149;
      --vscode-focusBorder: #3B82F6;
      --vscode-chat-font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, Roboto, sans-serif;
      --vscode-chat-font-size: 13px;
    }
  </style>
  <script>
    window.acquireVsCodeApi = () => ({
      getState: () => window.__hubVscodeState || {},
      setState: (s) => { window.__hubVscodeState = s; },
      postMessage: (m) => {
        (window.__hubSentMessages ||= []).push(m);
        if (m && m.action === 'ready') window.__hubReady = true;
      }
    });
  </script>`;
  return rawHtml
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/i, '')
    .replace('href="{{css}}"', 'href="/hub.css"')
    .replace('nonce="{{nonce}}" src="{{js}}"', 'src="/hub.js"')
    .replace('<body>', '<body class="vscode-dark">')
    .replace('</head>', `${cssVars}</head>`);
}

function buildCompareHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>THEO Extension vs PWA Parity</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0c0d0e; overflow: hidden; display: flex; }
    .pane-hub { width: 300px; height: 100%; border-right: 1px solid #2b2d30; flex: 0 0 300px; display: flex; flex-direction: column; }
    .pane-pwa { flex: 1 1 0; height: 100%; min-width: 0; display: flex; flex-direction: column; }
    iframe { width: 100%; height: 100%; border: none; display: block; background: #191A1B; }
  </style>
</head>
<body>
  <div class="pane-hub"><iframe id="frame-hub" src="/hub"></iframe></div>
  <div class="pane-pwa"><iframe id="frame-pwa" src="/?nosse=1&tab=chat"></iframe></div>
</body>
</html>`;
}

function startParityServer() {
  const fixture = buildParityFixture();
  const hubHtml = buildHubHtmlShim();
  const compareHtml = buildCompareHtml();

  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/compare') {
          res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'], 'Cache-Control': 'no-store' });
          res.end(compareHtml);
          return;
        }
        if (u.pathname === '/hub') {
          res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'], 'Cache-Control': 'no-store' });
          res.end(hubHtml);
          return;
        }
        if (u.pathname === '/hub.css' || u.pathname === '/hub.js') {
          const fp = path.join(HUB_RESOURCES, u.pathname.slice(1));
          const ext = path.extname(fp);
          res.writeHead(200, { 'Content-Type': MIME_TYPES[ext], 'Cache-Control': 'no-store' });
          fs.createReadStream(fp).pipe(res);
          return;
        }
        if (u.pathname === '/api/ping') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, service: 'theo-parity-mock', authRequired: false }));
          return;
        }
        if (u.pathname === '/api/state') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, state: fixture.statePayload }));
          return;
        }
        if (u.pathname === '/api/thread') {
          const tid = String(u.searchParams.get('id') || 'sess-run');
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(
            JSON.stringify({
              ok: true,
              thread: {
                id: tid,
                title: 'VS Code Parity Audit & UI Polish',
                provider: 'antigravity',
                messages: fixture.threadMessages
              }
            })
          );
          return;
        }
        let rel = decodeURIComponent(u.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const fp = path.resolve(THEO_ROOT, '.' + rel);
        if (!fp.startsWith(THEO_ROOT) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(fp).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(fp).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port, fixture }));
    srv.on('error', reject);
  });
}

async function runParity() {
  if (!fs.existsSync(path.join(HUB_RESOURCES, 'hub.html'))) {
    throw new Error(`Extension resources missing at ${HUB_RESOURCES}`);
  }
  const args = process.argv.slice(2);
  const ssIdx = args.indexOf('--screenshot');
  const screenshotPath = ssIdx >= 0 && args[ssIdx + 1] ? path.resolve(args[ssIdx + 1]) : '';

  const { srv, port, fixture } = await startParityServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const os = require('os');
  const lightSeat = await (async () => {
    try {
      const { pathToFileURL } = require('node:url');
      const candidates = [
        process.env.ISABI_APP_SRC ? path.join(process.env.ISABI_APP_SRC, 'build', '_browser_slot.mjs') : '',
        path.join(__dirname, '..', '..', 'isabi-app', 'build', '_browser_slot.mjs'),
        path.join(os.homedir(), 'bhfirms', 'isabi-app', 'build', '_browser_slot.mjs')
      ].filter(Boolean);
      const slotPath = candidates.find((p) => fs.existsSync(p));
      if (!slotPath) return { entered: false, leaveSync() {} };
      const mod = await import(pathToFileURL(slotPath).href);
      return typeof mod.enterLightSuiteSync === 'function'
        ? mod.enterLightSuiteSync({ label: 'theo-vscode-parity', priority: false })
        : { entered: false, leaveSync() {} };
    } catch {
      return { entered: false, leaveSync() {} };
    }
  })();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-parity-edge-'));

  const { srv: cdpProbeSrv, port: reservedPort } = await new Promise((resolve, reject) => {
    const net = require('net');
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve({ srv: null, port: p }));
    });
    s.on('error', reject);
  });
  void cdpProbeSrv;

  const edgeProc = spawn(
    findEdgeBinary(),
    [
      '--headless=new',
      `--remote-debugging-port=${reservedPort}`,
      `--user-data-dir=${userDataDir}`,
      '--enable-automation',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--mute-audio',
      'about:blank'
    ],
    { stdio: 'ignore', windowsHide: true }
  );

  let cdp = null;
  try {
    const versionInfo = await waitForJson(`http://127.0.0.1:${reservedPort}/json/version`);
    cdp = new CdpSession(versionInfo.webSocketDebuggerUrl);
    await cdp.connect();

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const pageErrors = [];
    cdp.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.method === 'Runtime.exceptionThrown') {
        pageErrors.push(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || 'err');
      }
    });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1740, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

    const cachePayload = {
      updatedAt: Date.now(),
      state: fixture.statePayload,
      threads: {
        'sess-run': { id: 'sess-run', title: 'VS Code Parity Audit & UI Polish', provider: 'antigravity', messages: fixture.threadMessages }
      }
    };
    const seedPrefs = {
      theme: 'dark',
      themeUserSet: true,
      palette: 'graphite',
      lastDarkPalette: 'graphite',
      sidebarCollapsed: false,
      sidebarFilter: 'all',
      sidebarProvider: 'all',
      openEditorTabs: ['sess-run', 'sess-wait', 'sess-boxmind'],
      selectedThreadId: 'sess-run',
      composerMode: 'reply',
      desktopWorkbenchBootV92: true,
      customBridgeUrl: baseUrl,
      activeTab: 'chat',
      sound: false
    };

    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source: `
          window.__THEO_HEADLESS_TEST = true;
          try {
            if (location.pathname !== '/hub' && location.pathname !== '/compare') {
              window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
              localStorage.setItem('theo_remote_cache_v3', ${JSON.stringify(JSON.stringify(cachePayload))});
              localStorage.setItem('theo_remote_prefs_v1', ${JSON.stringify(JSON.stringify(seedPrefs))});
            }
          } catch {}
        `
      },
      sessionId
    );

    const evalJs = async (expression) => {
      const res = await cdp.send(
        'Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true },
        sessionId
      );
      if (res.exceptionDetails) {
        throw new Error(`Parity eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      }
      return res.result?.value;
    };

    await cdp.send('Page.navigate', { url: `${baseUrl}/compare` }, sessionId);

    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) {
      await new Promise((r) => setTimeout(r, 120));
      ready = await evalJs(`(() => {
        const fh = document.getElementById('frame-hub');
        const fp = document.getElementById('frame-pwa');
        if (!fh?.contentDocument?.body || !fp?.contentDocument?.body) return false;
        const pwaReady = fp.contentDocument.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length >= 4 &&
          fp.contentDocument.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 4;
        const hubReady = Boolean(fh.contentWindow.__hubReady && fh.contentDocument.getElementById('account-cards-list'));
        return pwaReady && hubReady;
      })()`).catch(() => false);
    }
    assert.strictEqual(ready, true, 'Both Hub and PWA iframes must finish rendering');

    await evalJs(`((payload) => {
      const fh = document.getElementById('frame-hub');
      const fp = document.getElementById('frame-pwa');
      fh.contentWindow.postMessage({ type: 'state', seq: 1, ...payload }, '*');
      fp.contentWindow.dispatchEvent(new Event('focus'));
      return true;
    })(${JSON.stringify(fixture.statePayload)})`);

    let hubHydrated = false;
    for (let i = 0; i < 60 && !hubHydrated; i++) {
      await new Promise((r) => setTimeout(r, 80));
      hubHydrated = await evalJs(`(() => {
        const hd = document.getElementById('frame-hub').contentDocument;
        const pd = document.getElementById('frame-pwa').contentDocument;
        return hd.querySelectorAll('.provider-card').length === 4 &&
          hd.querySelectorAll('.session-item').length >= 4 &&
          Boolean(pd.getElementById('rail-conn-btn')?.hidden);
      })()`);
    }
    if (!hubHydrated) {
      const diag = await evalJs(`(() => {
        const hd = document.getElementById('frame-hub').contentDocument;
        const hw = document.getElementById('frame-hub').contentWindow;
        return {
          cards: hd.querySelectorAll('.provider-card').length,
          rows: hd.querySelectorAll('.session-item').length,
          sent: hw.__hubSentMessages,
          bodyLen: hd.body.innerHTML.length,
          listHtml: hd.getElementById('list')?.innerHTML?.slice(0, 300) || ''
        };
      })()`);
      throw new Error(`Hub hydration diag: ${JSON.stringify(diag)} | errors: ${JSON.stringify(pageErrors)}`);
    }
    await new Promise((r) => setTimeout(r, 180));

    if (screenshotPath) {
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.writeFileSync(screenshotPath, Buffer.from(shot.data, 'base64'));
      await evalJs(`(() => {
        const hd = document.getElementById('frame-hub').contentDocument;
        const pd = document.getElementById('frame-pwa').contentDocument;
        hd.documentElement.scrollTop = 420;
        const side = pd.getElementById('ide-explorer-sidebar');
        if (side) side.scrollTop = 420;
        return true;
      })()`);
      await new Promise((r) => setTimeout(r, 80));
      const sessPath = screenshotPath.replace(/\.png$/i, '.sessions.png');
      const shotSess = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.writeFileSync(sessPath, Buffer.from(shotSess.data, 'base64'));
      await evalJs(`(() => {
        const hd = document.getElementById('frame-hub').contentDocument;
        const pd = document.getElementById('frame-pwa').contentDocument;
        hd.documentElement.scrollTop = 0;
        const side = pd.getElementById('ide-explorer-sidebar');
        if (side) side.scrollTop = 0;
        return true;
      })()`);
      await new Promise((r) => setTimeout(r, 60));
      console.log(`[SCREENSHOT] Saved side-by-side renders to ${screenshotPath} & ${sessPath}`);
    }

    const report = await evalJs(`(() => {
      const hd = document.getElementById('frame-hub').contentDocument;
      const hw = document.getElementById('frame-hub').contentWindow;
      const pd = document.getElementById('frame-pwa').contentDocument;
      const pw = document.getElementById('frame-pwa').contentWindow;
      const rgbNums = (c) => (String(c).match(/-?\\d*\\.?\\d+/g) || []).slice(0, 3).map(Number);
      const maxRgbDiff = (a, b) => {
        const va = rgbNums(a), vb = rgbNums(b);
        return (va.length === 3 && vb.length === 3) ? Math.max(...va.map((v, i) => Math.abs(v - vb[i]))) : 999;
      };
      const isShown = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = el.ownerDocument.defaultView.getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      };

      const hubSidebarBg = hw.getComputedStyle(hd.body).backgroundColor;
      const pwaSideEl = pd.getElementById('ide-explorer-sidebar');
      const pwaSidebarBg = pw.getComputedStyle(pwaSideEl).backgroundColor;
      const pwaObsBg = pw.getComputedStyle(pd.getElementById('chat-stream') || pd.querySelector('.view-pane.chat-pane-layout.active')).backgroundColor;

      const hubRow = hd.querySelector('.session-item');
      const pwaRow = pd.querySelector('#ide-sidebar-tree .ide-tree-row');
      const hubGrp = hd.querySelector('.group-header');
      const pwaGrp = pd.querySelector('#ide-sidebar-tree .ide-tree-group-hdr');
      const hubTask = hd.querySelector('.bg-task-row');
      const pwaTask = pd.querySelector('#ide-sidebar-bgtasks .ide-bg-row');
      const hubProvTab = hd.querySelector('#provider-bar .provider-tab');
      const pwaProvBar = pd.getElementById('ide-provider-bar');
      const pwaProvTabs = [...pd.querySelectorAll('#ide-provider-bar .ide-provider-tab')];

      // Account & Usage single-line header + Quiet pill parity (Hub & PWA)
      const hubAcctHdr = hd.querySelector('.section-header');
      const hubAcctToggle = hubAcctHdr?.querySelector('.section-toggle[data-section="usage"]');
      const hubAcctLabel = hubAcctToggle?.querySelector('.section-label');
      const hubAcctActions = hubAcctHdr?.querySelector('.section-header-actions');
      const hubAcctCount = hd.getElementById('accounts-count-pill');
      const hubQuietBtn = hd.getElementById('quiet-host-btn');
      const prevHubOverflowY = hd.documentElement.style.overflowY;
      hd.documentElement.style.overflowY = 'scroll';
      const hubAcctHdrH = hubAcctHdr ? Math.round(hubAcctHdr.getBoundingClientRect().height) : 0;
      const hubAcctHdrWrapDelta =
        hubAcctToggle && hubAcctActions
          ? Math.abs(Math.round(hubAcctToggle.getBoundingClientRect().top) - Math.round(hubAcctActions.getBoundingClientRect().top))
          : 99;
      const hubAcctLabelClipped = hubAcctLabel ? hubAcctLabel.scrollWidth > hubAcctLabel.clientWidth + 1 : true;
      const hubAcctCountHiddenOpen = !isShown(hubAcctCount);
      hd.documentElement.style.overflowY = prevHubOverflowY;

      const pwaAcctSec = pd.getElementById('ide-sec-accounts');
      const pwaAcctSum = pwaAcctSec?.querySelector(':scope > summary.ide-side-summary');
      const pwaAcctLeft = pwaAcctSum?.querySelector('.ide-side-summary-left');
      const pwaAcctLabel = pwaAcctLeft?.querySelector('span:not(.ide-chevron):not(.ide-side-count)');
      const pwaAcctRight = pwaAcctSum?.querySelector('.ide-side-summary-right');
      const pwaAcctCount = pd.getElementById('ide-accounts-count');
      const pwaQuietBtn = pd.getElementById('ide-quiet-host-btn');
      const pwaAcctHdrH = pwaAcctSum ? Math.round(pwaAcctSum.getBoundingClientRect().height) : 0;
      const pwaAcctHdrWrapDelta =
        pwaAcctLeft && pwaAcctRight
          ? Math.abs(Math.round(pwaAcctLeft.getBoundingClientRect().top) - Math.round(pwaAcctRight.getBoundingClientRect().top))
          : 99;
      const pwaAcctLabelClipped = pwaAcctLabel ? pwaAcctLabel.scrollWidth > pwaAcctLabel.clientWidth + 1 : true;
      const pwaAcctCountHiddenOpen = !isShown(pwaAcctCount);

      const searchActionsEl = hd.querySelector('.search-actions');
      const hubToolbarBtns = ['filter-button', 'active-toggle', 'smart-fold-toggle', 'new-group'].map((id) => hd.getElementById(id));
      const hubToolbarTops = hubToolbarBtns.filter(Boolean).map((b) => Math.round(b.getBoundingClientRect().top));
      const hubToolbarScrollX = Boolean(searchActionsEl && searchActionsEl.scrollWidth > searchActionsEl.clientWidth);
      const hubIconBtns = ['smart-fold-toggle', 'new-group'].map((id) => {
        const b = hd.getElementById(id);
        const r = b ? b.getBoundingClientRect() : null;
        return {
          id,
          width: r ? Math.round(r.width) : 0,
          height: r ? Math.round(r.height) : 0,
          text: b ? b.textContent.trim() : '',
          hasSvg: Boolean(b && b.querySelector('svg')),
          hasTip: Boolean(b && b.dataset && b.dataset.tip),
          hasTitle: Boolean(b && b.hasAttribute('title'))
        };
      });
      const hubActiveText = (hd.getElementById('active-toggle')?.textContent || '').replace(/\s+/g, ' ').trim();

      const hubRunDot = hd.querySelector('.status-dot.running');
      const pwaRunDot = pd.querySelector('#ide-sidebar-tree .ide-dot.working');
      const hubWaitDot = hd.querySelector('.status-dot.waiting');
      const pwaWaitDot = pd.querySelector('#ide-sidebar-tree .ide-dot.waiting');
      const hubUnreadDot = hd.querySelector('.status-dot.unread');
      const pwaUnreadDot = pd.querySelector('#ide-sidebar-tree .ide-dot.unread');
      const pwaClosedDot = pd.querySelector('#ide-sidebar-tree .ide-dot.closed');

      const pwaGroupPills = [...pd.querySelectorAll('#ide-sidebar-tree .ide-tree-group-hdr')].map((hdr) => {
        const p = hdr.querySelector('.ide-group-pill');
        return p ? Math.round(hdr.getBoundingClientRect().right - p.getBoundingClientRect().right) : 999;
      });
      const pwaIdleCards = [...pd.querySelectorAll('#ide-sidebar-accounts .ide-acct-card:not(.is-active)')];
      const pwaIdleCollapsedCount = pwaIdleCards.filter((c) => c.classList.contains('collapsed')).length;

      const moveDual = pd.querySelector('#ide-sidebar-accounts .ide-acct-move-group.dual');
      const moveBtns = moveDual ? [...moveDual.querySelectorAll('button')] : [];
      const moveDualBox = moveDual ? moveDual.getBoundingClientRect() : null;
      const moveBtnRects = moveBtns.map((b) => {
        const origDisp = b.style.display;
        b.style.display = 'inline-flex';
        const rr = b.getBoundingClientRect();
        b.style.display = origDisp;
        return { top: rr.top, bottom: rr.bottom, height: rr.height };
      });

      const filterStripEl = pd.getElementById('ide-sidebar-filters');
      const filterStripRect = filterStripEl ? filterStripEl.getBoundingClientRect() : null;
      const filterChips = [...pd.querySelectorAll('#ide-sidebar-filters .ide-fchip')].filter(isShown).map((c) => ({
        text: c.textContent.trim(),
        top: Math.round(c.getBoundingClientRect().top),
        right: Math.round(c.getBoundingClientRect().right),
        bottom: Math.round(c.getBoundingClientRect().bottom)
      }));
      const hideDesktopEl = pd.getElementById('ide-hide-desktop-chip');

      const footBtns = [...pd.querySelectorAll('#ide-sidebar-footer .ide-foot-btn')].map((b) => {
        const lbl = b.querySelector('.ide-foot-lbl');
        const svg = b.querySelector('svg');
        return {
          label: lbl ? lbl.textContent.trim() : '',
          lblVisible: isShown(lbl),
          hasSvg: Boolean(svg && isShown(svg)),
          lblBelowSvg: Boolean(svg && lbl && lbl.getBoundingClientRect().top >= svg.getBoundingClientRect().bottom - 2)
        };
      });

      const bannedGlyphs = ['⋯', '⇄', '■', '↑', '↓', '×', '✎', '↩', '✕', '●', '◈', '▪'];
      const glyphViolations = [];
      const checkBtnScope = [
        ...pd.querySelectorAll('#ide-explorer-sidebar button, #ide-editor-tabs button, #btn-chat-more, #btn-toggle-composer-route, #ide-bgtasks-stop-all, #btn-close-inspector')
      ];
      for (const btn of checkBtnScope) {
        if (btn.id === 'btn-composer-mention' || btn.id === 'btn-composer-slash') continue;
        const txt = String(btn.textContent || '');
        for (const g of bannedGlyphs) {
          if (txt.includes(g)) glyphViolations.push({ id: btn.id || btn.className, glyph: g, txt: txt.trim() });
        }
      }

      const activeTab = pd.querySelector('#ide-editor-tabs .ide-editor-tab.active');
      const chatHeaderMain = pd.querySelector('#view-chat .chat-header-main');
      const h2 = pd.querySelector('#chat-stream .md-h2');
      const h3 = pd.querySelector('#chat-stream .md-h3');
      const h4 = pd.querySelector('#chat-stream .md-h4');
      const tableWrap = pd.querySelector('#chat-stream .md-table-wrap');
      const inlineCode = pd.querySelector('#chat-stream .turn-bubble.assistant .turn-text code:not(pre code)') || pd.querySelector('#chat-stream .turn-text code:not(pre code)');
      const userTurnMetaCount = pd.querySelectorAll('#chat-stream .turn-bubble.user .user-turn-meta, #chat-stream .turn-bubble.user .user-turn-time').length;
      const userBubbleEl = pd.querySelector('#chat-stream .turn-bubble.user');
      const userFootEl = pd.querySelector('#chat-stream .turn-foot-user');
      const userInlineCodeCount = pd.querySelectorAll('#chat-stream .turn-bubble.user .md-inline-code').length;
      const codeBlockHead = pd.querySelector('#chat-stream .md-code-block .md-code-head');
      const codeLangText = (codeBlockHead?.querySelector('.code-lang-lbl')?.textContent || '').trim();
      const hasCodeWrapBtn = Boolean(codeBlockHead?.querySelector('[data-wrap-code-block]'));
      const hasCodeCopyBtn = Boolean(codeBlockHead?.querySelector('[data-copy-code-block]'));
      const compBox = pd.getElementById('composer-box');
      const compFooterBar = pd.querySelector('.composer-footer-bar');
      const compFooterBtns = compFooterBar
        ? [...compFooterBar.querySelectorAll('button')].filter(isShown)
        : [];
      const compFooterTops = compFooterBtns.map((b) => Math.round(b.getBoundingClientRect().top));
      const voiceBtn = pd.getElementById('btn-composer-voice');
      const sendBtn = pd.getElementById('composer-send-btn');
      const voiceRect = voiceBtn ? voiceBtn.getBoundingClientRect() : null;
      const sendRect = sendBtn ? sendBtn.getBoundingClientRect() : null;
      const plusMenu = pd.getElementById('composer-plus-menu');
      const mentionInPlus = Boolean(plusMenu && plusMenu.querySelector('#btn-composer-mention'));
      const slashInPlus = Boolean(plusMenu && plusMenu.querySelector('#btn-composer-slash'));
      const mentionInFooterLeft = Boolean(pd.querySelector('.composer-footer-left #btn-composer-mention'));
      const slashInFooterLeft = Boolean(pd.querySelector('.composer-footer-left #btn-composer-slash'));
      const userFootBelow = Boolean(
        userBubbleEl &&
          userFootEl &&
          userFootEl.getBoundingClientRect().top >= userBubbleEl.getBoundingClientRect().bottom - 1
      );
      const qSubmitBtn = pd.querySelector('#ide-sidebar-questions .sb-q-btn.primary');
      const activeTabCs = activeTab ? pw.getComputedStyle(activeTab) : null;
      const codeCs = inlineCode ? pw.getComputedStyle(inlineCode) : null;
      const codeRgb = codeCs ? rgbNums(codeCs.color) : [];
      const codeSpread = codeRgb.length === 3 ? Math.max(...codeRgb) - Math.min(...codeRgb) : 0;

      const hubActivePills = [...hd.querySelectorAll('#account-cards-list .account-nick-pill.is-active')];
      const pwaActivePills = [...pd.querySelectorAll('#ide-sidebar-accounts .ide-acct-role.is-active')];
      const hubActiveDots = hubActivePills.map((p) => {
        const d = p.querySelector('.account-active-dot');
        if (!d) return null;
        const r = d.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), shadow: hw.getComputedStyle(d).boxShadow };
      });
      const pwaActiveDots = pwaActivePills.map((p) => {
        const d = p.querySelector('.ide-acct-active-dot');
        if (!d) return null;
        const r = d.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), shadow: pw.getComputedStyle(d).boxShadow };
      });
      const hubStandbyStyles = [...hd.querySelectorAll('#account-cards-list .account-nick-pill:not(.is-active)')].map((p) => {
        const cs = hw.getComputedStyle(p);
        const bg = rgbNums(cs.backgroundColor);
        const fg = rgbNums(cs.color);
        return {
          bgSpread: bg.length >= 3 ? Math.max(...bg.slice(0, 3)) - Math.min(...bg.slice(0, 3)) : 99,
          fgSpread: fg.length >= 3 ? Math.max(...fg.slice(0, 3)) - Math.min(...fg.slice(0, 3)) : 99
        };
      });
      const pwaStandbyStyles = [...pd.querySelectorAll('#ide-sidebar-accounts .ide-acct-role:not(.is-active)')].map((p) => {
        const cs = pw.getComputedStyle(p);
        const bg = rgbNums(cs.backgroundColor);
        const fg = rgbNums(cs.color);
        return {
          bgSpread: bg.length >= 3 ? Math.max(...bg.slice(0, 3)) - Math.min(...bg.slice(0, 3)) : 99,
          fgSpread: fg.length >= 3 ? Math.max(...fg.slice(0, 3)) - Math.min(...fg.slice(0, 3)) : 99
        };
      });
      const acctPillHeights = [
        ...[...hd.querySelectorAll('#account-cards-list .account-nick-pill, #account-cards-list .account-switch-btn')].map((el) => ({ cls: el.className, h: Math.round(el.getBoundingClientRect().height) })),
        ...[...pd.querySelectorAll('#ide-sidebar-accounts .ide-acct-role, #ide-sidebar-accounts .ide-acct-use-btn')].map((el) => ({ cls: el.className, h: Math.round(el.getBoundingClientRect().height) }))
      ];
      const hubMoveGrp = hd.querySelector('#account-cards-list .account-move-group.dual') || hd.querySelector('#account-cards-list .account-move-group');
      const hubMoveHdr = hubMoveGrp ? hubMoveGrp.closest('.provider-card-header') : null;
      const hubMoveDisplayRest = hubMoveGrp ? hw.getComputedStyle(hubMoveGrp).display : 'missing';
      const hubMoveHdrHRest = hubMoveHdr ? Math.round(hubMoveHdr.getBoundingClientRect().height) : -1;
      let hubMoveHdrHHover = -1;
      if (hubMoveGrp && hubMoveHdr) {
        const prevDisp = hubMoveGrp.style.display;
        hubMoveGrp.style.display = 'inline-flex';
        hubMoveHdrHHover = Math.round(hubMoveHdr.getBoundingClientRect().height);
        hubMoveGrp.style.display = prevDisp;
      }

      const out = {
        hubSidebarBg,
        pwaSidebarBg,
        sidebarBgDiff: maxRgbDiff(hubSidebarBg, pwaSidebarBg),
        pwaObsBg,
        pwaSideWidth: Math.round(pwaSideEl.getBoundingClientRect().width),
        hubScrollX: hd.documentElement.scrollWidth > hd.documentElement.clientWidth,
        pwaScrollX: pwaSideEl.scrollWidth > pwaSideEl.clientWidth,
        hubToolbarTops,
        hubToolbarScrollX,
        hubIconBtns,
        hubActiveText,
        hubRowH: hubRow ? Math.round(hubRow.getBoundingClientRect().height) : 0,
        pwaRowH: pwaRow ? Math.round(pwaRow.getBoundingClientRect().height) : 0,
        hubGrpH: hubGrp ? Math.round(hubGrp.getBoundingClientRect().height) : 0,
        pwaGrpH: pwaGrp ? Math.round(pwaGrp.getBoundingClientRect().height) : 0,
        hubTaskH: hubTask ? Math.round(hubTask.getBoundingClientRect().height) : 0,
        pwaTaskH: pwaTask ? Math.round(pwaTask.getBoundingClientRect().height) : 0,
        pwaProvBarVisible: isShown(pwaProvBar),
        pwaProvTabsCount: pwaProvTabs.filter(isShown).length,
        hubProvTabH: hubProvTab ? Math.round(hubProvTab.getBoundingClientRect().height) : 0,
        pwaProvTabH: pwaProvTabs[0] ? Math.round(pwaProvTabs[0].getBoundingClientRect().height) : 0,
        runDotMatch: maxRgbDiff(hw.getComputedStyle(hubRunDot).backgroundColor, pw.getComputedStyle(pwaRunDot).backgroundColor),
        waitDotMatch: maxRgbDiff(hw.getComputedStyle(hubWaitDot).backgroundColor, pw.getComputedStyle(pwaWaitDot).backgroundColor),
        unreadDotMatch: maxRgbDiff(hw.getComputedStyle(hubUnreadDot).backgroundColor, pw.getComputedStyle(pwaUnreadDot).backgroundColor),
        unreadDotShown: isShown(pwaUnreadDot),
        closedDotHidden: Boolean(pwaClosedDot && pw.getComputedStyle(pwaClosedDot).display === 'none'),
        pwaGroupPills,
        pwaIdleCardCount: pwaIdleCards.length,
        pwaIdleCollapsedCount,
        moveDualCount: moveBtns.length,
        moveDualWidth: moveDualBox ? Math.round(moveDualBox.width) : 0,
        moveBtnRects,
        filterChips,
        filterStripScrollX: Boolean(filterStripEl && filterStripEl.scrollWidth > filterStripEl.clientWidth),
        filterStripRight: filterStripRect ? Math.round(filterStripRect.right) : 0,
        hideDesktopShown: isShown(hideDesktopEl),
        hideDesktopParentClass: hideDesktopEl ? hideDesktopEl.parentElement.className : '',
        hideDesktopInFilters: Boolean(hideDesktopEl && pd.getElementById('ide-sidebar-filters').contains(hideDesktopEl)),
        footBtns,
        glyphViolations,
        activeTabBg: activeTabCs ? activeTabCs.backgroundColor : '',
        activeTabTopWidth: activeTabCs ? activeTabCs.borderTopWidth : '',
        activeTabTopColor: activeTabCs ? activeTabCs.borderTopColor : '',
        chatHeaderMainHidden: Boolean(chatHeaderMain && pw.getComputedStyle(chatHeaderMain).display === 'none'),
        ctxInComposer: isShown(pd.querySelector('.composer-footer-bar #btn-ctx-window')),
        railConnVisible: isShown(pd.getElementById('rail-conn-btn')),
        h2Size: h2 ? parseFloat(pw.getComputedStyle(h2).fontSize) : 0,
        h3Size: h3 ? parseFloat(pw.getComputedStyle(h3).fontSize) : 0,
        h4Size: h4 ? parseFloat(pw.getComputedStyle(h4).fontSize) : 0,
        tableBorder: tableWrap ? pw.getComputedStyle(tableWrap).borderTopStyle : '',
        codeBg: codeCs ? codeCs.backgroundColor : '',
        codeBorder: codeCs ? codeCs.borderTopStyle : '',
        codeRgb,
        codeSpread,
        qSubmitBg: qSubmitBtn ? pw.getComputedStyle(qSubmitBtn).backgroundColor : '',
        hubActiveDots,
        pwaActiveDots,
        hubSeparateActiveCount: hd.querySelectorAll('#account-cards-list .account-active-pill').length,
        pwaSeparateActiveCount: pd.querySelectorAll('#ide-sidebar-accounts .ide-acct-live-pill').length,
        hubStandbyStyles,
        pwaStandbyStyles,
        acctPillHeights,
        hubMoveDisplayRest,
        hubMoveHdrShift: hubMoveHdrHRest >= 0 && hubMoveHdrHHover >= 0 ? Math.abs(hubMoveHdrHHover - hubMoveHdrHRest) : 99,
        hubAcctHdrH,
        hubAcctHdrWrapDelta,
        hubAcctLabelClipped,
        hubAcctCountHiddenOpen,
        hubAcctCountShownClosed: false,
        hubQuietShown: isShown(hubQuietBtn),
        hubQuietHasSvg: Boolean(hubQuietBtn && hubQuietBtn.querySelector('svg.quiet-ico')),
        hubQuietText: (hubQuietBtn?.textContent || '').replace(/\s+/g, ' ').trim(),
        hubQuietTip: String(hubQuietBtn?.dataset?.tip || ''),
        hubQuietHasTitle: Boolean(hubQuietBtn && hubQuietBtn.hasAttribute('title')),
        pwaAcctHdrH,
        pwaAcctHdrWrapDelta,
        pwaAcctLabelClipped,
        pwaAcctCountHiddenOpen,
        pwaAcctCountShownClosed: false,
        pwaQuietShown: isShown(pwaQuietBtn),
        pwaQuietHasSvg: Boolean(pwaQuietBtn && pwaQuietBtn.querySelector('svg.quiet-ico')),
        pwaQuietText: (pwaQuietBtn?.textContent || '').replace(/\s+/g, ' ').trim(),
        pwaQuietTip: String(pwaQuietBtn?.dataset?.microTip || ''),
        pwaQuietHasTitle: Boolean(pwaQuietBtn && pwaQuietBtn.hasAttribute('title')),
        userTurnMetaCount,
        userFootBelow,
        userInlineCodeCount,
        codeLangText,
        hasCodeWrapBtn,
        hasCodeCopyBtn,
        composerBoxH: compBox ? Math.round(compBox.getBoundingClientRect().height) : 999,
        compFooterTops,
        voiceShown: isShown(voiceBtn),
        voiceLeftOfSend: Boolean(voiceRect && sendRect && voiceRect.right <= sendRect.left + 1),
        sendBtnW: sendRect ? Math.round(sendRect.width) : 0,
        sendBtnH: sendRect ? Math.round(sendRect.height) : 0,
        sendBtnRadius: sendBtn ? pw.getComputedStyle(sendBtn).borderTopLeftRadius : '',
        mentionInPlus,
        slashInPlus,
        mentionInFooterLeft,
        slashInFooterLeft
      };
      if (hubAcctToggle) hubAcctToggle.click();
      out.hubAcctCountShownClosed = isShown(hd.getElementById('accounts-count-pill'));
      if (hubAcctToggle) hubAcctToggle.click();
      if (pwaAcctSec) pwaAcctSec.open = false;
      out.pwaAcctCountShownClosed = isShown(pd.getElementById('ide-accounts-count'));
      if (pwaAcctSec) pwaAcctSec.open = true;
      return out;
    })()`);

    function validateParity(r) {
      assert.strictEqual(r.pwaSideWidth, 300, `PWA sidebar width must be 300px (got ${r.pwaSideWidth})`);
      assert.ok(r.sidebarBgDiff <= 3, `Sidebar bg drift vs Hub: ${r.hubSidebarBg} vs ${r.pwaSidebarBg}`);
      assert.strictEqual(r.hubScrollX, false, 'Hub sidebar must not scroll horizontally');
      assert.strictEqual(r.pwaScrollX, false, 'PWA sidebar must not scroll horizontally');
      assert.strictEqual(r.hubToolbarTops.length, 4, `Hub .search-actions must have 4 toolbar buttons (got ${r.hubToolbarTops.length})`);
      assert.ok(
        Math.max(...r.hubToolbarTops) - Math.min(...r.hubToolbarTops) <= 1,
        `Hub .search-actions toolbar wrapped onto multiple lines: tops=${JSON.stringify(r.hubToolbarTops)}`
      );
      assert.strictEqual(r.hubToolbarScrollX, false, 'Hub .search-actions toolbar must not overflow horizontally');
      for (const ib of r.hubIconBtns) {
        assert.strictEqual(ib.width, 26, `Hub #${ib.id} width must be 26px (got ${ib.width})`);
        assert.strictEqual(ib.height, 26, `Hub #${ib.id} height must be 26px (got ${ib.height})`);
        assert.strictEqual(ib.text, '', `Hub #${ib.id} must be icon-only with no visible text (got "${ib.text}")`);
        assert.strictEqual(ib.hasSvg, true, `Hub #${ib.id} must contain an SVG icon`);
        assert.strictEqual(ib.hasTip, true, `Hub #${ib.id} must carry a data-tip tooltip`);
        assert.strictEqual(ib.hasTitle, false, `Hub #${ib.id} must not use native title=`);
      }
      assert.strictEqual(r.hubActiveText, 'Active · 2', `At 300px Hub #active-toggle must display "Active · 2" excluding idle unread rows (got "${r.hubActiveText}")`);
      assert.strictEqual(r.hubRowH, 28, `Hub session row must be 28px (got ${r.hubRowH})`);
      assert.strictEqual(r.pwaRowH, 28, `PWA session row must be 28px (got ${r.pwaRowH})`);
      assert.strictEqual(r.hubGrpH, 26, `Hub group header must be 26px (got ${r.hubGrpH})`);
      assert.strictEqual(r.pwaGrpH, 26, `PWA group header must be 26px (got ${r.pwaGrpH})`);
      assert.strictEqual(r.hubTaskH, 26, `Hub side-task row must be 26px (got ${r.hubTaskH})`);
      assert.strictEqual(r.pwaTaskH, 26, `PWA side-task row must be 26px (got ${r.pwaTaskH})`);
      assert.strictEqual(r.hubAcctHdrH, 26, `Hub Account & usage header must stay one 26px line (got ${r.hubAcctHdrH})`);
      assert.ok(r.hubAcctHdrWrapDelta <= 2, `Hub Account & usage header wrapped onto two lines (delta=${r.hubAcctHdrWrapDelta}px)`);
      assert.strictEqual(r.hubAcctLabelClipped, false, 'Hub ACCOUNT & USAGE label must not clip with scrollbar');
      assert.strictEqual(r.hubAcctCountHiddenOpen, true, 'Hub #accounts-count-pill must be hidden while expanded');
      assert.strictEqual(r.hubAcctCountShownClosed, true, 'Hub #accounts-count-pill must show while collapsed');
      assert.strictEqual(r.hubQuietShown, true, 'Hub #quiet-host-btn must be visible');
      assert.strictEqual(r.hubQuietHasSvg, true, 'Hub #quiet-host-btn must contain svg.quiet-ico');
      assert.strictEqual(r.hubQuietText, 'Quiet', `Hub #quiet-host-btn must render compact "Quiet" (got "${r.hubQuietText}")`);
      assert.ok(r.hubQuietTip.includes('AC 84%'), `Hub #quiet-host-btn tip must keep AC 84% (got "${r.hubQuietTip}")`);
      assert.strictEqual(r.hubQuietHasTitle, false, 'Hub #quiet-host-btn must not use native title=');
      assert.strictEqual(r.pwaAcctHdrH, 28, `PWA Account & Usage header must stay one 28px line (got ${r.pwaAcctHdrH})`);
      assert.ok(r.pwaAcctHdrWrapDelta <= 2, `PWA Account & Usage header wrapped onto two lines (delta=${r.pwaAcctHdrWrapDelta}px)`);
      assert.strictEqual(r.pwaAcctLabelClipped, false, 'PWA ACCOUNT & USAGE label must not clip');
      assert.strictEqual(r.pwaAcctCountHiddenOpen, true, 'PWA #ide-accounts-count must be hidden while expanded');
      assert.strictEqual(r.pwaAcctCountShownClosed, true, 'PWA #ide-accounts-count must show while collapsed');
      assert.strictEqual(r.pwaQuietShown, true, 'PWA #ide-quiet-host-btn must be visible');
      assert.strictEqual(r.pwaQuietHasSvg, true, 'PWA #ide-quiet-host-btn must contain svg.quiet-ico');
      assert.strictEqual(r.pwaQuietText, 'Quiet', `PWA #ide-quiet-host-btn must render compact "Quiet" (got "${r.pwaQuietText}")`);
      assert.ok(r.pwaQuietTip.includes('AC 84%'), `PWA #ide-quiet-host-btn micro-tip must keep AC 84% (got "${r.pwaQuietTip}")`);
      assert.strictEqual(r.pwaQuietHasTitle, false, 'PWA #ide-quiet-host-btn must not use native title=');
      assert.strictEqual(r.pwaProvBarVisible, true, 'Provider bar must be visible when both providers have sessions');
      assert.strictEqual(r.pwaProvTabsCount, 3, 'Provider bar must show 3 tabs (All, Antigravity, Claude)');
      assert.strictEqual(r.pwaProvTabH, r.hubProvTabH, `PWA provider tab height must match Hub (${r.pwaProvTabH} vs ${r.hubProvTabH})`);
      assert.strictEqual(r.pwaProvTabH, 24, `PWA provider tab must be 24px tall (got ${r.pwaProvTabH})`);
      assert.ok(r.runDotMatch <= 2, `Running dot colour mismatch vs Hub (diff ${r.runDotMatch})`);
      assert.ok(r.waitDotMatch <= 2, `Waiting dot colour mismatch vs Hub (diff ${r.waitDotMatch})`);
      assert.ok(r.unreadDotMatch <= 2, `Unread dot colour mismatch vs Hub (diff ${r.unreadDotMatch})`);
      assert.strictEqual(r.unreadDotShown, true, 'Unread session dot must be visible');
      assert.strictEqual(r.closedDotHidden, true, 'Closed idle read session dot must be hidden');
      for (const pillInset of r.pwaGroupPills) {
        assert.ok(pillInset >= 0 && pillInset <= 12, `Group count pill must sit flush right inside header (inset=${pillInset}px)`);
      }
      assert.strictEqual(r.pwaIdleCardCount, 2, 'Fixture has 2 idle accounts across multi-account providers');
      assert.strictEqual(r.pwaIdleCollapsedCount, 2, `Idle accounts of multi-account providers must start collapsed (got ${r.pwaIdleCollapsedCount}/2)`);
      assert.strictEqual(r.moveDualCount, 2, 'Middle multi-account card must have 2 vertical reorder buttons');
      assert.ok(r.moveBtnRects[1].top >= r.moveBtnRects[0].bottom - 1, 'Dual account reorder arrows must stack vertically');
      assert.strictEqual(r.filterChips.length, 6, `Filter strip must have 6 visible chips (got ${r.filterChips.length})`);
      const chipTops = r.filterChips.map((c) => c.top);
      assert.ok(Math.max(...chipTops) - Math.min(...chipTops) <= 2, `Filter chips wrapped onto multiple rows: tops=${JSON.stringify(chipTops)}`);
      assert.strictEqual(r.filterStripScrollX, false, 'Filter strip must not clip or scroll horizontally');
      for (const chip of r.filterChips) {
        assert.ok(chip.right <= r.filterStripRight + 1, `Filter chip "${chip.text}" clipped horizontally (${chip.right} > ${r.filterStripRight})`);
      }
      assert.strictEqual(r.hideDesktopShown, true, 'Hide Desktop chip must be visible when desktop sessions exist');
      assert.strictEqual(r.hideDesktopInFilters, false, 'Hide Desktop chip must be in SESSIONS header, not #ide-sidebar-filters');
      assert.strictEqual(r.footBtns.length, 6, 'Sidebar footer must have 6 quick-action buttons');
      for (const fb of r.footBtns) {
        assert.strictEqual(fb.lblVisible, true, `Footer label "${fb.label}" must be visible on desktop`);
        assert.strictEqual(fb.hasSvg, true, `Footer button "${fb.label}" must show SVG icon`);
        assert.strictEqual(fb.lblBelowSvg, true, `Footer label "${fb.label}" must sit below icon`);
      }
      assert.deepStrictEqual(r.glyphViolations, [], `Raw text glyphs found in buttons: ${JSON.stringify(r.glyphViolations)}`);
      assert.strictEqual(r.activeTabBg, r.pwaObsBg, `Active Graphite tab must fuse seamlessly with --bg-obsidian (${r.activeTabBg} vs ${r.pwaObsBg})`);
      assert.strictEqual(r.activeTabTopWidth, '1px', `Active Graphite tab must use 1px subtle top border (got ${r.activeTabTopWidth})`);
      assert.notStrictEqual(r.activeTabTopColor, 'rgb(59, 130, 246)', 'Active Graphite tab must not show a bright blue stripe');
      assert.strictEqual(r.chatHeaderMainHidden, true, 'Desktop unified topbar must hide duplicate .chat-header-main breadcrumb row');
      assert.strictEqual(r.ctxInComposer, true, 'Context meter #btn-ctx-window must render inside .composer-footer-bar');
      assert.strictEqual(r.railConnVisible, false, 'Healthy desktop #rail-conn-btn must stay hidden (exception-only)');
      assert.ok(r.h2Size > r.h3Size && r.h3Size > r.h4Size, `Markdown heading hierarchy h2>h3>h4 broken (${r.h2Size}, ${r.h3Size}, ${r.h4Size})`);
      assert.strictEqual(r.tableBorder, 'none', `Graphite markdown tables must be borderless (got ${r.tableBorder})`);
      assert.strictEqual(r.codeBg, 'rgba(0, 0, 0, 0)', `Inline code must have transparent background without grey highlight pill (got ${r.codeBg})`);
      assert.strictEqual(r.codeBorder, 'none', `Inline code must be borderless (got ${r.codeBorder})`);
      assert.ok(
        r.codeRgb.length === 3 && r.codeRgb[0] > r.codeRgb[1] && r.codeRgb[1] > r.codeRgb[2] && r.codeSpread >= 40,
        `Graphite inline code colour must be calm warm sand-amber (rgb=${JSON.stringify(r.codeRgb)}, spread=${r.codeSpread})`
      );
      assert.strictEqual(r.qSubmitBg, 'rgb(59, 130, 246)', `Graphite question submit button must use --steel (got ${r.qSubmitBg})`);
      assert.strictEqual(r.hubActiveDots.length, 2, `Expected 2 active Hub account pills (got ${r.hubActiveDots.length})`);
      assert.strictEqual(r.pwaActiveDots.length, 2, `Expected 2 active PWA account pills (got ${r.pwaActiveDots.length})`);
      for (const dot of [...r.hubActiveDots, ...r.pwaActiveDots]) {
        assert.ok(dot && dot.w === 5 && dot.h === 5 && dot.shadow === 'none', `Active account dot must be crisp 5x5 without box-shadow (got ${JSON.stringify(dot)})`);
      }
      assert.strictEqual(r.hubSeparateActiveCount, 0, 'Multi-account Hub cards must fold Active into name pill (0 separate .account-active-pill)');
      assert.strictEqual(r.pwaSeparateActiveCount, 0, 'Multi-account PWA cards must fold Active into name pill (0 separate .ide-acct-live-pill)');
      assert.ok(r.hubStandbyStyles.length >= 2 && r.pwaStandbyStyles.length >= 2, 'Expected >=2 standby account pills in both Hub and PWA');
      for (const st of [...r.hubStandbyStyles, ...r.pwaStandbyStyles]) {
        assert.ok(st.bgSpread <= 4 && st.fgSpread <= 4, `Standby account pill must be neutral grey (got ${JSON.stringify(st)})`);
      }
      for (const ph of r.acctPillHeights) {
        assert.strictEqual(ph.h, 16, `Sidebar account pill "${ph.cls}" must be 16px tall (got ${ph.h}px)`);
      }
      assert.strictEqual(r.hubMoveDisplayRest, 'none', `Hub account reorder arrows must stay hidden at rest under (hover: hover) (got ${r.hubMoveDisplayRest})`);
      assert.strictEqual(r.hubMoveHdrShift, 0, `Revealing Hub reorder arrows on hover must cause 0px header height shift (got ${r.hubMoveHdrShift}px)`);
      assert.strictEqual(r.userTurnMetaCount, 0, 'User bubble must not render top timestamp inside bubble');
      assert.strictEqual(r.userFootBelow, true, 'User footer timestamp/actions must sit strictly below .turn-bubble.user');
      assert.ok(r.userInlineCodeCount >= 1, 'User turn must render formatted .md-inline-code pills');
      assert.strictEqual(r.codeLangText, 'python', `Code block header must render fence language "python" (got "${r.codeLangText}")`);
      assert.strictEqual(r.hasCodeWrapBtn, true, 'Code block header must render [data-wrap-code-block] toggle');
      assert.strictEqual(r.hasCodeCopyBtn, true, 'Code block header must render [data-copy-code-block] button');
      assert.ok(r.composerBoxH > 0 && r.composerBoxH <= 78, `Idle #composer-box height must be <=78px (got ${r.composerBoxH})`);
      assert.ok(
        r.compFooterTops.length >= 4 && Math.max(...r.compFooterTops) - Math.min(...r.compFooterTops) <= 2,
        `Composer footer bar must stay on 1 single row (tops=${JSON.stringify(r.compFooterTops)})`
      );
      assert.strictEqual(r.voiceShown, true, '#btn-composer-voice must be visible in composer footer');
      assert.strictEqual(r.voiceLeftOfSend, true, '#btn-composer-voice must sit immediately left of #composer-send-btn');
      assert.strictEqual(r.sendBtnW, 26, `#composer-send-btn width must be 26px (got ${r.sendBtnW})`);
      assert.strictEqual(r.sendBtnH, 26, `#composer-send-btn height must be 26px (got ${r.sendBtnH})`);
      assert.strictEqual(r.sendBtnRadius, '999px', `#composer-send-btn must be circular 999px (got ${r.sendBtnRadius})`);
      assert.strictEqual(r.mentionInPlus, true, '#btn-composer-mention must live inside #composer-plus-menu');
      assert.strictEqual(r.slashInPlus, true, '#btn-composer-slash must live inside #composer-plus-menu');
      assert.strictEqual(r.mentionInFooterLeft, false, '#btn-composer-mention must be folded out of .composer-footer-left');
      assert.strictEqual(r.slashInFooterLeft, false, '#btn-composer-slash must be folded out of .composer-footer-left');
    }

    validateParity(report);

    // Verify narrow 240px Hub toolbar keeps "Active · 2" on 1 line with zero overflow
    const narrowToolbarCheck = await evalJs(`(async () => {
      const fh = document.getElementById('frame-hub');
      const hd = fh.contentDocument;
      const hw = fh.contentWindow;
      const origW = fh.style.width;
      fh.style.width = '240px';
      await new Promise((r) => setTimeout(r, 50));
      const sa = hd.querySelector('.search-actions');
      const btns = ['filter-button', 'active-toggle', 'smart-fold-toggle', 'new-group'].map((id) => hd.getElementById(id));
      const tops = btns.filter(Boolean).map((b) => Math.round(b.getBoundingClientRect().top));
      const scrollX = Boolean(sa && sa.scrollWidth > sa.clientWidth);
      const docScrollX = hd.documentElement.scrollWidth > hd.documentElement.clientWidth;
      const activeText = (hd.getElementById('active-toggle')?.textContent || '').replace(/\\s+/g, ' ').trim();
      const clippedNicks = [...hd.querySelectorAll('#account-cards-list .account-nick-text')]
        .filter((el) => el.scrollWidth > el.clientWidth)
        .map((el) => ({ text: el.textContent, scrollW: el.scrollWidth, clientW: el.clientWidth }));
      const acctHdr = hd.querySelector('.section-header');
      const acctTgl = acctHdr?.querySelector('.section-toggle[data-section="usage"]');
      const acctActs = acctHdr?.querySelector('.section-header-actions');
      const acctHdrH = acctHdr ? Math.round(acctHdr.getBoundingClientRect().height) : 0;
      const acctWrapDelta =
        acctTgl && acctActs
          ? Math.abs(Math.round(acctTgl.getBoundingClientRect().top) - Math.round(acctActs.getBoundingClientRect().top))
          : 99;
      const result = {
        tops,
        scrollX,
        docScrollX,
        activeText,
        clippedNicks,
        acctHdrH,
        acctWrapDelta
      };
      fh.style.width = origW;
      await new Promise((r) => setTimeout(r, 50));
      return result;
    })()`);
    assert.strictEqual(narrowToolbarCheck.tops.length, 4, 'Narrow Hub toolbar must still render all 4 buttons');
    assert.ok(
      Math.max(...narrowToolbarCheck.tops) - Math.min(...narrowToolbarCheck.tops) <= 1,
      `Narrow 240px Hub toolbar must stay on 1 line: tops=${JSON.stringify(narrowToolbarCheck.tops)}`
    );
    assert.strictEqual(narrowToolbarCheck.scrollX, false, 'Narrow 240px Hub toolbar must not overflow horizontally');
    assert.strictEqual(narrowToolbarCheck.docScrollX, false, 'Narrow 240px Hub sidebar must not overflow horizontally');
    assert.strictEqual(narrowToolbarCheck.activeText, 'Active · 2', `Narrow 240px Hub toolbar must show "Active · 2" (got "${narrowToolbarCheck.activeText}")`);
    assert.deepStrictEqual(narrowToolbarCheck.clippedNicks, [], `240px narrow Hub sidebar must fit 8-char account pills without clipping: ${JSON.stringify(narrowToolbarCheck.clippedNicks)}`);
    assert.strictEqual(narrowToolbarCheck.acctHdrH, 26, `Narrow 240px Hub Account & usage header must stay 26px (got ${narrowToolbarCheck.acctHdrH})`);
    assert.ok(narrowToolbarCheck.acctWrapDelta <= 2, `Narrow 240px Hub Account & usage header must not wrap (delta=${narrowToolbarCheck.acctWrapDelta})`);

    // Verify clicking #ide-quiet-host-btn toggles Quiet Host without collapsing #ide-sec-accounts
    const pwaQuietClickCheck = await evalJs(`(async () => {
      const pd = document.getElementById('frame-pwa').contentDocument;
      const sec = pd.getElementById('ide-sec-accounts');
      const btn = pd.getElementById('ide-quiet-host-btn');
      if (!sec || !btn) return { found: false };
      const openBefore = sec.open;
      const pressedBefore = btn.getAttribute('aria-pressed');
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      const openAfterOn = sec.open;
      const pressedAfterOn = btn.getAttribute('aria-pressed');
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      const openAfterOff = sec.open;
      const pressedAfterOff = btn.getAttribute('aria-pressed');
      return { found: true, openBefore, pressedBefore, openAfterOn, pressedAfterOn, openAfterOff, pressedAfterOff };
    })()`);
    assert.strictEqual(pwaQuietClickCheck.found, true, '#ide-quiet-host-btn must exist for click verification');
    assert.strictEqual(pwaQuietClickCheck.openBefore, true, '#ide-sec-accounts starts open');
    assert.strictEqual(pwaQuietClickCheck.pressedBefore, 'false', '#ide-quiet-host-btn starts unpressed');
    assert.strictEqual(pwaQuietClickCheck.openAfterOn, true, 'Clicking #ide-quiet-host-btn must keep #ide-sec-accounts open');
    assert.strictEqual(pwaQuietClickCheck.pressedAfterOn, 'true', 'Clicking #ide-quiet-host-btn must toggle aria-pressed="true"');
    assert.strictEqual(pwaQuietClickCheck.openAfterOff, true, 'Second click on #ide-quiet-host-btn must keep #ide-sec-accounts open');
    assert.strictEqual(pwaQuietClickCheck.pressedAfterOff, 'false', 'Second click on #ide-quiet-host-btn must restore aria-pressed="false"');

    // Verify in-place DOM preservation when switching editor tabs (no innerHTML tear-down)
    const tabReuseCheck = await evalJs(`(async () => {
      const pd = document.getElementById('frame-pwa').contentDocument;
      const secondTab = pd.querySelector('#ide-editor-tabs [data-editor-tab-id="sess-wait"]');
      if (!secondTab) return { found: false };
      secondTab.click();
      await new Promise((r) => setTimeout(r, 80));
      const sameDomNode = pd.querySelector('#ide-editor-tabs [data-editor-tab-id="sess-wait"]') === secondTab;
      const nowActive = secondTab.classList.contains('active');
      pd.querySelector('#ide-editor-tabs [data-editor-tab-id="sess-run"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
      return { found: true, sameDomNode, nowActive };
    })()`);
    assert.strictEqual(tabReuseCheck.found, true, 'Second editor tab sess-wait must exist');
    assert.strictEqual(tabReuseCheck.sameDomNode, true, 'Switching editor tabs must reconcile tab DOM nodes in place');
    assert.strictEqual(tabReuseCheck.nowActive, true, 'Clicked tab must become .active immediately');

    // Verify first-click expansion AND second-click collapse reversal of a default-collapsed idle account card
    const firstClickExpand = await evalJs(`(async () => {
      const pd = document.getElementById('frame-pwa').contentDocument;
      const idleBtn = pd.querySelector('#ide-sidebar-accounts .ide-acct-card.collapsed [data-quota-collapse]');
      if (!idleBtn) return { found: false };
      const key = idleBtn.dataset.quotaCollapse;
      const beforeExp = idleBtn.getAttribute('aria-expanded');
      idleBtn.click();
      await new Promise((r) => setTimeout(r, 80));
      const afterBtn = pd.querySelector('#ide-sidebar-accounts [data-quota-collapse="' + key + '"]');
      const afterExp = afterBtn ? afterBtn.getAttribute('aria-expanded') : null;
      const stillCollapsed = Boolean(afterBtn?.closest('.ide-acct-card')?.classList.contains('collapsed'));
      afterBtn?.click();
      await new Promise((r) => setTimeout(r, 80));
      const revBtn = pd.querySelector('#ide-sidebar-accounts [data-quota-collapse="' + key + '"]');
      return {
        found: true,
        beforeExp,
        afterExp,
        stillCollapsed,
        revExp: revBtn ? revBtn.getAttribute('aria-expanded') : null,
        revCollapsed: Boolean(revBtn?.closest('.ide-acct-card')?.classList.contains('collapsed'))
      };
    })()`);
    assert.strictEqual(firstClickExpand.found, true, 'Collapsed idle card toggle button must exist');
    assert.strictEqual(firstClickExpand.beforeExp, 'false', 'Collapsed idle card must start aria-expanded="false"');
    assert.strictEqual(firstClickExpand.afterExp, 'true', 'One click on collapsed idle card must expand it immediately');
    assert.strictEqual(firstClickExpand.stillCollapsed, false, 'Card must no longer carry .collapsed after first click');
    assert.strictEqual(firstClickExpand.revExp, 'false', 'Second click must set aria-expanded="false"');
    assert.strictEqual(firstClickExpand.revCollapsed, true, 'Second click must restore .collapsed class');

    // Side-by-side collapsed Ungrouped working-sessions indicator parity (Hub .group-work-badge vs PWA .ide-group-work-badge)
    const collapsedWorkParity = await evalJs(`(async () => {
      const hd = document.getElementById('frame-hub').contentDocument;
      const hw = document.getElementById('frame-hub').contentWindow;
      const pd = document.getElementById('frame-pwa').contentDocument;
      const pw = document.getElementById('frame-pwa').contentWindow;

      const hubUgHdr = hd.querySelector('.group-header[data-section="ungrouped"]');
      const pwaUgBtn = pd.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-tree-group-btn');
      if (!hubUgHdr || !pwaUgBtn) return { found: false };

      hubUgHdr.click();
      pwaUgBtn.click();
      await new Promise((r) => setTimeout(r, 90));

      const hubCollapsedHdr = hd.querySelector('.group-header[data-section="ungrouped"]');
      const hubWorkBadge = hubCollapsedHdr?.querySelector('.group-work-badge');
      const hubInputBadge = hubCollapsedHdr?.querySelector('.group-input-badge');
      const hubUnreadBadge = hubCollapsedHdr?.querySelector('.group-unread-badge');
      const hubPinBadge = hubCollapsedHdr?.querySelector('.group-pin-badge');
      const pwaCollapsedHdr = pd.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-tree-group-hdr');
      const pwaWorkBadge = pwaCollapsedHdr?.querySelector('.ide-group-work-badge');
      const pwaInputBadge = pwaCollapsedHdr?.querySelector('.ide-group-input-badge');
      const pwaUnreadBadge = pwaCollapsedHdr?.querySelector('.ide-group-unread-badge');
      const pwaPinBadge = pwaCollapsedHdr?.querySelector('.ide-group-pin-badge');
      const pwaSideEl = pd.getElementById('ide-explorer-sidebar');

      const hubColor = hubWorkBadge ? hw.getComputedStyle(hubWorkBadge).color : '';
      const pwaColor = pwaWorkBadge ? pw.getComputedStyle(pwaWorkBadge).color : '';
      const hubInputColor = hubInputBadge ? hw.getComputedStyle(hubInputBadge).color : '';
      const pwaInputColor = pwaInputBadge ? pw.getComputedStyle(pwaInputBadge).color : '';
      const hubUnreadColor = hubUnreadBadge ? hw.getComputedStyle(hubUnreadBadge).color : '';
      const pwaUnreadColor = pwaUnreadBadge ? pw.getComputedStyle(pwaUnreadBadge).color : '';
      const parseRgb = (s) => (s.match(/\\d+/g) || []).slice(0, 3).map(Number);
      const hr = parseRgb(hubColor);
      const pr = parseRgb(pwaColor);
      const colorDiff = hr.length === 3 && pr.length === 3
        ? Math.max(Math.abs(hr[0] - pr[0]), Math.abs(hr[1] - pr[1]), Math.abs(hr[2] - pr[2]))
        : 999;
      const hir = parseRgb(hubInputColor);
      const pir = parseRgb(pwaInputColor);
      const inputColorDiff = hir.length === 3 && pir.length === 3
        ? Math.max(Math.abs(hir[0] - pir[0]), Math.abs(hir[1] - pir[1]), Math.abs(hir[2] - pir[2]))
        : 999;
      const hur = parseRgb(hubUnreadColor);
      const pur = parseRgb(pwaUnreadColor);
      const unreadColorDiff = hur.length === 3 && pur.length === 3
        ? Math.max(Math.abs(hur[0] - pur[0]), Math.abs(hur[1] - pur[1]), Math.abs(hur[2] - pur[2]))
        : 999;

      const hubKids = [...(hubCollapsedHdr?.children || [])];
      const pwaKids = [...(pwaCollapsedHdr?.querySelector('.ide-tree-group-btn')?.children || [])];
      const hubOrderOk = Boolean(
        hubWorkBadge &&
          hubInputBadge &&
          hubUnreadBadge &&
          hubPinBadge &&
          hubKids.indexOf(hubWorkBadge) < hubKids.indexOf(hubInputBadge) &&
          hubKids.indexOf(hubInputBadge) < hubKids.indexOf(hubUnreadBadge) &&
          hubKids.indexOf(hubUnreadBadge) < hubKids.indexOf(hubPinBadge)
      );
      const pwaOrderOk = Boolean(
        pwaWorkBadge &&
          pwaInputBadge &&
          pwaUnreadBadge &&
          pwaPinBadge &&
          pwaKids.indexOf(pwaWorkBadge.closest('.ide-group-work-slot')) < pwaKids.indexOf(pwaInputBadge.closest('.ide-group-input-slot')) &&
          pwaKids.indexOf(pwaInputBadge.closest('.ide-group-input-slot')) < pwaKids.indexOf(pwaUnreadBadge.closest('.ide-group-unread-slot')) &&
          pwaKids.indexOf(pwaUnreadBadge.closest('.ide-group-unread-slot')) < pwaKids.indexOf(pwaPinBadge.closest('.ide-group-pin-slot'))
      );

      const res = {
        found: true,
        hubText: hubWorkBadge?.textContent?.trim() || '',
        pwaText: pwaWorkBadge?.textContent?.trim() || '',
        hubInputText: hubInputBadge?.textContent?.trim() || '',
        pwaInputText: pwaInputBadge?.textContent?.trim() || '',
        hubUnreadText: hubUnreadBadge?.textContent?.trim() || '',
        pwaUnreadText: pwaUnreadBadge?.textContent?.trim() || '',
        hubOrderOk,
        pwaOrderOk,
        hubGrpH: hubCollapsedHdr ? Math.round(hubCollapsedHdr.getBoundingClientRect().height) : 0,
        pwaGrpH: pwaCollapsedHdr ? Math.round(pwaCollapsedHdr.getBoundingClientRect().height) : 0,
        hubScrollX: hd.documentElement.scrollWidth > hd.documentElement.clientWidth,
        pwaScrollX: pwaSideEl.scrollWidth > pwaSideEl.clientWidth,
        colorDiff,
        inputColorDiff,
        unreadColorDiff
      };

      hubCollapsedHdr?.click();
      pd.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-tree-group-btn')?.click();
      await new Promise((r) => setTimeout(r, 90));

      res.hubClearedOnExpand = !hd.querySelector('.group-header[data-section="ungrouped"] .group-work-badge:not([hidden])');
      res.pwaClearedOnExpand = !pd.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-work-badge');
      res.hubInputClearedOnExpand = !hd.querySelector('.group-header[data-section="ungrouped"] .group-input-badge:not([hidden])');
      res.pwaInputClearedOnExpand = !pd.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-input-badge');
      res.hubUnreadClearedOnExpand = !hd.querySelector('.group-header[data-section="ungrouped"] .group-unread-badge:not([hidden])');
      res.pwaUnreadClearedOnExpand = !pd.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-unread-badge');
      return res;
    })()`);
    assert.strictEqual(collapsedWorkParity.found, true, 'Both Hub and PWA Ungrouped headers must exist');
    assert.strictEqual(collapsedWorkParity.hubText, '1', `Hub collapsed Ungrouped must show working badge "1" (got ${collapsedWorkParity.hubText})`);
    assert.strictEqual(collapsedWorkParity.pwaText, '1', `PWA collapsed Ungrouped must show working badge "1" (got ${collapsedWorkParity.pwaText})`);
    assert.strictEqual(collapsedWorkParity.hubInputText, '1', `Hub collapsed Ungrouped must show needs-input badge "1" (got ${collapsedWorkParity.hubInputText})`);
    assert.strictEqual(collapsedWorkParity.pwaInputText, '1', `PWA collapsed Ungrouped must show needs-input badge "1" (got ${collapsedWorkParity.pwaInputText})`);
    assert.strictEqual(collapsedWorkParity.hubUnreadText, '1', `Hub collapsed Ungrouped must show unread badge "1" (got ${collapsedWorkParity.hubUnreadText})`);
    assert.strictEqual(collapsedWorkParity.pwaUnreadText, '1', `PWA collapsed Ungrouped must show unread badge "1" (got ${collapsedWorkParity.pwaUnreadText})`);
    assert.strictEqual(collapsedWorkParity.hubOrderOk, true, 'Hub collapsed Ungrouped must keep work < input < unread < pin order');
    assert.strictEqual(collapsedWorkParity.pwaOrderOk, true, 'PWA collapsed Ungrouped must keep work < input < unread < pin order');
    assert.strictEqual(collapsedWorkParity.hubGrpH, 26, `Hub collapsed Ungrouped header must stay 26px (got ${collapsedWorkParity.hubGrpH})`);
    assert.strictEqual(collapsedWorkParity.pwaGrpH, 26, `PWA collapsed Ungrouped header must stay 26px (got ${collapsedWorkParity.pwaGrpH})`);
    assert.strictEqual(collapsedWorkParity.hubScrollX, false, 'Collapsed Ungrouped badge must not overflow Hub sidebar');
    assert.strictEqual(collapsedWorkParity.pwaScrollX, false, 'Collapsed Ungrouped badge must not overflow PWA sidebar');
    assert.ok(collapsedWorkParity.colorDiff <= 2, `Collapsed working badge emerald mismatch Hub vs PWA (diff=${collapsedWorkParity.colorDiff})`);
    assert.ok(collapsedWorkParity.inputColorDiff <= 2, `Collapsed needs-input badge steel mismatch Hub vs PWA (diff=${collapsedWorkParity.inputColorDiff})`);
    assert.ok(collapsedWorkParity.unreadColorDiff <= 2, `Collapsed unread badge orange mismatch Hub vs PWA (diff=${collapsedWorkParity.unreadColorDiff})`);
    assert.strictEqual(collapsedWorkParity.hubClearedOnExpand, true, 'Re-expanding Hub Ungrouped must hide .group-work-badge');
    assert.strictEqual(collapsedWorkParity.pwaClearedOnExpand, true, 'Re-expanding PWA Ungrouped must remove .ide-group-work-badge');
    assert.strictEqual(collapsedWorkParity.hubInputClearedOnExpand, true, 'Re-expanding Hub Ungrouped must hide .group-input-badge');
    assert.strictEqual(collapsedWorkParity.pwaInputClearedOnExpand, true, 'Re-expanding PWA Ungrouped must remove .ide-group-input-badge');
    assert.strictEqual(collapsedWorkParity.hubUnreadClearedOnExpand, true, 'Re-expanding Hub Ungrouped must hide .group-unread-badge');
    assert.strictEqual(collapsedWorkParity.pwaUnreadClearedOnExpand, true, 'Re-expanding PWA Ungrouped must remove .ide-group-unread-badge');

    // Verify PWA desktop #ide-active-toggle-btn in .ide-search-row & mobile/tablet single-row composer footer parity
    const activeToggleAndResponsive = await evalJs(`(async () => {
      const pd = document.getElementById('frame-pwa').contentDocument;
      const fp = document.getElementById('frame-pwa');
      const btn = pd.getElementById('ide-active-toggle-btn');
      const cnt = pd.getElementById('ide-active-count')?.textContent?.trim() || '';
      const inSearchRow = Boolean(btn && btn.closest('.ide-search-row'));
      btn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const activePressed = btn?.getAttribute('aria-pressed') === 'true';
      const activeFilteredCount = pd.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length;
      btn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const restoredPressed = btn?.getAttribute('aria-pressed') === 'false';
      const restoredCount = pd.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length;

      const origStyleW = fp.style.width;
      const checkVp = async (wPx) => {
        fp.style.width = wPx + 'px';
        await new Promise((r) => setTimeout(r, 70));
        const bar = pd.querySelector('.composer-footer-bar');
        const vis = bar ? [...bar.querySelectorAll('button')].filter((el) => {
          const cs = pd.defaultView.getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
        }) : [];
        const tops = vis.map((b) => Math.round(b.getBoundingClientRect().top));
        return {
          wrapDelta: tops.length ? Math.max(...tops) - Math.min(...tops) : 99,
          scrollX: pd.documentElement.scrollWidth > pd.documentElement.clientWidth
        };
      };
      const tablet = await checkVp(768);
      const mobile = await checkVp(390);
      fp.style.width = origStyleW;
      await new Promise((r) => setTimeout(r, 50));
      return { found: Boolean(btn), inSearchRow, cnt, activePressed, activeFilteredCount, restoredPressed, restoredCount, tablet, mobile };
    })()`);
    assert.strictEqual(activeToggleAndResponsive.found, true, '#ide-active-toggle-btn must exist in PWA sidebar');
    assert.strictEqual(activeToggleAndResponsive.inSearchRow, true, '#ide-active-toggle-btn must sit in .ide-search-row beside .ide-search-wrap');
    assert.strictEqual(activeToggleAndResponsive.cnt, '2', `PWA #ide-active-count must match Hub "Active · 2" (got "${activeToggleAndResponsive.cnt}")`);
    assert.strictEqual(activeToggleAndResponsive.activePressed, true, 'Clicking #ide-active-toggle-btn must set aria-pressed="true"');
    assert.ok(activeToggleAndResponsive.activeFilteredCount >= 2 && activeToggleAndResponsive.activeFilteredCount < activeToggleAndResponsive.restoredCount, 'Active toggle must filter non-active sessions');
    assert.strictEqual(activeToggleAndResponsive.restoredPressed, true, 'Second click on #ide-active-toggle-btn must restore aria-pressed="false"');
    assert.ok(activeToggleAndResponsive.tablet.wrapDelta <= 2 && !activeToggleAndResponsive.tablet.scrollX, `768px tablet composer footer wrapped/overflowed: ${JSON.stringify(activeToggleAndResponsive.tablet)}`);
    assert.ok(activeToggleAndResponsive.mobile.wrapDelta <= 2 && !activeToggleAndResponsive.mobile.scrollX, `390px mobile composer footer wrapped/overflowed: ${JSON.stringify(activeToggleAndResponsive.mobile)}`);

    // Side-by-side Smart Fold sidebar mode parity (Hub #smart-fold-toggle vs PWA #ide-smart-fold-btn)
    const smartFoldParity = await evalJs(`(async () => {
      const hd = document.getElementById('frame-hub').contentDocument;
      const pd = document.getElementById('frame-pwa').contentDocument;
      const hubSfBtn = hd.getElementById('smart-fold-toggle');
      const pwaSfBtn = pd.getElementById('ide-smart-fold-btn');
      if (!hubSfBtn || !pwaSfBtn) return { found: false };

      const hubHasTitle = hubSfBtn.hasAttribute('title');
      const pwaHasTitle = pwaSfBtn.hasAttribute('title');

      // Expand closed-only group 'Later' first on both surfaces so manual state is open before enabling Smart Fold
      hd.querySelector('.group-header[data-group="grp-later"]')?.click();
      pd.querySelector('#ide-sidebar-tree [data-ide-group="grp-later"] .ide-tree-group-btn')?.click();
      await new Promise((r) => setTimeout(r, 80));

      const hubLaterOpenBefore = hd.querySelector('.group-header[data-group="grp-later"]')?.getAttribute('aria-expanded') === 'true';
      const pwaLaterOpenBefore = pd.querySelector('#ide-sidebar-tree [data-ide-group="grp-later"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true';
      const hubClosedBefore = Boolean(hd.querySelector('.session-item[data-key="claude:sess-closed"]'));
      const pwaClosedBefore = Boolean(pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-closed"]'));

      hubSfBtn.click();
      pwaSfBtn.click();
      await new Promise((r) => setTimeout(r, 90));

      const hubPressedOn = hd.getElementById('smart-fold-toggle')?.getAttribute('aria-pressed') === 'true';
      const pwaPressedOn = pd.getElementById('ide-smart-fold-btn')?.getAttribute('aria-pressed') === 'true';
      const hubLaterHidden = !hd.querySelector('.group-header[data-group="grp-later"]');
      const pwaLaterHidden = !pd.querySelector('#ide-sidebar-tree [data-ide-group="grp-later"]');
      const hubClosedHidden = !hd.querySelector('.session-item[data-key="claude:sess-closed"]') && !hd.querySelector('.session-item[data-key="antigravity:sess-later"]');
      const pwaClosedHidden = !pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-closed"]') && !pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-later"]');
      const hubOpenKept = Boolean(hd.querySelector('.session-item[data-key="antigravity:sess-run"]')) && Boolean(hd.querySelector('.session-item[data-key="claude:sess-wait"]')) && Boolean(hd.querySelector('.session-item[data-key="claude:sess-boxmind"]'));
      const pwaOpenKept = Boolean(pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-run"]')) && Boolean(pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-wait"]')) && Boolean(pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-boxmind"]'));
      const hubBoxMindOpen = hd.querySelector('.group-header[data-group="grp-boxmind"]')?.getAttribute('aria-expanded') === 'true';
      const pwaBoxMindOpen = pd.querySelector('#ide-sidebar-tree [data-ide-group="grp-boxmind"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true';
      const hubScrollX = hd.documentElement.scrollWidth > hd.documentElement.clientWidth;
      const pwaSideEl = pd.getElementById('ide-explorer-sidebar');
      const pwaScrollX = pwaSideEl.scrollWidth > pwaSideEl.clientWidth;

      // Toggle Smart Fold OFF and confirm closed chats and pre-existing manual open state of Later return
      hd.getElementById('smart-fold-toggle')?.click();
      pwaSfBtn.click();
      await new Promise((r) => setTimeout(r, 90));

      const hubPressedOff = hd.getElementById('smart-fold-toggle')?.getAttribute('aria-pressed') === 'false';
      const pwaPressedOff = pd.getElementById('ide-smart-fold-btn')?.getAttribute('aria-pressed') === 'false';
      const hubLaterRestoredOpen = hd.querySelector('.group-header[data-group="grp-later"]')?.getAttribute('aria-expanded') === 'true';
      const pwaLaterRestoredOpen = pd.querySelector('#ide-sidebar-tree [data-ide-group="grp-later"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true';
      const hubClosedRestored = Boolean(hd.querySelector('.session-item[data-key="claude:sess-closed"]'));
      const pwaClosedRestored = Boolean(pd.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-closed"]'));

      // Leave Later re-collapsed to match initial fixture
      hd.querySelector('.group-header[data-group="grp-later"]')?.click();
      pd.querySelector('#ide-sidebar-tree [data-ide-group="grp-later"] .ide-tree-group-btn')?.click();
      await new Promise((r) => setTimeout(r, 60));

      return {
        found: true,
        hubHasTitle,
        pwaHasTitle,
        hubLaterOpenBefore,
        pwaLaterOpenBefore,
        hubClosedBefore,
        pwaClosedBefore,
        hubPressedOn,
        pwaPressedOn,
        hubLaterHidden,
        pwaLaterHidden,
        hubClosedHidden,
        pwaClosedHidden,
        hubOpenKept,
        pwaOpenKept,
        hubBoxMindOpen,
        pwaBoxMindOpen,
        hubScrollX,
        pwaScrollX,
        hubPressedOff,
        pwaPressedOff,
        hubLaterRestoredOpen,
        pwaLaterRestoredOpen,
        hubClosedRestored,
        pwaClosedRestored
      };
    })()`);
    assert.strictEqual(smartFoldParity.found, true, 'Both Hub #smart-fold-toggle and PWA #ide-smart-fold-btn must exist');
    assert.strictEqual(smartFoldParity.hubHasTitle, false, 'Hub #smart-fold-toggle must not use native title=');
    assert.strictEqual(smartFoldParity.pwaHasTitle, false, 'PWA #ide-smart-fold-btn must not use native title=');
    assert.strictEqual(smartFoldParity.hubLaterOpenBefore, true, 'Hub Later group must expand before Smart Fold check');
    assert.strictEqual(smartFoldParity.pwaLaterOpenBefore, true, 'PWA Later group must expand before Smart Fold check');
    assert.strictEqual(smartFoldParity.hubClosedBefore, true, 'Hub closed sessions visible before Smart Fold');
    assert.strictEqual(smartFoldParity.pwaClosedBefore, true, 'PWA closed sessions visible before Smart Fold');
    assert.strictEqual(smartFoldParity.hubPressedOn, true, 'Hub #smart-fold-toggle must set aria-pressed="true"');
    assert.strictEqual(smartFoldParity.pwaPressedOn, true, 'PWA #ide-smart-fold-btn must set aria-pressed="true"');
    assert.strictEqual(smartFoldParity.hubLaterHidden, true, 'Hub Smart Fold must hide 0-open-tab group Later');
    assert.strictEqual(smartFoldParity.pwaLaterHidden, true, 'PWA Smart Fold must hide 0-open-tab group Later');
    assert.strictEqual(smartFoldParity.hubClosedHidden, true, 'Hub Smart Fold must hide closed chats');
    assert.strictEqual(smartFoldParity.pwaClosedHidden, true, 'PWA Smart Fold must hide closed chats');
    assert.strictEqual(smartFoldParity.hubOpenKept, true, 'Hub Smart Fold must keep all open-tab chats visible');
    assert.strictEqual(smartFoldParity.pwaOpenKept, true, 'PWA Smart Fold must keep all open-tab chats visible');
    assert.strictEqual(smartFoldParity.hubBoxMindOpen, true, 'Hub Smart Fold must keep open-tab group BoxMind expanded');
    assert.strictEqual(smartFoldParity.pwaBoxMindOpen, true, 'PWA Smart Fold must keep open-tab group BoxMind expanded');
    assert.strictEqual(smartFoldParity.hubScrollX, false, 'Hub Smart Fold toggle must not cause horizontal overflow');
    assert.strictEqual(smartFoldParity.pwaScrollX, false, 'PWA Smart Fold toggle must not cause horizontal overflow');
    assert.strictEqual(smartFoldParity.hubPressedOff, true, 'Hub Smart Fold second click must restore aria-pressed="false"');
    assert.strictEqual(smartFoldParity.pwaPressedOff, true, 'PWA Smart Fold second click must restore aria-pressed="false"');
    assert.strictEqual(smartFoldParity.hubLaterRestoredOpen, true, 'Hub Smart Fold OFF must restore pre-existing open group Later');
    assert.strictEqual(smartFoldParity.pwaLaterRestoredOpen, true, 'PWA Smart Fold OFF must restore pre-existing open group Later');
    assert.strictEqual(smartFoldParity.hubClosedRestored, true, 'Hub Smart Fold OFF must restore closed chats');
    assert.strictEqual(smartFoldParity.pwaClosedRestored, true, 'PWA Smart Fold OFF must restore closed chats');

    // Negative planted-regression self-tests (ensuring parity checks cannot silently pass on broken DOM)
    const plantedChecks = [
      ['wrapped Hub search-actions toolbar', { ...report, hubToolbarTops: [report.hubToolbarTops[0], report.hubToolbarTops[0], report.hubToolbarTops[0] + 28, report.hubToolbarTops[0] + 28] }],
      ['wrapped Hub Account & usage section header', { ...report, hubAcctHdrH: 52, hubAcctHdrWrapDelta: 26 }],
      ['wrapped filter chips', { ...report, filterChips: [...report.filterChips.slice(0, 5), { text: 'Archived', top: report.filterChips[0].top + 26, right: report.filterChips[5].right, bottom: report.filterChips[0].top + 48 }] }],
      ['horizontally clipped filter chip', { ...report, filterStripScrollX: true }],
      ['missing footer label', { ...report, footBtns: report.footBtns.map((f, i) => (i === 0 ? { ...f, lblVisible: false } : f)) }],
      ['text glyph button', { ...report, glyphViolations: [{ id: 'btn-chat-more', glyph: '⋯', txt: '⋯' }] }],
      ['unhidden closed dot', { ...report, closedDotHidden: false }],
      ['idle cards all open by default', { ...report, pwaIdleCollapsedCount: 0 }],
      ['non-stacked reorder arrows', { ...report, moveBtnRects: [{ top: 10, bottom: 20, height: 10 }, { top: 10, bottom: 20, height: 10 }] }],
      ['grey background pill on inline code', { ...report, codeBg: 'rgb(35, 36, 37)' }],
      ['bright white inline code', { ...report, codeRgb: [237, 237, 237], codeSpread: 0 }],
      ['user timestamp inside bubble', { ...report, userTurnMetaCount: 1 }],
      ['missing code block header', { ...report, codeLangText: '', hasCodeWrapBtn: false }],
      ['wrapped composer footer bar', { ...report, compFooterTops: [report.compFooterTops[0], report.compFooterTops[0] + 32] }],
      ['missing voice dictation button', { ...report, voiceShown: false }]
    ];
    let caughtCount = 0;
    for (const [label, mutated] of plantedChecks) {
      let threw = false;
      try {
        validateParity(mutated);
      } catch {
        threw = true;
      }
      assert.strictEqual(threw, true, `Planted parity regression "${label}" was not caught`);
      caughtCount++;
    }

    console.log(
      `[PASS] VS Code Extension vs PWA Parity Gate: 300px #191A1B sidebar, 28px rows, 26px groups/tasks, flush counts, 24px provider bar, 1-row filters, 6 labeled footer icons, 1.3px SVGs (0 raw glyphs), default-collapsed idle accounts (1-click expand), Graphite 1px tab + typography/tables; ${caughtCount}/${caughtCount} planted regressions caught`
    );
  } finally {
    if (cdp) cdp.close();
    try {
      edgeProc.kill();
    } catch {}
    await new Promise((r) => srv.close(r));
    try { lightSeat.leaveSync(); } catch {}
    setTimeout(() => {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    }, 300);
  }
}

runParity().catch((err) => {
  console.error(err);
  process.exit(1);
});
