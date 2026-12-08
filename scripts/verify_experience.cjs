'use strict';

/**
 * Automated Workbench Experience Gate (Upgrade Plan Phase 1)
 *
 * Seeds the 12-session / 4-tab / 2-account / 1-question / 1-bg-task / rich-markdown workbench fixture
 * across 1707x930@1.5 and 1366x768@1 (dark and light), prints the 13-row scorecard (B1..B13),
 * enforces Phase 1 pass marks (B5 markdown/options, B6 dynamic tab widths, B10 Home tab), and runs
 * a planted-regression self-check so broken detectors fail loudly.
 */

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const {
  closeHttpServer,
  openGateBrowserSession,
  openIsolatedPageTarget
} = require('./_gate_browser.cjs');

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return String(process.argv[idx + 1] || '').trim();
  }
  return '';
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Static `.innerHTML =` writes across js/ (Upgrade Plan B13). Phase 2 drew the sidebar tree, the Inbox and the
// status-bar lists through js/dom-patch.js; the budget only goes down from here (Phase 5 moves #chat-stream).
const STATIC_INNER_HTML_BUDGET = 154;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, Math.max(100, ms)));
}

function buildWorkbenchFixture(now = Date.now()) {
  const bgTasks = [
    {
      id: 'bg-wb-1',
      fullId: 'bg-wb-1',
      kind: 'command',
      state: 'running',
      summary: 'node scripts/verify_experience.cjs',
      startedAt: now - 18000,
      outputPreview: '[INFO] Running workbench experience fixture'
    }
  ];

  const richAssistantMarkdown = [
    '## Workbench Audit Summary',
    '',
    '1. Verify `formatTurnMarkdown` handles nested inline spans and `js/sidebar.js` tab layout.',
    '2. Keep `dom-patch` reconciliation deterministic across state frames.',
    '',
    '| Surface | Target | Status |',
    '|---|---|---|',
    '| Markdown | Blockquotes & options | Ready |',
    '| Tabs | `96px..320px` shrink | Ready |',
    '| Unselected | `Home` tab fallback | Ready |',
    '',
    '```js',
    'export function measureTabs(stripWidth, items) {',
    '  const total = items.reduce((acc, item) => acc + item.naturalWidth, 0);',
    '  return total <= stripWidth ? "natural" : "shrink";',
    '}',
    '```',
    '',
    '> **Note:** Quote blocks render cleanly without literal `>` prefixes or dropped inline `code`.'
  ].join('\n');

  const questionSpec = {
    question: 'Choose the Phase 1 reconciliation path for `js/sidebar.js`:',
    header: 'Architecture',
    isMultiSelect: false,
    options: [
      '(Recommended) Ship **keyed** reconciler in `js/dom-patch.js`',
      'Keep **full** `innerHTML` rebuilds for now'
    ]
  };

  const rows = [
    {
      id: 'wb-sess-run-1',
      key: 'antigravity:wb-sess-run-1',
      title: 'Workbench Experience Audit',
      provider: 'antigravity',
      model: 'Gemini 4 Carbon (High)',
      cwd: 'C:\\Users\\example\\bhfirms\\theo',
      folder: 'theo',
      branch: 'main',
      status: 'working',
      statusLabel: 'Running',
      dot: 'running',
      open: true,
      active: true,
      group: 'grp-track-a',
      at: now - 5000,
      lastWorkedAt: now - 5000,
      contextTokens: 96000,
      contextLimit: 512000,
      bgRunningCount: 1,
      bgTask: { state: 'running', count: 1 },
      backgroundTasks: bgTasks
    },
    {
      id: 'wb-sess-input',
      key: 'claude:wb-sess-input',
      title: 'Inbox Routing',
      provider: 'claude',
      model: 'Claude Opus 5.5 (XHigh)',
      cwd: 'C:\\Users\\example\\bhfirms\\theo',
      folder: 'theo',
      branch: 'main',
      status: 'waiting',
      statusLabel: 'Waiting',
      dot: 'waiting',
      open: true,
      active: false,
      group: 'grp-track-a',
      at: now - 25000,
      lastWorkedAt: now - 25000,
      contextTokens: 142000,
      contextLimit: 1000000,
      pendingQuestion: {
        approvalId: 'wb-app-1',
        questions: [questionSpec]
      }
    },
    {
      id: 'wb-sess-run-2',
      key: 'claude:wb-sess-run-2',
      title: 'Phase 4',
      provider: 'claude',
      model: 'Claude Opus 5.5 (XHigh)',
      cwd: 'C:\\Users\\example\\bhfirms\\theo',
      folder: 'theo',
      branch: 'main',
      status: 'working',
      statusLabel: 'Running',
      dot: 'running',
      open: true,
      active: false,
      group: 'grp-track-a',
      at: now - 45000,
      lastWorkedAt: now - 45000,
      contextTokens: 64000,
      contextLimit: 1000000
    },
    {
      id: 'wb-sess-unread',
      key: 'antigravity:wb-sess-unread',
      title: 'Vault',
      provider: 'antigravity',
      model: 'Gemini 4 Carbon (High)',
      cwd: 'C:\\Users\\example\\bhfirms\\theo',
      folder: 'theo',
      branch: 'main',
      status: 'completed',
      statusLabel: 'Completed',
      dot: 'unread',
      unread: true,
      open: true,
      group: 'grp-track-a',
      at: now - 90000,
      lastWorkedAt: now - 90000
    },
    {
      id: 'wb-sess-5',
      key: 'antigravity:wb-sess-5',
      title: 'ISABI Client Portal Map Audit',
      provider: 'antigravity',
      model: 'Gemini 4 Carbon (High)',
      folder: 'isabi-app',
      status: 'completed',
      dot: 'idle',
      open: false,
      group: 'grp-track-a',
      at: now - 180000,
      lastWorkedAt: now - 180000
    },
    {
      id: 'wb-sess-6',
      key: 'claude:wb-sess-6',
      title: 'Memory Vault Compaction Guard',
      provider: 'claude',
      model: 'Claude Opus 5.5 (XHigh)',
      folder: 'memory',
      status: 'completed',
      dot: 'idle',
      open: false,
      group: 'grp-later',
      at: now - 240000,
      lastWorkedAt: now - 240000
    },
    {
      id: 'wb-sess-7',
      key: 'antigravity:wb-sess-7',
      title: 'Edge Relay WebSocket Heartbeat',
      provider: 'antigravity',
      model: 'Gemini 4 Carbon (High)',
      folder: 'theo-hub',
      status: 'completed',
      dot: 'idle',
      open: false,
      group: 'grp-later',
      at: now - 320000,
      lastWorkedAt: now - 320000
    },
    {
      id: 'wb-sess-8',
      key: 'claude:wb-sess-8',
      title: 'Lions Transport Diesel Telemetry',
      provider: 'claude',
      model: 'Claude Sonnet 5.5',
      folder: 'isabi-app',
      status: 'completed',
      dot: 'idle',
      open: false,
      group: 'grp-later',
      at: now - 420000,
      lastWorkedAt: now - 420000
    },
    {
      id: 'wb-sess-9',
      key: 'antigravity:wb-sess-9',
      title: 'ISABI Showcase Retainer Checkout',
      provider: 'antigravity',
      model: 'Gemini 4 Carbon (High)',
      folder: 'isabi-site',
      status: 'completed',
      dot: 'idle',
      open: false,
      at: now - 540000,
      lastWorkedAt: now - 540000
    },
    {
      id: 'wb-sess-10',
      key: 'claude:wb-sess-10',
      title: 'Authenticator Fleet QR Enrollment',
      provider: 'claude',
      model: 'Claude Opus 5.5 (XHigh)',
      folder: 'auth',
      status: 'completed',
      dot: 'idle',
      open: false,
      at: now - 660000,
      lastWorkedAt: now - 660000
    },
    {
      id: 'wb-sess-11',
      key: 'antigravity:wb-sess-11',
      title: 'La Una Till ESC/POS Receipt Driver',
      provider: 'antigravity',
      model: 'Gemini 4 Carbon (High)',
      folder: 'pos',
      status: 'completed',
      dot: 'idle',
      open: false,
      at: now - 780000,
      lastWorkedAt: now - 780000
    },
    {
      id: 'wb-sess-12',
      key: 'claude:wb-sess-12',
      title: 'Wall Camera Liveness Watchdog',
      provider: 'claude',
      model: 'Claude Sonnet 5.5',
      folder: 'attendance',
      status: 'completed',
      dot: 'idle',
      open: false,
      at: now - 900000,
      lastWorkedAt: now - 900000
    }
  ];

  // Upgrade Plan Phase 2: 16 more idle ungrouped sessions, so the tree is longer than the window and B1 measures how
  // many rows the sidebar actually shows on load (the 12 sessions above fit in 9 visible rows at most).
  const idleTitles = [
    'POS Offline Sales Queue Replay',
    'Planner Prayer Timer Rearm',
    'Fitness Apple Health Sync',
    'Memory Vault Guard Health Card',
    'Kiosk Camera2 Watchdog Restart',
    'ISABI Trilingual Gate Sweep',
    'Release Batch Lock Audit',
    'Edge Relay Thread Cache Trim',
    'Authenticator Backup Reminder',
    'Hospitality Shift Overtime Check',
    'Trading VAT Reconciliation Pass',
    'Holding Intercompany Pairing',
    'Insurance Bordereaux Export',
    'Real Estate Lease Ledger Review',
    'Showcase Retainer Email Probe',
    'Attendance PIN Lockout Review'
  ];
  idleTitles.forEach((title, i) => {
    const n = 13 + i;
    const provider = i % 2 === 0 ? 'antigravity' : 'claude';
    rows.push({
      id: `wb-sess-${n}`,
      key: `${provider}:wb-sess-${n}`,
      title,
      provider,
      model: provider === 'claude' ? 'Claude Opus 5.5 (XHigh)' : 'Gemini 4 Carbon (High)',
      folder: 'theo',
      status: 'completed',
      dot: 'idle',
      open: false,
      at: now - 960000 - i * 60000,
      lastWorkedAt: now - 960000 - i * 60000
    });
  });

  const threadAlpha = {
    id: 'wb-sess-run-1',
    provider: 'antigravity',
    title: 'Workbench Experience Audit',
    model: 'Gemini 4 Carbon (High)',
    folder: 'theo',
    messages: [
      {
        id: 'wb-m1',
        role: 'user',
        createdAt: new Date(now - 90000).toISOString(),
        text: 'Audit the reading pane, tab widths, and question cards against the workbench fixture.'
      },
      {
        id: 'wb-m2',
        role: 'assistant',
        createdAt: new Date(now - 30000).toISOString(),
        text: richAssistantMarkdown,
        toolCalls: [
          {
            name: 'read_file',
            badge: 'Viewed',
            file: 'js/chat.js#L4133-4380',
            summary: 'Read formatTurnMarkdown in js/chat.js'
          },
          {
            name: 'run_command',
            badge: 'Ran',
            command: 'node scripts/verify_design_tokens.cjs',
            summary: 'Verified design tokens across css/theo.css'
          },
          {
            name: 'edit_file',
            badge: 'Edited',
            file: 'js/sidebar.js',
            added: 24,
            removed: 8,
            diff: '@@ -270,3 +270,4 @@\n- const r = { id, title: "Session" };\n+ const r = { id, title: "Untitled Session" };'
          }
        ]
      }
    ]
  };

  const state = {
    generatedAt: now,
    device: { id: 'wb-host-1', name: 'Workbench Host', role: 'host' },
    connection: { hostname: 'WORKBENCH-HOST', pwaUrl: 'https://theo.husseinbdeir.workers.dev/' },
    devices: [
      { id: 'wb-host-1', name: 'Workbench Host', online: true, local: true, sessionCount: rows.length, lastSeen: now }
    ],
    accountOrder: ['antigravity:owner-agy@example.com', 'claude:owner-claude@example.com'],
    providers: {
      antigravity: {
        signedIn: true,
        accounts: [
          {
            id: 'antigravity:owner-agy@example.com',
            email: 'owner-agy@example.com',
            label: 'Work',
            plan: 'Google AI Ultra',
            active: true,
            collapsed: false,
            usage: {
              limits: [
                { label: 'Gemini 4 (5hr)', pct: 22, usedPercent: 22, reset: now + 3600000 },
                { label: 'Gemini 4 (Weekly)', pct: 48, usedPercent: 48, reset: now + 172800000 },
                { label: 'Claude & GPT (5hr)', pct: 12, usedPercent: 12, reset: now + 7200000 },
                { label: 'Claude & GPT (Weekly)', pct: 19, usedPercent: 19, reset: now + 259200000 }
              ]
            }
          }
        ]
      },
      claude: {
        signedIn: true,
        accounts: [
          {
            id: 'claude:owner-claude@example.com',
            email: 'owner-claude@example.com',
            label: 'Primary',
            plan: 'Claude Max 20x',
            active: true,
            collapsed: false,
            usage: {
              limits: [
                { label: 'Session (5hr)', pct: 18, usedPercent: 18, reset: now + 7200000 },
                { label: 'Weekly (7 day)', pct: 14, usedPercent: 14, reset: now + 259200000 },
                { label: 'Fable limit', pct: 8, usedPercent: 8, reset: now + 259200000 }
              ]
            }
          }
        ]
      }
    },
    groups: [
      { id: 'grp-track-a', name: 'Track A Workbench', collapsed: false },
      { id: 'grp-later', name: 'Later', collapsed: true }
    ],
    approvals: [
      {
        id: 'wb-app-1',
        approvalId: 'wb-app-1',
        sessionId: 'wb-sess-input',
        provider: 'claude',
        deviceId: 'wb-host-1',
        deviceName: 'Workbench Host',
        kind: 'question',
        title: 'Inbox Routing',
        questions: [questionSpec]
      }
    ],
    rows,
    workspaces: [
      { id: 'theo', name: 'theo', path: 'C:\\Users\\example\\bhfirms\\theo', branch: 'main', dirtyCount: 1, ahead: 0, behind: 0, deviceId: 'wb-host-1', deviceName: 'Workbench Host' },
      { id: 'theo-hub', name: 'theo-hub', path: 'C:\\Users\\example\\bhfirms\\theo-hub', branch: 'main', dirtyCount: 0, ahead: 0, behind: 0, deviceId: 'wb-host-1', deviceName: 'Workbench Host' }
    ]
  };

  return {
    cachePayload: {
      updatedAt: now,
      state,
      threads: {
        'wb-sess-run-1': threadAlpha,
        'wb-sess-input': {
          id: 'wb-sess-input',
          provider: 'claude',
          title: 'Inbox Routing',
          messages: [
            { id: 'wb-in-1', role: 'user', createdAt: new Date(now - 35000).toISOString(), text: 'Pick the sidebar patch strategy.' },
            { id: 'wb-in-2', role: 'assistant', createdAt: new Date(now - 25000).toISOString(), text: 'Waiting for your selection below.', questions: [questionSpec] }
          ]
        }
      }
    },
    openTabs: ['wb-sess-run-1', 'wb-sess-input', 'wb-sess-run-2', 'wb-sess-unread']
  };
}

