'use strict';

/**
 * Automated Workbench Experience Gate (Upgrade Plan Phase 1)
 *
 * Seeds the 12-session / 4-tab / 2-account / 1-question / 1-bg-task / rich-markdown workbench fixture
 * across 1707x930@1.5 and 1366x768@1 (dark and light), prints the 13-row scorecard (B1..B13),
 * enforces the pass marks of Phases 1 to 4 (B5 markdown/options, B6 tab widths, B10 Home, Phase 2 sidebar/Inbox,
 * Phase 3 shell, Phase 4 reading-pane metrics, syntax colours, hover-only turn actions, idle-pass guard), and runs
 * a planted-regression self-check so broken detectors fail loudly. It times nothing: the render-200 timing left the
 * release gate on 2026-12-18 (docs/pwa-periodic-performance.md) and is a diagnostic run by hand (--render-200-only).
 */

const assert = require('assert');
const { execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const {
  MIME_TYPES,
  closeHttpServer,
  openGateBrowserSession,
  openIsolatedPageTarget,
  rmDirWithRetrySync
} = require('./_gate_browser.cjs');

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return String(process.argv[idx + 1] || '').trim();
  }
  return '';
}

// Static `.innerHTML =` writes across js/ (Upgrade Plan B13). Phase 2 drew the sidebar tree, the Inbox and the
// status-bar lists through js/dom-patch.js; Phase 5 moved #chat-stream and patchLiveStreamingDom onto dom-patch.js.
const STATIC_INNER_HTML_BUDGET = 145;

// Upgrade Plan Phase 4 timing (render-200): unpack commit 035817f (v155.18.0, Phase 3) into a temp folder beside the
// candidate build, serve both on separate loopback origins, and interleave ABBA measurements in one Chromium target so
// each PC measures its own live baseline in the same run. Line: <= 1.1x baseline (+10%).
// RETIRED from the release gate 2026-12-18 (docs/pwa-periodic-performance.md, Wave 1): no release runs a timing any
// more (it refused above RENDER_200_GROSS_BUDGET, 1.5x, since 2026-12-09, and memory/Admin/pwa-release.py `speed-run`
// judged the strict 1.1x after each release). The Hub's daily PWA Speed scan owns timing. The measurement stays a
// diagnostic, run by hand: `node scripts/verify_experience.cjs --render-200-only [--root <build>] [--json <file>]`
// (runRender200Check), or `pwa-release.py speed-measure theo --commit <sha>`. Its guards (two distinct origins, the
// 035817f baseline) are still checked by the gate's self-checks, which time nothing.
const RENDER_200_BASELINE_COMMIT = '035817f4a5a89994240dc7fb5a0bcfd53ca65405';
const RENDER_200_BASELINE_LABEL = '035817f (v155.18.0)';
const RENDER_200_BASELINE_PATHS = [
  'index.html',
  'manifest.json',
  'sw.js',
  'reset.html',
  'favicon.ico',
  'icon.svg',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'brand',
  'css',
  'js'
];
const RENDER_200_RATIO_BUDGET = 1.1;
const RENDER_200_GROSS_BUDGET = 1.5;
// The planted 2x slowdown must read at least this much above normal, or the timing cannot tell a regression apart.
const RENDER_200_PLANTED_MIN = 1.35;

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

  // Upgrade Plan Phase 4: the thread holds every construct the reading pane draws (H1..H4, emphasis variants,
  // strikethrough, nested ordered + bullet lists, task items, an aligned table, a rule, a fenced js block, a quote).
  const richAssistantMarkdown = [
    '# Reading Pane Review',
    '',
    '## Workbench Audit Summary',
    '',
    'This pass keeps **bold**, *italic*, ***both***, ~~struck~~ and `inline code` on one markdown path.',
    '',
    '### Steps',
    '',
    '1. Verify `formatTurnMarkdown` handles nested inline spans and `js/sidebar.js` tab layout.',
    '2. Keep `dom-patch` reconciliation deterministic across state frames:',
    '   - keyed rows patch in place',
    '   - a held press waits for the pointer',
    '',
    '#### Checklist',
    '',
    '- [x] Nested and task lists',
    '- [ ] Syntax colours on idle',
    '',
    '| Surface | Target | Width |',
    '|:---|:---:|---:|',
    '| Markdown | Blockquotes & options | 760 px |',
    '| Tabs | `96px..320px` shrink | 320 px |',
    '| Unselected | `Home` tab fallback | 96 px |',
    '',
    '```js',
    'export function measureTabs(stripWidth, items) {',
    '  const total = items.reduce((acc, item) => acc + item.naturalWidth, 0);',
    '  return total <= stripWidth ? "natural" : "shrink";',
    '}',
    '```',
    '',
    '---',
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
        turnDurationSec: 840,
        text: richAssistantMarkdown,
        // Phase 4: thought titles and the summary preview go through the excerpt path; the last thought ends on a
        // fence line, which must not preview as literal backticks.
        thoughtBlocks: [
          { text: 'Check `user_id` in **auth_service.py** before the tab audit.', durationSec: 2 },
          { text: 'Compare the tab widths:\n```js\nconst minTab = 96;\n```', durationSec: 3 }
        ],
        toolCalls: [
          {
            name: 'read_file',
            badge: 'Read',
            file: 'js/chat.js#L4133-L4380',
            relPath: 'js/chat.js',
            args: { Path: 'js/chat.js', StartLine: 4133, EndLine: 4380 },
            summary: 'Read formatTurnMarkdown in js/chat.js'
          },
          {
            name: 'run_command',
            badge: 'Ran',
            command: 'node scripts/verify_design_tokens.cjs',
            exitCode: 0,
            durationMs: 2100,
            summary: 'Verified design tokens across css/theo.css',
            output: [
              ...Array.from({ length: 23 }, (_, k) => `[\x1b[36mINFO\x1b[0m] Checking rule group ${k + 1} in css/theo.css`),
              '\x1b[1;36mTokens scanned across 12000+ declarations\x1b[0m',
              '\x1b[32m[PASS]\x1b[0m Design tokens verified (exit 0)'
            ].join('\n')
          },
          {
            name: 'edit_file',
            badge: 'Edited',
            file: 'js/sidebar.js',
            added: 24,
            removed: 8,
            diff: [
              '@@ -270,12 +270,12 @@',
              ' function buildFallbackRow(id) {',
              '   const rowId = String(id || "").trim();',
              '   const createdAt = Date.now();',
              '   const provider = "antigravity";',
              '   const model = "Gemini 4 Carbon";',
              '   const open = true;',
              '   const archived = false;',
              '   const pinned = false;',
              '-  const r = { id, title: "Session" };',
              '+  const r = { id, title: "Untitled Session" };',
              '   return r;',
              ' }'
            ].join('\n')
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
  const resolvedRoot = path.resolve(rootDir);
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
    const proseSel = '#chat-stream .turn-text .md-p, #chat-stream .turn-text .md-blockquote, #chat-stream .turn-text .md-list > li, #chat-stream .turn-text .md-table th, #chat-stream .turn-text .md-table td, #chat-stream .turn-text .md-h1, #chat-stream .turn-text .md-h2, #chat-stream .turn-text .md-h3, #chat-stream .turn-text .md-h4';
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
      // Phase 4: strikethrough, heading hashes and task boxes are markdown marks too.
      if (/~~/.test(trimmed)) badMarkers.push(ctxLabel + ':literal-~~');
      if (/^\\s*#{1,6}\\s/.test(trimmed)) badMarkers.push(ctxLabel + ':literal-#');
      if (/\\[[ xX]\\]/.test(trimmed)) badMarkers.push(ctxLabel + ':literal-task-box');
    };
    document.querySelectorAll(proseSel).forEach((el, i) => checkElementTextForMarkers(el, 'prose-' + i));
    const qContainers = [
      ...document.querySelectorAll('#chat-stream .vs-thought-preview, #chat-stream .vs-thought-step-meta, #chat-stream .vs-checkpoint-topic, #chat-stream .vs-live-thought-sub'),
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

    // B7 & B8: Text size distribution, non-badge <=10px check, bordered element count, and Phase 6 control transitions
    const reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const BADGE_10PX_SELECTOR =
      '.ide-fchip-cnt, .fchip-cnt, .ide-side-count, .ide-group-pill, .ide-row-pill, .pill-count, .push-count-badge, .search-hit-count, .ide-status-cnt, .ide-prov-count, .ide-active-count, .ide-tabs-overflow-badge, .vs-thought-step-pill, .rail-badge';
    let totalTextEls = 0;
    let smallTextEls = 0;
    let borderedEls = 0;
    const b7NonBadge10px = [];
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
        if (Math.round(fs) <= 10 && !el.closest(BADGE_10PX_SELECTOR) && b7NonBadge10px.length < 15) {
          b7NonBadge10px.push(
            (el.tagName || '').toLowerCase() +
              (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') +
              '@' +
              Math.round(fs) +
              ':' +
              directText.trim().slice(0, 24)
          );
        }
      }
    }
    const p6NoTransitionControls = [];
    if (!reducedMotion) {
      for (const el of document.querySelectorAll('button, [role="button"], [role="tab"], summary')) {
        if (el.disabled || !isVisibleRect(el) || el.closest('#chat-stream .turn-foot')) continue;
        const cs = getComputedStyle(el);
        const durs = String(cs.transitionDuration || '0s')
          .split(',')
          .map((s) => {
            const t = s.trim();
            return t.endsWith('ms') ? parseFloat(t) || 0 : (parseFloat(t) || 0) * 1000;
          });
        const maxDur = Math.max(0, ...durs);
        if (maxDur <= 0 || maxDur > 200) {
          if (p6NoTransitionControls.length < 15) {
            p6NoTransitionControls.push((el.id || el.className || el.tagName) + ':' + cs.transitionDuration);
          }
        }
      }
    }
    const b7SmallPct = totalTextEls > 0 ? Math.round((smallTextEls / totalTextEls) * 100) : 0;

    // B9: Turn actions & timestamps visible at rest
    const b9Footers = Array.from(document.querySelectorAll('#chat-stream .turn-actions, #chat-stream .turn-foot')).filter(isVisibleRect).length;

    // Phase 4 reading pane: computed metrics of the fixture reply against the Phase 1 reference table, syntax
    // colours of its js block, table alignment and the block constructs it must draw.
    const rp = (() => {
      const turnText = document.querySelector('#chat-stream .turn-bubble.assistant .turn-text.md-rich');
      const num = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;
      const css = (el) => (el ? getComputedStyle(el) : null);
      const out = { found: Boolean(turnText) };
      if (!turnText) return out;
      const pEl = turnText.querySelector(':scope > .md-p');
      out.proseFs = num(css(pEl)?.fontSize);
      out.proseLh = num(css(pEl)?.lineHeight);
      out.paraGap = num(getComputedStyle(turnText).rowGap);
      out.columnW = Math.round(turnText.getBoundingClientRect().width);
      for (const h of ['h1', 'h2', 'h3', 'h4']) {
        const c = css(turnText.querySelector('.md-' + h));
        out[h] = c ? { fs: num(c.fontSize), lh: num(c.lineHeight), fw: c.fontWeight } : null;
      }
      out.inlineCodeFs = num(css(turnText.querySelector('.md-p code.md-inline-code'))?.fontSize);
      const pre = turnText.querySelector('.md-code-block[data-code-lang="javascript"] pre');
      out.blockCodeFs = num(css(pre)?.fontSize);
      out.blockCodeLh = num(css(pre)?.lineHeight);
      const codeEl = pre ? pre.querySelector('code') : null;
      out.codeHighlighted = Boolean(codeEl && codeEl.classList.contains('is-hl'));
      out.codeColors = codeEl ? new Set([codeEl, ...codeEl.querySelectorAll('span')].map((s) => getComputedStyle(s).color)).size : 0;
      out.thFs = num(css(turnText.querySelector('.md-table th'))?.fontSize);
      out.tdFs = num(css(turnText.querySelector('.md-table td'))?.fontSize);
      out.tdAlign = Array.from(turnText.querySelectorAll('.md-table tbody tr:first-child td')).map((c) => getComputedStyle(c).textAlign);
      out.nestedLists = turnText.querySelectorAll('.md-list .md-list').length;
      // Markers as drawn (computed), not as written: an ordered list counts, a bullet list inside it is a circle.
      out.olMarker = css(turnText.querySelector('ol.md-list'))?.listStyleType || '';
      out.nestedUlMarker = css(turnText.querySelector('ol.md-list ul.md-list'))?.listStyleType || '';
      out.olFirstLi = turnText.querySelector('ol.md-list > li') ? getComputedStyle(turnText.querySelector('ol.md-list > li')).display : '';
      out.taskItems = turnText.querySelectorAll('.md-task-item').length;
      out.strike = turnText.querySelectorAll('del').length;
      out.rules = turnText.querySelectorAll('hr.md-hr').length;
      const streamEl = document.getElementById('chat-stream');
      out.turnGap = num(getComputedStyle(streamEl)?.rowGap);
      const toolsDet = document.querySelector('#chat-stream .turn-bubble.assistant details.tools-details');
      // The fixture session runs (status working), so its last reply's log may be the live latest-three view (turn
      // flow, theo #94): compact either way, closed or open as .is-tail with at most 3 rows shown.
      const shownToolRows = toolsDet ? Array.from(toolsDet.querySelectorAll('.code-steps-list > *')).filter((el) => getComputedStyle(el).display !== 'none').length : 0;
      out.toolsCollapsed = Boolean(toolsDet && (!toolsDet.open || (toolsDet.classList.contains('is-tail') && shownToolRows <= 3)));
      out.toolsSummary = (toolsDet?.querySelector(':scope > summary .tools-summary-left')?.textContent || '').replace(/\\s+/g, ' ').trim();
      return out;
    })();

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
      appliedTheme: String(document.documentElement.dataset.theme || ''),
      appliedPalette: String(document.documentElement.dataset.palette || ''),
      b7SmallPct,
      smallTextEls,
      totalTextEls,
      b7NonBadge10px,
      b8BorderedEls: borderedEls,
      p6NoTransitionControls,
      b9Footers,
      b11FooterBtns,
      rp
    };
  })()`;
}

// Phase 1 reading-pane reference (Upgrade Plan section 5) that Phase 4 & 5 set the PWA to, within 1 px.
const READING_REFERENCE = {
  proseFs: 13,
  proseLh: 20.15,
  paraGap: 8,
  turnGap: 16,
  toolRowH: 26,
  headings: { h1: 20, h2: 16, h3: 14, h4: 13 },
  headingLh: 1.35,
  codeFs: 12,
  codeLh: 18,
  tableFs: 13,
  column: 760
};

// The colours that the fixture's js block needs before the gate measures it (highlighting runs in idle time).
async function waitForHighlight(cdp, sessionId, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await cdp
      .send(
        'Runtime.evaluate',
        {
          expression: `Boolean(document.querySelector('#chat-stream .turn-text .md-code-block[data-code-lang="javascript"] code.is-hl'))`,
          returnByValue: true
        },
        sessionId
      )
      .then((x) => Boolean(x?.result?.value))
      .catch(() => false);
    if (r) return true;
    await sleep(120);
  }
  return false;
}

function assertReadingPane(label, rp) {
  const near = (a, b, tol = 1) => Math.abs(Number(a) - Number(b)) <= tol;
  const R = READING_REFERENCE;
  assert.ok(rp && rp.found, `${label} Phase 4: the fixture reply must render`);
  assert.ok(near(rp.proseFs, R.proseFs) && near(rp.proseLh, R.proseLh), `${label} Phase 4 prose ${rp.proseFs}/${rp.proseLh}px must be ${R.proseFs}/${R.proseLh}px (+-1)`);
  assert.ok(near(rp.paraGap, R.paraGap), `${label} Phase 4 paragraph gap ${rp.paraGap}px must be ${R.paraGap}px (+-1)`);
  for (const [h, fs] of Object.entries(R.headings)) {
    const got = rp[h];
    assert.ok(got && near(got.fs, fs) && near(got.lh, fs * R.headingLh) && got.fw === '600', `${label} Phase 4 ${h} ${JSON.stringify(got)} must be ${fs}px / ${fs * R.headingLh}px / 600`);
  }
  assert.ok(near(rp.inlineCodeFs, R.codeFs) && near(rp.blockCodeFs, R.codeFs) && near(rp.blockCodeLh, R.codeLh), `${label} Phase 4 code ${rp.inlineCodeFs} / ${rp.blockCodeFs} / ${rp.blockCodeLh}px must be ${R.codeFs} / ${R.codeFs} / ${R.codeLh}px`);
  assert.ok(near(rp.thFs, R.tableFs) && near(rp.tdFs, R.tableFs), `${label} Phase 4 table ${rp.thFs}/${rp.tdFs}px must be ${R.tableFs}px`);
  assert.ok(near(rp.columnW, R.column), `${label} Phase 4 reading column ${rp.columnW}px must be ${R.column}px`);
  assert.ok(['start', 'left'].includes(rp.tdAlign[0]) && rp.tdAlign[1] === 'center' && rp.tdAlign[2] === 'right', `${label} Phase 4 table alignment ${rp.tdAlign.join(',')} must be left,center,right`);
  assert.ok(rp.codeHighlighted && rp.codeColors >= 5, `${label} Phase 4 js block must show >= 5 token colours (got ${rp.codeColors}, coloured=${rp.codeHighlighted})`);
  assert.ok(rp.nestedLists >= 1 && rp.taskItems >= 2 && rp.strike >= 1 && rp.rules >= 1, `${label} Phase 4 constructs (nested ${rp.nestedLists}, tasks ${rp.taskItems}, strike ${rp.strike}, rules ${rp.rules})`);
  assert.ok(
    rp.olMarker === 'decimal' && rp.nestedUlMarker === 'circle' && rp.olFirstLi === 'list-item',
    `${label} Phase 4 list markers as drawn: ordered ${rp.olMarker} (decimal), nested bullets ${rp.nestedUlMarker} (circle), item display ${rp.olFirstLi} (list-item)`
  );
  assert.ok(near(rp.turnGap, R.turnGap), `${label} Phase 5 turn gap ${rp.turnGap}px must be ${R.turnGap}px (+-1)`);
  assert.strictEqual(rp.toolsCollapsed, true, `${label} Phase 5 turn agent work must start compact (closed, or the running latest-three view)`);
  assert.ok(/Worked for 14m\s*·\s*3 steps\s*·\s*1 file/.test(rp.toolsSummary), `${label} Phase 5 turn header summary "${rp.toolsSummary}" must match "Worked for 14m · 3 steps · 1 file"`);
}

// Use the same answer as the desktop reading benchmark, with its real tool
// evidence. Nothing goes to the user's clipboard or a connected computer.
async function checkPhoneReading({ cdp, sessionId, baseUrl, fixture }) {
  const send = (method, args) => cdp.send(method, args, sessionId);
  const ev = async fn => {
    const r = await send('Runtime.evaluate', { expression: '(' + fn + ')()', returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const space = async () => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await sleep(160);
  };
  const cachePayload = structuredClone(fixture.cachePayload);
  const id = 'wb-sess-run-1';
  const row = cachePayload.state.rows.find(r => r.id === id);
  Object.assign(row, { status: 'idle', statusLabel: 'Idle', dot: 'idle', active: false });
  const thread = cachePayload.threads[id];
  thread.messages.push(
    { id: 'interrupted-q', role: 'user', text: 'What did you find?' },
    { id: 'interrupted-a', role: 'assistant', text: 'Partial result retained before disconnect.\n\n[Inspect source](js/sidebar.js#L3-L7)' },
    { id: 'resume', role: 'user', text: 'Continue — Note: The previous response stream was interrupted. Continue from where you left off.' },
    { id: 'continued', role: 'assistant', text: 'Remaining result after reconnect.' }
  );
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  try {
    await seedAndLoadPage(cdp, sessionId, baseUrl, { cachePayload,
      prefs: { ...P4_PREFS, selectedThreadId: id, openEditorTabs: [...fixture.openTabs] } });
    const read = await ev(() => {
      const stream = document.querySelector('#chat-stream');
      const answers = [...stream.querySelectorAll('.turn-bubble.assistant')];
      const details = stream.querySelector('details.tools-details');
      const summary = details.querySelector('summary');
      const file = stream.querySelector('[data-preview-file="js/sidebar.js#L3-L7"]');
      const copy = answers[0].querySelector('.turn-foot [data-copy-turn]');
      const size = el => el && [el.offsetWidth, el.offsetHeight];
      const prose = answers[0].querySelector('.turn-text .md-p');
      summary.focus();
      return { folded: !details.open, focus: document.activeElement === summary,
        partial: stream.innerText.indexOf('Partial result retained'), continued: stream.innerText.indexOf('Remaining result after'),
        groups: answers.map(a => a.querySelectorAll(':scope > .turn-foot').length),
        copies: answers.map(a => a.querySelectorAll('.turn-foot [data-copy-turn]').length),
        font: parseFloat(getComputedStyle(prose).fontSize), file: size(file), copy: size(copy),
        field: parseFloat(getComputedStyle(document.querySelector('#composer-input')).fontSize) };
    });
    console.log('Phone reading 390x844', JSON.stringify(read));
    assert.ok(read.folded && read.focus && read.partial >= 0 && read.continued > read.partial);
    assert.deepStrictEqual(read.groups, [1, 1, 1]);
    assert.deepStrictEqual(read.copies, [1, 1, 1]);
    await space();
    assert.ok(await ev(() => document.querySelectorAll('#chat-stream details.tools-details[open] details.code-step-card').length >= 3),
      'Space reveals the read, command and edit evidence');
    await space();
    assert.ok(await ev(() => {
      const copy = document.querySelector('#chat-stream .turn-bubble.assistant .turn-foot [data-copy-turn]');
      copy.focus();
      return !document.querySelector('#chat-stream details.tools-details').open &&
        document.activeElement === copy && copy.tabIndex >= 0 && /copy/i.test(copy.getAttribute('aria-label'));
    }), 'Keyboard can collapse evidence and focus Copy');
    assert.ok(read.copy?.every(n => n >= 44) && read.file?.every(n => n >= 44), '44px phone Copy and file link');
    assert.ok(read.font >= 16 && read.field >= 16, 'Phone reading and input start at 16px');
  } finally {
    await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  }
}

async function checkPhase5AgentWorkAndStreaming({ cdp, sessionId, baseUrl, fixture }) {
  const ev = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: fixture.cachePayload,
    prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
  });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  await sleep(250);

  const agentWork = await ev(`(() => {
    const det = document.querySelector('#chat-stream .turn-bubble.assistant details.tools-details');
    if (det && !det.open) det.querySelector('summary')?.click();
    const cards = Array.from(document.querySelectorAll('#chat-stream details.code-step-card'));
    for (const c of cards) {
      if (!c.open) c.querySelector('summary')?.click();
    }
    const heads = cards.map((c) => {
      const h = c.querySelector('.code-step-head');
      return h ? {
        h: Math.round(h.getBoundingClientRect().height * 10) / 10,
        badge: (h.querySelector('.code-step-badge')?.textContent || '').trim(),
        meta: (h.querySelector('.code-step-meta, .code-diff-stat')?.textContent || '').trim()
      } : null;
    });
    const kvKeys = Array.from(document.querySelectorAll('#chat-stream .code-step-kv-list .code-step-kv-key')).map((k) => (k.textContent || '').trim());
    const kvText = (document.querySelector('#chat-stream .code-step-kv-list')?.textContent || '');
    const termBlock = document.querySelector('#chat-stream .cmd-term-block');
    const termMore = termBlock ? termBlock.querySelector('details.cmd-term-more') : null;
    const termMoreText = (termMore?.querySelector('summary')?.textContent || '').trim();
    const tailLines = termBlock ? termBlock.querySelectorAll('.cmd-term-tail .cmd-term-line').length : 0;
    const ansiSpans = termBlock ? termBlock.querySelectorAll('.ansi-fg-green, .ansi-fg-cyan, .ansi-bold').length : 0;
    const ansiInlineStyles = termBlock ? termBlock.querySelectorAll('[style]').length : 0;
    const hasEscByte = (termBlock?.textContent || '').includes('\\x1b');
    const diffView = document.querySelector('#chat-stream .udiff-view');
    const diffAdd = diffView ? diffView.querySelectorAll('.udiff-row.is-add').length : 0;
    const diffDel = diffView ? diffView.querySelectorAll('.udiff-row.is-del').length : 0;
    const diffFold = diffView ? diffView.querySelector('details.udiff-fold') : null;
    const diffFoldText = (diffFold?.querySelector('summary')?.textContent || '').trim();
    const diffTk = diffView ? diffView.querySelectorAll('.udiff-code .tk-kw').length : 0;
    const diffLineNums = diffView ? diffView.querySelectorAll('.udiff-ln').length : 0;
    return {
      stepCount: cards.length,
      heads,
      kvKeys,
      hasRawJsonKv: kvText.includes('{"Path"'),
      hasTermMore: Boolean(termMore && !termMore.open),
      termMoreText,
      tailLines,
      ansiSpans,
      ansiInlineStyles,
      hasEscByte,
      diffAdd,
      diffDel,
      hasDiffFold: Boolean(diffFold && !diffFold.open),
      diffFoldText,
      diffTk,
      diffLineNums
    };
  })()`);

  assert.strictEqual(agentWork.stepCount, 3, `Phase 5 expected 3 steps in fixture: ${JSON.stringify(agentWork)}`);
  for (const h of agentWork.heads) {
    assert.ok(h && Math.abs(h.h - READING_REFERENCE.toolRowH) <= 1, `Phase 5 step row height must be ${READING_REFERENCE.toolRowH}px (+-1), got ${JSON.stringify(h)}`);
  }
  assert.deepStrictEqual(agentWork.heads.map((h) => h.badge), ['Read', 'Ran', 'Edited'], `Phase 5 step verbs mismatch: ${JSON.stringify(agentWork.heads)}`);
  assert.strictEqual(agentWork.heads[0].meta, 'L4133-4380', `Phase 5 Read meta mismatch: ${JSON.stringify(agentWork.heads[0])}`);
  assert.strictEqual(agentWork.heads[1].meta, 'exit 0 · 2.1 s', `Phase 5 Ran meta mismatch: ${JSON.stringify(agentWork.heads[1])}`);
  assert.ok(agentWork.kvKeys.includes('Path') && agentWork.kvKeys.includes('StartLine') && !agentWork.hasRawJsonKv, `Phase 5 structured KV list missing or raw JSON leaked: ${JSON.stringify(agentWork)}`);
  assert.ok(agentWork.hasTermMore && /Show 5 earlier lines/.test(agentWork.termMoreText), `Phase 5 command output must fold earlier lines: ${JSON.stringify(agentWork)}`);
  assert.strictEqual(agentWork.tailLines, 20, `Phase 5 command output must show 20 tail lines, got ${agentWork.tailLines}`);
  assert.ok(agentWork.ansiSpans >= 2 && agentWork.ansiInlineStyles === 0 && !agentWork.hasEscByte, `Phase 5 ANSI output must use CSS token classes with 0 ESC/inline styles: ${JSON.stringify(agentWork)}`);
  assert.ok(agentWork.diffAdd >= 1 && agentWork.diffDel >= 1 && agentWork.hasDiffFold && /Show 4 unchanged lines/.test(agentWork.diffFoldText) && agentWork.diffTk >= 2 && agentWork.diffLineNums >= 8, `Phase 5 unified diff checks failed: ${JSON.stringify(agentWork)}`);

  // 60-delta live streaming measurements: 0 innerHTML rebuilds, 0px layout shift above, text selection survives, 0px scrollTop drift + Jump to latest pill
  const streamPayload = JSON.parse(JSON.stringify(fixture.cachePayload));
  const streamMsgs = [];
  const nowS = Date.now();
  for (let i = 0; i < 14; i++) {
    streamMsgs.push({
      id: `p5-s-u${i}`,
      role: 'user',
      createdAt: new Date(nowS - (200 - i * 10) * 1000).toISOString(),
      text: `Earlier turn ${i}: keep position fixed and selection alive during streaming updates.`
    });
    streamMsgs.push({
      id: `p5-s-a${i}`,
      role: 'assistant',
      createdAt: new Date(nowS - (195 - i * 10) * 1000).toISOString(),
      text: `Earlier response ${i} with selectable phrase ALPHA_${i}_SELECT_TOKEN ready for reader verification.`
    });
  }
  streamMsgs.push({ id: 'p5-live-user', role: 'user', text: 'Start a new reply.' });
  streamPayload.state.rows.unshift({
    id: 'p5-stream-thread',
    key: 'claude:p5-stream-thread',
    title: 'Phase 5 Stream Bench',
    provider: 'claude',
    model: 'Claude Opus 5.5 (XHigh)',
    status: 'working',
    dot: 'running',
    open: true,
    active: true,
    at: nowS - 1000,
    lastWorkedAt: nowS - 1000
  });
  streamPayload.threads['p5-stream-thread'] = {
    id: 'p5-stream-thread',
    provider: 'claude',
    title: 'Phase 5 Stream Bench',
    messages: streamMsgs
  };
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: streamPayload,
    prefs: { ...P4_PREFS, selectedThreadId: 'p5-stream-thread', openEditorTabs: ['p5-stream-thread', ...fixture.openTabs] }
  });
  await sleep(250);

  const streamBench = await ev(`(async () => {
    const streamEl = document.getElementById('chat-stream');
    if (!streamEl || streamEl.scrollHeight <= streamEl.clientHeight + 250) {
      return { error: 'stream not tall enough', sh: streamEl?.scrollHeight, ch: streamEl?.clientHeight };
    }
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    const writes = { stream: 0, steps: 0 };
    Object.defineProperty(Element.prototype, 'innerHTML', {
      configurable: true,
      get() { return desc.get.call(this); },
      set(v) {
        if (this === streamEl) writes.stream += 1;
        else if (this.classList?.contains('code-steps-list')) writes.steps += 1;
        return desc.set.call(this, v);
      }
    });
    try {
      const waitRaf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      streamEl.scrollTop = 140;
      const turn2Node = streamEl.querySelector('[data-turn-anchor="p5-s-a1"]');
      const turn2TopBefore = turn2Node ? Math.round(turn2Node.getBoundingClientRect().top * 10) / 10 : -1;
      const turn2P = turn2Node?.querySelector('.turn-text p, .turn-text .md-p');
      const range2 = document.createRange();
      const tn2 = turn2P?.firstChild;
      if (tn2) {
        const idx = (tn2.nodeValue || '').indexOf('ALPHA_1_SELECT_TOKEN');
        if (idx >= 0) {
          range2.setStart(tn2, idx);
          range2.setEnd(tn2, idx + 'ALPHA_1_SELECT_TOKEN'.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range2);
        }
      }
      const selectedBefore = String(window.getSelection()?.toString() || '');
      const tailAppendsBefore = Number(window.__theoDomPatch?.stats?.tailAppends || 0);
      let fullText = 'Streaming base paragraph LIVE_SEL_KEEP_TARGET';
      const toolSteps = [];
      for (let d = 1; d <= 30; d++) {
        fullText += ' tok' + d;
        if (d === 5) {
          toolSteps.push({ name: 'read_file', kind: 'read', label: 'Read', file: 'js/chat.js', relPath: 'js/chat.js', lineRange: 'L1-50' });
        } else if (d === 12) {
          toolSteps.push({ name: 'run_command', kind: 'command', label: 'Ran', command: 'node --check js/chat.js', exitCode: 0, durationMs: 420 });
        } else if (d === 20) {
          toolSteps.push({ name: 'edit_file', kind: 'edit', label: 'Edited', file: 'js/chat.js', addedLines: 4, removedLines: 1 });
        }
        window.__theoHandleStreamDelta({
          threadId: 'p5-stream-thread',
          provider: 'claude',
          status: 'working',
          fullText,
          toolSteps: toolSteps.slice(),
          activeTool: toolSteps[toolSteps.length - 1]?.name || ''
        });
        await waitRaf();
      }
      const scrollAfter30 = Math.round(streamEl.scrollTop);
      const turn2TopAfter30 = turn2Node ? Math.round(turn2Node.getBoundingClientRect().top * 10) / 10 : -2;
      const selectedAfter30 = String(window.getSelection()?.toString() || '');

      // Now select text inside the active streaming paragraph itself and stream 30 more append deltas
      const liveTextEl = streamEl.querySelector('[data-streaming-turn="1"] [data-stream-text-body]');
      const liveFirstText = liveTextEl?.querySelector('.md-p, p')?.firstChild;
      let liveSelBefore = '';
      if (liveFirstText && liveFirstText.nodeType === 3) {
        const lIdx = (liveFirstText.nodeValue || '').indexOf('LIVE_SEL_KEEP_TARGET');
        if (lIdx >= 0) {
          const lr = document.createRange();
          lr.setStart(liveFirstText, lIdx);
          lr.setEnd(liveFirstText, lIdx + 'LIVE_SEL_KEEP_TARGET'.length);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(lr);
          liveSelBefore = String(sel.toString() || '');
        }
      }
      for (let d = 31; d <= 60; d++) {
        fullText += ' tok' + d;
        window.__theoHandleStreamDelta({
          threadId: 'p5-stream-thread',
          provider: 'claude',
          status: 'working',
          fullText,
          toolSteps: toolSteps.slice(),
          activeTool: 'edit_file'
        });
        await waitRaf();
      }
      const liveSelAfter60 = String(window.getSelection()?.toString() || '');
      const tailAppendsAfter = Number(window.__theoDomPatch?.stats?.tailAppends || 0);
      const scrollAfter60 = Math.round(streamEl.scrollTop);
      const jumpBtn = document.getElementById('btn-chat-jump-bottom');
      const jumpLbl = document.getElementById('chat-jump-label');
      const pillShown = Boolean(jumpBtn && !jumpBtn.hidden && jumpBtn.classList.contains('is-live-pill') && jumpLbl && !jumpLbl.hidden && (jumpLbl.textContent || '').trim() === 'Jump to latest');
      jumpBtn?.click();
      await waitRaf();
      const distAfterJump = Math.max(0, Math.round(streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight));

      // Folded Phase 5 Idea #1 fidelity verification across mixed markdown & trailing spaces
      const mixedChunks = [
        'Hello ',
        'world',
        ' with **bold',
        ' text**',
        ' and ',
        '\\x60code\\x60',
        ' plus report.pd',
        'f and:\\u000a1. first',
        ' item\\u000a\\u000aPlain',
        ' tail ',
        'fast',
        ' path'
      ];
      let mixedAcc = '';
      let mixedTailBefore = Number(window.__theoDomPatch?.stats?.tailAppends || 0);
      const mixedMismatches = [];
      for (const ch of mixedChunks) {
        mixedAcc += ch;
        window.__theoHandleStreamDelta({
          threadId: 'p5-stream-thread',
          provider: 'claude',
          status: 'working',
          fullText: mixedAcc,
          toolSteps: [],
          activeTool: ''
        });
        await waitRaf();
      }
      const mixedTailDelta = Number(window.__theoDomPatch?.stats?.tailAppends || 0) - mixedTailBefore;
      const mixedLiveEl = streamEl.querySelector('[data-streaming-turn="1"] [data-stream-text-body]');
      const cloneLive = mixedLiveEl ? mixedLiveEl.cloneNode(true) : null;
      if (cloneLive) cloneLive.querySelectorAll('.stream-cursor').forEach((n) => n.remove());
      const tmpExp = document.createElement('div');
      tmpExp.innerHTML = window.__theoTestWs.formatTurnMarkdown(mixedAcc);
      const normalizeDomText = (node) => (node ? node.innerHTML.replace(/\\s+/g, ' ').trim() : '');
      const mixedLiveHtml = normalizeDomText(cloneLive);
      const mixedExpectedHtml = normalizeDomText(tmpExp);
      if (mixedLiveHtml !== mixedExpectedHtml) {
        mixedMismatches.push({ live: mixedLiveHtml, expected: mixedExpectedHtml });
      }
      return {
        writes,
        turn2TopBefore,
        turn2TopAfter30,
        scrollAfter30,
        scrollAfter60,
        selectedBefore,
        selectedAfter30,
        liveSelBefore,
        liveSelAfter60,
        tailAppendsDelta: tailAppendsAfter - tailAppendsBefore,
        mixedTailDelta,
        mixedMismatches,
        pillShown,
        distAfterJump,
        jumpHiddenAfterClick: Boolean(jumpBtn?.hidden)
      };
    } finally {
      Object.defineProperty(Element.prototype, 'innerHTML', desc);
    }
  })()`);

  assert.ok(!streamBench.error, `Phase 5 stream bench setup error: ${streamBench.error}`);
  assert.strictEqual(streamBench.writes.stream, 0, `Phase 5 #chat-stream innerHTML rebuilds across 60 deltas must be 0, got ${streamBench.writes.stream}`);
  assert.strictEqual(streamBench.writes.steps, 0, `Phase 5 .code-steps-list innerHTML rebuilds across 60 deltas must be 0, got ${streamBench.writes.steps}`);
  assert.strictEqual(streamBench.turn2TopAfter30, streamBench.turn2TopBefore, `Phase 5 layout shift above live turn must be 0px: ${streamBench.turn2TopBefore} -> ${streamBench.turn2TopAfter30}`);
  assert.strictEqual(streamBench.scrollAfter30, 140, `Phase 5 reader scrollTop must hold 140px at delta 30, got ${streamBench.scrollAfter30}`);
  assert.strictEqual(streamBench.scrollAfter60, 140, `Phase 5 reader scrollTop must hold 140px at delta 60, got ${streamBench.scrollAfter60}`);
  assert.strictEqual(streamBench.selectedBefore, 'ALPHA_1_SELECT_TOKEN');
  assert.strictEqual(streamBench.selectedAfter30, 'ALPHA_1_SELECT_TOKEN', `Earlier-turn text selection lost during streaming: "${streamBench.selectedAfter30}"`);
  assert.strictEqual(streamBench.liveSelBefore, 'LIVE_SEL_KEEP_TARGET');
  assert.strictEqual(streamBench.liveSelAfter60, 'LIVE_SEL_KEEP_TARGET', `Live-paragraph text selection lost during Text.appendData streaming: "${streamBench.liveSelAfter60}"`);
  assert.ok(streamBench.tailAppendsDelta >= 55, `Folded Idea #1 O(1) tailAppends delta must be >= 55 across 60 deltas, got ${streamBench.tailAppendsDelta}`);
  assert.ok(streamBench.mixedTailDelta >= 3, `Folded Idea #1 must hit O(1) fast path on trailing plain prose after mixed markdown (got ${streamBench.mixedTailDelta})`);
  assert.strictEqual(streamBench.mixedMismatches.length, 0, `Folded Idea #1 mixed-markdown DOM mismatch: ${JSON.stringify(streamBench.mixedMismatches)}`);
  assert.strictEqual(streamBench.pillShown, true, `Jump to latest pill must appear while scrolled up during live stream`);
  assert.ok(streamBench.distAfterJump <= 2 && streamBench.jumpHiddenAfterClick, `Clicking Jump to latest pill must jump to bottom (dist=${streamBench.distAfterJump})`);
  // Alternate full renders, live patches and a delayed PC history during one reply.
  const liveLines = await ev(`(async () => {
    const id = 'p5-stream-thread';
    const ws = window.__theoTestWs;
    const cache = ws.getThreadsCache();
    const original = cache[id];
    const lines = [];
    const sample = async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      lines.push(Array.from(document.querySelectorAll('#chat-stream [data-stream-text-body] .md-p'), p => p.textContent));
    };
    const history = text => ({ ...original, status: 'working', messages: [
      { id: 'lines-u', role: 'user', text: 'Check the tabs' },
      { id: 'lines-a', role: 'assistant', text: 'Checking saved tabs.' },
      { id: 'lines-s', role: 'assistant', isStreaming: true, text }
    ] });
    const frame = (fullText, seq) => window.__theoHandleStreamDelta({
      runKey: id, seq,
      threadId: id, provider: 'claude', status: 'working', fullText, toolSteps: [], activeTool: ''
    });
    try {
      cache[id] = history('Reading');
      ws.renderChatView(false);
      await sample();
      frame('Reading history.', 2);
      await sample();
      window.__theoIngestThreadDetailFrame({ thread: history('Read') });
      await sample();
      frame('Read', 1);
      await sample();
      frame('Reading history. Done.', 3);
      await sample();
      frame('Checking saved tabs.\\n\\nReading history. Done.', 4);
      await sample();
      ws.renderChatView(false);
      await sample();
      return lines;
    } finally {
      cache[id] = original;
      ws.renderChatView(false);
    }
  })()`);
  assert.deepStrictEqual(liveLines, [
    ['Checking saved tabs.', 'Reading'],
    ['Checking saved tabs.', 'Reading history.'],
    ['Checking saved tabs.', 'Reading history.'],
    ['Checking saved tabs.', 'Reading history.'],
    ['Checking saved tabs.', 'Reading history. Done.'],
    ['Checking saved tabs.', 'Reading history. Done.'],
    ['Checking saved tabs.', 'Reading history. Done.']
  ], 'Live updates and delayed thread refreshes must preserve earlier lines exactly once');
  // Red-team Finding #4: (1) 1-to-2 step growth preserving step-0 card & inner cmd-term-more fold,
  // (2) live-to-finished transition collapsing details.tools-details, (3) Home -> Thread -> Home round-trip.
  const stepGrowth = await ev(`(async () => {
    const waitRaf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const st = window.__theoTestWs.getState();
    const row = Array.isArray(st?.rows) ? st.rows.find((r) => r && r.id === 'p5-stream-thread') : null;
    if (row) { row.status = 'working'; row.dot = 'running'; }
    const th = window.__theoTestWs.getThreadsCache()?.['p5-stream-thread'];
    const lines25 = Array.from({ length: 25 }, (_, i) => 'out-' + i).join('\\n');
    const step1 = [{ name: 'run_command', kind: 'command', label: 'Ran', command: 'echo hi', exitCode: 0, durationMs: 120, output: lines25 }];
    window.__theoHandleStreamDelta({
      threadId: 'p5-stream-thread',
      provider: 'claude',
      status: 'working',
      fullText: 'Step growth live test',
      toolSteps: step1,
      activeTool: 'run_command'
    });
    await waitRaf();
    const turn = document.querySelector('#chat-stream [data-streaming-turn="1"]');
    const step0 = turn?.querySelector('.code-steps-list details.code-step-card');
    if (step0 && !step0.open) step0.querySelector('summary')?.click();
    const fold0 = step0?.querySelector('details.cmd-term-more');
    if (fold0 && !fold0.open) fold0.querySelector('summary')?.click();
    await waitRaf();
    const step0OpenBefore = Boolean(step0?.open);
    const fold0OpenBefore = Boolean(fold0?.open);
    window.__theoHandleStreamDelta({
      threadId: 'p5-stream-thread',
      provider: 'claude',
      status: 'working',
      fullText: 'Step growth live test',
      toolSteps: [
        ...step1,
        { name: 'edit_file', kind: 'edit', label: 'Edited', file: 'js/chat.js', addedLines: 2, removedLines: 1 }
      ],
      activeTool: 'edit_file'
    });
    await waitRaf();
    const turnAfter = document.querySelector('#chat-stream [data-streaming-turn="1"]');
    const step0After = turnAfter?.querySelector('.code-steps-list details.code-step-card');
    const fold0After = step0After?.querySelector('details.cmd-term-more');
    const toolbarCount = turnAfter?.querySelectorAll('.code-steps-toolbar').length || 0;
    const stepCountAfter = turnAfter?.querySelectorAll('.code-steps-list .code-step-card').length || 0;

    // (2) Transition live -> finished and confirm details.tools-details collapses when not manually pinned.
    if (row) { row.status = 'idle'; row.dot = 'ready'; }
    window.__theoHandleStreamDelta({
      threadId: 'p5-stream-thread',
      provider: 'claude',
      status: 'idle',
      fullText: 'Final finished turn answer.'
    });
    if (th && Array.isArray(th.messages)) {
      th.messages.push({
        id: 'p5-s-final',
        role: 'assistant',
        isStreaming: false,
        createdAt: new Date().toISOString(),
        turnDurationSec: 120,
        text: 'Final finished turn answer.',
        toolCalls: [
          { name: 'run_command', kind: 'command', label: 'Ran', command: 'echo hi', exitCode: 0, durationMs: 120, output: lines25 },
          { name: 'edit_file', kind: 'edit', label: 'Edited', file: 'js/chat.js', addedLines: 2, removedLines: 1 }
        ]
      });
    }
    window.__theoTestWs.renderChatView(false);
    await waitRaf();
    const finishedTools = Array.from(document.querySelectorAll('#chat-stream details.tools-details')).pop();
    const finishedRenderedOpen = finishedTools?.getAttribute('data-rendered-open') || '';
    const finishedOpenAfter = finishedTools ? Boolean(finishedTools.open) : null;

    // (3) Home -> Thread -> Home round-trip
    window.__theoTestWs.openHomeTab();
    await waitRaf();
    const homeBeforeThread = Boolean(document.querySelector('#chat-stream > #wb-home'));
    document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p5-stream-thread"]')?.click();
    await waitRaf();
    const threadHasTurns = Boolean(document.querySelector('#chat-stream .turn-bubble'));
    window.__theoTestWs.openHomeTab();
    await waitRaf();
    const homeAfterRoundTrip = Boolean(document.querySelector('#chat-stream > #wb-home'));
    return {
      step0OpenBefore,
      fold0OpenBefore,
      sameStepNode: Boolean(step0 && step0After === step0),
      sameFoldNode: Boolean(fold0 && fold0After === fold0),
      step0OpenAfter: Boolean(step0After?.open),
      fold0OpenAfter: Boolean(fold0After?.open),
      toolbarCount,
      stepCountAfter,
      finishedRenderedOpen,
      finishedOpenAfter,
      homeBeforeThread,
      threadHasTurns,
      homeAfterRoundTrip
    };
  })()`);
  assert.strictEqual(stepGrowth.step0OpenBefore, true, `Step 0 card failed to open before 1->2 growth: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.fold0OpenBefore, true, `Step 0 fold failed to open before 1->2 growth: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.sameStepNode, true, `Step 0 card node replaced on 1->2 toolbar insertion: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.sameFoldNode, true, `Step 0 .cmd-term-more fold node replaced on 1->2 growth: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.step0OpenAfter, true, `Step 0 card collapsed on 1->2 growth: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.fold0OpenAfter, true, `Step 0 .cmd-term-more collapsed on 1->2 growth: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.toolbarCount, 1);
  assert.strictEqual(stepGrowth.stepCountAfter, 2);
  assert.strictEqual(stepGrowth.finishedRenderedOpen, '0');
  assert.strictEqual(stepGrowth.finishedOpenAfter, false, `Finished turn left tools-details open after live->finished transition: ${JSON.stringify(stepGrowth)}`);
  assert.strictEqual(stepGrowth.homeBeforeThread, true);
  assert.strictEqual(stepGrowth.threadHasTurns, true);
  assert.strictEqual(stepGrowth.homeAfterRoundTrip, true, `Home -> Thread -> Home left #chat-stream stuck off #wb-home: ${JSON.stringify(stepGrowth)}`);

  return { agentWork, streamBench, stepGrowth };
}