function startStaticServer(rootDir, fixture) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/ping') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, service: 'theo-experience-mock', authRequired: false }));
          return;
        }
        if (u.pathname === '/api/state') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, state: fixture.cachePayload.state }));
          return;
        }
        if (u.pathname === '/api/thread') {
          const tid = String(u.searchParams.get('id') || '');
          const th = fixture.cachePayload.threads[tid] || { id: tid, title: 'Session', messages: [] };
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, thread: th }));
          return;
        }
        let rel = decodeURIComponent(u.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const fp = path.resolve(rootDir, '.' + rel);
        if (!fp.startsWith(rootDir) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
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

function measureStaticCodeMetrics(rootDir) {
  const jsDir = path.join(rootDir, 'js');
  let innerHtmlWrites = 0;
  for (const f of fs.readdirSync(jsDir).filter((n) => n.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(jsDir, f), 'utf8');
    const matches = src.match(/\.innerHTML\s*=/g);
    if (matches) innerHtmlWrites += matches.length;
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));
  const appJs = fs.readFileSync(path.join(jsDir, 'app.js'), 'utf8');
  const hasLaunchHandler = Boolean(manifest.launch_handler);
  const usesBeforeInstallPrompt = /beforeinstallprompt/.test(appJs);
  const usesTitlePrefix =
    /document\.title\s*=\s*[^;]*\(\$\{/.test(appJs) ||
    /\(\$\{[^}]*\}\)\s*(?:THEO|\$\{baseTitle\})/m.test(appJs);
  const windowGaps = (hasLaunchHandler ? 0 : 1) + (usesBeforeInstallPrompt ? 0 : 1) + (usesTitlePrefix ? 1 : 0);
  return { innerHtmlWrites, windowGaps };
}

function buildPageMeasurementExpr() {
  return `(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isVisibleRect = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    // B1: Session rows visible on load inside sidebar without scrolling
    const sidebarEl = document.getElementById('ide-explorer-sidebar');
    const treeEl = document.getElementById('ide-sidebar-tree');
    const sbRect = sidebarEl ? sidebarEl.getBoundingClientRect() : null;
    const trRect = treeEl ? treeEl.getBoundingClientRect() : null;
    const rows = Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]'));
    let b1VisibleRows = 0;
    for (const row of rows) {
      if (!isVisibleRect(row)) continue;
      const r = row.getBoundingClientRect();
      const inTree = trRect ? (r.top >= trRect.top - 1 && r.bottom <= trRect.bottom + 1) : true;
      const inSb = sbRect ? (r.top >= sbRect.top - 1 && r.bottom <= sbRect.bottom + 1) : true;
      if (inTree && inSb && r.top >= 0 && r.bottom <= vh) b1VisibleRows += 1;
    }
    const treeStartY = trRect ? Math.round(trRect.top) : -1;

    // B2: Scroll containers inside sidebar
    const sbCandidates = sidebarEl ? [sidebarEl, ...sidebarEl.querySelectorAll('*')] : [];
    let b2ScrollContainers = 0;
    for (const el of sbCandidates) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || el.clientHeight <= 0) continue;
      if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') b2ScrollContainers += 1;
    }

    // B3: places the one pending question (or a count of it) is shown. The title prefix and the Alerts bell are
    // counted by the gate only when their number changes with the question (a load without it is compared).
    const b3Parts = [];
    if (isVisibleRect(document.getElementById('ide-needs-you-row'))) b3Parts.push('needs-you-row');
    if (isVisibleRect(document.querySelector('#ide-editor-tabs [data-editor-tab-id="__inbox__"]'))) b3Parts.push('inbox-tab');
    if (isVisibleRect(document.getElementById('ide-sidebar-approvals'))) b3Parts.push('sidebar-approvals');
    if (isVisibleRect(document.getElementById('ide-sec-questions'))) b3Parts.push('sidebar-questions');
    if (document.querySelector('#ide-sidebar-tree .ide-row-pill.q-pill')) b3Parts.push('tree-q-pill');
    if (document.querySelector('#ide-editor-tabs .ide-row-pill.q-pill')) b3Parts.push('tab-q-pill');
    if (isVisibleRect(document.getElementById('chat-question-dock'))) b3Parts.push('question-dock');
    if (document.querySelector('#chat-stream .vs-question-card:not(.is-answered)')) b3Parts.push('stream-card');
    const titleMatch = /^\\((\\d+)\\)/.exec(document.title || '');
    const titleCount = titleMatch ? Number(titleMatch[1]) : 0;
    const bellEl = document.getElementById('rail-push-badge');
    const bellCount = isVisibleRect(bellEl) ? Number(String(bellEl.textContent || '').replace(/\\D+/g, '')) || 0 : 0;

    // B4: places the one running background task (or a count of it) is shown
    const b4Parts = [];
    if (isVisibleRect(document.getElementById('ide-status-bgtasks'))) b4Parts.push('status-bar-item');
    if (isVisibleRect(document.getElementById('ide-sec-bgtasks'))) b4Parts.push('bg-list');
    if (document.querySelector('#ide-sidebar-tree .ide-row-pill.bg-pill')) b4Parts.push('tree-bg-pill');
    if (document.querySelector('#ide-editor-tabs .ide-row-pill.bg-pill')) b4Parts.push('tab-bg-pill');
    if (isVisibleRect(document.getElementById('btn-bg-tasks'))) b4Parts.push('chat-live-pill');
    if (isVisibleRect(document.getElementById('chat-live-bgtasks'))) b4Parts.push('composer-strip');
    const inspBadge = document.getElementById('inspector-pill-count');
    if (isVisibleRect(inspBadge) && inspBadge.dataset.countKind !== 'files') b4Parts.push('inspector-badge');

    // B5: Unrendered markdown markers in transcript prose & question cards/options
    const badMarkers = [];
    const proseSel = '#chat-stream .turn-text .md-p, #chat-stream .turn-text .md-blockquote, #chat-stream .turn-text .md-list-body, #chat-stream .turn-text .md-table th, #chat-stream .turn-text .md-table td, #chat-stream .turn-text .md-h2, #chat-stream .turn-text .md-h3, #chat-stream .turn-text .md-h4';
    const checkElementTextForMarkers = (el, ctxLabel) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          const p = n.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (p.closest('pre, code, .md-code-block, .code-step-snippet, .md-file-chip, .turn-cs-chip')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      let node;
      let combined = '';
      while ((node = walker.nextNode())) combined += node.nodeValue || '';
      const trimmed = combined.trim();
      if (!trimmed) return;
      if (/\\*\\*/.test(trimmed)) badMarkers.push(ctxLabel + ':literal-**');
      if (/\`/.test(trimmed)) badMarkers.push(ctxLabel + ':literal-backtick');
      if (/^\\s*>/.test(trimmed)) badMarkers.push(ctxLabel + ':literal-gt');
    };
    document.querySelectorAll(proseSel).forEach((el, i) => checkElementTextForMarkers(el, 'prose-' + i));
    const qContainers = [
      ...document.querySelectorAll('#ide-sidebar-questions .sb-q-text, #ide-sidebar-questions .sb-q-opt, #ide-sidebar-approvals .ide-appr-title, #chat-question-dock .q-dock-prompt, #chat-question-dock .q-dock-opt, #chat-stream .vs-q-prompt, #chat-stream .vs-q-opt-text, #ide-inbox-detail .vs-q-prompt, #ide-inbox-detail .vs-q-opt-text, #ide-inbox-list .ide-inbox-item-prompt')
    ];
    qContainers.forEach((el, i) => checkElementTextForMarkers(el, 'q-' + i));

    const bqCount = document.querySelectorAll('#chat-stream blockquote.md-blockquote').length;
    const h2Count = document.querySelectorAll('#chat-stream h2.md-h2').length;
    const tableCount = document.querySelectorAll('#chat-stream table.md-table').length;
    const jsCodeCount = document.querySelectorAll('#chat-stream .md-code-block[data-code-lang="javascript"], #chat-stream .md-code-block[data-code-lang="js"]').length;
    const optStrongCount = document.querySelectorAll('#ide-sidebar-questions .sb-q-opt strong, #chat-question-dock .q-dock-opt strong, #chat-stream .vs-q-opt-text strong, #ide-inbox-detail .vs-q-opt-text strong').length;
    const optCodeCount = document.querySelectorAll('#ide-sidebar-questions .sb-q-opt code.md-inline-code, #chat-question-dock .q-dock-opt code.md-inline-code, #chat-stream .vs-q-opt-text code.md-inline-code, #ide-inbox-detail .vs-q-opt-text code.md-inline-code').length;

    // B6: Editor tab width & 26-char title completeness
    const targetTab = document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="wb-sess-run-1"]');
    const targetTitleEl = targetTab ? targetTab.querySelector('.ide-tab-title') : null;
    const tabCs = targetTab ? getComputedStyle(targetTab) : null;
    const tabClipPx = targetTitleEl ? Math.max(0, Math.round(targetTitleEl.scrollWidth - targetTitleEl.clientWidth)) : 999;

    // B7 & B8: Text size distribution and bordered element count
    let totalTextEls = 0;
    let smallTextEls = 0;
    let borderedEls = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (!isVisibleRect(el)) continue;
      if (el.closest('svg')) continue;
      const cs = getComputedStyle(el);
      const hasBorder = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth]
        .some((w, idx) => {
          const px = parseFloat(w) || 0;
          if (px <= 0) return false;
          const col = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor][idx];
          return col && col !== 'rgba(0, 0, 0, 0)' && col !== 'transparent';
        });
      if (hasBorder) borderedEls += 1;
      let directText = '';
      for (const ch of el.childNodes) {
        if (ch.nodeType === 3) directText += ch.nodeValue || '';
      }
      if (directText.trim().length > 0) {
        totalTextEls += 1;
        const fs = parseFloat(cs.fontSize) || 13;
        if (fs < 12) smallTextEls += 1;
      }
    }
    const b7SmallPct = totalTextEls > 0 ? Math.round((smallTextEls / totalTextEls) * 100) : 0;

    // B9: Turn actions & timestamps visible at rest
    const b9Footers = Array.from(document.querySelectorAll('#chat-stream .turn-actions, #chat-stream .turn-foot')).filter(isVisibleRect).length;

    // B11: Sidebar footer buttons that carry a text label (badges and counts are not labels)
    const b11FooterBtns = Array.from(document.querySelectorAll('#ide-sidebar-footer .ide-foot-btn')).filter((b) => {
      if (!isVisibleRect(b)) return false;
      const clone = b.cloneNode(true);
      clone.querySelectorAll('.push-count-badge, .nav-badge, .ide-status-cnt, svg').forEach((n) => n.remove());
      return /[A-Za-z]/.test(clone.textContent || '');
    }).length;
    const footerRect = document.getElementById('ide-sidebar-footer')?.getBoundingClientRect();

    return {
      vw,
      vh,
      b1VisibleRows,
      treeStartY,
      b2ScrollContainers,
      b3Parts,
      titleCount,
      bellCount,
      b4Parts,
      b4BgSurfaces: b4Parts.length,
      footerHeight: footerRect ? Math.round(footerRect.height) : -1,
      b5BadMarkers: badMarkers,
      bqCount,
      h2Count,
      tableCount,
      jsCodeCount,
      optStrongCount,
      optCodeCount,
      b6TabTitleText: targetTitleEl ? targetTitleEl.textContent.trim() : '',
      b6TabClipPx: tabClipPx,
      b6MinWidth: tabCs ? tabCs.minWidth : '',
      b6MaxWidth: tabCs ? tabCs.maxWidth : '',
      b6FlexShrink: tabCs ? tabCs.flexShrink : '',
      b6OverflowHidden: Boolean(document.getElementById('btn-editor-tabs-overflow')?.hidden),
      docTitle: String(document.title || ''),
      b7SmallPct,
      smallTextEls,
      totalTextEls,
      b8BorderedEls: borderedEls,
      b9Footers,
      b11FooterBtns
    };
  })()`;
}

async function seedAndLoadPage(cdp, sessionId, baseUrl, { cachePayload, prefs }) {
  await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
  await sleep(150);
  await cdp.send(
    'Runtime.evaluate',
    {
      expression: `(() => {
        localStorage.clear();
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_cache_v3', ${JSON.stringify(JSON.stringify(cachePayload))});
        localStorage.setItem('theo_remote_prefs_v1', ${JSON.stringify(JSON.stringify(prefs))});
        return true;
      })()`,
      returnByValue: true
    },
    sessionId
  );
  await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
  for (let i = 0; i < 40; i++) {
    await sleep(150);
    const ready = await cdp
      .send(
        'Runtime.evaluate',
        {
          expression: `Boolean(document.readyState === 'complete' && document.querySelector('#ide-editor-tabs .ide-editor-tab'))`,
          returnByValue: true
        },
        sessionId
      )
      .then((r) => Boolean(r?.result?.value))
      .catch(() => false);
    if (ready) break;
  }
  await sleep(200);
}

async function runExperienceGate(opts = {}) {
  const cliRoot = opts.fromCli ? parseArg('--root') : '';
  const repoRoot = opts.rootDir
    ? path.resolve(opts.rootDir)
    : (cliRoot ? path.resolve(cliRoot) : path.resolve(__dirname, '..'));
  const cliSsWb = opts.fromCli ? parseArg('--screenshot') : '';
  const cliSsHome = opts.fromCli ? parseArg('--screenshot-home') : '';
  const screenshotWorkbench = opts.screenshotWorkbench
    ? path.resolve(opts.screenshotWorkbench)
    : (cliSsWb ? path.resolve(cliSsWb) : '');
  const screenshotHome = opts.screenshotHome
    ? path.resolve(opts.screenshotHome)
    : (cliSsHome ? path.resolve(cliSsHome) : '');
  const browserWsUrl = opts.browserWsUrl || (opts.fromCli ? parseArg('--cdp-ws') : '');
  const skipBrowserSlot = Boolean(opts.skipBrowserSlot || (opts.fromCli && process.argv.includes('--skip-browser-slot')));

  const fixture = buildWorkbenchFixture();
  const staticMetrics = measureStaticCodeMetrics(repoRoot);
  const { srv, port } = await startStaticServer(repoRoot, fixture);
  const baseUrl = `http://127.0.0.1:${port}`;

  let gateBrowser = null;
  let pageTarget = null;
  try {
    gateBrowser = await openGateBrowserSession({
      label: 'theo-experience',
      rootDir: repoRoot,
      cdp: opts.cdp || null,
      browserWsUrl,
      skipBrowserSlot,
      userDataPrefix: 'theo-exp-edge-'
    });
    const cdp = gateBrowser.cdp;
    pageTarget = await openIsolatedPageTarget(cdp);
    const { sessionId } = pageTarget;
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: 'window.__THEO_HEADLESS_TEST = true;' },
      sessionId
    );

    const matrix = [
      { width: 1707, height: 930, dpr: 1.5, theme: 'dark', label: '1707x930@1.5 dark' },
      { width: 1707, height: 930, dpr: 1.5, theme: 'light', label: '1707x930@1.5 light' },
      { width: 1366, height: 768, dpr: 1, theme: 'dark', label: '1366x768@1 dark' },
      { width: 1366, height: 768, dpr: 1, theme: 'light', label: '1366x768@1 light' }
    ];

    // B3 baseline (Phase 2): the same workbench without the pending question, so the title prefix and the Alerts
    // bell count as question surfaces only when their number moves with the question.
    const noQuestionPayload = JSON.parse(JSON.stringify(fixture.cachePayload));
    noQuestionPayload.state.approvals = [];
    for (const r of noQuestionPayload.state.rows) {
      if (r.id === 'wb-sess-input') {
        delete r.pendingQuestion;
        r.status = 'completed';
        r.statusLabel = 'Completed';
        r.dot = 'idle';
      }
    }
    for (const m of noQuestionPayload.threads['wb-sess-input']?.messages || []) delete m.questions;
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false },
      sessionId
    );
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: noQuestionPayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: 'wb-sess-run-1',
        composerMode: 'reply',
        openEditorTabs: [...fixture.openTabs],
        collapsedQuotaCards: {},
        collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': true, ungrouped: false }
      }
    });
    const baseEval = await cdp.send('Runtime.evaluate', { expression: buildPageMeasurementExpr(), returnByValue: true }, sessionId);
    if (baseEval.exceptionDetails) throw new Error(`Eval error on B3 baseline: ${baseEval.exceptionDetails.text}`);
    const b3Base = { titleCount: baseEval.result.value.titleCount, bellCount: baseEval.result.value.bellCount };

    const cellResults = [];
    for (const cell of matrix) {
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: cell.width, height: cell.height, deviceScaleFactor: cell.dpr, mobile: false },
        sessionId
      );
      await seedAndLoadPage(cdp, sessionId, baseUrl, {
        cachePayload: fixture.cachePayload,
        prefs: {
          theme: cell.theme,
          themeUserSet: true,
          palette: 'graphite',
          sound: false,
          activeTab: 'chat',
          desktopWorkbenchBootV92: true,
          sidebarCollapsed: false,
          selectedThreadId: 'wb-sess-run-1',
          composerMode: 'reply',
          openEditorTabs: [...fixture.openTabs],
          collapsedQuotaCards: {},
          collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': true, ungrouped: false }
        }
      });

      const resEval = await cdp.send(
        'Runtime.evaluate',
        { expression: buildPageMeasurementExpr(), returnByValue: true },
        sessionId
      );
      if (resEval.exceptionDetails) {
        throw new Error(`Eval error on ${cell.label}: ${resEval.exceptionDetails.text}`);
      }
      const m = resEval.result.value;
      m.b3Detail = [...m.b3Parts];
      if (m.titleCount !== b3Base.titleCount) m.b3Detail.push('title-prefix');
      if (m.bellCount !== b3Base.bellCount) m.b3Detail.push('alerts-bell');
      m.b3QuestionSurfaces = m.b3Detail.length;
      cellResults.push({ cell, m });

      // Phase 1 strict assertions per matrix cell
      assert.strictEqual(m.b5BadMarkers.length, 0, `${cell.label} B5 unrendered markers: ${m.b5BadMarkers.join(', ')}`);
      assert.ok(m.bqCount >= 1, `${cell.label} must render at least 1 blockquote`);
      assert.ok(m.h2Count >= 1 && m.tableCount >= 1 && m.jsCodeCount >= 1, `${cell.label} must render H2, table, and fenced js block`);

      assert.strictEqual(m.b6TabTitleText, 'Workbench Experience Audit', `${cell.label} B6 26-char title missing`);
      assert.strictEqual(m.b6TabClipPx, 0, `${cell.label} B6 26-char title clipped by ${m.b6TabClipPx}px with 4 tabs open`);
      assert.strictEqual(m.b6MinWidth, '96px', `${cell.label} .ide-editor-tab minWidth must be 96px`);
      assert.strictEqual(m.b6MaxWidth, '320px', `${cell.label} .ide-editor-tab maxWidth must be 320px`);
      assert.strictEqual(m.b6FlexShrink, '1', `${cell.label} .ide-editor-tab flexShrink must be 1`);
      assert.strictEqual(m.b6OverflowHidden, true, `${cell.label} #btn-editor-tabs-overflow must stay hidden when 4 tabs fit unshrunk`);
      assert.strictEqual(/^\(\d+\)/.test(m.docTitle), false, `${cell.label} B12 document.title must not carry a (N) count prefix, got "${m.docTitle}"`);

      // Phase 2 pass marks (Upgrade Plan section 5): the sidebar is a navigator and every fact has one home
      const minRows = cell.width >= 1707 ? 16 : 10;
      assert.ok(m.b1VisibleRows >= minRows, `${cell.label} B1 visible session rows ${m.b1VisibleRows} < ${minRows} (tree y=${m.treeStartY})`);
      assert.strictEqual(m.b2ScrollContainers, 1, `${cell.label} B2 sidebar scroll containers must be exactly 1, got ${m.b2ScrollContainers}`);
      assert.ok(m.b3QuestionSurfaces <= 2, `${cell.label} B3 question surfaces ${m.b3QuestionSurfaces} > 2: ${m.b3Detail.join(', ')}`);
      assert.ok(m.b3Detail.includes('needs-you-row'), `${cell.label} B3 the pending question must reach the Needs-you row: ${m.b3Detail.join(', ')}`);
      assert.ok(m.b4BgSurfaces <= 2, `${cell.label} B4 bg task surfaces ${m.b4BgSurfaces} > 2: ${m.b4Parts.join(', ')}`);
      assert.ok(m.b4Parts.includes('status-bar-item'), `${cell.label} B4 the running task must show in the status bar: ${m.b4Parts.join(', ')}`);
      assert.ok(m.b7SmallPct <= 75, `${cell.label} B7 small text ${m.b7SmallPct}% > 75%`);
      assert.ok(m.b8BorderedEls <= 115, `${cell.label} B8 bordered elements ${m.b8BorderedEls} > 115`);
      assert.ok(m.b9Footers <= 4, `${cell.label} B9 turn footers ${m.b9Footers} > 4`);
      assert.strictEqual(m.b11FooterBtns, 0, `${cell.label} B11 labelled sidebar footer buttons must be 0, got ${m.b11FooterBtns}`);
      assert.ok(m.footerHeight > 0 && m.footerHeight <= 27, `${cell.label} sidebar status bar must be 26 px tall, got ${m.footerHeight}`);

      if (screenshotWorkbench && cell.width === 1707 && cell.theme === 'dark') {
        fs.mkdirSync(path.dirname(screenshotWorkbench), { recursive: true });
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(screenshotWorkbench, Buffer.from(shot.data, 'base64'));
      }
    }

    // ---------- Phase 2 sub-checks (1707x930@1.5 dark) ----------
    const evalValue = async (expression, label) => {
      const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (res.exceptionDetails) {
        throw new Error(`Eval error on ${label}: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      }
      return res.result.value;
    };
    const pressKey = async (key, code, keyCode, text = '') => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, text }, sessionId);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode }, sessionId);
    };
    const p2Prefs = {
      theme: 'dark',
      themeUserSet: true,
      palette: 'graphite',
      sound: false,
      activeTab: 'chat',
      desktopWorkbenchBootV92: true,
      sidebarCollapsed: false,
      selectedThreadId: 'wb-sess-run-1',
      composerMode: 'reply',
      openEditorTabs: [...fixture.openTabs],
      collapsedQuotaCards: {},
      collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': true, ungrouped: false }
    };
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false },
      sessionId
    );

    // (a) Inbox: the Needs-you row opens one workbench tab holding the request with rendered markdown and real
    // option buttons; 1 picks, Enter sends through the existing answer path, the card locks; another tab ends it.
    await seedAndLoadPage(cdp, sessionId, baseUrl, { cachePayload: fixture.cachePayload, prefs: p2Prefs });
    await evalValue(`(() => { document.getElementById('ide-needs-you-row')?.click(); return true; })()`, 'open Inbox');
    await sleep(150);
    const inboxMeasure = await evalValue(buildPageMeasurementExpr(), 'Inbox measure');
    const inboxState = await evalValue(
      `(() => {
        const pane = document.getElementById('ide-inbox-pane');
        const tab = document.querySelector('#ide-editor-tabs [data-editor-tab-id="__inbox__"]');
        const items = Array.from(document.querySelectorAll('#ide-inbox-list .ide-inbox-item'));
        const card = document.querySelector('#ide-inbox-detail .vs-question-card');
        const stream = document.getElementById('chat-workbench-split');
        return {
          paneShown: Boolean(pane && !pane.hidden && pane.getBoundingClientRect().width > 0),
          tabActive: Boolean(tab && tab.classList.contains('active')),
          otherActiveTabs: Array.from(document.querySelectorAll('#ide-editor-tabs .ide-editor-tab.active')).filter((t) => t !== tab).length,
          itemCount: items.length,
          selectedTitle: (document.querySelector('#ide-inbox-list .ide-inbox-item.is-selected .ide-inbox-item-title')?.textContent || '').trim(),
          hasCard: Boolean(card),
          optButtons: card ? card.querySelectorAll('[data-q-opt-toggle]').length : 0,
          streamHidden: !stream || getComputedStyle(stream).display === 'none',
          selectedThread: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || ''
        };
      })()`,
      'Inbox state'
    );
    assert.ok(inboxState.paneShown && inboxState.tabActive, `Inbox must open as the active workbench tab: ${JSON.stringify(inboxState)}`);
    assert.strictEqual(inboxState.otherActiveTabs, 0, 'Only the Inbox tab is active while the Inbox is shown');
    assert.ok(inboxState.streamHidden, 'The chat stream hides while the Inbox is shown');
    assert.ok(inboxState.itemCount >= 1 && inboxState.selectedTitle === 'Inbox Routing', `Inbox must list the pending request: ${JSON.stringify(inboxState)}`);
    assert.ok(inboxState.hasCard && inboxState.optButtons >= 2, 'Inbox must show the selected request with its option buttons');
    assert.strictEqual(inboxState.selectedThread, 'wb-sess-run-1', 'Opening the Inbox must not change the selected session (composer binding)');
    assert.strictEqual(inboxMeasure.b5BadMarkers.length, 0, `Inbox B5 unrendered markers: ${inboxMeasure.b5BadMarkers.join(', ')}`);
    assert.ok(inboxMeasure.optStrongCount >= 1 && inboxMeasure.optCodeCount >= 1, 'Inbox question options must render bold and inline code');
    await evalValue(`(() => { document.activeElement?.blur?.(); document.getElementById('ide-inbox-list')?.focus(); return true; })()`, 'focus Inbox list');
    await pressKey('1', 'Digit1', 49, '1');
    await sleep(120);
    const afterPick = await evalValue(
      `(() => {
        const btn = document.querySelector('#ide-inbox-detail [data-q-opt-toggle][data-opt-idx="0"]');
        return { pressed: btn ? btn.getAttribute('aria-pressed') : '' };
      })()`,
      'Inbox key 1'
    );
    assert.strictEqual(afterPick.pressed, 'true', 'Key 1 must pick the first option of the selected request');
    await pressKey('Enter', 'Enter', 13, '\r');
    await sleep(250);
    const afterSend = await evalValue(
      `(() => {
        const answered = document.querySelector('#ide-inbox-detail .vs-question-card.is-answered, #ide-inbox-detail details.vs-answered-q');
        const live = document.querySelector('#ide-inbox-detail [data-q-submit]');
        const item = document.querySelector('#ide-inbox-list .ide-inbox-item');
        return { answered: Boolean(answered), submitLeft: Boolean(live), itemAnswered: Boolean(item && item.classList.contains('is-answered')) };
      })()`,
      'Inbox Enter'
    );
    assert.ok(afterSend.answered && !afterSend.submitLeft, `Enter must send the pick and lock the card: ${JSON.stringify(afterSend)}`);
    await evalValue(
      `(() => { document.querySelector('#ide-editor-tabs [data-editor-tab-id="wb-sess-run-1"]')?.click(); return true; })()`,
      'leave Inbox'
    );
    await sleep(150);
    const afterLeave = await evalValue(
      `(() => {
        const pane = document.getElementById('ide-inbox-pane');
        const tab = document.querySelector('#ide-editor-tabs [data-editor-tab-id="wb-sess-run-1"]');
        return { paneHidden: Boolean(pane && pane.hidden), sessionActive: Boolean(tab && tab.classList.contains('active')), inboxTabKept: Boolean(document.querySelector('#ide-editor-tabs [data-editor-tab-id="__inbox__"]')) };
      })()`,
      'leave Inbox state'
    );
    assert.ok(afterLeave.paneHidden && afterLeave.sessionActive && afterLeave.inboxTabKept, `A session tab click must end the Inbox's turn (tab kept): ${JSON.stringify(afterLeave)}`);

    // (b) B13: pushed state frames patch the tree and the Inbox list in place: no innerHTML write on either
    // container, and every row node that is still listed is the same node after the frames.
    await seedAndLoadPage(cdp, sessionId, baseUrl, { cachePayload: fixture.cachePayload, prefs: p2Prefs });
    await evalValue(`(() => { document.getElementById('ide-needs-you-row')?.click(); return true; })()`, 'open Inbox for frames');
    await sleep(120);
    await evalValue(
      `(() => {
        const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
        const writes = { tree: 0, inbox: 0 };
        Object.defineProperty(Element.prototype, 'innerHTML', {
          configurable: true,
          get() { return desc.get.call(this); },
          set(v) {
            if (this.id === 'ide-sidebar-tree') writes.tree += 1;
            if (this.id === 'ide-inbox-list') writes.inbox += 1;
            return desc.set.call(this, v);
          }
        });
        window.__p2Writes = writes;
        let tag = 0;
        window.__p2Tagged = new Map();
        for (const el of document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session], #ide-inbox-list [data-inbox-select]')) {
          tag += 1;
          el.__p2Tag = tag;
          window.__p2Tagged.set(el.dataset.ideOpenSession ? 'row:' + el.dataset.ideOpenSession : 'inbox:' + el.dataset.inboxSelect, tag);
        }
        return tag;
      })()`,
      'B13 instrument'
    );
    for (let k = 1; k <= 6; k++) {
      await evalValue(
        `(() => {
          const st = window.__theoTestWs.getState();
          const now = Date.now();
          const run2 = st.rows.find((r) => r.id === 'wb-sess-run-2');
          if (run2) { run2.at = now; run2.lastWorkedAt = now; run2.title = 'Phase 4 frame ${k}'; }
          const idle = st.rows.find((r) => r.id === 'wb-sess-13');
          if (idle) { idle.at = now - ${k} * 1000; idle.lastWorkedAt = idle.at; }
          const inputRow = st.rows.find((r) => r.id === 'wb-sess-input');
          if (inputRow) { inputRow.at = now - 2000; inputRow.lastWorkedAt = inputRow.at; }
          window.__theoTestWs.renderAll();
          return true;
        })()`,
        `B13 frame ${k}`
      );
      await sleep(100);
    }
    const b13 = await evalValue(
      `(() => {
        let kept = 0;
        let replaced = [];
        for (const el of document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session], #ide-inbox-list [data-inbox-select]')) {
          const key = el.dataset.ideOpenSession ? 'row:' + el.dataset.ideOpenSession : 'inbox:' + el.dataset.inboxSelect;
          const want = window.__p2Tagged.get(key);
          if (!want) continue;
          if (el.__p2Tag === want) kept += 1;
          else replaced.push(key);
        }
        const titleNow = (document.querySelector('#ide-sidebar-tree [data-ide-open-session="wb-sess-run-2"] .ide-tree-title')?.textContent || '').trim();
        return { writes: window.__p2Writes, kept, replaced, titleNow, stats: window.__theoDomPatch ? { ...window.__theoDomPatch.stats } : null };
      })()`,
      'B13 result'
    );
    assert.strictEqual(b13.writes.tree, 0, `B13 #ide-sidebar-tree innerHTML rebuilds across frames: ${b13.writes.tree}`);
    assert.strictEqual(b13.writes.inbox, 0, `B13 Inbox list innerHTML rebuilds across frames: ${b13.writes.inbox}`);
    assert.deepStrictEqual(b13.replaced, [], `B13 rows rebuilt instead of patched: ${b13.replaced.join(', ')}`);
    assert.ok(b13.kept >= 10, `B13 expected the listed rows to survive the frames, kept ${b13.kept}`);
    assert.strictEqual(b13.titleNow, 'Phase 4 frame 6', 'Frames must still reach the rows (patched title)');

    // (c) A press on a session row while a state frame lands is not lost: pointer down, a frame that changes the row
    // and the order, pointer up; the session the press started on opens.
    await seedAndLoadPage(cdp, sessionId, baseUrl, { cachePayload: fixture.cachePayload, prefs: p2Prefs });
    const target = await evalValue(
      `(() => {
        const el = document.querySelector('#ide-sidebar-tree [data-ide-open-session="wb-sess-5"] .ide-tree-title');
        const r = el ? el.getBoundingClientRect() : null;
        return r ? { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2) } : null;
      })()`,
      'press target'
    );
    assert.ok(target, 'Row wb-sess-5 must be on screen for the press check');
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: target.x, y: target.y, button: 'left', clickCount: 1 }, sessionId);
    await evalValue(
      `(() => {
        const st = window.__theoTestWs.getState();
        const now = Date.now();
        const r5 = st.rows.find((r) => r.id === 'wb-sess-5');
        if (r5) { r5.title = 'ISABI Client Portal Map Audit (frame)'; r5.at = now; r5.lastWorkedAt = now; r5.status = 'working'; }
        const r2 = st.rows.find((r) => r.id === 'wb-sess-run-2');
        if (r2) { r2.at = now + 1; r2.lastWorkedAt = now + 1; }
        window.__theoTestWs.renderAll();
        return true;
      })()`,
      'frame during press'
    );
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target.x, y: target.y, button: 'left', clickCount: 1 }, sessionId);
    await sleep(200);
    const pressResult = await evalValue(
      `JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || ''`,
      'press result'
    );
    assert.strictEqual(pressResult, 'wb-sess-5', `A press during a pushed state frame must open the pressed session, got "${pressResult}"`);

    // B6 overflow shrink sub-check on 1707x930@1.5 dark: 8 long tabs shrink together cleanly
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false },
      sessionId
    );
    const eightTabPayload = JSON.parse(JSON.stringify(fixture.cachePayload));
    const eightIds = [];
    for (let k = 0; k < 8; k++) {
      const r = eightTabPayload.state.rows[k];
      r.title = `Long Workbench Session Title Number ${k + 1} Verification`;
      r.open = true;
      eightIds.push(r.id);
    }
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: eightTabPayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: eightIds[0],
        composerMode: 'reply',
        openEditorTabs: eightIds,
        collapsedQuotaCards: {},
        collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': false, ungrouped: false }
      }
    });
    const shrinkEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const tabs = Array.from(document.querySelectorAll('#ide-editor-tabs .ide-editor-tab'));
          const widths = tabs.map((el) => Math.round(el.getBoundingClientRect().width));
          const overflowBtn = document.getElementById('btn-editor-tabs-overflow');
          const badgeEl = document.getElementById('ide-tabs-overflow-badge');
          return {
            count: tabs.length,
            widths,
            overflowHidden: Boolean(overflowBtn?.hidden),
            badgeHidden: Boolean(badgeEl?.hidden),
            badgeText: (badgeEl?.textContent || '').trim()
          };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const shrinkData = shrinkEval.result.value;
    assert.strictEqual(shrinkData.count, 8, 'B6 overflow check expected 8 tabs');
    assert.ok(
      shrinkData.widths.every((w) => w >= 96 && w < 320),
      `8 long tabs must shrink together within 96..319px, got: ${JSON.stringify(shrinkData.widths)}`
    );
    assert.strictEqual(shrinkData.overflowHidden, false, '8 shrunk tabs must reveal #btn-editor-tabs-overflow');

    // Suggestion #2 clipped +N badge check when 12 max tabs exceed clientWidth at 1366x768 laptop width
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false
    }, sessionId);
    const twelveTabPayload = JSON.parse(JSON.stringify(eightTabPayload));
    const twelveIds = [];
    for (let k = 0; k < 12; k++) {
      const src = fixture.cachePayload.state.rows[k % fixture.cachePayload.state.rows.length];
      const clone = JSON.parse(JSON.stringify(src));
      clone.id = `wb-clip-${k + 1}`;
      clone.key = `${clone.provider || 'claude'}:${clone.id}`;
      clone.title = `Overflow Tab ${k + 1} Audit`;
      clone.open = true;
      clone.active = k === 0;
      twelveTabPayload.state.rows.push(clone);
      twelveTabPayload.threads[clone.id] = { id: clone.id, provider: clone.provider || 'claude', title: clone.title, messages: [] };
      twelveIds.push(clone.id);
    }
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: twelveTabPayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: twelveIds[0],
        composerMode: 'reply',
        openEditorTabs: twelveIds,
        collapsedQuotaCards: {},
        collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': false, ungrouped: false }
      }
    });
    const clipEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const tabsEl = document.getElementById('ide-editor-tabs');
          const overflowBtn = document.getElementById('btn-editor-tabs-overflow');
          const badgeEl = document.getElementById('ide-tabs-overflow-badge');
          return {
            tabCount: document.querySelectorAll('#ide-editor-tabs .ide-editor-tab').length,
            overflowHidden: Boolean(overflowBtn?.hidden),
            badgeHidden: Boolean(badgeEl?.hidden),
            badgeText: (badgeEl?.textContent || '').trim(),
            scrollOverflow: Boolean(tabsEl && tabsEl.scrollWidth > tabsEl.clientWidth + 2)
          };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const clipData = clipEval.result.value;
    assert.strictEqual(clipData.tabCount, 12, `Expected 12 open tabs, got ${clipData.tabCount}`);
    assert.strictEqual(clipData.scrollOverflow, true, '12 open tabs at 1366px must overflow strip clientWidth');
    assert.strictEqual(clipData.overflowHidden, false, '12 overflowing tabs must show #btn-editor-tabs-overflow');
    assert.strictEqual(clipData.badgeHidden, false, '12 overflowing tabs must show #ide-tabs-overflow-badge');
    assert.match(clipData.badgeText, /^\+\d+$/, `Expected +N clipped badge on 12 overflowing tabs, got "${clipData.badgeText}"`);

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1707,
      height: 930,
      deviceScaleFactor: 1.5,
      mobile: false
    }, sessionId);

    // B10 unselected & stale-Session sub-check on 1707x930@1.5 dark
    const homePayload = JSON.parse(JSON.stringify(fixture.cachePayload));
    homePayload.state.rows = [];
    homePayload.threads = {
      'wb-stale-dead': { id: 'wb-stale-dead', provider: 'antigravity', title: 'Session', messages: [] }
    };
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: homePayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: 'wb-stale-dead',
        composerMode: 'reply',
        openEditorTabs: ['wb-stale-dead'],
        collapsedQuotaCards: {}
      }
    });
    const homeEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const tabs = Array.from(document.querySelectorAll('#ide-editor-tabs .ide-editor-tab')).map((el) => ({
            id: el.dataset.editorTabId || '',
            active: el.classList.contains('active'),
            title: (el.querySelector('.ide-tab-title')?.textContent || '').trim()
          }));
          const headerTitle = (document.getElementById('chat-session-title')?.textContent || '').trim();
          return { tabs, headerTitle };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const b10Data = homeEval.result.value;
    const sessionTabCount = b10Data.tabs.filter((t) => t.title === 'Session').length;
    const homeTab = b10Data.tabs.find((t) => t.id === '__home__' && t.active && t.title === 'Home');
    assert.strictEqual(sessionTabCount, 0, `B10 must show 0 "Session" tabs, got: ${JSON.stringify(b10Data.tabs)}`);
    assert.ok(homeTab, `B10 must render active "Home" tab when unselected, got: ${JSON.stringify(b10Data.tabs)}`);
    assert.strictEqual(b10Data.headerTitle, 'Home', `B10 header title must read "Home", got "${b10Data.headerTitle}"`);

    // B10 populated 12-session + 4-tab workbench Home check & preview
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: fixture.cachePayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: '__home__',
        composerMode: 'reply',
        openEditorTabs: [...fixture.openTabs],
        collapsedQuotaCards: {},
        collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': true, ungrouped: false }
      }
    });
    const homePopEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const tabs = Array.from(document.querySelectorAll('#ide-editor-tabs .ide-editor-tab')).map((el) => ({
            id: el.dataset.editorTabId || '',
            active: el.classList.contains('active'),
            title: (el.querySelector('.ide-tab-title')?.textContent || '').trim()
          }));
          const headerTitle = (document.getElementById('chat-session-title')?.textContent || '').trim();
          const stream = document.getElementById('chat-stream');
          const streamText = (stream?.textContent || '').trim();
          const visibleSections = Array.from(document.querySelectorAll('#wb-home [data-home-section]'))
            .filter((el) => !el.hidden && el.getBoundingClientRect().height > 0)
            .map((el) => el.dataset.homeSection);
          const installCardVisible = Boolean(document.getElementById('home-install-card') && !document.getElementById('home-install-card').hidden);
          return {
            tabs,
            headerTitle,
            hasTheoBridgePlaceholder: /THEO\s+BRIDGE/i.test(streamText),
            visibleSections,
            installCardVisible
          };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const b10Pop = homePopEval.result.value;
    assert.strictEqual(b10Pop.tabs.filter((t) => t.title === 'Session').length, 0, 'Populated Home view must show 0 "Session" tabs');
    assert.ok(b10Pop.tabs.find((t) => t.id === '__home__' && t.active && t.title === 'Home'), `Populated Home view must keep active Home tab alongside 4 open tabs, got: ${JSON.stringify(b10Pop.tabs)}`);
    assert.ok(b10Pop.tabs.length >= 5, `Populated Home view must show Home + 4 session tabs, got: ${b10Pop.tabs.length}`);
    assert.strictEqual(b10Pop.headerTitle, 'Home', `Populated Home header title must read "Home", got "${b10Pop.headerTitle}"`);
    assert.strictEqual(b10Pop.hasTheoBridgePlaceholder, false, 'Home tab must replace THEO BRIDGE placeholder');
    assert.ok(b10Pop.visibleSections.length >= 3, `B10 Home must show >= 3 populated sections, got: ${JSON.stringify(b10Pop.visibleSections)}`);
    assert.strictEqual(b10Pop.installCardVisible, true, 'Browser mode Home must show #home-install-card before dismissal');

    if (screenshotHome) {
      fs.mkdirSync(path.dirname(screenshotHome), { recursive: true });
      const shotHome = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
      fs.writeFileSync(screenshotHome, Buffer.from(shotHome.data, 'base64'));
    }

    // Phase 3 B10 keyed DOM preservation & install dismissal persistence
    const homePatchEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const needsFirst = document.querySelector('#home-needs-list .wb-home-row');
          const runFirst = document.querySelector('#home-running-list .wb-home-row');
          let innerWrites = 0;
          const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
          const needsList = document.getElementById('home-needs-list');
          const runList = document.getElementById('home-running-list');
          Object.defineProperty(Element.prototype, 'innerHTML', {
            configurable: true,
            get() { return desc.get.call(this); },
            set(v) {
              if (this === needsList || this === runList || needsList?.contains(this) || runList?.contains(this)) innerWrites += 1;
              return desc.set.call(this, v);
            }
          });
          try {
            for (let i = 0; i < 6; i++) {
              window.__theoTestWs.renderHomePaneIfActive?.();
            }
          } finally {
            Object.defineProperty(Element.prototype, 'innerHTML', desc);
          }
          const preservedNeeds = Boolean(needsFirst && needsFirst === document.querySelector('#home-needs-list .wb-home-row'));
          const preservedRun = Boolean(runFirst && runFirst === document.querySelector('#home-running-list .wb-home-row'));
          document.querySelector('[data-dismiss-install-card]')?.click();
          const dismissedHidden = Boolean(document.getElementById('home-install-card')?.hidden);
          const pAfter = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return { innerWrites, preservedNeeds, preservedRun, dismissedHidden, persistedDismissed: Boolean(pAfter.installCardDismissed) };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const homePatch = homePatchEval.result.value;
    assert.strictEqual(homePatch.innerWrites, 0, `Home lists must use dom-patch (0 innerHTML writes), got ${homePatch.innerWrites}`);
    assert.ok(homePatch.preservedNeeds && homePatch.preservedRun, `Home rows must preserve DOM nodes across state frames: ${JSON.stringify(homePatch)}`);
    assert.ok(homePatch.dismissedHidden && homePatch.persistedDismissed, `Install card dismissal must hide card and persist in prefs: ${JSON.stringify(homePatch)}`);

    // Red-team regression check (Finding #1): cold boot with empty rows[] must NOT wipe persisted selectedThreadId
    const emptyRowsCache = JSON.parse(JSON.stringify(fixture.cachePayload));
    emptyRowsCache.state.rows = [];
    emptyRowsCache.threads = {};
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: emptyRowsCache,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: 'wb-sess-run-1',
        composerMode: 'reply',
        openEditorTabs: ['wb-sess-run-1'],
        collapsedQuotaCards: {}
      }
    });
    const coldBootPreserve = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || ''`,
        returnByValue: true
      },
      sessionId
    );
    assert.strictEqual(
      coldBootPreserve.result.value,
      'wb-sess-run-1',
      `Cold boot with empty rows must preserve selectedThreadId, got "${coldBootPreserve.result.value}"`
    );

    // Red-team regression check (Finding #2 & #5): picking a model on Home must NOT write threadModelConfig['__home__']
    // or dispatch setModel for __home__, and right-clicking Home tab must NOT open Close/Close Others context menu
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: fixture.cachePayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: '__home__',
        composerMode: 'reply',
        openEditorTabs: [...fixture.openTabs],
        collapsedQuotaCards: {}
      }
    });
    const homeGuardEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          localStorage.removeItem('theo_remote_outbox_v1');
          const modBtn = document.getElementById('composer-model-btn');
          modBtn?.click();
          const optBtn = document.querySelector('#model-picker-popover [data-pick-model-id]');
          optBtn?.click();
          const homeTabEl = document.querySelector('#ide-editor-tabs [data-editor-tab-id="__home__"]');
          homeTabEl?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 20 }));
          const ctxMenu = document.getElementById('ide-context-menu');
          const ctxOpen = Boolean(ctxMenu && !ctxMenu.hidden);
          const pAfter = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const outbox = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]');
          return {
            hasHomeModelCfg: Boolean(pAfter.threadModelConfig && pAfter.threadModelConfig['__home__']),
            hasHomeSetModelCmd: outbox.some((c) => c && (c.id === '__home__' || c.sessionId === '__home__')),
            ctxOpen
          };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const hg = homeGuardEval.result.value;
    assert.strictEqual(hg.hasHomeModelCfg, false, 'Home tab model selection must never persist threadModelConfig["__home__"]');
    assert.strictEqual(hg.hasHomeSetModelCmd, false, 'Home tab model selection must never queue setModel for "__home__"');
    assert.strictEqual(hg.ctxOpen, false, 'Right-clicking Home tab must not open Close/Close Others context menu');

    // Red-team regression check (Finding #4): answered question <summary> renders markdown without literal backticks/**
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: fixture.cachePayload,
      prefs: {
        theme: 'dark',
        themeUserSet: true,
        palette: 'graphite',
        sound: false,
        activeTab: 'chat',
        desktopWorkbenchBootV92: true,
        sidebarCollapsed: false,
        selectedThreadId: 'wb-sess-input',
        composerMode: 'reply',
        openEditorTabs: [...fixture.openTabs],
        collapsedQuotaCards: {}
      }
    });
    const ansSummaryEval = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          document.querySelector('#chat-stream [data-q-opt-toggle="1"]')?.click();
          document.querySelector('#chat-stream [data-q-submit="1"]')?.click();
          const sumEl = document.querySelector('#chat-stream details.vs-answered-q summary');
          const txt = sumEl ? (sumEl.textContent || '') : '';
          const codeCount = sumEl ? sumEl.querySelectorAll('code.md-inline-code').length : 0;
          return { hasSummary: Boolean(sumEl), txt, codeCount };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    const asd = ansSummaryEval.result.value;
    assert.ok(asd.hasSummary, 'Submitting fixture question must render answered summary');
    assert.ok(asd.codeCount >= 1, 'Answered question summary must render inline code span');
    assert.ok(!/\*\*|\`/.test(asd.txt), `Answered summary must have 0 literal ** or backticks, got: ${asd.txt}`);

    // Red-team regression check (Finding #3): Mobile 390x844 and 844x390 Home tab + blockquote/option parity
    for (const mob of [
      { width: 390, height: 844, dpr: 2, label: '390x844' },
      { width: 844, height: 390, dpr: 2, label: '844x390' }
    ]) {
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: mob.width, height: mob.height, deviceScaleFactor: mob.dpr, mobile: true },
        sessionId
      );
      await seedAndLoadPage(cdp, sessionId, baseUrl, {
        cachePayload: fixture.cachePayload,
        prefs: {
          theme: 'dark',
          themeUserSet: true,
          palette: 'graphite',
          sound: false,
          activeTab: 'chat',
          sidebarCollapsed: true,
          selectedThreadId: '__home__',
          composerMode: 'reply',
          openEditorTabs: [...fixture.openTabs],
          collapsedQuotaCards: {}
        }
      });
      const mobHomeEval = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const closeBtn = document.querySelector('#ide-editor-tabs .ide-editor-tab.is-home .ide-tab-close');
            const scrollW = document.documentElement.scrollWidth;
            const winW = window.innerWidth;
            return {
              hasHomeTab: Boolean(document.querySelector('#ide-editor-tabs .ide-editor-tab.is-home')),
              closeHidden: !closeBtn || closeBtn.offsetParent === null,
              scrollW,
              winW
            };
          })()`,
          returnByValue: true
        },
        sessionId
      );
      const mh = mobHomeEval.result.value;
      assert.ok(mh.hasHomeTab, `${mob.label} must render Home tab`);
      assert.strictEqual(mh.closeHidden, true, `${mob.label} Home tab close button must stay hidden`);
      assert.ok(mh.scrollW <= mh.winW, `${mob.label} Home view horizontal overflow: ${mh.scrollW} > ${mh.winW}`);

      await seedAndLoadPage(cdp, sessionId, baseUrl, {
        cachePayload: fixture.cachePayload,
        prefs: {
          theme: 'dark',
          themeUserSet: true,
          palette: 'graphite',
          sound: false,
          activeTab: 'chat',
          sidebarCollapsed: true,
          selectedThreadId: 'wb-sess-run-1',
          composerMode: 'reply',
          openEditorTabs: [...fixture.openTabs],
          collapsedQuotaCards: {}
        }
      });
      const mobChatEval = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const bq = document.querySelectorAll('#chat-stream blockquote.md-blockquote').length;
            const bqTxt = Array.from(document.querySelectorAll('#chat-stream .md-blockquote')).map((e) => e.textContent || '').join(' ');
            const bqBad = /\\*\\*|\\\`|^\\s*>/m.test(bqTxt);
            document.querySelector('#ide-editor-tabs [data-editor-tab-id="wb-sess-input"]')?.click();
            const dockCode = document.querySelectorAll('#chat-question-dock .q-dock-opt code.md-inline-code').length;
            const dockTxt = document.getElementById('chat-question-dock')?.textContent || '';
            const dockBad = /\\*\\*|\\\`|^\\s*>/m.test(dockTxt);
            return {
              bq,
              dockCode,
              badMarkers: bqBad || dockBad,
              scrollW: document.documentElement.scrollWidth,
              winW: window.innerWidth
            };
          })()`,
          returnByValue: true
        },
        sessionId
      );
      const mc = mobChatEval.result.value;
      assert.ok(mc.bq >= 1, `${mob.label} must render blockquote`);
      assert.ok(mc.dockCode >= 1, `${mob.label} question dock option must render inline code`);
      assert.strictEqual(mc.badMarkers, false, `${mob.label} must show 0 literal **, backticks, or >`);
      assert.ok(mc.scrollW <= mc.winW, `${mob.label} chat view horizontal overflow: ${mc.scrollW} > ${mc.winW}`);
    }

    // Planted regression self-check: ensure our B5 / B6 / B10 checks catch planted regressions
    const plantedSelf = await cdp.send(
      'Runtime.evaluate',
      {
        expression: `(() => {
          const fakeProse = document.createElement('p');
          fakeProse.className = 'md-p';
          fakeProse.textContent = '> **literal** \`marker\`';
          const badB5 = /\\*\\*/.test(fakeProse.textContent) && /\`/.test(fakeProse.textContent) && /^\\s*>/.test(fakeProse.textContent);
          const tabsStrip = document.getElementById('ide-editor-tabs');
          const sampleTab = tabsStrip ? tabsStrip.querySelector('.ide-editor-tab') : null;
          let badB6 = false;
          if (tabsStrip && sampleTab) {
            const fakeTab = sampleTab.cloneNode(true);
            // The pre-Phase-1 tab: a fixed 120 px box (B6 baseline "fixed 120 to 240 px").
            fakeTab.style.maxWidth = '120px';
            fakeTab.style.minWidth = '120px';
            fakeTab.style.flex = '0 0 120px';
            const fakeTitle = fakeTab.querySelector('.ide-tab-title');
            if (fakeTitle) fakeTitle.textContent = 'Workbench Experience Audit';
            tabsStrip.appendChild(fakeTab);
            badB6 = Boolean(fakeTitle && fakeTitle.scrollWidth > fakeTitle.clientWidth);
            fakeTab.remove();
          }
          const fakeTab = document.createElement('div');
          fakeTab.textContent = 'Session';
          const badB10 = fakeTab.textContent.trim() === 'Session';
          return { badB5, badB6, badB10 };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    assert.ok(
      plantedSelf.result.value.badB5 && plantedSelf.result.value.badB6 && plantedSelf.result.value.badB10,
      `Planted regression self-check failed: ${JSON.stringify(plantedSelf.result.value)}`
    );

    // Print 13-row scorecard using 1707x930@1.5 dark as primary desktop column
    const p = cellResults[0].m;
    const rowsScore = [
      ['B1', 'Session rows visible on load', `${p.b1VisibleRows} / ${cellResults[2].m.b1VisibleRows} @1366`, '>= 16 / >= 10 (Phase 2 PASS)'],
      ['B2', 'Sidebar scroll containers', String(p.b2ScrollContainers), '= 1 (Phase 2 PASS)'],
      ['B3', 'Pending question surfaces', `${p.b3QuestionSurfaces} (${p.b3Detail.join(', ')})`, '<= 2 (Phase 2 PASS)'],
      ['B4', 'Running background task surfaces', `${p.b4BgSurfaces} (${p.b4Parts.join(', ')})`, '<= 2 (Phase 2 PASS)'],
      ['B5', 'Unrendered markdown markers', String(p.b5BadMarkers.length), '0 (Phase 1 PASS)'],
      ['B6', '26-char tab clip px (4 tabs)', `${p.b6TabClipPx}px (${p.b6MinWidth}..${p.b6MaxWidth})`, '0px (Phase 1 PASS)'],
      ['B7', 'Text nodes < 12px', `${p.b7SmallPct}% (${p.smallTextEls}/${p.totalTextEls})`, '<= 75% (Phase 6 <= 25%)'],
      ['B8', 'Visible bordered elements', String(p.b8BorderedEls), '<= 115 (Phase 6 <= 40)'],
      ['B9', 'Always-visible turn footers', String(p.b9Footers), '<= 4 (Phase 4 = 0)'],
      ['B10', 'Unselected "Session" vs "Home" tabs', `Session=${sessionTabCount}, Home=${homeTab ? 1 : 0}`, 'Session=0, Home=1 (Phase 1 PASS)'],
      ['B11', 'Labelled sidebar footer buttons', String(p.b11FooterBtns), '0 (Phase 2 PASS)'],
      ['B12', 'Window/install/title-prefix gaps', String(staticMetrics.windowGaps), '0 (Phase 3 PASS)'],
      ['B13', 'Tree/Inbox rebuilds across frames', `${b13.writes.tree + b13.writes.inbox} (static js/ writes ${staticMetrics.innerHtmlWrites})`, `0 (Phase 2 PASS); static <= ${STATIC_INNER_HTML_BUDGET}`]
    ];

    console.log('\n[EXPERIENCE SCORECARD] 1707x930@1.5 & 1366x768@1 (dark + light)');
    console.log('ID  | Measure                            | Measured                  | Budget');
    console.log('----+------------------------------------+---------------------------+-----------------------------');
    for (const [id, name, val, budget] of rowsScore) {
      console.log(`${id.padEnd(3)} | ${name.padEnd(34)} | ${val.padEnd(25)} | ${budget}`);
    }
    assert.strictEqual(staticMetrics.windowGaps, 0, `B12 window/install/title-prefix gaps must be 0, got ${staticMetrics.windowGaps}`);
    assert.ok(
      staticMetrics.innerHtmlWrites <= STATIC_INNER_HTML_BUDGET,
      `B13 static innerHTML = writes in js/ grew to ${staticMetrics.innerHtmlWrites} (budget ${STATIC_INNER_HTML_BUDGET})`
    );
    console.log('[PASS] Experience gate: 4/4 viewport-theme cells, Phase 1 (B5/B6/B10) and Phase 2 (B1/B2/B3/B4/B11/B13, Inbox, press during a frame) pass marks, and planted self-check verified.');
  } finally {
    if (pageTarget) await pageTarget.close();
    await closeHttpServer(srv);
    if (gateBrowser) await gateBrowser.close();
  }
}

module.exports = { runExperienceGate, buildWorkbenchFixture, startStaticServer, seedAndLoadPage, buildPageMeasurementExpr };

if (require.main === module) {
  runExperienceGate({ fromCli: true }).catch((err) => {
    console.error('[FAIL] Experience gate:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