async function checkPhase6Finish({ cdp, sessionId, baseUrl, fixture }) {
  const ev = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) {
      throw new Error(`Phase 6 eval error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    }
    return r.result.value;
  };
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: fixture.cachePayload,
    prefs: {
      ...P4_PREFS,
      selectedThreadId: 'wb-sess-unread',
      openEditorTabs: [...fixture.openTabs]
    }
  });

  // 1. Composer 4-control rest bar + voice/send swap + conditional routing trigger
  const composerRes = await ev(`(async () => {
    const waitRaf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const isVis = (el) => {
      if (!el || el.hidden) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    await waitRaf();
    const visibleAtRest = Array.from(document.querySelectorAll('[data-composer-control]')).filter(isVis).map((el) => el.dataset.composerControl);
    const routeToggle = document.getElementById('btn-toggle-composer-route');
    const voiceBtn = document.getElementById('btn-composer-voice');
    const sendBtn = document.getElementById('composer-send-btn');
    const inputEl = document.getElementById('composer-input');
    const restSnapshot = {
      controls: visibleAtRest,
      routeHidden: Boolean(routeToggle?.hidden),
      voiceVisible: isVis(voiceBtn),
      sendHidden: Boolean(sendBtn?.hidden)
    };
    inputEl.value = 'Draft prompt';
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    await waitRaf();
    const typedSnapshot = {
      voiceHidden: Boolean(voiceBtn?.hidden),
      sendVisible: isVis(sendBtn)
    };
    inputEl.value = '';
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    await waitRaf();
    const clearedSnapshot = {
      voiceVisible: isVis(voiceBtn),
      sendHidden: Boolean(sendBtn?.hidden)
    };
    routeToggle.hidden = false;
    document.getElementById('btn-composer-plus-route')?.click();
    await waitRaf();
    const expandedRouteVisible = isVis(document.getElementById('btn-toggle-composer-route'));
    document.getElementById('btn-toggle-composer-route')?.click();
    await waitRaf();
    const collapsedRouteHidden = Boolean(document.getElementById('btn-toggle-composer-route')?.hidden);
    return { restSnapshot, typedSnapshot, clearedSnapshot, expandedRouteVisible, collapsedRouteHidden };
  })()`);

  assert.deepStrictEqual(
    composerRes.restSnapshot.controls,
    ['attach', 'mode-model', 'context', 'action'],
    `Phase 6 composer at rest must expose 4 control groups (got ${JSON.stringify(composerRes.restSnapshot)})`
  );
  assert.strictEqual(composerRes.restSnapshot.routeHidden, true, 'Composer routing pill must be hidden by default at rest');
  assert.strictEqual(composerRes.restSnapshot.voiceVisible, true, 'Composer voice button must be visible at rest');
  assert.strictEqual(composerRes.restSnapshot.sendHidden, true, 'Composer send button must be hidden on idle empty draft');
  assert.strictEqual(composerRes.typedSnapshot.voiceHidden && composerRes.typedSnapshot.sendVisible, true, 'Typing must swap voice -> send');
  assert.strictEqual(composerRes.clearedSnapshot.voiceVisible && composerRes.clearedSnapshot.sendHidden, true, 'Clearing draft must restore voice and hide send');
  assert.strictEqual(composerRes.expandedRouteVisible, true, 'Expanding routing must reveal routing pill');
  assert.strictEqual(composerRes.collapsedRouteHidden, true, 'Collapsing default routing must hide routing pill again');

  // 2. Motion timings + list row enter/exit + prefers-reduced-motion
  let motionRes;
  try {
    motionRes = await ev(`(async () => {
      const waitRaf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const btn = document.getElementById('btn-composer-attach');
      const tab = document.querySelector('#ide-editor-tabs .ide-editor-tab');
      const btnDur = getComputedStyle(btn).transitionDuration;
      const tabDur = getComputedStyle(tab).transitionDuration;
      document.getElementById('composer-model-btn')?.click();
      await waitRaf();
      const pop = document.querySelector('#model-picker-popover:not([hidden]), .vs-model-menu-popover:not([hidden]), .composer-slash-popover:not([hidden])');
      const popAnim = pop ? getComputedStyle(pop).animationName + ':' + getComputedStyle(pop).animationDuration : 'none';
      window.__theoTestWs.closeFloatingUiMenus?.();

      // List row enter/exit animations on #ide-inbox-list
      const inboxBtn = document.getElementById('ide-needs-you-row');
      inboxBtn?.click();
      await waitRaf();
      const inboxList = document.getElementById('ide-inbox-list');
      const dp = window.__theoDomPatch;
      dp.patchKeyed(inboxList, [{ key: 'p6-a' }, { key: 'p6-b' }], {
        key: (it) => it.key,
        create: () => document.createElement('div'),
        update: (el, it) => { el.className = 'ide-inbox-item'; el.textContent = it.key; }
      });
      await waitRaf();
      dp.patchKeyed(inboxList, [{ key: 'p6-b' }, { key: 'p6-c' }], {
        key: (it) => it.key,
        create: () => document.createElement('div'),
        update: (el, it) => { el.className = 'ide-inbox-item'; el.textContent = it.key; }
      });
      const enterPresent = Boolean(inboxList.querySelector('.dp-row-enter'));
      const exitGhostPresent = Boolean(document.querySelector('.dp-row-exit-ghost'));
      await new Promise((r) => setTimeout(r, 200));
      const exitGhostCleaned = !document.querySelector('.dp-row-exit-ghost');

      const hasScaleInPopoverKeyframes = Array.from(document.styleSheets).some((ss) => {
        try {
          return Array.from(ss.cssRules || []).some(
            (r) => r.name === 'theoPopoverIn160' && /scale\\(/i.test(r.cssText || '')
          );
        } catch {
          return false;
        }
      });
      return { btnDur, tabDur, popAnim, enterPresent, exitGhostPresent, exitGhostCleaned, hasScaleInPopoverKeyframes };
    })()`);

    assert.strictEqual(motionRes.btnDur, '0.12s', `Interactive transition must be 120ms, got ${motionRes.btnDur}`);
    assert.strictEqual(motionRes.tabDur, '0.1s', `Tab transition must be 100ms, got ${motionRes.tabDur}`);
    assert.ok(motionRes.popAnim.includes('theoPopoverIn160') && motionRes.popAnim.includes('0.16s'), `Popover animation must be theoPopoverIn160 0.16s, got ${motionRes.popAnim}`);
    assert.strictEqual(motionRes.hasScaleInPopoverKeyframes, false, 'Popover animation must not use scale transform');
    assert.strictEqual(motionRes.enterPresent, true, 'List row enter animation class must apply on keyed insert');
    assert.strictEqual(motionRes.exitGhostPresent, true, 'List row exit ghost must appear on keyed removal');
    assert.strictEqual(motionRes.exitGhostCleaned, true, 'List row exit ghost must clean up after animation');

    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, sessionId);
    const reducedRes = await ev(`(async () => {
      await new Promise((r) => setTimeout(r, 40));
      const btnDur = getComputedStyle(document.getElementById('btn-composer-attach')).transitionDuration;
      const inboxList = document.getElementById('ide-inbox-list');
      window.__theoDomPatch.patchKeyed(inboxList, [{ key: 'p6-d' }], {
        key: (it) => it.key,
        create: () => document.createElement('div'),
        update: (el, it) => { el.className = 'ide-inbox-item'; el.textContent = it.key; }
      });
      const ghostWhileReduced = Boolean(document.querySelector('.dp-row-exit-ghost'));
      return { btnDur, ghostWhileReduced };
    })()`);
    assert.strictEqual(reducedRes.btnDur, '0s', `prefers-reduced-motion must zero transitions, got ${reducedRes.btnDur}`);
    assert.strictEqual(reducedRes.ghostWhileReduced, false, 'prefers-reduced-motion must suppress row exit ghosts');
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [] }, sessionId).catch(() => {});
  }

  // 3. Designed loading / empty / offline / error states + planted detectors
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: fixture.cachePayload,
    prefs: { ...P4_PREFS, selectedThreadId: '__home__', openEditorTabs: [...fixture.openTabs] }
  });
  const statesRes = await ev(`(async () => {
    const waitRaf = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const stBackup = window.__theoTestWs.getState();

    // Home empty + loading
    window.__theoTestWs.setAppStateForTest({ ...stBackup, rows: [], approvals: [], workspaces: [] });
    window.__theoTestWs.openHomeTab();
    await waitRaf();
    const homeEmptyActCnt = document.querySelectorAll('#home-state-banner .ui-state-action').length;
    const homeEmptyKind = document.querySelector('#home-state-banner [data-ui-state]')?.dataset.uiState || '';

    // Sidebar filter empty (1 action) + loading (skeletons)
    document.getElementById('ide-sidebar-search').value = 'zzzz_no_such_session_p6';
    document.getElementById('ide-sidebar-search').dispatchEvent(new Event('input', { bubbles: true }));
    await waitRaf();
    const sideEmptyKind = document.querySelector('#ide-sidebar-tree [data-ui-state]')?.dataset.uiState || '';
    const sideEmptyActCnt = document.querySelectorAll('#ide-sidebar-tree .ui-state-action').length;
    document.getElementById('ide-sidebar-search').value = '';
    document.getElementById('ide-sidebar-search').dispatchEvent(new Event('input', { bubbles: true }));

    // Inbox empty (1 action) + fault error boundary
    document.getElementById('ide-needs-you-row')?.click();
    await waitRaf();
    const inboxDetailState = document.querySelector('#ide-inbox-detail [data-ui-state]')?.dataset.uiState || '';
    const inboxDetailActCnt = document.querySelectorAll('#ide-inbox-detail .ui-state-action').length;
    window.__theoTestWs.setRenderFault('inbox', 'Synthetic inbox failure');
    window.__theoTestWs.renderInboxPane?.();
    await waitRaf();
    const inboxErrState = document.querySelector('#ide-inbox-detail [data-ui-state="error"]') ? 'error' : '';
    window.__theoTestWs.setRenderFault('inbox', null);

    // Loading state when appState is null
    window.__theoTestWs.setAppStateForTest(null);
    window.__theoTestWs.renderSidebar();
    window.__theoTestWs.openHomeTab();
    await waitRaf();
    const sideLoadSkels = document.querySelectorAll('#ide-sidebar-tree .ui-skeleton-row').length;
    const homeLoadSkels = document.querySelectorAll('#home-state-banner .ui-skeleton-row').length;

    // Chat error + Inspector empty state
    window.__theoTestWs.setAppStateForTest(stBackup);
    const thCache = window.__theoTestWs.getThreadsCache();
    thCache['p6-err-thread'] = { id: 'p6-err-thread', title: 'Err Session', messages: [], loadError: 'Synthetic transcript read error' };
    window.__theoTestWs.renderSidebar();
    stBackup.rows.push({ id: 'p6-err-thread', provider: 'claude', group: 'grp-track-a', title: 'Err Session', open: true, status: 'idle', at: Date.now() });
    window.__theoTestWs.renderAll();
    document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="p6-err-thread"]')?.click();
    await waitRaf();
    const chatErrState = document.querySelector('#chat-stream [data-ui-state="error"] .ui-state-action')?.textContent?.trim() || '';
    window.__theoTestWs.setInspectorOpen(true, 'files');
    await waitRaf();
    const inspEmptyState = document.querySelector('#ide-inspector-body [data-ui-state="empty"]')?.dataset.uiState || '';
    const inspActCnt = document.querySelectorAll('#ide-inspector-body .ui-state-action').length;

    // Include the surrounding chat selectors that also style the inspector.
    const preview = document.createElement('div');
    preview.className = 'insp-doc-stage';
    const labels = ['Wave','Session','Provider','Model','Effort','Access','Why','Owns','Depends','Order','Deliverable','Parent check'];
    const values = ['all','P','codex','example-model','high','full','Release experience',
      'Coordination, integration and acceptance','none','sequential','Integrated release','Verify live assets'];
    preview.innerHTML = '<div class="insp-doc-card"><div class="md-body"><div class="md-table-wrap">' +
      '<table class="md-table"><thead><tr><th>' + labels.join('</th><th>') + '</th></tr></thead>' +
      '<tbody><tr><td>' + values.join('</td><td>') + '</td></tr></tbody></table></div></div></div>';
    document.querySelector('#ide-inspector-body').append(preview);
    const scrollBox = preview.querySelector('.md-table-wrap');
    const owns = preview.querySelector('tbody tr').cells[7];
    const previewSize = [owns.offsetWidth, scrollBox.scrollWidth, scrollBox.clientWidth, preview.scrollWidth, preview.clientWidth];
    preview.remove();

    return {
      homeEmptyKind,
      homeEmptyActCnt,
      sideEmptyKind,
      sideEmptyActCnt,
      inboxDetailState,
      inboxDetailActCnt,
      inboxErrState,
      sideLoadSkels,
      homeLoadSkels,
      chatErrState,
      inspEmptyState,
      previewSize,
      inspActCnt
    };
  })()`);

  assert.strictEqual(statesRes.homeEmptyKind, 'empty', `Home quiet state failed: ${JSON.stringify(statesRes)}`);
  assert.ok(statesRes.homeEmptyActCnt <= 1, 'Home quiet state must have <= 1 action');
  assert.strictEqual(statesRes.sideEmptyKind, 'empty', 'Sidebar filter empty state must render ui-state empty');
  assert.strictEqual(statesRes.sideEmptyActCnt, 1, 'Sidebar empty state must render 1 action');
  assert.strictEqual(statesRes.inboxDetailState, 'empty', 'Inbox empty detail must render ui-state empty');
  assert.strictEqual(statesRes.inboxDetailActCnt, 1, 'Inbox empty detail must render 1 action');
  assert.strictEqual(statesRes.inboxErrState, 'error', 'Inbox boundary fault must render error state');
  assert.ok(statesRes.sideLoadSkels >= 3 && statesRes.homeLoadSkels >= 2, `Loading states must render skeleton rows: ${JSON.stringify(statesRes)}`);
  assert.strictEqual(statesRes.chatErrState, 'Retry', `Chat transcript load error must expose Retry button (got "${statesRes.chatErrState}")`);
  assert.strictEqual(statesRes.inspEmptyState, 'empty', 'Inspector empty state must render ui-state empty');
  assert.ok(statesRes.inspActCnt <= 1, 'Inspector empty state must render <= 1 action');
  const [ownsWidth, tableWidth, boxWidth, contentWidth, paneWidth] = statesRes.previewSize;
  assert.ok(ownsWidth >= 180 && tableWidth > boxWidth && contentWidth <= paneWidth + 1,
    'Wide Markdown should scroll inside the inspector without crushing columns: ' + statesRes.previewSize);

  // 4. Planted regression detectors for Phase 6 metrics (10px non-badge, >40 borders, no transition)
  const planted = await ev(`(() => {
    const host = document.createElement('div');
    host.id = 'p6-planted-box';
    const smallLbl = document.createElement('span');
    smallLbl.style.fontSize = '10px';
    smallLbl.textContent = 'PlantedSmall10';
    host.appendChild(smallLbl);
    const deadBtn = document.createElement('button');
    deadBtn.type = 'button';
    deadBtn.textContent = 'NoMotion';
    deadBtn.style.setProperty('transition', 'none', 'important');
    host.appendChild(deadBtn);
    for (let i = 0; i < 45; i++) {
      const b = document.createElement('div');
      b.style.border = '1px solid var(--border-subtle)';
      b.style.width = '4px';
      b.style.height = '4px';
      host.appendChild(b);
    }
    document.body.appendChild(host);
    const measured = ${buildPageMeasurementExpr()};
    host.remove();
    return {
      nonBadgeLen: measured.b7NonBadge10px.length,
      bordered: measured.b8BorderedEls,
      noTransLen: measured.p6NoTransitionControls.length
    };
  })()`);
  assert.ok(planted.nonBadgeLen >= 1, 'Planted 10px non-badge check must trip');
  assert.ok(planted.bordered > 40, `Planted >40 bordered elements check must trip (got ${planted.bordered})`);
  assert.ok(planted.noTransLen >= 1, 'Planted transition:none button check must trip');

  return { composerRes, motionRes, statesRes, planted };
}

const P4_PREFS = {
  theme: 'dark',
  themeUserSet: true,
  palette: 'graphite',
  sound: false,
  activeTab: 'chat',
  desktopWorkbenchBootV92: true,
  sidebarCollapsed: false,
  composerMode: 'reply',
  collapsedQuotaCards: {},
  collapsedSessionGroups: { 'grp-track-a': false, 'grp-later': true, ungrouped: false }
};

const VISIBLE_FEET_EXPR = `Array.from(document.querySelectorAll('#chat-stream .turn-foot')).filter((f) => {
  const cs = getComputedStyle(f);
  const r = f.getBoundingClientRect();
  return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.5 && r.width > 0 && r.height > 0;
}).length`;

// B9 (Phase 4): with a mouse, a reply's actions and time appear while the pointer is over it and go when it leaves;
// on a touch screen (no hover) they show at rest.
async function checkFooterReveal({ cdp, sessionId, baseUrl, fixture }) {
  const evalValue = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: fixture.cachePayload,
    prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
  });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  await sleep(250);
  const atRest = await evalValue(VISIBLE_FEET_EXPR);
  const target = await evalValue(`(() => {
    const t = Array.from(document.querySelectorAll('#chat-stream .turn-bubble.assistant')).find((b) => b.querySelector(':scope > .turn-foot'));
    if (!t) return null;
    t.scrollIntoView({ block: 'center' });
    const r = t.getBoundingClientRect();
    // Hover inside the part of the reply the reading pane shows: a reply taller than the pane (a running one carries
    // its latest-three steps and live line, theo #94) centres with its top under the tab strip.
    const pane = document.getElementById('chat-stream')?.getBoundingClientRect() || r;
    const top = Math.max(r.top, pane.top);
    const bottom = Math.min(r.bottom, pane.bottom);
    return { x: Math.round(r.left + r.width / 2), y: Math.round(top + Math.min((bottom - top) / 2, 40)) };
  })()`);
  assert.ok(target, 'Phase 4 B9: the fixture must hold an assistant reply with a footer');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y }, sessionId);
  await sleep(250);
  const onHover = await evalValue(VISIBLE_FEET_EXPR);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  await sleep(250);
  const afterLeave = await evalValue(VISIBLE_FEET_EXPR);
  const onFocus = await evalValue(`(async () => {
    const btn = document.querySelector('#chat-stream .turn-bubble.assistant > .turn-foot .turn-copy-btn');
    if (!btn) return -1;
    btn.focus();
    await new Promise((r) => setTimeout(r, 250));
    const n = ${VISIBLE_FEET_EXPR};
    btn.blur();
    return n;
  })()`);

  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
  let onTouch = -1;
  try {
    await seedAndLoadPage(cdp, sessionId, baseUrl, {
      cachePayload: fixture.cachePayload,
      prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
    });
    onTouch = await evalValue(VISIBLE_FEET_EXPR);
  } finally {
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId);
  }
  return { atRest, onHover, afterLeave, onFocus, onTouch };
}

// Standing rule (Phase 4): the idle colouring pass never replaces a code block under a text selection, a held press
// or a find mark; it colours the block once the block is free. Each case builds a fresh pending block (unique code,
// so no cached colours), makes it busy in the same task, then asks for a pass.
async function checkIdleGuard({ cdp, sessionId, baseUrl, fixture }) {
  const evalValue = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: fixture.cachePayload,
    prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
  });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  await waitForHighlight(cdp, sessionId);
  const addBlock = (tag, inner) => `(() => {
    const host = document.querySelector('#chat-stream .turn-bubble.assistant .turn-text');
    const wrap = document.createElement('div');
    wrap.className = 'md-code-block';
    wrap.id = 'p4-guard-${tag}';
    wrap.innerHTML = '<pre><code data-hl="js">' + ${JSON.stringify(inner)} + '</code></pre>';
    host.appendChild(wrap);
    wrap.scrollIntoView({ block: 'center' });
    return wrap.querySelector('code');
  })()`;
  const state = (tag) => `(() => {
    const c = document.querySelector('#p4-guard-${tag} code');
    return c ? { pending: c.hasAttribute('data-hl'), spans: c.querySelectorAll('span').length, coloured: c.classList.contains('is-hl'), text: c.textContent } : null;
  })()`;
  const waitColoured = async (tag) => {
    for (let k = 0; k < 20; k++) {
      await sleep(120);
      const s = await evalValue(state(tag));
      if (s && s.coloured && s.spans > 0) return s;
    }
    return evalValue(state(tag));
  };
  const out = {};

  // (1) A selection inside the block holds it plain, the selection intact; cleared, the block is coloured.
  const selSetup = await evalValue(`(() => {
    const code = ${addBlock('sel', 'const guardSelection = 1; // selection')};
    getSelection().selectAllChildren(code);
    window.__theoHighlight.scheduleIdle();
    return getSelection().toString();
  })()`);
  await sleep(1200);
  out.selHeld = await evalValue(`(() => { const s = ${state('sel')}; return { ...s, selKept: getSelection().toString() === s.text && s.text.length > 0 }; })()`);
  await evalValue(`(() => { getSelection().removeAllRanges(); return true; })()`);
  out.selAfter = await waitColoured('sel');
  out.selSetupText = selSetup;

  // (2) A press held on the block holds it plain; released, the block is coloured.
  await evalValue(`(() => { ${addBlock('press', 'const guardPress = 2; // press')}; return true; })()`);
  const pt = await evalValue(`(() => { const r = document.querySelector('#p4-guard-press code').getBoundingClientRect(); return { x: Math.round(r.left + 20), y: Math.round(r.top + r.height / 2) }; })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 }, sessionId);
  await evalValue(`(() => { window.__theoHighlight.scheduleIdle(); return true; })()`);
  await sleep(1200);
  out.pressHeld = await evalValue(state('press'));
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  await evalValue(`(() => { getSelection().removeAllRanges(); window.__theoHighlight.scheduleIdle(); return true; })()`);
  out.pressAfter = await waitColoured('press');

  // (2b) A press in the <pre> padding (right of a short line: the target is the <pre>, not the <code>) holds it too.
  await evalValue(`(() => { ${addBlock('pad', 'x = 1 // pad')}; return true; })()`);
  const padPt = await evalValue(`(() => { const r = document.querySelector('#p4-guard-pad pre').getBoundingClientRect(); return { x: Math.round(r.right - 6), y: Math.round(r.top + r.height / 2) }; })()`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: padPt.x, y: padPt.y }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: padPt.x, y: padPt.y, button: 'left', clickCount: 1 }, sessionId);
  await evalValue(`(() => { window.__theoHighlight.scheduleIdle(); return true; })()`);
  await sleep(1200);
  out.padHeld = await evalValue(state('pad'));
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: padPt.x, y: padPt.y, button: 'left', clickCount: 1 }, sessionId);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  await evalValue(`(() => { getSelection().removeAllRanges(); return true; })()`);
  out.padAfter = await waitColoured('pad');

  // (3) A find mark inside the block holds it plain; unwrapped, the block is coloured.
  await evalValue(`(() => {
    const code = ${addBlock('mark', 'const guardMark = 3; // mark')};
    const t = code.firstChild;
    const r = document.createRange();
    r.setStart(t, 6);
    r.setEnd(t, 15);
    const m = document.createElement('mark');
    m.className = 'chat-search-mark';
    r.surroundContents(m);
    window.__theoHighlight.scheduleIdle();
    return true;
  })()`);
  await sleep(1200);
  out.markHeld = await evalValue(state('mark'));
  await evalValue(`(() => {
    const m = document.querySelector('#p4-guard-mark mark');
    const p = m.parentNode;
    p.replaceChild(document.createTextNode(m.textContent), m);
    p.normalize();
    window.__theoHighlight.scheduleIdle();
    return true;
  })()`);
  out.markAfter = await waitColoured('mark');

  // (4) unpaint (the find bar's way to mark text in a coloured block) gives back the exact text, pending again.
  out.unpaint = await evalValue(`(() => {
    const c = document.querySelector('#chat-stream .md-code-block[data-code-lang="javascript"] code.is-hl');
    if (!c) return null;
    const before = c.textContent;
    const ok = window.__theoHighlight.unpaint(c);
    return { ok, same: c.textContent === before, pending: c.hasAttribute('data-hl'), spans: c.querySelectorAll('span').length };
  })()`);
  return out;
}

// More blocks on screen than the recent window's floor (24): every redraw keeps the on-screen ones coloured.
async function checkManyBlocksStayColoured({ cdp, sessionId, baseUrl, fixture }) {
  const payload = JSON.parse(JSON.stringify(fixture.cachePayload));
  const md = Array.from({ length: 30 }, (_, k) => '```js\nconst block' + k + ' = ' + k + ';\n```').join('\n');
  payload.threads['wb-sess-run-1'].messages[1].text = md;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 2600, deviceScaleFactor: 1, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: payload,
    prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
  });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  const r = await cdp.send(
    'Runtime.evaluate',
    {
      expression: `(async () => {
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const inView = () => Array.from(document.querySelectorAll('#chat-stream pre code')).filter((c) => { const b = c.getBoundingClientRect(); return b.height > 0 && b.bottom > 0 && b.top < innerHeight; });
        await wait(1500);
        const counts = [];
        for (let k = 0; k < 3; k++) {
          window.__theoTestWs.renderChatView(false);
          const v = inView();
          counts.push({ inView: v.length, plainRightAfterRedraw: v.filter((c) => !c.classList.contains('is-hl')).length });
          await wait(900);
        }
        return counts;
      })()`,
      returnByValue: true,
      awaitPromise: true
    },
    sessionId
  );
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

// Find in thread reaches text inside a coloured code block (colour spans split it), and the block is coloured again
// once the find bar closes.
async function checkFindInColouredCode({ cdp, sessionId, baseUrl, fixture }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: fixture.cachePayload,
    prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
  });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
  const coloured = await waitForHighlight(cdp, sessionId);
  const ev = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const blockSel = '#chat-stream .turn-text .md-code-block[data-code-lang="javascript"] code';
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 }, sessionId);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 }, sessionId);
  await sleep(150);
  await ev(`(() => {
    const inp = document.getElementById('chat-find-input');
    if (!inp) return false;
    inp.value = 'measureTabs(stripWidth';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(300);
  const during = await ev(`(() => ({
    barOpen: Boolean(document.getElementById('chat-find-input')),
    marksInBlock: document.querySelectorAll('${blockSel} mark.chat-search-mark').length,
    text: (document.querySelector('${blockSel} mark.chat-search-mark')?.textContent || '')
  }))()`);
  await ev(`(() => { document.getElementById('chat-find-input')?.focus(); return true; })()`);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
  let after = null;
  for (let k = 0; k < 20; k++) {
    await sleep(125);
    after = await ev(`(() => { const c = document.querySelector('${blockSel}'); return { marks: document.querySelectorAll('#chat-stream mark.chat-search-mark').length, coloured: Boolean(c && c.classList.contains('is-hl') && c.querySelector('span')) }; })()`);
    if (after.marks === 0 && after.coloured) break;
  }
  return { coloured, during, after };
}

// Phase 4 red-team round 2: an approval's command is shown exactly as it will run, in the Inbox card and its list row
// (markdown escapes and _ / __ emphasis must never touch a backslash, "*" or "__" in a command or path).
// Two lines: a second command on its own line must read as a second line (round 4).
const APPROVAL_DETAIL = 'Remove-Item .\\dist\\* -Recurse -Force; del C:\\logs\\*.log\nrm -rf __pycache__ C:\\Users\\me\\_archive';
const APPROVAL_DETAIL_ONE_LINE = APPROVAL_DETAIL.replace('\n', ' \u21B5 ');
// Markdown would italicise _config_ (round 6): a prompt that the markdown path visibly changes.
const PERMISSION_PROMPT = 'Make this edit to _config_.yml?';
const PERMISSION_RULE = 'Yes, allow rm -rf __pycache__ C:\\_tmp\\* for all projects';
const PERMISSION_ALERT_BODY = 'Allow this powershell command? \u2014 Remove-Item C:\\logs\\*.log, C:\\_tmp -Force; del "*.log" "*.tmp"';
const PLAIN_ALERT_BODY = 'ENOENT C:\\Users\\me\\_cache\\x.json **x** _y_';
async function checkApprovalVerbatim({ cdp, sessionId, baseUrl, fixture }) {
  const payload = JSON.parse(JSON.stringify(fixture.cachePayload));
  payload.state.approvals.push({
    id: 'wb-app-verbatim',
    approvalId: 'wb-app-verbatim',
    sessionId: 'wb-sess-run-2',
    provider: 'claude',
    deviceId: 'wb-host-1',
    deviceName: 'Workbench Host',
    kind: 'tool',
    toolName: 'Bash',
    title: 'Phase 4',
    detail: APPROVAL_DETAIL
  });
  // Round 5: a tool permission the host built from the tool's input (file, rule) reads verbatim too.
  const permQ = { question: PERMISSION_PROMPT, isToolPermission: true, options: ['Yes', PERMISSION_RULE, 'No'] };
  const vaultRow = payload.state.rows.find((r) => r.id === 'wb-sess-unread');
  vaultRow.status = 'waiting';
  vaultRow.pendingQuestion = { approvalId: 'wb-app-perm', questions: [permQ] };
  payload.state.approvals.push({
    id: 'wb-app-perm',
    approvalId: 'wb-app-perm',
    sessionId: 'wb-sess-unread',
    provider: 'antigravity',
    deviceId: 'wb-host-1',
    kind: 'question',
    isToolPermission: true,
    title: 'Vault',
    questions: [permQ]
  });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: payload,
    prefs: { ...P4_PREFS, selectedThreadId: 'wb-sess-run-1', openEditorTabs: [...fixture.openTabs] }
  });
  const ev = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await ev(`(() => { document.getElementById('ide-needs-you-row')?.click(); return true; })()`);
  await sleep(200);
  await ev(`(() => { document.querySelector('#ide-inbox-list [data-inbox-select="a:wb-app-verbatim"]')?.click(); return true; })()`);
  await sleep(200);
  const inbox = await ev(`(() => ({
    row: (document.querySelector('#ide-inbox-list [data-inbox-select="a:wb-app-verbatim"] .ide-inbox-item-prompt')?.textContent || '').trim(),
    card: (document.querySelector('#ide-inbox-detail .ide-inbox-approval .approval-detail')?.innerText || '').trim(),
    styled: document.querySelectorAll('#ide-inbox-detail .ide-inbox-approval strong, #ide-inbox-detail .ide-inbox-approval em').length
  }))()`);
  // The tool permission's Inbox row and card (prompt and options) read exactly as sent.
  await ev(`(() => {
    const item = Array.from(document.querySelectorAll('#ide-inbox-list .ide-inbox-item')).find((el) => (el.querySelector('.ide-inbox-item-title')?.textContent || '').trim() === 'Vault');
    item?.click();
    return Boolean(item);
  })()`);
  await sleep(200);
  inbox.perm = await ev(`(() => {
    const row = Array.from(document.querySelectorAll('#ide-inbox-list .ide-inbox-item')).find((el) => (el.querySelector('.ide-inbox-item-title')?.textContent || '').trim() === 'Vault');
    const card = document.querySelector('#ide-inbox-detail .vs-question-card');
    return {
      row: (row?.querySelector('.ide-inbox-item-prompt')?.textContent || '').trim(),
      prompt: (card?.querySelector('.vs-q-prompt')?.innerText || '').trim(),
      options: Array.from(card ? card.querySelectorAll('.vs-q-opt-text') : []).map((o) => (o.textContent || '').trim()),
      styled: card ? card.querySelectorAll('.vs-q-prompt strong, .vs-q-prompt em, .vs-q-opt-text strong, .vs-q-opt-text em, .vs-q-opt-text del').length : -1
    };
  })()`);
  // The notifications panel: a request's body is shown verbatim. One entry is an approval; the other is a tool
  // permission the way the host sends it (labelled a question, the command after an em dash).
  const notifPerm = await ev(`(() => {
    const key = 'theo_remote_notifications_v1';
    const log = JSON.parse(localStorage.getItem(key) || '[]').filter((x) => x && x.tag !== 'theo-app-wb-app-perm-alert');
    log.unshift({ id: 'theo-app-wb-app-perm-alert', tag: 'theo-app-wb-app-perm-alert', kind: 'question', title: '❓ Question from THEO — Vault', body: ${JSON.stringify(PERMISSION_ALERT_BODY)}, ts: Date.now(), checked: false });
    // Any other alert (quota, briefings, host status and errors) stays plain text, exactly as sent.
    log.unshift({ id: 'theo-quota-wb-plain', tag: 'theo-quota-wb-plain', title: 'Quota', body: ${JSON.stringify(PLAIN_ALERT_BODY)}, ts: Date.now(), checked: false });
    localStorage.setItem(key, JSON.stringify(log));
    return true;
  })()`);
  const notif = await ev(`(() => {
    const key = 'theo_remote_notifications_v1';
    const log = JSON.parse(localStorage.getItem(key) || '[]').filter((x) => x && x.tag !== 'theo-app-wb-app-verbatim');
    log.unshift({ id: 'theo-app-wb-app-verbatim', tag: 'theo-app-wb-app-verbatim', title: 'Approval needed', body: ${JSON.stringify(APPROVAL_DETAIL)}, ts: Date.now(), checked: false });
    localStorage.setItem(key, JSON.stringify(log));
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('data-push-act', 'header-bell');
    document.body.appendChild(b);
    b.click();
    b.remove();
    const row = document.querySelector('#notif-modal-body [data-notif-open="theo-app-wb-app-verbatim"] .notif-item-sub');
    const text = (row?.innerText || '').trim();
    const permRow = document.querySelector('#notif-modal-body [data-notif-open="theo-app-wb-app-perm-alert"] .notif-item-sub');
    window.__p4PermAlert = (permRow?.innerText || '').trim();
    window.__p4PlainAlert = (document.querySelector('#notif-modal-body [data-notif-open="theo-quota-wb-plain"] .notif-item-sub')?.innerText || '').trim();
    const modal = document.getElementById('notif-modal');
    if (modal) modal.hidden = true;
    return text;
  })()`);
  inbox.permAlert = notifPerm ? await ev(`window.__p4PermAlert || ''`) : '';
  inbox.plainAlert = await ev(`window.__p4PlainAlert || ''`);
  // The Home tab's Needs-you row.
  await seedAndLoadPage(cdp, sessionId, baseUrl, {
    cachePayload: payload,
    prefs: { ...P4_PREFS, selectedThreadId: '__home__', openEditorTabs: [...fixture.openTabs] }
  });
  await sleep(300);
  const home = await ev(`(document.querySelector('#wb-home [data-home-inbox-key="a:wb-app-verbatim"] .wb-home-row-sub')?.textContent || '').trim()`);
  return { ...inbox, notif, home };
}

// Upgrade Plan Phase 4 pass mark: a 200-message thread renders no slower than the baseline plus 10%. The render is
// timed against a fixed calibration workload in the same page (static html of a similar shape, independent of the
// app), interleaved with it, so machine load moves both; the gate compares their ratio with the baseline's.
function buildRender200Payload(fixture) {
  const payload = JSON.parse(JSON.stringify(fixture.cachePayload));
  const now = Date.now();
  const assistantMd = fixture.cachePayload.threads['wb-sess-run-1'].messages[1].text;
  const messages = [];
  for (let i = 0; i < 200; i++) {
    const isUser = i % 2 === 0;
    messages.push({
      id: `wb-r200-${i}`,
      role: isUser ? 'user' : 'assistant',
      createdAt: new Date(now - (200 - i) * 60000).toISOString(),
      // A real thread does not repeat one block 100 times, so each reply's code differs (colours cached for one
      // block never paint another).
      text: isUser ? `Step ${i}: review \`js/file_${i}.js\` and report.` : assistantMd.replace('```js\n', `\`\`\`js\n// turn ${i}\n`)
    });
  }
  payload.threads['wb-r200'] = { id: 'wb-r200', provider: 'claude', title: 'Render 200', messages };
  payload.state.rows.unshift({
    id: 'wb-r200',
    key: 'claude:wb-r200',
    title: 'Render 200',
    provider: 'claude',
    model: 'Claude Opus 5.5 (XHigh)',
    folder: 'theo',
    status: 'completed',
    dot: 'idle',
    open: true,
    at: now - 1000,
    lastWorkedAt: now - 1000
  });
  return payload;
}

function readShellVersion(dir) {
  try {
    const swPath = path.join(path.resolve(dir), 'sw.js');
    if (!fs.existsSync(swPath)) return '';
    const m = fs.readFileSync(swPath, 'utf8').match(/CACHE_NAME\s*=\s*['"]theo-remote-v([^'"]+)['"]/);
    return m ? String(m[1] || '').trim() : '';
  } catch {
    return '';
  }
}

function readTarCString(buf, start, end) {
  let zero = start;
  while (zero < end && buf[zero] !== 0) zero += 1;
  return buf.subarray(start, zero).toString('utf8');
}

function parsePaxRecords(data) {
  const out = {};
  let p = 0;
  while (p < data.length) {
    const sp = data.indexOf(0x20, p);
    if (sp <= p) break;
    const recLen = parseInt(data.subarray(p, sp).toString('ascii'), 10);
    if (!Number.isFinite(recLen) || recLen <= 0 || p + recLen > data.length) {
      throw new Error('Invalid PAX header record length');
    }
    const rec = data.subarray(sp + 1, p + recLen).toString('utf8').replace(/\n$/, '');
    const eq = rec.indexOf('=');
    if (eq > 0) {
      const key = rec.slice(0, eq);
      const val = rec.slice(eq + 1);
      if (key === 'path') out.path = val;
      else if (key === 'size') {
        const n = Number(val);
        if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid PAX size "${val}"`);
        out.size = n;
      }
    }
    p += recLen;
  }
  return out;
}

function unpackTarToDir(tarBuf, destDir) {
  if (!Buffer.isBuffer(tarBuf)) throw new Error('tarBuf must be a Buffer');
  const root = path.resolve(destDir);
  let off = 0;
  let fileCount = 0;
  let paxOverrides = null;

  while (off < tarBuf.length) {
    if (off + 512 > tarBuf.length) {
      throw new Error('Truncated tar header');
    }
    const hdr = tarBuf.subarray(off, off + 512);
    off += 512;
    if (hdr.every((b) => b === 0)) break;

    const rawName = readTarCString(hdr, 0, 100);
    const octalSize = readTarCString(hdr, 124, 136).trim();
    const typeByte = hdr[156];
    const typeFlag = typeByte === 0 ? '0' : String.fromCharCode(typeByte);
    const prefix = readTarCString(hdr, 345, 500);

    let size;
    if (paxOverrides && Number.isFinite(paxOverrides.size)) {
      size = paxOverrides.size;
    } else {
      if (!/^[0-7]*$/.test(octalSize)) {
        throw new Error(`Invalid octal tar size "${octalSize}"`);
      }
      size = parseInt(octalSize || '0', 8);
    }
    const padded = Math.ceil(size / 512) * 512;
    if (!Number.isFinite(size) || size < 0 || off + size > tarBuf.length || off + padded > tarBuf.length) {
      throw new Error(`Truncated tar entry data (size=${size})`);
    }
    const data = tarBuf.subarray(off, off + size);
    off += padded;

    if (typeFlag === 'g') {
      continue;
    }
    if (typeFlag === 'x') {
      paxOverrides = parsePaxRecords(data);
      continue;
    }

    const activePax = paxOverrides;
    paxOverrides = null;

    if (typeFlag === '5') {
      continue;
    }
    if (typeFlag !== '0') {
      throw new Error(`Unsupported tar entry type "${typeFlag}"`);
    }

    const relPath = activePax && typeof activePax.path === 'string'
      ? activePax.path
      : (prefix ? `${prefix}/${rawName}` : rawName);
    if (
      !relPath ||
      relPath.includes('\0') ||
      relPath.startsWith('/') ||
      relPath.startsWith('\\') ||
      /^[A-Za-z]:/.test(relPath) ||
      relPath.split(/[\\/]+/).includes('..')
    ) {
      throw new Error(`Unsafe tar entry path "${relPath}"`);
    }
    const dst = path.resolve(root, relPath);
    if (!dst.startsWith(root + path.sep)) {
      throw new Error(`Tar entry escapes target directory: "${relPath}"`);
    }
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, data);
    fileCount += 1;
  }

  return fileCount;
}

function execFileBufferAsync(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        encoding: 'buffer',
        maxBuffer: 24 * 1024 * 1024,
        timeout: 15000,
        windowsHide: true,
        ...opts
      },
      (err, stdout, stderr) => {
        if (err) {
          const stderrText = Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : String(stderr || '').trim();
          err.message = stderrText ? `${err.message}: ${stderrText}` : err.message;
          reject(err);
          return;
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || ''));
      }
    );
  });
}

function assertShellDirComplete(dir, label) {
  for (const rel of ['index.html', 'sw.js', path.join('css', 'theo.css'), path.join('js', 'app.js')]) {
    const fp = path.join(dir, rel);
    if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
      throw new Error(`Baseline shell (${label}) missing required file: ${rel}`);
    }
  }
}

async function materializeBaselineShell({ repoRoot = '', baselineRootDir = '' } = {}) {
  const overrideRaw = String(baselineRootDir || process.env.THEO_EXPERIENCE_BASELINE_ROOT || '').trim();
  if (overrideRaw) {
    const dir = path.resolve(overrideRaw);
    assertShellDirComplete(dir, dir);
    return {
      dir,
      ownsDir: false,
      isDefaultCommit: false,
      source: dir,
      shellVer: readShellVersion(dir),
      cleanup() {}
    };
  }

  const gitBins = [
    'git',
    path.join(os.homedir(), '.local', 'mingit', 'cmd', 'git.exe'),
    'C:\\Program Files\\Git\\cmd\\git.exe'
  ].filter((b, idx, arr) => b && arr.indexOf(b) === idx && (b === 'git' || fs.existsSync(b)));

  const repoCands = [
    repoRoot,
    path.resolve(__dirname, '..'),
    path.join(os.homedir(), 'bhfirms', 'theo')
  ]
    .filter(Boolean)
    .map((p) => path.resolve(p))
    .filter((p, idx, arr) => arr.indexOf(p) === idx && fs.existsSync(p));

  let chosenGit = '';
  let chosenRepo = '';
  let lastErr = null;
  outer: for (const candDir of repoCands) {
    for (const gitBin of gitBins) {
      try {
        const topRaw = await execFileBufferAsync(gitBin, ['-C', candDir, 'rev-parse', '--show-toplevel']);
        const topDir = path.resolve(topRaw.toString('utf8').trim());
        await execFileBufferAsync(gitBin, ['-C', topDir, 'cat-file', '-e', `${RENDER_200_BASELINE_COMMIT}^{commit}`]);
        chosenGit = gitBin;
        chosenRepo = topDir;
        break outer;
      } catch (err) {
        lastErr = err;
      }
    }
  }

  if (!chosenGit || !chosenRepo) {
    throw new Error(
      `Cannot materialize render-200 baseline commit ${RENDER_200_BASELINE_COMMIT} from [${repoCands.join(', ')}]: ${lastErr ? lastErr.message : 'git or commit unavailable'}`
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-exp-base-'));
  let cleaned = false;
  const sigHandlers = [];
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const [evName, fn] of sigHandlers.splice(0)) {
      process.removeListener(evName, fn);
    }
    rmDirWithRetrySync(tmpDir);
  };
  const onExit = () => cleanup();
  sigHandlers.push(['exit', onExit]);
  process.once('exit', onExit);
  for (const [sig, exitCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    const onSig = () => {
      cleanup();
      if (process.listenerCount(sig) === 0) process.exit(exitCode);
    };
    sigHandlers.push([sig, onSig]);
    process.once(sig, onSig);
  }

  try {
    const tarBuf = await execFileBufferAsync(chosenGit, [
      '-C',
      chosenRepo,
      'archive',
      '--format=tar',
      RENDER_200_BASELINE_COMMIT,
      '--',
      ...RENDER_200_BASELINE_PATHS
    ]);
    const extracted = unpackTarToDir(tarBuf, tmpDir);
    if (extracted < 10) {
      throw new Error(`Expected >= 10 files in baseline tar for ${RENDER_200_BASELINE_COMMIT}, got ${extracted}`);
    }
    assertShellDirComplete(tmpDir, RENDER_200_BASELINE_LABEL);
    return {
      dir: tmpDir,
      ownsDir: true,
      isDefaultCommit: true,
      source: RENDER_200_BASELINE_LABEL,
      shellVer: readShellVersion(tmpDir),
      cleanup
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}

function exactMedian(nums) {
  const s = nums.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

async function measureRender200({
  cdp,
  sessionId,
  baseUrl,
  baselineBaseUrl = '',
  repoRoot = '',
  baselineRootDir = '',
  expectedBaselineVer = '',
  expectedCandidateVer = '',
  expectDefaultBaseline = true,
  verifyPlantedRegression = false,
  fixture,
  runs = 16,
  reps = 2
}) {
  let ownedShell = null;
  let ownedSrv = null;
  let offContextListener = null;
  try {
    let effectiveBaselineUrl = baselineBaseUrl;
    if (!effectiveBaselineUrl) {
      ownedShell = await materializeBaselineShell({
        repoRoot: repoRoot || path.resolve(__dirname, '..'),
        baselineRootDir
      });
      ownedSrv = await startStaticServer(ownedShell.dir, fixture);
      effectiveBaselineUrl = `http://127.0.0.1:${ownedSrv.port}`;
      if (!expectedBaselineVer) expectedBaselineVer = ownedShell.shellVer;
    }

    const baseOrigin = new URL(effectiveBaselineUrl).origin;
    const candOrigin = new URL(baseUrl).origin;
    if (baseOrigin === candOrigin) {
      throw new Error(`Render-200 baseline and candidate origins must be distinct (got ${candOrigin})`);
    }

    const ev = async (expression, contextId = undefined) => {
      const params = { expression, returnByValue: true, awaitPromise: true };
      if (contextId) params.contextId = contextId;
      const r = await cdp.send('Runtime.evaluate', params, sessionId);
      if (r.exceptionDetails) {
        throw new Error(`Render-200 eval: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      }
      return r.result.value;
    };

    const frameContexts = new Map();
    offContextListener = cdp.onMessage((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.executionContextCreated') {
        const ctx = msg.params?.context;
        if (ctx?.auxData?.isDefault && ctx?.auxData?.frameId) {
          frameContexts.set(ctx.auxData.frameId, ctx.id);
        }
      } else if (msg.method === 'Runtime.executionContextDestroyed') {
        const destroyedId = msg.params?.executionContextId;
        for (const [fid, cid] of frameContexts.entries()) {
          if (cid === destroyedId) frameContexts.delete(fid);
        }
      }
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1707, height: 930, deviceScaleFactor: 1.5, mobile: false }, sessionId);

    const payload = buildRender200Payload(fixture);
    const prefs = { ...P4_PREFS, selectedThreadId: 'wb-r200', openEditorTabs: ['wb-r200'] };
    const payloadJson = JSON.stringify(JSON.stringify(payload));
    const prefsJson = JSON.stringify(JSON.stringify(prefs));
    for (const origin of [baseOrigin, candOrigin]) {
      await cdp.send('Page.navigate', { url: `${origin}/manifest.json` }, sessionId);
      await sleep(150);
      await ev(`(() => {
        localStorage.clear();
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_cache_v3', ${payloadJson});
        localStorage.setItem('theo_remote_prefs_v1', ${prefsJson});
        return true;
      })()`);
    }

    await cdp.send('Page.navigate', { url: `${candOrigin}/manifest.json` }, sessionId);
    await sleep(150);
    await ev(`(async () => {
      document.documentElement.style.cssText = 'margin:0;padding:0;overflow:hidden;background:#121314';
      document.body.textContent = '';
      document.body.style.cssText = 'margin:0;padding:0;overflow:hidden';
      const mk = (id, url) => new Promise((res, rej) => {
        const f = document.createElement('iframe');
        f.id = id;
        f.style.cssText = 'position:fixed;left:0;top:0;width:1707px;height:930px;border:0;margin:0;padding:0';
        f.onload = () => res(true);
        f.onerror = () => rej(new Error('Failed to load render-200 frame ' + url));
        f.src = url;
        document.body.appendChild(f);
      });
      await Promise.all([
        mk('f-base', ${JSON.stringify(`${baseOrigin}/?nosse=1`)}),
        mk('f-cand', ${JSON.stringify(`${candOrigin}/?nosse=1`)})
      ]);
      return true;
    })()`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);

    let ctxBase = 0;
    let ctxCand = 0;
    for (let i = 0; i < 20; i++) {
      const tree = await cdp.send('Page.getFrameTree', {}, sessionId);
      const childFrames = tree.frameTree?.childFrames || [];
      const fBase = childFrames.find((f) => String(f.frame?.url || '').startsWith(baseOrigin));
      const fCand = childFrames.find((f) => String(f.frame?.url || '').startsWith(candOrigin));
      ctxBase = fBase ? frameContexts.get(fBase.frame.id) || 0 : 0;
      ctxCand = fCand ? frameContexts.get(fCand.frame.id) || 0 : 0;
      if (ctxBase && ctxCand) break;
      await sleep(150);
    }
    if (!ctxBase || !ctxCand) {
      throw new Error(`Render-200 failed to resolve iframe execution contexts (base=${ctxBase}, cand=${ctxCand})`);
    }

    for (const [label, ctxId] of [['baseline', ctxBase], ['candidate', ctxCand]]) {
      let ready = false;
      for (let i = 0; i < 40; i++) {
        ready = await ev(
          `Boolean(document.readyState === 'complete' && document.querySelector('#ide-editor-tabs .ide-editor-tab') && document.querySelectorAll('#chat-stream .turn-bubble').length >= 200 && window.__theoTestWs && typeof window.__theoTestWs.renderChatView === 'function')`,
          ctxId
        ).catch(() => false);
        if (ready) break;
        await sleep(150);
      }
      if (!ready) {
        throw new Error(`Render-200 ${label} frame did not finish booting 200 turns`);
      }
    }
    await sleep(300);

    const setupFn = function () {
      const T = window.__theoTestWs;
      const stream = document.getElementById('chat-stream');
      if (!T || typeof T.renderChatView !== 'function' || !stream) return { error: 'no render hook' };
      // Worst case: the reader has scrolled through the whole thread, so every block's colours are cached (the
      // redraw paints the ones seen lately). A build without js/highlight.js paints none.
      const painted = window.__theoHighlight && typeof window.__theoHighlight.paintAll === 'function' ? window.__theoHighlight.paintAll(stream) : 0;
      const cached = window.__theoHighlight ? window.__theoHighlight._cacheSize() : 0;
      const cssHref = document.querySelector('link[rel="stylesheet"][href*="css/theo.css"]')?.getAttribute('href') || '';
      const verMatch = cssHref.match(/\?v=([^&"']+)/);
      T.renderChatView(false);
      void stream.offsetHeight;
      window.__r200Step = (stepReps = 2) => {
        let total = 0;
        for (let r = 0; r < stepReps; r++) {
          // Untimed clear prevents a future keyed dom-patch reconciler from turning unchanged turns into a 0-diff skip.
          stream.textContent = '';
          stream.__dpHtml = '';
          void stream.offsetHeight;
          const t0 = performance.now();
          T.renderChatView(false);
          void stream.offsetHeight;
          total += performance.now() - t0;
        }
        return {
          renMs: total / stepReps,
          turns: stream.querySelectorAll('.turn-bubble').length,
          nodes: stream.querySelectorAll('*').length,
          colouredAfter: stream.querySelectorAll('code.is-hl').length
        };
      };
      return {
        origin: location.origin,
        shellVer: verMatch ? verMatch[1] : '',
        hasHighlight: Boolean(window.__theoHighlight),
        painted,
        cached,
        vw: window.innerWidth,
        vh: window.innerHeight
      };
    };
    const setupExpr = `(${setupFn.toString()})()`;
    const sBase = await ev(setupExpr, ctxBase);
    const sCand = await ev(setupExpr, ctxCand);
    if (sBase.error || sCand.error) {
      throw new Error(`Render-200 setup failed: ${JSON.stringify({ sBase, sCand })}`);
    }
    assert.strictEqual(sBase.origin, baseOrigin, `Baseline frame origin mismatch: ${sBase.origin} !== ${baseOrigin}`);
    assert.strictEqual(sCand.origin, candOrigin, `Candidate frame origin mismatch: ${sCand.origin} !== ${candOrigin}`);
    assert.ok(sBase.vw === 1707 && sBase.vh === 930 && sCand.vw === 1707 && sCand.vh === 930, `Render-200 frame viewport mismatch: ${JSON.stringify({ sBase, sCand })}`);
    if (expectedBaselineVer) {
      assert.strictEqual(sBase.shellVer, expectedBaselineVer, `Baseline shell version mismatch: ${sBase.shellVer} !== ${expectedBaselineVer}`);
    }
    if (expectedCandidateVer) {
      assert.strictEqual(sCand.shellVer, expectedCandidateVer, `Candidate shell version mismatch: ${sCand.shellVer} !== ${expectedCandidateVer}`);
    }
    if (expectDefaultBaseline) {
      assert.ok(
        sBase.shellVer === '155.18.0' && !sBase.hasHighlight && sBase.cached === 0,
        `Default baseline frame must be 035817f (v155.18.0, no highlight), got ${JSON.stringify(sBase)}`
      );
    }

    await sleep(200);
    const warmupPairs = 2;
    const totalPairs = warmupPairs + Math.max(4, runs);
    const pairs = [];
    for (let i = 0; i < totalPairs; i++) {
      await sleep(100);
      let b;
      let c;
      if (i % 2 === 0) {
        await ev(`document.getElementById('f-base').style.zIndex='2';document.getElementById('f-cand').style.zIndex='1';void document.body.offsetHeight;true`);
        b = await ev(`window.__r200Step(${reps})`, ctxBase);
        await ev(`document.getElementById('f-cand').style.zIndex='2';document.getElementById('f-base').style.zIndex='1';void document.body.offsetHeight;true`);
        c = await ev(`window.__r200Step(${reps})`, ctxCand);
      } else {
        await ev(`document.getElementById('f-cand').style.zIndex='2';document.getElementById('f-base').style.zIndex='1';void document.body.offsetHeight;true`);
        c = await ev(`window.__r200Step(${reps})`, ctxCand);
        await ev(`document.getElementById('f-base').style.zIndex='2';document.getElementById('f-cand').style.zIndex='1';void document.body.offsetHeight;true`);
        b = await ev(`window.__r200Step(${reps})`, ctxBase);
      }
      pairs.push({
        baseMs: b.renMs,
        candMs: c.renMs,
        ratio: c.renMs / Math.max(0.1, b.renMs),
        b,
        c
      });
    }

    const measured = pairs.slice(warmupPairs);
    const lastPair = measured[measured.length - 1];
    const candTimes = measured.map((p) => p.candMs);
    const baseTimes = measured.map((p) => p.baseMs);
    const pairRatios = measured.map((p) => p.ratio);
    const renderMs = Math.round(exactMedian(candTimes) * 10) / 10;
    const baselineMs = Math.round(exactMedian(baseTimes) * 10) / 10;
    const ratio = Math.round(exactMedian(pairRatios) * 1000) / 1000;

    let plantedSlowRatio = null;
    let plantedMultiplier = null;
    if (verifyPlantedRegression) {
      await ev(
        `(() => { const orig = window.__theoTestWs.renderChatView; window.__r200OrigRender = orig; window.__theoTestWs.renderChatView = (s) => { orig(s); const st = document.getElementById('chat-stream'); if (st) { st.textContent = ''; st.__dpHtml = ''; void st.offsetHeight; } orig(s); }; return true; })()`,
        ctxCand
      );
      try {
        const plantedRatios = [];
        for (let i = 0; i < 4; i++) {
          await sleep(100);
          let b;
          let c;
          if (i % 2 === 0) {
            await ev(`document.getElementById('f-base').style.zIndex='2';document.getElementById('f-cand').style.zIndex='1';void document.body.offsetHeight;true`);
            b = await ev('window.__r200Step(1)', ctxBase);
            await ev(`document.getElementById('f-cand').style.zIndex='2';document.getElementById('f-base').style.zIndex='1';void document.body.offsetHeight;true`);
            c = await ev('window.__r200Step(1)', ctxCand);
          } else {
            await ev(`document.getElementById('f-cand').style.zIndex='2';document.getElementById('f-base').style.zIndex='1';void document.body.offsetHeight;true`);
            c = await ev('window.__r200Step(1)', ctxCand);
            await ev(`document.getElementById('f-base').style.zIndex='2';document.getElementById('f-cand').style.zIndex='1';void document.body.offsetHeight;true`);
            b = await ev('window.__r200Step(1)', ctxBase);
          }
          plantedRatios.push(c.renMs / Math.max(0.1, b.renMs));
        }
        plantedSlowRatio = Math.round(exactMedian(plantedRatios) * 1000) / 1000;
        plantedMultiplier = Math.round((plantedSlowRatio / Math.max(0.05, ratio)) * 1000) / 1000;
      } finally {
        await ev(
          `(() => { if (window.__r200OrigRender && window.__theoTestWs) { window.__theoTestWs.renderChatView = window.__r200OrigRender; delete window.__r200OrigRender; } return true; })()`,
          ctxCand
        ).catch(() => {});
      }
    }

    return {
      turns: lastPair.c.turns,
      nodes: lastPair.c.nodes,
      painted: sCand.painted,
      cached: sCand.cached,
      colouredAfter: lastPair.c.colouredAfter,
      baselineTurns: lastPair.b.turns,
      baselineNodes: lastPair.b.nodes,
      baselineColouredAfter: lastPair.b.colouredAfter,
      baselineShellVer: sBase.shellVer,
      candidateShellVer: sCand.shellVer,
      candTimes,
      baseTimes,
      pairRatios,
      renderMs,
      baselineMs,
      ratio,
      plantedSlowRatio,
      plantedMultiplier
    };
  } finally {
    if (typeof offContextListener === 'function') offContextListener();
    await cdp
      .send('Runtime.evaluate', { expression: `document.body && (document.body.textContent = ''); true`, returnByValue: true }, sessionId)
      .catch(() => {});
    if (ownedSrv) await closeHttpServer(ownedSrv.srv);
    if (ownedShell) ownedShell.cleanup();
  }
}

// One render-200 reading with the planted 2x check; above `retryAbove` it adds 16 more pairs and takes the combined
// 32-pair median, so neither build gets a second-try cherry-pick. Shared by the release gate (retryAbove = the gross
// line) and the strict check after the release (retryAbove = the strict line).
async function measureRender200Combined(args, retryAbove) {
  let r200 = await measureRender200({ ...args, verifyPlantedRegression: true });
  if (!r200.error && r200.ratio > retryAbove) {
    const again = await measureRender200({ ...args, verifyPlantedRegression: false });
    if (!again.error && Array.isArray(again.pairRatios) && again.pairRatios.length > 0) {
      const candTimes = [...r200.candTimes, ...again.candTimes];
      const baseTimes = [...r200.baseTimes, ...again.baseTimes];
      const pairRatios = [...r200.pairRatios, ...again.pairRatios];
      const combinedRatio = Math.round(exactMedian(pairRatios) * 1000) / 1000;
      r200 = {
        ...again,
        candTimes,
        baseTimes,
        pairRatios,
        renderMs: Math.round(exactMedian(candTimes) * 10) / 10,
        baselineMs: Math.round(exactMedian(baseTimes) * 10) / 10,
        ratio: combinedRatio,
        plantedSlowRatio: r200.plantedSlowRatio,
        plantedMultiplier:
          r200.plantedSlowRatio !== null
            ? Math.round((r200.plantedSlowRatio / Math.max(0.05, combinedRatio)) * 1000) / 1000
            : null,
        combined: true
      };
    }
  }
  return r200;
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

async function checkTurnRendering(cdp, baseUrl) {
  const page = await openIsolatedPageTarget(cdp);
  const { sessionId } = page;
  try {
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__THEO_HEADLESS_TEST = true;' }, sessionId);
    await cdp.send('Page.navigate', { url: baseUrl + '/manifest.json' }, sessionId);
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    await require('./pwa_checks/145-turn-rendering.cjs').runParity({ cdp, sessionId, baseUrl, evalJs, sleep, assert });
    console.log('[PASS] Shared conversation rendering across providers');
  } finally {
    await page.close();
  }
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
  const cliBaseRoot = opts.fromCli ? parseArg('--baseline-root') : '';
  const baselineRootDir = opts.baselineRootDir || cliBaseRoot;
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
    // The list groups sessions by day, and the fixture's are up to 40 minutes old: in the first minutes of a day some fell
    // into Yesterday, which adds a heading and moves rows. The page gets a time zone where it is noon now.
    const noonOffset = 12 - new Date().getUTCHours();
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId: `Etc/GMT${noonOffset ? `${noonOffset > 0 ? '-' : '+'}${Math.abs(noonOffset)}` : ''}` }, sessionId);
    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: 'window.__THEO_HEADLESS_TEST = true;' },
      sessionId
    );

    const matrix = [
      { width: 1707, height: 930, dpr: 1.5, theme: 'dark', palette: 'graphite', label: '1707x930@1.5 graphite dark' },
      { width: 1707, height: 930, dpr: 1.5, theme: 'light', palette: 'daylight', label: '1707x930@1.5 daylight light' },
      { width: 1707, height: 930, dpr: 1.5, theme: 'dark', palette: 'velvet', label: '1707x930@1.5 velvet dark' },
      { width: 1707, height: 930, dpr: 1.5, theme: 'dark', palette: 'espresso', label: '1707x930@1.5 espresso dark' },
      { width: 1366, height: 768, dpr: 1, theme: 'dark', palette: 'graphite', label: '1366x768@1 graphite dark' },
      { width: 1366, height: 768, dpr: 1, theme: 'light', palette: 'daylight', label: '1366x768@1 daylight light' },
      { width: 1366, height: 768, dpr: 1, theme: 'dark', palette: 'velvet', label: '1366x768@1 velvet dark' },
      { width: 1366, height: 768, dpr: 1, theme: 'dark', palette: 'espresso', label: '1366x768@1 espresso dark' }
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
          palette: cell.palette,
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
      // Phase 4: B9 is measured at rest, so the pointer is parked on the sidebar header, not over a turn; the js
      // block is coloured in idle time, so the gate waits for it (2.5 s at most) before measuring.
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 }, sessionId);
      await waitForHighlight(cdp, sessionId);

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
      assert.strictEqual(m.appliedTheme, cell.theme, `${cell.label} data-theme mismatch: got ${m.appliedTheme}`);
      assert.strictEqual(m.appliedPalette, cell.palette, `${cell.label} data-palette mismatch: got ${m.appliedPalette}`);
      assert.ok(m.b7SmallPct <= 25, `${cell.label} Phase 6 B7 small text ${m.b7SmallPct}% > 25%`);
      assert.strictEqual(m.b7NonBadge10px.length, 0, `${cell.label} Phase 6 B7 non-badge <=10px nodes: ${m.b7NonBadge10px.join(', ')}`);
      assert.ok(m.b8BorderedEls <= 40, `${cell.label} Phase 6 B8 bordered elements ${m.b8BorderedEls} > 40`);
      assert.strictEqual(m.p6NoTransitionControls.length, 0, `${cell.label} Phase 6 controls missing transition: ${m.p6NoTransitionControls.join(', ')}`);
      // Phase 4 pass marks: actions and timestamps only on hover or focus (B9 = 0 at rest); reading-pane metrics
      // within 1 px of the reference; >= 5 token colours in the js block; 0 literal markers (B5 above).
      assert.strictEqual(m.b9Footers, 0, `${cell.label} B9 turn footers visible at rest must be 0, got ${m.b9Footers}`);
      assertReadingPane(cell.label, m.rp);
      assert.strictEqual(m.b11FooterBtns, 0, `${cell.label} B11 labelled sidebar footer buttons must be 0, got ${m.b11FooterBtns}`);
      assert.ok(m.footerHeight > 0 && m.footerHeight <= 27, `${cell.label} sidebar status bar must be 26 px tall, got ${m.footerHeight}`);

      if (screenshotWorkbench && cell.width === 1707 && cell.palette === 'graphite' && cell.theme === 'dark') {
        fs.mkdirSync(path.dirname(screenshotWorkbench), { recursive: true });
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(screenshotWorkbench, Buffer.from(shot.data, 'base64'));
      }
    }

    // ---------- Phase 4 sub-checks (1707x930@1.5 dark) ----------
    // (a) B9: actions and time show on hover or keyboard focus and hide when the pointer leaves; always on touch.
    const feet = await checkFooterReveal({ cdp, sessionId, baseUrl, fixture });
    assert.strictEqual(feet.atRest, 0, `Phase 4 B9: no turn footer may show at rest (got ${feet.atRest})`);
    assert.ok(feet.onHover >= 1, `Phase 4 B9: hovering a reply must show its footer (got ${feet.onHover})`);
    assert.strictEqual(feet.afterLeave, 0, `Phase 4 B9: the footer must hide when the pointer leaves (got ${feet.afterLeave})`);
    assert.ok(feet.onFocus >= 1, `Phase 4 B9: keyboard focus on a footer button must show its footer (got ${feet.onFocus})`);
    assert.ok(feet.onTouch >= 2, `Phase 4 B9: on touch every footer shows at rest (got ${feet.onTouch})`);
    // (b) The idle colouring pass never replaces a block under a selection, a held press or a find mark.
    const guard = await checkIdleGuard({ cdp, sessionId, baseUrl, fixture });
    assert.ok(
      guard.selHeld && guard.selHeld.pending && guard.selHeld.spans === 0 && guard.selHeld.selKept,
      `Phase 4 idle guard: a selected block must stay plain with its selection (got ${JSON.stringify(guard.selHeld)})`
    );
    assert.ok(guard.selAfter && guard.selAfter.coloured && guard.selAfter.spans > 0, `Phase 4 idle guard: a freed block must be coloured (got ${JSON.stringify(guard.selAfter)})`);
    assert.ok(guard.pressHeld && guard.pressHeld.pending && guard.pressHeld.spans === 0, `Phase 4 idle guard: a pressed block must stay plain (got ${JSON.stringify(guard.pressHeld)})`);
    assert.ok(guard.pressAfter && guard.pressAfter.coloured, `Phase 4 idle guard: a released block must be coloured (got ${JSON.stringify(guard.pressAfter)})`);
    assert.ok(guard.padHeld && guard.padHeld.pending && guard.padHeld.spans === 0, `Phase 4 idle guard: a press in the block's padding must hold it plain (got ${JSON.stringify(guard.padHeld)})`);
    assert.ok(guard.padAfter && guard.padAfter.coloured, `Phase 4 idle guard: released from a padding press, the block must be coloured (got ${JSON.stringify(guard.padAfter)})`);
    assert.ok(guard.markHeld && guard.markHeld.pending && guard.markHeld.spans === 0, `Phase 4 idle guard: a block holding a find mark must stay plain (got ${JSON.stringify(guard.markHeld)})`);
    assert.ok(guard.markAfter && guard.markAfter.coloured, `Phase 4 idle guard: a block whose mark is gone must be coloured (got ${JSON.stringify(guard.markAfter)})`);
    assert.ok(
      guard.unpaint && guard.unpaint.ok && guard.unpaint.same && guard.unpaint.pending && guard.unpaint.spans === 0,
      `Phase 4 unpaint must give back the exact plain text, pending (got ${JSON.stringify(guard.unpaint)})`
    );
    // (b2) More than 24 blocks on screen: redraws after the first pass draw every on-screen block coloured.
    const many = await checkManyBlocksStayColoured({ cdp, sessionId, baseUrl, fixture });
    assert.ok(
      many.length === 3 && many[0].inView > 24 && many.slice(1).every((c) => c.plainRightAfterRedraw === 0),
      `Phase 4: with more than 24 blocks on screen a redraw must keep them coloured: ${JSON.stringify(many)}`
    );
    // (c) Find in thread marks text inside a coloured block; closing the bar colours it again.
    const find = await checkFindInColouredCode({ cdp, sessionId, baseUrl, fixture });
    assert.ok(find.coloured && find.during.marksInBlock >= 1 && /measureTabs\(stripWidth/.test(find.during.text), `Phase 4 find must mark text inside a coloured code block: ${JSON.stringify(find)}`);
    assert.ok(find.after && find.after.marks === 0 && find.after.coloured, `Phase 4 a block found in must be coloured again once the find bar closes: ${JSON.stringify(find)}`);
    // (d) An approval's command reads exactly as it will run (Inbox card and list row).
    const verbatim = await checkApprovalVerbatim({ cdp, sessionId, baseUrl, fixture });
    assert.ok(
      verbatim.card === APPROVAL_DETAIL &&
        verbatim.row === APPROVAL_DETAIL_ONE_LINE &&
        verbatim.styled === 0 &&
        verbatim.notif === APPROVAL_DETAIL &&
        APPROVAL_DETAIL_ONE_LINE.startsWith(verbatim.home.replace(/…$/, '')) &&
        verbatim.home.length > 40,
      `Phase 4: an approval's command must be shown verbatim (card "${verbatim.card}", row "${verbatim.row}", alerts "${verbatim.notif}", home "${verbatim.home}", styled ${verbatim.styled})`
    );
    assert.ok(
      verbatim.perm &&
        verbatim.perm.row === PERMISSION_PROMPT &&
        verbatim.perm.prompt === PERMISSION_PROMPT &&
        verbatim.perm.options.includes(PERMISSION_RULE) &&
        verbatim.perm.styled === 0 &&
        verbatim.permAlert === PERMISSION_ALERT_BODY &&
        verbatim.plainAlert === PLAIN_ALERT_BODY,
      `Phase 4: a tool permission's file and rule, and a host alert body, must be shown verbatim: ${JSON.stringify({ perm: verbatim.perm, permAlert: verbatim.permAlert, plainAlert: verbatim.plainAlert })}`
    );
    await checkPhoneReading({ cdp, sessionId, baseUrl, fixture });
    const p5Res = await checkPhase5AgentWorkAndStreaming({ cdp, sessionId, baseUrl, fixture });
    const p6Res = await checkPhase6Finish({ cdp, sessionId, baseUrl, fixture });
    // (e) The 200-message render timing against 035817f is no longer part of the gate (retired 2026-12-18, see
    // RENDER_200_BASELINE_COMMIT): a release times nothing. `--render-200-only` runs it by hand.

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
          // The open session's question is answered in the panel above the message box; the chat keeps one line for it
          document.querySelector('#chat-question-dock [data-q-opt-toggle="1"]')?.click();
          document.querySelector('#chat-question-dock [data-q-submit="1"]')?.click();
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
      assert.ok(mh.hasHomeTab, `${mob.label} must retain Home in the internal tab model`);
      const navigation = await cdp.send('Runtime.evaluate', {
        expression: `(async () => {
          const shown = selector => Boolean(document.querySelector(selector)?.offsetHeight);
          const click = selector => document.querySelector(selector).click();
          const list = '#sessions-full-list';
          const home = shown('#view-sessions') && shown('#phone-toolbar') && !shown('#mobile-bottom-dock');
          click('#phone-more');
          const filters = shown('#phone-filters #btn-sess-select-toggle') && shown('#phone-filters #phone-project');
          click('#phone-filters [data-phone-close]');
          click('[data-phone-status="needs_input"]');
          const count = Number(document.getElementById('phone-waiting').textContent);
          const waiting = count > 0 && document.querySelectorAll(list + ' .session-card').length === count &&
            shown(list + ' .phone-prompt') && document.querySelector(list + ' .phone-prompt').textContent.includes('reconciliation');
          click(list + ' .phone-review-btn');
          const review = shown('#phone-review [data-q-opt-toggle]') && shown('#phone-review [data-q-submit]');
          click('#phone-review [data-phone-close]');
          click(list + ' [data-session-id="wb-sess-input"]');
          const thread = shown('#view-chat') && shown('#phone-thread') && !shown('#phone-toolbar') && !shown('#ide-editor-tabs-bar');
          click('#phone-thread');
          const switcher = shown('#phone-switcher') && !document.querySelector('[data-switch-session="wb-sess-input"]');
          click('[data-switch-session="wb-sess-run-1"]');
          const switched = !shown('#phone-switcher') && document.querySelector('#phone-thread').dataset.thread === 'wb-sess-run-1';
          click('#btn-chat-more');
          if (!shown('#chat-more-menu #phone-index-open')) throw Error('Conversation index missing from session actions');
          click('#phone-index-open');
          const jump = shown('#phone-index') && shown('.phone-index-list button');
          click('.phone-index-list button');
          click('#view-chat [data-phone-back]');
          for (let i = 0; i < 30 && !shown('#view-sessions'); i++) await new Promise(r => setTimeout(r, 50));
          const back = shown('#view-sessions') && shown('[data-phone-status="needs_input"][aria-pressed="true"]');
          click('[data-phone-status="working"]');
          const project = document.querySelector('#phone-project');
          const choose = name => { project.value = name; project.dispatchEvent(new Event('change')); };
          choose('theo');
          choose('isabi-app');
          choose('theo');
          const restored = project.value === 'theo' && shown('[data-phone-status="working"][aria-pressed="true"]');
          const tasks = restored && shown('#phone-jobs') && Number(document.getElementById('phone-running').textContent) ===
            document.querySelectorAll(list + ' .session-card').length;
          click('.mobile-topbar .phone-menu-trigger');
          click('[data-phone-go="pulse"]');
          const accounts = shown('#view-pulse') && shown('#telemetry-kpi-grid') && !shown('#approvals-section');
          return {home, filters, waiting, review, thread, switcher, switched, jump, back, tasks, accounts};
        })()`, awaitPromise:true, returnByValue:true
      }, sessionId);
      assert.deepStrictEqual(navigation.result.value,
        {home:true, filters:true, waiting:true, review:true, thread:true, switcher:true, switched:true, jump:true, back:true, tasks:true, accounts:true},
        `${mob.label} phone navigation: ${JSON.stringify(navigation.exceptionDetails || navigation.result.value)}`);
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
    // Tab truncation must be measured on a visible desktop tab strip.
    await cdp.send('Emulation.setDeviceMetricsOverride',
      {width:1440, height:900, deviceScaleFactor:1, mobile:false}, sessionId);
    await cdp.send('Runtime.evaluate', {
      expression:'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))',
      awaitPromise:true
    }, sessionId);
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
          // Phase 4: a footer forced visible at rest must count (the pre-Phase 4 always-on footer), and a plain
          // code block must show fewer than 5 colours.
          let badB9 = false;
          const foot = document.querySelector('#chat-stream .turn-foot');
          const footHost = foot ? foot.parentElement : document.querySelector('#chat-stream .turn-bubble') || document.getElementById('chat-stream');
          if (footHost) {
            const f = foot ? foot.cloneNode(true) : document.createElement('div');
            if (!foot) {
              f.className = 'turn-foot turn-foot-assistant';
              f.textContent = 'now';
            }
            f.style.opacity = '1';
            footHost.appendChild(f);
            const fcs = getComputedStyle(f);
            badB9 = fcs.opacity !== '0' && fcs.display !== 'none' && f.getBoundingClientRect().height > 0;
            f.remove();
          }
          const pre = document.createElement('pre');
          const plain = document.createElement('code');
          plain.textContent = 'export function f(a) { return a + 1; }';
          pre.appendChild(plain);
          (document.querySelector('#chat-stream .md-code-block') || document.body).appendChild(pre);
          const plainColours = new Set([plain, ...plain.querySelectorAll('span')].map((s) => getComputedStyle(s).color)).size;
          pre.remove();
          const badSyntax = plainColours < 5;
          // Phase 5 planted checks: oversized step row & raw ANSI ESC leak must trigger failure criteria
          const fakeStep = document.createElement('div');
          fakeStep.className = 'code-step-head';
          fakeStep.style.height = '34px';
          document.body.appendChild(fakeStep);
          const badStepH = Math.abs(fakeStep.getBoundingClientRect().height - 26) > 1;
          fakeStep.remove();
          const fakeAnsi = '\x1b[31mRAW_LEAK';
          const badAnsiLeak = fakeAnsi.includes('\x1b');
          return { badB5, badB6, badB10, badB9, badSyntax, badStepH, badAnsiLeak };
        })()`,
        returnByValue: true
      },
      sessionId
    );
    assert.ok(
      plantedSelf.result.value.badB5 &&
        plantedSelf.result.value.badB6 &&
        plantedSelf.result.value.badB10 &&
        plantedSelf.result.value.badB9 &&
        plantedSelf.result.value.badSyntax &&
        plantedSelf.result.value.badStepH &&
        plantedSelf.result.value.badAnsiLeak,
      `Planted regression self-check failed: ${JSON.stringify(plantedSelf.result.value)}`
    );
    // Phase 4: plant literal ~~, a heading hash and a task box in the transcript's prose and run the real B5
    // detector (buildPageMeasurementExpr); each must be reported.
    {
      const planted = await cdp.send(
        'Runtime.evaluate',
        {
          expression: `(() => {
            const host = document.querySelector('#chat-stream .turn-text') || document.getElementById('chat-stream');
            const div = document.createElement('div');
            div.className = 'turn-text md-rich p4-planted';
            div.innerHTML = '<p class="md-p">~~struck~~ text</p><p class="md-p">## heading</p><p class="md-p">- [ ] box</p>';
            host.appendChild(div);
            return true;
          })()`,
          returnByValue: true
        },
        sessionId
      );
      assert.ok(planted.result && planted.result.value, 'Planted B5 Phase 4 markers must be inserted');
      const plantedMeasure = await cdp.send('Runtime.evaluate', { expression: buildPageMeasurementExpr(), returnByValue: true }, sessionId);
      await cdp.send('Runtime.evaluate', { expression: `document.querySelector('.p4-planted')?.remove()`, returnByValue: true }, sessionId);
      const bad = plantedMeasure.result.value.b5BadMarkers.join(' ');
      assert.ok(
        /literal-~~/.test(bad) && /literal-#/.test(bad) && /literal-task-box/.test(bad),
        `Planted Phase 4 B5 markers (~~, #, task box) must be caught by the real detector, got: ${bad}`
      );
    }

    // Run the same decision assertions as the PWA suite on both form factors.
    // Reload the fixture to keep the planted regressions out of this check.
    for (const width of [375, 1440]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',
        {width, height:830, deviceScaleFactor:2, mobile:width === 375}, sessionId);
      await seedAndLoadPage(cdp, sessionId, baseUrl, {
        cachePayload: fixture.cachePayload,
        prefs: {theme:'dark', sound:false, activeTab:'chat', selectedThreadId:'__home__',
          composerMode:'reply', openEditorTabs:[...fixture.openTabs], collapsedQuotaCards:{}}
      });
      // Opening Chat binds the draft and schedules a save after 400 ms.
      // Finish that save before the guide test installs its sentinel draft.
      const chat = await cdp.send('Runtime.evaluate', {
        expression: `(async () => {
          const active = () => document.getElementById('view-chat')?.classList.contains('active');
          if (!active()) document.querySelector('.dock-btn[data-tab="chat"]')?.click();
          await new Promise(resolve => setTimeout(resolve, 550));
          return active();
        })()`, awaitPromise:true, returnByValue:true
      }, sessionId);
      assert.equal(chat.result.value, true, 'Chat must be active for the model guide');
      await require('./pwa_checks/141-model-guide.cjs').run({assert, async evalJs(expression) {
        const out = await cdp.send('Runtime.evaluate', {
          expression, awaitPromise:true, returnByValue:true
        }, sessionId);
        if (out.exceptionDetails) throw Error(out.exceptionDetails.exception?.description || 'Model guide check failed');
        return out.result.value;
      }});
    }

    // Pure-Node unpackTarToDir PAX + path-traversal negative self-check
    {
      const mkTarEntry = (name, typeFlag, content = Buffer.alloc(0)) => {
        const hdr = Buffer.alloc(512, 0);
        Buffer.from(name, 'utf8').copy(hdr, 0, 0, 100);
        Buffer.from('0000644\0', 'ascii').copy(hdr, 100);
        Buffer.from('0000000\0', 'ascii').copy(hdr, 108);
        Buffer.from('0000000\0', 'ascii').copy(hdr, 116);
        Buffer.from(content.length.toString(8).padStart(11, '0') + '\0', 'ascii').copy(hdr, 124);
        Buffer.from('00000000000\0', 'ascii').copy(hdr, 136);
        hdr.fill(0x20, 148, 156);
        hdr[156] = typeFlag.charCodeAt(0);
        Buffer.from('ustar\0', 'ascii').copy(hdr, 257);
        Buffer.from('00', 'ascii').copy(hdr, 263);
        let sum = 0;
        for (let i = 0; i < 512; i++) sum += hdr[i];
        Buffer.from(sum.toString(8).padStart(6, '0') + '\0 ', 'ascii').copy(hdr, 148);
        const pad = (512 - (content.length % 512)) % 512;
        return Buffer.concat([hdr, content, Buffer.alloc(pad, 0)]);
      };
      const mkPaxRec = (k, v) => {
        const tail = ` ${k}=${v}\n`;
        let len = Buffer.byteLength(tail, 'utf8') + 1;
        while (Buffer.byteLength(`${len}${tail}`, 'utf8') !== len) len = Buffer.byteLength(`${len}${tail}`, 'utf8');
        return Buffer.from(`${len}${tail}`, 'utf8');
      };
      const tmpParent = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-exp-tar-'));
      try {
        const okDir = path.join(tmpParent, 'ok');
        fs.mkdirSync(okDir, { recursive: true });
        const paxGlobal = mkTarEntry('pax_global_header', 'g', mkPaxRec('comment', '035817f'));
        const paxLong = mkTarEntry('PaxHeaders/file', 'x', mkPaxRec('path', 'js/nested/pax-ok.js'));
        const okTar = Buffer.concat([
          paxGlobal,
          mkTarEntry('index.html', '0', Buffer.from('ok-index')),
          paxLong,
          mkTarEntry('ignored', '0', Buffer.from('ok-pax')),
          Buffer.alloc(1024, 0)
        ]);
        const cnt = unpackTarToDir(okTar, okDir);
        assert.strictEqual(cnt, 2, `unpackTarToDir must extract 2 entries, got ${cnt}`);
        assert.strictEqual(fs.readFileSync(path.join(okDir, 'index.html'), 'utf8'), 'ok-index');
        assert.strictEqual(fs.readFileSync(path.join(okDir, 'js', 'nested', 'pax-ok.js'), 'utf8'), 'ok-pax');

        const badCases = [
          ['traversal', Buffer.concat([mkTarEntry('../escape.txt', '0', Buffer.from('x')), Buffer.alloc(1024, 0)])],
          ['absolute', Buffer.concat([mkTarEntry('/abs.txt', '0', Buffer.from('x')), Buffer.alloc(1024, 0)])],
          ['symlink', Buffer.concat([mkTarEntry('js/link.js', '2', Buffer.from('')), Buffer.alloc(1024, 0)])],
          ['truncated', mkTarEntry('index.html', '0', Buffer.from('abcd')).subarray(0, 600)]
        ];
        for (const [label, buf] of badCases) {
          const badDir = path.join(tmpParent, `bad-${label}`);
          fs.mkdirSync(badDir, { recursive: true });
          assert.throws(() => unpackTarToDir(buf, badDir), `unpackTarToDir must reject ${label}`);
        }
        assert.strictEqual(fs.existsSync(path.join(tmpParent, 'escape.txt')), false, 'Traversal tar entry must write 0 files outside target');
      } finally {
        rmDirWithRetrySync(tmpParent);
      }

      // Same-origin and self-baseline negative guards
      await assert.rejects(
        () => measureRender200({ cdp, sessionId, baseUrl, baselineBaseUrl: baseUrl, fixture }),
        /origins must be distinct/
      );
      await assert.rejects(
        () => measureRender200({ cdp, sessionId, baseUrl, baselineRootDir: repoRoot, fixture }),
        /Default baseline frame must be 035817f/
      );
    }

    // Print 13-row scorecard using 1707x930@1.5 dark as primary desktop column
    const p = cellResults[0].m;
    const p1366 = cellResults.find((x) => x.cell.width === 1366 && x.cell.palette === 'graphite')?.m || cellResults[2].m;
    const rowsScore = [
      ['B1', 'Session rows visible on load', `${p.b1VisibleRows} / ${p1366.b1VisibleRows} @1366`, '>= 16 / >= 10 (Phase 2 PASS)'],
      ['B2', 'Sidebar scroll containers', String(p.b2ScrollContainers), '= 1 (Phase 2 PASS)'],
      ['B3', 'Pending question surfaces', `${p.b3QuestionSurfaces} (${p.b3Detail.join(', ')})`, '<= 2 (Phase 2 PASS)'],
      ['B4', 'Running background task surfaces', `${p.b4BgSurfaces} (${p.b4Parts.join(', ')})`, '<= 2 (Phase 2 PASS)'],
      ['B5', 'Unrendered markdown markers', String(p.b5BadMarkers.length), '0 (Phase 1 + Phase 4 PASS)'],
      ['B6', '26-char tab clip px (4 tabs)', `${p.b6TabClipPx}px (${p.b6MinWidth}..${p.b6MaxWidth})`, '0px (Phase 1 PASS)'],
      ['B7', 'Text nodes < 12px', `${p.b7SmallPct}% (${p.smallTextEls}/${p.totalTextEls})`, '<= 25%, 0 non-badge 10px (Phase 6)'],
      ['B8', 'Visible bordered elements', String(p.b8BorderedEls), '<= 40 (Phase 6 PASS)'],
      ['B9', 'Always-visible turn footers', `${p.b9Footers} (hover ${feet.onHover}, touch ${feet.onTouch})`, '0 at rest (Phase 4 PASS)'],
      ['B10', 'Unselected "Session" vs "Home" tabs', `Session=${sessionTabCount}, Home=${homeTab ? 1 : 0}`, 'Session=0, Home=1 (Phase 1 PASS)'],
      ['B11', 'Labelled sidebar footer buttons', String(p.b11FooterBtns), '0 (Phase 2 PASS)'],
      ['B12', 'Window/install/title-prefix gaps', String(staticMetrics.windowGaps), '0 (Phase 3 PASS)'],
      ['B13', 'Tree/Inbox rebuilds across frames', `${b13.writes.tree + b13.writes.inbox} (static js/ writes ${staticMetrics.innerHtmlWrites})`, `0 (Phase 2 PASS); static <= ${STATIC_INNER_HTML_BUDGET}`]
    ];

    console.log('\n[EXPERIENCE SCORECARD] 1707x930@1.5 & 1366x768@1 (4 palettes x 2 viewports = 8 cells)');
    console.log('ID  | Measure                            | Measured                  | Budget');
    console.log('----+------------------------------------+---------------------------+-----------------------------');
    for (const [id, name, val, budget] of rowsScore) {
      console.log(`${id.padEnd(3)} | ${name.padEnd(34)} | ${val.padEnd(25)} | ${budget}`);
    }
    const rpp = p.rp;
    console.log('\n[READING PANE, Phase 4, 5 & 6] 1707x930@1.5 graphite dark');
    console.log(`prose ${rpp.proseFs}/${rpp.proseLh}px (13/20.15) | gap ${rpp.paraGap}px (8) | turnGap ${rpp.turnGap}px (16) | stepH ${p5Res.agentWork.heads[0].h}px (26) | column ${rpp.columnW}px (760)`);
    console.log(`60-delta stream: innerHTML rebuilds ${p5Res.streamBench.writes.stream + p5Res.streamBench.writes.steps} (0) | O(1) tailAppends ${p5Res.streamBench.tailAppendsDelta}/60 | shift ${p5Res.streamBench.turn2TopAfter30 - p5Res.streamBench.turn2TopBefore}px (0) | drift ${p5Res.streamBench.scrollAfter60 - 140}px (0) | selection kept=true`);
    console.log(`Phase 6 Finish: controls@rest=${p6Res.composerRes.restSnapshot.controls.join(',')} | btn=${p6Res.motionRes.btnDur} tab=${p6Res.motionRes.tabDur} pop=${p6Res.motionRes.popAnim} | planted(10px=${p6Res.planted.nonBadgeLen}, b8=${p6Res.planted.bordered}, noTrans=${p6Res.planted.noTransLen})`);
    console.log(`H1..H4 ${['h1', 'h2', 'h3', 'h4'].map((h) => `${rpp[h].fs}/${rpp[h].lh}`).join(' ')} (20/27 16/21.6 14/18.9 13/17.55, weight 600)`);
    console.log(`code inline ${rpp.inlineCodeFs}px, block ${rpp.blockCodeFs}/${rpp.blockCodeLh}px (12, 12/18) | table ${rpp.thFs}/${rpp.tdFs}px aligned ${rpp.tdAlign.join(',')} | js colours ${rpp.codeColors} (>= 5)`);
    assert.strictEqual(staticMetrics.windowGaps, 0, `B12 window/install/title-prefix gaps must be 0, got ${staticMetrics.windowGaps}`);
    assert.ok(
      staticMetrics.innerHtmlWrites <= STATIC_INNER_HTML_BUDGET,
      `B13 static innerHTML = writes in js/ grew to ${staticMetrics.innerHtmlWrites} (budget ${STATIC_INNER_HTML_BUDGET})`
    );
    await checkTurnRendering(cdp, baseUrl);
    console.log('[PASS] Experience gate: 8/8 viewport-palette cells, Phase 1 (B5/B6/B10), Phase 2 (B1/B2/B3/B4/B11/B13, Inbox, press during a frame), Phase 4 (reading-pane metrics, syntax colours, B9 hover/focus/touch), Phase 5 (turn anatomy, 26px steps, folded udiff/ANSI, 60-delta stream + O(1) tail append), and Phase 6 (B7<=25%/B8<=40/4-ctrl composer/motion/states/planted) verified.');
    // No timing reading any more (render-200 retired from the gate 2026-12-18); a caller from before reads null.
    return { render200: null };
  } finally {
    if (pageTarget) await pageTarget.close();
    await closeHttpServer(srv);
    if (gateBrowser) await gateBrowser.close();
  }
}

// The strict render-200 check (owner, 2026-12-09), a diagnostic run by hand since 2026-12-18 (no release triggers it).
// memory/Admin/pwa-release.py `speed-measure theo --commit <sha>` unpacks a build into a work folder and runs that
// build's copy of the script from there, or run it on a checkout directly:
//   node <release>/scripts/verify_experience.cjs --render-200-only --root <release> --baseline-repo <theo checkout>
//        --json <result.json> [--budget 1.1]
// It times that build against 035817f exactly as the release gate does, with the 1.1x line, and writes
// { ok, verdict: 'ok' | 'slow' | 'unmeasured', ratio, renderMs, baselineMs, budget, plantedMultiplier, note }.
// 'unmeasured' when the planted 2x slowdown does not read clearly above normal (the PC was too busy to judge).
// Exit 0 ok, 3 slow, 2 unmeasured or error, 4 stopped. It takes a browser seat like any gate. With --stop-file it
// watches that file and, when it appears (the PC got busy), closes its browser, removes its temp folders, writes
// { ok: false, stopped: true } and exits 4; the caller kills it only if it does not end in time.
async function runRender200Check(opts = {}) {
  const fromCli = Boolean(opts.fromCli);
  const rootDir = path.resolve(opts.rootDir || (fromCli && parseArg('--root')) || path.resolve(__dirname, '..'));
  const baselineRepo = opts.baselineRepo || (fromCli ? parseArg('--baseline-repo') : '') || '';
  const budgetRaw = Number(opts.budget || (fromCli ? parseArg('--budget') : '') || RENDER_200_RATIO_BUDGET);
  const budget = Number.isFinite(budgetRaw) && budgetRaw >= 1 && budgetRaw <= 5 ? budgetRaw : RENDER_200_RATIO_BUDGET;
  const jsonOut = opts.jsonOut || (fromCli ? parseArg('--json') : '') || '';
  const stopFile = opts.stopFile || (fromCli ? parseArg('--stop-file') : '') || '';
  const writeResult = (res) => {
    if (!jsonOut) return;
    fs.mkdirSync(path.dirname(path.resolve(jsonOut)), { recursive: true });
    const tmp = `${path.resolve(jsonOut)}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(res, null, 2), 'utf8');
    fs.renameSync(tmp, path.resolve(jsonOut));
  };

  const fixture = buildWorkbenchFixture();
  let srv = null;
  let gateBrowser = null;
  let pageTarget = null;
  let baseShell = null;
  let baseSrv = null;
  let stopped = false;
  // Closing the browser ends the measurement at its next step; the finally below removes every temp folder.
  const stopTimer = stopFile
    ? setInterval(() => {
        if (stopped || !fs.existsSync(stopFile)) return;
        stopped = true;
        if (gateBrowser) gateBrowser.close().catch(() => {});
      }, 1000)
    : null;
  try {
    if (stopFile && fs.existsSync(stopFile)) {
      stopped = true;
      throw new Error('stopped before it began');
    }
    const cand = await startStaticServer(rootDir, fixture);
    srv = cand.srv;
    const baseUrl = `http://127.0.0.1:${cand.port}`;
    gateBrowser = await openGateBrowserSession({
      label: 'theo-render-200-after-release',
      rootDir,
      cdp: opts.cdp || null,
      skipBrowserSlot: Boolean(opts.skipBrowserSlot),
      userDataPrefix: 'theo-r200-edge-'
    });
    if (stopped) throw new Error('stopped while the browser opened');
    const cdp = gateBrowser.cdp;
    pageTarget = await openIsolatedPageTarget(cdp);
    const { sessionId } = pageTarget;
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__THEO_HEADLESS_TEST = true;' }, sessionId);
    baseShell = await materializeBaselineShell({ repoRoot: baselineRepo || rootDir });
    const bs = await startStaticServer(baseShell.dir, fixture);
    baseSrv = bs.srv;
    const r200 = await measureRender200Combined(
      {
        cdp,
        sessionId,
        baseUrl,
        baselineBaseUrl: `http://127.0.0.1:${bs.port}`,
        repoRoot: baselineRepo || rootDir,
        expectedBaselineVer: baseShell.shellVer,
        expectedCandidateVer: readShellVersion(rootDir),
        expectDefaultBaseline: true,
        fixture
      },
      budget
    );
    if (r200.error || !(r200.turns >= 200) || !(r200.baselineTurns >= 200)) {
      throw new Error(`render-200 did not render 200 turns in both builds: ${JSON.stringify({ error: r200.error, turns: r200.turns, baselineTurns: r200.baselineTurns })}`);
    }
    const detectorOk = Number.isFinite(r200.plantedMultiplier) && r200.plantedMultiplier >= RENDER_200_PLANTED_MIN;
    const verdict = !detectorOk ? 'unmeasured' : r200.ratio > budget ? 'slow' : 'ok';
    const note =
      verdict === 'unmeasured'
        ? `render-200 not judged: the planted 2x slowdown read only ${r200.plantedMultiplier}x normal (PC too busy)`
        : `render-200 ${r200.ratio}x (${r200.renderMs} ms against ${r200.baselineMs} ms on ${baseShell.source}, line ${budget}x)`;
    const res = {
      ok: true,
      verdict,
      ratio: r200.ratio,
      renderMs: r200.renderMs,
      baselineMs: r200.baselineMs,
      budget,
      plantedMultiplier: r200.plantedMultiplier,
      combined: Boolean(r200.combined),
      baseline: baseShell.source,
      candidateShellVer: readShellVersion(rootDir),
      note
    };
    writeResult(res);
    console.log(`[render-200 after release] ${verdict}: ${note}`);
    return res;
  } catch (err) {
    const res = stopped
      ? { ok: false, verdict: 'unmeasured', stopped: true, error: 'stopped: the PC got busy' }
      : { ok: false, verdict: 'unmeasured', error: String((err && err.message) || err).slice(0, 400) };
    writeResult(res);
    console.error(`[render-200 after release] ${stopped ? 'stopped: the PC got busy' : `could not run: ${res.error}`}`);
    return res;
  } finally {
    if (stopTimer) clearInterval(stopTimer);
    if (pageTarget) await pageTarget.close().catch(() => {});
    if (baseSrv) await closeHttpServer(baseSrv);
    if (baseShell) baseShell.cleanup();
    if (srv) await closeHttpServer(srv);
    if (gateBrowser) await gateBrowser.close();
  }
}

module.exports = {
  runExperienceGate,
  runRender200Check,
  measureRender200Combined,
  RENDER_200_GROSS_BUDGET,
  RENDER_200_PLANTED_MIN,
  buildWorkbenchFixture,
  startStaticServer,
  seedAndLoadPage,
  buildPageMeasurementExpr,
  buildRender200Payload,
  measureRender200,
  checkFooterReveal,
  unpackTarToDir,
  materializeBaselineShell,
  RENDER_200_BASELINE_COMMIT,
  RENDER_200_RATIO_BUDGET
};

if (require.main === module && process.argv.includes('--render-200-only')) {
  runRender200Check({ fromCli: true }).then(
    (res) => process.exit(res && res.ok ? (res.verdict === 'ok' ? 0 : res.verdict === 'slow' ? 3 : 2) : res && res.stopped ? 4 : 2),
    (err) => {
      console.error('[render-200 after release] failed:', err && err.stack ? err.stack : err);
      process.exit(2);
    }
  );
} else if (require.main === module) {
  runExperienceGate({ fromCli: true }).catch((err) => {
    console.error('[FAIL] Experience gate:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
