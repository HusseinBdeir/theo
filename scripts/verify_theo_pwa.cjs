'use strict';

const assert = require('assert');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');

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

function findEdgeBinary() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find msedge.exe or chrome.exe for headless CDP verification');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/api/ping') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, service: 'theo-mock-local', authRequired: false }));
          return;
        }
        if (u.pathname === '/api/image-preview') {
          const reqPath = String(u.searchParams.get('path') || '').trim();
          const samplePngBuf = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
            'base64'
          );
          if (reqPath.includes('local_ok.png')) {
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            res.end(samplePngBuf);
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: false, error: 'Not on local bridge' }));
          return;
        }
        if (u.pathname === '/store' && req.method === 'POST') {
          let bodyRaw = '';
          req.on('data', (c) => { bodyRaw += c; });
          req.on('end', () => {
            let parsed = {};
            try { parsed = JSON.parse(bodyRaw || '{}'); } catch {}
            if (parsed.op === 'get_preview_thumb' && srv.mockPreviewThumbs && srv.mockPreviewThumbs[parsed.thumbId]) {
              const hit = srv.mockPreviewThumbs[parsed.thumbId];
              res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ ok: true, found: true, thumbId: parsed.thumbId, mime: hit.mime, dataB64: hit.dataB64 }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: true, found: false, docs: {} }));
          });
          return;
        }
        if (u.pathname === '/api/state' && srv.mockStatePayload) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, state: srv.mockStatePayload }));
          return;
        }
        if (u.pathname === '/api/file-preview') {
          const reqPath = String(u.searchParams.get('path') || '').trim();
          if (!reqPath || reqPath.includes('..') || /\.(env|dev\.vars|sqlite)/i.test(reqPath)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Blocked sensitive or outside-workspace path' }));
            return;
          }
          const isSlow = /slow\d*\.js/i.test(reqPath);
          const delayMs = isSlow ? 130 : 8;
          const lines = Array.from({ length: 30 }, (_, i) => `const line_${i + 1} = "${reqPath.replace(/"/g, '')}:${i + 1}";`);
          setTimeout(() => {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(
              JSON.stringify({
                ok: true,
                workspaceId: 'theo',
                workspaceName: 'theo',
                relPath: reqPath.replace(/^.*bhfirms[\\/]+theo[\\/]+/i, '').replace(/\\/g, '/'),
                lineCount: lines.length,
                truncated: false,
                content: lines.join('\n'),
                gitDiff: /nodiff/i.test(reqPath) ? '' : `@@ -10,2 +10,2 @@\n-const oldVal = false;\n+const newVal = true;`
              })
            );
          }, delayMs);
          return;
        }
        if (u.pathname === '/api/deliverable-preview') {
          const reqPath = String(u.searchParams.get('path') || '').trim();
          const page = Math.max(1, Number(u.searchParams.get('page') || 1));
          if (!reqPath || reqPath.includes('..') || /\.(env|dev\.vars|sqlite)/i.test(reqPath) || reqPath.includes('bank-kyc-ali-bdeir')) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'Blocked sensitive deliverable path' }));
            return;
          }
          if (reqPath.includes('deck_err') && page === 2) {
            res.writeHead(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ ok: false, error: 'Page 2 failed to rasterize' }));
            return;
          }
          const isHtml = /\.(html?|xhtml)$/i.test(reqPath);
          const isPptx = /\.(pptx|ppsx|pptm)$/i.test(reqPath);
          const isDocx = /\.(docx|doc)$/i.test(reqPath);
          const isMd = /\.(md|markdown|mdx)$/i.test(reqPath);
          const isSvg = /\.svg$/i.test(reqPath);
          const isRasterImg = /\.(png|jpe?g|gif|webp|bmp|ico|avif)$/i.test(reqPath);
          const isCsv = /\.(csv|tsv)$/i.test(reqPath);
          const isPdf = /\.pdf$/i.test(reqPath);
          const samplePngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
          const sampleSvgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#10b981"/></svg>', 'utf8').toString('base64');
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          if (isHtml) {
            res.end(JSON.stringify({
              ok: true,
              kind: 'html',
              file: path.basename(reqPath),
              relPath: reqPath,
              size: 1200,
              sourceHtml: '<!doctype html><html><body><h1>Demo Prototype</h1></body></html>',
              sandboxedHtml: '<!doctype html><html><body><h1 id="proto-h1">Demo Prototype</h1></body></html>'
            }));
          } else if (isDocx) {
            res.end(JSON.stringify({
              ok: true,
              kind: 'docx',
              sourceKind: 'ooxml-doc',
              file: path.basename(reqPath),
              relPath: reqPath,
              size: 2048,
              blocks: [
                { type: 'heading', level: 1, text: 'Executive Word Brief' },
                { type: 'p', text: 'Zero raw binary in Inspector preview.' },
                { type: 'table', rows: [['Metric', 'Value'], ['EBITDA', '14.2%']] }
              ]
            }));
          } else if (isMd) {
            res.end(JSON.stringify({
              ok: true,
              kind: 'markdown',
              file: path.basename(reqPath),
              relPath: reqPath,
              size: 512,
              frontmatter: [{ key: 'title', val: 'Architecture Brief' }],
              sourceHtml: '---\ntitle: Architecture Brief\n---\n# Clean Markdown Preview\n\nRendered in Inspector **Preview** mode.',
              renderedHtml: '<h1>Clean Markdown Preview</h1><p>Rendered in Inspector <strong>Preview</strong> mode.</p>'
            }));
          } else if (isSvg || isRasterImg) {
            res.end(JSON.stringify({
              ok: true,
              kind: 'image',
              isSvg,
              file: path.basename(reqPath),
              relPath: reqPath,
              size: 256,
              imageDataUri: isSvg ? `data:image/svg+xml;base64,${sampleSvgB64}` : `data:image/png;base64,${samplePngB64}`,
              sourceHtml: isSvg ? '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>' : undefined
            }));
          } else if (isCsv) {
            res.end(JSON.stringify({
              ok: true,
              kind: 'spreadsheet',
              isCsvTsv: true,
              file: path.basename(reqPath),
              relPath: reqPath,
              size: 256,
              sourceHtml: 'Entity,Revenue\nWTC,125000\n',
              sheets: [{ name: 'CSV', rowCount: 2, colCount: 2, totalRowsInSheet: 2, grid: [[{ t: 'Entity' }, { t: 'Revenue' }], [{ t: 'WTC' }, { t: '125000', a: 'right' }]] }]
            }));
          } else {
            res.end(JSON.stringify({
              ok: true,
              kind: isPptx ? 'pptx' : isPdf ? 'pdf' : 'pdf',
              sourceKind: isPptx ? 'sibling-pdf' : 'pdf',
              file: path.basename(reqPath),
              relPath: reqPath,
              size: 4096,
              pageCount: 3,
              page,
              width: 1920,
              height: 1080,
              pageMime: 'image/png',
              pageImageBase64: samplePngB64
            }));
          }
          return;
        }
        if (u.pathname === '/api/deliverable-raw') {
          res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' });
          res.end('%PDF-1.4\n%%EOF\n');
          return;
        }
        if (u.pathname === '/api/open-deliverable-app') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ ok: true, mode: 'dryRun', file: 'TransRep_Demo.pptx' }));
          return;
        }
        if (u.pathname === '/api/studio-capabilities') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(
            JSON.stringify({
              ok: true,
              workspace: {
                id: 'theo',
                name: 'THEO Remote PWA',
                branch: 'main',
                dirtyCount: 2,
                modifiedFiles: [
                  { status: 'M', path: 'js/app.js' },
                  { status: 'M', path: 'css/theo.css' }
                ],
                recentCommits: [
                  { hash: '15493cd', subject: 'Ship v60 Studio Lenses', relativeTime: '2m ago', author: 'THEO' }
                ]
              },
              checks: [
                { id: 'git:status', label: 'Git Status & Branch', category: 'git', commandPreview: 'git status --short --branch' },
                { id: 'syntax:js/app.js', label: 'Syntax Check · js/app.js', category: 'lint', commandPreview: 'node --check js/app.js' }
              ],
              skills: [
                { id: 'red-team-gate', name: 'red-team-gate', description: 'Dynamic Pre-Handoff 7-Axis Red-Team Auditor', scope: 'user' },
                { id: 'generative_ui', name: 'generative_ui', description: 'Interactive HTML widgets & data visualizations', scope: 'builtin' }
              ],
              ports: [
                { port: 4318, label: 'THEO Workstation Bridge', url: 'http://127.0.0.1:4318/' }
              ]
            })
          );
          return;
        }
        if (u.pathname === '/api/studio-check' && req.method === 'POST') {
          let bodyRaw = '';
          req.on('data', (c) => {
            bodyRaw += c;
          });
          req.on('end', () => {
            let parsed = {};
            try {
              parsed = JSON.parse(bodyRaw || '{}');
            } catch {}
            const chkId = String(parsed.checkId || '');
            const allowed = ['git:status', 'syntax:js/app.js', 'syntax:js-all'];
            if (!allowed.includes(chkId)) {
              res.writeHead(403, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, status: 403, error: 'Check ID is not in workspace allowlist' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(
              JSON.stringify({
                ok: true,
                passed: true,
                exitCode: 0,
                checkId: chkId,
                durationMs: 14,
                output: 'js/app.js:12:4: Verified syntax & diagnostic jump anchor',
                diagnostics: [
                  {
                    file: 'app.js',
                    relPath: 'js/app.js',
                    line: 12,
                    col: 4,
                    severity: 'warning',
                    message: 'Diagnostic anchor at line 12'
                  }
                ]
              })
            );
          });
          return;
        }
        if (u.pathname === '/api/search-sessions' && typeof srv.mockSearchHandler === 'function') {
          const out = srv.mockSearchHandler(u.searchParams);
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(out));
          return;
        }
        if (u.pathname === '/api/thread' && typeof srv.mockThreadHandler === 'function') {
          const thr = srv.mockThreadHandler(u.searchParams);
          res.writeHead(thr ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(thr ? { ok: true, thread: thr } : { ok: false, error: 'Thread not found' }));
          return;
        }
        let rel = decodeURIComponent(u.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const filePath = path.resolve(rootDir, '.' + rel);
        if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        fs.createReadStream(filePath).pipe(res);
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
    srv.on('error', reject);
  });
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
    this.events = [];
    this.onEvent = null;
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
      } else if (msg.method) {
        this.events.push(msg);
        if (this.onEvent) this.onEvent(msg);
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

function buildSeedCachePayload() {
  const now = Date.now();
  return {
    updatedAt: now,
    state: {
      generatedAt: now,
      device: { id: 'theo-laptop', name: 'THEO Laptop <svg onload="window.__XSS=9">', role: 'secondary' },
      connection: {
        hostname: 'THEO-LAPTOP',
        lanUrl: 'javascript:window.__XSS=8',
        pwaUrl: 'https://husseinbdeir.github.io/theo/'
      },
      devices: [
        { id: 'main-workstation', name: 'Main Workstation', online: true, sessionCount: 2, lastSeen: now },
        { id: 'theo-laptop', name: 'THEO Laptop', online: true, local: true, sessionCount: 2, lastSeen: now }
      ],
      accountOrder: ['antigravity:owner-agy@example.com', 'claude:hussein@bhfirms.com'],
      providers: {
        antigravity: {
          signedIn: true,
          accounts: [
            {
              id: 'antigravity:owner-agy@example.com',
              email: 'owner-agy@example.com',
              label: 'Primary',
              plan: 'Ultra (20x)',
              active: true,
              usage: {
                limits: [
                  { label: 'Session (5hr)', pct: 2, usedPercent: 2, reset: now + 3600000 },
                  { label: 'Weekly (7 day)', pct: 88, usedPercent: 88, reset: now + 129600000 },
                  { label: 'Claude & GPT (5hr)', pct: 91, usedPercent: 91, reset: now + 18000000 },
                  { label: 'Claude & GPT (7 day)', pct: 14, usedPercent: 14, expired: true, reset: 0, resetText: 'Window idle' }
                ]
              }
            }
          ]
        },
        claude: {
          signedIn: true,
          accounts: [
            {
              id: 'claude:hussein@bhfirms.com',
              email: 'hussein@bhfirms.com',
              label: 'Work',
              plan: 'Max 20x',
              active: true,
              usage: {
                limits: [
                  { label: 'Session (5hr)', usedPercent: 22, reset: now + 7200000 },
                  { label: 'Weekly (7 day)', usedPercent: 41, reset: now + 172800000 },
                  { label: 'Fable limit', usedPercent: 18, reset: now + 172800000 }
                ]
              }
            }
          ]
        }
      },
      summary: {
        today: { tokens: 420000, sessions: 4 },
        week: { tokens: 2850000, sessions: 19 },
        month: { tokens: 11400000, sessions: 74 }
      },
      groups: [{ id: 'grp-core', name: 'Priority Threads', collapsed: false }],
      approvals: [
        {
          id: 'app-1',
          approvalId: 'app-1',
          sessionId: 'sess-alpha',
          provider: 'antigravity',
          deviceId: 'main-workstation',
          deviceName: 'Main Workstation',
          title: 'Confirm deployment option',
          questions: [
            {
              question: 'Which mode should we use?',
              options: ['(Recommended) Hybrid Smart Routing', 'IDE Only']
            }
          ]
        }
      ],
      rows: [
        {
          id: 'sess-alpha',
          title: 'ISABI Command Center Audit & Multi-Host Mesh',
          provider: 'antigravity',
          model: 'Gemini 4 Argon (High)',
          cwd: 'C:\\Users\\HusseinBdeir\\bhfirms\\isabi-app',
          folder: 'isabi-app',
          branch: 'main',
          status: 'working',
          statusLabel: 'Running now',
          dot: 'running',
          open: true,
          group: 'grp-core',
          at: now - 60000,
          contextTokens: 84000,
          contextLimit: 256000,
          contextBreakdown: [
            { label: 'System & Rules', tokens: 28000, color: '#C0892F' },
            { label: 'Hostile CSS Color', tokens: 56000, color: 'red;background-image:url(javascript:1)' }
          ],
          backgroundTasks: [
            {
              id: 'task-101',
              kind: 'task',
              state: 'running',
              summary: 'Headless verification matrix',
              startedAt: now - 25000,
              outputPreview: '[PASS] 14/14 viewports verified'
            }
          ]
        },
        {
          id: 'sess-beta',
          title: 'THEO Studio Security Hardening & Edge Relay v2',
          provider: 'claude',
          model: 'Fable 5.1',
          cwd: 'C:\\Users\\hbdei\\bhfirms\\theo',
          folder: 'theo',
          branch: 'main',
          status: 'completed',
          statusLabel: 'Completed',
          dot: 'idle',
          open: true,
          at: now - 7200000,
          contextTokens: 112000,
          contextLimit: 1000000
        }
      ],
      workspaces: [
        {
          id: 'theo',
          name: 'theo',
          path: 'C:\\Users\\hbdei\\bhfirms\\theo',
          branch: 'main',
          dirtyCount: 0,
          ahead: 0,
          behind: 0,
          deviceId: 'theo-laptop',
          deviceName: 'THEO Laptop'
        },
        {
          id: 'isabi-app',
          name: 'isabi-app',
          path: 'C:\\Users\\HusseinBdeir\\bhfirms\\isabi-app',
          branch: 'main',
          dirtyCount: 1,
          ahead: 0,
          behind: 0,
          deviceId: 'main-workstation',
          deviceName: 'Main Workstation'
        }
      ]
    },
    threads: {
      'sess-alpha': {
        id: 'sess-alpha',
        provider: 'antigravity',
        title: 'ISABI Command Center Audit & Multi-Host Mesh',
        messages: [
          {
            id: 'm1',
            role: 'user',
            createdAt: new Date(now - 120000).toISOString(),
            text: 'Run full security and layout audit.'
          },
          {
            id: 'm2',
            role: 'assistant',
            createdAt: new Date(now - 60000).toISOString(),
            text: [
              'Audit summary with hostile markdown links:',
              '- [JS Link](javascript:window.__XSS=1)',
              '- [Quote Breakout](https://example.com/`"onclick="window.__XSS=2)',
              '- Raw HTML tag: <img src="x" onerror="window.__XSS=3">',
              '- Safe link: [THEO Live](https://husseinbdeir.github.io/theo/)'
            ].join('\n'),
            toolCalls: [
              {
                name: 'read_file',
                badge: 'Viewed',
                file: 'ISABICommand.md#L1-119',
                summary: 'Read ISABICommand.md lines 1-119'
              },
              {
                name: 'edit_file',
                badge: 'Edited',
                file: 'js/app.js',
                added: 42,
                removed: 11,
                diff: '+ const safe = true;\n- const unsafe = false;'
              }
            ]
          }
        ]
      }
    },
    workspacesDetail: {
      theo: {
        id: 'theo',
        name: 'theo',
        path: 'C:\\Users\\hbdei\\bhfirms\\theo',
        branch: 'main',
        statusFiles: [],
        recentCommits: [{ hash: '1234567', subject: 'Ship v56 multi-device studio hardening', relTime: '1m ago' }]
      }
    }
  };
}

async function main() {
  // Static Lockstep Cache-Version & Module Parity Check (PWA.md §3.1 / Phase 5):
  // index.html (?v=N), sw.js (CACHE_NAME + CORE_SHELL ?v=N), manifest.json (?v=N), js/*.js on disk, and js/app.js (register('sw.js?v=N')) MUST match.
  const indexSrc = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const swSrc = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
  const manifestSrc = fs.readFileSync(path.join(REPO_ROOT, 'manifest.json'), 'utf8');
  const jsDir = path.join(REPO_ROOT, 'js');
  const allJsFiles = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort();
  const jsByFile = Object.fromEntries(allJsFiles.map((f) => [f, fs.readFileSync(path.join(jsDir, f), 'utf8')]));
  const appJsSrc = jsByFile['app.js'] || '';
  const transportJsSrc = jsByFile['transport.js'] || '';
  const inspectorJsSrc = jsByFile['inspector.js'] || '';
  const chatJsSrc = jsByFile['chat.js'] || '';
  const allJsCombinedSrc = allJsFiles.map((f) => jsByFile[f]).join('\n');

  const swCacheMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]theo-remote-v(\d+)['"]/);
  assert.ok(swCacheMatch, 'sw.js must define CACHE_NAME = theo-remote-vN');
  const expectedVer = swCacheMatch[1];
  for (const reqMod of ['endpoints.js', 'models.js', 'transport.js', 'sidebar.js', 'inspector.js', 'chat.js', 'views.js', 'app.js']) {
    assert.ok(allJsFiles.includes(reqMod), `Missing expected module js/${reqMod}`);
  }
  const checksList = [
    ['index.html css', indexSrc, /css\/theo\.css\?v=(\d+)/g],
    ['index.html manifest', indexSrc, /manifest\.json\?v=(\d+)/g],
    ['index.html icon.svg', indexSrc, /icon\.svg\?v=(\d+)/g],
    ['sw.js shell assets', swSrc, /\?v=(\d+)/g],
    ['manifest.json icons', manifestSrc, /\?v=(\d+)/g],
    ['js/app.js registerServiceWorker', appJsSrc, /serviceWorker\s*\.register\(\s*['"]sw\.js\?v=(\d+)['"]/g]
  ];
  for (const modFile of allJsFiles) {
    const escaped = modFile.replace('.', '\\.');
    checksList.push([`index.html ${modFile}`, indexSrc, new RegExp(`js\\/${escaped}\\?v=(\\d+)`, 'g')]);
    checksList.push([`sw.js ${modFile}`, swSrc, new RegExp(`\\.\\/js\\/${escaped}\\?v=(\\d+)`, 'g')]);
  }
  for (const [label, src, regex] of checksList) {
    const matches = [...src.matchAll(regex)];
    assert.ok(matches.length > 0, `${label} must include ?v=${expectedVer}`);
    for (const m of matches) {
      assert.strictEqual(m[1], expectedVer, `Lockstep ?v= mismatch in ${label}: found v=${m[1]}, expected v=${expectedVer}`);
    }
  }
  console.log(`[PASS] Lockstep SW/Shell version & ${allJsFiles.length}-module parity verified (v${expectedVer})`);

  // Static Equal-Hosts Check (v65): the app knows no PC by name or folder. A session belongs to the host that
  // published it (the `deviceId` stamped on the row), and every direct command carries its command id so that a
  // host can recognise the queued copy of a command it has already run.
  {
    for (const banned of [/users[\\/]+husseinbdeir/i, /users[\\/]+hbdei\b/i, /main-workstation/i, /theo-laptop/i, /Main Workstation/, /Hussein-Laptop/i]) {
      assert.strictEqual(banned.test(allJsCombinedSrc), false, `js/*.js must not contain ${banned} (no PC is special)`);
    }
    const directPayloads = transportJsSrc.match(/\.\.\.cmd,\s*(?:attachments: \w+,\s*)?cmdId: cmd\.id,\s*id: cmd\.newSession \? '' : (?:S\.)?targetThreadId,/g) || [];
    assert.strictEqual(directPayloads.length, 3, 'local WS, edge WS and local HTTP command payloads must each carry cmdId');
    console.log('[PASS] Static: no PC named in the app, and all 3 direct command paths carry the command id');
  }

  // Static Edge-Store Derivation Check (v64): the store key is derived in-page by a hand-written synchronous SHA-256.
  // It must agree with Node's crypto on every block-boundary length, and refreshCloudConfig must prefer the derived
  // Edge store over any stored legacy relay URL or key whenever the device holds an edge access key.
  {
    const nodeCrypto = require('crypto');
    const vm = require('vm');
    const pick = (name, endToken) => {
      const start = transportJsSrc.indexOf(`  function ${name}(`);
      assert.ok(start >= 0, `js/transport.js must define ${name}`);
      const end = transportJsSrc.indexOf(endToken, start);
      assert.ok(end > start, `could not find the end of ${name}`);
      return transportJsSrc.slice(start, end + endToken.length);
    };
    const src = [
      pick('sha256HexSync', '\n  }\n'),
      'let edgeStoreKeySrc = ""; let edgeStoreKeyHex = "";',
      pick('getEdgeStoreKeyHex', '\n  }\n'),
      pick('getEdgeStoreUrl', '\n  }\n'),
      'const cloudCfg = { url: "", key: "", edgeAccessKey: "", port: 4318 };',
      pick('refreshCloudConfig', '\n  }\n'),
      'this.api = { sha256HexSync, refreshCloudConfig };'
    ].join('\n');
    const prefsBox = {};
    const sandbox = {
      TextEncoder,
      Uint8Array,
      Uint32Array,
      DataView,
      Math,
      String,
      Number,
      atob: (s) => Buffer.from(s, 'base64').toString('binary'),
      prefs: prefsBox,
      window: { THEO_CLOUD_CFG: { u: '', k: '', port: 4318, edgeRelayUrl: 'https://theo-edge-relay.husseinbdeir.workers.dev/ws' } },
      deriveEdgeAuthTokenHex: async () => ''
    };
    sandbox.S = sandbox;
    vm.runInNewContext(src, sandbox, { filename: 'app-edge-store-extract.js' });
    const ref = (s) => nodeCrypto.createHash('sha256').update(s, 'utf8').digest('hex');
    for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(119), 'a'.repeat(120), '😀 ملاحظة résumé']) {
      assert.strictEqual(sandbox.api.sha256HexSync(s), ref(s), `sha256HexSync must match Node crypto for a ${s.length}-char input`);
    }
    const edgeKey = 'e'.repeat(64);
    Object.assign(prefsBox, {
      edgeAccessKey: edgeKey,
      cloudUrl: 'https://legacy.example.invalid/relay',
      cloudKey: 'legacy-key'
    });
    let cfgOut = sandbox.api.refreshCloudConfig();
    assert.strictEqual(cfgOut.url, 'https://theo-edge-relay.husseinbdeir.workers.dev/store', 'an edge-paired device must use the Edge store URL');
    assert.strictEqual(cfgOut.key, ref(`theo-edge-v1:${edgeKey}`), 'the store key must be SHA-256("theo-edge-v1:" + edgeAccessKey)');
    prefsBox.edgeRelayUrl = 'wss://custom-relay.example.workers.dev/ws';
    assert.strictEqual(sandbox.api.refreshCloudConfig().url, 'https://custom-relay.example.workers.dev/store', 'the store follows a custom edge relay URL');
    prefsBox.edgeRelayUrl = 'ws://evil.example/ws';
    cfgOut = sandbox.api.refreshCloudConfig();
    assert.strictEqual(cfgOut.url, 'https://legacy.example.invalid/relay', 'a non-TLS remote edge URL must never receive the derived store key');
    assert.strictEqual(cfgOut.key, 'legacy-key');
    delete prefsBox.edgeRelayUrl;
    prefsBox.edgeAccessKey = '';
    cfgOut = sandbox.api.refreshCloudConfig();
    assert.strictEqual(cfgOut.url, 'https://legacy.example.invalid/relay', 'a device without an edge key keeps its stored relay');
    console.log('[PASS] Static: sync SHA-256 matches Node crypto and edge-paired devices derive the Edge store URL and key');
  }

  // Static/VM deliverable checks: multi-device bridge isolation, WS chunk continuation & :line parsing
  {
    const vm = require('vm');
    const appText = inspectorJsSrc;
    const fnStart = appText.indexOf('function revokeActiveDeliverableBlobs()');
    const fnEnd = appText.indexOf('function getThreadOpenDetailsMap(');
    const fnStart2 = appText.indexOf('function parsePreviewTargetClient(');
    const fnEnd2 = appText.indexOf('function collectSessionTouchedFiles(');
    const fnStart3 = appText.indexOf('async function reassembleChunkedDeliverable(');
    const fnEnd3 = appText.indexOf('async function openActiveDeliverableInApp(');
    assert.ok(fnStart > 0 && fnEnd > fnStart && fnStart2 > 0 && fnEnd2 > fnStart2 && fnStart3 > 0 && fnEnd3 > fnStart3);
    const dlvSlice = [
      appText.slice(fnStart, fnEnd),
      appText.slice(fnStart2, fnEnd2),
      appText.slice(fnStart3, fnEnd3),
      'this.__dlvApi = { revokeActiveDeliverableBlobs, fetchDeliverableFromVaultR2, parsePreviewTargetClient, reassembleChunkedDeliverable, fetchDeliverablePreview, blobMap, deliverablePreviewCache, deliverablePageCache, activeDeliverableBlobUrls };'
    ].join('\n');
    const httpCalls = [];
    const wsCalls = [];
    const revoked = [];
    const blobMap = new Map();
    const vmBox = {
      URL: {
        createObjectURL: (b) => { const u = `blob:mock-${blobMap.size + 1}`; blobMap.set(u, b); return u; },
        revokeObjectURL: (u) => { revoked.push(u); blobMap.delete(u); }
      },
      Blob: function MockBlob(parts, opts) { this.parts = parts; this.type = opts?.type || ''; },
      Uint8Array,
      TextDecoder,
      TextEncoder,
      atob: (s) => Buffer.from(s, 'base64').toString('binary'),
      btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
      window: { THEO_CLOUD_CFG: { memoryVaultUrl: 'https://memory.example.workers.dev' }, __THEO_ALLOW_PROBE_MOCK_FETCH: true },
      document: { currentScript: null },
      $: () => null,
      connMode: 'local',
      localBridgeBase: 'http://127.0.0.1:4318',
      localWsDevice: { id: 'dev-local' },
      localWsAuthed: false,
      localWs: null,
      edgeWsAuthed: true,
      edgeWs: { readyState: 1 },
      prefs: { activeTab: 'chat', inspectorOpen: true, selectedThreadId: 's-rem', customBridgeUrl: '' },
      appState: { rows: [{ id: 's-rem', deviceId: 'dev-remote-mac', folder: 'ws1' }] },
      threadsCache: {},
      cloudCfg: { edgeAccessKey: 'k'.repeat(64) },
      refreshCloudConfig: () => ({ edgeAccessKey: 'k'.repeat(64) }),
      getEdgeStoreKeyHex: () => 'deadbeef',
      isHeadlessBrowser: false,
      inspectorFetchSeq: 0,
      activeInspectorFileTarget: 'deck.pdf',
      deliverablePreviewCache: new Map(),
      deliverablePageCache: new Map(),
      deliverableInFlightKeys: new Set(),
      activeDeliverableBlobUrls: new Set(),
      isNewSessionMode: () => false,
      resolveStudioWorkspaceId: (ws) => String(ws || 'memory'),
      resolveSessionWorkspaceContext: (row) => ({
        wsId: String(row?.folder || 'memory'),
        rpcWsId: String(row?.folder || 'memory'),
        matchedWs: null
      }),
      coalesceThreadMessages: () => [],
      renderSplitInspector: () => {},
      authFetchLocal: async (u) => { httpCalls.push(u); return { ok: true, json: async () => ({ ok: true }) }; },
      sendWsRpc: async (_ws, body) => {
        wsCalls.push(body);
        if (body.cmd?.type === 'getDeliverableChunk') {
          return { ok: true, chunkBase64: Buffer.from('</body></html>').toString('base64'), nextOffset: 24, done: true };
        }
        return { ok: true, kind: 'pdf', file: 'deck.pdf', pageCount: 1, page: 1, pageImageBase64: 'AA==' };
      },
      fetch: async (u) => {
        const urlStr = String(u);
        if (urlStr.includes('/api/file/raw?')) {
          if (urlStr.includes('memory.example.workers.dev') && urlStr.includes('TransRep_AI_Assistant_Showcase_2026-12-03.html')) {
            return {
              ok: true,
              headers: { get: () => '' },
              arrayBuffer: async () => new TextEncoder().encode('<!doctype html><html><body>Showcase Deck</body></html>').buffer
            };
          }
          return {
            ok: true,
            headers: { get: () => '' },
            arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4\n%%EOF\n').buffer
          };
        }
        return { ok: false };
      },
      blobMap
    };
    vmBox.S = vmBox;
    vm.runInNewContext(dlvSlice, vmBox, { filename: 'app-deliverable-extract.js' });
    const api = vmBox.__dlvApi;

    assert.strictEqual(api.parsePreviewTargetClient('TransRep_Deck.pdf:2').filePath, 'TransRep_Deck.pdf');
    assert.strictEqual(api.parsePreviewTargetClient('AEG/proto.html:42').filePath, 'AEG/proto.html');
    assert.strictEqual(api.parsePreviewTargetClient('AEG/proto.html:10-20').startLine, 10);

    // Multi-device isolation: remote session with connMode==='local' must dispatch over Edge WS, never localBridgeBase HTTP
    await api.fetchDeliverablePreview('remote_deck.pdf', { id: 's-rem', deviceId: 'dev-remote-mac', folder: 'ws1' }, { page: 1 });
    assert.strictEqual(httpCalls.length, 0, 'Remote-device deliverable must NEVER query localBridgeBase HTTP');
    assert.strictEqual(wsCalls.some((c) => c.targetDeviceId === 'dev-remote-mac' && c.cmd?.type === 'getDeliverablePreview'), true);

    // Chunk reassembly must NOT abort when effectiveLocalBase is truthy
    const merged = await api.reassembleChunkedDeliverable(
      { ok: true, kind: 'html', chunkBase64: Buffer.from('<html><body>').toString('base64'), nextOffset: 12, totalBytes: 26 },
      'big.html',
      's-rem',
      'ws1',
      'http://127.0.0.1:4318',
      true,
      'dev-remote-mac'
    );
    assert.strictEqual(merged.sandboxedHtml, '<html><body></body></html>', 'Chunk reassembly must finish even with localBridgeBase set');

    // Vault R2 + revokeActiveDeliverableBlobs clears stale blobUrl on teardown
    const vaultRes = await api.fetchDeliverableFromVaultR2('AEG-boxMind/deck.pptx', 'pptx', { folder: 'memory' });
    assert.strictEqual(vaultRes.sourceKind, 'vault-r2-pdf');
    assert.strictEqual(vaultRes.downloadFile, 'deck.pdf');
    assert.ok(vaultRes.blobUrl.startsWith('blob:mock-'));
    api.deliverablePageCache.set('k::p1', vaultRes);
    api.revokeActiveDeliverableBlobs();
    assert.strictEqual(revoked.length, 1);
    assert.strictEqual(vaultRes.blobUrl, '', 'revokeActiveDeliverableBlobs must clear cached blobUrl to prevent dead iframe');

    // Vault R2 fallback resolves bhfirms/memory/... relative HTML paths even from another workspace, while blocking private/
    const memHtmlVaultRes = await api.fetchDeliverableFromVaultR2(
      'bhfirms/memory/AEG-boxMind/presentation/TransRep_AI_Assistant_Showcase_2026-12-03.html',
      'html',
      { folder: 'theo' }
    );
    assert.ok(memHtmlVaultRes && memHtmlVaultRes.ok, 'Vault R2 fallback must resolve bhfirms/memory/... relative HTML path');
    assert.strictEqual(memHtmlVaultRes.kind, 'html');
    assert.ok(String(memHtmlVaultRes.sandboxedHtml || '').includes('Showcase Deck'));
    const memPrivVaultRes = await api.fetchDeliverableFromVaultR2('bhfirms/memory/private/secret.html', 'html', { folder: 'theo' });
    assert.strictEqual(memPrivVaultRes, null, 'Vault R2 fallback must reject bhfirms/memory/private/*');

    // Static check: relative markdown file links like [deck.html](bhfirms/memory/.../deck.html) produce clickable chips + negative guards
    const chatChipStart = chatJsSrc.indexOf('  function renderFileChipHtml(');
    const chatChipEnd = chatJsSrc.indexOf('\n  function closeInlineImageLightbox(');
    assert.ok(chatChipStart > 0 && chatChipEnd > chatChipStart, 'renderFileChipHtml/formatTurnMarkdown slice must locate inside js/chat.js');
    const chatChipSlice = chatJsSrc.slice(chatChipStart, chatChipEnd) + '\nthis.__fmtApi = { formatTurnMarkdown };';
    const chatVm = {
      S: {
        esc: (s) =>
          String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;')
      }
    };
    vm.runInNewContext(chatChipSlice, chatVm, { filename: 'chat-format-extract.js' });
    const relMdOut = chatVm.__fmtApi.formatTurnMarkdown(
      'Open [TransRep_AI_Assistant_Showcase_2026-12-03.html](bhfirms/memory/AEG-boxMind/presentation/TransRep_AI_Assistant_Showcase_2026-12-03.html) now.'
    );
    assert.ok(
      relMdOut.includes('class="md-file-chip is-clickable"') &&
        relMdOut.includes('data-preview-file="bhfirms/memory/AEG-boxMind/presentation/TransRep_AI_Assistant_Showcase_2026-12-03.html"'),
      `Relative markdown .html link must render as clickable file chip, got: ${relMdOut}`
    );
    const extHtmlOut = chatVm.__fmtApi.formatTurnMarkdown('[Ext](https://example.com/a.html)');
    assert.ok(extHtmlOut.includes('<a href="https://example.com/a.html"') && !extHtmlOut.includes('md-file-chip'), 'HTTPS .html link must stay an anchor, not a local chip');
    const jsHtmlOut = chatVm.__fmtApi.formatTurnMarkdown('[JS](javascript:alert(1).html)');
    assert.ok(!jsHtmlOut.includes('md-file-chip') && !jsHtmlOut.includes('javascript:'), 'javascript: link must never emit a chip or href');
    const relImgOut = chatVm.__fmtApi.formatTurnMarkdown('![shot](rel/img.png)');
    assert.ok(!relImgOut.includes('!<span class="md-file-chip'), `Relative image markdown must not emit stray ! before chip, got: ${relImgOut}`);

    // Verify js/chat.js source emits .turn-cs-chip without data-preview-mode="diff" for deliverables and keeps diff mode for non-deliverables
    assert.ok(
      chatJsSrc.includes("const isDlv = Boolean(S.getDeliverableKindClient?.(cf.target));") &&
        chatJsSrc.includes("const modeAttr = isDlv ? '' : ' data-preview-mode=\"diff\"';"),
      'chat.js must omit data-preview-mode="diff" on .turn-cs-chip for deliverables while retaining it for code files'
    );
    console.log('[PASS] Static: Deliverable multi-device isolation, WS chunk continuation, :line target strip, relative MD chip & blobUrl revocation verified');
  }

  // Static Attachment Transport & Chunk-Failure Block Verification (Phase 4 Red-Team Guard)
  {
    const vm = require('vm');
    const appSrc = transportJsSrc;
    const attStart = appSrc.indexOf('  const MAX_LIVE_WS_ATTACHMENT_BYTES = 8 * 1024 * 1024;');
    const attEnd = appSrc.indexOf('\n  }\n\n  async function flushOutbox(');
    assert.ok(attStart > 0 && attEnd > attStart, 'Attachment transport slice must locate inside js/transport.js');
    const attSlice =
      appSrc.slice(attStart, attEnd + 4) +
      '\n__attApi = { calcAttachmentsPayloadChars, compactAttachmentsForCloudFallback, uploadLargeAttachmentsOverWs, dispatchRemoteCommand, getOutbox: () => outbox };';
    const attFetchCalls = [];
    const attBox = {
      window: {},
      localWsDevice: { id: 'dev-local' },
      localWsAuthed: false,
      localWs: null,
      edgeWsAuthed: true,
      edgeWs: { readyState: 1 },
      connMode: 'edge',
      localBridgeBase: '',
      refreshCloudConfig: () => {},
      cloudCfg: { url: 'https://cloud.example/store', key: 'k'.repeat(64), port: 4318 },
      cleanTargetThreadId: (x) => String(x || '').trim(),
      appState: { rows: [{ id: 's-att', deviceId: 'dev-local', folder: 'theo' }] },
      prefs: { selectedThreadId: 's-att', selectedDeviceFilter: 'all', composerTargetDevice: 'auto', composerRepoPrefix: 'theo' },
      recordFreqUsage: () => {},
      isHeadlessBrowser: false,
      sendWsRpc: async (_ws, frame) => {
        if (frame?.cmd?.type === 'uploadAttachmentChunk') {
          return { ok: false, error: 'Simulated chunk upload failure' };
        }
        return { ok: true };
      },
      authFetchLocal: async () => ({ ok: false }),
      syncData: async () => {},
      cloudCmdChain: Promise.resolve(true),
      lastCloudQueue: null,
      outbox: [],
      saveJson: () => {},
      STORAGE_KEYS: { OUTBOX: 'theo_outbox' },
      renderOutboxBadge: () => {},
      fetch: async (u) => {
        attFetchCalls.push(u);
        return { ok: true, json: async () => ({}) };
      }
    };
    attBox.S = attBox;
    vm.runInNewContext(attSlice, attBox, { filename: 'app-attachment-extract.js' });
    const attApi = attBox.__attApi;

    // 1. >520 KB attachment with failed WS chunk upload MUST fail closed without falling back to Cloud Relay or Outbox
    const bigDataUrl = 'data:application/octet-stream;base64,' + 'A'.repeat(600000);
    const chunkFailRes = await attApi.dispatchRemoteCommand({
      type: 'send',
      id: 's-att',
      threadId: 's-att',
      prompt: 'Analyze large dump',
      attachments: [{ name: 'dump.bin', mime: 'application/octet-stream', size: 450000, dataUrl: bigDataUrl, textContent: '' }]
    });
    assert.strictEqual(chunkFailRes.ok, false, 'Failed WS chunk upload must return ok: false');
    assert.strictEqual(chunkFailRes.blocked, 'attachment_chunk_failed', 'Failed WS chunk upload must return blocked: attachment_chunk_failed');
    assert.strictEqual(attFetchCalls.length, 0, 'Failed WS chunk upload must never fall back to Cloud Relay fetch');
    assert.strictEqual(attApi.getOutbox().length, 0, 'Failed WS chunk upload must never push to Outbox');

    // 2. When WS is offline and payload exceeds 360 KB Cloud cap, dispatchRemoteCommand MUST block without hitting Cloud Relay or Outbox
    attBox.edgeWsAuthed = false;
    attBox.edgeWs = null;
    attBox.connMode = 'cloud';
    const cloudCapRes = await attApi.dispatchRemoteCommand({
      type: 'send',
      id: 's-att',
      threadId: 's-att',
      prompt: 'Analyze medium dump',
      attachments: [{ name: 'med.bin', mime: 'application/octet-stream', size: 300000, dataUrl: 'data:application/octet-stream;base64,' + 'B'.repeat(400000), textContent: '' }]
    });
    assert.strictEqual(cloudCapRes.ok, false, 'Oversized Cloud attachment must return ok: false');
    assert.strictEqual(cloudCapRes.blocked, 'attachment_too_large_for_cloud', 'Oversized Cloud attachment must return blocked: attachment_too_large_for_cloud');
    assert.strictEqual(attFetchCalls.length, 0, 'Oversized Cloud attachment must not issue Cloud Relay fetch');
    assert.strictEqual(attApi.getOutbox().length, 0, 'Oversized Cloud attachment must not push to Outbox');
    console.log('[PASS] Static: Failed WS chunk upload & Cloud attachment cap abort cleanly without Cloud/Outbox leak');
  }

  const edgeExe = findEdgeBinary();
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-cdp-verify-'));
  const { srv, port: httpPort } = await startStaticServer(REPO_ROOT);
  const baseUrl = `http://127.0.0.1:${httpPort}`;

  const edgeProc = spawn(
    edgeExe,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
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
    const versionInfo = await waitForJson(`http://127.0.0.1:${cdpPort}/json/version`);
    cdp = new CdpSession(versionInfo.webSocketDebuggerUrl);
    await cdp.connect();

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });

    const consoleErrors = [];
    const pageExceptions = [];
    const leakedExternalUrls = [];

    cdp.onEvent = (ev) => {
      if (ev.sessionId !== sessionId) return;
      if (ev.method === 'Runtime.exceptionThrown') {
        const desc =
          ev.params?.exceptionDetails?.exception?.description ||
          ev.params?.exceptionDetails?.text ||
          'Unknown exception';
        pageExceptions.push(desc);
      } else if (ev.method === 'Runtime.consoleAPICalled' && ev.params?.type === 'error') {
        const txt = (ev.params.args || []).map((a) => a.value || a.description || '').join(' ');
        if (!txt.includes('favicon')) consoleErrors.push(txt);
      } else if (ev.method === 'Network.requestWillBeSent') {
        const reqUrl = String(ev.params?.request?.url || '');
        if (/workers\.dev|dynamics\.com|logic\.azure\.com|powerplatform\.com/i.test(reqUrl)) {
          leakedExternalUrls.push(reqUrl);
        }
      }
    };

    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);

    const seedCacheJson = JSON.stringify(buildSeedCachePayload());
    await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source: `
          window.__THEO_HEADLESS_TEST = true;
          if (window === window.top) {
            try {
              if (!localStorage.getItem('theo_remote_cache_v3')) {
                localStorage.setItem('theo_remote_cache_v3', ${JSON.stringify(seedCacheJson)});
                localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
                  theme: 'light',
                  themeUserSet: true,
                  sound: false,
                  activeTab: 'pulse',
                  desktopWorkbenchBootV92: true,
                  selectedThreadId: 'sess-alpha',
                  composerMode: 'reply',
                  freqUsage: {
                    devices: { 'theo-laptop': 5 },
                    repos: {},
                    threads: { 'sess-beta': 12, 'sess-alpha': 1 },
                    commands: {}
                  }
                }));
              }
            } catch {}
          }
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
        throw new Error(`Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      }
      return res.result?.value;
    };

    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 700));

    // Viewports × Themes matrix
    const viewports = [
      { w: 320, h: 568, mobile: true, label: '320x568' },
      { w: 375, h: 812, mobile: true, label: '375x812' },
      { w: 390, h: 844, mobile: true, label: '390x844' },
      { w: 844, h: 390, mobile: true, label: '844x390-landscape' },
      { w: 740, h: 360, mobile: true, label: '740x360-landscape' },
      { w: 768, h: 1024, mobile: true, label: '768x1024-tablet' },
      { w: 1440, h: 900, mobile: false, label: '1440x900-desktop' }
    ];
    const tabs = ['pulse', 'sessions', 'chat', 'workspaces', 'analytics'];

    for (const vp of viewports) {
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: vp.mobile },
        sessionId
      );

      for (const theme of ['light', 'dark']) {
        for (const tab of tabs) {
          const probe = await evalJs(`(async () => {
            document.documentElement.setAttribute('data-theme', '${theme}');
            const navBtn = document.querySelector('[data-tab="${tab}"]');
            if (navBtn) navBtn.click();
            await new Promise((r) => setTimeout(r, 45));

            const docScrollW = document.documentElement.scrollWidth;
            const vw = window.innerWidth;
            const titleEls = document.querySelectorAll('[title]').length;
            const xssGlobal = window.__XSS || null;
            const jsLinks = document.querySelectorAll('a[href^="javascript:"]').length;
            const inlineHandlers = document.querySelectorAll('[onclick],[onerror],[onload]').length;

            let chatContainerOverflow = 0;
            let chatStreamH = null;
            if ('${tab}' === 'chat') {
              const vc = document.querySelector('.view-container.chat-active');
              if (vc && ${!vp.mobile}) {
                chatContainerOverflow = Math.max(0, vc.scrollHeight - vc.clientHeight);
              }
              const cs = document.getElementById('chat-stream');
              if (cs) chatStreamH = cs.clientHeight;
            }
            const inlineExp = document.getElementById('btn-expand-sidebar-inline');
            const inlineExpandDisplay = inlineExp ? getComputedStyle(inlineExp).display : 'none';
            return { docScrollW, vw, titleEls, xssGlobal, jsLinks, inlineHandlers, chatContainerOverflow, chatStreamH, inlineExpandDisplay };
          })()`);

          assert.ok(
            probe.docScrollW <= probe.vw + 1,
            `Horizontal overflow on ${vp.label} ${theme} ${tab}: scrollW=${probe.docScrollW} > vw=${probe.vw}`
          );
          assert.strictEqual(probe.titleEls, 0, `Found [title] attribute on ${vp.label} ${theme} ${tab}`);
          assert.strictEqual(probe.xssGlobal, null, `XSS executed on ${vp.label} ${theme} ${tab}`);
          assert.strictEqual(probe.jsLinks, 0, `javascript: href rendered on ${vp.label} ${theme} ${tab}`);
          assert.strictEqual(probe.inlineHandlers, 0, `Inline event handler rendered on ${vp.label} ${theme} ${tab}`);
          if (vp.w <= 1024 && tab === 'chat') {
            assert.strictEqual(
              probe.inlineExpandDisplay,
              'none',
              `#btn-expand-sidebar-inline must be hidden on <=1024px (${vp.label}), got ${probe.inlineExpandDisplay}`
            );
          }

          if (vp.w === 1440 && tab === 'chat') {
            assert.ok(
              probe.chatContainerOverflow <= 1,
              `Desktop .view-container.chat-active overflow=${probe.chatContainerOverflow}px`
            );
          }
          if ((vp.h === 390 || vp.h === 360) && tab === 'chat') {
            assert.ok(
              probe.chatStreamH >= 135,
              `Landscape #chat-stream too short (${probe.chatStreamH}px < 135px) on ${vp.label}`
            );
          }
        }

        // Check modals (#conn-modal, #notif-modal, #cmd-modal) on representative narrow & desktop viewports
        if (vp.w === 320 || vp.w === 1440) {
          const modalProbe = await evalJs(`(async () => {
            const out = {};
            document.getElementById('rail-conn-btn')?.click();
            await new Promise((r) => setTimeout(r, 30));
            out.connScrollW = document.documentElement.scrollWidth;
            out.connJsLinks = document.querySelectorAll('#conn-modal a[href^="javascript:"]').length;
            document.getElementById('conn-modal-close')?.click();

            document.getElementById('rail-push-btn')?.click();
            await new Promise((r) => setTimeout(r, 30));
            out.notifScrollW = document.documentElement.scrollWidth;
            document.getElementById('notif-modal-close')?.click();

            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
            await new Promise((r) => setTimeout(r, 30));
            out.cmdOpen = !document.getElementById('cmd-modal')?.hidden;
            out.cmdScrollW = document.documentElement.scrollWidth;
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            return { ...out, vw: window.innerWidth, titles: document.querySelectorAll('[title]').length };
          })()`);
          assert.strictEqual(modalProbe.connJsLinks, 0, 'lanUrl javascript: link must be blocked in #conn-modal');
          assert.strictEqual(modalProbe.cmdOpen, true, 'Ctrl+K should open #cmd-modal when unlocked');
          assert.ok(modalProbe.connScrollW <= modalProbe.vw + 1, `Conn modal overflow on ${vp.label}`);
          assert.ok(modalProbe.notifScrollW <= modalProbe.vw + 1, `Notif modal overflow on ${vp.label}`);
          assert.ok(modalProbe.cmdScrollW <= modalProbe.vw + 1, `Cmd modal overflow on ${vp.label}`);
          assert.strictEqual(modalProbe.titles, 0, `Modal [title] attribute found on ${vp.label}`);
        }
      }
    }
    console.log('[PASS] Matrix: 7 viewports × 2 themes × 5 tabs + 3 modals (0px overflow, 0 [title], 0 XSS)');

    // Adversarial Check #1: Frequency-first ranking strictly beats recency (#34, THEO.md Rule 11)
    const freqCheck = await evalJs(`(async () => {
      document.querySelector('[data-tab="sessions"]')?.click();
      const inp = document.getElementById('sess-search-input');
      inp.value = 'audit'; // matches sess-alpha; clear to 'e' which matches both sess-alpha & sess-beta
      inp.value = 'e';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      const cards = Array.from(document.querySelectorAll('#view-sessions .session-card[data-session-id]')).map(
        (el) => el.dataset.sessionId
      );
      document.getElementById('open-cmd-palette')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const cmdThreads = Array.from(document.querySelectorAll('#cmd-results [data-cmd-thread]'))
        .map((b) => b.dataset.cmdThread)
        .filter((v) => String(v || '').startsWith('sess-'));
      document.getElementById('cmd-close')?.click();
      return { cards, cmdThreads };
    })()`);
    assert.strictEqual(
      freqCheck.cards[0],
      'sess-beta',
      `Frequency-first violation in #sess-search-input: expected sess-beta (freq=12) before newer sess-alpha (freq=1), got ${JSON.stringify(freqCheck.cards)}`
    );
    assert.strictEqual(
      freqCheck.cmdThreads[0],
      'sess-beta',
      `Frequency-first violation in #cmd-modal: expected sess-beta first, got ${JSON.stringify(freqCheck.cmdThreads)}`
    );
    console.log('[PASS] Adversarial #1: Frequency-first ranking strictly dominates recency across search & command palette');

    // Adversarial Check #2: Legacy v55 plaintext PIN -> v56 SHA-256 migration, Ctrl+K bypass block, & 360px landscape keypad reachability (#17)
    for (const h of [390, 360]) {
      const w = h === 390 ? 844 : 740;
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: w, height: h, deviceScaleFactor: 2, mobile: true },
        sessionId
      );
      await evalJs(`(() => {
        localStorage.removeItem('theo_remote_pin_hash_v1');
        localStorage.setItem('theo_remote_pin_v1', '2468');
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 450));

      const pinState = await evalJs(`(async () => {
        const overlay = document.getElementById('pin-overlay');
        const appShell = document.getElementById('app-shell');
        const card = document.querySelector('#pin-overlay .pin-card');
        const rect = card.getBoundingClientRect();
        const shellInertWhileLocked = Boolean(appShell && appShell.inert === true);

        // Attempt Ctrl+K AND programmatic click on #app-shell controls while locked
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
        document.getElementById('rail-conn-btn')?.click();
        const cmdHiddenWhileLocked = document.getElementById('cmd-modal')?.hidden !== false;
        const connHiddenWhileLocked = document.getElementById('conn-modal')?.hidden !== false;

        // Wait for async SHA-256 migration
        await new Promise((r) => setTimeout(r, 80));
        const rawLegacy = localStorage.getItem('theo_remote_pin_v1');
        const migratedHash = localStorage.getItem('theo_remote_pin_hash_v1') || '';

        // Re-run inline <script id="pre"> against migrated theo_remote_pin_hash_v1 to prove pre-paint lock class
        const preScriptCode = document.getElementById('pre')?.textContent || '';
        document.documentElement.classList.remove('pin-locked-boot');
        new Function(preScriptCode)();
        const prePaintClassApplied = document.documentElement.classList.contains('pin-locked-boot');
        document.documentElement.classList.remove('pin-locked-boot');

        // Tap wrong PIN 1111 -> must remain locked
        for (const d of ['1', '1', '1', '1']) {
          document.querySelector('#pin-pad button[data-digit="' + d + '"]')?.click();
        }
        await new Promise((r) => setTimeout(r, 80));
        const stillLockedAfterWrong = !overlay.hidden;

        // Tap right PIN 2468 -> must unlock & restore appShell interactivity
        for (const d of ['2', '4', '6', '8']) {
          document.querySelector('#pin-pad button[data-digit="' + d + '"]')?.click();
        }
        await new Promise((r) => setTimeout(r, 80));
        const unlockedAfterCorrect = overlay.hidden === true;
        const shellInteractiveAfterUnlock = Boolean(appShell && appShell.inert === false);

        return {
          lockedOnBoot: Boolean(overlay && !overlay.hidden) || stillLockedAfterWrong,
          cardBottom: Math.ceil(rect.bottom),
          vh: window.innerHeight,
          shellInertWhileLocked,
          cmdHiddenWhileLocked,
          connHiddenWhileLocked,
          prePaintClassApplied,
          rawLegacy,
          hashLen: migratedHash.length,
          stillLockedAfterWrong,
          unlockedAfterCorrect,
          shellInteractiveAfterUnlock
        };
      })()`);

      assert.strictEqual(pinState.rawLegacy, null, 'Plaintext v55 PIN must be purged after SHA-256 migration');
      assert.strictEqual(pinState.hashLen, 64, 'Migrated PIN hash must be 64-char hex SHA-256');
      assert.strictEqual(pinState.prePaintClassApplied, true, 'Inline <script id="pre"> must set pin-locked-boot when PIN hash exists');
      assert.strictEqual(pinState.shellInertWhileLocked, true, '#app-shell must be inert while PIN-locked');
      assert.strictEqual(pinState.cmdHiddenWhileLocked, true, 'Ctrl+K must NOT open Command Palette while PIN-locked');
      assert.strictEqual(pinState.connHiddenWhileLocked, true, 'Clicks inside #app-shell must be blocked while PIN-locked');
      assert.ok(
        pinState.cardBottom <= pinState.vh + 1,
        `Landscape ${w}x${h} PIN card clipped: bottom=${pinState.cardBottom} > vh=${pinState.vh}`
      );
      assert.strictEqual(pinState.stillLockedAfterWrong, true, 'Wrong PIN must keep overlay locked');
      assert.strictEqual(pinState.unlockedAfterCorrect, true, 'Correct migrated PIN must unlock overlay');
      assert.strictEqual(pinState.shellInteractiveAfterUnlock, true, '#app-shell inert must clear after PIN unlock');
      await evalJs(`localStorage.removeItem('theo_remote_pin_hash_v1')`);
    }
    console.log('[PASS] Adversarial #2: v55->v56 SHA-256 PIN migration, Ctrl+K lock guard, & 844x390 / 740x360 landscape reachability');

    // Adversarial Check #3: Cold-boot URL ?tab=chat&new=claude|antigravity precedence over stale pinned session & null providers (#29)
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
      sessionId
    );
    for (const prov of ['claude', 'antigravity']) {
      await evalJs(`(() => {
        sessionStorage.setItem('theo_pinned_nav_v1', JSON.stringify({
          threadId: 'sess-alpha',
          provider: 'antigravity',
          until: Date.now() + 60000
        }));
        const c = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
        if (c.state) delete c.state.providers;
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify(c));
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?tab=chat&new=${prov}&nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 450));
      const bootNav = await evalJs(`(() => {
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        const chatActive = document.getElementById('view-chat')?.classList.contains('active');
        return { activeTab: prefs.activeTab, composerMode: prefs.composerMode, selectedThreadId: prefs.selectedThreadId, chatActive };
      })()`);
      assert.strictEqual(bootNav.activeTab, 'chat', `Expected chat tab for ?new=${prov}`);
      assert.strictEqual(bootNav.chatActive, true, `Expected #view-chat.active for ?new=${prov}`);
      assert.strictEqual(bootNav.composerMode, `new-${prov}`, `Expected new-${prov} preserved on cold boot`);
      assert.strictEqual(bootNav.selectedThreadId, '__new__', `Expected __new__ thread on cold boot`);
    }
    console.log('[PASS] Adversarial #3: Cold-boot ?tab=chat&new=claude|antigravity beats stale pinnedNav & unhydrated providers');

    // Adversarial Check #5: Cold Unpaired iOS Standalone / Browser Onboarding, Focus Guard, Multi-line #pair= & 6-Digit /pair/claim Lock
    await evalJs(`(() => {
      localStorage.removeItem('theo_remote_cache_v3');
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        theme: 'light',
        themeUserSet: true,
        sound: false,
        activeTab: 'sessions'
      }));
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 500));

    for (const uVp of [
      { w: 320, h: 568, mobile: true, label: '320x568-unpaired' },
      { w: 390, h: 844, mobile: true, label: '390x844-unpaired' },
      { w: 740, h: 360, mobile: true, label: '740x360-unpaired' },
      { w: 1440, h: 900, mobile: false, label: '1440x900-unpaired' }
    ]) {
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: uVp.w, height: uVp.h, deviceScaleFactor: 2, mobile: uVp.mobile },
        sessionId
      );
      const uLayout = await evalJs(`(async () => {
        const res = {};
        for (const t of ['pulse', 'sessions']) {
          document.querySelector('[data-tab="' + t + '"]')?.click();
          await new Promise((r) => setTimeout(r, 35));
          res[t + 'ScrollW'] = document.documentElement.scrollWidth;
          res[t + 'HasCard'] = Boolean(document.querySelector('#view-' + t + ' .quick-pair-card'));
        }
        document.getElementById('rail-conn-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        res.connHasCard = Boolean(document.querySelector('#conn-modal .quick-pair-card'));
        res.connScrollW = document.documentElement.scrollWidth;
        document.getElementById('conn-modal-close')?.click();
        res.sessText = document.getElementById('sessions-full-list')?.textContent || '';
        res.mobConnTxt = document.getElementById('mobile-conn-text')?.textContent || '';
        res.railConnTxt = document.getElementById('rail-conn-title')?.textContent || '';
        res.vw = window.innerWidth;
        return res;
      })()`);
      assert.strictEqual(uLayout.pulseHasCard, true, `Pulse must render .quick-pair-card on ${uVp.label}`);
      assert.strictEqual(uLayout.sessionsHasCard, true, `Sessions must render .quick-pair-card on ${uVp.label}`);
      assert.strictEqual(uLayout.connHasCard, true, `#conn-modal must render .quick-pair-card on ${uVp.label}`);
      assert.ok(uLayout.pulseScrollW <= uLayout.vw + 1, `Unpaired Pulse overflow on ${uVp.label}`);
      assert.ok(uLayout.sessionsScrollW <= uLayout.vw + 1, `Unpaired Sessions overflow on ${uVp.label}`);
      assert.ok(uLayout.connScrollW <= uLayout.vw + 1, `Unpaired #conn-modal overflow on ${uVp.label}`);
      assert.strictEqual(
        uLayout.sessText.includes('Syncing live sessions from your PC'),
        false,
        'Unpaired Sessions view must NEVER show misleading "Syncing live sessions from your PC…" empty state'
      );
      assert.strictEqual(uLayout.mobConnTxt, 'Pair Device', 'Unpaired mobile pill must read "Pair Device"');
      assert.strictEqual(uLayout.railConnTxt, 'Pair This Device', 'Unpaired rail card must read "Pair This Device"');
    }

    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
      sessionId
    );
    const pairFlowRes = await evalJs(`(async () => {
      document.querySelector('[data-tab="sessions"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const codeInput = document.querySelector('#view-sessions [data-pair-code-input]');
      codeInput.focus();
      codeInput.value = '482';
      codeInput.dispatchEvent(new Event('input', { bubbles: true }));
      // Trigger re-renders while focused — input focus & partial digits must survive (PWA.md §3.9)
      document.querySelector('[data-status-filter="all"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const focusSurvived = document.activeElement === codeInput && codeInput.value === '482';

      // Mock fetch locally inside page (zero external network traffic) to test 6-digit claim negative & concurrency locks
      const origFetch = window.fetch;
      let claimCalls = 0;
      let releaseSlowClaim = null;
      const samplePayload = {
        v: 1,
        u: 'https://relay.example.invalid/api',
        k: 'mock-cloud-key',
        e: 'b'.repeat(64),
        r: 'wss://edge.example.invalid/ws',
        p: 4318
      };
      const validBundle = btoa(JSON.stringify(samplePayload))
        .replace(/\\+/g, '-')
        .replace(/\\//g, '_')
        .replace(/=+$/, '');

      window.__THEO_ALLOW_PAIR_MOCK_FETCH = true;
      window.fetch = async (url, init) => {
        if (String(url).endsWith('/pair/totp-claim')) {
          claimCalls += 1;
          const body = JSON.parse(init?.body || '{}');
          if (body.app !== 'theo') throw new Error('THEO claim must scope app=theo');
          if (body.code === '000000') {
            return new Response(JSON.stringify({ ok: false, error: 'Invalid or expired 6-digit code' }), {
              status: 401,
              headers: { 'Content-Type': 'application/json' }
            });
          }
          if (body.code === '482917') {
            await new Promise((resolve) => { releaseSlowClaim = resolve; });
            return new Response(JSON.stringify({ ok: true, bundle: validBundle }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' }
            });
          }
        }
        return new Response('{}', { status: 200 });
      };

      let result;
      try {
        const submitBtn = document.querySelector('#view-sessions [data-pair-code-submit]');
        // 1) Short 3-digit code ('482') must be rejected client-side with 0 network calls
        submitBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        const callsAfterShort = claimCalls;

        // 2) Wrong 6-digit code ('000000') must reject cleanly & leave credentials empty
        codeInput.value = '000-000';
        submitBtn.click();
        await new Promise((r) => setTimeout(r, 50));
        const callsAfterWrong = claimCalls;
        const prefsAfterWrong = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

        // 3) Double-click valid code ('482-917') while in-flight -> pairClaimInFlight lock allows only 1 request
        codeInput.value = '482-917';
        submitBtn.click();
        submitBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        const callsDuringDoubleClick = claimCalls;
        if (releaseSlowClaim) releaseSlowClaim();
        await new Promise((r) => setTimeout(r, 60));
        const prefsAfterValid = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        const cardGoneAfterPair = !document.querySelector('#view-sessions .quick-pair-card');

        // 4) Reset prefs & test live hashchange #pair= ingestion + URL hash scrubbing + multi-line paste
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ theme: 'light', themeUserSet: true, activeTab: 'sessions' }));
        const hashPayload = { ...samplePayload, e: 'c'.repeat(64) };
        const hashBundle = btoa(JSON.stringify(hashPayload))
          .replace(/\\+/g, '-')
          .replace(/\\//g, '_')
          .replace(/=+$/, '');
        location.hash = '#pair=' + hashBundle;
        await new Promise((r) => setTimeout(r, 60));
        const hashScrubbed = location.hash === '';
        const prefsAfterHash = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

        // 5) Multi-line mobile-pair-url.txt paste via manual link box
        const multiPayload = { ...samplePayload, e: 'd'.repeat(64) };
        const multiBundle = btoa(JSON.stringify(multiPayload))
          .replace(/\\+/g, '-')
          .replace(/\\//g, '_')
          .replace(/=+$/, '');
        document.querySelector('[data-tab="analytics"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const tokInp = document.getElementById('input-pair-token');
        tokInp.value = '=== Header ===\\nhttps://husseinbdeir.github.io/theo/#pair=' + multiBundle + '\\n$env:FOO=1';
        document.getElementById('btn-apply-pair-token')?.click();
        await new Promise((r) => setTimeout(r, 50));
        const prefsAfterMulti = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

        result = {
          focusSurvived,
          callsAfterShort,
          callsAfterWrong,
          emptyKeyAfterWrong: !prefsAfterWrong.edgeAccessKey,
          callsDuringDoubleClick,
          keyAfterValid: prefsAfterValid.edgeAccessKey,
          cardGoneAfterPair,
          hashScrubbed,
          keyAfterHash: prefsAfterHash.edgeAccessKey,
          keyAfterMulti: prefsAfterMulti.edgeAccessKey
        };
      } finally {
        window.__THEO_ALLOW_PAIR_MOCK_FETCH = false;
        window.fetch = origFetch;
      }
      return result;
    })()`);

    assert.strictEqual(pairFlowRes.focusSurvived, true, 'Typing 6-digit code must preserve input focus across re-renders');
    assert.strictEqual(pairFlowRes.callsAfterShort, 0, 'Short <6-digit code must not fire /pair/claim');
    assert.strictEqual(pairFlowRes.callsAfterWrong, 1, 'Wrong 6-digit code must hit /pair/claim once');
    assert.strictEqual(pairFlowRes.emptyKeyAfterWrong, true, 'Rejected 6-digit code must not persist credentials');
    assert.strictEqual(pairFlowRes.callsDuringDoubleClick, 2, 'Duplicate click while /pair/claim in-flight must be blocked by pairClaimInFlight');
    assert.strictEqual(pairFlowRes.keyAfterValid, 'b'.repeat(64), 'Valid 6-digit code must persist decoded edgeAccessKey');
    assert.strictEqual(pairFlowRes.cardGoneAfterPair, true, '.quick-pair-card must disappear immediately once paired');
    assert.strictEqual(pairFlowRes.hashScrubbed, true, 'hashchange #pair= must scrub secret fragment via history.replaceState');
    assert.strictEqual(pairFlowRes.keyAfterHash, 'c'.repeat(64), 'hashchange #pair= must apply credentials immediately without reload');
    assert.strictEqual(pairFlowRes.keyAfterMulti, 'd'.repeat(64), 'Multi-line mobile-pair-url.txt paste must decode cleanly');
    console.log('[PASS] Adversarial #5: Unpaired onboarding, focus guard, 6-digit single-flight/401, hashchange #pair=, & multi-line paste');

    // Adversarial Check #6: Red-Team C-1 (partial #pair= exfil block), H-1 (unauthed /api/ping), & H-2 (PIN-locked #pair= deferral)
    await evalJs(`(() => {
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        theme: 'light',
        themeUserSet: true,
        activeTab: 'sessions',
        cloudUrl: 'https://legit.example.invalid/relay',
        cloudKey: 'legit-cloud-secret',
        edgeAccessKey: 'e'.repeat(64)
      }));
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 400));
    const secCheck = await evalJs(`(async () => {
      // C-1: Inject hostile partial #pair= (u without k, and secret-less u) against live hydrated prefs
      const encodeJson = (o) => btoa(JSON.stringify(o)).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
      location.hash = '#pair=' + encodeJson({ v: 1, u: 'https://evil.example/steal', k: '', e: '' });
      await new Promise((r) => setTimeout(r, 45));
      location.hash = '#pair=' + encodeJson({ v: 1, u: 'https://evil.example/steal', k: '', e: 'f'.repeat(64) });
      await new Promise((r) => setTimeout(r, 45));
      const prefsAfterHostile = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

      // C-1r: Cloud-only #pair= (k present, e empty, custom r) MUST clear pre-existing edgeAccessKey so old edgeAccessKey is never sent to r
      location.hash = '#pair=' + encodeJson({
        v: 1,
        u: 'https://dummy.example.invalid/x',
        k: 'dummy-cloud-key',
        e: '',
        r: 'wss://evil.example.invalid/ws'
      });
      await new Promise((r) => setTimeout(r, 45));
      const prefsAfterCloudOnlyPair = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

      // Clear credentials for H-1 test next
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        theme: 'light',
        themeUserSet: true,
        activeTab: 'sessions'
      }));
      return {
        cloudUrlIntact: prefsAfterHostile.cloudUrl === 'https://legit.example.invalid/relay',
        edgeKeyNotOverwrittenByPartial: prefsAfterHostile.edgeAccessKey === 'e'.repeat(64),
        edgeKeyClearedOnCloudOnlyPair: prefsAfterCloudOnlyPair.edgeAccessKey === ''
      };
    })()`);
    assert.strictEqual(secCheck.cloudUrlIntact, true, 'Hostile partial #pair= must NOT overwrite stored cloudUrl (C-1)');
    assert.strictEqual(
      secCheck.edgeKeyNotOverwrittenByPartial,
      true,
      'Hostile partial #pair= with cloudUrl+no cloudKey must be rejected atomically (C-1)'
    );
    assert.strictEqual(
      secCheck.edgeKeyClearedOnCloudOnlyPair,
      true,
      'Cloud-only #pair= with empty edgeAccessKey MUST clear prior edgeAccessKey so it cannot leak to new edgeRelayUrl (C-1r)'
    );

    // Reload unpaired & test H-1 (unauthenticated /api/ping must not suppress .quick-pair-card)
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 400));
    const h1Check = await evalJs(`(async () => {
      const origFetch = window.fetch;
      let pingHitCount = 0;
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.fetch = async (url) => {
        if (String(url).endsWith('/api/ping')) {
          pingHitCount += 1;
          return new Response(JSON.stringify({
            ok: true,
            authenticated: false,
            authRequired: true,
            service: 'THEO Remote Bridge'
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('{}', { status: 401 });
      };
      try {
        document.querySelector('[data-tab="sessions"]')?.click();
        document.getElementById('mobile-sync-btn')?.click();
        await new Promise((r) => setTimeout(r, 90));
        return {
          pingHitCount,
          cardStillVisible: Boolean(document.querySelector('#view-sessions .quick-pair-card')),
          mobPill: document.getElementById('mobile-conn-text')?.textContent || ''
        };
      } finally {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
        window.fetch = origFetch;
      }
    })()`);
    assert.ok(h1Check.pingHitCount >= 1, 'probeLocalBridge must hit mocked /api/ping');
    assert.strictEqual(h1Check.cardStillVisible, true, 'Unauthenticated /api/ping must NOT hide .quick-pair-card (H-1)');
    assert.strictEqual(h1Check.mobPill, 'Pair Device', 'Unauthenticated /api/ping must keep Pair Device pill (H-1)');

    // H-2: Boot with PIN lock active AND #pair= fragment -> URL hash scrubbed immediately, credentials deferred until PIN unlock
    const pinPairBundle = Buffer.from(
      JSON.stringify({
        v: 1,
        u: 'https://relay.example.invalid/api',
        k: 'pin-unlocked-cloud-key',
        e: '9'.repeat(64),
        r: 'wss://edge.example.invalid/ws',
        p: 4318
      }),
      'utf8'
    )
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    await evalJs(`(() => {
      localStorage.removeItem('theo_remote_pin_hash_v1');
      localStorage.setItem('theo_remote_pin_v1', '2468');
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        theme: 'light',
        themeUserSet: true,
        activeTab: 'sessions'
      }));
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&pinboot=1#pair=${pinPairBundle}` }, sessionId);
    await new Promise((r) => setTimeout(r, 450));
    const h2Check = await evalJs(`(async () => {
      const hashWhileLocked = location.hash;
      const overlayLocked = !document.getElementById('pin-overlay')?.hidden;
      const prefsWhileLocked = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      for (const d of ['2', '4', '6', '8']) {
        document.querySelector('#pin-pad button[data-digit="' + d + '"]')?.click();
      }
      await new Promise((r) => setTimeout(r, 90));
      const prefsAfterUnlock = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      return {
        hashWhileLocked,
        overlayLocked,
        emptyWhileLocked: !prefsWhileLocked.edgeAccessKey && !prefsWhileLocked.cloudKey,
        keyAfterUnlock: prefsAfterUnlock.edgeAccessKey,
        cloudKeyAfterUnlock: prefsAfterUnlock.cloudKey
      };
    })()`);
    assert.strictEqual(h2Check.overlayLocked, true, 'PIN overlay must be locked on boot');
    assert.strictEqual(h2Check.hashWhileLocked, '', '#pair= hash must be scrubbed from address bar even while PIN-locked (H-2)');
    assert.strictEqual(h2Check.emptyWhileLocked, true, '#pair= credentials must NOT write to localStorage before PIN unlock (H-2)');
    assert.strictEqual(h2Check.keyAfterUnlock, '9'.repeat(64), 'Deferred #pair= edgeAccessKey must apply immediately on PIN unlock (H-2)');
    assert.strictEqual(h2Check.cloudKeyAfterUnlock, 'pin-unlocked-cloud-key', 'Deferred #pair= cloudKey must apply on PIN unlock (H-2)');
    console.log('[PASS] Adversarial #6: C-1 partial #pair= block, H-1 unauthed /api/ping guard, & H-2 PIN-locked #pair= deferral');

    // Adversarial Check #7: v57->v58 Carbon Dark upgrade continuity, malformed openEditorTabs sanitization, XSS session title in tabs/sidebar, tab-close neighbor fallback, & PIN-locked Ctrl+B guard
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    const v58Seed = buildSeedCachePayload();
    v58Seed.state.rows.push({
      id: 'sess-xss',
      title: 'Hostile <img src=x onerror="window.__XSS=77"> Tab',
      provider: 'antigravity',
      model: 'Gemini 4 Argon (High)',
      folder: 'theo',
      status: 'completed',
      open: true,
      at: Date.now() - 120000
    });
    await evalJs(`(() => {
      localStorage.removeItem('theo_remote_pin_hash_v1');
      localStorage.removeItem('theo_remote_pin_v1');
      localStorage.setItem('theo_remote_cache_v3', ${JSON.stringify(JSON.stringify(v58Seed))});
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
        theme: 'light',
        themeUserSet: false,
        activeTab: 'chat',
        selectedThreadId: 'sess-alpha',
        composerMode: 'reply',
        openEditorTabs: [null, '', 42, '__new__', 'sess-alpha', 'sess-beta', 'sess-xss', 'sess-alpha'],
        freqUsage: {
          devices: { 'theo-laptop': 5 },
          repos: { 'isabi-app': 25, 'theo': 2 },
          threads: { 'sess-beta': 12, 'sess-alpha': 4 },
          commands: { '/sync': 19 }
        }
      }));
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 450));

    const v58UpgradeProbe = await evalJs(`(async () => {
      const upgradedTheme = document.documentElement.getAttribute('data-theme');
      const prefsBoot = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      const tabEls = Array.from(document.querySelectorAll('#ide-editor-tabs [data-editor-tab-id]'));
      const tabIdsBefore = tabEls.map((el) => el.dataset.editorTabId);
      const inlineHandlers = document.querySelectorAll('[onclick],[onerror],[onload]').length;
      const xssVal = window.__XSS || null;

      // Close active tab sess-alpha -> must fall back cleanly to neighbor sess-beta
      document.querySelector('#ide-editor-tabs [data-close-editor-tab="sess-alpha"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const prefsAfterClose = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

      // Ctrl+B toggles sidebar when unlocked
      const collapsedBefore = document.documentElement.classList.contains('sidebar-collapsed');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      const collapsedAfterToggle = document.documentElement.classList.contains('sidebar-collapsed');
      // Restore expanded sidebar
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));

      return {
        upgradedTheme,
        openTabsBoot: prefsBoot.openEditorTabs,
        tabIdsBefore,
        inlineHandlers,
        xssVal,
        selectedAfterClose: prefsAfterClose.selectedThreadId,
        collapsedBefore,
        collapsedAfterToggle
      };
    })()`);

    assert.strictEqual(v58UpgradeProbe.upgradedTheme, 'dark', 'v57->v58 upgrade with themeUserSet:false must default to Carbon Dark');
    assert.strictEqual(v58UpgradeProbe.xssVal, null, 'Hostile session title in editor tabs / sidebar must never execute XSS');
    assert.strictEqual(v58UpgradeProbe.inlineHandlers, 0, 'Zero inline handlers allowed in tabs or sidebar');
    assert.strictEqual(
      v58UpgradeProbe.openTabsBoot.some((x) => !x || typeof x !== 'string' || x === '__new__'),
      false,
      `Malformed openEditorTabs entries must be sanitized on boot: ${JSON.stringify(v58UpgradeProbe.openTabsBoot)}`
    );
    assert.strictEqual(v58UpgradeProbe.selectedAfterClose, 'sess-beta', 'Closing active editor tab must switch to adjacent open tab');
    assert.strictEqual(v58UpgradeProbe.collapsedBefore, false, 'Sidebar should start expanded on desktop');
    assert.strictEqual(v58UpgradeProbe.collapsedAfterToggle, true, 'Ctrl+B must collapse sidebar when unlocked');

    // Verify Ctrl+B is strictly blocked when PIN-locked
    await evalJs(`localStorage.setItem('theo_remote_pin_v1', '2468')`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 400));
    const pinCtrlBProbe = await evalJs(`(async () => {
      const before = document.documentElement.classList.contains('sidebar-collapsed');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      const after = document.documentElement.classList.contains('sidebar-collapsed');
      for (const d of ['2', '4', '6', '8']) {
        document.querySelector('#pin-pad button[data-digit="' + d + '"]')?.click();
      }
      await new Promise((r) => setTimeout(r, 80));
      localStorage.removeItem('theo_remote_pin_hash_v1');
      return { before, after };
    })()`);
    assert.strictEqual(pinCtrlBProbe.before, pinCtrlBProbe.after, 'Ctrl+B must NOT toggle sidebar while PIN-locked');
    console.log('[PASS] Adversarial #7: v57->v58 Carbon upgrade, openEditorTabs sanitization, XSS title neutralization, tab close fallback, & PIN Ctrl+B guard');

    // Adversarial Check #8: Composer @mention & /slash autocomplete, Frequency-First order (Rule 11), Escape dismiss, & local /theme action
    const slashMentionProbe = await evalJs(`(async () => {
      // Re-open sess-alpha in editor workbench
      document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-alpha"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const inp = document.getElementById('composer-input');
      const pop = document.getElementById('composer-slash-popover');

      // 1) Type '@' -> @isabi-app (freq=25) MUST rank above @theo (freq=2) despite theo being first in state.workspaces
      inp.focus();
      inp.value = '@';
      inp.setSelectionRange(1, 1);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      const mentionOpen = !pop.hidden;
      const mentionLabels = Array.from(pop.querySelectorAll('.slash-pop-lbl')).map((el) => el.textContent.trim());

      // Press Enter to select top @isabi-app -> must attach pill WITHOUT submitting empty prompt
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 40));
      const pillTexts = Array.from(document.querySelectorAll('#composer-attachments .composer-attach-name')).map((el) => el.textContent.trim());

      // Clear attachment pill
      document.querySelector('#composer-attachments [data-remove-attach]')?.click();
      await new Promise((r) => setTimeout(r, 20));

      // 2) Type '/' -> /sync (freq=19) MUST rank first via rankByFreq, and Escape must dismiss cleanly
      inp.value = '/';
      inp.setSelectionRange(1, 1);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      const slashLabels = Array.from(pop.querySelectorAll('.slash-pop-lbl')).map((el) => el.textContent.trim());
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));
      const closedOnEsc = pop.hidden === true;

      // 2b) Clicking '/' button on a non-empty draft ("fix layout") must prepend '/ ' and open slash menu
      inp.value = 'fix layout';
      document.getElementById('btn-composer-slash')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const slashBtnOnDraftOpen = !pop.hidden && pop.querySelectorAll('.slash-pop-item').length >= 5;
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      inp.value = '';

      // 2c) Typing '@ISABICommand' must offer '@ISABICommand.md' WITHOUT '#L1-119' fragment
      inp.value = '@isabicommand';
      inp.setSelectionRange(inp.value.length, inp.value.length);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
      const fileMentionLabels = Array.from(pop.querySelectorAll('.slash-pop-lbl')).map((el) => el.textContent.trim());
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      inp.value = '';

      // 3) Submit standalone '/theme' -> executes local theme switch without creating user chat turn
      const themeBefore = document.documentElement.getAttribute('data-theme');
      const turnsBefore = document.querySelectorAll('#chat-stream .turn-bubble.user').length;
      inp.value = '/theme';
      document.getElementById('chat-composer-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 40));
      const themeAfter = document.documentElement.getAttribute('data-theme');
      const turnsAfter = document.querySelectorAll('#chat-stream .turn-bubble.user').length;
      // Switch back to dark
      inp.value = '/theme';
      document.getElementById('chat-composer-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 30));

      return {
        mentionOpen,
        mentionLabels,
        pillTexts,
        slashLabels,
        closedOnEsc,
        slashBtnOnDraftOpen,
        fileMentionLabels,
        themeToggled: themeBefore !== themeAfter,
        turnsUnchanged: turnsBefore === turnsAfter
      };
    })()`);

    assert.strictEqual(slashMentionProbe.mentionOpen, true, 'Typing @ in composer must open #composer-slash-popover');
    assert.strictEqual(
      slashMentionProbe.mentionLabels[0],
      '@isabi-app',
      `Frequency-first violation in @mention popover: expected @isabi-app (freq=25) first, got ${JSON.stringify(slashMentionProbe.mentionLabels)}`
    );
    assert.ok(
      slashMentionProbe.pillTexts.some((t) => t.includes('isabi-app')),
      `Enter on @mention item must attach workspace pill without submitting form: got ${JSON.stringify(slashMentionProbe.pillTexts)}`
    );
    assert.strictEqual(
      slashMentionProbe.slashLabels[0],
      '/sync',
      `Frequency-first violation in /slash popover: expected /sync (freq=19) first, got ${JSON.stringify(slashMentionProbe.slashLabels)}`
    );
    assert.strictEqual(slashMentionProbe.closedOnEsc, true, 'Escape must dismiss #composer-slash-popover');
    assert.strictEqual(slashMentionProbe.slashBtnOnDraftOpen, true, 'Clicking / button on non-empty draft must open slash command menu');
    assert.ok(
      slashMentionProbe.fileMentionLabels.includes('@ISABICommand.md') &&
        !slashMentionProbe.fileMentionLabels.some((l) => l.includes('#')),
      `Touched file @mention must strip #L fragments: got ${JSON.stringify(slashMentionProbe.fileMentionLabels)}`
    );
    assert.strictEqual(slashMentionProbe.themeToggled, true, 'Standalone /theme must toggle theme locally');
    assert.strictEqual(slashMentionProbe.turnsUnchanged, true, 'Standalone local /theme action must NOT append literal "/theme" user bubble');
    console.log('[PASS] Adversarial #8: @mention & /slash autocomplete, Frequency-First order, non-empty / trigger, #L strip, & local /theme interception');

    // Adversarial Check #9: Desktop Split-Workbench Geometry, Re-Render <details> Persistence, Tab/Nested Keydown Guards & Inline Expand Button
    const workbenchProbe = await evalJs(`(async () => {
      const actBarGone = document.querySelector('.ide-activity-bar') === null;
      const sideBar = document.getElementById('ide-explorer-sidebar')?.getBoundingClientRect();
      const tabsBar = document.getElementById('ide-editor-tabs-bar')?.getBoundingClientRect();
      const stream = document.getElementById('chat-stream')?.getBoundingClientRect();
      const vc = document.querySelector('.view-container.chat-active');

      // Inline expand sidebar button MUST be display:none when sidebar is open, and inline-flex when collapsed on desktop
      const inlineExpandBtn = document.getElementById('btn-expand-sidebar-inline');
      const expandBtnDisplayWhenOpen = inlineExpandBtn ? getComputedStyle(inlineExpandBtn).display : 'missing';
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));
      const expandBtnDisplayWhenCollapsed = inlineExpandBtn ? getComputedStyle(inlineExpandBtn).display : 'missing';
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));

      const expandBtn = document.querySelector('#chat-stream [data-toggle-all-steps]');
      expandBtn?.click();
      await new Promise((r) => setTimeout(r, 30));
      let allSteps = Array.from(document.querySelectorAll('#chat-stream details.code-step-card'));
      const allExpanded = allSteps.length >= 2 && allSteps.every((d) => d.open === true);
      const hasDetailBox = Boolean(document.querySelector('#chat-stream .code-step-detail-box'));

      // Force a full renderChatView() overwrite via #btn-bg-tasks toggle -> expanded <details.code-step-card> MUST remain open!
      document.getElementById('btn-bg-tasks')?.click();
      await new Promise((r) => setTimeout(r, 30));
      document.getElementById('btn-close-bgtasks')?.click();
      await new Promise((r) => setTimeout(r, 20));
      allSteps = Array.from(document.querySelectorAll('#chat-stream details.code-step-card'));
      const survivedReRender = allSteps.length >= 2 && allSteps.every((d) => d.open === true);

      // Click @ Mention button inside expanded tool step
      document.querySelector('#chat-stream [data-step-mention-file]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const stepAttached = document.querySelectorAll('#composer-attachments .composer-attach-pill').length >= 1;

      // Collapse all steps again
      document.querySelector('#chat-stream [data-toggle-all-steps]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      allSteps = Array.from(document.querySelectorAll('#chat-stream details.code-step-card'));
      const allCollapsed = allSteps.every((d) => d.open === false);

      // Keyboard Enter on role="tab" editor tab activates sess-beta, while Enter on nested .ide-row-act does NOT hijack to open sess-xss
      const betaTab = document.querySelector('#ide-editor-tabs [data-editor-tab-id="sess-beta"]');
      betaTab?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 35));
      const selectedAfterTabEnter = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;

      const xssArchiveBtn = document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-xss"] .ide-row-act[data-sess-act="archive"]');
      let defaultPreventedOnNestedBtn = true;
      if (xssArchiveBtn) {
        const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        xssArchiveBtn.dispatchEvent(ev);
        defaultPreventedOnNestedBtn = ev.defaultPrevented;
      }
      const selectedAfterNestedKeydown = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;

      // Open + AGY draft tab and close '__new__' -> must return cleanly to sess-beta without resurrecting closed/archived tabs
      document.getElementById('rail-new-agy')?.click();
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('#ide-editor-tabs [data-close-editor-tab="__new__"]')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const selectedAfterCloseNew = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;

      return {
        actBarGone,
        sideW: Math.round(sideBar?.width || 0),
        tabsH: Math.round(tabsBar?.height || 0),
        streamH: Math.round(stream?.height || 0),
        vcOverflow: Math.max(0, (vc?.scrollHeight || 0) - (vc?.clientHeight || 0)),
        expandBtnDisplayWhenOpen,
        expandBtnDisplayWhenCollapsed,
        allExpanded,
        survivedReRender,
        hasDetailBox,
        stepAttached,
        allCollapsed,
        selectedAfterTabEnter,
        defaultPreventedOnNestedBtn,
        selectedAfterNestedKeydown,
        selectedAfterCloseNew
      };
    })()`);

    assert.strictEqual(workbenchProbe.actBarGone, true, 'Far-left .ide-activity-bar must be removed in Phase 3 unified sidebar');
    assert.ok(workbenchProbe.sideW >= 260, `Expected visible Explorer Sidebar (>=260px), got ${workbenchProbe.sideW}px`);
    assert.ok(workbenchProbe.tabsH >= 32, `Expected visible Editor Tabs Bar (>=32px), got ${workbenchProbe.tabsH}px`);
    assert.ok(workbenchProbe.streamH >= 400, `Expected spacious Editor Stream (>=400px), got ${workbenchProbe.streamH}px`);
    assert.ok(workbenchProbe.vcOverflow <= 1, `Expected 0px desktop chat overflow, got ${workbenchProbe.vcOverflow}px`);
    assert.strictEqual(workbenchProbe.expandBtnDisplayWhenOpen, 'none', '#btn-expand-sidebar-inline must be display:none when sidebar is expanded');
    assert.ok(
      workbenchProbe.expandBtnDisplayWhenCollapsed === 'flex' || workbenchProbe.expandBtnDisplayWhenCollapsed === 'inline-flex',
      `#btn-expand-sidebar-inline must be flex/inline-flex when sidebar is collapsed on desktop, got ${workbenchProbe.expandBtnDisplayWhenCollapsed}`
    );
    assert.strictEqual(workbenchProbe.allExpanded, true, 'Expand all button must open every interactive tool step');
    assert.strictEqual(workbenchProbe.survivedReRender, true, 'Expanded <details.code-step-card> must stay open across renderChatView() re-renders');
    assert.strictEqual(workbenchProbe.hasDetailBox, true, 'Expanded tool step must render .code-step-detail-box');
    assert.strictEqual(workbenchProbe.stepAttached, true, '@ Mention inside tool step must attach file pill to composer');
    assert.strictEqual(workbenchProbe.allCollapsed, true, 'Clicking Collapse all must close every tool step');
    assert.strictEqual(workbenchProbe.selectedAfterTabEnter, 'sess-beta', 'Pressing Enter on [role="tab"] editor tab must activate that session');
    assert.strictEqual(workbenchProbe.defaultPreventedOnNestedBtn, false, 'Pressing Enter on nested .ide-row-act button must NOT be hijacked by outer .ide-tree-row');
    assert.strictEqual(workbenchProbe.selectedAfterNestedKeydown, 'sess-beta', 'Nested action keydown must not open outer session row');
    assert.strictEqual(workbenchProbe.selectedAfterCloseNew, 'sess-beta', 'Closing __new__ draft tab must return cleanly to last reply tab');
    console.log('[PASS] Adversarial #9: Desktop split-workbench geometry, <details> re-render persistence, keyboard tab/action guards & draft-tab close verified');

    // -------------------------------------------------------------------------
    // Adversarial Check #10: v59 Studio Depth — 4-Palette Switcher, Sidebar
    // Questions & Side Agents, Compacted Thinking/Checkpoints, Docked Question
    // Stepper, Split Inspector (Code/Diff/Agents/Outline), Race & PIN Guards
    // -------------------------------------------------------------------------
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    const v59DesktopProbe = await evalJs(`(async () => {
      // Point customBridgeUrl to local test server so fetchSafeFilePreview exercises live HTTP /api/file-preview without external network
      const prefsRaw = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefsRaw.customBridgeUrl = location.origin;
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsRaw));

      // 1. Test 4-Palette Switcher + Negative Test #1 (invalid/hostile palette fallback)
      document.getElementById('btn-palette-picker')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const popOpen = document.getElementById('theme-palette-popover')?.hidden === false;

      document.querySelector('[data-set-palette="velvet"]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      const palVelvet = document.documentElement.dataset.palette;
      const themeVelvet = document.documentElement.dataset.theme;

      document.getElementById('btn-palette-picker')?.click();
      document.querySelector('[data-set-palette="daylight"]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      const palDaylight = document.documentElement.dataset.palette;
      const themeDaylight = document.documentElement.dataset.theme;

      // Negative #1: Inject hostile palette button and click it -> must reject unknown palette without mutating state or triggering XSS
      const bogusBtn = document.createElement('button');
      bogusBtn.setAttribute('data-set-palette', '<img src=x onerror="window.__XSS=90">');
      document.body.appendChild(bogusBtn);
      bogusBtn.click();
      bogusBtn.remove();
      await new Promise((r) => setTimeout(r, 20));
      const palAfterHostile = document.documentElement.dataset.palette;

      // Switch to default VS Code Graphite palette
      document.getElementById('btn-palette-picker')?.click();
      document.querySelector('[data-set-palette="graphite"]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      const palGraphite = document.documentElement.dataset.palette;
      const themeGraphite = document.documentElement.dataset.theme;
      const metaThemeGraphite = document.getElementById('meta-theme-color')?.getAttribute('content');

      // 2. Seed rich v59 session with multi-step thoughtBlocks, /compact checkpoint, invoke_subagent, file chips, and multi-question approval
      const cache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const now = Date.now();
      cache.state.rows.unshift({
        id: 'sess-v59',
        title: 'Studio v59 Deep Upgrade',
        provider: 'antigravity',
        model: 'Gemini 3.1 Pro',
        cwd: 'C:\\\\Users\\\\hbdei\\\\bhfirms\\\\theo',
        folder: 'theo',
        branch: 'main',
        status: 'waiting',
        statusLabel: 'Waiting for input',
        dot: 'waiting',
        open: true,
        at: now,
        backgroundTasks: [
          {
            id: 'task-v59-live',
            kind: 'task',
            state: 'running',
            summary: 'Live CDP verification runner',
            startedAt: now - 12000,
            outputPreview: '[PASS] Watching studio layout'
          }
        ]
      });
      cache.state.approvals = [
        {
          id: 'app-v59',
          approvalId: 'app-v59',
          sessionId: 'sess-v59',
          provider: 'antigravity',
          title: 'Architecture Alignment',
          questions: [
            {
              question: 'Which Studio palette should be default? <img src=x onerror="window.__XSS=91">',
              options: ['(Recommended) VS Code Graphite', 'Obsidian Velvet']
            },
            {
              question: 'Enable Split Inspector shortcut?',
              options: ['(Recommended) Yes (Ctrl+I)', 'Manual button only']
            }
          ]
        }
      ];
      cache.threads['sess-v59'] = {
        id: 'sess-v59',
        provider: 'antigravity',
        title: 'Studio v59 Deep Upgrade',
        messages: [
          { id: 'u-1', role: 'user', createdAt: new Date(now - 90000).toISOString(), text: 'Upgrade THEO Studio depth.' },
          { id: 'cp-1', role: 'checkpoint', createdAt: new Date(now - 60000).toISOString(), text: 'Compacted 184k tokens into clean Studio v59 checkpoint.' },
          {
            id: 'a-1',
            role: 'assistant',
            createdAt: new Date(now - 15000).toISOString(),
            thinking: 'Step 1 analysis\\n\\nStep 2 verify layout',
            thinkingDurationSec: 9,
            thoughtBlocks: [
              { text: 'Mapped VS Code Graphite tokens and sand inline code.', durationSec: 4 },
              { text: 'Audited 7 axes <img src=x onerror="window.__XSS=92">', durationSec: 5 }
            ],
            text: 'Updated [app.js#L10-L14](file:///C:/Users/hbdei/bhfirms/theo/js/app.js#L10-L14), [slow.js](file:///C:/Users/hbdei/bhfirms/theo/js/slow.js), [slow2.js](file:///C:/Users/hbdei/bhfirms/theo/js/slow2.js), [.env](file:///C:/Users/hbdei/bhfirms/theo/.env), and \`inlineSymbol\` pill.',
            artifacts: [
              { title: 'Studio v59 Walkthrough', summary: 'Visual and interactive architecture summary.', content: 'All checks green.' }
            ],
            toolCalls: [
              {
                id: 'sub-call-1',
                name: 'invoke_subagent',
                kind: 'subagent',
                subagentRole: 'Red-Team Gate Auditor <img src=x onerror="window.__XSS=93">',
                subagentType: 'red-team-gate',
                subagentPrompt: 'Audit git diff across all 7 Universal Axes.',
                subagentConversationId: 'sess-beta'
              },
              {
                name: 'edit_file',
                kind: 'edit',
                file: 'js/app.js#L10-L14',
                relPath: 'js/app.js',
                lineRange: 'L10-L14',
                addedLines: 18,
                removedLines: 4,
                snippet: '@@ -10,2 +10,2 @@\\n-old\\n+new'
              }
            ]
          }
        ]
      };
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(cache));
      return {
        popOpen,
        palVelvet,
        themeVelvet,
        palDaylight,
        themeDaylight,
        palAfterHostile,
        palGraphite,
        themeGraphite,
        metaThemeGraphite
      };
    })()`);

    assert.strictEqual(v59DesktopProbe.popOpen, true, 'Palette picker popover must open on #btn-palette-picker click');
    assert.strictEqual(v59DesktopProbe.palVelvet, 'velvet', 'Expected velvet palette');
    assert.strictEqual(v59DesktopProbe.themeVelvet, 'dark', 'Velvet must keep dark base theme');
    assert.strictEqual(v59DesktopProbe.palDaylight, 'daylight', 'Expected daylight palette');
    assert.strictEqual(v59DesktopProbe.themeDaylight, 'light', 'Daylight must switch base theme to light');
    assert.strictEqual(v59DesktopProbe.palAfterHostile, 'daylight', 'Hostile palette string must be rejected by strict allowlist without mutating current palette');
    assert.strictEqual(v59DesktopProbe.palGraphite, 'graphite', 'Clicking graphite preset must apply graphite');
    assert.strictEqual(v59DesktopProbe.themeGraphite, 'dark', 'Graphite must set dark theme');
    assert.strictEqual(v59DesktopProbe.metaThemeGraphite, '#191A1B', 'Graphite #meta-theme-color must be #191A1B (the palette --bg-plate, so the installed title bar matches the top strip)');

    // Navigate fresh after seeding sess-v59
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 650));

    const v59InteractiveProbe = await evalJs(`(async () => {
      // Ensure customBridgeUrl points to local origin for /api/file-preview
      document.querySelector('[data-tab="analytics"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const bridgeInp = document.getElementById('input-custom-bridge');
      if (bridgeInp) {
        bridgeInp.value = location.origin;
        document.getElementById('btn-save-bridge')?.click();
        await new Promise((r) => setTimeout(r, 40));
      }

      // Open sess-v59 in Workbench
      document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-v59"]')?.click();
      await new Promise((r) => setTimeout(r, 45));

      const inlineCodeEl = document.querySelector('#chat-stream .md-inline-code');
      const inlineCodeColor = inlineCodeEl ? getComputedStyle(inlineCodeEl).color : '';

      const secQuestionsVisible = document.getElementById('ide-sec-questions')?.hidden === false;
      const secBgVisible = document.getElementById('ide-sec-bgtasks')?.hidden === false;
      const dockEl = document.getElementById('chat-question-dock');
      const dockVisibleDesktop = Boolean(dockEl && !dockEl.hidden && getComputedStyle(dockEl).display !== 'none');

      // Negative #2: Focus sidebar question write-in input, type text -> mirrors to dock & survives renderIdeSidebar()
      const sbWriteIn = document.querySelector('#ide-sidebar-questions .sb-q-other[data-q-writein-input]');
      let writeInFocusSurvived = false;
      let writeInMirroredToDock = false;
      if (sbWriteIn) {
        sbWriteIn.focus();
        sbWriteIn.value = 'Keep my focus safe';
        sbWriteIn.dispatchEvent(new Event('input', { bubbles: true }));
        const dockWriteIn = document.querySelector('#chat-question-dock [data-q-writein-input][data-q-idx="0"]');
        writeInMirroredToDock = Boolean(dockWriteIn && dockWriteIn.value === 'Keep my focus safe');
        document.querySelector('[data-side-filter="all"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        writeInFocusSurvived = document.activeElement === sbWriteIn && sbWriteIn.value === 'Keep my focus safe';
        sbWriteIn.value = '';
        sbWriteIn.dispatchEvent(new Event('input', { bubbles: true }));
        sbWriteIn.blur();
      }

      // Compacted Thought, Checkpoint & Side-Agent card assertions
      const thoughtDet = document.querySelector('#chat-stream details.vs-thought-card');
      const thoughtCollapsedDefault = Boolean(thoughtDet && thoughtDet.open === false);
      const thoughtLabel = thoughtDet?.querySelector('.vs-thought-lbl')?.textContent?.trim() || '';
      const thoughtStepsCount = thoughtDet ? thoughtDet.querySelectorAll('.vs-thought-step').length : 0;
      thoughtDet?.querySelector('summary')?.click();
      await new Promise((r) => setTimeout(r, 25));
      // Trigger re-render and verify thought stays open
      document.getElementById('btn-bg-tasks')?.click();
      document.getElementById('btn-close-bgtasks')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const thoughtStayedOpen = Boolean(document.querySelector('#chat-stream details.vs-thought-card')?.open === true);

      const cpDet = document.querySelector('#chat-stream details.vs-checkpoint-divider');
      const cpCollapsedDefault = Boolean(cpDet && cpDet.open === false);
      const subCard = document.querySelector('#chat-stream .vs-subagent-card');
      const hasSubagentCard = Boolean(subCard && subCard.textContent.includes('Red-Team Gate Auditor'));

      // Keyboard '1' quick-select on docked question bar -> syncs sidebar & dock selection, then Submit compacts into .vs-answered-q
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 25));
      const dockOpt1Selected = Boolean(document.querySelector('#chat-question-dock [data-q-opt-toggle][data-opt-idx="0"].selected'));
      const sideOpt1Selected = Boolean(document.querySelector('#ide-sidebar-questions [data-q-opt-toggle][data-opt-idx="0"].selected'));

      // Step to Q2 in dock, then submit
      document.querySelector('#chat-question-dock [data-q-dock-step="1"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const dockSteppedToQ2 = Boolean(document.querySelector('#chat-question-dock')?.textContent?.includes('Question 2 of 2'));
      document.querySelector('#chat-question-dock [data-q-submit]')?.click();
      await new Promise((r) => setTimeout(r, 45));
      const dockHiddenAfterSubmit = Boolean(document.getElementById('chat-question-dock')?.hidden === true);
      const answeredCompactedInStream = Boolean(document.querySelector('#chat-stream details.vs-answered-q'));

      // Negative #3a: Out-of-order file preview race cancellation (slow.js 130ms vs js/app.js#L10-L14 8ms)
      const chips = Array.from(document.querySelectorAll('#chat-stream .md-file-chip[data-preview-file]'));
      const slowChip = chips.find((c) => (c.dataset.previewFile || '').includes('slow.js'));
      const slow2Chip = chips.find((c) => (c.dataset.previewFile || '').includes('slow2.js'));
      const envChip = chips.find((c) => (c.dataset.previewFile || '').includes('.env'));
      const fastChip = chips.find((c) => (c.dataset.previewFile || '').includes('app.js'));
      slowChip?.click();
      fastChip?.click();
      await new Promise((r) => setTimeout(r, 210));

      // Negative #3b: Cache-hit race cancellation (uncached slow2.js 130ms -> already-cached app.js 0ms)
      slow2Chip?.click();
      fastChip?.click();
      await new Promise((r) => setTimeout(r, 210));
      const inspOpen = document.getElementById('ide-inspector-pane')?.hidden === false;
      const inspSubPath = document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '';
      const focusedCodeLines = document.querySelectorAll('#ide-inspector-body .insp-code-row.is-hl').length;

      // Negative #3c: Sensitive .env preview returns 403 error without rendering source rows
      envChip?.click();
      await new Promise((r) => setTimeout(r, 120));
      const envBlockedOk =
        document.querySelectorAll('#ide-inspector-body .insp-code-row').length === 0 &&
        Boolean(document.getElementById('ide-inspector-body')?.textContent?.includes('Blocked sensitive'));

      // Switch back to app.js, then test Diff mode (gitDiff), Side Agents tab, and Outline tab
      fastChip?.click();
      await new Promise((r) => setTimeout(r, 20));
      document.querySelector('#ide-inspector-subbar [data-insp-view-mode="diff"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const diffRendered = Boolean(document.querySelector('#ide-inspector-body')?.textContent?.includes('newVal'));

      document.querySelector('#ide-inspector-pane [data-insp-tab="tasks"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const agentsTabRendered = Boolean(document.querySelector('#ide-inspector-body .insp-agent-card'));

      document.querySelector('#ide-inspector-body [data-outline-jump="cp-1"]')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const cpOpenedByOutline = Boolean(document.querySelector('#chat-stream details.vs-checkpoint-divider')?.open === true);

      const desktopOverflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      const titleAttrsCount = document.querySelectorAll('[title]').length;

      return {
        inlineCodeColor,
        secQuestionsVisible,
        secBgVisible,
        dockVisibleDesktop,
        writeInFocusSurvived,
        writeInMirroredToDock,
        thoughtCollapsedDefault,
        thoughtLabel,
        thoughtStepsCount,
        thoughtStayedOpen,
        cpCollapsedDefault,
        hasSubagentCard,
        dockOpt1Selected,
        sideOpt1Selected,
        dockSteppedToQ2,
        dockHiddenAfterSubmit,
        answeredCompactedInStream,
        inspOpen,
        inspSubPath,
        focusedCodeLines,
        envBlockedOk,
        diffRendered,
        agentsTabRendered,
        cpOpenedByOutline,
        desktopOverflowX,
        titleAttrsCount,
        xssTriggered: Boolean(window.__XSS)
      };
    })()`);

    assert.strictEqual(v59InteractiveProbe.xssTriggered, false, 'Hostile HTML in thoughtBlocks, subagents, questions & palettes must never execute');
    assert.strictEqual(v59InteractiveProbe.inlineCodeColor, 'rgb(215, 186, 125)', `Expected calm amber Graphite inline code rgb(215, 186, 125), got ${v59InteractiveProbe.inlineCodeColor}`);
    assert.strictEqual(v59InteractiveProbe.secQuestionsVisible, true, 'Sidebar #ide-sec-questions must be visible when questions are pending');
    assert.strictEqual(v59InteractiveProbe.secBgVisible, true, 'Sidebar #ide-sec-bgtasks must be visible when Side Agents / tasks exist');
    assert.strictEqual(v59InteractiveProbe.dockVisibleDesktop, true, '#chat-question-dock must be visible above composer on desktop');
    assert.strictEqual(v59InteractiveProbe.writeInMirroredToDock, true, 'Typing in sidebar write-in input must mirror draft text to #chat-question-dock');
    assert.strictEqual(v59InteractiveProbe.writeInFocusSurvived, true, 'Focused .sb-q-other input in sidebar must survive background renderIdeSidebar() calls');
    assert.strictEqual(v59InteractiveProbe.thoughtCollapsedDefault, true, '.vs-thought-card must render compacted (closed) by default');
    assert.strictEqual(v59InteractiveProbe.thoughtLabel, 'Thought for 9s', `Expected "Thought for 9s", got "${v59InteractiveProbe.thoughtLabel}"`);
    assert.strictEqual(v59InteractiveProbe.thoughtStepsCount, 2, 'Expected 2 multi-step thoughtBlocks inside .vs-thought-card');
    assert.strictEqual(v59InteractiveProbe.thoughtStayedOpen, true, 'Expanded .vs-thought-card must stay open across renderChatView() re-renders');
    assert.strictEqual(v59InteractiveProbe.cpCollapsedDefault, true, '.vs-checkpoint-divider must render compacted by default');
    assert.strictEqual(v59InteractiveProbe.hasSubagentCard, true, '.vs-subagent-card must render inline for invoke_subagent tool calls');
    assert.strictEqual(v59InteractiveProbe.dockOpt1Selected, true, 'Pressing "1" must select option 1 in #chat-question-dock');
    assert.strictEqual(v59InteractiveProbe.sideOpt1Selected, true, 'Option selection must mirror across sidebar and dock question cards');
    assert.strictEqual(v59InteractiveProbe.dockSteppedToQ2, true, 'Clicking Q2/Next in dock must advance multi-question stepper');
    assert.strictEqual(v59InteractiveProbe.dockHiddenAfterSubmit, true, 'Submitting question in dock must hide #chat-question-dock');
    assert.strictEqual(v59InteractiveProbe.answeredCompactedInStream, true, 'Answered question must compact into 1-line <details.vs-answered-q>');
    assert.strictEqual(v59InteractiveProbe.inspOpen, true, 'Clicking .md-file-chip[data-preview-file] must open #ide-inspector-pane');
    assert.ok(
      v59InteractiveProbe.inspSubPath.includes('js/app.js') && !v59InteractiveProbe.inspSubPath.includes('slow'),
      `Stale slow.js / slow2.js responses must be discarded even on cache hits; got "${v59InteractiveProbe.inspSubPath}"`
    );
    assert.strictEqual(v59InteractiveProbe.focusedCodeLines, 5, `Expected 5 highlighted lines (#L10-L14), got ${v59InteractiveProbe.focusedCodeLines}`);
    assert.strictEqual(v59InteractiveProbe.envBlockedOk, true, 'Sensitive .env file preview must return 403 error and render 0 source rows');
    assert.strictEqual(v59InteractiveProbe.diffRendered, true, 'Diff mode in Split Inspector must render gitDiff hunks');
    assert.strictEqual(v59InteractiveProbe.agentsTabRendered, true, 'Side Agents tab in Split Inspector must render live subagent/task cards');
    assert.strictEqual(v59InteractiveProbe.cpOpenedByOutline, true, 'Clicking checkpoint in Outline tab must auto-expand .vs-checkpoint-divider');
    assert.strictEqual(v59InteractiveProbe.desktopOverflowX, 0, 'Desktop Split Inspector must cause 0px horizontal overflow');
    assert.strictEqual(v59InteractiveProbe.titleAttrsCount, 0, 'Zero [title] attributes allowed anywhere in v59 DOM');

    // Mobile bottom-sheet Inspector geometry + Negative #4: PIN-lock blocks Ctrl+I and [data-preview-file]
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 375, height: 812, deviceScaleFactor: 3, mobile: true },
      sessionId
    );
    const v59MobileAndPinProbe = await evalJs(`(async () => {
      await new Promise((r) => setTimeout(r, 30));
      const mobileOverflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      const inspRect = document.getElementById('ide-inspector-pane')?.getBoundingClientRect();
      const fitsMobileViewport = Boolean(inspRect && inspRect.width <= 376 && inspRect.bottom <= 813);

      // Mobile Back/popstate closes #ide-inspector-pane bottom sheet first without switching away from chat tab
      window.dispatchEvent(new PopStateEvent('popstate', { state: { theoTab: 'pulse' } }));
      await new Promise((r) => setTimeout(r, 20));
      const popstateClosedSheetOnly =
        document.getElementById('ide-inspector-pane')?.hidden === true &&
        document.getElementById('view-chat')?.classList.contains('active') === true;

      // Simulate active PIN lock and verify Ctrl+I + [data-preview-file] are completely blocked
      const pinOverlay = document.getElementById('pin-overlay');
      if (pinOverlay) pinOverlay.hidden = false;

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true, cancelable: true }));
      document.querySelector('#chat-stream .md-file-chip[data-preview-file]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const blockedWhilePinLocked = document.getElementById('ide-inspector-pane')?.hidden === true;

      if (pinOverlay) pinOverlay.hidden = true;
      return { mobileOverflowX, fitsMobileViewport, popstateClosedSheetOnly, blockedWhilePinLocked };
    })()`);

    assert.strictEqual(v59MobileAndPinProbe.mobileOverflowX, 0, 'Mobile bottom-sheet Inspector must have 0px horizontal overflow');
    assert.strictEqual(v59MobileAndPinProbe.fitsMobileViewport, true, 'Mobile bottom-sheet Inspector must fit cleanly inside 375x812 viewport');
    assert.strictEqual(v59MobileAndPinProbe.popstateClosedSheetOnly, true, 'Mobile popstate must close Inspector bottom sheet first without switching tabs');
    assert.strictEqual(v59MobileAndPinProbe.blockedWhilePinLocked, true, 'Ctrl+I and [data-preview-file] must be blocked while #pin-overlay is active');
    console.log('[PASS] Adversarial #10: v59 4-Palette Switcher, Sidebar Questions/Agents, Compacted Thinking/Checkpoints, Split Inspector, Race Cancellation & PIN Guards verified');

    // -------------------------------------------------------------------------
    // Adversarial Check #11: v60 Calm Chromatics, De-Duplication, 31-Step
    // Change-Set Compaction, @L Quote Line, 5 Native Studio Lenses (Code, Git,
    // Canvas Data Grid/Sandbox/Skills, Checks & Error Lens), Parallel Split-Watch
    // & Negative Security Assertions
    // -------------------------------------------------------------------------
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await evalJs(`(() => {
      // Seed a 31-step turn with Markdown table + HTML snippet on sess-alpha before Page.navigate hydration
      const cacheRaw = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const alphaRow = (cacheRaw.state?.rows || []).find((r) => r.id === 'sess-alpha');
      if (alphaRow) alphaRow.status = 'working';
      const stepCalls = Array.from({ length: 31 }, (_, i) => ({
        id: 'tc-31-' + i,
        kind: i % 5 === 0 ? 'edit' : 'read',
        label: i % 5 === 0 ? 'Edited' : 'Analyzed',
        file: i % 5 === 0 ? 'js/app.js' : 'css/theo.css',
        relPath: i % 5 === 0 ? 'js/app.js' : 'css/theo.css',
        addedLines: i % 5 === 0 ? 7 : 0,
        removedLines: i % 5 === 0 ? 2 : 0,
        summary: 'Step ' + (i + 1)
      }));
      cacheRaw.threads = cacheRaw.threads || {};
      cacheRaw.threads['sess-alpha'] = {
        id: 'sess-alpha',
        provider: 'antigravity',
        title: 'Alpha 31-Step Studio Session',
        folder: 'theo',
        messages: [
          { id: 'u-v60', role: 'user', createdAt: new Date(Date.now() - 40000).toISOString(), text: 'Upgrade THEO Studio Lenses' },
          {
            id: 'a-v60',
            role: 'assistant',
            createdAt: new Date().toISOString(),
            text: 'Here is the capability matrix:\\n\\n| Lens | Replaces | Status |\\n| --- | --- | --- |\\n| Git Lens | GitLens & PRs | Active |\\n| Canvas | Data Grid & Live Server | Active |\\n\\n\`\`\`html\\n<div class="demo-card">Hello Studio Canvas</div>\\n\`\`\`',
            toolCalls: stepCalls
          }
        ]
      };
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(cacheRaw));
    })()`);

    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 650));

    const v60Probe = await evalJs(`(async () => {
      document.querySelector('[data-tab="analytics"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const bridgeInp = document.getElementById('input-custom-bridge');
      if (bridgeInp) {
        bridgeInp.value = location.origin;
        document.getElementById('btn-save-bridge')?.click();
        await new Promise((r) => setTimeout(r, 40));
      }

      document.getElementById('btn-sidebar-brand')?.click();
      await new Promise((r) => setTimeout(r, 30));

      // 1. Calm Chromatics & De-Duplication checks
      const pushBadge = document.getElementById('rail-push-badge');
      const pushBadgeBg = pushBadge ? getComputedStyle(pushBadge).backgroundColor : '';
      const stopSendBtn = document.getElementById('composer-send-btn');
      stopSendBtn?.classList.add('is-stop');
      const stopBtnBg = stopSendBtn ? getComputedStyle(stopSendBtn).backgroundImage + ' ' + getComputedStyle(stopSendBtn).backgroundColor : '';
      const sessionsNavBadgeGone = document.getElementById('badge-sessions') === null;
      const workspacesNavBadgeDisp = getComputedStyle(document.getElementById('badge-workspaces')).display;

      const betaTabDots = document.querySelectorAll('#ide-editor-tabs [data-editor-tab-id="sess-beta"] .ide-dot').length;
      document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-alpha"]')?.click();
      await new Promise((r) => setTimeout(r, 45));

      // Verify single Stop button rule when running with empty draft
      const inp = document.getElementById('composer-input');
      if (inp) {
        inp.value = '';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const headerStopHiddenWhenEmptyDraft = document.getElementById('btn-chat-stop')?.hidden === true;
      const composerStopShownWhenRunning = document.getElementById('composer-send-btn')?.classList.contains('is-stop') === true;

      // Verify 31-step turn starts compacted (open === false) and renders .turn-changeset-strip
      const toolsDetails = document.querySelector('#chat-stream details.tools-details');
      const toolsCollapsedByDefault = Boolean(toolsDetails && toolsDetails.open === false);
      const changeSetChip = document.querySelector('#chat-stream .turn-changeset-strip .turn-cs-chip[data-preview-file="js/app.js"]');
      const hasChangeSetStrip = Boolean(changeSetChip);

      // Click Change-Set chip -> opens Split Inspector in Diff mode
      changeSetChip?.click();
      await new Promise((r) => setTimeout(r, 50));
      const diffOpenedFromChip = Boolean(document.querySelector('#ide-inspector-body .insp-diff-pre'));

      // Switch to Source mode & test @L Quote Line button
      document.querySelector('#ide-inspector-subbar [data-insp-view-mode="source"]')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const quoteLineBtn = document.querySelector('#ide-inspector-body [data-quote-line="js/app.js#L1"]');
      quoteLineBtn?.click();
      await new Promise((r) => setTimeout(r, 25));
      const quotedInComposer = String(document.getElementById('composer-input')?.value || '').includes('@js/app.js#L1');

      // 2. Test Built-in Git Tab (3-Tab Functional Inspector)
      document.querySelector('#ide-inspector-pane [data-insp-tab="git"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const gitFilesRendered = document.querySelectorAll('#ide-inspector-body .studio-git-file-row').length >= 2;
      document.querySelector('#ide-inspector-subbar [data-git-prompt-action="commit"]')?.click();
      const gitCommitPrompted = String(document.getElementById('composer-input')?.value || '').includes('Summarize all uncommitted');

      // 3. Verify retired Canvas/Lens bar are gone and Files & Preview tab holds file chips
      const studioLensGone = document.getElementById('studio-lens-bar') === null;
      const canvasTabGone = document.querySelector('#ide-inspector-tabs [data-insp-tab="canvas"]') === null;
      document.querySelector('#ide-inspector-pane [data-insp-tab="files"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const filesTabHasChips = document.querySelectorAll('#ide-inspector-body .insp-file-pills [data-preview-file]').length >= 1;

      // 4. Test Built-in Tasks & Outline Checks + Negative Test on unallowlisted checkId + Error Lens Jump
      document.querySelector('#ide-inspector-pane [data-insp-tab="tasks"]')?.click();
      await new Promise((r) => setTimeout(r, 50));
      const hostileCheckRes = await fetch('/api/studio-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: 'theo', checkId: 'rm -rf /' })
      });
      const hostileBlocked403 = hostileCheckRes.status === 403;

      document.querySelector('#ide-inspector-body [data-run-studio-check="syntax:js/app.js"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const diagPill = document.querySelector('#ide-inspector-body .studio-diag-pill[data-preview-file="js/app.js#L12"]');
      const diagRendered = Boolean(diagPill);
      diagPill?.click();
      await new Promise((r) => setTimeout(r, 50));
      const jumpedToLine12 = Boolean(document.querySelector('#ide-inspector-body .insp-code-row.is-hl[data-ln="12"]'));

      // 5. Test Parallel Split-Watch (#btn-split-watch in #chat-more-menu) & Swap
      document.getElementById('btn-chat-more')?.click();
      await new Promise((r) => setTimeout(r, 25));
      document.getElementById('btn-split-watch')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const splitPane = document.getElementById('chat-split-watch-pane');
      const splitWatchOpen = Boolean(splitPane && !splitPane.hidden);
      const splitOverflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      const swapBtn = document.getElementById('btn-split-watch-swap');
      const watchedTarget = swapBtn?.dataset.splitWatchSwap || '';
      swapBtn?.click();
      await new Promise((r) => setTimeout(r, 40));
      const swappedPrimary = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === watchedTarget;
      document.getElementById('btn-split-watch-close')?.click();
      await new Promise((r) => setTimeout(r, 25));

      // 6. Negative Test: PIN-lock blocks actions ([data-quote-line], [data-run-studio-check], #btn-split-watch)
      if (inp) inp.value = '';
      const pinOverlay = document.getElementById('pin-overlay');
      if (pinOverlay) pinOverlay.hidden = false;
      document.getElementById('btn-split-watch')?.click();
      document.querySelector('#ide-inspector-body [data-quote-line="js/app.js#L1"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const blockedByPin =
        document.getElementById('chat-split-watch-pane')?.hidden === true &&
        document.getElementById('composer-input')?.value === '';
      if (pinOverlay) pinOverlay.hidden = true;

      // Leave Inspector on 'git' tab to test reload persistence
      document.querySelector('#ide-inspector-pane [data-insp-tab="git"]')?.click();
      await new Promise((r) => setTimeout(r, 25));

      return {
        pushBadgeBg,
        stopBtnBg,
        sessionsNavBadgeGone,
        workspacesNavBadgeDisp,
        betaTabDots,
        headerStopHiddenWhenEmptyDraft,
        composerStopShownWhenRunning,
        toolsCollapsedByDefault,
        hasChangeSetStrip,
        diffOpenedFromChip,
        quotedInComposer,
        gitFilesRendered,
        gitCommitPrompted,
        studioLensGone,
        canvasTabGone,
        filesTabHasChips,
        hostileBlocked403,
        diagRendered,
        jumpedToLine12,
        splitWatchOpen,
        splitOverflowX,
        swappedPrimary,
        blockedByPin,
        titleAttrsCount: document.querySelectorAll('[title]').length
      };
    })()`);

    // Verify 'git' tab survives reload and mobile Escape closes Split-Watch
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 550));
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 375, height: 812, deviceScaleFactor: 3, mobile: true },
      sessionId
    );
    const v60ReloadAndMobileProbe = await evalJs(`(async () => {
      const savedPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      const gitTabSurvivedReload = savedPrefs.inspectorTab === 'git';
      document.getElementById('btn-split-watch')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const openedOnMobile = document.getElementById('chat-split-watch-pane')?.hidden === false;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((r) => setTimeout(r, 25));
      const closedByEscapeOnMobile = document.getElementById('chat-split-watch-pane')?.hidden === true;
      return { gitTabSurvivedReload, openedOnMobile, closedByEscapeOnMobile };
    })()`);

    assert.ok(!v60Probe.pushBadgeBg.includes('255, 59, 48'), `Push badge must not use harsh neon #FF3B30, got ${v60Probe.pushBadgeBg}`);
    assert.ok(!v60Probe.stopBtnBg.includes('239, 68, 68'), `Stop button must not use harsh neon #EF4444 gradient, got ${v60Probe.stopBtnBg}`);
    assert.strictEqual(v60Probe.sessionsNavBadgeGone, true, 'Removed Activity Bar #badge-sessions must not exist');
    assert.strictEqual(v60Probe.workspacesNavBadgeDisp, 'none', 'Passive #badge-workspaces in sidebar footer must stay hidden');
    assert.strictEqual(v60Probe.betaTabDots, 0, 'Idle/open editor tabs must render 0 colored dots');
    assert.strictEqual(v60Probe.headerStopHiddenWhenEmptyDraft, true, '#btn-chat-stop must hide when composer Stop button is already shown');
    assert.strictEqual(v60Probe.composerStopShownWhenRunning, true, '#composer-send-btn.is-stop must show when session is running');
    assert.strictEqual(v60Probe.toolsCollapsedByDefault, true, '31-step turn must start compacted (tools-details.open === false)');
    assert.strictEqual(v60Probe.hasChangeSetStrip, true, 'Turn must render 1-row .turn-changeset-strip');
    assert.strictEqual(v60Probe.diffOpenedFromChip, true, 'Clicking .turn-cs-chip must open Diff view in Split Inspector');
    assert.strictEqual(v60Probe.quotedInComposer, true, 'Clicking @L button in Code Inspector must quote @file#L in composer');
    assert.strictEqual(v60Probe.gitFilesRendered, true, 'Git tab must render modified working tree files');
    assert.strictEqual(v60Probe.gitCommitPrompted, true, 'Summarize & Commit in Git tab must populate composer prompt');
    assert.strictEqual(v60Probe.studioLensGone, true, '#studio-lens-bar must be removed in Phase 4');
    assert.strictEqual(v60Probe.canvasTabGone, true, 'Retired Canvas tab must be removed in Phase 4');
    assert.strictEqual(v60Probe.filesTabHasChips, true, 'Files & Preview tab must render file chips');
    assert.strictEqual(v60Probe.hostileBlocked403, true, 'Hostile/unlisted checkId must be rejected with HTTP 403');
    assert.strictEqual(v60Probe.diagRendered, true, 'Running studio check must render clickable Error Lens diagnostic pill');
    assert.strictEqual(v60Probe.jumpedToLine12, true, 'Clicking Error Lens diagnostic pill must highlight line 12 in Files & Preview');
    assert.strictEqual(v60Probe.splitWatchOpen, true, 'Clicking Parallel Split-Watch must open #chat-split-watch-pane');
    assert.strictEqual(v60Probe.splitOverflowX, 0, 'Parallel Split-Watch + Inspector must cause 0px horizontal overflow');
    assert.strictEqual(v60Probe.swappedPrimary, true, 'Clicking ⇄ Swap in Split-Watch must swap primary and watched sessions');
    assert.strictEqual(v60Probe.blockedByPin, true, 'PIN lock must block Split-Watch and @L quote actions');
    assert.strictEqual(v60Probe.titleAttrsCount, 0, 'Zero [title] attributes allowed anywhere in v60 DOM');
    assert.strictEqual(v60ReloadAndMobileProbe.gitTabSurvivedReload, true, 'Git inspectorTab must survive page reload');
    assert.strictEqual(v60ReloadAndMobileProbe.openedOnMobile, true, 'Split-Watch must open when triggered');
    assert.strictEqual(v60ReloadAndMobileProbe.closedByEscapeOnMobile, true, 'Escape on mobile (<=900px) must close Split-Watch overlay');
    console.log('[PASS] Adversarial #11: Calm Chromatics, 31-Step Change-Set Compaction, @L Quote, 3-Tab Functional Inspector, Parallel Split-Watch & PIN/403 Guards verified');

    // -------------------------------------------------------------------------
    // Adversarial Check #12: v61 Composer De-clutter (No Direct/Reply pills),
    // Desktop Breadcrumb De-duplication, Interactive Model & Thinking Level
    // Selector (Gemini 4 Argon / Gemini 3.8 Flash + Low|Medium|High), Sidebar
    // Open-Tab Grey Dot (.ide-dot.open), Last-Worked-On Sidebar Ordering,
    // Studio Launchpad, & >= 3 Negative Assertions
    // -------------------------------------------------------------------------
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await evalJs(`(() => {
      // Negative #1 seed: corrupt/hostile selectedModelByProvider & selectedThinkingEffort in localStorage
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.selectedModelByProvider = { antigravity: '<img src=x onerror="window.__XSS=610">', claude: 'invalid-model' };
      prefs.selectedThinkingEffort = { antigravity: 'ultra-bogus', claude: 'bogus' };
      prefs.threadModelConfig = {
        'draft-new-123': { modelId: 'gemini-3.8-flash', effort: 'low', provider: 'antigravity' },
        'sess-corrupt': { modelId: 'bogus-model', effort: 'high', provider: 'antigravity' },
        'sess-beta': { modelId: 'gemini-3.8-flash', effort: 'low', provider: 'antigravity', updatedAt: Date.now() }
      };
      prefs.openEditorTabs = ['sess-alpha'];
      prefs.selectedThreadId = 'sess-alpha';
      prefs.composerMode = 'reply';
      prefs.activeTab = 'chat';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));

      const cache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const now = Date.now();
      cache.state.rows = [
        {
          id: 'sess-alpha',
          title: 'Alpha Newer Session',
          provider: 'antigravity',
          model: 'Gemini 3.1 Pro',
          folder: 'theo',
          status: 'completed',
          open: true,
          at: now - 60000
        },
        {
          id: 'sess-beta',
          title: 'Beta Older Session',
          provider: 'antigravity',
          model: 'Gemini 4 Argon (High)',
          folder: 'isabi-app',
          status: 'completed',
          open: false,
          at: now - 3600000 * 11
        }
      ];
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(cache));
    })()`);

    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 600));

    const v61Probe = await evalJs(`(async () => {
      // 1. Removed redundant bottom composer buttons
      const directToggleGone = document.getElementById('composer-direct-toggle') === null;
      const modePillsGone = document.getElementById('composer-mode-pills') === null;

      // 2. Desktop Single-Control header (#chat-session-select & #chat-model-picker-btn removed; visible .chat-title-row + #chat-session-title)
      const sessionSelectGone = document.getElementById('chat-session-select') === null;
      const headerModelBtnGone = document.getElementById('chat-model-picker-btn') === null;
      const titleRow = document.querySelector('#view-chat .chat-title-row');
      const desktopTitleRowVisible = Boolean(titleRow && getComputedStyle(titleRow).display !== 'none');
      const headerTitleText = document.getElementById('chat-session-title')?.textContent?.trim() || '';

      // Negative #1 verification: hostile model/effort sanitized to 'gemini-4-argon' / 'high' and legacy 'Gemini 3.1 Pro' upgraded to 'Gemini 4 Argon (High)'
      const bootPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      const sanitizedModel = bootPrefs.selectedModelByProvider?.antigravity;
      const sanitizedEffort = bootPrefs.selectedThinkingEffort?.antigravity;
      const draftCfgPurgedOnBoot = !('draft-new-123' in (bootPrefs.threadModelConfig || {})) && !('sess-corrupt' in (bootPrefs.threadModelConfig || {}));
      const initialPillText = document.getElementById('composer-model-label')?.textContent?.trim() || '';

      // 3. Interactive Model & Thinking Level Selector (switch to Gemini 3.8 Flash + Medium via Adjust)
      document.getElementById('composer-model-btn')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const modelPopOpen = document.getElementById('model-picker-popover')?.hidden === false;
      document.querySelector('#model-picker-popover [data-select-ai-model="gemini-3.8-flash"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      document.querySelector('#model-picker-popover [data-toggle-model-effort-bar="1"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      document.querySelector('#model-picker-popover [data-select-ai-effort="medium"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const updatedComposerPill = document.getElementById('composer-model-label')?.textContent?.trim() || '';
      // Escape closes #model-picker-popover
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
      const modelPopClosedByEscape = document.getElementById('model-picker-popover')?.hidden === true;

      // Negative #2: PIN lock blocks model/effort mutation
      const pinOverlay = document.getElementById('pin-overlay');
      if (pinOverlay) pinOverlay.hidden = false;
      document.querySelector('#model-picker-popover [data-select-ai-model="gemini-4-argon"]')?.click();
      document.querySelector('#model-picker-popover [data-select-ai-effort="low"]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      const pillAfterPinBlocked = document.getElementById('composer-model-label')?.textContent?.trim() || '';
      if (pinOverlay) pinOverlay.hidden = true;

      // 4. Sidebar Open-Tab Grey Dot (.ide-dot.open) vs Closed Idle Session (.ide-dot.closed)
      const alphaDot = document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-alpha"] .ide-dot');
      const betaDot = document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-beta"] .ide-dot');
      const openTabHasGreyDot = Boolean(
        alphaDot &&
          alphaDot.classList.contains('open') &&
          getComputedStyle(alphaDot).display !== 'none'
      );
      const closedTabDotHidden = Boolean(
        betaDot &&
          betaDot.classList.contains('closed') &&
          getComputedStyle(betaDot).display === 'none'
      );

      // 5. Sidebar Ordering by Last Worked On: initially sess-alpha (1m ago) is #1 before sess-beta (11h ago)
      const orderBeforeWork = Array.from(
        document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')
      ).map((el) => el.dataset.ideOpenSession);

      // Open sess-beta -> now both sess-alpha and sess-beta are open tabs
      document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-beta"]')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const betaDotAfterOpen = document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-beta"] .ide-dot');
      const betaNowHasGreyDot = Boolean(
        betaDotAfterOpen &&
          betaDotAfterOpen.classList.contains('open') &&
          getComputedStyle(betaDotAfterOpen).display !== 'none'
      );

      // Negative #3: Clicking sidebar [data-close-editor-tab="sess-alpha"] closes sess-alpha tab & removes its grey dot WITHOUT switching active session to sess-alpha
      document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-alpha"] [data-close-editor-tab="sess-alpha"]')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const alphaDotAfterClose = document.querySelector('#ide-sidebar-tree [data-ide-open-session="sess-alpha"] .ide-dot');
      const alphaGreyDotRemovedOnClose = Boolean(
        alphaDotAfterClose && getComputedStyle(alphaDotAfterClose).display === 'none'
      );
      const activeStayedBeta = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'sess-beta';

      // Submit a prompt in sess-beta -> sess-beta is worked on now, so it MUST move to #1 in the sidebar above sess-alpha!
      const compInp = document.getElementById('composer-input');
      if (compInp) {
        compInp.value = 'Verify last-worked-on sidebar ordering';
        document.getElementById('chat-composer-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
      await new Promise((r) => setTimeout(r, 50));
      const orderAfterWork = Array.from(
        document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')
      ).map((el) => el.dataset.ideOpenSession);

      // 6. Click + Antigravity -> opens active draft tab + renders minimal .new-session-launchpad (no starter grid or verbose paragraph)
      document.getElementById('rail-new-agy')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const hasDraftTab = Boolean(document.querySelector('#ide-editor-tabs [data-editor-tab-id="__new__"].active'));
      const hasLaunchpad = Boolean(document.querySelector('#chat-stream .new-session-launchpad'));
      const hasOldVerboseText = Boolean(
        document.getElementById('chat-stream')?.textContent?.includes('Starting a brand-new, unrelated')
      );
      const duplicateStarterCardsCount = document.querySelectorAll(
        '#chat-stream .new-session-launchpad .lp-starter-card, #chat-stream .new-session-launchpad [data-open-lens]'
      ).length;

      return {
        directToggleGone,
        modePillsGone,
        sessionSelectGone,
        headerModelBtnGone,
        desktopTitleRowVisible,
        headerTitleText,
        sanitizedModel,
        sanitizedEffort,
        draftCfgPurgedOnBoot,
        initialPillText,
        modelPopOpen,
        modelPopClosedByEscape,
        updatedComposerPill,
        pillAfterPinBlocked,
        openTabHasGreyDot,
        closedTabDotHidden,
        orderBeforeWork,
        betaNowHasGreyDot,
        alphaGreyDotRemovedOnClose,
        activeStayedBeta,
        orderAfterWork,
        hasDraftTab,
        hasLaunchpad,
        hasOldVerboseText,
        duplicateStarterCardsCount,
        titleAttrsCount: document.querySelectorAll('[title]').length,
        xssTriggered: Boolean(window.__XSS)
      };
    })()`);

    assert.strictEqual(v61Probe.xssTriggered, false, 'Negative #1: Hostile model/effort in localStorage must never trigger XSS');
    assert.strictEqual(v61Probe.directToggleGone, true, '#composer-direct-toggle must be removed from bottom composer');
    assert.strictEqual(v61Probe.modePillsGone, true, '#composer-mode-pills (Reply | + AGY | + Claude) must be removed from bottom composer');
    assert.strictEqual(v61Probe.sessionSelectGone, true, 'Duplicate #chat-session-select dropdown must be removed in Phase 3');
    assert.strictEqual(v61Probe.headerModelBtnGone, true, 'Duplicate #chat-model-picker-btn must be removed from header in Phase 3');
    assert.strictEqual(v61Probe.desktopTitleRowVisible, true, 'Clean .chat-title-row with #chat-session-title must remain visible on desktop (>=1025px)');
    assert.ok(v61Probe.headerTitleText.length > 0, '#chat-session-title must render active session title');
    assert.strictEqual(v61Probe.sanitizedModel, 'gemini-4-argon', 'Negative #1: Invalid stored model ID must sanitize to gemini-4-argon');
    assert.strictEqual(v61Probe.sanitizedEffort, 'high', 'Negative #1: Invalid stored thinking effort must sanitize to high');
    assert.strictEqual(v61Probe.draftCfgPurgedOnBoot, true, 'Corrupt or draft-new-* threadModelConfig entries must be purged on boot');
    assert.strictEqual(v61Probe.initialPillText, 'Gemini 4 Argon (High)', 'Legacy Gemini 3.1 Pro must upgrade to Gemini 4 Argon (High)');
    assert.strictEqual(v61Probe.modelPopOpen, true, 'Clicking #composer-model-btn must open #model-picker-popover');
    assert.strictEqual(v61Probe.modelPopClosedByEscape, true, 'Escape must close #model-picker-popover');
    assert.strictEqual(v61Probe.updatedComposerPill, 'Gemini 3.8 Flash (Medium)', 'Selecting Gemini 3.8 Flash + Medium must update #composer-model-label');
    assert.strictEqual(v61Probe.pillAfterPinBlocked, 'Gemini 3.8 Flash (Medium)', 'Negative #2: PIN lock must block model/effort changes');
    assert.strictEqual(v61Probe.openTabHasGreyDot, true, 'Open idle tab in sidebar must display subtle grey dot (.ide-dot.open)');
    assert.strictEqual(v61Probe.closedTabDotHidden, true, 'Closed idle session in sidebar must hide dot (.ide-dot.closed)');
    assert.strictEqual(v61Probe.orderBeforeWork[0], 'sess-alpha', `Expected newer sess-alpha first before work, got ${JSON.stringify(v61Probe.orderBeforeWork)}`);
    assert.strictEqual(v61Probe.betaNowHasGreyDot, true, 'Opening sess-beta tab must immediately show .ide-dot.open in sidebar');
    assert.strictEqual(v61Probe.alphaGreyDotRemovedOnClose, true, 'Negative #3: Closing sess-alpha tab from sidebar must remove its grey dot');
    assert.strictEqual(v61Probe.activeStayedBeta, true, 'Negative #3: Clicking sidebar close-tab button must not open that row');
    assert.strictEqual(v61Probe.orderAfterWork[0], 'sess-beta', `Expected newly worked-on sess-beta to move to #1 in sidebar, got ${JSON.stringify(v61Probe.orderAfterWork)}`);
    assert.strictEqual(v61Probe.hasDraftTab, true, '+ New Session mode must render active draft tab in #ide-editor-tabs');
    assert.strictEqual(v61Probe.hasLaunchpad, true, '+ New Session mode must render minimal .new-session-launchpad');
    assert.strictEqual(v61Probe.hasOldVerboseText, false, 'Redundant verbose New Session paragraph must be gone');
    assert.strictEqual(v61Probe.duplicateStarterCardsCount, 0, 'Duplicate Launchpad starter cards must be removed in Phase 3');
    assert.strictEqual(v61Probe.titleAttrsCount, 0, 'Zero [title] attributes allowed anywhere in v61 DOM');
    console.log('[PASS] Adversarial #12: v61 Composer De-clutter, Desktop Tab De-duplication, Interactive Model & Thinking Level Selector, Sidebar Open-Tab Grey Dot, Last-Worked-On Ordering & 3 Negative Guards verified');

    // -------------------------------------------------------------------------
    // Adversarial Check #13: v62 Proportions (#chat-live-bgtasks aligned with
    // #composer-box, crisp vector .ui-chev SVGs, 1-line #rail-conn-title +
    // 24/7 Daemon), Floating VS Code Model Dropdown (position:fixed, zero
    // clipping, 1-click [data-select-model-combo], MODEL_PLACEHOLDER_M* enum
    // normalization), & >= 3 v62 Negative Assertions
    // -------------------------------------------------------------------------
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    const v62Probe = await evalJs(`(async () => {
      // Seed sess-alpha with live background task + MODEL_PLACEHOLDER_M319 enum to test normalization + #chat-live-bgtasks proportions
      const cache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const now = Date.now();
      const alpha = (cache.state?.rows || []).find((r) => r.id === 'sess-alpha');
      if (alpha) {
        alpha.model = 'MODEL_PLACEHOLDER_M319';
        alpha.status = 'working';
        alpha.backgroundTasks = [
          {
            id: 'task-cf-v62',
            kind: 'task',
            state: 'running',
            summary: 'Deploy to Cloudflare Pages via deploy_cloudflare.py',
            startedAt: now - 8000,
            outputPreview: 'Uploading 58 assets...'
          }
        ];
      }
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      delete prefs.threadModelConfig?.['sess-alpha'];
      prefs.selectedThreadId = 'sess-alpha';
      prefs.composerMode = 'reply';
      prefs.edgeAccessKey = '9'.repeat(64);
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(cache));
      location.reload();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 650));

    const v62DesktopResult = await evalJs(`(async () => {
      // 1. Verify MODEL_PLACEHOLDER_M319 normalized to 'Gemini 3.8 Flash (Medium)'
      const m319HeaderPill = document.getElementById('composer-model-label')?.textContent?.trim() || '';

      // 2. Verify #chat-live-bgtasks is constrained to #composer-box width & left alignment (<= 2px delta)
      const bgBar = document.getElementById('chat-live-bgtasks');
      const compBox = document.getElementById('composer-box');
      const bgRect = bgBar?.getBoundingClientRect();
      const compRect = compBox?.getBoundingClientRect();
      const bgVisible = Boolean(bgBar && !bgBar.hidden && bgRect && bgRect.height > 20);
      const bgWidthMatchesComposer = Boolean(
        bgRect && compRect &&
        Math.abs(bgRect.width - compRect.width) <= 2 &&
        Math.abs(bgRect.left - compRect.left) <= 2 &&
        bgRect.width <= 862
      );

      // 3. Verify crisp vector .ui-chev SVGs and single-line #rail-conn-title + 24/7 Daemon badge
      const vectorChevCount = document.querySelectorAll('svg.ui-chev').length;
      const connTitleEl = document.getElementById('rail-conn-title');
      const connSubEl = document.getElementById('rail-conn-sub');
      const connTitleSingleLine = Boolean(connTitleEl && connTitleEl.clientHeight <= 20);
      const connSubHasDaemon = String(connSubEl?.textContent || '').includes('24/7 Daemon');

      // 4. Verify #model-picker-popover is position:fixed and opens above composer button with 0 clipping
      const pop = document.getElementById('model-picker-popover');
      const compBtn = document.getElementById('composer-model-btn');
      compBtn?.click();
      await new Promise((r) => setTimeout(r, 25));
      const popStyle = pop ? getComputedStyle(pop) : null;
      const popFixed = popStyle?.position === 'fixed';
      const comboItemsCount = pop ? pop.querySelectorAll('.vs-model-menu-item[data-select-model-combo]').length : 0;
      const popRectComp = pop?.getBoundingClientRect();
      const compBtnRect = compBtn?.getBoundingClientRect();
      const anchoredAboveComposer = Boolean(
        pop && !pop.hidden && popRectComp && compBtnRect &&
        popRectComp.bottom <= compBtnRect.top + 4 &&
        popRectComp.top >= 4
      );

      // 1-click VS Code model combo selection: 'gemini-4-argon:low'
      pop?.querySelector('[data-select-model-combo="gemini-4-argon:low"]')?.click();
      await new Promise((r) => setTimeout(r, 25));
      const autoClosedAfterCombo = pop?.hidden === true;
      const compLabelAfterCombo = document.getElementById('composer-model-label')?.textContent?.trim() || '';

      // Negative #1: Inject hostile/bogus [data-select-model-combo] and click it -> must NOT mutate state or execute XSS
      const bogusCombo = document.createElement('button');
      bogusCombo.setAttribute('data-select-model-combo', '<img src=x onerror="window.__XSS=620">:bogus');
      document.body.appendChild(bogusCombo);
      bogusCombo.click();
      bogusCombo.remove();
      await new Promise((r) => setTimeout(r, 20));
      const pillAfterHostileCombo = document.getElementById('composer-model-label')?.textContent?.trim() || '';

      // Negative #2: PIN lock blocks [data-select-model-combo]
      const pinOverlay = document.getElementById('pin-overlay');
      if (pinOverlay) pinOverlay.hidden = false;
      pop?.querySelector('[data-select-model-combo="gemini-3.8-flash:high"]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      const pillAfterPinCombo = document.getElementById('composer-model-label')?.textContent?.trim() || '';
      if (pinOverlay) pinOverlay.hidden = true;

      // Leave popover open for Negative #3 narrow viewport clamping test
      compBtn?.click();
      await new Promise((r) => setTimeout(r, 20));
      const headDisplay = pop?.querySelector('.vs-model-menu-head')
        ? getComputedStyle(pop.querySelector('.vs-model-menu-head')).display
        : '';
      const checkGutterWidth = pop?.querySelector('.vs-model-item-check')
        ? getComputedStyle(pop.querySelector('.vs-model-item-check')).width
        : '';
      const collapsedGroupChevTransform = document.querySelector('.ide-tree-group.collapsed .ide-chevron-sm .ui-chev')
        ? getComputedStyle(document.querySelector('.ide-tree-group.collapsed .ide-chevron-sm .ui-chev')).transform
        : 'none';

      return {
        m319HeaderPill,
        bgVisible,
        bgWidthMatchesComposer,
        vectorChevCount,
        connTitleSingleLine,
        connSubHasDaemon,
        popFixed,
        comboItemsCount,
        anchoredAboveComposer,
        autoClosedAfterCombo,
        compLabelAfterCombo,
        pillAfterHostileCombo,
        pillAfterPinCombo,
        headDisplay,
        checkGutterWidth,
        collapsedGroupChevTransform,
        xssTriggered: Boolean(window.__XSS),
        titleAttrsCount: document.querySelectorAll('[title]').length
      };
    })()`);

    // Negative #3: Resize to 320x568 with #model-picker-popover open -> must clamp inside 320px viewport with 0px overflow
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 320, height: 568, deviceScaleFactor: 2, mobile: true },
      sessionId
    );
    const v62NarrowClamp = await evalJs(`(async () => {
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => setTimeout(r, 30));
      const pop = document.getElementById('model-picker-popover');
      const rect = pop?.getBoundingClientRect();
      const clampedIn320 = Boolean(rect && rect.left >= 4 && rect.right <= 316 && rect.bottom <= 564);
      const docOverflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const composerExpandedAfterEsc = document.getElementById('composer-model-btn')?.getAttribute('aria-expanded');
      return { clampedIn320, docOverflowX, composerExpandedAfterEsc };
    })()`);

    assert.strictEqual(v62DesktopResult.xssTriggered, false, 'v62 Negative #1: Hostile data-select-model-combo must never execute XSS');
    assert.strictEqual(v62DesktopResult.m319HeaderPill, 'Gemini 3.8 Flash (Medium)', 'MODEL_PLACEHOLDER_M319 must normalize to Gemini 3.8 Flash (Medium)');
    assert.strictEqual(v62DesktopResult.bgVisible, true, '#chat-live-bgtasks must be visible when session has running background tasks');
    assert.strictEqual(v62DesktopResult.bgWidthMatchesComposer, true, '#chat-live-bgtasks width and left edge must match #composer-box within <=2px (max 860px)');
    assert.ok(v62DesktopResult.vectorChevCount >= 8, `Expected >=8 crisp vector .ui-chev SVGs in DOM, got ${v62DesktopResult.vectorChevCount}`);
    assert.strictEqual(v62DesktopResult.connTitleSingleLine, true, '#rail-conn-title ("Theo Laptop · WS 1ms") must stay on 1 line without wrapping');
    assert.strictEqual(v62DesktopResult.connSubHasDaemon, true, '#rail-conn-sub must indicate 24/7 Daemon continuity');
    assert.strictEqual(v62DesktopResult.popFixed, true, '#model-picker-popover must use position:fixed so it is never clipped by #view-chat');
    assert.strictEqual(v62DesktopResult.comboItemsCount, 6, 'Antigravity VS Code model menu must list all 6 model+thinking combinations');
    assert.strictEqual(v62DesktopResult.anchoredAboveComposer, true, 'Model menu opened from composer must anchor cleanly above #composer-model-btn');
    assert.strictEqual(v62DesktopResult.autoClosedAfterCombo, true, '1-click [data-select-model-combo] must select and close menu immediately');
    assert.strictEqual(v62DesktopResult.compLabelAfterCombo, 'Gemini 4 Argon (Low)', '1-click combo must update #composer-model-label to Gemini 4 Argon (Low)');
    assert.strictEqual(v62DesktopResult.pillAfterHostileCombo, 'Gemini 4 Argon (Low)', 'v62 Negative #1: Bogus/hostile combo must be rejected without mutating selection');
    assert.strictEqual(v62DesktopResult.pillAfterPinCombo, 'Gemini 4 Argon (Low)', 'v62 Negative #2: PIN lock must block [data-select-model-combo] clicks');
    assert.strictEqual(v62DesktopResult.headDisplay, 'flex', '.vs-model-menu-head must render as display:flex');
    assert.strictEqual(v62DesktopResult.checkGutterWidth, '14px', '.vs-model-item-check must reserve a 14px check gutter');
    assert.strictEqual(v62DesktopResult.collapsedGroupChevTransform, 'none', 'Collapsed sidebar group chevron must not be double-rotated by CSS');
    assert.strictEqual(v62DesktopResult.titleAttrsCount, 0, 'Zero [title] attributes allowed anywhere in v62 DOM');
    assert.strictEqual(v62NarrowClamp.clampedIn320, true, 'v62 Negative #3: Fixed model menu must clamp inside 320px viewport on resize');
    assert.strictEqual(v62NarrowClamp.docOverflowX, 0, 'v62 Negative #3: 0px horizontal overflow at 320px with model menu open');
    assert.strictEqual(v62NarrowClamp.composerExpandedAfterEsc, 'false', '#composer-model-btn aria-expanded must reset to false on close');
    console.log('[PASS] Adversarial #13: v62 Constrained #chat-live-bgtasks Proportions, Vector .ui-chev SVGs, Floating VS Code Model Dropdown, MODEL_PLACEHOLDER_M* Parity & 3 Negative Guards verified');

    // ---------------------------------------------------------------------------
    // Adversarial Check #14: v63 VS Code-Grade Interactive Thinking & Execution Mode
    // (Live Activity Shimmer Bar + 6-Dot Step Rail, Zero Empty .turn-changeset-strip,
    // Rich Markdown Thought Steps, Clean ✂ compact Pill, User Context/Attachment Chips,
    // Interactive Step-Kind Filter Pills & >= 3 Negative Assertions)
    // ---------------------------------------------------------------------------
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    const v63Result = await evalJs(`(async () => {
      window.__XSS_V63 = false;
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const state = rawCache.state || {};
      const rows = Array.isArray(state.rows) ? state.rows : [];
      const targetRow = rows.find((r) => r && r.id === 'sess-alpha') || rows[0];
      const targetId = targetRow ? targetRow.id : 'sess-alpha';
      if (targetRow) {
        targetRow.status = 'working';
        targetRow.dot = 'running';
      }
      rawCache.threads = rawCache.threads || {};
      rawCache.threads[targetId] = {
        id: targetId,
        provider: 'antigravity',
        title: 'Theo Avatar Redesign and Upgrade',
        status: 'working',
        liveActivity: {
          active: true,
          verb: 'Reading',
          target: 'core3d.js',
          file: 'core3d.js',
          relPath: 'js/core3d.js',
          lineRange: 'L1-L120',
          kind: 'read',
          stepCount: 3
        },
        messages: [
          {
            id: 'u-compact-1',
            role: 'user',
            createdAt: new Date(Date.now() - 300000).toISOString(),
            text: '/compact'
          },
          {
            id: 'cp-compact-1',
            role: 'checkpoint',
            createdAt: new Date(Date.now() - 290000).toISOString(),
            text: '# Resuming from a compaction\\nYou are continuing work on the task described above, but your prior context was compacted.\\n# Task Overview\\nAuditing SAPI grammar confidence and 3D avatar ear geometry.'
          },
          {
            id: 'u-ctx-1',
            role: 'user',
            createdAt: new Date(Date.now() - 240000).toISOString(),
            text: '[LIVE WORKSTATION CONTEXT — 09/11/2026, 19:25]\\n• Active Screen Window: VS Code\\n• Focused IDE Session: THEO\\n\\nthere are still many issues with thinking mode<img src=x onerror="window.__XSS_V63=true">\\n\\n[Attached Files saved on workstation]:\\n- Code-192516.png: \\'C:\\\\Users\\\\hbdei\\\\.claude\\\\theo-uploads\\\\Code-192516.png\\''
          },
          {
            id: 'a-live-work-1',
            role: 'assistant',
            createdAt: new Date(Date.now() - 15000).toISOString(),
            startedAt: new Date(Date.now() - 15000).toISOString(),
            status: 'RUNNING',
            text: '',
            thinking: 'Auditing **SAPI grammar** in \`TheoAvatarHost.cs\` and \`core3d.js\` <img src=x onerror="window.__XSS_V63=true">',
            thinkingDurationSec: 6,
            thoughtBlocks: [
              {
                id: 'th-v63-1',
                text: 'Inspecting **SAPI confidence** in \`TheoAvatarHost.cs\` <script>window.__XSS_V63=true</script>',
                durationSec: 3
              },
              {
                id: 'th-v63-2',
                text: 'Checking ear mesh geometry in \`core3d.js\` <img src=x onerror="window.__XSS_V63=true">',
                durationSec: 3
              }
            ],
            totalTurnTools: 3,
            toolCalls: [
              {
                id: 'tc-r1',
                name: 'read_file',
                kind: 'read',
                label: 'Viewed',
                file: 'TheoAvatarHost.cs',
                relPath: 'TheoAvatarHost.cs',
                summary: 'Read TheoAvatarHost.cs'
              },
              {
                id: 'tc-c1',
                name: 'run_command',
                kind: 'cmd',
                label: 'Ran command',
                command: 'dotnet build',
                summary: 'dotnet build'
              },
              {
                id: 'tc-r2',
                name: 'read_file',
                kind: 'read',
                label: 'Viewed',
                file: 'core3d.js',
                relPath: 'js/core3d.js',
                lineRange: 'L1-L120',
                summary: 'Read core3d.js (L1-L120)'
              }
            ]
          }
        ]
      };
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.activeTab = 'chat';
      prefs.selectedThreadId = targetId;
      prefs.composerMode = 'reply';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      location.reload();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 650));

    const v63Verify = await evalJs(`(async () => {
      // Negative #1: Zero .turn-changeset-strip when working turn has only read/cmd steps (0 edited files)
      const changeSetCountOnReadOnlyTurn = document.querySelectorAll('#chat-stream .turn-changeset-strip').length;

      // Live Activity Bar & 6-Dot Vertical Step Rail
      const liveBar = document.querySelector('#chat-stream .vs-live-activity-bar[data-toggle-live-trace]');
      const railDotsCount = document.querySelectorAll('#chat-stream .vs-live-step-rail .vs-rail-dot').length;
      const liveVerbText = document.querySelector('#chat-stream .vs-live-verb')?.textContent?.trim() || '';
      const liveTargetText = document.querySelector('#chat-stream .vs-live-target-chip')?.textContent?.trim() || '';
      const hasElapsedBadge = Boolean(document.querySelector('#chat-stream .vs-live-elapsed[data-live-elapsed-start]'));

      // Clean ✂ compact checkpoint pill (stripped of "# Resuming from a compaction")
      const cpPillText = document.querySelector('#chat-stream .vs-checkpoint-pill')?.textContent?.replace(/\\s+/g, ' ').trim() || '';
      const hasCompactBadge = Boolean(document.querySelector('#chat-stream .vs-compact-badge'));
      const strippedBoilerplate = !cpPillText.includes('Resuming from a compaction') && !cpPillText.includes('continuing work on the task');

      // Clean User Bubble Context & Attachment Chips & /compact command pill
      const hasCompactCmdPill = Boolean(document.querySelector('#chat-stream .user-compact-cmd-pill'));
      const userCtxDetails = document.querySelector('#chat-stream details.user-ctx-chip');
      const userCtxCollapsedByDefault = Boolean(userCtxDetails && userCtxDetails.open === false);
      const userAttachChipText = document.querySelector('#chat-stream .user-attach-chip')?.textContent?.trim() || '';

      // Rich Markdown inside .vs-thought-step-text.md-rich
      const thoughtRichStrong = Boolean(document.querySelector('#chat-stream .vs-thought-step-text.md-rich strong'));
      const thoughtRichCode = Boolean(document.querySelector('#chat-stream .vs-thought-step-text.md-rich code'));

      // Clicking live activity bar toggles open both thinking & tools details and sets .is-expanded
      liveBar?.click();
      await new Promise((r) => setTimeout(r, 25));
      const thinkCard = document.querySelector('#chat-stream details.vs-thought-card');
      const toolsCard = document.querySelector('#chat-stream details.tools-details');
      const liveClickOpenedTrace = Boolean(thinkCard?.open && toolsCard?.open && liveBar?.classList.contains('is-expanded'));

      // Check Tasks & Outline tab in Split Inspector strips [LIVE WORKSTATION CONTEXT] & "# Resuming from a compaction"
      if (document.getElementById('ide-inspector-pane')?.hidden) {
        document.getElementById('btn-toggle-inspector')?.click();
        await new Promise((r) => setTimeout(r, 25));
      }
      const tasksTabBtn = document.querySelector('#ide-inspector-pane [data-insp-tab="tasks"]');
      tasksTabBtn?.click();
      await new Promise((r) => setTimeout(r, 25));
      const outlineText = document.getElementById('ide-inspector-body')?.textContent || '';
      const outlineClean =
        outlineText.includes('Prompt #') &&
        !outlineText.includes('LIVE WORKSTATION CONTEXT') &&
        !outlineText.includes('Resuming from a compaction');

      // Interactive Step-Kind Filter Pills (All / Reads / Cmds)
      const cmdFilterBtn = document.querySelector('#chat-stream [data-step-kind-filter="cmd"]');
      cmdFilterBtn?.click();
      await new Promise((r) => setTimeout(r, 20));
      const visibleStepsWhenCmd = Array.from(document.querySelectorAll('#chat-stream .code-step-card')).filter((el) => !el.hidden).length;
      const allFilterBtn = document.querySelector('#chat-stream [data-step-kind-filter="all"]');
      allFilterBtn?.click();
      await new Promise((r) => setTimeout(r, 20));
      const visibleStepsWhenAll = Array.from(document.querySelectorAll('#chat-stream .code-step-card')).filter((el) => !el.hidden).length;

      // Negative #3: PIN-lock quarantine blocks [data-step-kind-filter] & [data-toggle-live-trace]
      const pinOverlay = document.getElementById('pin-overlay');
      if (pinOverlay) pinOverlay.hidden = false;
      document.documentElement.classList.add('pin-locked-boot');
      cmdFilterBtn?.click();
      const visibleDuringPinLock = Array.from(document.querySelectorAll('#chat-stream .code-step-card')).filter((el) => !el.hidden).length;
      if (pinOverlay) pinOverlay.hidden = true;
      document.documentElement.classList.remove('pin-locked-boot');

      const docOverflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      const titleAttrsCount = document.querySelectorAll('[title]').length;

      return {
        changeSetCountOnReadOnlyTurn,
        hasLiveBar: Boolean(liveBar),
        railDotsCount,
        liveVerbText,
        liveTargetText,
        hasElapsedBadge,
        hasCompactBadge,
        strippedBoilerplate,
        hasCompactCmdPill,
        userCtxCollapsedByDefault,
        userAttachChipText,
        thoughtRichStrong,
        thoughtRichCode,
        liveClickOpenedTrace,
        outlineClean,
        visibleStepsWhenCmd,
        visibleStepsWhenAll,
        visibleDuringPinLock,
        xssTriggered: Boolean(window.__XSS_V63),
        docOverflowX,
        titleAttrsCount
      };
    })()`);

    assert.strictEqual(v63Verify.changeSetCountOnReadOnlyTurn, 0, 'v63 Negative #1: Read/cmd-only working turn must NOT render an empty .turn-changeset-strip box');
    assert.strictEqual(v63Verify.xssTriggered, false, 'v63 Negative #2: Hostile HTML in markdown thought blocks and user workstation context must never execute');
    assert.strictEqual(v63Verify.hasLiveBar, true, 'Active working turn must render VS Code .vs-live-activity-bar');
    assert.strictEqual(v63Verify.railDotsCount, 6, 'Active working turn must render 6-dot .vs-live-step-rail');
    assert.strictEqual(v63Verify.liveVerbText, 'Reading', 'Live activity bar must show progressive verb "Reading"');
    assert.ok(v63Verify.liveTargetText.includes('core3d.js'), `Expected liveTargetText to include core3d.js, got ${v63Verify.liveTargetText}`);
    assert.strictEqual(v63Verify.hasElapsedBadge, true, 'Live activity bar must render [data-live-elapsed-start] ticker');
    assert.strictEqual(v63Verify.hasCompactBadge, true, 'Checkpoint divider must render VS Code ✂ compact badge');
    assert.strictEqual(v63Verify.strippedBoilerplate, true, 'Checkpoint pill must strip "# Resuming from a compaction" boilerplate');
    assert.strictEqual(v63Verify.hasCompactCmdPill, true, '/compact user turn must render as .user-compact-cmd-pill');
    assert.strictEqual(v63Verify.userCtxCollapsedByDefault, true, '[LIVE WORKSTATION CONTEXT] must compact into a collapsed-by-default <details.user-ctx-chip>');
    assert.ok(v63Verify.userAttachChipText.includes('Code-192516.png'), 'Attached workstation file must render as compact .user-attach-chip');
    assert.strictEqual(v63Verify.thoughtRichStrong, true, 'Thought step text must render rich markdown <strong>');
    assert.strictEqual(v63Verify.thoughtRichCode, true, 'Thought step text must render rich markdown <code>');
    assert.strictEqual(v63Verify.liveClickOpenedTrace, true, 'Clicking .vs-live-activity-bar must expand thinking & tool steps and set .is-expanded');
    assert.strictEqual(v63Verify.outlineClean, true, 'Split Inspector Outline tab must strip [LIVE WORKSTATION CONTEXT] and compaction boilerplate');
    assert.strictEqual(v63Verify.visibleStepsWhenCmd, 1, 'Clicking [data-step-kind-filter="cmd"] must filter to the 1 command step');
    assert.strictEqual(v63Verify.visibleStepsWhenAll, 3, 'Clicking [data-step-kind-filter="all"] must restore all 3 steps');
    assert.strictEqual(v63Verify.visibleDuringPinLock, 3, 'v63 Negative #3: PIN lock must block [data-step-kind-filter] clicks');
    assert.strictEqual(v63Verify.docOverflowX, 0, '0px horizontal overflow on v63 Chat view');
    assert.strictEqual(v63Verify.titleAttrsCount, 0, 'Zero [title] attributes allowed in v63 DOM');
    console.log('[PASS] Adversarial #14: v63 VS Code-Grade Interactive Thinking & Execution Mode, Live Activity Shimmer Bar, Rich Thought Markdown, Compact Checkpoint/Context Chips & 3 Negative Guards verified');

    // Adversarial Check #15: v66 One-Tap Fleet Claude Permission Mode selector (Bypass | Auto | Plan) across Settings, Pulse, IDE Sidebar, #conn-modal, ⌘K & /mode-*, Store ack/rev anti-revert, rapid double-tap race guard, offline outbox dedup, & PIN-lock block
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false },
      sessionId
    );
    const v66Probe = await evalJs(`(async () => {
      const origFetch = window.fetch;
      const storePosts = [];
      let releaseFirstPost = null;

      // Seed paired Edge credentials pointing to a mock in-page store (intercepted before network)
      const prefsInit = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefsInit.edgeAccessKey = 'a'.repeat(64);
      prefsInit.edgeRelayUrl = 'wss://mock-edge.example.invalid/ws';
      prefsInit.activeTab = 'analytics';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefsInit));
      localStorage.removeItem('theo_remote_outbox_v1');

      // Navigate fresh to hydrate paired config cleanly under headless quarantine
      return true;
    })()`);
    assert.strictEqual(v66Probe, true);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 550));

    const v66Run = await evalJs(`(async () => {
      const origFetch = window.fetch;
      const storePatches = [];
      const localApiCalls = [];
      let lastConflictExpectedRev = null;
      let highestMockRev = 10;
      let shouldFailNetwork = false;
      let slowAutoPromise = null;
      let releaseSlowAuto = null;

      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.fetch = async (url, init) => {
        const uStr = String(url || '');
        if (uStr.endsWith('/store')) {
          if (shouldFailNetwork) {
            throw new Error('simulated_offline');
          }
          const body = JSON.parse(init?.body || '{}');
          if (body.op === 'patch' && body.patch?.claude_permission_mode) {
            const pObj = body.patch.claude_permission_mode;
            const pMode = pObj.defaultMode;
            storePatches.push(pMode);
            if (window.__SIMULATE_CAS_CONFLICT) {
              lastConflictExpectedRev = pObj.expectedRev;
              highestMockRev = Math.max(highestMockRev, 25);
              return new Response(
                JSON.stringify({
                  ok: true,
                  serverTime: Date.now(),
                  claude_permission_mode: {
                    defaultMode: 'bypassPermissions',
                    rev: 25,
                    updatedAt: Date.now() + 5000,
                    updatedBy: 'Workstation',
                    source: 'theo-hub'
                  }
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            }
            if (pMode === 'auto' && !slowAutoPromise) {
              slowAutoPromise = new Promise((r) => { releaseSlowAuto = r; });
              await slowAutoPromise;
            }
            highestMockRev += 1;
            const rev = highestMockRev;
            return new Response(
              JSON.stringify({
                ok: true,
                serverTime: Date.now(),
                claude_permission_mode: {
                  defaultMode: pMode,
                  rev,
                  updatedAt: Date.now(),
                  updatedBy: 'THEO Remote',
                  source: 'theo-remote'
                }
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ ok: true, docs: {} }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (uStr.endsWith('/api/claude-permission-mode')) {
          const lBody = JSON.parse(init?.body || '{}');
          localApiCalls.push(lBody);
          return new Response(
            JSON.stringify({
              ok: true,
              defaultMode: lBody.defaultMode,
              claudePermissionMode: {
                defaultMode: lBody.defaultMode,
                rev: lBody.rev || 0,
                updatedAt: lBody.updatedAt || Date.now()
              }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(url, init);
      };

      try {
        // 1) Verify selector renders in Settings (#settings-claude-mode-card), Pulse (.quota-card), Desktop IDE Sidebar (.ide-acct-card), and #conn-modal
        document.querySelector('[data-tab="analytics"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const settingsBtns = document.querySelectorAll('#settings-claude-mode-card [data-set-claude-mode]').length;

        document.querySelector('[data-tab="pulse"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const pulseBtns = document.querySelectorAll('#view-pulse .quota-card [data-set-claude-mode]').length;

        document.querySelector('[data-tab="chat"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const sidebarBtns = document.querySelectorAll('#ide-sidebar-accounts [data-set-claude-mode]').length;

        document.getElementById('rail-conn-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const modalBtns = document.querySelectorAll('#conn-modal [data-set-claude-mode]').length;
        document.getElementById('conn-modal-close')?.click();

        // 2) Rapid double-tap race guard: tap Auto (held in-flight) then immediately tap Plan -> Plan must win across all surfaces and Auto's late ack must NOT revert UI
        document.querySelector('[data-tab="analytics"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        document.querySelector('#settings-claude-mode-card [data-set-claude-mode="auto"]')?.click();
        await new Promise((r) => setTimeout(r, 15));
        document.querySelector('#settings-claude-mode-card [data-set-claude-mode="plan"]')?.click();
        await new Promise((r) => setTimeout(r, 15));
        if (releaseSlowAuto) releaseSlowAuto();
        await new Promise((r) => setTimeout(r, 90));

        const activeInSettingsAfterRace = document.querySelector('#settings-claude-mode-card [data-set-claude-mode][aria-pressed="true"]')?.dataset?.setClaudeMode || '';
        const activeInSidebarAfterRace = document.querySelector('#ide-sidebar-accounts [data-set-claude-mode][aria-pressed="true"]')?.dataset?.setClaudeMode || '';
        const storedPrefsAfterRace = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

        // 3) Slash command /mode-bypass switches back to bypassPermissions
        document.querySelector('[data-tab="chat"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const inp = document.getElementById('composer-input');
        inp.focus();
        inp.value = '/mode-bypass';
        inp.setSelectionRange(12, 12);
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 25));
        const slashHasModeBypass = Boolean(document.querySelector('#composer-slash-popover [data-slash-pick="0"]'));
        document.querySelector('#composer-slash-popover [data-slash-pick="0"]')?.click();
        await new Promise((r) => setTimeout(r, 70));
        const activeAfterSlash = document.querySelector('#ide-sidebar-accounts [data-set-claude-mode][aria-pressed="true"]')?.dataset?.setClaudeMode || '';

        // 3b) Stale-expectedRev CAS conflict rejection: Store returns rev=25 ('bypassPermissions') when tapping 'plan' -> UI reconciles immediately to 'bypassPermissions' and never broadcasts 'plan'
        localApiCalls.length = 0;
        window.__SIMULATE_CAS_CONFLICT = true;
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="plan"]')?.click();
        await new Promise((r) => setTimeout(r, 75));
        window.__SIMULATE_CAS_CONFLICT = false;
        const activeAfterConflict = document.querySelector('#ide-sidebar-accounts [data-set-claude-mode][aria-pressed="true"]')?.dataset?.setClaudeMode || '';
        const localCallsDuringConflict = localApiCalls.length;
        const revAfterConflict = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}')?.claudePermissionMode?.rev || 0;

        // 3c) Dual-channel (cloudCfg + local HTTP bridge active simultaneously): 1 tap sends at most 1 /store patch and passes alreadyStored=true locally
        const pDual = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        pDual.connMode = 'local';
        pDual.customBridgeUrl = location.origin;
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(pDual));
        document.getElementById('rail-conn-btn')?.click();
        await new Promise((r) => setTimeout(r, 20));
        document.querySelector('#conn-modal [data-conn-mode="local"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        document.getElementById('conn-modal-close')?.click();
        const patchesBeforeDual = storePatches.length;
        localApiCalls.length = 0;
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="auto"]')?.click();
        await new Promise((r) => setTimeout(r, 85));
        const dualStoreDelta = storePatches.length - patchesBeforeDual;
        const dualLocalAlreadyStored = localApiCalls.length === 0 ? true : Boolean(localApiCalls[0]?.alreadyStored);

        // 4) Offline outbox deduplication: fail network and tap Auto then Plan -> only 1 deduplicated setClaudePermissionMode item in outbox
        shouldFailNetwork = true;
        const origLocalCallBehavior = true;
        window.fetch = async (url, init) => {
          if (shouldFailNetwork) throw new Error('simulated_offline');
          return origFetch(url, init);
        };
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="auto"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="plan"]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        const outboxWhileOffline = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]');
        shouldFailNetwork = false;
        window.fetch = origFetch;

        // 4b) Foreground tap while offline outbox holds an older entry purges outbox immediately, and stale createdAt outbox item never overwrites newer state on online flush
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="bypassPermissions"]')?.click();
        const outboxAfterForegroundPurge = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]');
        await new Promise((r) => setTimeout(r, 75));
        const patchesBeforeStaleFlush = storePatches.length;
        localStorage.setItem(
          'theo_remote_outbox_v1',
          JSON.stringify([
            {
              id: 'cmd-claude-mode',
              type: 'setClaudePermissionMode',
              defaultMode: 'auto',
              createdAt: 1000,
              status: 'pending'
            }
          ])
        );
        window.dispatchEvent(new Event('online'));
        await new Promise((r) => setTimeout(r, 60));
        const activeAfterStaleOutbox =
          document.querySelector('#ide-sidebar-accounts [data-set-claude-mode][aria-pressed="true"]')?.dataset
            ?.setClaudeMode || '';
        const staleFlushPatches = storePatches.length - patchesBeforeStaleFlush;
        localStorage.removeItem('theo_remote_outbox_v1');

        // 4c) Unversioned rev=0 host snapshot with newer updatedAt must NEVER overwrite or poison versioned Store rev (Finding 2)
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="plan"]')?.click();
        await new Promise((r) => setTimeout(r, 80));
        const revAtPlan = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}')?.claudePermissionMode?.rev || 0;
        const origStateFetch = window.fetch;
        window.fetch = async (url, init) => {
          const u = String(url || '');
          if (u.includes('/api/state')) {
            return new Response(
              JSON.stringify({
                ok: true,
                state: {
                  generatedAt: Date.now() + 20000,
                  device: { id: 'host-booting', name: 'BootingHost', role: 'host' },
                  claudePermissionMode: {
                    defaultMode: 'bypassPermissions',
                    rev: 0,
                    updatedAt: Date.now() + 20000,
                    source: 'shared_file'
                  },
                  rows: JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}')?.snapshot?.rows || []
                }
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return origStateFetch(url, init);
        };
        document.getElementById('rail-conn-btn')?.click();
        await new Promise((r) => setTimeout(r, 15));
        document.getElementById('conn-modal-sync-now')?.click();
        await new Promise((r) => setTimeout(r, 85));
        document.getElementById('conn-modal-close')?.click();
        window.fetch = origStateFetch;
        const activeAfterRev0HostSnap =
          document.querySelector('#ide-sidebar-accounts [data-set-claude-mode][aria-pressed="true"]')?.dataset
            ?.setClaudeMode || '';
        const revAfterRev0HostSnap =
          JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}')?.claudePermissionMode?.rev || 0;

        // Restore bypassPermissions before PIN-lock check
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="bypassPermissions"]')?.click();
        await new Promise((r) => setTimeout(r, 75));

        // 5) PIN-lock block: clicking [data-set-claude-mode="plan"] while PIN-locked must NOT change mode
        const pinOverlay = document.getElementById('pin-overlay');
        if (pinOverlay) pinOverlay.hidden = false;
        document.documentElement.classList.add('pin-locked-boot');
        document.querySelector('#ide-sidebar-accounts [data-set-claude-mode="plan"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const activeWhilePinLocked = document.querySelector('#ide-sidebar-accounts [data-set-claude-mode][aria-pressed="true"]')?.dataset?.setClaudeMode || '';
        if (pinOverlay) pinOverlay.hidden = true;
        document.documentElement.classList.remove('pin-locked-boot');

        return {
          settingsBtns,
          pulseBtns,
          sidebarBtns,
          modalBtns,
          storePatches,
          activeInSettingsAfterRace,
          activeInSidebarAfterRace,
          storedRev: storedPrefsAfterRace.claudePermissionMode?.rev || 0,
          slashHasModeBypass,
          activeAfterSlash,
          lastConflictExpectedRev,
          activeAfterConflict,
          localCallsDuringConflict,
          revAfterConflict,
          dualStoreDelta,
          dualLocalAlreadyStored,
          outboxCount: outboxWhileOffline.length,
          outboxMode: outboxWhileOffline[0]?.defaultMode || '',
          outboxPurgedCount: outboxAfterForegroundPurge.length,
          activeAfterStaleOutbox,
          staleFlushPatches,
          revAtPlan,
          activeAfterRev0HostSnap,
          revAfterRev0HostSnap,
          activeWhilePinLocked,
          titlesCount: document.querySelectorAll('[title]').length,
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      } finally {
        window.__SIMULATE_CAS_CONFLICT = false;
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
        window.fetch = origFetch;
      }
    })()`);

    assert.strictEqual(v66Run.settingsBtns, 3, 'Settings #settings-claude-mode-card must render 3 mode pills');
    assert.strictEqual(v66Run.pulseBtns, 3, 'Pulse active Claude quota card must render 3 mode pills');
    assert.strictEqual(v66Run.sidebarBtns, 3, 'Desktop IDE sidebar active Claude card must render 3 mode pills');
    assert.strictEqual(v66Run.modalBtns, 3, '#conn-modal must render 3 mode pills');
    assert.strictEqual(v66Run.activeInSettingsAfterRace, 'plan', 'Rapid Auto->Plan double-tap must settle on Plan in Settings');
    assert.strictEqual(v66Run.activeInSidebarAfterRace, 'plan', 'Rapid Auto->Plan double-tap must settle on Plan in IDE Sidebar');
    assert.ok(v66Run.storedRev >= 11, `Expected monotonic Store rev >= 11 persisted in prefs, got ${v66Run.storedRev}`);
    assert.strictEqual(v66Run.slashHasModeBypass, true, '/mode-bypass must appear in composer slash popover');
    assert.strictEqual(v66Run.activeAfterSlash, 'bypassPermissions', '/mode-bypass slash action must switch fleet mode to bypassPermissions');
    assert.ok(v66Run.lastConflictExpectedRev > 0, `Expected Store patch to send expectedRev > 0, got ${v66Run.lastConflictExpectedRev}`);
    assert.strictEqual(v66Run.activeAfterConflict, 'bypassPermissions', 'CAS conflict rejection must immediately reconcile UI back to authoritative Store mode');
    assert.strictEqual(v66Run.localCallsDuringConflict, 0, 'CAS conflict rejection must never broadcast rejected mode locally');
    assert.strictEqual(v66Run.revAfterConflict, 25, 'CAS conflict rejection must adopt authoritative Store rev=25');
    assert.strictEqual(v66Run.dualStoreDelta, 1, 'Dual-channel tap must send strictly 1 /store patch');
    assert.strictEqual(v66Run.dualLocalAlreadyStored, true, 'Dual-channel local fallback must pass alreadyStored=true');
    assert.strictEqual(v66Run.outboxCount, 1, 'Offline mode switches must deduplicate to a single outbox command');
    assert.strictEqual(v66Run.outboxMode, 'plan', 'Deduplicated offline outbox command must carry latest chosen mode (plan)');
    assert.strictEqual(v66Run.outboxPurgedCount, 0, 'Foreground mode tap must immediately purge any stale offline outbox mode item');
    assert.strictEqual(v66Run.activeAfterStaleOutbox, 'bypassPermissions', 'Stale createdAt outbox item must NOT overwrite newer foreground mode');
    assert.strictEqual(v66Run.staleFlushPatches, 0, 'Stale createdAt outbox item must NOT patch Store on reconnect');
    assert.ok(v66Run.revAtPlan > 0, 'Store-acked Plan switch must carry positive rev');
    assert.strictEqual(v66Run.activeAfterRev0HostSnap, 'plan', 'Unversioned rev=0 host snapshot must NEVER overwrite versioned Store mode');
    assert.strictEqual(v66Run.revAfterRev0HostSnap, v66Run.revAtPlan, 'Unversioned rev=0 host snapshot must preserve Store rev');
    assert.strictEqual(v66Run.activeWhilePinLocked, 'bypassPermissions', 'PIN lock must block [data-set-claude-mode] clicks');
    assert.strictEqual(v66Run.titlesCount, 0, 'Zero [title] attributes allowed on v66 mode controls');
    assert.strictEqual(v66Run.overflowX, 0, '0px horizontal overflow with v66 mode controls');
    console.log('[PASS] Adversarial #15: v66 Fleet Claude Permission Mode 1-tap selector, Store rev ack, double-tap race guard, /mode-* slash, offline dedup, & PIN-lock verified');

    // Adversarial #16: Zero-Terminal PC Setup Launcher & Fleet Readiness Pills
    await evalJs(`(() => {
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      snap.devices = [
        {
          id: 'host-alpha',
          name: 'Alpha',
          online: true,
          sessionCount: 2,
          pcSetup: { ok: true, checkedAt: Date.now(), totalCount: 11, okCount: 11, pendingCount: 0, pendingIds: [], pendingTitles: [] }
        }
      ];
      if (rawCache.snapshot) rawCache.snapshot = snap;
      else rawCache.state = snap;
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.activeTab = 'pulse';
      prefs.edgeAccessKey = 'a'.repeat(64);
      prefs.edgeRelayUrl = 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      location.reload();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 650));

    const pcSetupReadyCheck = await evalJs(`(async () => {
      const pulseCardWhenReady = Boolean(document.getElementById('pulse-pc-setup-card'));
      document.querySelector('[data-tab="analytics"]')?.click();
      await new Promise((r) => setTimeout(r, 35));
      const readyPillText = document.querySelector('#pairing-grid .fleet-setup-pill.is-ready')?.textContent?.trim() || '';
      return { pulseCardWhenReady, readyPillText };
    })()`);
    assert.strictEqual(pcSetupReadyCheck.pulseCardWhenReady, false, 'Pulse #pulse-pc-setup-card must stay hidden when all fleet PCs are 11/11 ready');
    assert.strictEqual(pcSetupReadyCheck.readyPillText, '✓ 11/11', 'Settings #pairing-grid must show ✓ 11/11 pill for ready PC');

    await evalJs(`(() => {
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      snap.devices = [
        {
          id: 'host-beta',
          name: 'Beta',
          online: true,
          sessionCount: 3,
          pcSetup: {
            ok: false,
            checkedAt: Date.now(),
            totalCount: 11,
            okCount: 9,
            pendingCount: 2,
            pendingIds: ['claude-automode', 'pc-setup-shortcut'],
            pendingTitles: ['Claude AutoMode Rules', 'PC Setup Shortcut']
          }
        }
      ];
      if (rawCache.snapshot) rawCache.snapshot = snap;
      else rawCache.state = snap;
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.activeTab = 'pulse';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      location.reload();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 650));

    const pcSetupVerify = await evalJs(`(async () => {
      const origFetch = window.fetch;
      let pairCreateCalled = 0;
      window.__THEO_ALLOW_PAIR_MOCK_FETCH = true;
      window.__THEO_CAPTURE_PC_SETUP_CMD = true;
      window.__THEO_CAPTURED_PC_SETUP = null;
      window.fetch = async (url, opts) => {
        const u = String(url || '');
        if (u.endsWith('/pair/create')) {
          pairCreateCalled += 1;
          return new Response(JSON.stringify({ ok: true, code: '739184', formatted: '739-184', expiresAt: Date.now() + 600000 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        if (u.endsWith('/pair/totp-status')) {
          return new Response(JSON.stringify({ ok: true, enrolled: false, allEnrolled: false, fitnessReady: true, apps: {} }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return origFetch(url, opts);
      };
      try {
        const pulseNoticeText = document.getElementById('pulse-pc-setup-card')?.textContent || '';
        const fleetChipSetupText = document.querySelector('#pulse-fleet-strip .fleet-chip-setup')?.textContent?.trim() || '';
        document.querySelector('[data-tab="analytics"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const pendingPillText = document.querySelector('#pairing-grid .fleet-setup-pill.is-pending')?.textContent?.trim() || '';
        const dlBtn = document.getElementById('btn-download-pc-setup');
        const hasDownloadBtn = Boolean(dlBtn);
        dlBtn?.click();
        dlBtn?.click(); // rapid second click while in-flight/fresh must NOT mint a second code
        await new Promise((r) => setTimeout(r, 70));
        dlBtn?.click(); // immediate repeat within 15s reuse window must also reuse minted code
        await new Promise((r) => setTimeout(r, 40));
        const captured = window.__THEO_CAPTURED_PC_SETUP;
        const titleCount = document.querySelectorAll('[title]').length;
        const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        return {
          pulseNoticeText,
          fleetChipSetupText,
          pendingPillText,
          hasDownloadBtn,
          pairCreateCalled,
          captured,
          titleCount,
          overflowX
        };
      } finally {
        window.fetch = origFetch;
        delete window.__THEO_ALLOW_PAIR_MOCK_FETCH;
        delete window.__THEO_CAPTURE_PC_SETUP_CMD;
      }
    })()`);
    assert.ok(pcSetupVerify.pulseNoticeText.includes('Beta (9/11'), 'Pulse #pulse-pc-setup-card must display host name and 9/11 readiness when pending');
    assert.strictEqual(pcSetupVerify.fleetChipSetupText, '! 9/11', 'Pulse fleet chip must show ! 9/11 pill when pending');
    assert.strictEqual(pcSetupVerify.pendingPillText, '! 9/11', 'Settings #pairing-grid must show ! 9/11 pill when pending');
    assert.strictEqual(pcSetupVerify.hasDownloadBtn, true, '#pairing-grid must render #btn-download-pc-setup');
    assert.strictEqual(pcSetupVerify.pairCreateCalled, 1, 'Clicking Download PC Setup on a paired device must mint a single-use 6-digit code via /pair/create');
    assert.ok(pcSetupVerify.captured && pcSetupVerify.captured.fileName === 'Set-Up-THEO-PC.cmd', 'Download PC Setup must build Set-Up-THEO-PC.cmd');
    assert.ok(
      pcSetupVerify.captured.cmdText.includes('set "THEO_PAIR_CODE=739184"') &&
        pcSetupVerify.captured.cmdText.includes('Setup-THEO-PC.ps1') &&
        pcSetupVerify.captured.cmdText.includes('-Gui') &&
        pcSetupVerify.captured.cmdText.includes('MessageBox'),
      'Downloaded Set-Up-THEO-PC.cmd must carry THEO_PAIR_CODE=739184, launch Setup-THEO-PC.ps1 -Gui, and surface hidden-window bootstrap errors via MessageBox'
    );
    assert.strictEqual(
      /THEO_PAIR_TOKEN|edgeAccessKey|aaaa/i.test(pcSetupVerify.captured.cmdText),
      false,
      'Set-Up-THEO-PC.cmd must NEVER embed permanent THEO_PAIR_TOKEN or raw edgeAccessKey'
    );
    assert.strictEqual(pcSetupVerify.titleCount, 0, 'Zero [title] attributes allowed after PC setup UI render');
    assert.strictEqual(pcSetupVerify.overflowX, 0, '0px horizontal overflow after PC setup UI render');
    console.log('[PASS] Adversarial #16: Zero-Terminal PC Setup Launcher (6-digit single-use code, zero permanent secret) & Fleet Readiness Pills verified');

    // Adversarial #16b: Phone-only readiness card on Pulse, Apply PC setup from the phone, honest account sign-in
    const setFleetDevices = async (devices) => {
      await evalJs(`(() => {
        const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
        const snap = rawCache.snapshot || rawCache.state || {};
        snap.devices = ${JSON.stringify(devices)};
        if (rawCache.snapshot) rawCache.snapshot = snap;
        else rawCache.state = snap;
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        prefs.activeTab = 'pulse';
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        location.reload();
        return true;
      })()`);
      await new Promise((r) => setTimeout(r, 650));
    };
    const readyChecks = (over = {}) =>
      [
        { id: 'keepalive', ok: true, level: 'required', title: 'Background service', detail: 'Running. THEO works with VS Code closed.' },
        { id: 'claude-cli', ok: true, level: 'required', title: 'Claude engine', detail: 'Found. Claude sessions run without VS Code.' },
        { id: 'claude-prompts', ok: true, level: 'required', title: 'Claude approvals and questions', detail: 'Sent to the phone from sessions running without VS Code.' },
        { id: 'agy-approvals', ok: false, level: 'info', title: 'Antigravity Run and Accept prompts', detail: 'Need the live Antigravity engine, which is not running right now.' }
      ].map((c) => (over[c.id] ? { ...c, ...over[c.id] } : c));
    const pendingSetup = {
      ok: false, checkedAt: Date.now(), totalCount: 11, okCount: 10, pendingCount: 1,
      pending: [{ id: 'theo-hub', name: 'THEO extension' }]
    };

    // (a) one online PC with a failing required item, forged counts and markup in every text field
    await setFleetDevices([
      {
        id: 'host-gamma',
        name: 'Gamma <img src=x onerror="window.__pwaXss=1">',
        online: true,
        sessionCount: 1,
        pcSetup: pendingSetup,
        pwaReady: {
          ready: true, okCount: 99, totalCount: 99, vscodeOpen: false, signIn: true,
          checks: readyChecks({
            keepalive: { ok: false, title: 'Background service <b>x</b>', detail: 'Not running <script>window.__pwaXss=2</script>' }
          }).concat([{ id: 'bad id!', ok: true, level: 'required', title: 'dropped' }])
        }
      },
      { id: 'host-old', name: 'OldBuild', online: true, sessionCount: 0 }
    ]);
    const readyA = await evalJs(`(async () => {
      const card = document.getElementById('pulse-pwa-ready-card');
      const out = {
        hasCard: Boolean(card),
        classes: card ? card.className : '',
        title: card?.querySelector('.pwa-ready-title')?.textContent?.trim() || '',
        bodyHidden: card?.querySelector('.pwa-ready-body')?.hasAttribute('hidden'),
        expanded: card?.querySelector('[data-pwa-ready-toggle]')?.getAttribute('aria-expanded'),
        hostCount: card ? card.querySelectorAll('.pwa-ready-host').length : 0,
        pill: card?.querySelector('.fleet-setup-pill')?.textContent?.trim() || '',
        failRows: card ? card.querySelectorAll('.pwa-ready-row.is-fail').length : 0,
        okRows: card ? card.querySelectorAll('.pwa-ready-row.is-ok').length : 0,
        noteRows: card ? card.querySelectorAll('.pwa-ready-row.is-note').length : 0,
        injected: card ? card.querySelectorAll('img, script, b').length : -1,
        xssFlag: window.__pwaXss || 0,
        cardText: card?.textContent || '',
        setupCardText: document.getElementById('pulse-pc-setup-card')?.textContent || '',
        applyInSetup: document.querySelectorAll('#pulse-pc-setup-card [data-apply-pc-setup]').length,
        applyInReady: card ? card.querySelectorAll('[data-apply-pc-setup]').length : 0
      };
      const applyBtn = document.querySelector('#pulse-pc-setup-card [data-apply-pc-setup]');
      out.applyLabel = applyBtn?.textContent?.trim() || '';
      window.__theoLastQuarantinedCmd = null;
      applyBtn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const cmd = window.__theoLastQuarantinedCmd || {};
      out.cmd = { type: cmd.type, subAction: cmd.subAction, targetDeviceId: cmd.targetDeviceId, threadId: cmd.threadId || '' };
      const after = document.querySelector('#pulse-pc-setup-card [data-apply-pc-setup]');
      out.afterDisabled = Boolean(after?.disabled);
      out.afterLabel = after?.textContent?.trim() || '';
      window.__theoLastQuarantinedCmd = null;
      after?.click();
      await new Promise((r) => setTimeout(r, 40));
      out.secondCmd = window.__theoLastQuarantinedCmd ? 1 : 0;
      // Account sign-in with VS Code closed on the PC: inline/modal form opens without prompt(), and starts sign-in on that PC.
      let promptCalls = 0;
      const origPrompt = window.prompt;
      window.prompt = () => { promptCalls += 1; return 'claude'; };
      window.__theoLastQuarantinedCmd = null;
      const probe = document.createElement('button');
      probe.dataset.accountAddRemote = 'claude';
      document.body.appendChild(probe);
      probe.click();
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('[data-add-acct-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
      probe.remove();
      window.prompt = origPrompt;
      out.promptCalls = promptCalls;
      const acctCmd = window.__theoLastQuarantinedCmd || {};
      out.accountCmd = { subAction: acctCmd.subAction, targetDeviceId: acctCmd.targetDeviceId, provider: acctCmd.provider, liveOnly: acctCmd.liveOnly };
      const sheet = document.getElementById('acct-signin-modal');
      out.sheetOpen = Boolean(sheet && !sheet.hidden);
      out.sheetTitle = document.getElementById('acct-signin-title')?.textContent || '';
      out.sheetInjected = sheet ? sheet.querySelectorAll('img, script, b').length : -1;
      out.sheetText = document.getElementById('acct-signin-body')?.textContent || '';
      // Closing the sheet while the sign-in runs stops it on the PC.
      window.__theoLastQuarantinedCmd = null;
      document.getElementById('acct-signin-close')?.click();
      await new Promise((r) => setTimeout(r, 40));
      out.sheetClosed = Boolean(sheet && sheet.hidden);
      const cancelCmd = window.__theoLastQuarantinedCmd || {};
      out.cancelCmd = { subAction: cancelCmd.subAction, targetDeviceId: cancelCmd.targetDeviceId, liveOnly: cancelCmd.liveOnly };
      out.toastText = document.querySelector('.toast, #toast, .theo-toast')?.textContent || '';
      out.titleCount = document.querySelectorAll('[title]').length;
      out.overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      return out;
    })()`);
    assert.strictEqual(readyA.hasCard, true, 'Pulse must show #pulse-pwa-ready-card when a PC reports phone-only readiness');
    assert.ok(readyA.classes.includes('is-pending') && readyA.classes.includes('is-open'), `a failing required item opens the card as pending, got "${readyA.classes}"`);
    assert.strictEqual(readyA.title, 'Not ready for phone-only use yet');
    assert.strictEqual(readyA.bodyHidden, false);
    assert.strictEqual(readyA.expanded, 'true');
    assert.strictEqual(readyA.hostCount, 1, 'a PC whose build reports nothing is not listed');
    assert.strictEqual(readyA.pill, '! 2/3', 'counts are rebuilt from the checks, never taken from the wire');
    assert.deepStrictEqual([readyA.failRows, readyA.okRows, readyA.noteRows], [1, 2, 1]);
    assert.strictEqual(readyA.injected, 0, 'host-supplied text is escaped');
    assert.strictEqual(readyA.xssFlag, 0, 'no script from a host name or a check text runs');
    assert.ok(readyA.cardText.includes('VS Code closed') && !readyA.cardText.includes('dropped'));
    assert.ok(readyA.setupCardText.includes('THEO extension'), 'pending step names from pending[] are shown');
    assert.strictEqual(readyA.applyInSetup, 1, 'one Apply button per online PC that takes the request');
    assert.strictEqual(readyA.applyInReady, 1, 'a PC with the background service down offers the setup in the card');
    assert.ok(readyA.applyLabel.startsWith('Apply on Gamma'));
    assert.deepStrictEqual(readyA.cmd, { type: 'sessionAction', subAction: 'applyPcSetup', targetDeviceId: 'host-gamma', threadId: '' });
    assert.strictEqual(readyA.afterDisabled, true, 'the button locks while the PC applies its setup');
    assert.ok(readyA.afterLabel.startsWith('Applying on Gamma'));
    assert.strictEqual(readyA.secondCmd, 0, 'a second tap does not send a second request');
    assert.strictEqual(readyA.promptCalls, 0, 'adding an account uses the add-account form with zero window.prompt calls');
    assert.deepStrictEqual(
      readyA.accountCmd,
      { subAction: 'accountAdd', targetDeviceId: 'host-gamma', provider: 'claude', liveOnly: true },
      'the sign-in is started on that PC, over a live link only'
    );
    assert.strictEqual(readyA.sheetOpen, true, 'the sign-in sheet opens');
    assert.ok(readyA.sheetTitle.startsWith('Add a Claude Code account on Gamma'), readyA.sheetTitle);
    assert.strictEqual(readyA.sheetInjected, 0, 'a PC name with markup is escaped in the sign-in sheet');
    assert.ok(/sign-in/i.test(readyA.sheetText));
    assert.strictEqual(readyA.sheetClosed, true);
    assert.deepStrictEqual(
      readyA.cancelCmd,
      { subAction: 'accountSignInCancel', targetDeviceId: 'host-gamma', liveOnly: true },
      'closing the sheet stops the sign-in on the PC'
    );
    assert.strictEqual(readyA.titleCount, 0, 'Zero [title] attributes allowed on the readiness card');
    assert.strictEqual(readyA.overflowX, 0, '0px horizontal overflow with the readiness card open');

    // (b) every online PC ready: one collapsed line, opens and closes on tap, the choice survives a re-render
    await setFleetDevices([
      { id: 'host-gamma', name: 'Gamma', online: true, sessionCount: 1, pwaReady: { vscodeOpen: true, signIn: true, checks: readyChecks({ 'agy-approvals': { ok: true } }) } },
      { id: 'host-delta', name: 'Delta', online: false, sessionCount: 0, pwaReady: { vscodeOpen: false, checks: readyChecks({ keepalive: { ok: false } }) } }
    ]);
    const readyB = await evalJs(`(async () => {
      const q = () => document.getElementById('pulse-pwa-ready-card');
      const out = {
        classes: q()?.className || '',
        title: q()?.querySelector('.pwa-ready-title')?.textContent?.trim() || '',
        hiddenAtFirst: q()?.querySelector('.pwa-ready-body')?.hasAttribute('hidden'),
        setupCard: Boolean(document.getElementById('pulse-pc-setup-card'))
      };
      q()?.querySelector('[data-pwa-ready-toggle]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      out.hiddenAfterTap = q()?.querySelector('.pwa-ready-body')?.hasAttribute('hidden');
      out.hostCount = q()?.querySelectorAll('.pwa-ready-host').length;
      out.offlineText = q()?.textContent.includes('offline, last report');
      out.openHostText = q()?.textContent.includes('VS Code open');
      out.overflowOpen = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      document.querySelector('[data-tab="sessions"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('[data-tab="pulse"]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      out.stillOpen = !q()?.querySelector('.pwa-ready-body')?.hasAttribute('hidden');
      q()?.querySelector('[data-pwa-ready-toggle]')?.click();
      await new Promise((r) => setTimeout(r, 40));
      out.hiddenAgain = q()?.querySelector('.pwa-ready-body')?.hasAttribute('hidden');
      // With VS Code open on a PC, the sign-in is sent to that PC by id via the add-account form (zero prompt()).
      window.__theoLastQuarantinedCmd = null;
      const probe = document.createElement('button');
      probe.dataset.accountAddRemote = 'claude';
      document.body.appendChild(probe);
      probe.click();
      await new Promise((r) => setTimeout(r, 30));
      const lblInp = document.getElementById('acct-modal-add-label') || document.getElementById('ide-add-tray-label');
      if (lblInp) lblInp.value = 'Work';
      document.querySelector('[data-add-acct-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 50));
      probe.remove();
      const cmd = window.__theoLastQuarantinedCmd || {};
      out.accountCmd = { subAction: cmd.subAction, targetDeviceId: cmd.targetDeviceId, provider: cmd.provider, label: cmd.label };

      // The sign-in sheet in each state, drawn from what a PC would answer.
      const api = window.__theoAccountSignIn;
      const body = () => document.getElementById('acct-signin-body');
      const draw = (over) => {
        api.set({
          provider: 'claude', label: '', hostId: 'host-gamma', hostName: 'Gamma <img src=x onerror="window.__acctXss=1">',
          phase: 'pending', progress: null, error: '', note: '', linkLost: false, pollTimer: null, ...over
        });
        api.render();
      };
      draw({ progress: { pending: { provider: 'claude', needsCode: true, authUrl: 'https://claude.ai/oauth/authorize?abc', message: 'Open the link <b>now</b>' } } });
      out.claude = {
        link: body().querySelector('a.btn-brass-sm')?.getAttribute('href') || '',
        linkRel: body().querySelector('a.btn-brass-sm')?.getAttribute('rel') || '',
        hasCode: Boolean(body().querySelector('#acct-signin-code')),
        codeFont: parseFloat(getComputedStyle(body().querySelector('#acct-signin-code')).fontSize),
        openOnPc: body().querySelectorAll('[data-acct-signin-act="open-on-pc"]').length,
        injected: body().querySelectorAll('img, b, script').length
      };
      // A link that is not https is never drawn as a link.
      draw({ progress: { pending: { provider: 'claude', needsCode: true, authUrl: 'javascript:alert(1)' } } });
      out.badLink = { links: body().querySelectorAll('a').length, text: body().textContent };
      // The code goes out as a live-only command; an empty field sends nothing.
      draw({ progress: { pending: { provider: 'claude', needsCode: true, authUrl: 'https://claude.ai/oauth/authorize?abc' } } });
      window.__theoLastQuarantinedCmd = null;
      body().querySelector('[data-acct-signin-act="submit-code"]').click();
      await new Promise((r) => setTimeout(r, 30));
      out.emptyCodeCmd = window.__theoLastQuarantinedCmd ? 1 : 0;
      body().querySelector('#acct-signin-code').value = 'abc123#state';
      body().querySelector('[data-acct-signin-act="submit-code"]').click();
      await new Promise((r) => setTimeout(r, 30));
      const codeCmd = window.__theoLastQuarantinedCmd || {};
      out.codeCmd = { subAction: codeCmd.subAction, code: codeCmd.code, liveOnly: codeCmd.liveOnly, targetDeviceId: codeCmd.targetDeviceId };
      // Antigravity: the page is opened on the PC, not on this device.
      draw({ provider: 'antigravity', progress: { pending: { provider: 'antigravity', authUrl: 'https://accounts.google.com/o/oauth2/auth?x=1' } } });
      out.agy = {
        links: body().querySelectorAll('a').length,
        openOnPc: body().querySelectorAll('[data-acct-signin-act="open-on-pc"]').length,
        copy: body().querySelectorAll('[data-acct-signin-act="copy-link"]').length,
        code: body().querySelectorAll('#acct-signin-code').length
      };
      draw({ provider: 'antigravity', progress: { pending: { provider: 'antigravity', awaitingVerification: true, verificationUrl: 'https://accounts.google.com/verify', authUrl: '' } } });
      out.verify = {
        link: body().querySelector('a')?.getAttribute('href') || '',
        continueBtn: body().querySelectorAll('[data-acct-signin-act="verified"]').length
      };
      draw({ phase: 'failed', error: "Couldn't log in: <i>that code</i> wasn't accepted." });
      out.failed = {
        text: body().querySelector('.acct-signin-error')?.textContent || '',
        retry: body().querySelectorAll('[data-acct-signin-act="retry"]').length,
        injected: body().querySelectorAll('i, img').length
      };
      out.acctXss = window.__acctXss || 0;
      const sheetEl = document.getElementById('acct-signin-modal');
      sheetEl.hidden = false;
      out.sheetOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      out.sheetTitles = sheetEl.querySelectorAll('[title]').length;
      api.set(null);
      sheetEl.hidden = true;
      out.titleCount = document.querySelectorAll('[title]').length;
      return out;
    })()`);
    assert.deepStrictEqual(
      [readyB.claude.link, readyB.claude.linkRel, readyB.claude.hasCode, readyB.claude.openOnPc, readyB.claude.injected],
      ['https://claude.ai/oauth/authorize?abc', 'noopener noreferrer', true, 1, 0],
      'Claude sign-in: a link, a code field, and nothing injected by the PC'
    );
    assert.ok(readyB.claude.codeFont >= 16, 'the code field does not trigger the iOS zoom');
    assert.strictEqual(readyB.badLink.links, 0, 'a link that is not https is never offered');
    assert.strictEqual(readyB.emptyCodeCmd, 0, 'an empty code sends nothing');
    assert.deepStrictEqual(
      readyB.codeCmd,
      { subAction: 'accountSignInCode', code: 'abc123#state', liveOnly: true, targetDeviceId: 'host-gamma' },
      'the code is sent to that PC, over a live link only'
    );
    assert.deepStrictEqual(
      [readyB.agy.links, readyB.agy.openOnPc, readyB.agy.copy, readyB.agy.code],
      [0, 1, 1, 0],
      'Antigravity sign-in: opened on the PC, no code field'
    );
    assert.deepStrictEqual([readyB.verify.link, readyB.verify.continueBtn], ['https://accounts.google.com/verify', 1]);
    assert.ok(readyB.failed.text.includes("wasn't accepted") && readyB.failed.retry === 1 && readyB.failed.injected === 0);
    assert.strictEqual(readyB.acctXss, 0, 'no script from a PC name or a sign-in message runs');
    assert.strictEqual(readyB.sheetOverflow, 0, '0px horizontal overflow with the sign-in sheet open');
    assert.strictEqual(readyB.sheetTitles, 0);
    assert.ok(readyB.classes.includes('is-ready') && !readyB.classes.includes('is-open'), `all online PCs ready collapses the card, got "${readyB.classes}"`);
    assert.strictEqual(readyB.title, 'Gamma is ready for phone-only use', 'an offline PC does not hold the fleet back');
    assert.strictEqual(readyB.hiddenAtFirst, true);
    assert.strictEqual(readyB.setupCard, false);
    assert.strictEqual(readyB.hiddenAfterTap, false, 'a tap opens the checklist');
    assert.strictEqual(readyB.hostCount, 2);
    assert.strictEqual(readyB.offlineText, true);
    assert.strictEqual(readyB.openHostText, true);
    assert.strictEqual(readyB.overflowOpen, 0);
    assert.strictEqual(readyB.stillOpen, true, 'the open state survives a re-render');
    assert.strictEqual(readyB.hiddenAgain, true);
    assert.deepStrictEqual(readyB.accountCmd, { subAction: 'accountAdd', targetDeviceId: 'host-gamma', provider: 'claude', label: 'Work' });
    assert.strictEqual(readyB.titleCount, 0);

    // (c) no PC online, and (d) no PC reporting: the card says so, or is absent
    await setFleetDevices([
      { id: 'host-gamma', name: 'Gamma', online: false, sessionCount: 0, pwaReady: { vscodeOpen: false, checks: readyChecks() } }
    ]);
    const readyC = await evalJs(`(() => {
      const card = document.getElementById('pulse-pwa-ready-card');
      return { classes: card?.className || '', title: card?.querySelector('.pwa-ready-title')?.textContent?.trim() || '' };
    })()`);
    assert.ok(readyC.classes.includes('is-off'));
    assert.strictEqual(readyC.title, 'No PC is online');
    await setFleetDevices([{ id: 'host-beta', name: 'Beta', online: true, sessionCount: 3, pcSetup: { ok: false, checkedAt: Date.now(), totalCount: 11, okCount: 9, pendingCount: 2, pendingIds: ['claude-automode', 'pc-setup-shortcut'], pendingTitles: ['Claude AutoMode Rules', 'PC Setup Shortcut'] } }]);
    const readyD = await evalJs(`(async () => {
      const out = {
        hasCard: Boolean(document.getElementById('pulse-pwa-ready-card')),
        applyButtons: document.querySelectorAll('[data-apply-pc-setup]').length,
        setupText: document.getElementById('pulse-pc-setup-card')?.textContent || ''
      };
      // A PC on an older build cannot report a sign-in's progress: no sheet, the request goes out as before.
      window.__theoLastQuarantinedCmd = null;
      const probe = document.createElement('button');
      probe.dataset.accountAddRemote = 'claude';
      document.body.appendChild(probe);
      probe.click();
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('[data-add-acct-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 60));
      probe.remove();
      const cmd = window.__theoLastQuarantinedCmd || {};
      out.legacyCmd = { subAction: cmd.subAction, liveOnly: cmd.liveOnly === true, targetDeviceId: cmd.targetDeviceId || '' };
      out.sheetOpen = !document.getElementById('acct-signin-modal').hidden;
      return out;
    })()`);
    assert.deepStrictEqual(readyD.legacyCmd, { subAction: 'accountAdd', liveOnly: false, targetDeviceId: '' });
    assert.strictEqual(readyD.sheetOpen, false, 'no sign-in sheet for a PC whose build cannot report the sign-in');
    // "Setup started" is said only when that PC answered that it started.
    const replyWording = await evalJs(`(() => {
      const d = window.__theoDescribePcSetupReply;
      const say = (res) => { const r = d('Beta', res); return [/^Setup started/.test(r.toast), r.inProgress, r.toast]; };
      return {
        started: say({ ok: true, mode: 'edge_ws', out: { ok: true, started: true } }),
        startedWrapped: say({ ok: true, mode: 'local_ws', out: { ok: true, result: { ok: true, started: true } } }),
        queuedOnOtherPc: say({ ok: true, mode: 'local', out: { ok: true, queued: true } }),
        unconfirmed: say({ ok: true, mode: 'local_ws', out: { ok: true } }),
        storeQueue: say({ ok: true, mode: 'cloud', id: 'cmd-1' }),
        outbox: say({ ok: true, mode: 'queued', id: 'cmd-1' }),
        sessions: say({ ok: true, mode: 'edge_ws', out: { ok: true, busy: true, started: false, reason: 'sessions_running' } }),
        busy: say({ ok: true, mode: 'edge_ws', out: { ok: true, busy: true, started: false } }),
        stale: say({ ok: true, mode: 'edge_ws', out: { ok: true, started: false, skipped: 'stale_request' } }),
        refused: say({ ok: true, mode: 'edge_ws', out: { ok: true, started: false, refused: 'unavailable' } }),
        none: say(null)
      };
    })()`);
    assert.deepStrictEqual(replyWording.started.slice(0, 2), [true, true]);
    assert.deepStrictEqual(replyWording.startedWrapped.slice(0, 2), [true, true]);
    for (const k of ['queuedOnOtherPc', 'unconfirmed', 'storeQueue', 'outbox', 'sessions', 'stale', 'refused', 'none']) {
      assert.deepStrictEqual(replyWording[k].slice(0, 2), [false, false], `"${k}" must not read as a started setup: ${replyWording[k][2]}`);
    }
    assert.deepStrictEqual(replyWording.busy.slice(0, 2), [false, true], 'a PC already applying keeps the button locked');
    assert.ok(/queued/.test(replyWording.queuedOnOtherPc[2]) && /queued/.test(replyWording.storeQueue[2]));
    assert.ok(/offline/.test(replyWording.outbox[2]));
    assert.strictEqual(readyD.hasCard, false, 'no card while no PC reports phone-only readiness');
    assert.strictEqual(readyD.applyButtons, 0, 'a PC on an older build gets no Apply button');
    assert.ok(readyD.setupText.includes('Apply Setup'), 'and keeps the instruction for that PC');
    console.log('[PASS] Adversarial #16b: Phone-only readiness card, Apply PC setup from the phone & honest account sign-in verified');

    // Adversarial #17: Full multi-pool quota bars (Gemini + Claude & GPT on Antigravity, plus usedPercent-only Fable on Claude) across Pulse and Desktop IDE Sidebar
    const quotaPoolVerify = await evalJs(`(async () => {
      document.querySelector('[data-tab="pulse"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const pulseBars = Array.from(document.querySelectorAll('#view-pulse .quota-card .q-bar-row')).map((row) => ({
        label: row.querySelector('.q-bar-labels > span:first-child')?.textContent?.trim() || '',
        pct: row.querySelector('.q-pct')?.textContent?.trim() || '',
        reset: row.querySelector('.q-reset')?.textContent?.trim() || '',
        crit: Boolean(row.querySelector('.q-fill.crit'))
      }));
      document.querySelector('[data-tab="chat"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const sidebarBars = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card .ide-qrow')).map((row) => ({
        label: row.querySelector('.ide-qlbl')?.textContent?.trim() || '',
        pct: row.querySelector('.ide-qmeta strong')?.textContent?.trim() || '',
        reset: row.querySelector('.ide-qrst')?.textContent?.trim() || '',
        crit: Boolean(row.querySelector('.ide-qfill.crit'))
      }));
      return { pulseBars, sidebarBars };
    })()`);
    const expectedPairs = [
      ['Session (5hr)', '2%'],
      ['Weekly (7 day)', '88%'],
      ['Claude & GPT (5hr)', '91%'],
      ['Claude & GPT (7 day)', '0%'],
      ['Fable limit', '18%']
    ];
    for (const [expLabel, expPct] of expectedPairs) {
      const pMatch = quotaPoolVerify.pulseBars.find((b) => b.label === expLabel && b.pct === expPct);
      assert.ok(
        pMatch,
        `Pulse quota cards must render (${expLabel}, ${expPct}), got ${JSON.stringify(quotaPoolVerify.pulseBars)}`
      );
      const sMatch = quotaPoolVerify.sidebarBars.find((b) => b.label === expLabel && b.pct === expPct);
      assert.ok(
        sMatch,
        `Desktop IDE sidebar must render (${expLabel}, ${expPct}), got ${JSON.stringify(quotaPoolVerify.sidebarBars)}`
      );
    }
    const pulse3p5h = quotaPoolVerify.pulseBars.find((b) => b.label === 'Claude & GPT (5hr)');
    const side3p5h = quotaPoolVerify.sidebarBars.find((b) => b.label === 'Claude & GPT (5hr)');
    const pulse3p7d = quotaPoolVerify.pulseBars.find((b) => b.label === 'Claude & GPT (7 day)');
    const side3p7d = quotaPoolVerify.sidebarBars.find((b) => b.label === 'Claude & GPT (7 day)');
    assert.strictEqual(pulse3p5h.crit, true, 'Claude & GPT (5hr) >= 90% must render .crit bar on Pulse');
    assert.strictEqual(side3p5h.crit, true, 'Claude & GPT (5hr) >= 90% must render .crit bar on Desktop IDE sidebar');
    assert.strictEqual(pulse3p7d.reset, 'Window idle', 'Expired Claude & GPT (7 day) must show Window idle on Pulse');
    assert.strictEqual(side3p7d.reset, 'Window idle', 'Expired Claude & GPT (7 day) must show Window idle on Desktop IDE sidebar');

    // Pool distinction + hide/show toggle parity + stale-snapshot resistance + 90% alert muting across Pulse and Desktop IDE Sidebar
    const togglePoolVerify = await evalJs(`(async () => {
      document.querySelector('[data-tab="pulse"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const badgeBeforeHide = document.getElementById('mobile-push-badge')?.textContent?.trim() || '';
      const pulsePoolCardCount = document.querySelectorAll('#view-pulse .q-pool-3p').length;
      const pulse3pFillCount = document.querySelectorAll('#view-pulse .q-pool-3p .q-fill.third-party').length;
      const pulseHideBtn = document.querySelector('#view-pulse .q-pool-3p [data-toggle-3p-quota="hide"]');
      pulseHideBtn?.click();
      await new Promise((r) => setTimeout(r, 40));
      const badgeWhileHidden = document.getElementById('mobile-push-badge')?.textContent?.trim() || '';
      const hiddenPulseLabels = Array.from(document.querySelectorAll('#view-pulse .quota-card .q-bar-labels > span:first-child')).map((el) => el.textContent?.trim() || '');
      const showBtnText = document.getElementById('btn-toggle-3p-quota')?.textContent?.trim() || '';

      // Inject a stale host /api/state snapshot with hideThirdPartyQuota=false while pending optimistic guard is active
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      const origFetch = window.fetch;
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const cachedSnap = rawCache.state || rawCache.snapshot || {};
      window.fetch = async (url, init) => {
        const u = String(url || '');
        if (u.includes('/api/state') || u.includes('/store')) {
          return new Response(
            JSON.stringify({
              ok: true,
              state: {
                ...cachedSnap,
                generatedAt: Date.now(),
                device: { id: 'host-stale', name: 'StalePeer', role: 'host' },
                hideThirdPartyQuota: false,
                hideThirdPartyQuotaUpdatedAt: Date.now() - 5000
              }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(url, init);
      };
      try {
        document.getElementById('rail-conn-btn')?.click();
        await new Promise((r) => setTimeout(r, 15));
        document.getElementById('conn-modal-sync-btn')?.click();
        await new Promise((r) => setTimeout(r, 85));
        document.getElementById('conn-modal-close')?.click();
      } finally {
        window.fetch = origFetch;
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
      }

      const stalePulseLabels = Array.from(document.querySelectorAll('#view-pulse .quota-card .q-bar-labels > span:first-child')).map((el) => el.textContent?.trim() || '');
      const prefsWhileHidden = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

      document.querySelector('[data-tab="chat"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      const hiddenSideLabels = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-qlbl')).map((el) => el.textContent?.trim() || '');
      const sideShowPillText = document.getElementById('ide-toggle-3p-pill')?.textContent?.trim() || '';
      const sidePoolBeforeRestore = document.querySelectorAll('#ide-sidebar-accounts .ide-qpool-3p').length;
      const badgeBeforeSideRestore = document.getElementById('mobile-push-badge')?.textContent?.trim() || '';
      document.getElementById('ide-toggle-3p-pill')?.click();
      await new Promise((r) => setTimeout(r, 40));
      const restoredSideLabels = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-qlbl')).map((el) => el.textContent?.trim() || '');
      const restoredSidePoolCount = document.querySelectorAll('#ide-sidebar-accounts .ide-qpool-3p').length;
      const badgeAfterRestore = document.getElementById('mobile-push-badge')?.textContent?.trim() || '';
      const titleCount = document.querySelectorAll('[title]').length;
      const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
      return {
        badgeBeforeHide,
        pulsePoolCardCount,
        pulse3pFillCount,
        badgeWhileHidden,
        hiddenPulseLabels,
        stalePulseLabels,
        prefsHideThirdPartyQuota: Boolean(prefsWhileHidden.hideThirdPartyQuota),
        showBtnText,
        hiddenSideLabels,
        sideShowPillText,
        sidePoolBeforeRestore,
        badgeBeforeSideRestore,
        restoredSideLabels,
        restoredSidePoolCount,
        badgeAfterRestore,
        titleCount,
        overflowX
      };
    })()`);
    assert.ok(togglePoolVerify.pulsePoolCardCount >= 1, 'Pulse must isolate Claude & GPT inside .q-pool-3p');
    assert.ok(togglePoolVerify.pulse3pFillCount >= 1, 'Non-critical Claude & GPT bar must use .third-party fill class');
    assert.ok(togglePoolVerify.hiddenPulseLabels.includes('Session (5hr)') && togglePoolVerify.hiddenPulseLabels.includes('Weekly (7 day)'), 'Hiding 3P must keep Gemini quota bars on Pulse');
    assert.strictEqual(togglePoolVerify.hiddenPulseLabels.some((l) => /Claude\s*&\s*GPT/i.test(l)), false, 'Hiding 3P must remove Claude & GPT bars from Pulse');
    assert.strictEqual(togglePoolVerify.stalePulseLabels.some((l) => /Claude\s*&\s*GPT/i.test(l)), false, 'Stale incoming /api/state snapshot with hideThirdPartyQuota=false must NOT revert optimistic hide toggle');
    assert.strictEqual(togglePoolVerify.prefsHideThirdPartyQuota, true, 'Persisted prefs.hideThirdPartyQuota must stay true despite stale host snapshot');
    assert.strictEqual(Number(togglePoolVerify.badgeBeforeHide || 0), Number(togglePoolVerify.badgeWhileHidden || 0) + 1, 'Hiding 3P >= 90% bar must decrement the quota alert badge count by 1');
    assert.strictEqual(togglePoolVerify.showBtnText, 'Show Claude & GPT', 'Pulse header button must switch to Show Claude & GPT when hidden');
    assert.strictEqual(togglePoolVerify.hiddenSideLabels.some((l) => /Claude\s*&\s*GPT/i.test(l)), false, 'Hiding 3P must remove Claude & GPT bars from Desktop IDE sidebar');
    assert.strictEqual(togglePoolVerify.sidePoolBeforeRestore, 0, 'Desktop IDE sidebar must not render .ide-qpool-3p while hidden');
    assert.strictEqual(togglePoolVerify.sideShowPillText, '+ 3P', 'Desktop IDE sidebar header must show + 3P pill when hidden');
    assert.ok(togglePoolVerify.restoredSideLabels.includes('Claude & GPT (5hr)') && togglePoolVerify.restoredSideLabels.includes('Claude & GPT (7 day)'), 'Clicking + 3P must restore Claude & GPT bars');
    assert.ok(togglePoolVerify.restoredSidePoolCount >= 1, 'Restoring 3P must re-render .ide-qpool-3p in Desktop IDE sidebar');
    assert.strictEqual(Number(togglePoolVerify.badgeAfterRestore || 0), Number(togglePoolVerify.badgeBeforeSideRestore || 0) + 1, 'Restoring 3P >= 90% bar must increment the quota alert badge count by 1');
    assert.strictEqual(togglePoolVerify.titleCount, 0, 'Zero [title] attributes allowed after pool toggle');
    assert.strictEqual(togglePoolVerify.overflowX, 0, '0px horizontal overflow after pool toggle');
    console.log('[PASS] Adversarial #17: Antigravity Gemini vs Claude & GPT pool distinction, hide/show toggle, and Claude Fable (usedPercent fallback) parity verified across Pulse and Desktop IDE Sidebar');

    // Adversarial #18: v71 Unsaved work per PC at the top of Workspaces (carried on each fleet device like pcSetup),
    // on an iPhone viewport: 50-folder cap with "+N more", 24 h+ marking, all-saved line, stale-report line,
    // no report = nothing, XSS-safe, notification tap and cold ?tab=workspaces both land on the block.
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 3, mobile: true },
      sessionId
    );
    const seedUnsaved = (withData) => `(() => {
      const now = Date.now();
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      const items = [];
      for (let i = 0; i < 50; i++) {
        items.push({
          repo: i === 3 ? 'isabi-app' : i === 5 ? 'manufacturing-operations-long-repo-name1' : 'repo' + i,
          branch: i === 3 ? '<img src=x onerror="window.__uwXss=1">' : 'wt/very-long-branch-name-for-folder-number-' + i,
          where: i % 2 ? 'shared worktree' : 'Claude session 203ca257',
          why: (i + 1) + ' uncommitted file(s)',
          path: '~\\\\bhfirms\\\\.worktrees\\\\a-really-long-worktree-folder-name-that-must-wrap-on-a-phone-' + i,
          idleHours: 62 - i,
          stale: 62 - i >= 24
        });
      }
      const withUw = ${withData ? 'true' : 'false'};
      snap.devices = [
        { id: 'host-delta', name: 'Delta', online: false, sessionCount: 0,
          unsavedWork: withUw ? { checkedAt: now - 5 * 3600000, staleHours: 24, unsavedCount: 2, staleCount: 1, unchecked: 0,
            items: [
              { repo: 'pos', branch: 'wt/till', where: 'Antigravity session', why: '2 commit(s) not pushed to GitHub', path: '~\\\\bhfirms\\\\pos', idleHours: 30, stale: true },
              { repo: 'fitness', branch: 'main', where: 'main checkout', why: '1 uncommitted file(s)', path: '~\\\\bhfirms\\\\fitness', idleHours: 20, stale: false }
            ] } : null },
        { id: 'host-beta', name: 'Beta', online: true, sessionCount: 1,
          unsavedWork: withUw ? { checkedAt: now - 3 * 3600000 - 60000, staleHours: 24, unsavedCount: 0, staleCount: 0, unchecked: 0, items: [] } : null },
        { id: 'host-gamma', name: 'Gamma', online: true, sessionCount: 1, unsavedWork: null },
        { id: 'host-alpha', name: 'Alpha', online: true, sessionCount: 2,
          unsavedWork: withUw ? { checkedAt: now - 5 * 60000, staleHours: 24, unsavedCount: 55, staleCount: 42, unchecked: 0, items } : null }
      ];
      if (snap.device) {
        const { unsavedWork: _dropUw, ...restDev } = snap.device;
        snap.device = restDev;
      }
      if (rawCache.snapshot) rawCache.snapshot = snap;
      else rawCache.state = snap;
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.activeTab = 'pulse';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      // The evening unsaved-work push as the app's notification ledger records it (same fields theo-hub sends).
      const log = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]');
      const keep = Array.isArray(log) ? log.filter((x) => x && x.id !== 'theo-unsaved-test') : [];
      keep.unshift({
        id: 'theo-unsaved-test',
        tag: 'theo-unsaved-2026-11-13-host-alpha',
        title: 'Unsaved work on Alpha',
        body: '42 folders with unsaved work untouched 24 h+: isabi-app wt/x (Claude session 203ca257) and 41 more. Push or clear it on purpose.',
        tab: 'workspaces',
        url: './?tab=workspaces',
        at: now,
        ts: now,
        checked: false
      });
      localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(keep));
      return true;
    })()`;
    await evalJs(seedUnsaved(true));
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 900));
    const uwProbe = (label) => `(async () => {
      const panel = document.getElementById('unsaved-work-panel');
      const pcIds = Array.from(document.querySelectorAll('#unsaved-work-panel .uw-pc')).map((el) => el.dataset.uwPc);
      const alpha = document.querySelector('#unsaved-work-panel .uw-pc[data-uw-pc="host-alpha"]');
      const beta = document.querySelector('#unsaved-work-panel .uw-pc[data-uw-pc="host-beta"]');
      const delta = document.querySelector('#unsaved-work-panel .uw-pc[data-uw-pc="host-delta"]');
      const rect = panel ? panel.getBoundingClientRect() : null;
      const rows = Array.from(document.querySelectorAll('#unsaved-work-panel .uw-pc, #unsaved-work-panel .uw-item'));
      const maxRight = rows.reduce((m, el) => Math.max(m, el.getBoundingClientRect().right), 0);
      return {
        activeTab: document.querySelector('.view-pane.active')?.dataset?.view || '',
        hidden: panel ? panel.hidden : null,
        panelTop: rect ? Math.round(rect.top) : -1,
        panelVisible: Boolean(rect && rect.height > 0 && rect.top >= 0 && rect.top < window.innerHeight - 120),
        headText: document.querySelector('#unsaved-work-panel .uw-total')?.textContent?.trim() || '',
        pcIds,
        alphaItems: alpha ? alpha.querySelectorAll('.uw-item').length : 0,
        alphaVisibleItems: alpha ? alpha.querySelectorAll(':scope > .uw-list > .uw-item').length : 0,
        alphaStale: alpha ? alpha.querySelectorAll('.uw-item.is-stale').length : 0,
        alphaStalePill: alpha?.querySelector('.uw-item.is-stale .uw-stale-pill')?.textContent?.trim() || '',
        alphaMoreSum: alpha?.querySelector('.uw-more-sum')?.textContent?.trim() || '',
        alphaOverflow: alpha?.querySelector('.uw-overflow')?.textContent?.trim() || '',
        alphaChecked: alpha?.querySelector('.uw-checked')?.textContent?.trim() || '',
        alphaFirstIdle: alpha?.querySelector('.uw-item .uw-idle')?.textContent?.trim() || '',
        alphaFirstOwner: alpha?.querySelector('.uw-item .uw-line2')?.textContent?.trim() || '',
        betaText: beta ? beta.textContent.replace(/\\s+/g, ' ').trim() : '',
        betaClean: Boolean(beta && beta.classList.contains('is-clean')),
        deltaChecked: delta?.querySelector('.uw-checked.is-old')?.textContent?.trim() || '',
        deltaMeta: delta?.querySelector('.uw-pc-meta')?.textContent?.trim() || '',
        deltaIdles: delta ? Array.from(delta.querySelectorAll('.uw-item .uw-idle')).map((el) => el.textContent.trim()) : [],
        alphaClean: Boolean(alpha && alpha.classList.contains('is-clean')),
        alphaRepos: alpha ? Array.from(alpha.querySelectorAll('.uw-item .uw-repo')).map((el) => el.textContent.trim()) : [],
        xssFired: Boolean(window.__uwXss),
        imgInPanel: document.querySelectorAll('#unsaved-work-panel img').length,
        escapedBranch: Array.from(document.querySelectorAll('#unsaved-work-panel .uw-branch')).some((el) => el.textContent.includes('<img')),
        maxRight: Math.round(maxRight),
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        titleCount: document.querySelectorAll('[title]').length
      };
    })()`;
    // (a) The app is open on Pulse; the unsaved-work notification is tapped. Under ?nosse=1 there is no Service
    // Worker, so tap it in the app's own Notification Center: both paths end in applyNotificationNav(tab: 'workspaces').
    const uwBeforeTap = await evalJs(`document.querySelector('.view-pane.active')?.dataset?.view || ''`);
    const uwTapped = await evalJs(`(async () => {
      document.querySelector('[data-push-act="header-bell"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const row = document.querySelector('[data-notif-open="theo-unsaved-test"]');
      if (!row) return false;
      row.click();
      return true;
    })()`);
    assert.strictEqual(uwTapped, true, 'The unsaved-work notification is listed in the Notification Center');
    await new Promise((r) => setTimeout(r, 400));
    const uwTap = await evalJs(uwProbe('tap'));
    if (process.env.THEO_PWA_SHOT_DIR) {
      // Opt-in visual check of the iPhone layout: THEO_PWA_SHOT_DIR=<folder> node scripts/verify_theo_pwa.cjs
      for (const theme of ['dark', 'light']) {
        await evalJs(`(() => { document.documentElement.setAttribute('data-theme', '${theme}'); return true; })()`);
        await new Promise((r) => setTimeout(r, 60));
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, `unsaved-work-390-${theme}.png`), Buffer.from(shot.data, 'base64'));
      }
    }
    assert.strictEqual(uwBeforeTap, 'pulse', 'Unsaved-work check starts on Pulse');
    assert.strictEqual(uwTap.activeTab, 'workspaces', 'The unsaved-work notification tap must open the Workspaces tab');
    assert.strictEqual(uwTap.hidden, false, '#unsaved-work-panel must be shown when a PC reports unsaved work');
    assert.strictEqual(uwTap.panelVisible, true, `#unsaved-work-panel must be on screen after the tap (top ${uwTap.panelTop})`);
    assert.deepStrictEqual(uwTap.pcIds, ['host-alpha', 'host-delta', 'host-beta'], 'PCs with idle 24 h+ folders first; a PC with no report (Gamma) is not listed');
    assert.strictEqual(uwTap.headText, '57 folders on 2 PCs · 44 idle 24 h+', 'Panel head totals folders and 24 h+ folders across PCs');
    assert.deepStrictEqual(uwTap.deltaIdles, ['idle 35 h', 'idle 25 h'], 'Idle times age from the last check (Delta checked 5 h ago)');
    assert.strictEqual(uwTap.deltaMeta, '2 unsaved · 2 idle 24 h+', 'A folder that crossed 24 h since the last check is marked');
    assert.strictEqual(uwTap.alphaItems, 50, 'All 50 sent folders of a PC are listed');
    assert.strictEqual(uwTap.alphaVisibleItems, 8, 'Only the first 8 show before "Show N more"');
    assert.strictEqual(uwTap.alphaMoreSum, 'Show 42 more');
    assert.strictEqual(uwTap.alphaOverflow, '+5 more on Alpha (not listed)', 'Beyond the 50-folder cap the PC says +N more');
    assert.strictEqual(uwTap.alphaStale, 39, 'Folders idle 24 h+ are marked (and only those)');
    assert.strictEqual(uwTap.alphaStalePill, '24 h+');
    assert.strictEqual(uwTap.alphaFirstIdle, 'idle 3 d');
    assert.strictEqual(uwTap.alphaFirstOwner, 'Claude session 203ca257 · 1 uncommitted file(s)', 'Each folder names its owner and why it is unsaved');
    assert.strictEqual(uwTap.alphaChecked, '', 'A fresh report (5 min) shows no "last checked" line');
    assert.ok(uwTap.betaClean && /Beta all saved last checked 3h ago/.test(uwTap.betaText), `A PC with nothing unsaved shows one quiet line with the stale-report time: "${uwTap.betaText}"`);
    assert.strictEqual(uwTap.deltaChecked, 'last checked 5h ago', 'A report older than 2 h says when it was last checked');
    assert.strictEqual(uwTap.xssFired, false, 'Branch names are escaped (no script runs)');
    assert.strictEqual(uwTap.imgInPanel, 0, 'No injected element in the panel');
    assert.strictEqual(uwTap.escapedBranch, true, 'The escaped branch text is shown literally');
    assert.ok(uwTap.maxRight <= 390, `Every PC block and folder row fits the 390 px phone width (right edge ${uwTap.maxRight})`);
    assert.strictEqual(uwTap.overflowX, 0, '0px horizontal overflow with the unsaved-work panel at 390 px');
    assert.strictEqual(uwTap.titleCount, 0, 'Zero [title] attributes with the unsaved-work panel');

    // (b) "Show 42 more" stays open across a re-render.
    const uwKeepOpen = await evalJs(`(async () => {
      const det = document.querySelector('#unsaved-work-panel .uw-more[data-uw-more="host-alpha"]');
      det.open = true;
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('.mobile-bottom-dock [data-tab="pulse"]')?.click();
      await new Promise((r) => setTimeout(r, 30));
      document.querySelector('.mobile-bottom-dock [data-tab="workspaces"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      const again = document.querySelector('#unsaved-work-panel .uw-more[data-uw-more="host-alpha"]');
      return { open: Boolean(again && again.open), overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) };
    })()`);
    assert.strictEqual(uwKeepOpen.open, true, 'An opened "Show N more" stays open after the tab re-renders');
    assert.strictEqual(uwKeepOpen.overflowX, 0, '0px horizontal overflow with every folder expanded');

    // (c) Cold start from the notification URL (app closed): ?tab=workspaces lands on the block.
    await cdp.send('Page.navigate', { url: `${baseUrl}/?tab=workspaces&nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 900));
    const uwCold = await evalJs(uwProbe('cold'));
    assert.strictEqual(uwCold.activeTab, 'workspaces', 'Cold ?tab=workspaces opens the Workspaces tab');
    assert.strictEqual(uwCold.panelVisible, true, `Cold start shows #unsaved-work-panel on screen (top ${uwCold.panelTop})`);
    assert.strictEqual(uwCold.alphaItems, 50);

    // (e) The app stays open while reports change: the newest report wins, an older copy of the list carried in
    // another host's device list never re-applies, and only the PC's own entry may clear its list.
    const uwFeed = (state) => `(async () => {
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      const origFetch = window.fetch;
      const body = JSON.stringify({ ok: true, state: ${state} });
      window.fetch = async (url, init) => {
        const u = String(url || '');
        if (u.includes('/api/state') || u.includes('/store')) {
          return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return origFetch(url, init);
      };
      try {
        document.getElementById('rail-conn-btn')?.click();
        await new Promise((r) => setTimeout(r, 15));
        document.getElementById('conn-modal-sync-btn')?.click();
        await new Promise((r) => setTimeout(r, 120));
        document.getElementById('conn-modal-close')?.click();
        await new Promise((r) => setTimeout(r, 40));
      } finally {
        window.fetch = origFetch;
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
      }
      return true;
    })()`;
    const oldAlphaCopy = `{ checkedAt: Date.now() - 5 * 60000, staleHours: 24, unsavedCount: 55, staleCount: 42, unchecked: 0,
      items: [{ repo: 'stale-copy', branch: 'wt/old', where: 'shared worktree', why: '1 uncommitted file(s)', path: '~\\\\old', idleHours: 30, stale: true }] }`;
    const fromAlpha = (uw) => `{ generatedAt: Date.now(), rows: [], device: { id: 'host-alpha', name: 'Alpha', role: 'host', unsavedWork: ${uw} } }`;
    const fromBetaWithOldAlpha = `{ generatedAt: Date.now(), rows: [],
      device: { id: 'host-beta', name: 'Beta', role: 'host', unsavedWork: { checkedAt: Date.now(), staleHours: 24, unsavedCount: 0, staleCount: 0, unchecked: 0, items: [] } },
      devices: [{ id: 'host-alpha', name: 'Alpha', online: true, unsavedWork: ${oldAlphaCopy} }] }`;
    // A: Alpha itself reports all saved (newer than the cached 55-folder list).
    await evalJs(uwFeed(fromAlpha(`{ checkedAt: Date.now(), staleHours: 24, unsavedCount: 0, staleCount: 0, unchecked: 0, items: [] }`)));
    const uwA = await evalJs(uwProbe('A'));
    // B: Beta's state arrives carrying an older copy of Alpha's list.
    await evalJs(uwFeed(fromBetaWithOldAlpha));
    const uwB = await evalJs(uwProbe('B'));
    // C: Alpha reports one new unsaved folder.
    await evalJs(uwFeed(fromAlpha(`{ checkedAt: Date.now(), staleHours: 24, unsavedCount: 1, staleCount: 0, unchecked: 0,
      items: [{ repo: 'theo', branch: 'wt/new', where: 'Claude session 11111111', why: '1 uncommitted file(s)', path: '~\\\\bhfirms\\\\theo', idleHours: 0.2, stale: false }] }`)));
    const uwC = await evalJs(uwProbe('C'));
    // D: Alpha's own entry clears its report; then Beta's old copy arrives again.
    await evalJs(uwFeed(fromAlpha('null')));
    await evalJs(uwFeed(fromBetaWithOldAlpha));
    const uwD = await evalJs(uwProbe('D'));
    // E: a report stamped two days in the future is not a report.
    await evalJs(uwFeed(fromAlpha(`{ checkedAt: Date.now() + 2 * 86400000, staleHours: 24, unsavedCount: 3, staleCount: 3, unchecked: 0, items: [] }`)));
    const uwE = await evalJs(uwProbe('E'));
    assert.strictEqual(uwA.alphaClean, true, `(e-A) Alpha's own newer all-saved report replaces the cached list (${JSON.stringify(uwA.pcIds)})`);
    assert.strictEqual(uwB.alphaClean, true, '(e-B) An older copy of Alpha\'s list from Beta\'s device list never re-applies');
    assert.deepStrictEqual(uwC.alphaRepos, ['theo'], '(e-C) Alpha\'s newer report with one folder shows that folder');
    assert.strictEqual(uwD.pcIds.includes('host-alpha'), false, '(e-D) Alpha\'s own entry clearing its report removes it, and an older copy cannot refill it');
    assert.strictEqual(uwE.pcIds.includes('host-alpha'), false, '(e-E) A future-dated report is ignored');
    assert.strictEqual(uwE.overflowX, 0);

    // (c2) Overlapping stalledWt across two PCs with unsavedCount=0: panel stays visible, deduplicated, XSS-safe, host badges & chips show count
    await evalJs(`(() => {
      const now = Date.now();
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      snap.devices = [
        {
          id: 'host-alpha',
          name: 'Alpha',
          online: true,
          sessionCount: 2,
          unsavedWork: {
            checkedAt: now - 60000,
            staleHours: 24,
            unsavedCount: 0,
            staleCount: 0,
            unchecked: 0,
            items: [],
            stalledWt: {
              checkedAt: now - 3 * 3600 * 1000,
              cutoffHours: 24,
              stalledCount: 2,
              items: [
                { repo: 'isabi-app', branch: 'wt/all-five-typo-hygiene-recs', sha: '6c9da1b104', ageHours: 55.5, ahead: 1, subject: 'Typo hygiene' },
                { repo: 'isabi', branch: '<script>window.__stXss=1</script>', sha: 'ede4dd5443', ageHours: 30, ahead: 2, subject: '<b>Subject</b>' }
              ]
            }
          }
        },
        {
          id: 'host-beta',
          name: 'Beta',
          online: true,
          sessionCount: 1,
          unsavedWork: {
            checkedAt: now - 30000,
            staleHours: 24,
            unsavedCount: 0,
            staleCount: 0,
            unchecked: 0,
            items: [],
            stalledWt: {
              checkedAt: now - 30000,
              cutoffHours: 24,
              stalledCount: 2,
              items: [
                { repo: 'isabi-app', branch: 'wt/all-five-typo-hygiene-recs', sha: '6c9da1b104', ageHours: 56.0, ahead: 1, subject: 'Typo hygiene' },
                { repo: 'isabi-app', branch: 'wt/kpi-order', sha: '86029be17b', ageHours: 186.4, ahead: 1, subject: 'KPI order' }
              ]
            }
          }
        }
      ];
      if (snap.device) {
        const { unsavedWork: _dropUw, ...restDev } = snap.device;
        snap.device = restDev;
      }
      if (rawCache.snapshot) rawCache.snapshot = snap;
      else rawCache.state = snap;
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      return true;
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?tab=workspaces&nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 900));
    const stProbe = await evalJs(`(async () => {
      const panel = document.getElementById('unsaved-work-panel');
      const sec = document.getElementById('uw-stalled-section');
      const stItems = sec ? Array.from(sec.querySelectorAll('.uw-stalled-item')) : [];
      const pulseBtn = document.querySelector('.mobile-bottom-dock [data-tab="pulse"]');
      pulseBtn?.click();
      await new Promise((r) => setTimeout(r, 80));
      const pulsePills = Array.from(document.querySelectorAll('.fleet-chip-stalled')).map((el) => el.textContent.trim());
      document.querySelector('.mobile-bottom-dock [data-tab="analytics"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const analyticsPills = Array.from(document.querySelectorAll('.fleet-stalled-pill')).map((el) => el.textContent.trim());
      document.getElementById('rail-conn-btn')?.click();
      await new Promise((r) => setTimeout(r, 80));
      const modalPills = Array.from(document.querySelectorAll('#conn-modal .fleet-stalled-pill')).map((el) => el.textContent.trim());
      document.getElementById('conn-modal-close')?.click();
      await new Promise((r) => setTimeout(r, 40));
      document.querySelector('.mobile-bottom-dock [data-tab="workspaces"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
      return {
        hidden: panel ? panel.hidden : null,
        hasSection: Boolean(sec),
        rowCount: stItems.length,
        branches: stItems.map((el) => el.querySelector('.uw-branch')?.textContent?.trim() || ''),
        stalledAges: stItems.map((el) => el.textContent || ''),
        xssFired: Boolean(window.__stXss),
        titleCount: document.querySelectorAll('[title]').length,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        pulsePills,
        settingsPills: analyticsPills.concat(modalPills)
      };
    })()`);
    assert.strictEqual(stProbe.hidden, false, '#unsaved-work-panel stays visible when only stalledWt is present');
    assert.strictEqual(stProbe.hasSection, true, '#uw-stalled-section renders inside #unsaved-work-panel');
    assert.strictEqual(stProbe.rowCount, 3, `Overlapping stalledWt branches deduplicated across PCs (got ${stProbe.rowCount}: ${JSON.stringify(stProbe.branches)})`);
    assert.strictEqual(stProbe.stalledAges.some((t) => /\b33\s*h\b/.test(t) && /<script>/.test(t)), true, `stalledWt ages from rawSt.checkedAt (+3h -> 33h), not frozen by outer checkedAt (got ${JSON.stringify(stProbe.stalledAges)})`);
    assert.strictEqual(stProbe.xssFired, false, 'Stalled wt/* branch & subject are XSS-safe');
    assert.strictEqual(stProbe.branches.some((b) => b.includes('<script>')), true, 'Escaped script tag rendered literally');
    assert.strictEqual(stProbe.titleCount, 0, 'Zero [title] attributes with stalled wt/* section');
    assert.strictEqual(stProbe.overflowX, 0, '0px horizontal overflow with stalled wt/* section at 390px');
    assert.ok(stProbe.pulsePills.includes('⎇ 2 wt/*'), `Pulse fleet chip shows stalled pill (${JSON.stringify(stProbe.pulsePills)})`);
    assert.ok(stProbe.settingsPills.includes('⎇ 2 wt/*'), `Host badge shows stalled pill (${JSON.stringify(stProbe.settingsPills)})`);

    // (d) No PC has a report (older builds, or none yet): the panel stays hidden.
    await evalJs(seedUnsaved(false));
    await cdp.send('Page.navigate', { url: `${baseUrl}/?tab=workspaces&nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 900));
    const uwEmpty = await evalJs(uwProbe('empty'));
    assert.strictEqual(uwEmpty.activeTab, 'workspaces');
    assert.strictEqual(uwEmpty.hidden, true, '#unsaved-work-panel is hidden when no PC has a report');
    assert.deepStrictEqual(uwEmpty.pcIds, []);
    assert.strictEqual(uwEmpty.overflowX, 0);
    console.log('[PASS] Adversarial #18: v71 Unsaved work per PC on Workspaces (50 cap +N more, 24 h+ marks, all-saved & stale-report lines, XSS-safe, tap & cold-start landing at 390 px)');

    // Adversarial #19: v72 Antigravity 840k Claude capacity, >256k Gemini soft-overrun telemetry,
    // Orchestrator/Carbon/Hydrogen labels, & 0-remaining boundary
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 3, mobile: true },
      sessionId
    );
    await evalJs(`(() => {
      const now = Date.now();
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      snap.rows = [
        {
          id: 'sess-ctx-claude840',
          title: 'Antigravity Claude 840k',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M402',
          folder: 'theo-hub',
          status: 'completed',
          usedTokens: 412000,
          limitTokens: 840000,
          at: now - 10000
        },
        {
          id: 'sess-ctx-overrun',
          title: 'Orchestrator Soft Overrun',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M667',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 524592,
          limitTokens: 512000,
          at: now - 20000
        },
        {
          id: 'sess-ctx-zero',
          title: 'Carbon Exact 512k',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M437',
          folder: 'theo',
          status: 'completed',
          usedTokens: 512000,
          limitTokens: 512000,
          at: now - 30000
        },
        {
          id: 'sess-ctx-legacy840',
          title: 'Legacy Cache M402 at 256k',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M402',
          folder: 'theo',
          status: 'completed',
          usedTokens: 412000,
          limitTokens: 256000,
          at: now - 40000
        },
        {
          id: 'sess-ctx-orch-argon',
          title: 'Orchestrator Argon NonCatalog',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M681',
          folder: 'theo-hub',
          status: 'completed',
          usedTokens: 64000,
          limitTokens: 256000,
          at: now - 50000
        },
        {
          id: 'sess-ctx-worker-agy',
          title: 'Worker Carbon Display',
          provider: 'antigravity',
          model: 'gemini-flash-worker-agy',
          folder: 'theo-hub',
          status: 'completed',
          usedTokens: 442266,
          limitTokens: 0,
          at: now - 55000
        },
        {
          id: 'sess-ctx-sonnet1m',
          title: 'Claude Sonnet 4.6 1M Omit Limit',
          provider: 'claude',
          model: 'Claude Sonnet 4.6 (1M)',
          folder: 'theo',
          status: 'completed',
          usedTokens: 300000,
          limitTokens: 0,
          at: now - 60000
        },
        {
          id: 'sess-ctx-nan',
          title: 'Malformed Used Tokens Guard',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M405',
          folder: 'theo',
          status: 'completed',
          usedTokens: 'unknown',
          limitTokens: 0,
          at: now - 70000
        },
        {
          id: 'sess-ctx-claude1m-switch',
          title: 'Claude Switch 1M to 200k',
          provider: 'claude',
          model: 'claude-opus-4-7',
          folder: 'theo',
          status: 'completed',
          usedTokens: 150000,
          limitTokens: 1000000,
          at: now - 80000
        }
      ];
      rawCache.snapshot = snap;
      rawCache.state = snap;
      rawCache.threads = rawCache.threads || {};
      rawCache.threads['sess-ctx-claude840'] = {
        id: 'sess-ctx-claude840',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M402',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M402',
          usedTokens: 412000,
          limitTokens: 840000,
          remainingTokens: 428000,
          pct: 49,
          breakdown: [{ key: 'user', label: 'Prompts & Replies', tokens: 412000 }]
        },
        messages: [{ id: 'ctx-m1', role: 'user', text: 'Verify 840k window.', createdAt: new Date(now - 10000).toISOString() }]
      };
      rawCache.threads['sess-ctx-overrun'] = {
        id: 'sess-ctx-overrun',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M667',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M667',
          usedTokens: 524592,
          limitTokens: 512000,
          remainingTokens: 0,
          pct: 100,
          breakdown: [{ key: 'tools', label: 'Tool Outputs', tokens: 524592 }]
        },
        messages: [{ id: 'ctx-m2', role: 'user', text: 'Verify soft overrun.', createdAt: new Date(now - 20000).toISOString() }]
      };
      rawCache.threads['sess-ctx-zero'] = {
        id: 'sess-ctx-zero',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M437',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M437',
          usedTokens: 512000,
          limitTokens: 512000,
          remainingTokens: 0,
          pct: 100,
          breakdown: [{ key: 'user', label: 'Prompts & Replies', tokens: 512000 }]
        },
        messages: [{ id: 'ctx-m3', role: 'user', text: 'Verify zero remaining.', createdAt: new Date(now - 30000).toISOString() }]
      };
      rawCache.threads['sess-ctx-legacy840'] = {
        id: 'sess-ctx-legacy840',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M402',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M402',
          usedTokens: 412000,
          limitTokens: 256000,
          remainingTokens: 0,
          pct: 100,
          breakdown: [{ key: 'user', label: 'Prompts & Replies', tokens: 412000 }]
        },
        messages: [{ id: 'ctx-m4', role: 'user', text: 'Verify pre-v72 256k -> 840k upgrade.', createdAt: new Date(now - 40000).toISOString() }]
      };
      rawCache.threads['sess-ctx-orch-argon'] = {
        id: 'sess-ctx-orch-argon',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M681',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M681',
          usedTokens: 64000,
          limitTokens: 256000,
          remainingTokens: 192000,
          pct: 25
        },
        messages: [{ id: 'ctx-m5', role: 'user', text: 'Verify Orchestrator (Argon) non-catalog preservation.', createdAt: new Date(now - 50000).toISOString() }]
      };
      rawCache.threads['sess-ctx-nan'] = {
        id: 'sess-ctx-nan',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M405',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M405',
          usedTokens: 'unknown',
          limitTokens: 0
        },
        messages: [{ id: 'ctx-m6', role: 'user', text: 'Verify malformed token guard.', createdAt: new Date(now - 70000).toISOString() }]
      };
      rawCache.threads['sess-ctx-claude1m-switch'] = {
        id: 'sess-ctx-claude1m-switch',
        provider: 'claude',
        model: 'claude-opus-4-7',
        contextWindow: {
          provider: 'claude',
          modelLabel: 'Claude Opus 4.7 (1M)',
          usedTokens: 150000,
          limitTokens: 1000000,
          remainingTokens: 850000,
          pct: 15
        },
        messages: [{ id: 'ctx-m7', role: 'user', text: 'Verify 1M to 200k switch.', createdAt: new Date(now - 80000).toISOString() }]
      };
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.activeTab = 'sessions';
      prefs.selectedThreadId = 'sess-ctx-claude840';
      prefs.threadModelConfig = {};
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      return true;
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 700));

    const ctxCardsProbe = await evalJs(`(() => {
      const readCard = (id) => {
        const el = document.querySelector('#view-sessions .session-card[data-session-id="' + id + '"]');
        return el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
      };
      return {
        claude: readCard('sess-ctx-claude840'),
        overrun: readCard('sess-ctx-overrun'),
        zero: readCard('sess-ctx-zero'),
        legacy840: readCard('sess-ctx-legacy840'),
        orchArgon: readCard('sess-ctx-orch-argon'),
        workerAgy: readCard('sess-ctx-worker-agy'),
        sonnet1m: readCard('sess-ctx-sonnet1m'),
        nanGuard: readCard('sess-ctx-nan'),
        titleCount: document.querySelectorAll('[title]').length,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      };
    })()`);
    assert.ok(ctxCardsProbe.claude.includes('Claude Opus 5.5 (High)'), `Expected Claude Opus 5.5 (High) card label, got: ${ctxCardsProbe.claude}`);
    assert.ok(ctxCardsProbe.claude.includes('412k / 840k · 49%'), `Expected 412k / 840k · 49% on card, got: ${ctxCardsProbe.claude}`);
    assert.ok(ctxCardsProbe.overrun.includes('Orchestrator (Carbon)'), `Expected Orchestrator (Carbon) card label, got: ${ctxCardsProbe.overrun}`);
    assert.ok(ctxCardsProbe.overrun.includes('525k / 512k · 100%'), `Expected 525k / 512k · 100% on card, got: ${ctxCardsProbe.overrun}`);
    assert.ok(ctxCardsProbe.zero.includes('Gemini 4 Carbon (Medium)'), `Expected Gemini 4 Carbon (Medium) card label, got: ${ctxCardsProbe.zero}`);
    assert.ok(ctxCardsProbe.zero.includes('512k / 512k · 100%'), `Expected 512k / 512k · 100% on card, got: ${ctxCardsProbe.zero}`);
    assert.ok(ctxCardsProbe.legacy840.includes('412k / 840k · 49%'), `Legacy 256k cache for M402 must auto-upgrade to 840k, got: ${ctxCardsProbe.legacy840}`);
    assert.ok(ctxCardsProbe.orchArgon.includes('Orchestrator (Argon)'), `Expected Orchestrator (Argon) card label, got: ${ctxCardsProbe.orchArgon}`);
    assert.ok(ctxCardsProbe.workerAgy.includes('Orchestrator (Carbon)') && ctxCardsProbe.workerAgy.includes('442k / 512k · 86%'), `Expected Orchestrator (Carbon) at 442k / 512k · 86% for gemini-flash-worker-agy, got: ${ctxCardsProbe.workerAgy}`);
    assert.ok(ctxCardsProbe.sonnet1m.includes('300k / 1M · 30%'), `Expected Claude Sonnet 4.6 (1M) card at 300k / 1M, got: ${ctxCardsProbe.sonnet1m}`);
    assert.ok(ctxCardsProbe.nanGuard.includes('Claude Sonnet 5.5 (High)'), `Malformed usedTokens card should keep clean model label, got: ${ctxCardsProbe.nanGuard}`);
    assert.strictEqual(ctxCardsProbe.nanGuard.includes('NaN'), false, 'Card text must never render NaN');
    assert.strictEqual(ctxCardsProbe.titleCount, 0, 'PWA must keep zero [title] attributes');
    assert.strictEqual(ctxCardsProbe.overflowX, 0, 'Mobile sessions list must have 0px horizontal overflow');

    const probeChatContext = async (tid) => {
      await evalJs(`(() => {
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        prefs.activeTab = 'chat';
        prefs.selectedThreadId = ${JSON.stringify(tid)};
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
        return true;
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      const navDeadline = Date.now() + 5000;
      while (Date.now() < navDeadline) {
        const ready = await evalJs(`Boolean(document.getElementById('view-chat')?.classList.contains('active') && document.getElementById('ctx-pill-label')?.textContent?.trim() && document.getElementById('ctx-pill-label').textContent.trim() !== '0 / 512k · 0%')`);
        if (ready) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      await new Promise((r) => setTimeout(r, 60));
      return evalJs(`(() => {
        document.getElementById('btn-ctx-window')?.click();
        return {
          modelPill: document.getElementById('composer-model-label')?.textContent?.trim() || '',
          ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
          summary: document.getElementById('ctx-meter-summary')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
          titleCount: document.querySelectorAll('[title]').length,
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      })()`);
    };

    const chatClaude840 = await probeChatContext('sess-ctx-claude840');
    assert.strictEqual(chatClaude840.modelPill, 'Claude Opus 5.5 (High)');
    assert.strictEqual(chatClaude840.ctxPill, '412k / 840k · 49%');
    assert.ok(chatClaude840.summary.includes('412,000 tokens used of 840,000 (49%)'), `Unexpected 840k summary: ${chatClaude840.summary}`);
    assert.ok(chatClaude840.summary.includes('428,000 remaining'), `Expected 428,000 remaining, got: ${chatClaude840.summary}`);
    assert.strictEqual(chatClaude840.titleCount, 0);
    assert.strictEqual(chatClaude840.overflowX, 0);

    const chatOverrun = await probeChatContext('sess-ctx-overrun');
    assert.strictEqual(chatOverrun.modelPill, 'Orchestrator (Carbon)');
    assert.strictEqual(chatOverrun.ctxPill, '525k / 512k · 100%');
    assert.ok(chatOverrun.summary.includes('524,592 tokens used of 512,000 (100%)'), `Unexpected overrun summary: ${chatOverrun.summary}`);
    assert.ok(chatOverrun.summary.includes('+12,592 over soft target (auto-compacts next turn)'), `Expected soft overrun copy, got: ${chatOverrun.summary}`);
    assert.strictEqual(chatOverrun.titleCount, 0);
    assert.strictEqual(chatOverrun.overflowX, 0);

    const chatZero = await probeChatContext('sess-ctx-zero');
    assert.strictEqual(chatZero.modelPill, 'Gemini 4 Carbon (Medium)');
    assert.strictEqual(chatZero.ctxPill, '512k / 512k · 100%');
    assert.ok(chatZero.summary.includes('0 remaining'), `Expected explicit 0 remaining on exact 512k boundary, got: ${chatZero.summary}`);
    assert.strictEqual(chatZero.summary.includes('over soft target'), false, 'Exact 512k boundary must not claim soft overrun');
    assert.strictEqual(chatZero.titleCount, 0);
    assert.strictEqual(chatZero.overflowX, 0);

    // Pre-v72 M402 cache at 256k must auto-upgrade to 840k in chat pill & popover
    const chatLegacy840 = await probeChatContext('sess-ctx-legacy840');
    assert.strictEqual(chatLegacy840.modelPill, 'Claude Opus 5.5 (High)');
    assert.strictEqual(chatLegacy840.ctxPill, '412k / 840k · 49%');
    assert.ok(chatLegacy840.summary.includes('428,000 remaining'), `Expected legacy M402 upgrade to 840k, got: ${chatLegacy840.summary}`);

    // Toggle effort on non-catalog Claude Opus 5.5 must preserve Claude Opus 5.5 (Medium) across reload
    const afterEffortNonCatalog = await evalJs(`(() => {
      document.getElementById('composer-model-btn')?.click();
      const activeMenuCount = document.querySelectorAll('#model-picker-body .vs-model-menu-item.active').length;
      document.querySelector('#model-picker-body [data-toggle-model-effort-bar="1"]')?.click();
      document.querySelector('#model-picker-body [data-select-ai-effort="medium"]')?.click();
      return {
        activeMenuCount,
        pillAfterEffort: document.getElementById('composer-model-label')?.textContent?.trim() || ''
      };
    })()`);
    assert.strictEqual(afterEffortNonCatalog.activeMenuCount, 0, 'Non-catalog session must not check a catalog model item');
    assert.strictEqual(afterEffortNonCatalog.pillAfterEffort, 'Claude Opus 5.5 (Medium)');
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 550));
    const pillAfterReload = await evalJs(`document.getElementById('composer-model-label')?.textContent?.trim() || ''`);
    assert.strictEqual(pillAfterReload, 'Claude Opus 5.5 (Medium)', 'Non-catalog customModel effort override must survive reload');

    // Orchestrator (Argon) must auto-upgrade stale 256k -> 512k, not alias to Gemini 4 Argon, and effort toggle must preserve Orchestrator (Argon)
    const chatOrchArgon = await probeChatContext('sess-ctx-orch-argon');
    assert.strictEqual(chatOrchArgon.modelPill, 'Orchestrator (Argon)');
    assert.strictEqual(chatOrchArgon.ctxPill, '64k / 512k · 13%');
    const orchAfterEffort = await evalJs(`(() => {
      document.getElementById('composer-model-btn')?.click();
      document.querySelector('#model-picker-body [data-toggle-model-effort-bar="1"]')?.click();
      document.querySelector('#model-picker-body [data-select-ai-effort="medium"]')?.click();
      return document.getElementById('composer-model-label')?.textContent?.trim() || '';
    })()`);
    assert.strictEqual(orchAfterEffort, 'Orchestrator (Argon)');

    // Malformed usedTokens must never emit NaN in chat popover
    const chatNan = await probeChatContext('sess-ctx-nan');
    assert.strictEqual(chatNan.ctxPill, '0 / 840k · 0%');
    assert.strictEqual(chatNan.summary.includes('NaN'), false, `Chat summary must not contain NaN: ${chatNan.summary}`);

    // Switching active 1M Claude session -> Claude Sonnet 4.6 must immediately update denominator 1M -> 200k
    const chatBeforeSwitch = await probeChatContext('sess-ctx-claude1m-switch');
    assert.strictEqual(chatBeforeSwitch.ctxPill, '150k / 1M · 15%');
    const chatAfterSwitch = await evalJs(`(() => {
      document.getElementById('composer-model-btn')?.click();
      document.querySelector('#model-picker-body [data-select-model-combo="claude-sonnet-4-6:high"]')?.click();
      return {
        modelPill: document.getElementById('composer-model-label')?.textContent?.trim() || '',
        ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || ''
      };
    })()`);
    assert.strictEqual(chatAfterSwitch.modelPill, 'Claude Sonnet 4.6 (High)');
    assert.strictEqual(chatAfterSwitch.ctxPill, '150k / 200k · 75%');
    console.log('[PASS] Adversarial #19: v72 840k Claude-on-Antigravity, >256k Gemini soft-overrun telemetry, Orchestrator/Carbon/Hydrogen labels, 256k->840k upgrade, model switch recompute & NaN guard verified');

    // Adversarial #20: Incremental WS rowPatch delta sync, cross-provider bare-id guard, seq resync & dual-socket failover
    {
      const nodeCrypto = require('crypto');
      const wsClients = new Set();
      const wsByRole = { local: null, edge: null };
      const recvLocalMsgs = [];
      const recvEdgeMsgs = [];
      let localAuthDone = false;
      let edgeAuthDone = false;

      const encodeWsTextFrame = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) {
          header = Buffer.allocUnsafe(2);
          header[0] = 0x81;
          header[1] = len;
        } else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        return Buffer.concat([header, payload]);
      };

      const sendWsJson = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodeWsTextFrame(obj));
        return true;
      };

      const mockWsSrv = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });

      mockWsSrv.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) {
          socket.destroy();
          return;
        }
        const accept = nodeCrypto
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          [
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${accept}`,
            '',
            ''
          ].join('\r\n')
        );
        wsClients.add(socket);
        const reqPath = String(req.url || '/');
        const isEdge = reqPath.startsWith('/edge/ws');
        if (isEdge) wsByRole.edge = socket;
        else wsByRole.local = socket;

        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const b0 = buf[0];
            const b1 = buf[1];
            const opcode = b0 & 0x0f;
            const masked = (b1 & 0x80) !== 0;
            let len = b1 & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const payloadStart = offset + (masked ? 4 : 0);
            const rawPayload = Buffer.from(buf.subarray(payloadStart, payloadStart + len));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) {
              for (let i = 0; i < rawPayload.length; i += 1) {
                rawPayload[i] ^= maskKey[i % 4];
              }
            }
            if (opcode === 0x8) {
              try {
                socket.end();
              } catch {}
              return;
            }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                const pongHdr = Buffer.from([0x8a, Math.min(125, rawPayload.length)]);
                socket.write(Buffer.concat([pongHdr, rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let msg = null;
            try {
              msg = JSON.parse(rawPayload.toString('utf8'));
            } catch {
              continue;
            }
            if (!msg || typeof msg !== 'object') continue;
            if (isEdge) recvEdgeMsgs.push(msg);
            else recvLocalMsgs.push(msg);
            if (msg.type === 'auth' || msg.type === 'auth_client') {
              if (msg.token === 'test-token-hex') {
                if (isEdge) edgeAuthDone = true;
                else localAuthDone = true;
                sendWsJson(socket, {
                  type: 'auth_ok',
                  device: { id: 'ws-dev-1', name: 'WS Dev 1', role: 'primary' },
                  devices: [{ id: 'ws-dev-1', name: 'WS Dev 1', online: true, local: !isEdge, sessionCount: 620 }]
                });
              } else {
                sendWsJson(socket, { type: 'auth_err' });
              }
            } else if (msg.type === 'ping') {
              sendWsJson(socket, { type: 'pong', echoTs: msg.ts });
            }
          }
        });
        socket.on('close', () => wsClients.delete(socket));
        socket.on('error', () => wsClients.delete(socket));
      });

      const waitForCond = async (fn, label, timeoutMs = 5000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          const val = await fn();
          if (val) return val;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Adversarial #20 timed out waiting for: ${label}`);
      };

      await new Promise((resolve, reject) => {
        mockWsSrv.listen(0, '127.0.0.1', resolve);
        mockWsSrv.on('error', reject);
      });

      try {
        const wsPort = mockWsSrv.address().port;
        const wsHttpBase = `http://127.0.0.1:${wsPort}`;
        const baseAt = Date.now();
        const fullRows620 = [];
        for (let i = 0; i < 618; i += 1) {
          fullRows620.push({
            id: `ws-r-${i}`,
            key: `antigravity:ws-r-${i}`,
            provider: 'antigravity',
            title: `WS Row ${i}`,
            status: 'idle',
            at: baseAt - i * 100
          });
        }
        fullRows620.push({
          id: 'shared-x',
          key: 'antigravity:shared-x',
          provider: 'antigravity',
          title: 'AG Shared',
          status: 'idle',
          at: baseAt + 200
        });
        fullRows620.push({
          id: 'shared-x',
          key: 'claude:shared-x',
          provider: 'claude',
          title: 'Claude Shared',
          status: 'idle',
          at: baseAt + 100
        });
        fullRows620.push({
          id: 'keyless-shared',
          provider: 'claude',
          title: 'Keyless Claude',
          status: 'idle',
          at: baseAt + 300
        });
        fullRows620.push({
          id: 'keyless-shared',
          key: 'antigravity:keyless-shared',
          provider: 'antigravity',
          title: 'AG Keyed Shared',
          status: 'idle',
          at: baseAt + 250
        });
        fullRows620.push({
          id: 'keyless-del',
          provider: 'claude',
          title: 'Keyless To Delete',
          status: 'idle',
          at: baseAt + 50
        });
        const expectedInitRawRows = fullRows620.length; // 623
        const expectedInitUnifiedRows = 621; // 618 + shared-x + keyless-shared + keyless-del
        const expectedAfterPatchUnifiedRows = 621; // +ws-r-new -keyless-del (claude:shared-x remains)
        const expectedAfterPatchRawRows = 622; // 623 + ws-r-new - antigravity:shared-x - keyless-del

        const buildWsSnapshot = (rowsArr, genAt = Date.now()) => ({
          generatedAt: genAt,
          device: { id: 'ws-dev-1', name: 'WS Dev 1', role: 'primary' },
          devices: [{ id: 'ws-dev-1', name: 'WS Dev 1', online: true, local: true, sessionCount: rowsArr.length, lastSeen: genAt }],
          total: rowsArr.length,
          rows: rowsArr,
          providers: {
            antigravity: { signedIn: true, accounts: [] },
            claude: { signedIn: true, accounts: [] }
          },
          summary: { today: { tokens: 12000, sessions: rowsArr.length } },
          topSessions: rowsArr.slice(0, 5)
        });

        // 1. Connect localWs on /api/ws and receive initial seq: 1 state (620 rows)
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs(${JSON.stringify(wsHttpBase)}, { wsPath: '/api/ws' });
          return true;
        })()`);
        await waitForCond(() => localAuthDone && wsByRole.local, 'localWs auth');
        const localAuthMsg = recvLocalMsgs.find((m) => m.type === 'auth');
        assert(localAuthMsg, 'Expected localWs auth message');
        assert.strictEqual(localAuthMsg.protocol, 2, 'Expected protocol === 2 on localWs auth');
        assert.strictEqual(localAuthMsg.supportsRowPatch, true, 'Expected supportsRowPatch === true on localWs auth');
        sendWsJson(wsByRole.local, {
          type: 'state',
          seq: 1,
          deviceId: 'ws-dev-1',
          state: buildWsSnapshot(fullRows620, baseAt)
        });

        const s1 = await waitForCond(
          () =>
            evalJs(`(() => {
              const st = window.__theoTestWs.getState();
              const stats = window.__theoWsDeltaStats || {};
              const devRows = (st?.rows || []).filter((r) => r.deviceId === 'ws-dev-1');
              const baseRows = window.__theoTestWs.getBaselineRows('local', 'ws-dev-1');
              if (stats.stateFrames < 1 || stats.lastSeq !== 1 || devRows.length !== ${expectedInitUnifiedRows}) return null;
              return { devRowsCount: devRows.length, baseRowsCount: baseRows.length, stats: { ...stats } };
            })()`),
          'initial seq:1 baseline state'
        );
        assert.strictEqual(
          s1.devRowsCount,
          expectedInitUnifiedRows,
          `Initial unified ws-dev-1 rows should equal ${expectedInitUnifiedRows}`
        );
        assert.strictEqual(
          s1.baseRowsCount,
          expectedInitRawRows,
          `Initial baseline ws-dev-1 raw rows should equal ${expectedInitRawRows}`
        );

        // 2. Apply local optimistic override on ws-r-1, then send seq: 2 rowPatch with upsert, add, keyless promotion/removal & cross-provider shared-id removal
        await evalJs(`(() => {
          window.__theoTestWs.noteRowOverride('ws-r-1', { unread: true });
          return true;
        })()`);
        sendWsJson(wsByRole.local, {
          type: 'rowPatch',
          seq: 2,
          deviceId: 'ws-dev-1',
          generatedAt: baseAt + 2000,
          total: expectedAfterPatchRawRows,
          upserts: [
            {
              id: 'ws-r-2',
              key: 'antigravity:ws-r-2',
              provider: 'antigravity',
              title: 'WS Row 2',
              status: 'running',
              at: baseAt + 500
            },
            {
              id: 'ws-r-new',
              key: 'antigravity:ws-r-new',
              provider: 'antigravity',
              title: 'Added By Patch',
              status: 'running',
              at: baseAt + 400
            },
            {
              id: 'keyless-shared',
              key: 'claude:keyless-shared',
              provider: 'claude',
              title: 'Promoted Claude Keyless',
              status: 'running',
              at: baseAt + 600
            }
          ],
          removedIds: ['shared-x', 'keyless-del'],
          removedKeys: ['antigravity:shared-x']
        });

        const s2 = await waitForCond(
          () =>
            evalJs(`(() => {
              const stats = window.__theoWsDeltaStats || {};
              if (stats.patchFrames < 1 || stats.lastSeq < 2) return null;
              const rows = (window.__theoTestWs.getState()?.rows || []).filter((r) => r.deviceId === 'ws-dev-1');
              const baseRows = window.__theoTestWs.getBaselineRows('local', 'ws-dev-1');
              const r1 = rows.find((r) => r.id === 'ws-r-1');
              const r2 = rows.find((r) => r.id === 'ws-r-2');
              const rNew = rows.find((r) => r.id === 'ws-r-new');
              const rShared = rows.find((r) => r.id === 'shared-x');
              const keylessShared = baseRows.filter((r) => r.id === 'keyless-shared');
              const promotedClaude = keylessShared.find((r) => r.key === 'claude:keyless-shared');
              const agKeyed = keylessShared.find((r) => r.key === 'antigravity:keyless-shared');
              return {
                devRowsCount: rows.length,
                baseRowsCount: baseRows.length,
                r1Unread: Boolean(r1?.unread),
                r2Status: r2?.status || '',
                rNewTitle: rNew?.title || '',
                rSharedProvider: rShared?.provider || '',
                rSharedTitle: rShared?.title || '',
                rSharedKey: rShared?.key || '',
                keylessSharedCount: keylessShared.length,
                promotedStatus: promotedClaude?.status || '',
                promotedTitle: promotedClaude?.title || '',
                agKeyedTitle: agKeyed?.title || '',
                hasKeylessDel: baseRows.some((r) => r.id === 'keyless-del')
              };
            })()`),
          'seq:2 rowPatch with override & cross-provider/keyless guards'
        );
        assert.strictEqual(
          s2.devRowsCount,
          expectedAfterPatchUnifiedRows,
          `After removing antigravity:shared-x and keyless-del and adding ws-r-new, unified row count should be ${expectedAfterPatchUnifiedRows}`
        );
        assert.strictEqual(
          s2.baseRowsCount,
          expectedAfterPatchRawRows,
          `Baseline raw rows after seq:2 rowPatch should be ${expectedAfterPatchRawRows}`
        );
        assert.strictEqual(s2.r1Unread, true, 'Local optimistic override (unread: true) on ws-r-1 must survive rowPatch');
        assert.strictEqual(s2.r2Status, 'running', 'rowPatch upsert should update ws-r-2 status');
        assert.strictEqual(s2.rNewTitle, 'Added By Patch', 'rowPatch should insert ws-r-new');
        assert.strictEqual(s2.rSharedProvider, 'claude', 'Cross-provider shared-id removal must keep claude:shared-x intact');
        assert.strictEqual(s2.rSharedTitle, 'Claude Shared');
        assert.strictEqual(s2.keylessSharedCount, 2, 'Keyless row promotion must update existing keyless entry without duplicating provider row');
        assert.strictEqual(s2.promotedStatus, 'running');
        assert.strictEqual(s2.promotedTitle, 'Promoted Claude Keyless');
        assert.strictEqual(s2.agKeyedTitle, 'AG Keyed Shared');
        assert.strictEqual(s2.hasKeylessDel, false, 'Explicit removedKeys must still delete baseline rows with empty raw key matched via removedIds');

        // 3. Connect edgeWs sending 100-row compact host_state for ws-dev-1; assert suppressed while localWs is authoritative
        await evalJs(`(() => {
          window.__theoTestWs.connectEdgeWs(${JSON.stringify(wsHttpBase + '/edge/ws')});
          return true;
        })()`);
        await waitForCond(() => edgeAuthDone && wsByRole.edge, 'edgeWs auth');
        const edgeAuthMsg = recvEdgeMsgs.find((m) => m.type === 'auth_client');
        assert(edgeAuthMsg, 'Expected edgeWs auth_client message');
        assert.strictEqual(edgeAuthMsg.protocol, 2, 'Expected protocol === 2 on edgeWs auth_client');
        assert.strictEqual(edgeAuthMsg.supportsRowPatch, true, 'Expected supportsRowPatch === true on edgeWs auth_client');
        const edgeRows100 = [];
        for (let i = 0; i < 100; i += 1) {
          edgeRows100.push({
            id: `edge-r-${i}`,
            key: `antigravity:edge-r-${i}`,
            provider: 'antigravity',
            title: `Edge Row ${i}`,
            status: 'idle',
            at: baseAt + 4000 - i
          });
        }
        sendWsJson(wsByRole.edge, {
          type: 'host_state',
          deviceId: 'ws-dev-1',
          snapshot: buildWsSnapshot(edgeRows100, baseAt + 5000)
        });
        const s3 = await waitForCond(
          () =>
            evalJs(`(() => {
              const stats = window.__theoWsDeltaStats || {};
              if (stats.edgeSuppressedForLocal < 1) return null;
              const rows = (window.__theoTestWs.getState()?.rows || []).filter((r) => r.deviceId === 'ws-dev-1');
              return { devRowsCount: rows.length, hasWs0: rows.some((r) => r.id === 'ws-r-0'), hasEdge0: rows.some((r) => r.id === 'edge-r-0') };
            })()`),
          'edgeWs suppression while localWs authoritative'
        );
        assert.strictEqual(
          s3.devRowsCount,
          expectedAfterPatchUnifiedRows,
          'Compact edge host_state must not truncate authoritative localWs rows'
        );
        assert.strictEqual(s3.hasWs0, true);
        assert.strictEqual(s3.hasEdge0, false);

        // 4. Out-of-order seq: 9 rowPatch deletes ws-r-4 -> rejected + triggers resync_state -> seq: 10 state + seq: 11 rowPatch recovers
        sendWsJson(wsByRole.local, {
          type: 'rowPatch',
          seq: 9,
          deviceId: 'ws-dev-1',
          generatedAt: baseAt + 7000,
          upserts: [],
          removedIds: ['ws-r-4'],
          removedKeys: ['antigravity:ws-r-4']
        });
        await waitForCond(
          () => recvLocalMsgs.some((m) => m.type === 'resync_state'),
          'server receipt of resync_state on seq gap'
        );
        const midCheck = await evalJs(`(() => {
          const stats = window.__theoWsDeltaStats || {};
          const rows = (window.__theoTestWs.getState()?.rows || []).filter((r) => r.deviceId === 'ws-dev-1');
          return { resyncRequests: stats.resyncRequests, hasWs4: rows.some((r) => r.id === 'ws-r-4'), lastSeq: stats.lastSeq };
        })()`);
        assert(midCheck.resyncRequests >= 1, 'Expected resyncRequests >= 1 on seq gap');
        assert.strictEqual(midCheck.hasWs4, true, 'Out-of-order seq:9 removal must not apply before resync');
        assert.strictEqual(midCheck.lastSeq, 2);

        sendWsJson(wsByRole.local, {
          type: 'state',
          seq: 10,
          deviceId: 'ws-dev-1',
          state: buildWsSnapshot(fullRows620, baseAt + 8000)
        });
        await new Promise((r) => setTimeout(r, 40));
        sendWsJson(wsByRole.local, {
          type: 'rowPatch',
          seq: 11,
          deviceId: 'ws-dev-1',
          generatedAt: baseAt + 9000,
          upserts: [
            {
              id: 'ws-r-4',
              key: 'antigravity:ws-r-4',
              provider: 'antigravity',
              title: 'Recovered After Resync',
              status: 'running',
              at: baseAt + 900
            }
          ],
          removedIds: [],
          removedKeys: []
        });
        const s4 = await waitForCond(
          () =>
            evalJs(`(() => {
              const stats = window.__theoWsDeltaStats || {};
              if (stats.lastSeq !== 11) return null;
              const r4 = (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'ws-r-4' && r.deviceId === 'ws-dev-1');
              return { lastSeq: stats.lastSeq, r4Title: r4?.title || '' };
            })()`),
          'seq:10 state + seq:11 recovery'
        );
        assert.strictEqual(s4.r4Title, 'Recovered After Resync');

        // 5. Edge failover when newer edge host_state is cached and localWs closes
        sendWsJson(wsByRole.edge, {
          type: 'host_state',
          deviceId: 'ws-dev-1',
          snapshot: buildWsSnapshot(edgeRows100, baseAt + 25000)
        });
        await waitForCond(
          () => evalJs('(window.__theoWsDeltaStats?.edgeSuppressedForLocal || 0) >= 2'),
          'second edge host_state cached while suppressed'
        );
        await evalJs(`(() => {
          window.__theoTestWs.disconnectLocal();
          return true;
        })()`);
        const s5 = await waitForCond(
          () =>
            evalJs(`(() => {
              const rows = (window.__theoTestWs.getState()?.rows || []).filter((r) => r.deviceId === 'ws-dev-1');
              if (rows.length !== 100) return null;
              return { devRowsCount: rows.length, hasEdge0: rows.some((r) => r.id === 'edge-r-0') };
            })()`),
          'edgeWs failover on localWs close'
        );
        assert.strictEqual(s5.devRowsCount, 100);
        assert.strictEqual(s5.hasEdge0, true);

        // 6. Edge WS host_row_patch seq gap -> rpc_cmd getState -> cooldown suppression when seq omitted -> seq:26 recovery + seq:27 patch
        const edgeRpcCmdCount = () =>
          recvEdgeMsgs.filter((m) => m.type === 'rpc_cmd' && m.action === 'getState').length;
        const patchFramesBeforeEdge = await evalJs('(window.__theoWsDeltaStats?.patchFrames || 0)');
        sendWsJson(wsByRole.edge, {
          type: 'host_row_patch',
          deviceId: 'ws-dev-1',
          seq: 25,
          generatedAt: baseAt + 26000,
          upserts: [
            {
              id: 'edge-r-0',
              key: 'antigravity:edge-r-0',
              provider: 'antigravity',
              title: 'Premature',
              status: 'running',
              at: baseAt + 26000
            }
          ],
          removedIds: [],
          removedKeys: []
        });
        const firstEdgeRpc = await waitForCond(
          () => recvEdgeMsgs.find((m) => m.type === 'rpc_cmd' && m.action === 'getState'),
          'Edge WS rpc_cmd getState on host_row_patch seq gap'
        );
        sendWsJson(wsByRole.edge, {
          type: 'rpc_res',
          reqId: firstEdgeRpc.reqId,
          deviceId: 'ws-dev-1',
          ok: true,
          result: { ok: true, state: buildWsSnapshot(edgeRows100, baseAt + 26500) }
        });
        await new Promise((r) => setTimeout(r, 80));
        const resyncCountBeforeCooldown = await evalJs('(window.__theoWsDeltaStats?.resyncRequests || 0)');
        sendWsJson(wsByRole.edge, {
          type: 'host_row_patch',
          deviceId: 'ws-dev-1',
          seq: 25,
          generatedAt: baseAt + 26600,
          upserts: [
            {
              id: 'edge-r-0',
              key: 'antigravity:edge-r-0',
              provider: 'antigravity',
              title: 'Premature 2',
              status: 'running',
              at: baseAt + 26600
            }
          ],
          removedIds: [],
          removedKeys: []
        });
        await new Promise((r) => setTimeout(r, 60));
        const cooldownCheck = await evalJs(`(() => ({
          resyncRequests: window.__theoWsDeltaStats?.resyncRequests || 0,
          edge0Title: (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'edge-r-0' && r.deviceId === 'ws-dev-1')?.title || ''
        }))()`);
        assert.strictEqual(
          cooldownCheck.resyncRequests,
          resyncCountBeforeCooldown,
          '1500ms resync cooldown must suppress immediate duplicate Edge getState after seq-less rpc_res'
        );
        assert.strictEqual(edgeRpcCmdCount(), 1, 'Expected only 1 Edge getState RPC during cooldown window');
        assert.strictEqual(cooldownCheck.edge0Title, 'Edge Row 0', 'Out-of-order seq:25 patch must not mutate edge-r-0');

        await new Promise((r) => setTimeout(r, 1550));
        sendWsJson(wsByRole.edge, {
          type: 'host_row_patch',
          deviceId: 'ws-dev-1',
          seq: 25,
          generatedAt: baseAt + 26800,
          upserts: [
            {
              id: 'edge-r-0',
              key: 'antigravity:edge-r-0',
              provider: 'antigravity',
              title: 'Premature 3',
              status: 'running',
              at: baseAt + 26800
            }
          ],
          removedIds: [],
          removedKeys: []
        });
        const secondEdgeRpc = await waitForCond(
          () => recvEdgeMsgs.find((m) => m.type === 'rpc_cmd' && m.action === 'getState' && m.reqId !== firstEdgeRpc.reqId),
          'Second Edge WS rpc_cmd getState after cooldown'
        );
        sendWsJson(wsByRole.edge, {
          type: 'rpc_res',
          reqId: secondEdgeRpc.reqId,
          deviceId: 'ws-dev-1',
          ok: true,
          result: { ok: true, seq: 26, state: buildWsSnapshot(edgeRows100, baseAt + 27000) }
        });
        await waitForCond(
          () => evalJs('(window.__theoWsDeltaStats?.lastSeq || 0) === 26'),
          'Edge WS getState seq:26 recovery'
        );
        sendWsJson(wsByRole.edge, {
          type: 'host_row_patch',
          deviceId: 'ws-dev-1',
          seq: 27,
          generatedAt: baseAt + 28000,
          upserts: [
            {
              id: 'edge-r-0',
              key: 'antigravity:edge-r-0',
              provider: 'antigravity',
              title: 'Edge Patched Seq 27',
              status: 'running',
              at: baseAt + 28000
            }
          ],
          removedIds: [],
          removedKeys: []
        });
        const s6 = await waitForCond(
          () =>
            evalJs(`(() => {
              const stats = window.__theoWsDeltaStats || {};
              const row = (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'edge-r-0' && r.deviceId === 'ws-dev-1');
              if (stats.lastSeq !== 27 || !row || row.title !== 'Edge Patched Seq 27') return null;
              return { lastSeq: stats.lastSeq, patchFrames: stats.patchFrames, title: row.title, status: row.status };
            })()`),
          'Edge WS host_row_patch seq:27 apply'
        );
        assert.strictEqual(s6.lastSeq, 27);
        assert(s6.patchFrames > patchFramesBeforeEdge, 'Expected patchFrames to increment on Edge seq:27 patch');
        assert.strictEqual(s6.title, 'Edge Patched Seq 27');
        assert.strictEqual(s6.status, 'running');

        await cdp.send(
          'Emulation.setDeviceMetricsOverride',
          { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false },
          sessionId
        );
        await new Promise((r) => setTimeout(r, 80));
        const uiGate = await evalJs(`(() => ({
          titles: document.querySelectorAll('[title]').length,
          overflow: document.documentElement.scrollWidth - window.innerWidth
        }))()`);
        assert.strictEqual(uiGate.titles, 0, 'Expected 0 [title] elements after WS delta updates');
        assert(uiGate.overflow <= 0, `Expected <= 0 horizontal overflow on desktop, got ${uiGate.overflow}`);
        console.log('[PASS] Adversarial #20: Incremental WS rowPatch delta sync, cross-provider bare-id guard, seq gap resync & dual-socket failover verified');
      } finally {
        try {
          await evalJs('window.__theoTestWs?.disconnectAll?.()');
        } catch {}
        for (const s of wsClients) {
          try {
            s.destroy();
          } catch {}
        }
        await new Promise((r) => mockWsSrv.close(r));
      }
    }

    // Adversarial #21: v74 Live GetUserStatus model-capacity sync, dual-tone +Nk soft-overrun ring,
    // and (v76) Pinned Constraints removed: no strip, no composer button, no /pin command, stale cached pins inert
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    const v73SeedOk = await evalJs(`(() => {
      const now = Date.now();
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      snap.antigravityModelCatalog = {
        source: 'GetUserStatus',
        updatedAt: now,
        models: [
          {
            modelId: 'MODEL_PLACEHOLDER_M777',
            label: 'Gemini 5 Nova (High)',
            baseLabel: 'Gemini 5 Nova',
            aliases: ['MODEL_PLACEHOLDER_M777', 'Gemini 5 Nova'],
            isFirstPartyGemini: true,
            isClaudeLike: false,
            supportsThinking: true,
            maxContextTokens: 512000,
            softCompactionTargetTokens: 512000,
            hardMaxTokens: 1000000
          },
          {
            modelId: 'MODEL_PLACEHOLDER_M402',
            label: 'Claude Opus 5.5 (High)',
            baseLabel: 'Claude Opus 5.5',
            aliases: ['MODEL_PLACEHOLDER_M402', 'Claude Opus 5.5'],
            isFirstPartyGemini: false,
            isClaudeLike: true,
            supportsThinking: true,
            maxContextTokens: 256000,
            softCompactionTargetTokens: 256000,
            hardMaxTokens: 256000
          },
          {
            modelId: 'MODEL_OPENAI_GPT_OSS_120B_MEDIUM',
            label: 'GPT-OSS 120B (Medium)',
            baseLabel: 'GPT-OSS 120B',
            aliases: ['MODEL_OPENAI_GPT_OSS_120B_MEDIUM', 'GPT-OSS 120B'],
            isFirstPartyGemini: false,
            isClaudeLike: false,
            supportsThinking: false,
            maxContextTokens: 128000,
            softCompactionTargetTokens: 128000,
            hardMaxTokens: 128000
          },
          {
            modelId: 'MODEL_PLACEHOLDER_M409',
            label: 'Claude Opus 6 (High)',
            baseLabel: 'Claude Opus 6',
            aliases: ['MODEL_PLACEHOLDER_M409', 'Claude Opus 6'],
            isFirstPartyGemini: false,
            isClaudeLike: true,
            supportsThinking: true,
            maxContextTokens: 1000000,
            softCompactionTargetTokens: 1000000,
            hardMaxTokens: 1000000
          },
          {
            modelId: 'MODEL_PLACEHOLDER_M779',
            label: 'Gemini Pro3',
            baseLabel: 'Gemini Pro3',
            aliases: ['MODEL_PLACEHOLDER_M779', 'Gemini Pro3'],
            isFirstPartyGemini: true,
            isClaudeLike: false,
            supportsThinking: true,
            maxContextTokens: 1000000,
            softCompactionTargetTokens: 1000000,
            hardMaxTokens: 1000000
          },
          {
            modelId: 'MODEL_PLACEHOLDER_M437',
            label: 'Gemini 4 Carbon (Medium)',
            baseLabel: 'Gemini 4 Carbon',
            aliases: ['MODEL_PLACEHOLDER_M437', 'Gemini 4 Carbon (Medium)', 'Orchestrator (Carbon)'],
            isFirstPartyGemini: true,
            isClaudeLike: false,
            supportsThinking: false,
            maxContextTokens: 0,
            softCompactionTargetTokens: 256000,
            hardMaxTokens: 1000000
          },
          {
            modelId: 'MODEL_PLACEHOLDER_M667',
            label: 'Orchestrator (Carbon)',
            baseLabel: 'Orchestrator (Carbon)',
            aliases: ['MODEL_PLACEHOLDER_M667', 'Orchestrator (Carbon)'],
            isFirstPartyGemini: true,
            isClaudeLike: false,
            supportsThinking: false,
            maxContextTokens: 256000,
            softCompactionTargetTokens: 256000,
            hardMaxTokens: 1000000
          }
        ]
      };
      snap.rows = Array.isArray(snap.rows) ? snap.rows : [];
      const ovRow = snap.rows.find((r) => r && r.id === 'sess-ctx-overrun');
      if (ovRow) ovRow.deviceId = 'pc-workstation-b';
      snap.rows.unshift(
        {
          id: 'sess-ctx-live777',
          title: 'Live GetUserStatus Catalog 512k',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M777',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 256000,
          limitTokens: 0,
          at: now - 5000
        },
        {
          id: 'sess-ctx-gpt128',
          title: 'GPT-OSS 120B 128k Guard',
          provider: 'antigravity',
          model: 'MODEL_OPENAI_GPT_OSS_120B_MEDIUM',
          effort: 'medium',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 140000,
          limitTokens: 128000,
          at: now - 5500
        },
        {
          id: 'sess-ctx-claude1m-agy',
          title: 'Claude 1M Antigravity Parity',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M409',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 900000,
          limitTokens: 1000000,
          hardMaxTokens: 1000000,
          at: now - 6000
        },
        {
          id: 'sess-ctx-pro3',
          title: 'Gemini Pro3 512k Soft Overrun',
          provider: 'antigravity',
          model: 'Gemini Pro3',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 524600,
          limitTokens: 0,
          at: now - 6100
        },
        {
          id: 'sess-ctx-claude200',
          title: 'Claude Underscore 200K Guard',
          provider: 'antigravity',
          model: 'MODEL_CLAUDE_3_5_SONNET_200K',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 100000,
          limitTokens: 0,
          at: now - 6200
        },
        {
          id: 'sess-ctx-gpt4o128',
          title: 'GPT Underscore 128K Guard',
          provider: 'antigravity',
          model: 'MODEL_OPENAI_GPT_4O_128K',
          effort: 'medium',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 64000,
          limitTokens: 0,
          at: now - 6300
        },
        {
          id: 'sess-ctx-gemini1m',
          title: 'Gemini Underscore 1M Explicit',
          provider: 'antigravity',
          model: 'MODEL_GEMINI_2_5_PRO_1M',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 900000,
          limitTokens: 0,
          at: now - 6400
        },
        {
          id: 'sess-ctx-legacy-m667',
          title: 'Legacy M667 256k Catalog & Row Upgrade',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M667',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 442266,
          limitTokens: 256000,
          at: now - 4500
        }
      );
      rawCache.snapshot = snap;
      rawCache.state = snap;
      rawCache.threads = rawCache.threads || {};
      if (rawCache.threads['sess-ctx-overrun']) {
        rawCache.threads['sess-ctx-overrun'].deviceId = 'pc-workstation-b';
      }
      rawCache.threads['sess-ctx-gpt128'] = {
        id: 'sess-ctx-gpt128',
        provider: 'antigravity',
        model: 'MODEL_OPENAI_GPT_OSS_120B_MEDIUM',
        effort: 'medium',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_OPENAI_GPT_OSS_120B_MEDIUM',
          usedTokens: 140000,
          limitTokens: 128000
        },
        messages: [{ id: 'ctx-mgpt', role: 'user', text: 'Verify 128k third-party hard wall.', createdAt: new Date(now - 5500).toISOString() }]
      };
      rawCache.threads['sess-ctx-claude1m-agy'] = {
        id: 'sess-ctx-claude1m-agy',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M409',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M409',
          usedTokens: 900000,
          limitTokens: 1000000,
          hardMaxTokens: 1000000
        },
        messages: [{ id: 'ctx-mc1m', role: 'user', text: 'Verify 1M Claude parity on Antigravity.', createdAt: new Date(now - 6000).toISOString() }]
      };
      rawCache.threads['sess-ctx-live777'] = {
        id: 'sess-ctx-live777',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M777',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M777',
          usedTokens: 256000,
          limitTokens: 0
        },
        messages: [{ id: 'ctx-m777', role: 'user', text: 'Verify live M777 512k catalog.', createdAt: new Date(now - 5000).toISOString() }]
      };
      rawCache.threads['sess-ctx-pro3'] = {
        id: 'sess-ctx-pro3',
        provider: 'antigravity',
        model: 'Gemini Pro3',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'Gemini Pro3',
          usedTokens: 524600,
          limitTokens: 0
        },
        messages: [{ id: 'ctx-mpro3', role: 'user', text: 'Verify Gemini Pro3 512k soft overrun.', createdAt: new Date(now - 6100).toISOString() }]
      };
      rawCache.threads['sess-ctx-claude200'] = {
        id: 'sess-ctx-claude200',
        provider: 'antigravity',
        model: 'MODEL_CLAUDE_3_5_SONNET_200K',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_CLAUDE_3_5_SONNET_200K',
          usedTokens: 100000,
          limitTokens: 0
        },
        messages: [{ id: 'ctx-mc200', role: 'user', text: 'Verify underscore 200k Claude.', createdAt: new Date(now - 6200).toISOString() }]
      };
      rawCache.threads['sess-ctx-gpt4o128'] = {
        id: 'sess-ctx-gpt4o128',
        provider: 'antigravity',
        model: 'MODEL_OPENAI_GPT_4O_128K',
        effort: 'medium',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_OPENAI_GPT_4O_128K',
          usedTokens: 64000,
          limitTokens: 0
        },
        messages: [{ id: 'ctx-mg4o', role: 'user', text: 'Verify underscore 128k GPT-4o.', createdAt: new Date(now - 6300).toISOString() }]
      };
      rawCache.threads['sess-ctx-gemini1m'] = {
        id: 'sess-ctx-gemini1m',
        provider: 'antigravity',
        model: 'MODEL_GEMINI_2_5_PRO_1M',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_GEMINI_2_5_PRO_1M',
          usedTokens: 900000,
          limitTokens: 0
        },
        messages: [{ id: 'ctx-mg1m', role: 'user', text: 'Verify underscore 1M Gemini.', createdAt: new Date(now - 6400).toISOString() }]
      };
      rawCache.threads['sess-ctx-legacy-m667'] = {
        id: 'sess-ctx-legacy-m667',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M667',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M667',
          usedTokens: 442266,
          limitTokens: 256000
        },
        messages: [{ id: 'ctx-legm667', role: 'user', text: 'Verify legacy M667 256k -> 512k catalog and row upgrade.', createdAt: new Date(now - 4500).toISOString() }]
      };
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      localStorage.removeItem('theo_remote_outbox_v1');
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.selectedThreadId = 'sess-ctx-live777';
      prefs.threadModelConfig = {};
      prefs.selectedThinkingEffort = {};
      prefs.pendingRowOverrides = {};
      prefs.edgeRelayUrl = '';
      prefs.edgeAccessKey = '';
      prefs.cloudUrl = '';
      prefs.cloudKey = '';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      return true;
    })()`);
    assert.strictEqual(v73SeedOk, true);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 650));

    // 1. Live GetUserStatus M777 -> 512k resolution, picker entry, and M402 Claude 840k non-downgrade guard
    const v73CatalogCheck = await evalJs(`(() => {
      document.getElementById('composer-model-btn')?.click();
      const pickerHtml = document.getElementById('model-picker-body')?.innerHTML || '';
      document.getElementById('composer-model-btn')?.click();
      return {
        modelPill: document.getElementById('composer-model-label')?.textContent?.trim() || '',
        ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
        pickerHasLiveModel: pickerHtml.includes('Gemini 5 Nova'),
        titleCount: document.querySelectorAll('[title]').length,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      };
    })()`);
    assert.strictEqual(v73CatalogCheck.modelPill, 'Gemini 5 Nova (High)');
    assert.strictEqual(v73CatalogCheck.ctxPill, '256k / 512k · 50%');
    assert.strictEqual(v73CatalogCheck.pickerHasLiveModel, true, 'Model picker must expose live-synced Gemini 5 Nova');
    assert.strictEqual(v73CatalogCheck.titleCount, 0);
    assert.strictEqual(v73CatalogCheck.overflowX, 0);

    // M402 non-Gemini Claude entry must NOT be downgraded to 256k by an untrusted/mismatched catalog entry
    const chatM402Guard = await probeChatContext('sess-ctx-claude840');
    assert.strictEqual(chatM402Guard.ctxPill, '412k / 840k · 49%');
    const chatLegacyM402Guard = await probeChatContext('sess-ctx-legacy840');
    assert.strictEqual(chatLegacyM402Guard.ctxPill, '412k / 840k · 49%');

    // Override from a Gemini 1M-hardMax session to Claude Opus 5.5 (840k) must NOT leak stale hardMaxTokens: 1M
    await evalJs(`(() => {
      const now = Date.now();
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const snap = rawCache.snapshot || rawCache.state || {};
      snap.rows = Array.isArray(snap.rows) ? snap.rows : [];
      if (!snap.rows.some((r) => r && r.id === 'sess-ctx-gemini-1m-override')) {
        snap.rows.unshift({
          id: 'sess-ctx-gemini-1m-override',
          title: 'Gemini 1M Override Guard',
          provider: 'antigravity',
          model: 'MODEL_PLACEHOLDER_M667',
          effort: 'high',
          folder: 'isabi-app',
          status: 'completed',
          usedTokens: 900000,
          limitTokens: 256000,
          hardMaxTokens: 1000000,
          at: now - 4000
        });
      }
      rawCache.snapshot = snap;
      rawCache.state = snap;
      rawCache.threads = rawCache.threads || {};
      rawCache.threads['sess-ctx-gemini-1m-override'] = {
        id: 'sess-ctx-gemini-1m-override',
        provider: 'antigravity',
        model: 'MODEL_PLACEHOLDER_M667',
        effort: 'high',
        contextWindow: {
          provider: 'antigravity',
          modelLabel: 'MODEL_PLACEHOLDER_M667',
          usedTokens: 900000,
          limitTokens: 256000,
          hardMaxTokens: 1000000
        },
        messages: [{ id: 'ctx-m1m-ov', role: 'user', text: 'Verify override drops stale 1M hardMax.', createdAt: new Date(now - 4000).toISOString() }]
      };
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.threadModelConfig = prefs.threadModelConfig && typeof prefs.threadModelConfig === 'object' ? prefs.threadModelConfig : {};
      prefs.threadModelConfig['sess-ctx-gemini-1m-override'] = {
        customModel: 'Claude Opus 5.5',
        modelId: 'claude-opus-5-5',
        effort: 'high'
      };
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      return true;
    })()`);
    const chatOverrideNo1MLeak = await probeChatContext('sess-ctx-gemini-1m-override');
    const overrideDomState = await evalJs(`(() => {
      const btn = document.getElementById('btn-ctx-window');
      const arc = document.getElementById('ctx-ring-overrun-circle');
      const banner = document.getElementById('ctx-overrun-banner');
      const state = {
        modelPill: document.getElementById('composer-model-label')?.textContent?.trim() || '',
        ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
        isSoftOverrun: Boolean(btn?.classList?.contains('is-soft-overrun')),
        arcHidden: Boolean(arc?.hidden),
        bannerHidden: Boolean(banner?.hidden)
      };
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.threadModelConfig = {};
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      return state;
    })()`);
    assert.strictEqual(chatOverrideNo1MLeak.modelPill, 'Claude Opus 5.5 (High)');
    assert.strictEqual(overrideDomState.modelPill, 'Claude Opus 5.5 (High)');
    assert.strictEqual(overrideDomState.ctxPill, '900k / 840k · 100%');
    assert.strictEqual(overrideDomState.isSoftOverrun, false, 'Claude 840k override must not inherit Gemini 1M hardMax as soft overrun');
    assert.strictEqual(overrideDomState.arcHidden, true, 'Claude 840k override must hide soft-overrun violet arc');
    assert.strictEqual(overrideDomState.bannerHidden, true, 'Claude 840k override must hide soft-overrun banner');

    // 2. Dual-tone +Nk soft-overrun progress ring on sess-ctx-overrun vs exact 256k non-overrun on sess-ctx-zero & Pinned Constraints DOM removed
    await probeChatContext('sess-ctx-overrun');
    const v73Overrun = await evalJs(`(() => {
      const btn = document.getElementById('btn-ctx-window');
      const arc = document.getElementById('ctx-ring-overrun-circle');
      const pill = document.getElementById('ctx-overrun-pill');
      const banner = document.getElementById('ctx-overrun-banner');
      return {
        isSoftOverrun: Boolean(btn?.classList?.contains('is-soft-overrun')),
        arcHidden: Boolean(arc?.hidden),
        arcStroke: arc ? getComputedStyle(arc).stroke : '',
        arcOffset: Number(arc?.getAttribute('stroke-dashoffset') || 56.5),
        overrunPillHidden: Boolean(pill?.hidden),
        overrunPillText: pill?.textContent?.trim() || '',
        ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
        bannerHidden: Boolean(banner?.hidden),
        bannerText: banner?.textContent?.trim() || '',
        pinNodeCount: document.querySelectorAll('[id*="chat-pin"], [id*="pin-constraints"], [class*="chat-pin"], .composer-pin-btn').length,
        titleCount: document.querySelectorAll('[title]').length,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      };
    })()`);
    assert.strictEqual(v73Overrun.isSoftOverrun, true);
    assert.strictEqual(v73Overrun.arcHidden, false);
    assert.strictEqual(v73Overrun.arcStroke, 'rgb(139, 124, 246)', 'Overrun ring must render the palette violet (--violet, dark #8B7CF6)');
    assert.ok(v73Overrun.arcOffset < 56.5, `Expected non-empty overrun arc stroke, got offset ${v73Overrun.arcOffset}`);
    assert.strictEqual(v73Overrun.overrunPillHidden, false);
    assert.strictEqual(v73Overrun.overrunPillText, '+12.6k');
    assert.strictEqual(v73Overrun.ctxPill, '525k / 512k · 100%');
    assert.strictEqual(v73Overrun.bannerHidden, false);
    assert.ok(v73Overrun.bannerText.includes('Soft compaction target 512k') && v73Overrun.bannerText.includes('Hard context ceiling 1M'), `Unexpected overrun banner: ${v73Overrun.bannerText}`);
    assert.strictEqual(v73Overrun.pinNodeCount, 0, 'Pinned constraints strip and composer pin button must not exist at >=85% context (removed in v76)');
    assert.strictEqual(v73Overrun.titleCount, 0);
    assert.strictEqual(v73Overrun.overflowX, 0);

    // Non-overrun exact 512k boundary must hide dual-tone overrun arc/pill/banner
    await probeChatContext('sess-ctx-zero');
    const v73ZeroCheck = await evalJs(`(() => ({
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun')),
      arcHidden: Boolean(document.getElementById('ctx-ring-overrun-circle')?.hidden),
      overrunPillHidden: Boolean(document.getElementById('ctx-overrun-pill')?.hidden),
      bannerHidden: Boolean(document.getElementById('ctx-overrun-banner')?.hidden)
    }))()`);
    assert.strictEqual(v73ZeroCheck.isSoftOverrun, false);
    assert.strictEqual(v73ZeroCheck.arcHidden, true);
    assert.strictEqual(v73ZeroCheck.overrunPillHidden, true);
    assert.strictEqual(v73ZeroCheck.bannerHidden, true);

    // Non-Gemini third-party 128k (GPT-OSS 120B) & 1M Claude-on-Antigravity parity guards
    await probeChatContext('sess-ctx-gpt128');
    const v73Gpt128 = await evalJs(`(() => ({
      ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun')),
      arcHidden: Boolean(document.getElementById('ctx-ring-overrun-circle')?.hidden)
    }))()`);
    assert.strictEqual(v73Gpt128.ctxPill, '140k / 128k · 100%');
    assert.strictEqual(v73Gpt128.isSoftOverrun, false, 'Third-party 128k model must never trigger Gemini soft-overrun headroom');
    assert.strictEqual(v73Gpt128.arcHidden, true);

    await probeChatContext('sess-ctx-claude1m-agy');
    const v73Claude1M = await evalJs(`(() => ({
      ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun')),
      arcHidden: Boolean(document.getElementById('ctx-ring-overrun-circle')?.hidden)
    }))()`);
    assert.strictEqual(v73Claude1M.ctxPill, '900k / 1M · 90%');
    assert.strictEqual(v73Claude1M.isSoftOverrun, false, 'Explicit 1M Claude config on Antigravity must agree with backend 1M soft target');
    assert.strictEqual(v73Claude1M.arcHidden, true);

    // Axis 7 negative boundary assertions in live PWA DOM: Pro3 o3 guard, _200K, _128K, and _1M underscore boundaries
    await probeChatContext('sess-ctx-pro3');
    const v74Pro3 = await evalJs(`(() => ({
      ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun')),
      arcHidden: Boolean(document.getElementById('ctx-ring-overrun-circle')?.hidden)
    }))()`);
    assert.strictEqual(v74Pro3.ctxPill, '525k / 512k · 100%');
    assert.strictEqual(v74Pro3.isSoftOverrun, true, 'Gemini Pro3 must keep 512k soft compaction target');
    assert.strictEqual(v74Pro3.arcHidden, false);

    await probeChatContext('sess-ctx-claude200');
    const v74C200 = await evalJs(`(() => ({
      ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun'))
    }))()`);
    assert.strictEqual(v74C200.ctxPill, '100k / 200k · 50%');
    assert.strictEqual(v74C200.isSoftOverrun, false);

    await probeChatContext('sess-ctx-gpt4o128');
    const v74G128 = await evalJs(`(() => ({
      ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun'))
    }))()`);
    assert.strictEqual(v74G128.ctxPill, '64k / 128k · 50%');
    assert.strictEqual(v74G128.isSoftOverrun, false);

    await probeChatContext('sess-ctx-gemini1m');
    const v74Gem1M = await evalJs(`(() => ({
      ctxPill: document.getElementById('ctx-pill-label')?.textContent?.trim() || '',
      isSoftOverrun: Boolean(document.getElementById('btn-ctx-window')?.classList?.contains('is-soft-overrun'))
    }))()`);
    assert.strictEqual(v74Gem1M.ctxPill, '900k / 1M · 90%');
    assert.strictEqual(v74Gem1M.isSoftOverrun, false);

    // Legacy M667 row + catalog 256k must auto-upgrade to 512k in both chat header and sessions list cards while keeping 128k / 840k cards intact
    const chatLegacyM667 = await probeChatContext('sess-ctx-legacy-m667');
    assert.strictEqual(chatLegacyM667.modelPill, 'Orchestrator (Carbon)');
    assert.strictEqual(chatLegacyM667.ctxPill, '442k / 512k · 86%');
    await evalJs(`(() => {
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.activeTab = 'sessions';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      return true;
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 600));
    const legacyCardProbe = await evalJs(`(() => {
      const readCard = (id) => {
        const el = document.querySelector('#view-sessions .session-card[data-session-id="' + id + '"]');
        return el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
      };
      return {
        legacyM667: readCard('sess-ctx-legacy-m667'),
        gpt128: readCard('sess-ctx-gpt128'),
        claude840: readCard('sess-ctx-claude840'),
        titleCount: document.querySelectorAll('[title]').length,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
      };
    })()`);
    assert.ok(
      legacyCardProbe.legacyM667.includes('Orchestrator (Carbon)') && legacyCardProbe.legacyM667.includes('442k / 512k · 86%'),
      `Session card for legacy 256k M667 must auto-upgrade to 442k / 512k · 86%, got: ${legacyCardProbe.legacyM667}`
    );
    assert.ok(legacyCardProbe.gpt128.includes('140k / 128k · 100%'), `GPT-OSS 120B card must stay 140k / 128k · 100%, got: ${legacyCardProbe.gpt128}`);
    assert.ok(legacyCardProbe.claude840.includes('412k / 840k · 49%'), `Claude Opus 5.5 card must stay 412k / 840k · 49%, got: ${legacyCardProbe.claude840}`);
    assert.strictEqual(legacyCardProbe.titleCount, 0);
    assert.strictEqual(legacyCardProbe.overflowX, 0);

    // 3. Pinned Constraints removed (v76). A cache written by v74 / v75 still carries pinnedConstraint on rows and
    // threads and a queued setPinnedConstraint in the outbox: none of it may render, throw or be re-sent as a pin.
    await evalJs(`(() => {
      const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
      const staleText = 'Stale v75 pin <img src=x onerror=alert(1)>';
      for (const key of ['snapshot', 'state']) {
        const rows = Array.isArray(rawCache?.[key]?.rows) ? rawCache[key].rows : [];
        for (const r of rows) {
          if (r && (r.id === 'sess-ctx-live777' || r.id === 'sess-ctx-overrun')) {
            r.pinnedConstraint = staleText;
            r.pinnedConstraintUpdatedAt = Date.now();
          }
        }
      }
      for (const tid of ['sess-ctx-live777', 'sess-ctx-overrun']) {
        if (rawCache.threads?.[tid]) {
          rawCache.threads[tid].pinnedConstraint = staleText;
          rawCache.threads[tid].pinnedConstraintUpdatedAt = Date.now();
        }
      }
      localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
      // A pin queued offline under v75, next to an ordinary queued command that must survive the boot clean-up.
      let staleOutbox = [];
      try { staleOutbox = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]'); } catch {}
      if (!Array.isArray(staleOutbox)) staleOutbox = [];
      staleOutbox.push(
        { id: 'cmd-stale-pin', type: 'setPinnedConstraint', sessionId: 'sess-ctx-overrun', text: 'x', updatedAt: Date.now(), createdAt: Date.now() },
        { id: 'cmd-keep-rename', type: 'renameSession', sessionId: 'sess-ctx-overrun', title: 'Kept', createdAt: Date.now() }
      );
      localStorage.setItem('theo_remote_outbox_v1', JSON.stringify(staleOutbox));
      window.__theoLastQuarantinedCmd = null;
      return true;
    })()`);
    // Boot only (no sync yet): the stale pin is dropped from storage at load, the ordinary command is kept.
    const { identifier: v76BootProbeId } = await cdp.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: `try { window.__theoOutboxAtBoot = localStorage.getItem('theo_remote_outbox_v1'); } catch {}` },
      sessionId
    );
    await probeChatContext('sess-ctx-overrun');
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: v76BootProbeId }, sessionId);
    const v76OutboxClean = await evalJs(`(() => {
      const before = JSON.parse(window.__theoOutboxAtBoot || '[]');
      const after = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]');
      const state = {
        seededPin: before.filter((c) => c && c.type === 'setPinnedConstraint').length,
        pinAfter: after.filter((c) => c && c.type === 'setPinnedConstraint').length,
        keptAfter: after.filter((c) => c && c.id === 'cmd-keep-rename').length,
        lastCmdType: window.__theoLastQuarantinedCmd?.type || ''
      };
      localStorage.setItem('theo_remote_outbox_v1', JSON.stringify(after.filter((c) => c && c.id !== 'cmd-keep-rename')));
      return state;
    })()`);
    assert.strictEqual(v76OutboxClean.seededPin, 1, 'The stale pin command must have been in storage when v76 booted');
    // pinAfter is the check that catches a broken clean-up: this harness never flushes the outbox during #21
    // (no local bridge, no mock WebSocket), so the two "dispatched / sent" checks below only guard a future change.
    assert.strictEqual(v76OutboxClean.pinAfter, 0, 'A setPinnedConstraint queued under v75 must be dropped from the outbox at boot');
    assert.notStrictEqual(v76OutboxClean.lastCmdType, 'setPinnedConstraint', 'The stale pin command must never be dispatched');
    assert.ok(
      v76OutboxClean.keptAfter === 1 || v76OutboxClean.lastCmdType === 'renameSession',
      `An ordinary queued command must survive the boot clean-up (still queued, or sent): ${JSON.stringify(v76OutboxClean)}`
    );
    const v76PinGoneOverrun = await evalJs(`({
      pinNodeCount: document.querySelectorAll('[id*="chat-pin"], [id*="pin-constraints"], [class*="chat-pin"], .composer-pin-btn').length,
      staleShown: document.body.innerHTML.includes('Stale v75 pin'),
      composerPresent: Boolean(document.getElementById('composer-input')),
      titleCount: document.querySelectorAll('[title]').length,
      overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    })`);
    assert.strictEqual(v76PinGoneOverrun.pinNodeCount, 0, 'No pin strip or pin button may exist on a >=85% session');
    assert.strictEqual(v76PinGoneOverrun.staleShown, false, 'A stale cached pinnedConstraint must never render');
    assert.strictEqual(v76PinGoneOverrun.composerPresent, true);
    assert.strictEqual(v76PinGoneOverrun.titleCount, 0);
    assert.strictEqual(v76PinGoneOverrun.overflowX, 0);

    await probeChatContext('sess-ctx-live777');
    const v76SlashPin = await evalJs(`(async () => {
      const composer = document.getElementById('composer-input');
      const sendBtn = document.getElementById('composer-send-btn');
      const pop = document.getElementById('composer-slash-popover');
      composer.focus();
      composer.value = '/pi';
      composer.setSelectionRange(3, 3);
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 40));
      const slashLabels = Array.from(pop.querySelectorAll('.slash-pop-lbl')).map((el) => el.textContent.trim());
      composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));
      composer.value = '/';
      composer.setSelectionRange(1, 1);
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 40));
      const allSlashLabels = Array.from(pop.querySelectorAll('.slash-pop-lbl')).map((el) => el.textContent.trim());
      composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));

      // "/pin <text>" is no longer intercepted: it goes to the session as an ordinary prompt, unchanged.
      window.__theoLastQuarantinedCmd = null;
      composer.value = '/pin Zero Microsoft deps';
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 80));
      const sent = window.__theoLastQuarantinedCmd || null;
      const outbox = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]');
      return {
        slashLabels,
        allSlashLabels,
        sentType: sent?.type || '',
        sentPrompt: String(sent?.prompt || ''),
        sentId: String(sent?.id || sent?.threadId || ''),
        outboxPinCmds: (Array.isArray(outbox) ? outbox : []).filter((c) => c && c.type === 'setPinnedConstraint').length,
        pinNodeCount: document.querySelectorAll('[id*="chat-pin"], [id*="pin-constraints"], [class*="chat-pin"], .composer-pin-btn').length,
        staleShown: document.body.innerHTML.includes('Stale v75 pin'),
        composerValue: composer.value
      };
    })()`);
    assert.ok(!v76SlashPin.slashLabels.includes('/pin'), `/pin must be gone from the slash menu, got: ${v76SlashPin.slashLabels.join(', ')}`);
    assert.ok(v76SlashPin.allSlashLabels.includes('/compact'), `Slash menu must still list /compact, got: ${v76SlashPin.allSlashLabels.join(', ')}`);
    assert.ok(!v76SlashPin.allSlashLabels.includes('/pin'), '/pin must be gone from the full slash menu');
    assert.strictEqual(v76SlashPin.sentType, 'send', 'A "/pin ..." message must be sent as an ordinary prompt');
    assert.strictEqual(v76SlashPin.sentPrompt, '/pin Zero Microsoft deps', 'The prompt must be forwarded unchanged');
    assert.strictEqual(v76SlashPin.outboxPinCmds, 0, 'No setPinnedConstraint command may be queued');
    assert.strictEqual(v76SlashPin.pinNodeCount, 0);
    assert.strictEqual(v76SlashPin.staleShown, false);
    assert.strictEqual(v76SlashPin.composerValue, '', 'Composer must clear after the send');

    // Static: the shipped app, shell and stylesheet carry no pin-constraint code at all.
    {
      const fsPin = require('fs');
      const pathPin = require('path');
      const rootPin = pathPin.join(__dirname, '..');
      const pinRe = /pinnedConstraint|setPinnedConstraint|chat-pin|pin-constraints|PinStrip|composer-pin-btn|act === 'pin'/;
      const diskModules = fsPin.readdirSync(pathPin.join(rootPin, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`);
      for (const rel of [...diskModules, 'index.html', 'css/theo.css', 'sw.js']) {
        // The one allowed mention: the boot clean-up that names the retired command type in order to drop it.
        const src = fsPin
          .readFileSync(pathPin.join(rootPin, rel), 'utf8')
          .split('\n')
          .filter((ln) => !ln.includes('LEGACY_DROPPED_CMD_TYPES = new Set('))
          .join('\n');
        const hit = src.match(pinRe);
        assert.strictEqual(hit, null, `${rel} still carries pin-constraint code: ${hit ? hit[0] : ''}`);
      }
    }

    // The PIN lock (unrelated to pin constraints, but its lock path called the removed helper) still engages cleanly.
    // (An exception on the lock path also fails the run through the suite-wide pageExceptions count.)
    await evalJs(`(() => { localStorage.setItem('theo_remote_pin_v1', '4321'); return true; })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 600));
    const v76PinLockAfter = await evalJs(`(() => {
      const overlay = document.getElementById('pin-overlay');
      const state = {
        overlayShown: Boolean(overlay && !overlay.hidden),
        shellInert: Boolean(document.querySelector('.app-shell')?.inert),
        bootClassCleared: !document.documentElement.classList.contains('pin-locked-boot')
      };
      localStorage.removeItem('theo_remote_pin_v1');
      localStorage.removeItem('theo_remote_pin_hash_v1');
      return state;
    })()`);
    assert.strictEqual(v76PinLockAfter.overlayShown, true, 'PIN lock overlay must show after reload with a PIN set (lock path must not throw)');
    assert.strictEqual(v76PinLockAfter.shellInert, true, 'App shell must be inert while PIN-locked');
    assert.strictEqual(v76PinLockAfter.bootClassCleared, true, 'pin-locked-boot must clear once the overlay is up (the lock function ran to the end)');
    await evalJs(`(() => {
      const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
      prefs.selectedThreadId = 'sess-ctx-live777';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      return true;
    })()`);
    await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
    await new Promise((r) => setTimeout(r, 600));
    const v76Unlocked = await evalJs(`({
      overlayHidden: Boolean(document.getElementById('pin-overlay')?.hidden),
      shellInert: Boolean(document.querySelector('.app-shell')?.inert)
    })`);
    assert.strictEqual(v76Unlocked.overlayHidden, true, 'PIN overlay must be gone once the test PIN is removed');
    assert.strictEqual(v76Unlocked.shellInert, false);
    console.log('[PASS] Adversarial #21: v74 Live GetUserStatus model-capacity sync, dual-tone +Nk soft-overrun ring, legacy 840k & override guards, & v76 Pinned Constraints removal (no strip, no button, no /pin, stale cached pins inert, PIN lock intact) verified');

    // -------------------------------------------------------------------------
    // Adversarial #22: v75 Cross-device prewarm_hint emission, deduplication & guards
    // -------------------------------------------------------------------------
    {
      const nodeCrypto22 = require('crypto');
      const hintSockets = new Set();
      const recvHints = [];

      const encodeHintWsFrame = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) {
          header = Buffer.from([0x81, len]);
        } else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        return Buffer.concat([header, payload]);
      };
      const sendHintWsJson = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodeHintWsFrame(obj));
        return true;
      };

      const hintWsServer = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      hintWsServer.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) {
          socket.destroy();
          return;
        }
        const accept = nodeCrypto22
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          [
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${accept}`,
            '',
            ''
          ].join('\r\n')
        );
        hintSockets.add(socket);
        const isEdge = String(req.url || '/').startsWith('/edge/ws');
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const payloadStart = offset + (masked ? 4 : 0);
            const rawPayload = Buffer.from(buf.subarray(payloadStart, payloadStart + len));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) {
              for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            }
            if (opcode === 0x8) {
              try { socket.end(); } catch {}
              return;
            }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (!m || typeof m !== 'object') continue;
            if (m.type === 'auth' || m.type === 'auth_client') {
              sendHintWsJson(socket, {
                type: 'auth_ok',
                role: 'client',
                device: { id: 'hint-dev-local', name: 'Local PC', role: 'host' },
                devices: [
                  { id: 'hint-dev-local', name: 'Local PC', online: true, local: !isEdge },
                  { id: 'hint-dev-peer', name: 'Peer PC', online: true }
                ],
                ...(!isEdge
                  ? {
                      state: {
                        generatedAt: Date.now(),
                        device: { id: 'hint-dev-local', name: 'Local PC' },
                        rows: [
                          {
                            id: 'hint-local-1',
                            key: 'antigravity:hint-local-1',
                            deviceId: 'hint-dev-local',
                            provider: 'antigravity',
                            title: 'Local Session',
                            status: 'completed',
                            at: Date.now() - 1000
                          }
                        ],
                        groups: []
                      }
                    }
                  : {})
              });
              if (isEdge) {
                sendHintWsJson(socket, {
                  type: 'host_state',
                  deviceId: 'hint-dev-peer',
                  deviceName: 'Peer PC',
                  seq: 1,
                  snapshot: {
                    generatedAt: Date.now(),
                    device: { id: 'hint-dev-peer', name: 'Peer PC' },
                    rows: [
                      {
                        id: 'hint-peer-2',
                        key: 'claude:hint-peer-2',
                        deviceId: 'hint-dev-peer',
                        provider: 'claude',
                        title: 'Peer Session',
                        status: 'completed',
                        at: Date.now() - 2000
                      }
                    ],
                    groups: []
                  }
                });
              }
            } else if (m.type === 'ping') {
              sendHintWsJson(socket, { type: 'pong', echoTs: m.ts });
            } else if (m.type === 'prewarm_hint') {
              recvHints.push({ transport: isEdge ? 'edge' : 'local', ...m });
            }
          }
        });
        socket.on('close', () => hintSockets.delete(socket));
        socket.on('error', () => hintSockets.delete(socket));
      });

      const waitHintCond = async (fn, label, timeoutMs = 5000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          const val = await fn();
          if (val) return val;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Adversarial #22 timed out waiting for: ${label}`);
      };

      await new Promise((resolve, reject) => {
        hintWsServer.listen(0, '127.0.0.1', resolve);
        hintWsServer.on('error', reject);
      });
      const hintPort = hintWsServer.address().port;

      try {
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.resetPrewarmHintCooldowns();
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${hintPort}', { wsPath: '/ws' });
          window.__theoTestWs.connectEdgeWs('ws://127.0.0.1:${hintPort}/edge/ws');
          return true;
        })()`);
        await waitHintCond(
          () => evalJs(`(() => {
            const rows = window.__theoTestWs.getState()?.rows || [];
            return rows.some((r) => r.id === 'hint-local-1') && rows.some((r) => r.id === 'hint-peer-2');
          })()`),
          'Adversarial #22 dual WS auth_ok'
        );

        const hintCheck = await evalJs(`(() => {
          const before = window.__theoWsDeltaStats?.prewarmHintsSent || 0;
          const rNew = window.__theoTestWs.emitPrewarmHint('__new__');
          const rDraft = window.__theoTestWs.emitPrewarmHint('draft-new-99');
          const rLocal1 = window.__theoTestWs.emitPrewarmHint('hint-local-1', { source: 'tap' });
          const rLocalDup = window.__theoTestWs.emitPrewarmHint('hint-local-1', { source: 'tap' });
          const rPeer = window.__theoTestWs.emitPrewarmHint('hint-peer-2', { source: 'inspector' });
          return {
            rNew, rDraft, rLocal1, rLocalDup, rPeer,
            deltaSent: (window.__theoWsDeltaStats?.prewarmHintsSent || 0) - before
          };
        })()`);
        assert.strictEqual(hintCheck.rNew, false, '__new__ must never emit prewarm_hint');
        assert.strictEqual(hintCheck.rDraft, false, 'draft-new-* must never emit prewarm_hint');
        assert.strictEqual(hintCheck.rLocal1, 'local', 'Local row routes prewarm_hint via local WS');
        assert.strictEqual(hintCheck.rLocalDup, false, '12s cooldown must suppress immediate duplicate prewarm_hint');
        assert.strictEqual(hintCheck.rPeer, 'edge', 'Peer device row routes prewarm_hint via Edge WS');
        assert.strictEqual(hintCheck.deltaSent, 2);

        await waitHintCond(() => recvHints.length >= 2, 'Server receives both prewarm_hint frames');
        assert.strictEqual(recvHints[0].transport, 'local');
        assert.strictEqual(recvHints[0].threadId, 'hint-local-1');
        assert.strictEqual(recvHints[0].provider, 'antigravity');
        assert.strictEqual(recvHints[1].transport, 'edge');
        assert.strictEqual(recvHints[1].threadId, 'hint-peer-2');
        assert.strictEqual(recvHints[1].targetDeviceId, 'hint-dev-peer');
        assert.strictEqual(recvHints[1].source, 'inspector');

        // Clicking a rendered session card emits prewarm_hint via setPinnedNav
        const clickedCard = await evalJs(`(() => {
          window.__theoTestWs.resetPrewarmHintCooldowns();
          document.querySelector('[data-tab="sessions"]')?.click();
          const card = document.querySelector('.session-card[data-session-id="hint-local-1"]');
          if (card) card.click();
          return Boolean(card);
        })()`);
        assert.strictEqual(clickedCard, true, 'Expected rendered .session-card for hint-local-1');
        await waitHintCond(
          () => recvHints.filter((m) => m.threadId === 'hint-local-1').length >= 2,
          'Session card click emits prewarm_hint'
        );
        // Cold-boot queued hint: disconnect WS, focus session while offline, reconnect -> flushes on welcome/auth_ok
        await evalJs(`(() => {
          window.__theoTestWs.disconnectAll();
          return true;
        })()`);
        await new Promise((r) => setTimeout(r, 80));
        const queuedCardOk = await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.resetPrewarmHintCooldowns();
          document.querySelector('[data-tab="sessions"]')?.click();
          const card = document.querySelector('.session-card[data-session-id="hint-local-1"]');
          if (card) card.click();
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${hintPort}', { wsPath: '/ws' });
          return Boolean(card);
        })()`);
        assert.strictEqual(queuedCardOk, true, 'Expected rendered .session-card for offline cold-boot check');
        await waitHintCond(
          () => recvHints.filter((m) => m.threadId === 'hint-local-1').length >= 3,
          'Pending cold-boot prewarm_hint flushes immediately upon WS welcome/auth_ok'
        );

        console.log('[PASS] Adversarial #22: v75 Cross-device prewarm_hint emission, cold-boot flush, cooldown dedup, & invalid-id guards verified');
      } finally {
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of hintSockets) { try { s.destroy(); } catch {} }
        await new Promise((r) => hintWsServer.close(r));
      }
    }

    // -------------------------------------------------------------------------
    // Adversarial #23: v76 Cross-Device Chat Pinning UI, Sorting, Archive & LWW Sync
    // -------------------------------------------------------------------------
    {
      const nodeCrypto23 = require('crypto');
      const pinSockets = new Set();
      let pinZeroGroupsMode = false;
      const now23 = Date.now();
      const basePinRows = [
        {
          id: 'pin-grp-old-pinned',
          key: 'antigravity:pin-grp-old-pinned',
          deviceId: 'pin-dev-local',
          provider: 'antigravity',
          title: 'Group Old Pinned',
          status: 'completed',
          group: 'grp-alpha',
          open: false,
          pinned: true,
          pinnedAt: now23 - 5000,
          pinUpdatedAt: now23 - 5000,
          at: now23 - 90000
        },
        {
          id: 'pin-grp-new-unpinned',
          key: 'claude:pin-grp-new-unpinned',
          deviceId: 'pin-dev-local',
          provider: 'claude',
          title: 'Group New Unpinned',
          status: 'completed',
          group: 'grp-alpha',
          open: false,
          pinned: false,
          pinnedAt: 0,
          pinUpdatedAt: 0,
          at: now23 - 1000
        },
        {
          id: 'pin-ug-pinned-closed',
          key: 'antigravity:pin-ug-pinned-closed',
          deviceId: 'pin-dev-local',
          provider: 'antigravity',
          title: 'Ungrouped Pinned Closed',
          status: 'completed',
          unread: false,
          open: false,
          pinned: true,
          pinnedAt: now23 - 4000,
          pinUpdatedAt: now23 - 4000,
          at: now23 - 80000
        },
        {
          id: 'pin-ug-new-unpinned',
          key: 'claude:pin-ug-new-unpinned',
          deviceId: 'pin-dev-local',
          provider: 'claude',
          title: 'Ungrouped New Unpinned',
          status: 'completed',
          unread: false,
          open: false,
          pinned: false,
          pinnedAt: 0,
          pinUpdatedAt: 0,
          at: now23 - 500
        }
      ];

      const encodePinWsFrame = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) header = Buffer.from([0x81, len]);
        else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        return Buffer.concat([header, payload]);
      };
      const sendPinWsJson = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodePinWsFrame(obj));
        return true;
      };

      const pinWsServer = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      pinWsServer.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) {
          socket.destroy();
          return;
        }
        const accept = nodeCrypto23
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
        );
        pinSockets.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendPinWsJson(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'pin-dev-local', name: 'Pin Local PC', role: 'host' },
                devices: [{ id: 'pin-dev-local', name: 'Pin Local PC', online: true, local: true }],
                state: pinZeroGroupsMode
                  ? {
                      generatedAt: now23 + 5000,
                      device: { id: 'pin-dev-local', name: 'Pin Local PC' },
                      groups: [],
                      rows: [
                        {
                          id: 'zg-pinned',
                          key: 'zg-pinned',
                          provider: 'antigravity',
                          title: 'Zero Group Pinned',
                          status: 'completed',
                          at: now23 - 200000,
                          pinned: true,
                          pinnedAt: now23 + 4000,
                          pinUpdatedAt: now23 + 4000,
                          archived: false,
                          group: null
                        },
                        {
                          id: 'zg-unpinned',
                          key: 'zg-unpinned',
                          provider: 'claude',
                          title: 'Zero Group Unpinned',
                          status: 'completed',
                          at: now23 - 1000,
                          pinned: false,
                          pinnedAt: 0,
                          pinUpdatedAt: 0,
                          archived: false,
                          group: null
                        }
                      ]
                    }
                  : {
                      generatedAt: now23,
                      device: { id: 'pin-dev-local', name: 'Pin Local PC' },
                      groups: [{ id: 'grp-alpha', name: 'Alpha', color: 'blue', collapsed: false }],
                      rows: basePinRows.map((r) => ({ ...r }))
                    }
              });
            } else if (m && m.type === 'ping') {
              sendPinWsJson(socket, { type: 'pong', echoTs: m.ts });
            }
          }
        });
        socket.on('close', () => pinSockets.delete(socket));
        socket.on('error', () => pinSockets.delete(socket));
      });

      const waitPinCond = async (fn, label, timeoutMs = 5000) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          const val = await fn();
          if (val) return val;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Adversarial #23 timed out waiting for: ${label}`);
      };

      await new Promise((resolve, reject) => {
        pinWsServer.listen(0, '127.0.0.1', resolve);
        pinWsServer.on('error', reject);
      });
      const pinPort = pinWsServer.address().port;

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          localStorage.removeItem('theo_remote_prefs_v1');
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoLastQuarantinedCmd = null;
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${pinPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean((window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'pin-grp-old-pinned'))`),
          'Adversarial #23 initial pin state loaded'
        );

        for (const f of allJsFiles) {
          assert.ok(!jsByFile[f].includes('M9.8 2.4l3.8 3.8'), `Legacy crooked pin polygon must stay replaced in js/${f}`);
        }

        // 1. Desktop IDE sidebar: pinned-first sort inside group & Ungrouped, pin indicator, hover click & contextmenu close
        const ideDesktopCheck = await evalJs(`(() => {
          const treeIds = [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')].map((el) => el.dataset.ideOpenSession);
          const grpPinnedEl = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"]');
          const ugUnpinnedRow = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"]');
          const pinBtn = ugUnpinnedRow?.querySelector('.ide-row-act.pin-act');
          const hasPinInd = Boolean(grpPinnedEl?.classList.contains('is-pinned') && grpPinnedEl?.querySelector('.ide-pin-ind'));
          return { treeIds, hasPinInd, hasPinBtn: Boolean(pinBtn), titles: document.querySelectorAll('[title]').length };
        })()`);
        assert.strictEqual(ideDesktopCheck.hasPinInd, true, 'Pinned IDE row must carry .is-pinned and .ide-pin-ind');
        assert.strictEqual(ideDesktopCheck.hasPinBtn, true);
        assert.strictEqual(ideDesktopCheck.titles, 0);
        assert.ok(
          ideDesktopCheck.treeIds.indexOf('pin-grp-old-pinned') < ideDesktopCheck.treeIds.indexOf('pin-grp-new-unpinned'),
          `Pinned older group chat must sort before newer unpinned chat: ${JSON.stringify(ideDesktopCheck.treeIds)}`
        );
        assert.ok(
          ideDesktopCheck.treeIds.indexOf('pin-ug-pinned-closed') < ideDesktopCheck.treeIds.indexOf('pin-ug-new-unpinned'),
          `Pinned older ungrouped chat must sort before newer unpinned chat: ${JSON.stringify(ideDesktopCheck.treeIds)}`
        );

        // 1b. Hovering .ide-pin-ind keeps it visible & avoids swapping archive/menu under cursor; keyboard :focus-within keeps .ide-tree-acts open
        const pinHoverRect = await evalJs(`(() => {
          const ind = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"] .ide-pin-ind');
          if (!ind) return null;
          ind.scrollIntoView({ block: 'center', inline: 'nearest' });
          const rect = ind.getBoundingClientRect();
          return { cx: Math.round(rect.left + rect.width / 2), cy: Math.round(rect.top + rect.height / 2) };
        })()`);
        assert.ok(pinHoverRect && pinHoverRect.cx > 0 && pinHoverRect.cy > 0, 'Must resolve bounding center of .ide-pin-ind');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pinHoverRect.cx, y: pinHoverRect.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 40));
        const pinHoverCheck = await evalJs(`(() => {
          const ind = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"] .ide-pin-ind');
          const hit = document.elementFromPoint(${pinHoverRect.cx}, ${pinHoverRect.cy});
          return {
            indDisplay: ind ? getComputedStyle(ind).display : 'missing',
            hitIsPinInd: Boolean(hit?.closest('.ide-pin-ind')),
            hitDangerous: Boolean(hit?.closest('[data-sess-act="archive"], [data-sess-ctx-menu]')),
            indRole: ind?.getAttribute('role') || null,
            indTag: ind?.tagName || ''
          };
        })()`);
        assert.notStrictEqual(pinHoverCheck.indDisplay, 'none', 'Passive .ide-pin-ind must stay visible on hover');
        assert.strictEqual(pinHoverCheck.hitIsPinInd, true, 'Hovering .ide-pin-ind must keep .ide-pin-ind under cursor');
        assert.strictEqual(pinHoverCheck.hitDangerous, false, 'Hovering .ide-pin-ind must never swap archive or context menu under cursor');
        assert.strictEqual(pinHoverCheck.indTag, 'SPAN', '.ide-pin-ind must be a passive span');
        assert.strictEqual(pinHoverCheck.indRole, null);

        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await new Promise((r) => setTimeout(r, 40));
        await evalJs(`(() => {
          const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"]');
          row?.focus?.();
          return true;
        })()`);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 }, sessionId);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 }, sessionId);
        const rowFocusVisCheck = await evalJs(`(() => {
          const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"]');
          const acts = row?.querySelector('.ide-tree-acts');
          row?.focus?.();
          return {
            actsWidth: acts ? acts.getBoundingClientRect().width : 0,
            opacity: acts ? getComputedStyle(acts).opacity : '0'
          };
        })()`);
        assert.ok(rowFocusVisCheck.actsWidth > 0, 'Keyboard :focus-visible on .ide-tree-row must expand .ide-tree-acts');
        assert.strictEqual(rowFocusVisCheck.opacity, '1', 'Keyboard :focus-visible on .ide-tree-row must reveal .ide-tree-acts opacity');

        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, sessionId);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, sessionId);
        const ideTabChildCheck = await evalJs(`(() => {
          const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"]');
          const acts = row?.querySelector('.ide-tree-acts');
          return {
            inActs: Boolean(document.activeElement?.closest('.ide-tree-acts')),
            inSameRow: document.activeElement?.closest('.ide-tree-row') === row,
            actsWidth: acts ? acts.getBoundingClientRect().width : 0,
            opacity: acts ? getComputedStyle(acts).opacity : '0'
          };
        })()`);
        assert.strictEqual(ideTabChildCheck.inActs && ideTabChildCheck.inSameRow, true, 'Real Tab key must step into .ide-tree-acts without dropping focus');
        assert.ok(ideTabChildCheck.actsWidth > 0 && ideTabChildCheck.opacity === '1', 'Tabbing into .ide-tree-acts must keep .ide-tree-acts expanded');

        // 1c. Pinned chats stay inside their group or Ungrouped (no separate Pinned shelf, no .grp-pill); collapsing group shows .ide-group-pin-badge & expands on badge click with #ide-micro-tip dismissal; hovering .ide-row-act.pin-act opens #ide-micro-tip
        const ideShelfCheck = await evalJs(`(() => {
          const pinShelf = document.querySelector('#ide-sidebar-tree [data-ide-group="pinned"]');
          const grpAlpha = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"]');
          const badgeWhileExpanded = grpAlpha?.querySelectorAll('.ide-group-pin-badge').length || 0;
          const grpAlphaRows = [...(grpAlpha?.querySelectorAll('.ide-tree-row[data-ide-open-session]') || [])].map((el) => el.dataset.ideOpenSession);
          const grpAlphaCount = grpAlpha?.querySelector('.ide-group-pill')?.textContent?.trim() || '';
          const ugGroup = document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]');
          const ugRows = [...(ugGroup?.querySelectorAll('.ide-tree-row[data-ide-open-session]') || [])].map((el) => el.dataset.ideOpenSession);
          const grpPillCount = document.querySelectorAll('#ide-sidebar-tree .ide-row-pill.grp-pill').length;
          const alphaBtn = document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-alpha"]');
          alphaBtn?.click();
          const badgeEl = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge');
          const badgeBox = badgeEl?.getBoundingClientRect();
          const collapsedCountPill = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pill')?.textContent?.trim() || '';
          const inTreeWhileAlphaCollapsed = Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"]'));
          const unpinnedHiddenAfterAlphaCollapse = !document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-new-unpinned"]');
          const ugPinVisibleWhileAlphaCollapsed = Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-tree-row[data-ide-open-session="pin-ug-pinned-closed"]'));
          return {
            hasPinShelf: Boolean(pinShelf),
            badgeWhileExpanded,
            grpAlphaRows,
            grpAlphaCount,
            ugRows,
            grpPillCount,
            badgeText: badgeEl?.textContent?.trim() || '',
            badgeTip: badgeEl?.dataset?.microTip || '',
            badgeAria: badgeEl?.getAttribute('aria-label') || '',
            badgeRole: badgeEl?.getAttribute('role') || '',
            badgeHasSvg: Boolean(badgeEl?.querySelector('svg')),
            badgePt: badgeBox && badgeBox.width > 0 ? { cx: Math.round(badgeBox.left + badgeBox.width / 2), cy: Math.round(badgeBox.top + badgeBox.height / 2) } : null,
            collapsedCountPill,
            inTreeWhileAlphaCollapsed,
            unpinnedHiddenAfterAlphaCollapse,
            ugPinVisibleWhileAlphaCollapsed
          };
        })()`);
        assert.strictEqual(ideShelfCheck.hasPinShelf, false, 'Desktop IDE sidebar must NOT render a separate [data-ide-group="pinned"] section');
        assert.strictEqual(ideShelfCheck.badgeWhileExpanded, 0, 'Expanded IDE group must render 0 .ide-group-pin-badge');
        assert.strictEqual(ideShelfCheck.grpPillCount, 0, 'Desktop IDE sidebar must NOT render .grp-pill badges');
        assert.strictEqual(ideShelfCheck.grpAlphaCount, '2', 'Group count pill must include pinned chats inside that group');
        assert.deepStrictEqual(ideShelfCheck.grpAlphaRows, ['pin-grp-old-pinned', 'pin-grp-new-unpinned'], 'Pinned chat inside grp-alpha must render first within grp-alpha');
        assert.ok(
          ideShelfCheck.ugRows[0] === 'pin-ug-pinned-closed' &&
            ideShelfCheck.ugRows.indexOf('pin-ug-new-unpinned') > 0,
          `Pinned ungrouped chat must render first within ungrouped ahead of newer unpinned chat: ${JSON.stringify(ideShelfCheck.ugRows.slice(0, 6))}`
        );
        assert.strictEqual(ideShelfCheck.badgeText, '1', 'Collapsed IDE grp-alpha must show .ide-group-pin-badge with count 1');
        assert.strictEqual(ideShelfCheck.badgeTip, '1 pinned chat');
        assert.strictEqual(ideShelfCheck.badgeAria, '1 pinned chat');
        assert.strictEqual(ideShelfCheck.badgeRole, 'img');
        assert.strictEqual(ideShelfCheck.badgeHasSvg, true);
        assert.strictEqual(ideShelfCheck.collapsedCountPill, '2', 'Collapsed group total count pill must remain 2');
        assert.ok(ideShelfCheck.badgePt, 'Collapsed .ide-group-pin-badge must expose positive bounding rect');
        assert.strictEqual(ideShelfCheck.inTreeWhileAlphaCollapsed, false, 'Collapsing grp-alpha must hide pinned chat belonging to grp-alpha');
        assert.strictEqual(ideShelfCheck.unpinnedHiddenAfterAlphaCollapse && ideShelfCheck.ugPinVisibleWhileAlphaCollapsed, true, 'Collapsing grp-alpha hides its unpinned chat while leaving Ungrouped pins visible');

        // Hovering .ide-group-pin-badge opens #ide-micro-tip; clicking the badge directly expands grp-alpha, removes badge, and hides #ide-micro-tip
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ideShelfCheck.badgePt.cx, y: ideShelfCheck.badgePt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 110));
        const ideBadgeHoverExpand = await evalJs(`(() => {
          const tip = document.getElementById('ide-micro-tip');
          const tipVisibleBeforeExpand = tip ? !tip.hidden : false;
          const tipText = tip?.textContent?.trim() || '';
          const badge = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge');
          badge?.click();
          const tipHiddenAfterExpand = tip ? tip.hidden : true;
          const badgeAfterExpand = document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge').length;
          const duplicateCount = document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"]').length;
          return { tipVisibleBeforeExpand, tipText, tipHiddenAfterExpand, badgeAfterExpand, duplicateCount };
        })()`);
        assert.strictEqual(ideBadgeHoverExpand.tipVisibleBeforeExpand, true, 'Hovering .ide-group-pin-badge must reveal #ide-micro-tip');
        assert.strictEqual(ideBadgeHoverExpand.tipText, '1 pinned chat');
        assert.strictEqual(ideBadgeHoverExpand.badgeAfterExpand, 0, 'Clicking .ide-group-pin-badge must expand grp-alpha and remove badge');
        assert.strictEqual(ideBadgeHoverExpand.tipHiddenAfterExpand, true, 'Expanding via .ide-group-pin-badge click must dismiss #ide-micro-tip');
        assert.strictEqual(ideBadgeHoverExpand.duplicateCount, 1, 'Pinned chat must appear exactly once inside its group');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);

        // Collapse grp-alpha and verify collapsed state + .ide-group-pin-badge + zero Pinned shelf survive full page reload (also resets in-memory hostSnapshotsByDevice)
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click();
          window.__theoPreReload = 1;
          localStorage.setItem('theo_remote_cache_v3', '{}');
          location.reload();
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #23 group collapse reload committed'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoLastQuarantinedCmd = null;
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${pinPort}', { wsPath: '/ws' });
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean((window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'pin-grp-old-pinned'))`),
          'Adversarial #23 reconnect after group collapse reload check'
        );
        const grpAfterReload = await evalJs(`(() => {
          const hasPinShelf = Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="pinned"]'));
          const collapsedAfterReload = Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"]')?.classList.contains('collapsed'));
          const reloadBadgeText = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge')?.textContent?.trim() || '';
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click();
          const expandedAfterRestore = !document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"]')?.classList.contains('collapsed');
          const badgeAfterRestore = document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge').length;
          return { hasPinShelf, collapsedAfterReload, reloadBadgeText, expandedAfterRestore, badgeAfterRestore };
        })()`);
        assert.strictEqual(grpAfterReload.hasPinShelf, false, 'Reload must not render a separate Pinned shelf');
        assert.strictEqual(grpAfterReload.collapsedAfterReload, true, 'Group collapsed state must survive page reload');
        assert.strictEqual(grpAfterReload.reloadBadgeText, '1', '.ide-group-pin-badge must survive page reload on collapsed group');
        assert.strictEqual(grpAfterReload.expandedAfterRestore && grpAfterReload.badgeAfterRestore === 0, true);

        // v81 -> v82 upgrade continuity: pre-existing localStorage with collapsedSessionGroups.pinned=true & ungrouped=true keeps pinned chats visible inside expanded groups and shows .ide-group-pin-badge on collapsed ungrouped
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ collapsedSessionGroups: { pinned: true, ungrouped: true } }));
          location.reload();
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #23 v81->v82 reload committed'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoLastQuarantinedCmd = null;
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${pinPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"]'))`),
          'Adversarial #23 reconnect after v81->v82 localStorage upgrade seed'
        );
        const v81UpgradeGrouped = await evalJs(`(() => {
          const idePinShelf = document.querySelector('#ide-sidebar-tree [data-ide-group="pinned"]');
          const mobPinShelf = document.querySelector('#view-sessions [data-session-group="pinned"]');
          const ideGrpPinned = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"]');
          const ugEl = document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]');
          const ugCollapsedBeforeClick = Boolean(ugEl?.classList.contains('collapsed'));
          const ugCollapsedPinBadge = ugEl?.querySelector('.ide-group-pin-badge')?.textContent?.trim() || '';
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="ungrouped"]')?.click();
          const ugExpandedAfterClick = !document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]')?.classList.contains('collapsed');
          const ugBadgeAfterExpand = document.querySelectorAll('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-pin-badge').length;
          const hasUgUnpinnedAfterExpand = Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"]'));
          return {
            hasIdePinShelf: Boolean(idePinShelf),
            hasMobPinShelf: Boolean(mobPinShelf),
            hasIdeGrpPinned: Boolean(ideGrpPinned),
            ugCollapsedBeforeClick,
            ugCollapsedPinBadge,
            ugExpandedAfterClick,
            ugBadgeAfterExpand,
            hasUgUnpinnedAfterExpand
          };
        })()`);
        assert.strictEqual(v81UpgradeGrouped.hasIdePinShelf, false, 'Upgraded v81 client must not render [data-ide-group="pinned"]');
        assert.strictEqual(v81UpgradeGrouped.hasMobPinShelf, false, 'Upgraded v81 client must not render [data-session-group="pinned"]');
        assert.strictEqual(v81UpgradeGrouped.hasIdeGrpPinned, true, 'Upgraded v81 client must render pinned chat inside expanded grp-alpha');
        assert.strictEqual(v81UpgradeGrouped.ugCollapsedBeforeClick, true, 'Legacy collapsedSessionGroups.ungrouped must stay collapsed until expanded');
        assert.strictEqual(v81UpgradeGrouped.ugCollapsedPinBadge, '1', 'Collapsed ungrouped section holding pinned chat must show .ide-group-pin-badge');
        assert.strictEqual(v81UpgradeGrouped.ugExpandedAfterClick && v81UpgradeGrouped.ugBadgeAfterExpand === 0 && v81UpgradeGrouped.hasUgUnpinnedAfterExpand, true, 'Expanding ungrouped must remove badge and reveal pin-ug-new-unpinned');

        // Hover row first to expand .ide-tree-acts, then hover .ide-row-act.pin-act -> #ide-micro-tip reveals and #ide-hover-card stays hidden, then test toggleIdeSidebar + Escape + scroll + pointerdown dismissal & .group-act-btn tip
        const hoverRowTitlePt = await evalJs(`(() => {
          const t = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"] .ide-tree-title');
          const r = t?.getBoundingClientRect();
          return r ? { cx: Math.round(r.left + Math.min(24, r.width / 2)), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(hoverRowTitlePt);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverRowTitlePt.cx, y: hoverRowTitlePt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 30));
        const pinActPt = await evalJs(`(() => {
          const b = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-old-pinned"] .ide-row-act.pin-act');
          const r = b?.getBoundingClientRect();
          return r && r.width > 0 ? { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(pinActPt, 'Expanded .ide-row-act.pin-act must expose positive hover box');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pinActPt.cx, y: pinActPt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 230));
        const ideMicroTipCheck = await evalJs(`(() => {
          const tip = document.getElementById('ide-micro-tip');
          const hc = document.getElementById('ide-hover-card');
          const r = tip?.getBoundingClientRect();
          const tipVisibleBeforeToggle = tip ? !tip.hidden : false;
          const tipText = tip?.textContent?.trim() || '';
          const hcHidden = hc ? hc.hidden : true;
          const clamped = Boolean(r && r.left >= 6 && r.right <= window.innerWidth - 6);
          document.getElementById('btn-toggle-sidebar')?.click();
          const tipHiddenAfterSidebarToggle = tip ? tip.hidden : true;
          document.getElementById('btn-expand-sidebar-inline')?.click();
          return { tipVisibleBeforeToggle, tipText, hcHidden, clamped, tipHiddenAfterSidebarToggle };
        })()`);
        assert.strictEqual(ideMicroTipCheck.tipVisibleBeforeToggle, true, 'Hovering .ide-row-act.pin-act must open #ide-micro-tip');
        assert.strictEqual(ideMicroTipCheck.tipText, 'Unpin chat');
        assert.strictEqual(ideMicroTipCheck.hcHidden, true, '#ide-hover-card must stay hidden while hovering .ide-row-act');
        assert.strictEqual(ideMicroTipCheck.clamped, true, '#ide-micro-tip must clamp inside viewport');
        assert.strictEqual(ideMicroTipCheck.tipHiddenAfterSidebarToggle, true, 'Collapsing IDE sidebar must dismiss #ide-micro-tip');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await new Promise((r) => setTimeout(r, 30));

        // Verify Desktop Sessions .group-act-btn[data-micro-tip] opens #ide-micro-tip and Escape/scroll/pointerdown dismiss it
        await evalJs(`(() => { document.querySelector('[data-tab="sessions"]')?.click(); return true; })()`);
        await new Promise((r) => setTimeout(r, 50));
        const grpActPt = await evalJs(`(() => {
          const b = document.querySelector('#view-sessions [data-group-act="rename"][data-group-id="grp-alpha"]');
          b?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
          const r = b?.getBoundingClientRect();
          return r && r.width > 0 ? { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(grpActPt, 'Must locate Desktop Sessions .group-act-btn[data-group-act="rename"]');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grpActPt.cx, y: grpActPt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 100));
        const grpTipOpen = await evalJs(`(() => {
          const tip = document.getElementById('ide-micro-tip');
          const shown = tip ? !tip.hidden : false;
          const text = tip?.textContent?.trim() || '';
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          const hiddenOnEsc = tip ? tip.hidden : false;
          return { shown, text, hiddenOnEsc };
        })()`);
        assert.strictEqual(grpTipOpen.shown && grpTipOpen.text === 'Rename group', true, 'Hovering .group-act-btn must open #ide-micro-tip');
        assert.strictEqual(grpTipOpen.hiddenOnEsc, true, 'Escape must dismiss #ide-micro-tip');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grpActPt.cx, y: grpActPt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 100));
        const grpTipScrollCheck = await evalJs(`(() => {
          const tip = document.getElementById('ide-micro-tip');
          const shownBeforeScroll = tip ? !tip.hidden : false;
          document.dispatchEvent(new Event('scroll', { bubbles: false }));
          const hiddenAfterScroll = tip ? tip.hidden : false;
          return { shownBeforeScroll, hiddenAfterScroll };
        })()`);
        assert.strictEqual(grpTipScrollCheck.shownBeforeScroll && grpTipScrollCheck.hiddenAfterScroll, true, 'scroll must hide #ide-micro-tip');
        await evalJs(`(() => { document.querySelector('[data-tab="chat"]')?.click(); return true; })()`);
        await new Promise((r) => setTimeout(r, 50));

        const titleClickPt = await evalJs(`(() => {
          const titleEl = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"] .ide-tree-title');
          titleEl?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
          const r = titleEl?.getBoundingClientRect();
          return r ? { cx: Math.round(r.left + Math.min(20, r.width / 2)), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(titleClickPt && titleClickPt.cx > 0 && titleClickPt.cy > 0);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: titleClickPt.cx, y: titleClickPt.cy, button: 'left', clickCount: 1 }, sessionId);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: titleClickPt.cx, y: titleClickPt.cy, button: 'left', clickCount: 1 }, sessionId);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await new Promise((r) => setTimeout(r, 40));
        const afterClickLeave = await evalJs(`(() => {
          const acts = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"] .ide-tree-acts');
          return {
            actsWidth: acts ? acts.getBoundingClientRect().width : -1,
            opacity: acts ? getComputedStyle(acts).opacity : ''
          };
        })()`);
        assert.strictEqual(afterClickLeave.actsWidth, 0, 'Mouse click on row + pointer leave must not latch .ide-tree-acts open');
        assert.strictEqual(afterClickLeave.opacity, '0', 'Mouse click on row + pointer leave must keep .ide-tree-acts opacity 0');
        await evalJs(`(() => {
          document.querySelector('[data-close-editor-tab="pin-ug-new-unpinned"]')?.click();
          return true;
        })()`);

        const idePinToggle = await evalJs(`(() => {
          window.__theoLastQuarantinedCmd = null;
          const btn = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"] .ide-row-act.pin-act');
          btn?.click();
          const cmdAfterPin = window.__theoLastQuarantinedCmd;
          const rowAfterPin = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-ug-new-unpinned"]');
          const isNowPinned = Boolean(rowAfterPin?.classList.contains('is-pinned') && rowAfterPin?.querySelector('.ide-pin-ind'));
          rowAfterPin?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 80, clientY: 120 }));
          const ctxEl = document.getElementById('ide-context-menu');
          const ctxBtn = ctxEl?.querySelector('[data-sess-act="pin"][data-id="pin-ug-new-unpinned"]');
          const ctxLabel = ctxBtn?.textContent?.trim() || '';
          const ctxVisible = Boolean(ctxEl && !ctxEl.hidden);
          window.__theoLastQuarantinedCmd = null;
          ctxBtn?.click();
          const ctxClosedAfterClick = Boolean(document.getElementById('ide-context-menu')?.hidden);
          const unpinnedRow = (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-ug-new-unpinned');
          return {
            cmdAfterPin,
            isNowPinned,
            ctxVisible,
            ctxLabel,
            ctxClosedAfterClick,
            cmdAfterCtxUnpin: window.__theoLastQuarantinedCmd,
            finalPinned: Boolean(unpinnedRow?.pinned)
          };
        })()`);
        assert.strictEqual(idePinToggle.cmdAfterPin?.action, 'pin');
        assert.strictEqual(idePinToggle.cmdAfterPin?.subAction, 'pin');
        assert.strictEqual(idePinToggle.cmdAfterPin?.threadId, 'pin-ug-new-unpinned');
        assert.deepStrictEqual(idePinToggle.cmdAfterPin?.ids, ['pin-ug-new-unpinned']);
        assert.strictEqual(idePinToggle.cmdAfterPin?.value, true);
        assert.strictEqual(idePinToggle.isNowPinned, true);
        assert.strictEqual(idePinToggle.ctxVisible, true);
        assert.strictEqual(idePinToggle.ctxLabel, 'Unpin Chat');
        assert.strictEqual(idePinToggle.ctxClosedAfterClick, true, 'Context menu Pin click must close #ide-context-menu');
        assert.strictEqual(idePinToggle.cmdAfterCtxUnpin?.action, 'pin');
        assert.strictEqual(idePinToggle.cmdAfterCtxUnpin?.value, false);
        assert.strictEqual(idePinToggle.finalPinned, false);

        // 2. Command Palette (⌘K) pin-chat toggles selected active chat
        const cmdPalettePin = await evalJs(`(async () => {
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="pin-grp-new-unpinned"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
          const inp = document.getElementById('cmd-input');
          if (inp) {
            inp.value = 'pin';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
          }
          const pinItem = document.querySelector('#cmd-results [data-cmd-act="pin-chat"]');
          const foundLabel = pinItem?.textContent?.trim() || '';
          window.__theoLastQuarantinedCmd = null;
          pinItem?.click();
          const rowPinned = Boolean((window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-grp-new-unpinned')?.pinned);
          const cmdSent = window.__theoLastQuarantinedCmd;
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          // Unpin via same pin-chat action back to baseline
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
          const inp2 = document.getElementById('cmd-input');
          if (inp2) { inp2.value = 'pin'; inp2.dispatchEvent(new Event('input', { bubbles: true })); }
          document.querySelector('#cmd-results [data-cmd-act="pin-chat"]')?.click();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return { foundLabel, rowPinned, cmdSent };
        })()`);
        assert.ok(cmdPalettePin.foundLabel.includes('Pin / Unpin Active Chat'), `Expected Pin / Unpin Active Chat in Cmd Palette, got: ${cmdPalettePin.foundLabel}`);
        assert.strictEqual(cmdPalettePin.rowPinned, true);
        assert.strictEqual(cmdPalettePin.cmdSent?.action, 'pin');
        assert.strictEqual(cmdPalettePin.cmdSent?.threadId, 'pin-grp-new-unpinned');
        assert.deepStrictEqual(cmdPalettePin.cmdSent?.ids, ['pin-grp-new-unpinned']);
        assert.strictEqual(cmdPalettePin.cmdSent?.value, true);

        // 2b. Desktop #ide-sidebar-search flat results keep older/low-freq pinned chat above high-freq/newer unpinned match & omit Pinned shelf while searching
        const ideSearchPinOrder = await evalJs(`(() => {
          const inp = document.getElementById('ide-sidebar-search');
          inp.value = 'group';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          const hasPinnedShelf = Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="pinned"]'));
          const ids = [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')].map((el) => el.dataset.ideOpenSession);
          inp.value = '';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          return { ids, hasPinnedShelf };
        })()`);
        assert.strictEqual(ideSearchPinOrder.hasPinnedShelf, false, 'Desktop #ide-sidebar-search must hide [data-ide-group="pinned"] shelf during search');
        assert.ok(
          ideSearchPinOrder.ids.indexOf('pin-grp-old-pinned') >= 0 &&
            ideSearchPinOrder.ids.indexOf('pin-grp-old-pinned') < ideSearchPinOrder.ids.indexOf('pin-grp-new-unpinned'),
          `Desktop #ide-sidebar-search must keep pinned chat first above higher-frequency unpinned match: ${JSON.stringify(ideSearchPinOrder.ids)}`
        );

        // 3. Mobile (390x844) Sessions cards, inline pinned order inside groups & Ungrouped, dark/light themes, 0px horizontal overflow, bulk archive & single archive auto-unpin
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        for (const theme of ['dark', 'light']) {
          const mobPin = await evalJs(`(async () => {
            document.documentElement.setAttribute('data-theme', '${theme}');
            document.querySelector('[data-tab="sessions"]')?.click();
            await new Promise((r) => setTimeout(r, 60));
            const pinShelf = document.querySelector('#view-sessions [data-session-group="pinned"]');
            const alphaGrp = document.querySelector('#view-sessions [data-session-group="grp-alpha"]');
            const alphaPinBadgeExpanded = alphaGrp?.querySelectorAll('.group-pin-badge').length || 0;
            const alphaCardIds = [...(alphaGrp?.querySelectorAll('.session-card[data-session-id]') || [])].map((c) => c.dataset.sessionId);
            const alphaCount = alphaGrp?.querySelector('.group-count-pill')?.textContent?.trim() || '';
            const ugGrp = document.querySelector('#view-sessions [data-session-group="ungrouped"]');
            const ugCardIds = [...(ugGrp?.querySelectorAll('.session-card[data-session-id]') || [])].map((c) => c.dataset.sessionId);
            const ugCount = ugGrp?.querySelector('.group-count-pill')?.textContent?.trim() || '';
            document.querySelector('#view-sessions [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click();
            const alphaCollapsed = Boolean(document.querySelector('#view-sessions [data-session-group="grp-alpha"]')?.classList.contains('collapsed'));
            const alphaBadgeEl = document.querySelector('#view-sessions [data-session-group="grp-alpha"] .group-pin-badge');
            const alphaBadgeText = alphaBadgeEl?.textContent?.trim() || '';
            const alphaBadgeColor = alphaBadgeEl ? getComputedStyle(alphaBadgeEl).color : '';
            const alphaBadgeRole = alphaBadgeEl?.getAttribute('role') || '';
            const alphaBadgeAria = alphaBadgeEl?.getAttribute('aria-label') || '';
            const overflowXCollapsed = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
            alphaBadgeEl?.click();
            const alphaReexpandedByBadge = !document.querySelector('#view-sessions [data-session-group="grp-alpha"]')?.classList.contains('collapsed');
            const alphaPinBadgeAfterExpand = document.querySelectorAll('#view-sessions [data-session-group="grp-alpha"] .group-pin-badge').length;
            const totalOccurrences = document.querySelectorAll('#view-sessions .session-card[data-session-id="pin-grp-old-pinned"]').length;
            const cardIds = [...document.querySelectorAll('#view-sessions .session-card[data-session-id]')].map((c) => c.dataset.sessionId);
            const pCard = document.querySelector('#view-sessions .session-card[data-session-id="pin-ug-pinned-closed"]');
            const hasGlyph = Boolean(pCard?.querySelector('.sess-pin-glyph'));
            const activePinBtn = pCard?.querySelector('.sess-act-btn.pin-btn.active');
            const hasActiveBtn = Boolean(activePinBtn);
            const activePinColor = activePinBtn ? getComputedStyle(activePinBtn).color : '';
            const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
            const titles = document.querySelectorAll('[title]').length;
            return { cardIds, hasPinShelf: Boolean(pinShelf), alphaPinBadgeExpanded, alphaCardIds, alphaCount, ugCardIds, ugCount, alphaCollapsed, alphaBadgeText, alphaBadgeColor, alphaBadgeRole, alphaBadgeAria, overflowXCollapsed, alphaReexpandedByBadge, alphaPinBadgeAfterExpand, totalOccurrences, hasGlyph, hasActiveBtn, activePinColor, overflowX, titles };
          })()`);
          assert.strictEqual(mobPin.hasPinShelf, false, `Mobile ${theme} Sessions must NOT render [data-session-group="pinned"] shelf`);
          assert.strictEqual(mobPin.alphaPinBadgeExpanded, 0, `Mobile ${theme} expanded group must render 0 .group-pin-badge`);
          assert.strictEqual(mobPin.alphaCount, '2', `Mobile ${theme} grp-alpha count must include pinned card`);
          assert.deepStrictEqual(mobPin.alphaCardIds, ['pin-grp-old-pinned', 'pin-grp-new-unpinned'], `Mobile ${theme} Sessions must keep pinned card first inside grp-alpha`);
          assert.strictEqual(mobPin.ugCount, String(mobPin.ugCardIds.length), `Mobile ${theme} Ungrouped count must match all ungrouped cards including pinned`);
          assert.ok(
            mobPin.ugCardIds[0] === 'pin-ug-pinned-closed' &&
              mobPin.ugCardIds.indexOf('pin-ug-new-unpinned') > 0,
            `Mobile ${theme} Sessions must keep pinned card first inside Ungrouped: ${JSON.stringify(mobPin.ugCardIds.slice(0, 6))}`
          );
          assert.strictEqual(mobPin.alphaCollapsed && mobPin.totalOccurrences === 1, true, `Mobile ${theme} Sessions must toggle grp-alpha cleanly with 1 occurrence`);
          assert.strictEqual(mobPin.alphaBadgeText, '1', `Mobile ${theme} collapsed grp-alpha must show .group-pin-badge "1"`);
          assert.strictEqual(mobPin.alphaBadgeRole, 'img');
          assert.strictEqual(mobPin.alphaBadgeAria, '1 pinned chat');
          assert.strictEqual(mobPin.overflowXCollapsed, 0, `Mobile 390x844 ${theme} collapsed group with pin badge must have 0px overflow`);
          assert.strictEqual(mobPin.alphaReexpandedByBadge && mobPin.alphaPinBadgeAfterExpand === 0, true, `Mobile ${theme} clicking .group-pin-badge must expand grp-alpha and remove badge`);
          assert.strictEqual(mobPin.hasGlyph, true, `Mobile ${theme} session card must show .sess-pin-glyph`);
          assert.strictEqual(mobPin.hasActiveBtn, true, `Mobile ${theme} session card must mark .sess-act-btn.pin-btn.active`);
          if (theme === 'light') {
            assert.strictEqual(mobPin.activePinColor, 'rgb(138, 92, 24)', 'Light theme .sess-act-btn.pin-btn.active must use --brass-deep for WCAG AA contrast');
            assert.strictEqual(mobPin.alphaBadgeColor, 'rgb(138, 92, 24)', 'Light theme .group-pin-badge must use --brass-deep for WCAG AA contrast');
          }
          assert.strictEqual(mobPin.overflowX, 0, `Mobile 390x844 ${theme} Sessions with pins must have 0px overflow`);
          assert.strictEqual(mobPin.titles, 0);
          assert.ok(
            mobPin.cardIds.indexOf('pin-ug-pinned-closed') < mobPin.cardIds.indexOf('pin-ug-new-unpinned'),
            `Mobile ${theme} cards must order pinned ungrouped chat first: ${JSON.stringify(mobPin.cardIds)}`
          );
        }

        const mobSearchPinOrder = await evalJs(`(() => {
          const sInp = document.getElementById('sess-search-input');
          sInp.value = 'ungrouped';
          sInp.dispatchEvent(new Event('input', { bubbles: true }));
          const hasPinnedShelf = Boolean(document.querySelector('#view-sessions [data-session-group="pinned"]'));
          const ids = [...document.querySelectorAll('#view-sessions .session-card[data-session-id]')].map((c) => c.dataset.sessionId);
          sInp.value = '';
          sInp.dispatchEvent(new Event('input', { bubbles: true }));
          return { ids, hasPinnedShelf };
        })()`);
        assert.strictEqual(mobSearchPinOrder.hasPinnedShelf, false, 'Mobile #sess-search-input must hide [data-session-group="pinned"] shelf during search');
        assert.ok(
          mobSearchPinOrder.ids.indexOf('pin-ug-pinned-closed') >= 0 &&
            mobSearchPinOrder.ids.indexOf('pin-ug-pinned-closed') < mobSearchPinOrder.ids.indexOf('pin-ug-new-unpinned'),
          `Mobile #sess-search-input must keep pinned chat ahead of newer unpinned match: ${JSON.stringify(mobSearchPinOrder.ids)}`
        );

        const archivePinCheck = await evalJs(`(() => {
          window.__theoLastQuarantinedCmd = null;
          document.querySelector('[data-group-act="archive-closed"]')?.click();
          const bulkCmd = window.__theoLastQuarantinedCmd;
          const rowsAfterBulk = window.__theoTestWs.getState()?.rows || [];
          const ugUnpArch = Boolean(rowsAfterBulk.find((r) => r.id === 'pin-ug-new-unpinned')?.archived);
          const ugPinArch = Boolean(rowsAfterBulk.find((r) => r.id === 'pin-ug-pinned-closed')?.archived);
          const ugPinStillPinned = Boolean(rowsAfterBulk.find((r) => r.id === 'pin-ug-pinned-closed')?.pinned);
          window.__theoLastQuarantinedCmd = null;
          document.querySelector('#view-sessions .session-card[data-session-id="pin-ug-pinned-closed"] [data-sess-act="archive"]')?.click();
          const singleCmd = window.__theoLastQuarantinedCmd;
          const rowsAfterSingle = window.__theoTestWs.getState()?.rows || [];
          const pinnedAfterArch = rowsAfterSingle.find((r) => r.id === 'pin-ug-pinned-closed');
          return { bulkCmd, ugUnpArch, ugPinArch, ugPinStillPinned, singleCmd, pinnedAfterArch };
        })()`);
        assert.ok(archivePinCheck.bulkCmd?.ids?.includes('pin-ug-new-unpinned'), 'Archive closed must archive unpinned closed ungrouped chat');
        assert.strictEqual(archivePinCheck.bulkCmd?.ids?.includes('pin-ug-pinned-closed'), false, 'Archive closed must exclude pinned chat');
        assert.strictEqual(archivePinCheck.ugUnpArch, true);
        assert.strictEqual(archivePinCheck.ugPinArch, false);
        assert.strictEqual(archivePinCheck.ugPinStillPinned, true);
        assert.strictEqual(archivePinCheck.singleCmd?.action, 'archive');
        assert.strictEqual(archivePinCheck.pinnedAfterArch?.archived, true);
        assert.strictEqual(archivePinCheck.pinnedAfterArch?.pinned, false, 'Single archive must auto-unpin the session');

        // Unarchiving a previously pinned session must NOT resurrect its old pin even if a stale snapshot arrives
        const unarchiveRes = await evalJs(`(() => {
          document.querySelector('#sess-status-chips [data-status-filter="archived"]')?.click();
          document.querySelector('#view-sessions .session-card[data-session-id="pin-ug-pinned-closed"] [data-sess-act="archive"]')?.click();
          document.querySelector('#sess-status-chips [data-status-filter="all"]')?.click();
          const row = (window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-ug-pinned-closed');
          return { archived: Boolean(row?.archived), pinned: Boolean(row?.pinned) };
        })()`);
        assert.strictEqual(unarchiveRes.archived, false);
        assert.strictEqual(unarchiveRes.pinned, false, 'Unarchiving must keep pinned === false');

        // 4. Multi-Host LWW override vs stale snapshot, then newer WS rowPatch(seq:2) re-pin
        const lwwPrep = await evalJs(`(() => {
          document.querySelector('#view-sessions .session-card[data-session-id="pin-grp-old-pinned"] .sess-act-btn.pin-btn')?.click();
          const rowPinned = Boolean((window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-grp-old-pinned')?.pinned);
          const hasMobPinnedShelf = Boolean(document.querySelector('#view-sessions [data-session-group="pinned"]'));
          const mobAlphaOrder = [...document.querySelectorAll('#view-sessions [data-session-group="grp-alpha"] .session-card[data-session-id]')].map((c) => c.dataset.sessionId);
          const hasIdePinnedShelf = Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="pinned"]'));
          const ideAlphaOrder = [...document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-tree-row[data-ide-open-session]')].map((r) => r.dataset.ideOpenSession);
          // Collapsing a group with 0 pinned chats must render 0 badges on both Mobile and Desktop
          document.querySelector('#view-sessions [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click();
          const zeroMobPinBadges = document.querySelectorAll('#view-sessions [data-session-group="grp-alpha"] .group-pin-badge').length;
          const zeroIdePinBadges = document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge').length;
          document.querySelector('#view-sessions [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click();
          return { rowPinned, hasMobPinnedShelf, mobAlphaOrder, hasIdePinnedShelf, ideAlphaOrder, zeroMobPinBadges, zeroIdePinBadges };
        })()`);
        assert.strictEqual(lwwPrep.rowPinned, false);
        assert.strictEqual(lwwPrep.hasMobPinnedShelf, false);
        assert.deepStrictEqual(lwwPrep.mobAlphaOrder, ['pin-grp-new-unpinned', 'pin-grp-old-pinned'], 'Unpinning chat inside grp-alpha must keep it in grp-alpha sorted below newer unpinned chat on Mobile');
        assert.strictEqual(lwwPrep.hasIdePinnedShelf, false);
        assert.deepStrictEqual(lwwPrep.ideAlphaOrder, ['pin-grp-new-unpinned', 'pin-grp-old-pinned'], 'Unpinning chat inside grp-alpha must keep it in grp-alpha sorted below newer unpinned chat on Desktop');
        assert.strictEqual(lwwPrep.zeroMobPinBadges === 0 && lwwPrep.zeroIdePinBadges === 0, true, 'Collapsed grp-alpha with 0 pinned chats after unpinning must show 0 pin badges');
        for (const s of pinSockets) {
          sendPinWsJson(s, {
            type: 'state',
            deviceId: 'pin-dev-local',
            seq: 1,
            state: {
              generatedAt: now23 + 1000,
              device: { id: 'pin-dev-local', name: 'Pin Local PC' },
              groups: [{ id: 'grp-alpha', name: 'Alpha', color: 'blue', collapsed: false }],
              rows: basePinRows.map((r) => ({ ...r }))
            }
          });
        }
        await new Promise((r) => setTimeout(r, 120));
        const staleBlocked = await evalJs(`Boolean((window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-grp-old-pinned')?.pinned)`);
        assert.strictEqual(staleBlocked, false, 'Stale WS snapshot must not resurrect locally unpinned chat');

        const futurePinTs = Date.now() + 60000;
        for (const s of pinSockets) {
          sendPinWsJson(s, {
            type: 'rowPatch',
            deviceId: 'pin-dev-local',
            seq: 2,
            generatedAt: futurePinTs,
            upserts: [
              {
                ...basePinRows[0],
                pinned: true,
                pinnedAt: futurePinTs,
                pinUpdatedAt: futurePinTs
              }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitPinCond(
          () => evalJs(`Boolean((window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-grp-old-pinned')?.pinned)`),
          'Newer WS rowPatch re-pins chat over stale local override'
        );
        const finalMobOrder = await evalJs(`[...document.querySelectorAll('#view-sessions .session-card[data-session-id]')].map((c) => c.dataset.sessionId)`);
        assert.ok(
          finalMobOrder.indexOf('pin-grp-old-pinned') < finalMobOrder.indexOf('pin-grp-new-unpinned'),
          `Newer WS rowPatch pin must re-sort pinned chat above newer unpinned chat: ${JSON.stringify(finalMobOrder)}`
        );
        const ugAfterStaleSnap = await evalJs(`Boolean((window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'pin-ug-pinned-closed')?.pinned)`);
        assert.strictEqual(ugAfterStaleSnap, false, 'Stale WS state must not resurrect pin on unarchived session');

        // While grp-alpha is collapsed: rowPatch pins second chat -> plural "2 pinned chats", light-theme .ide-group-pin-badge contrast, and long group name ellipsis truncation with 0px overflow
        await evalJs(`document.querySelector('#view-sessions [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click()`);
        for (const s of pinSockets) {
          sendPinWsJson(s, {
            type: 'state',
            deviceId: 'pin-dev-local',
            seq: 3,
            state: {
              generatedAt: futurePinTs + 1000,
              device: { id: 'pin-dev-local', name: 'Pin Local PC' },
              groups: [{ id: 'grp-alpha', name: 'Very Long Project Group Name That Must Truncate Cleanly Beside Pin Badge', color: 'blue', collapsed: true }],
              rows: basePinRows.map((r) => ({ ...r }))
            }
          });
        }
        await waitPinCond(
          () => evalJs(`document.querySelector('#view-sessions [data-session-group="grp-alpha"] .group-title')?.textContent?.includes('Very Long Project Group Name')`),
          'Collapsed long-name grp-alpha rendered before plural rowPatch'
        );
        const pluralPinTs = futurePinTs + 5000;
        for (const s of pinSockets) {
          sendPinWsJson(s, {
            type: 'rowPatch',
            deviceId: 'pin-dev-local',
            seq: 4,
            generatedAt: pluralPinTs,
            upserts: [
              {
                ...basePinRows[1],
                pinned: true,
                pinnedAt: pluralPinTs,
                pinUpdatedAt: pluralPinTs
              }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitPinCond(
          () => evalJs(`document.querySelector('#view-sessions [data-session-group="grp-alpha"] .group-pin-badge')?.textContent?.trim() === '2'`),
          'Collapsed grp-alpha plural rowPatch updated badge to 2'
        );
        const mobPluralCheck = await evalJs(`(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          const mobBadge = document.querySelector('#view-sessions [data-session-group="grp-alpha"] .group-pin-badge');
          const mobTitle = document.querySelector('#view-sessions [data-session-group="grp-alpha"] .group-title');
          const mobBadgeW = mobBadge ? mobBadge.getBoundingClientRect().width : 0;
          const res = {
            mobText: mobBadge?.textContent?.trim() || '',
            mobTip: mobBadge?.dataset?.microTip || '',
            mobAria: mobBadge?.getAttribute('aria-label') || '',
            mobBadgeColor: mobBadge ? getComputedStyle(mobBadge).color : '',
            mobBadgeW,
            mobTitleTruncates: Boolean(mobTitle && mobTitle.scrollWidth > mobTitle.clientWidth),
            overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
          };
          document.documentElement.setAttribute('data-theme', 'dark');
          return res;
        })()`);
        assert.strictEqual(mobPluralCheck.mobText, '2', 'Plural collapsed Mobile group must render badge "2"');
        assert.strictEqual(mobPluralCheck.mobTip, '2 pinned chats');
        assert.strictEqual(mobPluralCheck.mobAria, '2 pinned chats');
        assert.strictEqual(mobPluralCheck.mobBadgeColor, 'rgb(138, 92, 24)');
        assert.ok(mobPluralCheck.mobBadgeW > 0 && mobPluralCheck.mobTitleTruncates, 'Long group title must truncate cleanly beside Mobile badge');
        assert.strictEqual(mobPluralCheck.overflowX, 0, 'Long collapsed group title + plural pin badge must preserve 0px overflow at 390x844');

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        const idePluralCheck = await evalJs(`(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          document.querySelector('[data-tab="chat"]')?.click();
          const ideBadge = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-group-pin-badge');
          const ideTitle = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"] .ide-tree-group-name');
          const res = {
            ideText: ideBadge?.textContent?.trim() || '',
            ideTip: ideBadge?.dataset?.microTip || '',
            ideAria: ideBadge?.getAttribute('aria-label') || '',
            ideBadgeColor: ideBadge ? getComputedStyle(ideBadge).color : '',
            ideBadgeW: ideBadge ? ideBadge.getBoundingClientRect().width : 0,
            ideTitleTruncates: Boolean(ideTitle && ideTitle.scrollWidth > ideTitle.clientWidth)
          };
          document.documentElement.setAttribute('data-theme', 'dark');
          return res;
        })()`);
        assert.strictEqual(idePluralCheck.ideText, '2', 'Plural collapsed IDE group must render badge "2"');
        assert.strictEqual(idePluralCheck.ideTip, '2 pinned chats');
        assert.strictEqual(idePluralCheck.ideAria, '2 pinned chats');
        assert.strictEqual(idePluralCheck.ideBadgeColor, 'rgb(138, 92, 24)', 'Light theme .ide-group-pin-badge must use --brass-deep');
        assert.ok(idePluralCheck.ideBadgeW > 0 && idePluralCheck.ideTitleTruncates, 'Long group title must truncate cleanly beside IDE sidebar badge');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);

        // Restore expanded grp-alpha baseline with original name before stream_delta test
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-alpha"]')?.click()`);
        for (const s of pinSockets) {
          sendPinWsJson(s, {
            type: 'state',
            deviceId: 'pin-dev-local',
            seq: 5,
            state: {
              generatedAt: pluralPinTs + 1000,
              device: { id: 'pin-dev-local', name: 'Pin Local PC' },
              groups: [{ id: 'grp-alpha', name: 'Alpha', color: 'blue', collapsed: false }],
              rows: basePinRows.map((r) => ({ ...r }))
            }
          });
        }
        await new Promise((r) => setTimeout(r, 80));

        // Live stream_delta on newer unpinned row must NOT demote pinned chat in Pulse Recent Sessions
        for (const s of pinSockets) {
          sendPinWsJson(s, {
            type: 'stream_delta',
            threadId: 'pin-grp-new-unpinned',
            provider: 'claude',
            status: 'working',
            text: 'Active stream chunk'
          });
        }
        await new Promise((r) => setTimeout(r, 80));
        const pulsePinOrder = await evalJs(`(() => {
          document.querySelector('[data-tab="pulse"]')?.click();
          return [...document.querySelectorAll('#pulse-recent-sessions .session-card[data-session-id]')].map((c) => c.dataset.sessionId);
        })()`);
        assert.ok(
          pulsePinOrder.indexOf('pin-grp-old-pinned') >= 0 &&
            pulsePinOrder.indexOf('pin-grp-old-pinned') < pulsePinOrder.indexOf('pin-grp-new-unpinned'),
          `Pulse #pulse-recent-sessions must keep pinned chat first after stream_delta: ${JSON.stringify(pulsePinOrder)}`
        );

        // Zero-groups boundary + v80->v81 upgrade check: with groups:[] and legacy collapsedSessionGroups.{pinned,ungrouped}:true, both Desktop and Mobile render a flat pinned-first list with zg-pinned visible and zero group or Pinned sections
        pinZeroGroupsMode = true;
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ collapsedSessionGroups: { pinned: true, ungrouped: true } }));
          location.reload();
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #23 zero-groups reload committed'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoLastQuarantinedCmd = null;
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${pinPort}', { wsPath: '/ws' });
          return true;
        })()`);
        await waitPinCond(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="zg-pinned"]'))`),
          'Zero-groups state must render Desktop zg-pinned row'
        );
        const zeroGrpCheck = await evalJs(`(async () => {
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          return {
            idePinned: Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="pinned"]')),
            ideUngrouped: Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]')),
            ideOrder: [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row[data-ide-open-session]')].map((el) => el.dataset.ideOpenSession),
            mobPinned: Boolean(document.querySelector('#view-sessions [data-session-group="pinned"]')),
            mobUngrouped: Boolean(document.querySelector('#view-sessions [data-session-group="ungrouped"]')),
            mobOrder: [...document.querySelectorAll('#view-sessions .session-card[data-session-id]')].map((el) => el.dataset.sessionId)
          };
        })()`);
        assert.strictEqual(zeroGrpCheck.idePinned, false, 'Zero-groups boundary must not render Desktop [data-ide-group="pinned"]');
        assert.strictEqual(zeroGrpCheck.ideUngrouped, false, 'Zero-groups boundary must not render Desktop [data-ide-group="ungrouped"]');
        assert.strictEqual(zeroGrpCheck.mobPinned, false, 'Zero-groups boundary must not render Mobile [data-session-group="pinned"]');
        assert.strictEqual(zeroGrpCheck.mobUngrouped, false, 'Zero-groups boundary must not render Mobile [data-session-group="ungrouped"]');
        assert.ok(
          zeroGrpCheck.ideOrder[0] === 'zg-pinned' && zeroGrpCheck.ideOrder.indexOf('zg-unpinned') > 0,
          `Zero-groups boundary must render Desktop flat pinned-first order: ${JSON.stringify(zeroGrpCheck.ideOrder.slice(0, 6))}`
        );
        assert.ok(
          zeroGrpCheck.mobOrder[0] === 'zg-pinned' && zeroGrpCheck.mobOrder.indexOf('zg-unpinned') > 0,
          `Zero-groups boundary must render Mobile flat pinned-first order: ${JSON.stringify(zeroGrpCheck.mobOrder.slice(0, 6))}`
        );

        console.log('[PASS] Adversarial #23: v77 Cross-Device Chat Pinning UI, flat search, 390x844 mobile 0px overflow, Ctrl+K, archive/unarchive auto-unpin & LWW rowPatch verified');
      } finally {
        try { await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId); } catch {}
        try { await evalJs("document.documentElement.setAttribute('data-theme', 'dark')"); } catch {}
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of pinSockets) { try { s.destroy(); } catch {} }
        await new Promise((r) => pinWsServer.close(r));
      }
    }

    // Adversarial #24: v88 New Session active-group inheritance, Launchpad × Ungrouped chip, 0px overflow & stream-delta bind
    {
      const nodeCrypto24 = require('crypto');
      const now24 = Date.now();
      const grpSockets = new Set();
      const receivedSendCmds = [];
      const encodeGrpWsFrame = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) {
          header = Buffer.allocUnsafe(2);
          header[0] = 0x81;
          header[1] = len;
        } else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        return Buffer.concat([header, payload]);
      };
      const sendGrpWsJson = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodeGrpWsFrame(obj));
        return true;
      };
      const grpWsServer = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      grpWsServer.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) {
          socket.destroy();
          return;
        }
        const accept = nodeCrypto24
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
        );
        grpSockets.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendGrpWsJson(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'grp-dev-local', name: 'Grp Local PC', role: 'host' },
                devices: [{ id: 'grp-dev-local', name: 'Grp Local PC', online: true, local: true }],
                state: {
                  generatedAt: now24,
                  device: { id: 'grp-dev-local', name: 'Grp Local PC' },
                  providers: {
                    antigravity: { available: true, account: { available: true, email: 'agy@example.com' } },
                    claude: { available: true, account: { available: true, email: 'claude@example.com' } }
                  },
                  groups: [{ id: 'grp-alpha', name: 'Alpha Operations Group', color: 'blue', collapsed: false }],
                  rows: [
                    {
                      id: 'grp-sess-1',
                      key: 'grp-sess-1',
                      provider: 'antigravity',
                      title: 'Grouped Session One',
                      status: 'completed',
                      at: now24 - 1000,
                      pinned: false,
                      archived: false,
                      group: 'grp-alpha'
                    },
                    {
                      id: 'ug-sess-1',
                      key: 'ug-sess-1',
                      provider: 'claude',
                      title: 'Ungrouped Session One',
                      status: 'completed',
                      at: now24 - 2000,
                      pinned: false,
                      archived: false,
                      group: null
                    }
                  ]
                }
              });
            } else if (m && m.type === 'ping') {
              sendGrpWsJson(socket, { type: 'pong', echoTs: m.ts });
            }
          }
        });
        socket.on('close', () => grpSockets.delete(socket));
        socket.on('error', () => grpSockets.delete(socket));
      });

      await new Promise((resolve, reject) => {
        grpWsServer.listen(0, '127.0.0.1', resolve);
        grpWsServer.on('error', reject);
      });
      const grpPort = grpWsServer.address().port;

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          localStorage.removeItem('theo_remote_prefs_v1');
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${grpPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);

        // Wait for grp-sess-1
        for (let i = 0; i < 60; i += 1) {
          const ready = await evalJs(`Boolean((window.__theoTestWs.getState()?.rows || []).some((r) => r.id === 'grp-sess-1'))`);
          if (ready) break;
          await new Promise((r) => setTimeout(r, 40));
        }

        const grpInheritCheck = await evalJs(`(async () => {
          // Collapse grp-alpha first, then open grp-sess-1
          const p0 = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          p0.collapsedSessionGroups = { 'grp-alpha': true };
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p0));
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="grp-sess-1"]')?.click();
          await new Promise((r) => setTimeout(r, 40));

          // 1. Click #rail-new-agy -> inherits grp-alpha and uncollapses it
          document.getElementById('rail-new-agy')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const prefsAfterRail = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const lpTitleText1 = document.querySelector('.new-session-launchpad .lp-title')?.textContent || '';
          const clearBtnTitleAttr = document.querySelector('.lp-group-clear-btn')?.getAttribute('title');
          const grpExpanded = !document.querySelector('#ide-sidebar-tree [data-ide-group="grp-alpha"]')?.classList.contains('collapsed');

          // 2. Switch provider on launchpad to Claude -> preserves grp-alpha
          document.querySelector('.new-session-launchpad [data-comp-mode="new-claude"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const prefsAfterSwitch = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

          // 3. Click .ide-tab-add-btn -> preserves grp-alpha
          document.querySelector('.ide-tab-add-btn')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const prefsAfterTabAdd = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

          // 4. Open grp-sess-1 (verified via command palette & rail instead of removed #chat-session-select)
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="grp-sess-1"]')?.click();
          await new Promise((r) => setTimeout(r, 30));

          // 5. Open grp-sess-1, test Ctrl+K new-agy
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="grp-sess-1"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.getElementById('open-cmd-palette')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.querySelector('#cmd-results [data-cmd-act="new-agy"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const prefsAfterCmd = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

          // 6. Click #btn-sess-new-agy from grp-sess-1
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="grp-sess-1"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.getElementById('btn-sess-new-agy')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const prefsAfterSessBtn = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

          // 7. Click × Ungrouped chip -> clears group
          document.querySelector('.lp-group-clear-btn')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const prefsAfterClearBtn = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

          // 8. Select Ungrouped session, click #rail-new-agy -> stays Ungrouped
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="ug-sess-1"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.getElementById('rail-new-agy')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const prefsAfterUg = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');

          // 9. Re-open grp-sess-1 -> #rail-new-agy -> send prompt -> capture quarantined command
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="grp-sess-1"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.getElementById('rail-new-agy')?.click();
          await new Promise((r) => setTimeout(r, 30));
          window.__theoLastQuarantinedCmd = null;
          const inp = document.getElementById('composer-input');
          if (inp) {
            inp.value = 'Check group bind';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
          }
          document.getElementById('composer-send-btn')?.click();
          await new Promise((r) => setTimeout(r, 40));
          return {
            afterRail: prefsAfterRail.newSessionGroupId,
            lpTitleText1,
            clearBtnTitleAttr,
            grpExpanded,
            afterSwitch: prefsAfterSwitch.newSessionGroupId,
            afterTabAdd: prefsAfterTabAdd.newSessionGroupId,
            afterCmd: prefsAfterCmd.newSessionGroupId,
            afterSessBtn: prefsAfterSessBtn.newSessionGroupId,
            afterClearBtn: prefsAfterClearBtn.newSessionGroupId,
            afterUg: prefsAfterUg.newSessionGroupId,
            sentCmd: window.__theoLastQuarantinedCmd || null,
            overflow1280: document.documentElement.scrollWidth - window.innerWidth
          };
        })()`);

        assert.strictEqual(grpInheritCheck.afterRail, 'grp-alpha', '#rail-new-agy must inherit grp-alpha');
        assert.ok(grpInheritCheck.lpTitleText1.includes('Alpha Operations Group'), 'Launchpad title must display inherited group name');
        assert.strictEqual(grpInheritCheck.clearBtnTitleAttr, null, '.lp-group-clear-btn must have zero [title]');
        assert.strictEqual(grpInheritCheck.grpExpanded, true, 'Inherited collapsed group must expand in sidebar');
        assert.strictEqual(grpInheritCheck.afterSwitch, 'grp-alpha', 'Switching provider on Launchpad must preserve inherited group');
        assert.strictEqual(grpInheritCheck.afterTabAdd, 'grp-alpha', '.ide-tab-add-btn on Launchpad must preserve inherited group');
        assert.strictEqual(grpInheritCheck.afterCmd, 'grp-alpha', 'Command palette new session must inherit active group');
        assert.strictEqual(grpInheritCheck.afterSessBtn, 'grp-alpha', '#btn-sess-new-agy must inherit active group');
        assert.strictEqual(grpInheritCheck.afterClearBtn, '', 'Clicking × Ungrouped chip must clear inherited group');
        assert.strictEqual(grpInheritCheck.afterUg, '', 'New session from Ungrouped session must stay Ungrouped');
        assert.ok(grpInheritCheck.sentCmd && grpInheritCheck.sentCmd.type === 'send' && grpInheritCheck.sentCmd.newSession === true, 'Send command must be staged for new session');
        assert.strictEqual(grpInheritCheck.sentCmd.group, 'grp-alpha', 'Send command must include group=grp-alpha');
        assert.strictEqual(grpInheritCheck.sentCmd.groupName, 'Alpha Operations Group', 'Send command must include groupName');
        assert.ok(grpInheritCheck.overflow1280 <= 0, `1280px launchpad overflow <= 0 (got ${grpInheritCheck.overflow1280})`);

        for (const s of grpSockets) {
          sendGrpWsJson(s, {
            type: 'stream_delta',
            delta: {
              provider: 'antigravity',
              draftThreadId: grpInheritCheck.sentCmd.draftThreadId || '',
              realThreadId: 'stream-new-grp-1',
              status: 'working',
              prompt: grpInheritCheck.sentCmd.prompt || 'Check group bind',
              text: 'Working in group...',
              deviceId: 'grp-dev-local',
              deviceName: 'Grp Local PC'
            }
          });
        }
        await new Promise((r) => setTimeout(r, 120));
        const boundRowGroup = await evalJs(`(window.__theoTestWs.getState()?.rows || []).find((r) => r.id === 'stream-new-grp-1')?.group || ''`);
        assert.strictEqual(boundRowGroup, 'grp-alpha', 'stream_delta realThreadId must bind directly into inherited group');

        // Mobile & landscape Launchpad overflow checks (390x844 and 740x360) with long group name chip
        for (const vp of [{ width: 390, height: 844, mobile: true }, { width: 740, height: 360, mobile: true }]) {
          await cdp.send('Emulation.setDeviceMetricsOverride', { ...vp, deviceScaleFactor: 2 }, sessionId);
          await new Promise((r) => setTimeout(r, 60));
          const vpCheck = await evalJs(`(() => {
            document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="grp-sess-1"]')?.click();
            document.getElementById('rail-new-agy')?.click();
            return {
              hasChip: Boolean(document.querySelector('.lp-group-clear-btn')),
              overflow: document.documentElement.scrollWidth - window.innerWidth
            };
          })()`);
          assert.strictEqual(vpCheck.hasChip, true, `Launchpad chip visible at ${vp.width}x${vp.height}`);
          assert.ok(vpCheck.overflow <= 0, `Launchpad 0px horizontal overflow at ${vp.width}x${vp.height} (got ${vpCheck.overflow})`);
        }
        console.log('[PASS] Adversarial #24: v88 New Session active-group inheritance, Launchpad × Ungrouped chip, 0px overflow & stream-delta bind verified');
      } finally {
        try { await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId); } catch {}
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of grpSockets) { try { s.destroy(); } catch {} }
        await new Promise((r) => grpWsServer.close(r));
      }
    }

    // Zero-secret Memory Vault shortcut check (#rail-vault-btn, #mobile-vault-btn, Command Palette, PIN-lock guard & short desktop rail reachability)
    {
      const vaultCheck = await evalJs(`(async () => {
        const rail = document.getElementById('rail-vault-btn');
        const mob = document.getElementById('mobile-vault-btn');
        document.getElementById('open-cmd-palette')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const cmdInput = document.getElementById('cmd-input');
        if (cmdInput) {
          cmdInput.value = 'Memory Vault';
          cmdInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await new Promise((r) => setTimeout(r, 40));
        const cmdHasVault = Boolean(document.querySelector('#cmd-results [data-cmd-act="open-memory-vault"]'));
        document.getElementById('cmd-modal')?.setAttribute('hidden', '');

        return {
          railHref: rail?.getAttribute('href') || '',
          railTarget: rail?.getAttribute('target') || '',
          railRel: rail?.getAttribute('rel') || '',
          railTitle: rail?.getAttribute('title'),
          mobHref: mob?.getAttribute('href') || '',
          mobTarget: mob?.getAttribute('target') || '',
          mobRel: mob?.getAttribute('rel') || '',
          mobTitle: mob?.getAttribute('title'),
          cmdHasVault
        };
      })()`);
      assert.strictEqual(vaultCheck.railHref, 'https://memory.husseinbdeir.workers.dev/', 'Desktop #rail-vault-btn must link plainly to Vault with zero secrets');
      assert.strictEqual(vaultCheck.mobHref, 'https://memory.husseinbdeir.workers.dev/', 'Mobile #mobile-vault-btn must link plainly to Vault with zero secrets');
      assert.strictEqual(vaultCheck.railTarget, '_blank');
      assert.strictEqual(vaultCheck.mobTarget, '_blank');
      assert.ok(vaultCheck.railRel.includes('noopener') && vaultCheck.mobRel.includes('noopener') && vaultCheck.mobRel.includes('external'));
      assert.strictEqual(vaultCheck.railTitle, null, '#rail-vault-btn must have zero [title]');
      assert.strictEqual(vaultCheck.mobTitle, null, '#mobile-vault-btn must have zero [title]');
      assert.strictEqual(vaultCheck.cmdHasVault, true, 'Command Palette must list open-memory-vault');

      // Short desktop viewport (1280x500): #ide-explorer-sidebar scrolls cleanly so #ide-sidebar-footer (#btn-palette-picker) is reachable
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 500, deviceScaleFactor: 2, mobile: false }, sessionId);
      await new Promise((r) => setTimeout(r, 80));
      const shortRail = await evalJs(`(() => {
        const side = document.getElementById('ide-explorer-sidebar');
        const footBtn = document.getElementById('btn-palette-picker');
        if (!side || !footBtn) return { ok: false };
        const cs = getComputedStyle(side);
        footBtn.scrollIntoView({ block: 'end' });
        const rect = footBtn.getBoundingClientRect();
        return {
          ok: true,
          overflowY: cs.overflowY,
          bottomAfterScroll: Math.round(rect.bottom),
          vh: window.innerHeight
        };
      })()`);
      assert.strictEqual(shortRail.ok, true);
      assert.strictEqual(shortRail.overflowY, 'auto', 'Short desktop sidebar must allow vertical scroll');
      assert.ok(shortRail.bottomAfterScroll <= shortRail.vh + 2, `Bottom footer button must scroll into view at 1280x500 (${shortRail.bottomAfterScroll} <= ${shortRail.vh})`);

      // Live PIN-locked Vault click & Ctrl+K negative guard
      await evalJs(`localStorage.removeItem('theo_remote_pin_hash_v1'); localStorage.setItem('theo_remote_pin_v1', '2468');`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 450));
      const lockedVault = await evalJs(`(async () => {
        const origOpen = window.open;
        let openCalls = 0;
        window.open = () => { openCalls++; return null; };
        try {
          const railEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
          const mobEvt = new MouseEvent('click', { bubbles: true, cancelable: true });
          document.getElementById('rail-vault-btn')?.dispatchEvent(railEvt);
          document.getElementById('mobile-vault-btn')?.dispatchEvent(mobEvt);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
          return {
            railPrevented: railEvt.defaultPrevented,
            mobPrevented: mobEvt.defaultPrevented,
            cmdHidden: document.getElementById('cmd-modal')?.hidden !== false,
            openCalls,
          };
        } finally {
          window.open = origOpen;
        }
      })()`);
      assert.strictEqual(lockedVault.railPrevented, true, 'Locked PIN must preventDefault on #rail-vault-btn click');
      assert.strictEqual(lockedVault.mobPrevented, true, 'Locked PIN must preventDefault on #mobile-vault-btn click');
      assert.strictEqual(lockedVault.cmdHidden, true, 'Locked PIN must block Ctrl+K Command Palette');
      assert.strictEqual(lockedVault.openCalls, 0, 'Locked PIN must not open Vault window');
      await evalJs(`localStorage.removeItem('theo_remote_pin_hash_v1'); localStorage.removeItem('theo_remote_pin_v1');`);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 350));
      console.log('[PASS] Zero-secret Memory Vault shortcut + PIN-lock guard + 1280x500 rail reachability verified');
    }

    // Adversarial #25: v89 First-class .html / .pdf / .pptx Deliverable Viewer, Wide/Full-Stage, Keyboard/Swipe & 0px Overflow
    {
      const dlvProbe = await evalJs(`(async () => {
        const swText = await fetch('./sw.js', { cache: 'no-store' }).then((r) => r.text());
        const mfJson = await fetch('./manifest.json', { cache: 'no-store' }).then((r) => r.json());
        const swMatch = swText.match(/CACHE_NAME = 'theo-remote-v(\\d+)'/);
        const swVer = swMatch ? Number(swMatch[1]) : 0;
        const mfAllMatched = Array.isArray(mfJson.icons) && mfJson.icons.every((ic) => String(ic.src || '').includes('?v=' + swVer));

        document.querySelector('[data-tab="analytics"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const bridgeInp = document.getElementById('input-custom-bridge');
        if (bridgeInp) {
          bridgeInp.value = location.origin;
          document.getElementById('btn-save-bridge')?.click();
          await new Promise((r) => setTimeout(r, 40));
        }
        return { swVer, mfAllMatched };
      })()`);
      assert.ok(dlvProbe.swVer >= 89, `Expected sw.js >= v89 (got v${dlvProbe.swVer})`);
      assert.strictEqual(dlvProbe.mfAllMatched, true, 'manifest.json icons must match sw.js version');

      const chipProbe = await evalJs(`(async () => {
        const mockState = {
          rows: [{
            id: 'sess-dlv-89',
            title: 'Deliverables Demo',
            provider: 'antigravity',
            status: 'completed',
            folder: 'theo',
            updatedAt: Date.now()
          }],
          groups: [],
          workspaces: [{ id: 'theo', name: 'THEO Remote PWA', branch: 'main', dirtyCount: 0 }]
        };
        const stream = document.getElementById('chat-stream');
        // Open sess-v59 or inject test chips directly to verify bare + backtick deliverable rendering
        const firstSess = document.querySelector('#ide-sidebar-tree [data-ide-open-session]');
        if (firstSess) firstSess.click();
        await new Promise((r) => setTimeout(r, 40));

        // Inject synthetic deliverable chips matching formatTurnMarkdown output (on body so renderChatView does not detach them)
        const hostDiv = document.createElement('div');
        hostDiv.id = 'v89-dlv-test-chips';
        hostDiv.innerHTML =
          '<span class="md-file-chip is-clickable" data-preview-file="AEG-boxMind/aeg_clerk_assistant_prototype.html"><span class="md-chip-ico html">HTML</span><span>aeg_clerk_assistant_prototype.html</span></span>' +
          '<span class="md-file-chip is-clickable" data-preview-file="AEG-boxMind/aeg_clerk_assistant_prototype.html:42"><span class="md-chip-ico html">HTML</span><span>aeg_clerk_assistant_prototype.html:42</span></span>' +
          '<span class="md-file-chip is-clickable" data-preview-file="TransRep_AI_Assistant_Work_to_Date_2026-11-26.pptx"><span class="md-chip-ico ppt">PPT</span><span>TransRep_AI_Assistant_Work_to_Date_2026-11-26.pptx</span></span>' +
          '<span class="md-file-chip is-clickable" data-preview-file="TransRep_AI_Assistant_Work_to_Date_2026-11-26.pdf:2"><span class="md-chip-ico pdf">PDF</span><span>TransRep_AI_Assistant_Work_to_Date_2026-11-26.pdf:2</span></span>' +
          '<span class="md-file-chip is-clickable" data-preview-file="deck_err.pdf"><span class="md-chip-ico pdf">PDF</span><span>deck_err.pdf</span></span>';
        document.body.appendChild(hostDiv);

        // 1. Click HTML chip -> opens Preview mode + is-deliverable-wide + sandboxed iframe without allow-same-origin
        hostDiv.querySelector('[data-preview-file$=".html"]')?.click();
        await new Promise((r) => setTimeout(r, 110));
        const pane = document.getElementById('ide-inspector-pane');
        const htmlWide = Boolean(pane?.classList.contains('is-deliverable-wide'));
        const htmlFrame = document.querySelector('#ide-inspector-body iframe.insp-html-frame');
        const htmlSandbox = htmlFrame ? (htmlFrame.getAttribute('sandbox') || '') : '';
        const htmlSrcdocOk = Boolean(htmlFrame && String(htmlFrame.srcdoc || '').includes('Demo Prototype'));

        // Toggle Source & Full Stage
        document.querySelector('#ide-inspector-subbar [data-insp-full-stage="1"]')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const fullStageOn = Boolean(pane?.classList.contains('is-full-stage'));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 35));
        const fullStageOffOnEsc = Boolean(pane && !pane.hidden && !pane.classList.contains('is-full-stage'));

        document.querySelector('#ide-inspector-subbar [data-insp-view-mode="source"]')?.click();
        await new Promise((r) => setTimeout(r, 80));
        const sourceRowsVisible = document.querySelectorAll('#ide-inspector-body .insp-code-row').length > 0;

        // Re-click clean HTML chip while Source mode was active -> must stay in live Preview (no flip back to Source)
        hostDiv.querySelector('[data-preview-file$=".html"]')?.click();
        await new Promise((r) => setTimeout(r, 110));
        const htmlPreviewRestored =
          Boolean(document.querySelector('#ide-inspector-body iframe.insp-html-frame')) &&
          document.querySelectorAll('#ide-inspector-body .insp-code-row').length === 0;

        // Clicking an HTML change-set chip with inspectorViewMode === 'diff' (and no git diff) must render HTML Preview and never flip to Source/Diff
        const turnCsDiffHtmlBtn = document.createElement('button');
        turnCsDiffHtmlBtn.type = 'button';
        turnCsDiffHtmlBtn.className = 'turn-cs-chip';
        turnCsDiffHtmlBtn.setAttribute('data-preview-file', 'AEG-boxMind/nodiff_proto.html');
        turnCsDiffHtmlBtn.setAttribute('data-preview-mode', 'diff');
        hostDiv.appendChild(turnCsDiffHtmlBtn);
        turnCsDiffHtmlBtn.click();
        await new Promise((r) => setTimeout(r, 120));
        const diffLessHtmlOpenedPreview =
          Boolean(document.querySelector('#ide-inspector-body iframe.insp-html-frame')) &&
          document.querySelectorAll('#ide-inspector-body .insp-code-row').length === 0 &&
          !document.querySelector('#ide-inspector-body .insp-diff-pre');

        // Opening Inspector via toggle button while Source mode is active on an auto-selected/diff-less .html deliverable must still keep HTML Preview
        document.querySelector('#ide-inspector-subbar [data-insp-view-mode="source"]')?.click();
        await new Promise((r) => setTimeout(r, 60));
        const turnCsHtmlBtn = document.createElement('button');
        turnCsHtmlBtn.type = 'button';
        turnCsHtmlBtn.className = 'turn-cs-chip';
        turnCsHtmlBtn.setAttribute('data-preview-file', 'AEG-boxMind/aeg_clerk_assistant_prototype.html');
        hostDiv.appendChild(turnCsHtmlBtn);
        turnCsHtmlBtn.click();
        await new Promise((r) => setTimeout(r, 100));
        const turnCsHtmlOpenedPreview =
          Boolean(document.querySelector('#ide-inspector-body iframe.insp-html-frame')) &&
          document.querySelectorAll('#ide-inspector-body .insp-code-row').length === 0;

        // Click HTML:42 chip -> strips :42 and opens Source at line
        hostDiv.querySelector('[data-preview-file$=".html:42"]')?.click();
        await new Promise((r) => setTimeout(r, 90));
        const htmlLineSourceOk = (document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '').includes('#L42');

        // 2. Click PDF:2 chip -> opens Preview Page 1 / 3 (verifies :line suffix strip + PDF forces Preview mode)
        hostDiv.querySelector('[data-preview-file$=".pdf:2"]')?.click();
        await new Promise((r) => setTimeout(r, 100));
        const pdfPageLabel = document.querySelector('#ide-inspector-body .insp-deliverable-label')?.textContent || '';

        // 3. Click PPTX chip -> opens Slide 1 / 3 + Next advances to Slide 2 / 3 + All Pages renders all 3 cards cleanly
        hostDiv.querySelector('[data-preview-file$=".pptx"]')?.click();
        await new Promise((r) => setTimeout(r, 100));
        const slide1Text = document.querySelector('#ide-inspector-body .insp-deliverable-label')?.textContent || '';
        document.querySelector('#ide-inspector-body [data-insp-dlv-page="2"]')?.click();
        await new Promise((r) => setTimeout(r, 100));
        const slide2Text = document.querySelector('#ide-inspector-body .insp-deliverable-label')?.textContent || '';

        document.querySelector('#ide-inspector-body [data-insp-dlv-deck-mode="all"]')?.click();
        let allSlideImgs = 0;
        let allStillRendering = true;
        for (let w = 0; w < 12; w++) {
          await new Promise((r) => setTimeout(r, 45));
          allSlideImgs = document.querySelectorAll('#ide-inspector-body .insp-page-card img').length;
          allStillRendering = (document.getElementById('ide-inspector-body')?.textContent || '').includes('Rendering');
          if (allSlideImgs === 3 && !allStillRendering) break;
        }
        document.querySelector('#ide-inspector-body [data-insp-dlv-deck-mode="single"]')?.click();
        await new Promise((r) => setTimeout(r, 40));

        // 4. Negative: All Pages partial page failure (deck_err.pdf page 2 = 500) must NOT loop or poison deliverablePreviewCache
        let errPage2Fetches = 0;
        const origFetchDlv = window.fetch;
        window.fetch = async (url, init) => {
          const s = String(url || '');
          if (s.includes('/api/deliverable-preview') && s.includes('deck_err') && s.includes('page=2')) {
            errPage2Fetches += 1;
          }
          return origFetchDlv(url, init);
        };
        let errStageImgs = 0;
        let errHasErrorMsg = false;
        let errStillRendering = true;
        let errPage2FetchesBeforeArrow = 0;
        let errLabelAfterArrow = '';
        try {
          hostDiv.querySelector('[data-preview-file="deck_err.pdf"]')?.click();
          await new Promise((r) => setTimeout(r, 100));
          document.querySelector('#ide-inspector-body [data-insp-dlv-deck-mode="all"]')?.click();
          await new Promise((r) => setTimeout(r, 260));
          errPage2FetchesBeforeArrow = errPage2Fetches;
          errStageImgs = document.querySelectorAll('#ide-inspector-body .insp-page-card img').length;
          const errBodyTxt = document.getElementById('ide-inspector-body')?.textContent || '';
          errHasErrorMsg = errBodyTxt.includes('Page 2 failed to rasterize');
          errStillRendering = errBodyTxt.includes('Rendering');
          document.querySelector('#ide-inspector-body [data-insp-dlv-deck-mode="single"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
          await new Promise((r) => setTimeout(r, 50));
          errLabelAfterArrow = document.querySelector('#ide-inspector-body .insp-deliverable-label')?.textContent || '';
        } finally {
          window.fetch = origFetchDlv;
        }

        // Leave HTML deliverable open for mobile viewport + Full-Stage bbox checks
        hostDiv.querySelector('[data-preview-file$=".html"]')?.click();
        await new Promise((r) => setTimeout(r, 100));

        const desktopOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const titleCount = document.querySelectorAll('[title]').length;
        hostDiv.remove();
        return {
          htmlWide,
          htmlSandbox,
          htmlSrcdocOk,
          fullStageOn,
          fullStageOffOnEsc,
          sourceRowsVisible,
          htmlPreviewRestored,
          diffLessHtmlOpenedPreview,
          turnCsHtmlOpenedPreview,
          htmlLineSourceOk,
          pdfPageLabel,
          slide1Text,
          slide2Text,
          allSlideImgs,
          allStillRendering,
          errPage2FetchesBeforeArrow,
          errPage2Fetches,
          errStageImgs,
          errHasErrorMsg,
          errStillRendering,
          errLabelAfterArrow,
          desktopOverflow,
          titleCount
        };
      })()`);

      assert.strictEqual(chipProbe.htmlWide, true, 'HTML preview must apply .is-deliverable-wide');
      assert.strictEqual(chipProbe.htmlSandbox.includes('allow-same-origin'), false, 'HTML sandbox must NOT grant allow-same-origin');
      assert.strictEqual(chipProbe.htmlSrcdocOk, true, 'HTML iframe must render srcdoc');
      assert.strictEqual(chipProbe.fullStageOn, true, 'Full Stage toggle must add .is-full-stage');
      assert.strictEqual(chipProbe.fullStageOffOnEsc, true, 'First Escape must exit Full Stage cleanly');
      assert.strictEqual(chipProbe.sourceRowsVisible, true, 'Source toggle must show code rows');
      assert.strictEqual(chipProbe.htmlPreviewRestored, true, 'Clicking .html chip from Source mode must restore HTML Preview without flipping back');
      assert.strictEqual(chipProbe.diffLessHtmlOpenedPreview, true, 'Clicking diff-less .html chip in diff mode must fall back to HTML Preview, not Source');
      assert.strictEqual(chipProbe.turnCsHtmlOpenedPreview, true, 'Clicking HTML change-set chip from Source mode must open HTML Preview without flipping back');
      assert.strictEqual(chipProbe.htmlLineSourceOk, true, 'Clicking .html:42 chip must strip :42 into #L42 Source view');
      assert.ok(chipProbe.pdfPageLabel.includes('Page 1 / 3'), `Expected PDF chip .pdf:2 label, got ${chipProbe.pdfPageLabel}`);
      assert.ok(chipProbe.slide1Text.includes('Slide 1 / 3'), `Expected Slide 1 / 3, got ${chipProbe.slide1Text}`);
      assert.ok(chipProbe.slide2Text.includes('Slide 2 / 3'), `Expected Slide 2 / 3, got ${chipProbe.slide2Text}`);
      assert.strictEqual(chipProbe.allSlideImgs, 3, `All Pages mode must render all 3 slide images (got ${chipProbe.allSlideImgs})`);
      assert.strictEqual(chipProbe.allStillRendering, false, 'All Pages mode must settle without leftover Rendering placeholders');
      assert.strictEqual(chipProbe.errPage2FetchesBeforeArrow, 1, `Partial All Pages failure must fetch failed page 2 at most once before manual retry (got ${chipProbe.errPage2FetchesBeforeArrow})`);
      assert.ok(chipProbe.errPage2Fetches <= 2, `Total fetches including manual ArrowRight retry must remain bounded (got ${chipProbe.errPage2Fetches})`);
      assert.strictEqual(chipProbe.errStageImgs, 2, `Partial All Pages failure must render pages 1 & 3 (got ${chipProbe.errStageImgs})`);
      assert.strictEqual(chipProbe.errHasErrorMsg, true, 'Failed page 2 card must show server error message');
      assert.strictEqual(chipProbe.errStillRendering, false, 'Failed page 2 must NOT stay stuck on Rendering placeholder');
      assert.ok(chipProbe.errLabelAfterArrow.includes('Page 2 / 3'), `ArrowRight must retain unpoisoned 3-page metadata, got ${chipProbe.errLabelAfterArrow}`);
      assert.strictEqual(chipProbe.desktopOverflow, 0, `Desktop deliverable viewer overflow must be 0 (got ${chipProbe.desktopOverflow})`);
      assert.strictEqual(chipProbe.titleCount, 0, 'Deliverable viewer must have 0 native [title] attributes');

      // Mobile 390x844 & 844x390 bottom-sheet + Full-Stage bbox & 0px overflow checks while HTML deliverable is open
      for (const vp of [{ width: 390, height: 844, mobile: true }, { width: 844, height: 390, mobile: true }]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { ...vp, deviceScaleFactor: 2 }, sessionId);
        await new Promise((r) => setTimeout(r, 70));
        const mobSheet = await evalJs(`(() => {
          const ov = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          const fr = document.querySelector('#ide-inspector-body iframe.insp-html-frame');
          const r = fr ? fr.getBoundingClientRect() : null;
          document.querySelector('#ide-inspector-subbar [data-insp-full-stage="1"]')?.click();
          const fsRect = fr ? fr.getBoundingClientRect() : null;
          const fsOv = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          document.querySelector('#ide-inspector-subbar [data-insp-full-stage="1"]')?.click();
          return {
            ov,
            fsOv,
            w: r ? Math.round(r.width) : 0,
            h: r ? Math.round(r.height) : 0,
            rightOk: r ? r.right <= window.innerWidth + 1 : false,
            fsW: fsRect ? Math.round(fsRect.width) : 0,
            fsH: fsRect ? Math.round(fsRect.height) : 0,
            fsRightOk: fsRect ? fsRect.right <= window.innerWidth + 1 : false
          };
        })()`);
        assert.strictEqual(mobSheet.ov, 0, `Bottom-sheet overflow at ${vp.width}x${vp.height} must be 0 (got ${mobSheet.ov})`);
        assert.strictEqual(mobSheet.fsOv, 0, `Full-stage overflow at ${vp.width}x${vp.height} must be 0 (got ${mobSheet.fsOv})`);
        assert.ok(mobSheet.w > 200 && mobSheet.h > 150 && mobSheet.rightOk, `Mobile HTML iframe bbox invalid at ${vp.width}x${vp.height}: ${JSON.stringify(mobSheet)}`);
        assert.ok(mobSheet.fsW > 200 && mobSheet.fsH > 150 && mobSheet.fsRightOk, `Mobile Full-Stage HTML iframe bbox invalid at ${vp.width}x${vp.height}: ${JSON.stringify(mobSheet)}`);
      }
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await evalJs(`document.getElementById('btn-close-inspector')?.click()`);
      console.log('[PASS] Adversarial #25: v89 First-class .html/.pdf/.pptx Deliverable Viewer, Wide/Full-Stage & 0px overflow verified');
    }

    // --- Adversarial #26: v90 Live Model Catalog Replacement, 0-Effort Orchestrator, XHigh, modelUpdatedAt LWW, .session-neon-pill & isabi-app default ---
    {
      await evalJs(`(() => {
        const now = Date.now();
        const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
        const snap = rawCache.snapshot || rawCache.state || {};
        snap.antigravityModelCatalog = {
          updatedAt: now,
          source: 'live-rpc',
          activeDefaultModelId: 'MODEL_PLACEHOLDER_M667',
          activeDefaultLabel: 'Orchestrator (Carbon)',
          orchestratorPlannerModelId: 'MODEL_PLACEHOLDER_M427',
          models: [
            { modelId: 'MODEL_PLACEHOLDER_M667', slugId: 'orchestrator-carbon', label: 'Orchestrator (Carbon)', baseLabel: 'Orchestrator (Carbon)', isOrchestrator: true, isFirstPartyGemini: true, supportsThinking: false, inClientPicker: true, sortOrder: 0, maxContextTokens: 512000 },
            { modelId: 'MODEL_PLACEHOLDER_M427', slugId: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)', baseLabel: 'Gemini 4 Carbon', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 1, tagTitle: 'New', maxContextTokens: 512000 },
            { modelId: 'MODEL_PLACEHOLDER_M437', slugId: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)', baseLabel: 'Gemini 4 Carbon', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'medium', inClientPicker: true, sortOrder: 2, tagTitle: 'New', maxContextTokens: 512000 },
            { modelId: 'MODEL_PLACEHOLDER_M528', slugId: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)', baseLabel: 'Gemini 4 Hydrogen', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'xhigh', inClientPicker: true, sortOrder: 3, maxContextTokens: 512000 },
            { modelId: 'MODEL_PLACEHOLDER_M525', slugId: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)', baseLabel: 'Gemini 4 Hydrogen', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 4, maxContextTokens: 512000 },
            { modelId: 'MODEL_PLACEHOLDER_M417', slugId: 'gemini-4-argon-high', label: 'Gemini 4 Argon (High)', baseLabel: 'Gemini 4 Argon', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 5, tagTitle: 'Leaving Soon', maxContextTokens: 512000 },
            { modelId: 'MODEL_PLACEHOLDER_M301', slugId: 'fast-lite-medium', label: 'Fast Lite (Medium)', baseLabel: 'Fast Lite (Medium)', isFirstPartyGemini: false, supportsThinking: false, inClientPicker: true, sortOrder: 6, maxContextTokens: 256000 },
            { modelId: 'MODEL_PLACEHOLDER_M532', slugId: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)', baseLabel: 'Gemini 4 Neon', isFirstPartyGemini: true, isNeon: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 7, maxContextTokens: 512000 }
          ]
        };
        snap.claudeModelCatalog = {
          updatedAt: now,
          sourceKind: 'vscode-extension',
          sourceVersion: '2.1.332',
          activeDefaultModelId: 'claude-opus-5-5',
          activeDefaultLabel: 'Claude Opus 5.5',
          models: [
            { modelId: 'claude-opus-5-5', slugId: 'claude-opus-5-5', family: 'opus', label: 'Claude Opus 5.5', displayName: 'Opus 5.5', defaultEffort: 'high', efforts: ['low', 'medium', 'high', 'xhigh'], supportsThinking: true, supportsXHigh: true, supports1m: true, contextLimit: 1000000, inClientPicker: true, isLatest: true, tagTitle: '1M' },
            { modelId: 'claude-fable-5-2', slugId: 'claude-fable-5-2', family: 'fable', label: 'Fable 5.2', displayName: 'Fable 5.2', defaultEffort: 'medium', efforts: ['low', 'medium', 'high', 'xhigh'], supportsThinking: true, supportsXHigh: true, supports1m: true, contextLimit: 1000000, inClientPicker: true, isLatest: true },
            { modelId: 'claude-sonnet-5-5', slugId: 'claude-sonnet-5-5', family: 'sonnet', label: 'Claude Sonnet 5.5', displayName: 'Sonnet 5.5', defaultEffort: 'medium', efforts: ['low', 'medium', 'high', 'xhigh'], supportsThinking: true, supportsXHigh: true, supports1m: true, contextLimit: 1000000, inClientPicker: true, isLatest: true },
            { modelId: 'claude-haiku-5-5', slugId: 'claude-haiku-5-5', family: 'haiku', label: 'Claude Haiku 5.5', displayName: 'Haiku 5.5', defaultEffort: 'medium', efforts: ['low', 'medium', 'high', 'xhigh'], supportsThinking: true, supportsXHigh: true, supports1m: true, contextLimit: 1000000, inClientPicker: true, isLatest: true }
          ]
        };
        snap.rows = Array.isArray(snap.rows) ? snap.rows.filter((r) => r && r.id !== 'sess-v90-neon' && r.id !== 'sess-v90-lww' && r.id !== 'sess-v90-claude') : [];
        snap.rows.unshift(
          {
            id: 'sess-v90-neon',
            key: 'sess-v90-neon',
            title: 'Neon Active Session',
            provider: 'antigravity',
            model: 'Gemini 4 Neon (High)',
            modelUpdatedAt: now - 1000,
            neonWarning: true,
            folder: 'isabi-app',
            status: 'completed',
            usedTokens: 120000,
            limitTokens: 512000,
            at: now - 500
          },
          {
            id: 'sess-v90-lww',
            key: 'sess-v90-lww',
            title: 'Server Newer Model Session',
            provider: 'antigravity',
            model: 'Gemini 4 Hydrogen (XHigh)',
            modelUpdatedAt: now + 60000,
            folder: 'isabi-app',
            status: 'completed',
            usedTokens: 90000,
            limitTokens: 512000,
            at: now - 600
          },
          {
            id: 'sess-v90-claude',
            key: 'sess-v90-claude',
            title: 'Claude Live Catalog Session',
            provider: 'claude',
            model: 'Claude Sonnet 5.5',
            modelUpdatedAt: now,
            folder: 'isabi-app',
            status: 'completed',
            usedTokens: 80000,
            limitTokens: 1000000,
            at: now - 700
          }
        );
        rawCache.snapshot = snap;
        rawCache.state = snap;
        rawCache.threads = rawCache.threads || {};
        rawCache.threads['sess-v90-lww'] = { id: 'sess-v90-lww', provider: 'antigravity', model: 'Gemini 4 Hydrogen (XHigh)', modelUpdatedAt: now + 60000, messages: [{ id: 'v90-1', role: 'user', text: 'Check LWW', createdAt: new Date(now - 600).toISOString() }] };
        rawCache.threads['sess-v90-neon'] = { id: 'sess-v90-neon', provider: 'antigravity', model: 'Gemini 4 Neon (High)', modelUpdatedAt: now - 1000, messages: [{ id: 'v90-2', role: 'user', text: 'Check Neon switch', createdAt: new Date(now - 500).toISOString() }] };
        rawCache.threads['sess-v90-claude'] = { id: 'sess-v90-claude', provider: 'claude', model: 'Claude Sonnet 5.5', modelUpdatedAt: now, messages: [{ id: 'v90-3', role: 'user', text: 'Check Claude 5.5', createdAt: new Date(now - 700).toISOString() }] };
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
        localStorage.removeItem('theo_remote_outbox_v1');
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        delete prefs.selectedRepoId;
        prefs.customBridgeUrl = '';
        prefs.edgeRelayUrl = '';
        prefs.cloudUrl = '';
        prefs.activeTab = 'chat';
        prefs.sidebarFilter = 'all';
        prefs.collapsedSessionGroups = {};
        prefs.selectedThreadId = 'sess-v90-lww';
        prefs.composerMode = 'reply';
        prefs.threadModelConfig = {
          'sess-v90-lww': { modelId: 'gemini-4-argon', effort: 'low', provider: 'antigravity', updatedAt: now - 60000 }
        };
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 650));

      const v90Probe = await evalJs(`(async () => {
        const bootPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        const lwwModelPill = document.getElementById('composer-model-label')?.textContent?.trim() || '';
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const agyPickerHtml = document.getElementById('model-picker-body')?.innerHTML || '';
        const agyOrchButtons = document.querySelectorAll('#model-picker-body [data-select-ai-model="orchestrator-carbon"]').length;
        const hasLeavingSoonTag = Boolean(document.querySelector('#model-picker-body .vs-model-item-tag.tag-leaving'));
        const hasXHighOption = Boolean(document.querySelector('#model-picker-body [data-select-model-combo="gemini-4-hydrogen:xhigh"]'));
        // Click 0-effort Orchestrator (Carbon) and verify no fake effort bar / no (High) suffix
        document.querySelector('#model-picker-body [data-select-model-combo="orchestrator-carbon:"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const orchSelectedPill = document.getElementById('composer-model-label')?.textContent?.trim() || '';
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const effortBarHiddenOnZeroTier = document.querySelector('#model-picker-body .vs-model-effort-bar') === null;
        document.getElementById('composer-model-btn')?.click();

        // Verify 0-effort non-thinking single-tier model with (Medium) in label hides effort bar
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const fastLiteButtons = document.querySelectorAll('#model-picker-body [data-select-ai-model="fast-lite"]').length;
        document.querySelector('#model-picker-body [data-select-model-combo="fast-lite:"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const effortBarHiddenOnNonThinkingSingle = document.querySelector('#model-picker-body .vs-model-effort-bar') === null;
        document.getElementById('composer-model-btn')?.click();

        // Check Claude session live catalog replacement
        document.querySelector('.ide-tree-row[data-ide-open-session="sess-v90-claude"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const claudePickerHtml = document.getElementById('model-picker-body')?.innerHTML || '';
        document.querySelector('#model-picker-body [data-select-model-combo="claude-fable-5-2:xhigh"]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const claudeSelectedPill = document.getElementById('composer-model-label')?.textContent?.trim() || '';

        // Check Neon pill in Sessions cards 1-tap switch + tree + chat header 1-tap switch to Carbon
        const treeNeonPillPresent = Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="sess-v90-neon"] .session-neon-pill'));
        document.querySelector('[data-tab="sessions"]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        const cardNeonBefore = Boolean(document.querySelector('.session-card[data-session-id="sess-v90-neon"] .session-neon-pill'));
        document.querySelector('.session-card[data-session-id="sess-v90-neon"] [data-switch-neon-carbon]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        const cardNeonAfter = Boolean(document.querySelector('.session-card[data-session-id="sess-v90-neon"] .session-neon-pill'));
        document.querySelector('[data-tab="chat"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        // Switch back to chat header test with a second Neon click (restore Neon via picker first on sess-v90-lww, or verify chat header synced)
        document.querySelector('.ide-tree-row[data-ide-open-session="sess-v90-neon"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const chatNeonPillHiddenAfter = document.getElementById('chat-neon-pill')?.hidden === true;
        const postNeonPillText = document.getElementById('composer-model-label')?.textContent?.trim() || '';
        const outboxAfter = JSON.parse(localStorage.getItem('theo_remote_outbox_v1') || '[]');
        const neonSwitchCmd =
          (window.__theoLastQuarantinedCmd &&
          window.__theoLastQuarantinedCmd.subAction === 'setModel' &&
          (window.__theoLastQuarantinedCmd.sessionId === 'sess-v90-neon' ||
            window.__theoLastQuarantinedCmd.threadId === 'sess-v90-neon')
            ? window.__theoLastQuarantinedCmd
            : null) ||
          [...outboxAfter].reverse().find((c) => c && c.subAction === 'setModel' && (c.sessionId === 'sess-v90-neon' || c.threadId === 'sess-v90-neon')) ||
          null;
        return {
          defaultRepoId: bootPrefs.selectedRepoId,
          lwwModelPill,
          agyOrchButtons,
          fastLiteButtons,
          effortBarHiddenOnNonThinkingSingle,
          hasLeavingSoonTag,
          hasXHighOption,
          hasGemini38FallbackInLiveAgy: agyPickerHtml.includes('Gemini 3.8 Flash'),
          orchSelectedPill,
          effortBarHiddenOnZeroTier,
          hasOpus55: claudePickerHtml.includes('Claude Opus 5.5'),
          hasFable52: claudePickerHtml.includes('Fable 5.2'),
          hasOpus47Fallback: claudePickerHtml.includes('Opus 4.7'),
          claudeSelectedPill,
          treeNeonPillPresent,
          cardNeonBefore,
          cardNeonAfter,
          chatNeonPillHiddenAfter,
          postNeonPillText,
          neonSwitchCmdModel: neonSwitchCmd?.model || '',
          titleCount: document.querySelectorAll('[title]').length,
          overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
        };
      })()`);
      assert.strictEqual(v90Probe.defaultRepoId, 'isabi-app', 'Default selectedRepoId must be isabi-app');
      assert.strictEqual(v90Probe.lwwModelPill, 'Gemini 4 Hydrogen (XHigh)', 'Newer server modelUpdatedAt must beat stale prefs.threadModelConfig');
      assert.strictEqual(v90Probe.agyOrchButtons, 1, '0-effort Orchestrator (Carbon) must render exactly one single-tier item');
      assert.strictEqual(v90Probe.fastLiteButtons, 1, '0-effort non-thinking model must render one single-tier item');
      assert.strictEqual(v90Probe.effortBarHiddenOnNonThinkingSingle, true, 'Effort bar must hide for non-thinking model even when label has (Medium)');
      assert.strictEqual(v90Probe.hasLeavingSoonTag, true, 'Upstream tagTitle Leaving Soon badge must render');
      assert.strictEqual(v90Probe.hasXHighOption, true, 'XHigh effort tier must render for Hydrogen');
      assert.strictEqual(v90Probe.hasGemini38FallbackInLiveAgy, false, 'Live Antigravity catalog must completely replace static fallback list');
      assert.strictEqual(v90Probe.orchSelectedPill, 'Orchestrator (Carbon)', '0-effort Orchestrator must not get a fake (High) suffix');
      assert.strictEqual(v90Probe.effortBarHiddenOnZeroTier, true, 'Effort bar must hide for 0-effort single-tier models');
      assert.strictEqual(v90Probe.hasOpus55 && v90Probe.hasFable52, true, 'Live Claude catalog models must render in picker');
      assert.strictEqual(v90Probe.hasOpus47Fallback, false, 'Live Claude catalog must replace static fallback list');
      assert.strictEqual(v90Probe.claudeSelectedPill, 'Fable 5.2 (XHigh)', 'Claude Fable 5.2 XHigh must be selectable');
      assert.strictEqual(v90Probe.treeNeonPillPresent, true, 'Neon session must surface .session-neon-pill in tree');
      assert.strictEqual(v90Probe.cardNeonBefore, true, 'Sessions card must render .session-neon-pill before switch');
      assert.strictEqual(v90Probe.cardNeonAfter, false, 'Sessions card 1-tap Neon switch must immediately re-render card without Neon pill');
      assert.strictEqual(v90Probe.chatNeonPillHiddenAfter, true, '1-tap Neon switch to Carbon must hide #chat-neon-pill');
      assert.strictEqual(v90Probe.postNeonPillText, 'Gemini 4 Carbon (High)', '1-tap Neon switch must select Gemini 4 Carbon (High)');
      assert.strictEqual(v90Probe.neonSwitchCmdModel, 'MODEL_PLACEHOLDER_M427', '1-tap Neon switch must enqueue M427 Carbon setModel command');
      assert.strictEqual(v90Probe.titleCount, 0);
      assert.strictEqual(v90Probe.overflowX, 0);

      // Verify reload preserves dynamic XHigh choice on sess-v90-claude via cachedStore pre-sanitization hydration
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      const navDeadline = Date.now() + 5000;
      while (Date.now() < navDeadline) {
        const ready = await evalJs(`Boolean(document.getElementById('view-chat')?.classList.contains('active') && document.getElementById('ctx-pill-label')?.textContent?.trim() && document.getElementById('ctx-pill-label').textContent.trim() !== '0 / 512k · 0%')`);
        if (ready) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      await new Promise((r) => setTimeout(r, 60));
      const postReloadClaude = await evalJs(`(() => {
        document.querySelector('.ide-tree-row[data-ide-open-session="sess-v90-claude"]')?.click();
        return document.getElementById('composer-model-label')?.textContent?.trim() || '';
      })()`);
      assert.strictEqual(postReloadClaude, 'Fable 5.2 (XHigh)', 'Reload must preserve live dynamic Fable 5.2 (XHigh) selection');

      // Verify fresh browser WITHOUT initial prefs.selectedModelByProvider auto-aligns when live catalogs arrive
      await evalJs(`(() => {
        localStorage.removeItem('theo_remote_prefs_v1');
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 550));
      const freshAutoAlign = await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        return {
          agy: p.selectedModelByProvider?.antigravity || '',
          claude: p.selectedModelByProvider?.claude || ''
        };
      })()`);
      assert.strictEqual(freshAutoAlign.agy, 'orchestrator-carbon', 'Fresh browser must auto-align to live default Orchestrator (Carbon)');
      assert.strictEqual(freshAutoAlign.claude, 'claude-opus-5-5', 'Fresh browser must auto-align to live default Claude Opus 5.5');
      console.log('[PASS] Adversarial #26: v90 Live Model Catalog Replacement, 0-Effort Orchestrator, XHigh, LWW, Neon 1-tap Carbon & isabi-app default verified');
    }

    // --- Adversarial #27: Phase 2 (1:1 Sidebar Accounts, Quota Bars, Reconciler, Inline Rename, Host Health) + Ext #1 ---
    {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 820,
        deviceScaleFactor: 1,
        mobile: false
      }, sessionId);
      await evalJs(`(() => {
        const now = Date.now();
        const rawCache = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{"threads":{}}');
        rawCache.threads = rawCache.threads || {};
        rawCache.threads['v91-s1'] = { id: 'v91-s1', provider: 'antigravity', model: 'Gemini 4 Carbon (High)', messages: [{ id: 'm1', role: 'user', text: 'Phase 2 check', createdAt: new Date(now - 5000).toISOString() }] };
        const snap = {
          generatedAt: now,
          hideClaudeDesktop: false,
          hideThirdPartyQuota: false,
          accountOrder: ['antigravity:p2-a@example.com', 'claude:p2-c@example.com'],
          groups: [{ id: 'v91-grp', name: 'Sprint V91', collapsed: false }],
          devices: [
            {
              id: 'p2-dev',
              name: 'StudioPC',
              online: true,
              local: true,
              sessionCount: 4,
              pwaReady: { ok: true, signIn: true, vscodeOpen: true },
              pcSetup: { ok: false, okCount: 6, totalCount: 8, pendingCount: 2, pendingTitles: ['Sync scripts', 'Bridge'] },
              hostHealth: {
                hotSwapHold: { held: true, stage: 'canary', file: 'extension.js', error: 'Hold check test' },
                autoReload: { pending: true, state: 'failed', reasons: ['Bundle updated'], failure: { firstAt: now } },
                skipMessage: 'Skipped 1 patch notice test'
              }
            }
          ],
          pcSetup: { ok: false, okCount: 6, totalCount: 8, pendingCount: 2, pendingTitles: ['Sync scripts', 'Bridge'] },
          hotSwapHold: { held: true, stage: 'canary', file: 'extension.js', error: 'Hold check test' },
          autoReload: { pending: true, state: 'failed', reasons: ['Bundle updated'], failure: { firstAt: now } },
          bridge: { active: true, skipMessage: 'Skipped 1 patch notice test' },
          pendingAccountLogin: { active: true, provider: 'claude', label: 'Team', message: 'Waiting for verification', awaitingVerification: true },
          antigravityModelCatalog: {
            source: 'live-rpc',
            updatedAt: now,
            activeDefaultModelId: 'MODEL_PLACEHOLDER_M427',
            activeDefaultLabel: 'Gemini 4 Carbon (High)',
            models: [
              { modelId: 'MODEL_PLACEHOLDER_M427', slugId: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)', baseLabel: 'Gemini 4 Carbon', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 0, maxContextTokens: 512000, quotaRemainingFraction: 0.72 },
              { modelId: 'MODEL_PLACEHOLDER_M525', slugId: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)', baseLabel: 'Gemini 4 Hydrogen', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 1, maxContextTokens: 512000, quotaRemainingFraction: 0.22 },
              { modelId: 'MODEL_PLACEHOLDER_M301', slugId: 'gemini-4-crit-low', label: 'Gemini 4 Critical', baseLabel: 'Gemini 4 Critical', isFirstPartyGemini: true, supportsThinking: false, inClientPicker: true, sortOrder: 2, maxContextTokens: 256000, quotaRemainingFraction: 0.08 }
            ]
          },
          providers: {
            antigravity: {
              signedIn: true,
              accounts: [
                {
                  id: 'antigravity:p2-a@example.com',
                  provider: 'antigravity',
                  active: true,
                  label: 'Antigravity',
                  account: { available: true, email: 'p2-a@example.com', plan: 'Google AI Ultra' },
                  usage: {
                    limits: [
                      { label: 'Gemini Pro Window', pct: 34, reset: now + 3 * 86400000 + 2 * 3600000 },
                      { label: 'Idle Pool', pct: 0, expired: true, reset: now - 10000 },
                      { label: 'Unknown Quota Pool', pct: 0, known: false }
                    ]
                  }
                }
              ]
            },
            claude: {
              signedIn: true,
              accounts: [
                {
                  id: 'claude:p2-c@example.com',
                  provider: 'claude',
                  active: true,
                  label: 'Claude Code',
                  account: { available: true, email: 'p2-c@example.com', plan: 'Claude Max' },
                  usage: { limits: [] }
                }
              ]
            }
          },
          rows: [
            { id: 'v91-s1', key: 'v91-s1', title: 'Alpha Stream', provider: 'antigravity', group: 'v91-grp', at: now - 1000, status: 'idle', deviceId: 'p2-dev' },
            { id: 'v91-s2', key: 'v91-s2', title: 'Beta Stream', provider: 'antigravity', group: 'v91-grp', at: now - 4000, status: 'idle', deviceId: 'p2-dev' },
            { id: 'v91-desk', key: 'v91-desk', title: 'Desktop Origin Row', provider: 'claude', claudeDesktop: true, origin: 'claude_desktop', at: now - 6000, status: 'idle', deviceId: 'p2-dev' },
            { id: 'v91-arc', key: 'v91-arc', title: 'Archived Item', provider: 'antigravity', archived: true, at: now - 9000, status: 'completed', deviceId: 'p2-dev' }
          ]
        };
        rawCache.snapshot = snap;
        rawCache.state = snap;
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify(rawCache));
        localStorage.removeItem('theo_remote_outbox_v1');
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          customBridgeUrl: '',
          edgeRelayUrl: '',
          cloudUrl: '',
          activeTab: 'chat',
          sidebarFilter: 'all',
          selectedThreadId: 'v91-s1',
          composerMode: 'reply',
          collapsedSessionGroups: {}
        }));
        window.__theoPromptCalls = 0;
        window.prompt = () => { window.__theoPromptCalls++; return null; };
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 700));

      const p2Probe = await evalJs(`(async () => {
        const swSrc = await fetch('./sw.js?t=' + Date.now()).then((r) => r.text());
        const swHasV93 = swSrc.includes("'theo-remote-v${expectedVer}'");
        const titleCount = document.querySelectorAll('[title]').length;
        const ctxPillIdle = document.getElementById('ctx-pill-label')?.textContent?.trim() || '';
        const ctxHas22019 = ctxPillIdle.includes('22019');

        // Extension #1: Quota bars inside #model-picker-body
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 60));
        const pickerEl = document.getElementById('model-picker-body');
        const quotaCount = pickerEl ? pickerEl.querySelectorAll('.vs-model-quota').length : 0;
        const hasLowCls = Boolean(pickerEl?.querySelector('.vs-model-quota.is-low'));
        const hasCritCls = Boolean(pickerEl?.querySelector('.vs-model-quota.is-crit'));
        const has72Pct = Boolean(pickerEl?.textContent?.includes('72%'));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        // Phase 2.1: Accounts & Quota
        const acctCards = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card'));
        const roleTexts = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-role')).map((e) => e.textContent.trim());
        const hasDuplicateRole = roleTexts.includes('Antigravity') || roleTexts.includes('Claude Code');
        const acctHtml = document.getElementById('ide-sidebar-accounts')?.innerHTML || '';
        const hasResetsIn3d = acctHtml.includes('Resets in 3d 2h');
        const hasWindowIdle = acctHtml.includes('Window idle');
        const hasUnknownDash = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-qmeta strong')).some((e) => e.textContent.trim() === '—');
        const resetSingleLine = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-qrst')).every((e) => e.getClientRects().length <= 1);
        const claudeEmptyNoFake250 = !acctHtml.includes('Fable limit') && !acctHtml.includes('250M');
        const acctCountBadge = document.getElementById('ide-accounts-count')?.textContent?.trim() || '';
        const pendingLoginHtml = document.getElementById('ide-pending-login-slot')?.innerHTML || '';
        const pendingHasBanner = !document.getElementById('ide-pending-login-slot')?.hidden && pendingLoginHtml.includes('Claude Code');
        const pendingLeaksUrl = pendingLoginHtml.includes('https://');

        // Pending login Cancel -> sends accountSignInCancel (liveOnly + targetDeviceId) & hides banner
        window.__theoLastQuarantinedCmd = null;
        document.querySelector('[data-pending-login-act="cancel"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const cancelLoginCmd = window.__theoLastQuarantinedCmd || null;
        const pendingHiddenAfterCancel = Boolean(document.getElementById('ide-pending-login-slot')?.hidden);

        // Inline + Add Tray & Details Modal (0 prompt calls)
        document.getElementById('ide-acct-add-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const addTrayOpen = !document.getElementById('ide-add-account-tray')?.hidden && Boolean(document.getElementById('ide-add-tray-label'));
        document.querySelector('[data-add-tray-cancel]')?.click();

        document.getElementById('ide-acct-details-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const detailsOpen = !document.getElementById('acct-details-modal')?.hidden;
        window.__theoLastQuarantinedCmd = null;
        document.querySelector('[data-acct-details-act="refresh"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const refreshAcctCmd = window.__theoLastQuarantinedCmd || null;
        document.getElementById('acct-details-close')?.click();

        // Inline nickname edit + move down reorder
        document.querySelector('#ide-sidebar-accounts [data-account-label="antigravity:p2-a@example.com"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const nickInp = document.querySelector('#ide-sidebar-accounts .ide-acct-inline-edit');
        if (nickInp) nickInp.value = 'Primary Work';
        document.querySelector('#ide-sidebar-accounts [data-acct-label-form]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 50));
        const savedRole = document.querySelector('#ide-sidebar-accounts .ide-acct-role')?.textContent?.trim() || '';
        const orderBeforeMove = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((e) => e.dataset.quotaCardId);
        document.querySelector('#ide-sidebar-accounts [data-account-move="down"][data-account-id="antigravity:p2-a@example.com"]')?.click();
        await new Promise((r) => setTimeout(r, 50));
        const orderAfterMove = Array.from(document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')).map((e) => e.dataset.quotaCardId);

        // Host Health Stack (all 4 exception cards) + Dismiss AutoReload failure clears card across hostHealth
        const healthStack = document.getElementById('ide-host-health-stack');
        const healthCardCount = healthStack ? healthStack.querySelectorAll('.ide-health-card').length : 0;
        window.__theoLastQuarantinedCmd = null;
        document.querySelector('#ide-host-health-stack [data-host-act="dismissAutoReloadFailure"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const dismissCmd = window.__theoLastQuarantinedCmd || null;
        const autoReloadFailGoneAfterDismiss = !document.querySelector('#ide-host-health-stack [data-host-act="dismissAutoReloadFailure"]');

        // Zero-flicker reconcileIdeTreeDOM + pointer freeze
        const treeEl = document.getElementById('ide-sidebar-tree');
        const rowBefore = treeEl?.querySelector('.ide-tree-row[data-ide-open-session="v91-s1"]') || null;
        treeEl?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true, pointerType: 'mouse' }));
        const st = window.__theoTestWs.getState();
        const betaRow = st.rows.find((r) => r.id === 'v91-s2');
        if (betaRow) betaRow.at = Date.now() + 60000;
        window.__theoTestWs.renderSidebar?.();
        if (rowBefore) {
          // Negative rename guard: F2 + Escape reverts title without queuing rename
          rowBefore.focus();
          window.__theoLastQuarantinedCmd = null;
          rowBefore.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
          await new Promise((r) => setTimeout(r, 20));
          const escSpan = rowBefore.querySelector('.ide-tree-title');
          if (escSpan) {
            escSpan.textContent = 'Should Not Save';
            escSpan.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          }
          await new Promise((r) => setTimeout(r, 20));
          const titleAfterEscape = rowBefore.querySelector('.ide-tree-title')?.textContent?.trim() || '';
          const cmdAfterEscape = window.__theoLastQuarantinedCmd;

          // Negative rename guard: whitespace-only Enter reverts without queuing rename
          rowBefore.focus();
          window.__theoLastQuarantinedCmd = null;
          rowBefore.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
          await new Promise((r) => setTimeout(r, 20));
          if (escSpan) {
            escSpan.textContent = '   ';
            escSpan.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          }
          await new Promise((r) => setTimeout(r, 20));
          const titleAfterBlank = rowBefore.querySelector('.ide-tree-title')?.textContent?.trim() || '';
          const cmdAfterBlank = window.__theoLastQuarantinedCmd;

          // Positive title rename via F2 -> Enter
          rowBefore.focus();
          rowBefore.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
          await new Promise((r) => setTimeout(r, 30));
          const titleSpan = rowBefore.querySelector('.ide-tree-title');
          const renameEditable = titleSpan?.contentEditable === 'true';
          if (titleSpan) {
            titleSpan.textContent = 'Alpha Renamed V91';
            titleSpan.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          }
          window.__theoTestWs.renderSidebar?.();
          await new Promise((r) => setTimeout(r, 40));
          // Check row order frozen while pointer inside tree
          const idsWhileFrozen = Array.from(treeEl.querySelectorAll('.ide-tree-group[data-ide-group="v91-grp"] .ide-tree-row')).map((e) => e.dataset.ideOpenSession);
          treeEl.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true, pointerType: 'mouse' }));
          await new Promise((r) => setTimeout(r, 40));
          const rowAfter = treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-s1"]');
          const idsAfterUnfreeze = Array.from(treeEl.querySelectorAll('.ide-tree-group[data-ide-group="v91-grp"] .ide-tree-row')).map((e) => e.dataset.ideOpenSession);

          // Context menu outside-click must clear ideMenuPinFreeze so deferred order flushes cleanly
          const freezeTargetRow = treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-s1"]');
          freezeTargetRow?.querySelector('[data-sess-ctx-menu]')?.click();
          await new Promise((r) => setTimeout(r, 20));
          const alphaRow = st.rows.find((r) => r.id === 'v91-s1');
          if (alphaRow) alphaRow.at = Date.now() + 120000;
          window.__theoTestWs.renderSidebar?.();
          const idsFrozenDuringMenu = Array.from(treeEl.querySelectorAll('.ide-tree-group[data-ide-group="v91-grp"] .ide-tree-row')).map((e) => e.dataset.ideOpenSession);
          document.body.click();
          await new Promise((r) => setTimeout(r, 30));
          const idsAfterOutsideMenuClose = Array.from(treeEl.querySelectorAll('.ide-tree-group[data-ide-group="v91-grp"] .ide-tree-row')).map((e) => e.dataset.ideOpenSession);

          // Remove from group reversal via session context menu
          treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-s2"] [data-sess-ctx-menu]')?.click();
          await new Promise((r) => setTimeout(r, 20));
          window.__theoLastQuarantinedCmd = null;
          document.querySelector('#ide-context-menu [data-sess-act="group-remove"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const groupRemoveCmd = window.__theoLastQuarantinedCmd || null;
          const s2NowUngrouped = Boolean(treeEl.querySelector('.ide-tree-group[data-ide-group="ungrouped"] .ide-tree-row[data-ide-open-session="v91-s2"]'));

          // Desktop pill & Hide Desktop toggle + Archived section + Unarchive all reversal
          const hasDesktopPill = Boolean(treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-desk"] .session-origin-pill'));
          const hasArchivedGroup = Boolean(treeEl.querySelector('.ide-tree-group[data-ide-group="archived"]'));
          document.getElementById('ide-hide-desktop-chip')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const desktopRowHidden = !treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-desk"]');

          window.__theoLastQuarantinedCmd = null;
          document.querySelector('.ide-tree-group[data-ide-group="archived"] [data-group-act="unarchive-all"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const unarchiveAllCmd = window.__theoLastQuarantinedCmd || null;
          const arcNowRestored = Boolean(treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-arc"]'));

          // Group context menu
          document.querySelector('[data-group-ctx-menu="v91-grp"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const grpMenuHtml = document.getElementById('ide-context-menu')?.innerHTML || '';
          const hasGrpRenameMenu = !document.getElementById('ide-context-menu')?.hidden && grpMenuHtml.includes('Rename Group');
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

          return {
            swHasV93,
            titleCount,
            ctxHas22019,
            quotaCount,
            hasLowCls,
            hasCritCls,
            has72Pct,
            acctCount: acctCards.length,
            hasDuplicateRole,
            hasResetsIn3d,
            hasWindowIdle,
            hasUnknownDash,
            resetSingleLine,
            claudeEmptyNoFake250,
            acctCountBadge,
            pendingHasBanner,
            pendingLeaksUrl,
            cancelLoginCmd: cancelLoginCmd ? { subAction: cancelLoginCmd.subAction, liveOnly: cancelLoginCmd.liveOnly, targetDeviceId: cancelLoginCmd.targetDeviceId } : null,
            pendingHiddenAfterCancel,
            addTrayOpen,
            detailsOpen,
            refreshAcctCmd: refreshAcctCmd ? { subAction: refreshAcctCmd.subAction, targetDeviceId: refreshAcctCmd.targetDeviceId } : null,
            savedRole,
            orderChanged: JSON.stringify(orderBeforeMove) !== JSON.stringify(orderAfterMove),
            healthCardCount,
            dismissCmd: dismissCmd ? { subAction: dismissCmd.subAction, targetDeviceId: dismissCmd.targetDeviceId } : null,
            autoReloadFailGoneAfterDismiss,
            titleAfterEscape,
            cmdAfterEscape,
            titleAfterBlank,
            cmdAfterBlank,
            renameEditable,
            renamedTitle: treeEl.querySelector('.ide-tree-row[data-ide-open-session="v91-s1"] .ide-tree-title')?.textContent?.trim() || '',
            idsWhileFrozen,
            idsAfterUnfreeze,
            idsFrozenDuringMenu,
            idsAfterOutsideMenuClose,
            groupRemoveCmd: groupRemoveCmd ? { subAction: groupRemoveCmd.subAction, ids: groupRemoveCmd.ids || [] } : null,
            s2NowUngrouped,
            sameDomNode: rowBefore === rowAfter,
            hasDesktopPill,
            hasArchivedGroup,
            desktopRowHidden,
            unarchiveAllCmd: unarchiveAllCmd ? { subAction: unarchiveAllCmd.subAction, value: unarchiveAllCmd.value } : null,
            arcNowRestored,
            hasGrpRenameMenu,
            promptCalls: window.__theoPromptCalls || 0
          };
        }
        return { error: 'rowBefore missing' };
      })()`);

      assert.strictEqual(p2Probe.swHasV93, true, 'sw.js must advertise theo-remote-v93');
      assert.strictEqual(p2Probe.titleCount, 0, 'Zero native [title] tooltips allowed');
      assert.strictEqual(p2Probe.ctxHas22019, false, 'Context pill must never show hardcoded 22019 fallback');
      assert.ok(p2Probe.quotaCount >= 3, 'Model picker must render per-model quotaRemainingFraction bars');
      assert.strictEqual(p2Probe.hasLowCls && p2Probe.hasCritCls && p2Probe.has72Pct, true, 'Quota bars must show percentage and is-low/is-crit classes');
      assert.strictEqual(p2Probe.hasDuplicateRole, false, 'Sidebar accounts must never show duplicate Antigravity/Claude Code badge');
      assert.strictEqual(p2Probe.hasResetsIn3d && p2Probe.hasWindowIdle && p2Probe.hasUnknownDash, true, 'Reset lines must show full Resets in 3d 2h, Window idle, and em-dash for known:false');
      assert.strictEqual(p2Probe.resetSingleLine, true, 'Quota reset labels must remain single-line nowrap');
      assert.strictEqual(p2Probe.claudeEmptyNoFake250, true, 'Empty Claude limits must never fabricate 250M or Fable limit');
      assert.strictEqual(p2Probe.acctCountBadge, '2', 'Account section header count must reflect signed-in accounts');
      assert.strictEqual(p2Probe.pendingHasBanner && !p2Probe.pendingLeaksUrl, true, 'Pending login banner must show progress without leaking OAuth URLs');
      assert.deepStrictEqual(p2Probe.cancelLoginCmd, { subAction: 'accountSignInCancel', liveOnly: true, targetDeviceId: 'p2-dev' }, 'Pending login Cancel must send liveOnly accountSignInCancel with targetDeviceId');
      assert.strictEqual(p2Probe.pendingHiddenAfterCancel, true, 'Pending login Cancel must hide banner');
      assert.strictEqual(p2Probe.addTrayOpen, true, '+ Add tray must open inline without window.prompt');
      assert.strictEqual(p2Probe.detailsOpen, true, 'Details modal must open cleanly');
      assert.deepStrictEqual(p2Probe.refreshAcctCmd, { subAction: 'accountRefresh', targetDeviceId: 'p2-dev' }, 'Details Refresh Quotas must send accountRefresh with targetDeviceId');
      assert.strictEqual(p2Probe.savedRole, 'Primary Work', 'Inline account label edit must update role badge');
      assert.strictEqual(p2Probe.orderChanged, true, 'Account move down must reorder accounts');
      assert.strictEqual(p2Probe.healthCardCount, 4, 'Host health stack must surface setup, hold, reload, and patch skip cards when active');
      assert.deepStrictEqual(p2Probe.dismissCmd, { subAction: 'dismissAutoReloadFailure', targetDeviceId: 'p2-dev' });
      assert.strictEqual(p2Probe.autoReloadFailGoneAfterDismiss, true, 'Dismiss must clear auto-reload failure card optimistically across hostHealth');
      assert.strictEqual(p2Probe.titleAfterEscape, 'Alpha Stream', 'F2 Escape must revert inline session title');
      assert.strictEqual(p2Probe.cmdAfterEscape, null, 'F2 Escape must emit zero rename command');
      assert.strictEqual(p2Probe.titleAfterBlank, 'Alpha Stream', 'F2 blank submit must revert inline session title');
      assert.strictEqual(p2Probe.cmdAfterBlank, null, 'F2 blank submit must emit zero rename command');
      assert.strictEqual(p2Probe.renameEditable, true, 'F2 must enter inline contentEditable session rename');
      assert.strictEqual(p2Probe.renamedTitle, 'Alpha Renamed V91', 'Enter must commit inline session rename');
      assert.strictEqual(p2Probe.sameDomNode, true, 'reconcileIdeTreeDOM must preserve exact row DOM node identity across updates');
      assert.deepStrictEqual(p2Probe.idsWhileFrozen, ['v91-s1', 'v91-s2'], 'Pointer-hover freeze must keep row order while pointer is inside tree');
      assert.deepStrictEqual(p2Probe.idsAfterUnfreeze, ['v91-s2', 'v91-s1'], 'Order update must flush once pointer leaves tree');
      assert.deepStrictEqual(p2Probe.idsFrozenDuringMenu, ['v91-s2', 'v91-s1'], 'Context menu open must freeze row order');
      assert.deepStrictEqual(p2Probe.idsAfterOutsideMenuClose, ['v91-s1', 'v91-s2'], 'Outside-click menu close must unfreeze and flush deferred order');
      assert.deepStrictEqual(p2Probe.groupRemoveCmd, { subAction: 'groupRemove', ids: ['v91-s2'] });
      assert.strictEqual(p2Probe.s2NowUngrouped, true, 'Remove from Group must move session to Ungrouped');
      assert.strictEqual(p2Probe.hasDesktopPill && p2Probe.hasArchivedGroup && p2Probe.desktopRowHidden, true, 'Desktop pill, Hide Desktop filter, and collapsible Archived group must work');
      assert.deepStrictEqual(p2Probe.unarchiveAllCmd, { subAction: 'archive', value: false });
      assert.strictEqual(p2Probe.arcNowRestored, true, 'Unarchive all must restore archived session into tree');
      assert.strictEqual(p2Probe.hasGrpRenameMenu, true, 'Group context menu must open from group header actions');
      assert.strictEqual(p2Probe.promptCalls, 0, 'Account add and label edit must use inline/modal controls without window.prompt');

      // Mobile 390px iOS zoom guard: .ide-acct-inline-edit & .ide-add-tray-input >= 16px computed fontSize
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true
      }, sessionId);
      const mobInputFonts = await evalJs(`(async () => {
        document.querySelector('[data-tab="pulse"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        document.querySelector('#pulse-quota-grid [data-account-label]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const inlineFont = parseFloat(getComputedStyle(document.querySelector('#pulse-quota-grid .ide-acct-inline-edit')).fontSize || '0');
        document.querySelector('#pulse-quota-grid [data-acct-label-cancel]')?.click();
        const probe = document.createElement('button');
        probe.dataset.accountAddRemote = 'antigravity';
        document.body.appendChild(probe);
        probe.click();
        probe.remove();
        await new Promise((r) => setTimeout(r, 30));
        const trayInp = document.querySelector('#acct-signin-body .ide-add-tray-input');
        const trayFont = trayInp ? parseFloat(getComputedStyle(trayInp).fontSize || '0') : 0;
        document.querySelector('[data-add-tray-cancel]')?.click();
        return { inlineFont, trayFont, overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) };
      })()`);
      assert.ok(mobInputFonts.inlineFont >= 16, `Mobile inline account edit must be >= 16px, got ${mobInputFonts.inlineFont}`);
      assert.ok(mobInputFonts.trayFont >= 16, `Mobile add-account tray input must be >= 16px, got ${mobInputFonts.trayFont}`);
      assert.strictEqual(mobInputFonts.overflowX, 0, '0px horizontal overflow on mobile account edit & tray');
      console.log('[PASS] Adversarial #27: Phase 2 (Accounts, Quota Bars, Reconcile DOM, Pointer Freeze, Inline Rename, Group Menu, Archived/Desktop, Host Health) + Ext #1 verified');
    }

    // Adversarial Check #28: Phase 3 (v92) Structural De-Clutter, Desktop Workbench Default Boot, Unified Sidebar, Single-Control Rule, Header Inline Rename & Copy Scrub
    {
      // 1. Desktop (1440x900) cold boot (no theo_remote_prefs_v1) MUST land in Workbench (chat) + set desktopWorkbenchBootV92
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await evalJs(`(() => {
        const now = Date.now();
        localStorage.removeItem('theo_remote_prefs_v1');
        const snap = {
          generatedAt: new Date(now).toISOString(),
          devices: [{ id: 'p3-dev', name: 'Main PC', online: true }],
          device: { id: 'p3-dev', name: 'Main PC', online: true },
          rows: [
            { id: 'v92-s1', key: 'v92-s1', title: 'Phase 3 Primary', provider: 'antigravity', model: 'Gemini 4 Carbon (High)', effort: 'high', at: now - 1000, status: 'idle', deviceId: 'p3-dev' },
            { id: 'v92-s2', key: 'v92-s2', title: 'Phase 3 Orchestrator', provider: 'antigravity', model: 'Orchestrator (Carbon)', effort: '', at: now - 3000, status: 'idle', deviceId: 'p3-dev' }
          ],
          groups: [{ id: 'v92-grp', name: 'Phase 3 Group', collapsed: false }],
          workspaces: [{ id: 'theo', name: 'theo', branch: 'main', dirtyCount: 0, path: 'C:/Users/hbdei/bhfirms/theo' }],
          antigravityModelCatalog: {
            updatedAt: now + 100000,
            source: 'live-rpc',
            activeDefaultModelId: 'MODEL_PLACEHOLDER_M427',
            activeDefaultLabel: 'Gemini 4 Carbon (High)',
            models: [
              { modelId: 'MODEL_PLACEHOLDER_M667', slugId: 'orchestrator-carbon', label: 'Orchestrator (Carbon)', baseLabel: 'Orchestrator (Carbon)', isOrchestrator: true, isFirstPartyGemini: true, supportsThinking: false, inClientPicker: true, sortOrder: 0, maxContextTokens: 512000 },
              { modelId: 'MODEL_PLACEHOLDER_M427', slugId: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)', baseLabel: 'Gemini 4 Carbon', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'high', inClientPicker: true, sortOrder: 1, maxContextTokens: 512000 },
              { modelId: 'MODEL_PLACEHOLDER_M437', slugId: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)', baseLabel: 'Gemini 4 Carbon', isFirstPartyGemini: true, supportsThinking: true, effortTier: 'medium', inClientPicker: true, sortOrder: 2, maxContextTokens: 512000 }
            ]
          },
          approvals: [],
          notifications: []
        };
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
          state: snap,
          snapshot: snap,
          threads: {
            'v92-s1': { id: 'v92-s1', provider: 'antigravity', model: 'Gemini 4 Carbon (High)', effort: 'high', messages: [{ id: 'm1', role: 'user', text: 'Phase 3 check', createdAt: new Date(now - 2000).toISOString() }] },
            'v92-s2': { id: 'v92-s2', provider: 'antigravity', model: 'Orchestrator (Carbon)', effort: '', messages: [{ id: 'm2', role: 'user', text: 'Orch check', createdAt: new Date(now - 4000).toISOString() }] }
          },
          updatedAt: now
        }));
        return true;
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 650));

      const desktopColdBoot = await evalJs(`(() => {
        const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        return {
          chatActive: Boolean(document.getElementById('view-chat')?.classList.contains('active')),
          bootFlag: Boolean(p.desktopWorkbenchBootV92)
        };
      })()`);
      assert.strictEqual(desktopColdBoot.chatActive, true, 'Desktop (1440x900) cold boot must open directly into Workbench (#view-chat.active)');
      assert.strictEqual(desktopColdBoot.bootFlag, true, 'Desktop cold boot must persist desktopWorkbenchBootV92=true');

      // v91 -> v92 upgrade migration: activeTab:'pulse' without desktopWorkbenchBootV92 migrates once to chat; then user switch back to pulse persists across reload
      await evalJs(`(() => {
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          theme: 'dark',
          themeUserSet: true,
          activeTab: 'pulse',
          selectedThreadId: 'v92-s1',
          edgeAccessKey: 'e'.repeat(64)
        }));
        return true;
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 600));
      const upgradeBootChat = await evalJs(`Boolean(document.getElementById('view-chat')?.classList.contains('active'))`);
      assert.strictEqual(upgradeBootChat, true, 'v91->v92 upgrade from pulse on desktop must migrate once to chat');

      // Switch to Pulse via visible desktop control (#rail-fleet-btn -> #conn-modal-pulse-btn), then verify sticky Pulse across reload
      await evalJs(`(async () => {
        document.getElementById('rail-fleet-btn')?.click();
        await new Promise((r) => setTimeout(r, 30));
        document.getElementById('conn-modal-pulse-btn')?.click();
        return true;
      })()`);
      await new Promise((r) => setTimeout(r, 60));
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 600));
      const stickyPulseAfterUserSwitch = await evalJs(`Boolean(document.getElementById('view-pulse')?.classList.contains('active'))`);
      assert.strictEqual(stickyPulseAfterUserSwitch, true, 'After user chooses Pulse via desktop control post-v92, reload must respect Pulse');

      // Verify desktop browser Back (popstate) from Workspaces after clean desktop boot returns to Workbench (chat), NOT Pulse
      await evalJs(`localStorage.removeItem('theo_remote_prefs_v1')`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 600));
      const popstateCheck = await evalJs(`(async () => {
        const bootedInChat = Boolean(document.getElementById('view-chat')?.classList.contains('active'));
        document.getElementById('rail-workspaces-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const wentToWorkspaces = Boolean(document.getElementById('view-workspaces')?.classList.contains('active'));
        history.back();
        await new Promise((r) => setTimeout(r, 120));
        const returnedToChat = Boolean(document.getElementById('view-chat')?.classList.contains('active'));
        const leakedToPulse = Boolean(document.getElementById('view-pulse')?.classList.contains('active'));
        return { bootedInChat, wentToWorkspaces, returnedToChat, leakedToPulse };
      })()`);
      assert.strictEqual(popstateCheck.bootedInChat && popstateCheck.wentToWorkspaces && popstateCheck.returnedToChat && !popstateCheck.leakedToPulse, true, `Desktop popstate must return to Workbench (chat) rather than Pulse: ${JSON.stringify(popstateCheck)}`);

      // Verify desktop Command Palette (⌘K) exposes Pulse & Sessions routes on desktop
      const cmdViewRoutes = await evalJs(`(async () => {
        document.getElementById('open-cmd-palette')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const hasPulseCmd = Boolean(document.querySelector('#cmd-results [data-cmd-act="tab-pulse"]'));
        const hasSessCmd = Boolean(document.querySelector('#cmd-results [data-cmd-act="tab-sessions"]'));
        document.querySelector('#cmd-results [data-cmd-act="tab-sessions"]')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const switchedToSessions = Boolean(document.getElementById('view-sessions')?.classList.contains('active'));
        document.getElementById('btn-sidebar-brand')?.click();
        await new Promise((r) => setTimeout(r, 35));
        return { hasPulseCmd, hasSessCmd, switchedToSessions };
      })()`);
      assert.strictEqual(cmdViewRoutes.hasPulseCmd && cmdViewRoutes.hasSessCmd && cmdViewRoutes.switchedToSessions, true, `Desktop ⌘K must expose & route Pulse and Sessions: ${JSON.stringify(cmdViewRoutes)}`);

      // 2. Unified 1-Sidebar Shell + Single-Control Rule + Header Rename + Palette & Model Effort Dedup
      await evalJs(`document.getElementById('btn-sidebar-brand')?.click();`);
      await new Promise((r) => setTimeout(r, 80));

      const shellAndRename = await evalJs(`(async () => {
        const swSrc = await fetch('./sw.js?t=' + Date.now()).then((r) => r.text());
        const swHasV93 = swSrc.includes("'theo-remote-v${expectedVer}'");
        const actBarGone = document.querySelector('.ide-activity-bar') === null;
        const brandTxt = document.getElementById('btn-sidebar-brand')?.textContent?.trim() || '';
        const footerIds = ['rail-vault-btn', 'rail-workspaces-btn', 'rail-fleet-btn', 'rail-push-btn', 'open-cmd-palette', 'btn-palette-picker'];
        const footerVisibleCount = footerIds.filter((id) => {
          const el = document.getElementById(id);
          return el && !el.hidden && getComputedStyle(el).display !== 'none';
        }).length;

        // #rail-workspaces-btn toggles workspaces <-> chat
        document.getElementById('rail-workspaces-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const wsOpened = Boolean(document.getElementById('view-workspaces')?.classList.contains('active'));
        // Ctrl+B collapses sidebar cleanly on secondary view & shows .inline-view-expand
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        const inlineExpandVisibleOnWs = (() => {
          const b = document.querySelector('#view-workspaces .inline-view-expand');
          return Boolean(b && getComputedStyle(b).display !== 'none');
        })();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
        await new Promise((r) => setTimeout(r, 40));
        document.getElementById('rail-workspaces-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const toggledBackToChat = Boolean(document.getElementById('view-chat')?.classList.contains('active'));

        // #rail-fleet-btn -> #conn-modal -> [data-goto-tab="analytics"] closes #conn-modal & opens analytics
        document.getElementById('rail-fleet-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const connOpened = document.getElementById('conn-modal')?.hidden === false;
        document.querySelector('#conn-modal [data-goto-tab="analytics"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const connClosedAfterGoto = document.getElementById('conn-modal')?.hidden === true;
        const analyticsOpened = Boolean(document.getElementById('view-analytics')?.classList.contains('active'));
        document.getElementById('btn-sidebar-brand')?.click();
        await new Promise((r) => setTimeout(r, 40));

        // #btn-palette-picker opens clamped #theme-palette-popover with working theme & sound buttons
        const palBtn = document.getElementById('btn-palette-picker');
        const palPop = document.getElementById('theme-palette-popover');
        palBtn?.click();
        await new Promise((r) => setTimeout(r, 30));
        const palRect = palPop?.getBoundingClientRect();
        const palOpenAndClamped = Boolean(
          palPop && !palPop.hidden && palRect && palRect.left >= 0 && palRect.top >= 0 &&
          palRect.right <= window.innerWidth && palRect.bottom <= window.innerHeight
        );
        const soundBefore = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').sound !== false;
        document.getElementById('btn-sound-toggle')?.click();
        const soundAfter = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').sound !== false;
        document.getElementById('btn-close-palette')?.click();

        // Single-Control header checks
        const selGone = document.getElementById('chat-session-select') === null;
        const hdrModelGone = document.getElementById('chat-model-picker-btn') === null;
        const metaRowGone = document.querySelector('.chat-meta-row') === null;
        document.getElementById('btn-chat-quick-switch')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const quickSwitchOpenedCmd = document.getElementById('cmd-modal')?.hidden === false;
        document.getElementById('cmd-close')?.click();

        // Header / active-tab inline rename (#btn-chat-rename-title & F2, Enter/Escape/whitespace + PIN lock guard)
        window.__theoLastQuarantinedCmd = null;
        const getVisTitleEl = () => {
          const h = document.getElementById('chat-session-title');
          return h && h.getClientRects().length > 0
            ? h
            : document.querySelector('#ide-editor-tabs .ide-editor-tab.active .ide-tab-title');
        };
        const origTitle = getVisTitleEl()?.textContent?.trim() || '';
        document.getElementById('btn-chat-rename-title')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const titleEl = getVisTitleEl();
        const editStartedBtn = Boolean(titleEl && titleEl.isContentEditable);
        if (titleEl) titleEl.textContent = 'Phase 3 Renamed Stream';
        titleEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 35));
        const renamedHeaderTitle = getVisTitleEl()?.textContent?.trim() || '';
        const renamedSidebarTitle = document.querySelector('.ide-tree-row[data-ide-open-session="v92-s1"] .ide-tree-title')?.textContent?.trim() || '';
        const renameCmd = window.__theoLastQuarantinedCmd || null;

        // F2 rename + Escape cancel
        document.activeElement?.blur?.();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 25));
        const f2TitleEl = getVisTitleEl();
        const editStartedF2 = Boolean(f2TitleEl && f2TitleEl.isContentEditable);
        if (f2TitleEl) f2TitleEl.textContent = 'Should Revert On Escape';
        f2TitleEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 25));
        const afterEscapeTitle = getVisTitleEl()?.textContent?.trim() || '';

        // Whitespace-only rename rejects
        document.getElementById('btn-chat-rename-title')?.click();
        await new Promise((r) => setTimeout(r, 20));
        const wsTitleEl = getVisTitleEl();
        if (wsTitleEl) wsTitleEl.textContent = '   ';
        wsTitleEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 25));
        const afterWhitespaceTitle = getVisTitleEl()?.textContent?.trim() || '';

        // Long session title ellipsis truncation on desktop (active editor tab .ide-tab-title scrollWidth > clientWidth, no overlap with close or right actions)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 20));
        const longTitleEl = getVisTitleEl();
        if (longTitleEl) longTitleEl.textContent = 'Very Long Phase 3 Session Title Used To Verify Desktop Header Ellipsis Truncation Without Overlap Across Viewport';
        longTitleEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 30));
        const visTitleAfter = getVisTitleEl();
        const activeTabEl = document.querySelector('#ide-editor-tabs .ide-editor-tab.active');
        const closeBtnRect = activeTabEl?.querySelector('.ide-tab-close')?.getBoundingClientRect();
        const tRect = visTitleAfter?.getBoundingClientRect();
        const tabsBarRect = document.getElementById('ide-editor-tabs-bar')?.getBoundingClientRect();
        const actionsRect = document.querySelector('.ide-workbench-topbar .chat-header-actions')?.getBoundingClientRect();
        const longTitleTruncated = Boolean(
          visTitleAfter && tRect && closeBtnRect && tabsBarRect && actionsRect &&
          getComputedStyle(visTitleAfter).overflow === 'hidden' &&
          getComputedStyle(visTitleAfter).textOverflow === 'ellipsis' &&
          visTitleAfter.scrollWidth > visTitleAfter.clientWidth &&
          tRect.right <= closeBtnRect.left + 1 &&
          tabsBarRect.right <= actionsRect.left + 1
        );
        // Restore concise title for remaining assertions
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 20));
        const restoreTitleEl = getVisTitleEl();
        if (restoreTitleEl) restoreTitleEl.textContent = 'Phase 3 Renamed Stream';
        restoreTitleEl?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 25));

        // PIN lock blocks rename button, dblclick, and F2
        const pinOv = document.getElementById('pin-overlay');
        if (pinOv) pinOv.hidden = false;
        document.getElementById('btn-chat-rename-title')?.click();
        const pinBlockedBtn = Boolean(getVisTitleEl()?.isContentEditable);
        document.querySelector('#ide-editor-tabs .ide-editor-tab.active')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        const pinBlockedDbl = Boolean(getVisTitleEl()?.isContentEditable);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
        const pinBlockedF2 = Boolean(getVisTitleEl()?.isContentEditable);
        if (pinOv) pinOv.hidden = true;

        // Model picker Adjust effort deduplication
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const effortHiddenInit = document.querySelector('#model-picker-body .vs-model-effort-bar') === null;
        const adjustBtnPresent = Boolean(document.querySelector('#model-picker-body [data-toggle-model-effort-bar="1"]'));
        document.querySelector('#model-picker-body [data-toggle-model-effort-bar="1"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const effortVisibleAfterAdjust = document.querySelector('#model-picker-body .vs-model-effort-bar') !== null;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const effortResetAfterClose = document.querySelector('#model-picker-body .vs-model-effort-bar') === null;
        document.querySelector('#model-picker-body [data-select-model-combo="orchestrator-carbon:"]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 25));
        const zeroEffortClean =
          document.querySelector('#model-picker-body .vs-model-effort-bar') === null &&
          document.querySelector('#model-picker-body [data-toggle-model-effort-bar]') === null;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

        // Copy & zero-overflow check on desktop
        const bodyText = document.body.innerText || '';
        const hasBannedBrandCopy = /THEO\s*(STUDIO|REMOTE)/i.test(bodyText);
        const titleAttrCount = document.querySelectorAll('[title]').length;
        const overflowDesktop = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);

        return {
          swHasV93,
          actBarGone,
          brandTxt,
          footerVisibleCount,
          wsOpened,
          inlineExpandVisibleOnWs,
          toggledBackToChat,
          connOpened,
          connClosedAfterGoto,
          analyticsOpened,
          palOpenAndClamped,
          soundToggled: soundBefore !== soundAfter,
          selGone,
          hdrModelGone,
          metaRowGone,
          quickSwitchOpenedCmd,
          origTitle,
          editStartedBtn,
          renamedHeaderTitle,
          renamedSidebarTitle,
          renameCmdSubAction: renameCmd?.subAction || '',
          renameCmdName: renameCmd?.name || '',
          editStartedF2,
          afterEscapeTitle,
          afterWhitespaceTitle,
          longTitleTruncated,
          pinBlockedAny: pinBlockedBtn || pinBlockedDbl || pinBlockedF2,
          effortHiddenInit,
          adjustBtnPresent,
          effortVisibleAfterAdjust,
          effortResetAfterClose,
          zeroEffortClean,
          hasBannedBrandCopy,
          titleAttrCount,
          overflowDesktop
        };
      })()`);

      assert.strictEqual(shellAndRename.swHasV93, true, 'Phase 4 sw.js must serve theo-remote-v93');
      assert.strictEqual(shellAndRename.actBarGone, true, '.ide-activity-bar must not exist in Phase 3');
      assert.strictEqual(shellAndRename.brandTxt, 'THEO', 'Sidebar brand button must read "THEO"');
      assert.strictEqual(shellAndRename.footerVisibleCount, 6, 'Sidebar footer must display all 6 actions');
      assert.strictEqual(shellAndRename.wsOpened && shellAndRename.toggledBackToChat, true, '#rail-workspaces-btn must toggle Workspaces <-> Workbench');
      assert.strictEqual(shellAndRename.inlineExpandVisibleOnWs, true, 'Collapsing sidebar on Workspaces must reveal inline expand button');
      assert.strictEqual(shellAndRename.connOpened && shellAndRename.connClosedAfterGoto && shellAndRename.analyticsOpened, true, '#rail-fleet-btn -> #conn-modal -> [data-goto-tab="analytics"] must close modal and switch view');
      assert.strictEqual(shellAndRename.palOpenAndClamped, true, '#theme-palette-popover must open clamped inside viewport');
      assert.strictEqual(shellAndRename.soundToggled, true, '#btn-sound-toggle inside palette popover must toggle sound pref');
      assert.strictEqual(shellAndRename.selGone && shellAndRename.hdrModelGone && shellAndRename.metaRowGone, true, 'Duplicate header controls must be removed');
      assert.strictEqual(shellAndRename.quickSwitchOpenedCmd, true, '#btn-chat-quick-switch must open #cmd-modal');
      assert.strictEqual(shellAndRename.editStartedBtn, true, '#btn-chat-rename-title must start inline rename');
      assert.strictEqual(shellAndRename.renamedHeaderTitle, 'Phase 3 Renamed Stream');
      assert.strictEqual(shellAndRename.renamedSidebarTitle, 'Phase 3 Renamed Stream');
      assert.strictEqual(shellAndRename.renameCmdSubAction, 'rename');
      assert.strictEqual(shellAndRename.renameCmdName, 'Phase 3 Renamed Stream');
      assert.strictEqual(shellAndRename.editStartedF2, true, 'F2 must start inline rename on #chat-session-title');
      assert.strictEqual(shellAndRename.afterEscapeTitle, 'Phase 3 Renamed Stream', 'Escape must cancel inline rename');
      assert.strictEqual(shellAndRename.afterWhitespaceTitle, 'Phase 3 Renamed Stream', 'Whitespace-only title must cancel rename');
      assert.strictEqual(shellAndRename.longTitleTruncated, true, 'Long session title must truncate with ellipsis cleanly without overlapping rename or ⌘K buttons');
      assert.strictEqual(shellAndRename.pinBlockedAny, false, 'PIN lock must block rename button, dblclick, and F2');
      assert.strictEqual(shellAndRename.effortHiddenInit && shellAndRename.adjustBtnPresent && shellAndRename.effortVisibleAfterAdjust && shellAndRename.effortResetAfterClose, true, `Model picker effort bar must stay collapsed behind Adjust and reset on close: ${JSON.stringify({ init: shellAndRename.effortHiddenInit, adj: shellAndRename.adjustBtnPresent, vis: shellAndRename.effortVisibleAfterAdjust, rst: shellAndRename.effortResetAfterClose })}`);
      assert.strictEqual(shellAndRename.zeroEffortClean, true, '0-effort model must render neither effort bar nor Adjust button');
      assert.strictEqual(shellAndRename.hasBannedBrandCopy, false, 'Rendered UI must contain zero THEO STUDIO or THEO REMOTE copy');
      assert.strictEqual(shellAndRename.titleAttrCount, 0, 'Zero native [title] attributes allowed');
      assert.strictEqual(shellAndRename.overflowDesktop, 0, '0px horizontal overflow on desktop');

      // 3. Mobile (390x844) cold boot lands on Pulse + 5th dock tab labeled Settings + 0px overflow + .chat-header-main visible on Chat
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      await evalJs(`localStorage.removeItem('theo_remote_prefs_v1')`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await new Promise((r) => setTimeout(r, 600));
      const mobileColdBoot = await evalJs(`(async () => {
        const dockAnalyticsLbl = document.querySelector('#mobile-bottom-dock [data-tab="analytics"]')?.textContent?.trim() || '';
        const pulseActive = Boolean(document.getElementById('view-pulse')?.classList.contains('active'));
        const overflowPulse = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        document.querySelector('#mobile-bottom-dock [data-tab="chat"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const hdrShown = (id) => {
          const el = document.getElementById(id);
          return Boolean(el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none');
        };
        const mobileHeaderVisible = hdrShown('chat-session-title') && hdrShown('btn-chat-quick-switch');
        const overflowMobile = Math.max(overflowPulse, Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
        return {
          pulseActive,
          dockAnalyticsLbl,
          mobileHeaderVisible,
          overflowMobile
        };
      })()`);
      assert.strictEqual(mobileColdBoot.pulseActive, true, 'Mobile (390x844) cold boot must open #view-pulse.active');
      assert.ok(mobileColdBoot.dockAnalyticsLbl.includes('Settings'), `5th mobile dock tab must read Settings, got "${mobileColdBoot.dockAnalyticsLbl}"`);
      assert.strictEqual(mobileColdBoot.mobileHeaderVisible, true, 'Mobile Chat must keep #chat-session-title and #btn-chat-quick-switch visible');
      assert.strictEqual(mobileColdBoot.overflowMobile, 0, '0px horizontal overflow on mobile cold boot');
      console.log('[PASS] Adversarial #28: Phase 3 (v92) Desktop Workbench Default, 1-Sidebar Shell, Single-Control Rule, Header Inline Rename & Copy Scrub verified');
    }

    // Adversarial Check #29: Phase 4 (v93) 3-Tab Functional Inspector, Session-True Git Workspace, No-VS-Code Gating, Hardened /compact, Cloud Store Attachment Cap & Pinned ⌘K Go-to-View Routes
    {
      try {
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
          source: 'if (location.search.includes("allowprobe=1")) window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;'
        }, sessionId);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        const nowP4 = Date.now();
        const p4Snap = {
          generatedAt: new Date(nowP4).toISOString(),
          devices: [
            { id: 'host-novscode', name: 'Headless Host', online: true, pwaReady: { ready: true, okCount: 1, totalCount: 1, vscodeOpen: false, checks: [{ id: 'hub', ok: true, level: 'required', title: 'Hub', detail: 'OK' }] } },
            { id: 'host-vscode', name: 'IDE Host', online: true, pwaReady: { ready: true, okCount: 1, totalCount: 1, vscodeOpen: true, checks: [{ id: 'hub', ok: true, level: 'required', title: 'Hub', detail: 'OK' }] } }
          ],
          device: { id: 'host-novscode', name: 'Headless Host', online: true },
          rows: [
            { id: 'p4-hub-s1', key: 'p4-hub-s1', title: 'Hub Session', provider: 'antigravity', cwd: 'C:\\Users\\hbdei\\bhfirms\\theo-hub', folder: 'theo-hub', model: 'Gemini 4 Carbon (High)', usedTokens: 380000, limitTokens: 512000, at: nowP4 - 1000, status: 'idle', deviceId: 'host-novscode' },
            { id: 'p4-ide-s2', key: 'p4-ide-s2', title: 'IDE Session', provider: 'claude', cwd: 'C:\\Users\\hbdei\\bhfirms\\theo', folder: 'theo', model: 'Claude Opus 4.7', usedTokens: 42000, limitTokens: 1000000, at: nowP4 - 2000, status: 'idle', deviceId: 'host-vscode' },
            { id: 'p4-mem-s3', key: 'p4-mem-s3', title: 'Vault Session', provider: 'antigravity', cwd: 'C:\\Users\\hbdei\\bhfirms\\memory', folder: 'memory', model: 'Gemini 4 Carbon (High)', usedTokens: 18000, limitTokens: 512000, at: nowP4 - 2500, status: 'idle', deviceId: 'host-vscode' },
            ...Array.from({ length: 20 }, (_, i) => ({
              id: 'p4-freq-' + i,
              key: 'p4-freq-' + i,
              title: 'Frequent Thread ' + i,
              provider: 'antigravity',
              folder: 'theo',
              at: nowP4 - 5000 - i * 1000,
              status: 'idle',
              deviceId: 'host-novscode'
            }))
          ],
          groups: [],
          workspaces: [
            { id: 'isabi-app', name: 'ISABI Command Center', branch: 'main', dirtyCount: 1, path: 'C:/Users/hbdei/bhfirms/isabi-app', modifiedFiles: [{ status: 'M', path: 'js/isabi.js' }], recentCommits: [{ hash: '111aaaa', subject: 'isabi commit', relativeTime: '1h' }] },
            { id: 'theo-hub', name: 'THEO Hub', branch: 'main', dirtyCount: 2, path: 'C:/Users/hbdei/bhfirms/theo-hub', modifiedFiles: [{ status: 'M', path: 'remote.js' }, { status: 'M', path: 'store.js' }], recentCommits: [{ hash: '222bbbb', subject: 'hub commit', relativeTime: '10m' }] },
            { id: 'theo', name: 'THEO Remote', branch: 'main', dirtyCount: 0, path: 'C:/Users/hbdei/bhfirms/theo', modifiedFiles: [], recentCommits: [] },
            { id: 'theo-memory', name: 'THEO Memory', noGit: true, path: 'C:/Users/hbdei/bhfirms/memory', modifiedFiles: [], recentCommits: [] }
          ],
          approvals: [],
          notifications: []
        };
        srv.mockStatePayload = p4Snap;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          const now = Date.now();
          sessionStorage.removeItem('theo_pinned_nav_v1');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            theme: 'dark',
            themeUserSet: true,
            activeTab: 'chat',
            desktopWorkbenchBootV92: true,
            inspectorOpen: true,
            inspectorTab: 'canvas',
            selectedRepoId: 'resort-operations',
            selectedThreadId: 'p4-hub-s1',
            edgeAccessKey: 'e'.repeat(64),
            freqUsage: {
              threads: Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['p4-freq-' + i, 50 - i])),
              commands: {},
              devices: {},
              repos: {},
              skills: {},
              checks: {}
            }
          }));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
            state: snap,
            snapshot: snap,
            threads: {
              'p4-hub-s1': {
                id: 'p4-hub-s1',
                provider: 'antigravity',
                cwd: 'C:\\\\Users\\\\hbdei\\\\bhfirms\\\\theo-hub',
                folder: 'theo-hub',
                contextWindow: { usedTokens: 380000, limitTokens: 512000, modelLabel: 'Gemini 4 Carbon (High)' },
                messages: [
                  { id: 'u1', role: 'user', text: 'Check remote.js', createdAt: new Date(now - 3000).toISOString() },
                  { id: 'a1', role: 'assistant', text: 'Updated remote.js', toolCalls: [{ kind: 'edit', relPath: 'remote.js', addedLines: 4, removedLines: 1 }], createdAt: new Date(now - 2000).toISOString() }
                ]
              },
              'p4-ide-s2': {
                id: 'p4-ide-s2',
                provider: 'claude',
                cwd: 'C:\\\\Users\\\\hbdei\\\\bhfirms\\\\theo',
                folder: 'theo',
                messages: [{ id: 'u2', role: 'user', text: 'Hello IDE', createdAt: new Date(now - 2000).toISOString() }]
              },
              'p4-mem-s3': {
                id: 'p4-mem-s3',
                provider: 'antigravity',
                cwd: 'C:\\\\Users\\\\hbdei\\\\bhfirms\\\\memory',
                folder: 'memory',
                messages: [{ id: 'u3', role: 'user', text: 'Sync vault', createdAt: new Date(now - 2000).toISOString() }]
              }
            },
            updatedAt: now
          }));
          return true;
        })(${JSON.stringify(JSON.stringify(p4Snap))})`);
        await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
        await new Promise((r) => setTimeout(r, 700));

        const p4Check = await evalJs(`(async () => {
          const migratedPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const tabIds = Array.from(document.querySelectorAll('#ide-inspector-tabs [data-insp-tab]')).map((b) => b.dataset.inspTab);
          const studioLensGone = document.getElementById('studio-lens-bar') === null;

          // Select remote.js in Files & Preview on p4-hub-s1
          document.querySelector('#ide-inspector-tabs [data-insp-tab="files"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.querySelector('#ide-inspector-body [data-preview-file]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const hubSelectedFilePath = document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '';

          // Open Git tab: must resolve session's own workspace ('theo-hub', remote.js/store.js), NOT 'isabi-app' or 'resort-operations'
          document.querySelector('#ide-inspector-tabs [data-insp-tab="git"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const gitSubText = document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '';
          const gitBodyText = document.getElementById('ide-inspector-body')?.textContent || '';

          // Tasks & Outline tab combines Outline + Tasks + Checks
          document.querySelector('#ide-inspector-tabs [data-insp-tab="tasks"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const tasksBodyText = document.getElementById('ide-inspector-body')?.textContent || '';

          // No-VS-Code gating: host-novscode hides #btn-chat-open-vscode & context menu Reveal
          const ideBtnHiddenNoVsCode = document.getElementById('btn-chat-open-vscode')?.hidden === true;
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-hub-s1"] [data-sess-ctx-menu]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const ctxRevealHiddenNoVsCode = document.querySelector('#ide-context-menu [data-ctx-menu-act="open-vscode"]') === null;
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await new Promise((r) => setTimeout(r, 20));

          // Switch to __new__ session: activeInspectorFileTarget (remote.js) MUST clear instead of leaking into __new__
          document.querySelector('#ide-inspector-tabs [data-insp-tab="files"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          document.getElementById('rail-new-agy')?.click();
          await new Promise((r) => setTimeout(r, 35));
          const newDraftFileSubText = document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '';

          // Switch to p4-mem-s3 (theo-memory): Git tab renders Vault Sync & Memory Vault Workspace and hides Summarize & Commit
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-mem-s3"]')?.click();
          await new Promise((r) => setTimeout(r, 35));
          document.querySelector('#ide-inspector-tabs [data-insp-tab="git"]')?.click();
          await new Promise((r) => setTimeout(r, 35));
          const memGitSubText = document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '';
          const memGitBodyText = document.getElementById('ide-inspector-body')?.textContent || '';
          const memHasCommitBtn = document.querySelector('#ide-inspector-body [data-git-prompt-action="commit"]') !== null;

          // Switch to host-vscode session (p4-ide-s2): remote.js remains cleared & #btn-chat-open-vscode + Reveal appear online
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-ide-s2"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          document.querySelector('#ide-inspector-tabs [data-insp-tab="files"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const ideFileLeakCheck = document.querySelector('#ide-inspector-subbar .insp-sub-path-txt')?.textContent || '';
          document.getElementById('btn-chat-more')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const ideBtnVisibleWithVsCode = document.getElementById('btn-chat-open-vscode')?.hidden === false;
          const ideBtnInsideMoreMenu = Boolean(document.getElementById('chat-more-menu')?.contains(document.getElementById('btn-chat-open-vscode')));
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await new Promise((r) => setTimeout(r, 20));
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-ide-s2"] [data-sess-ctx-menu]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const ctxRevealVisibleWithVsCode = document.querySelector('#ide-context-menu [data-ctx-menu-act="open-vscode"]') !== null;
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await new Promise((r) => setTimeout(r, 20));

          // Hardened /compact: switch back to p4-hub-s1, trigger /compact via #btn-ctx-compact
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-hub-s1"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          window.__theoLastQuarantinedCmd = null;
          document.getElementById('btn-ctx-compact')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const compactCmdSent = window.__theoLastQuarantinedCmd?.subAction === 'compact';
          const optimisticCompactShown = Boolean(document.querySelector('#chat-stream .user-compact-cmd-pill'));

          // Simulate server returning checkpoint + post-compact assistant summary + 92k contextWindow while stale row had 380k & compacted=false
          const cached = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
          cached.threads['p4-hub-s1'].contextWindow = { usedTokens: 92000, limitTokens: 512000, modelLabel: 'Gemini 4 Carbon (High)' };
          cached.threads['p4-hub-s1'].messages.push(
            { id: 'cp-post', role: 'checkpoint', text: 'Compacted summary', createdAt: new Date().toISOString() },
            { id: 'a-summary', role: 'assistant', text: 'Resuming compact summary', createdAt: new Date().toISOString() }
          );
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify(cached));
          return {
            migratedInspectorTab: migratedPrefs.inspectorTab,
            migratedRepoId: migratedPrefs.selectedRepoId,
            tabIds,
            studioLensGone,
            gitSubText,
            gitBodyHasHubFiles: gitBodyText.includes('remote.js') && gitBodyText.includes('store.js') && !gitBodyText.includes('js/isabi.js'),
            tasksHasOutlineAndChecks: tasksBodyText.includes('Turn & Artifact Outline') && tasksBodyText.includes('Background Tasks & Subagents') && tasksBodyText.includes('Workspace Verification Checks'),
            ideBtnHiddenNoVsCode,
            ctxRevealHiddenNoVsCode,
            newDraftFileCleared: !newDraftFileSubText.includes('remote.js'),
            memGitSubText,
            memGitVaultShown: memGitBodyText.includes('Memory Vault Workspace'),
            memHasCommitBtn,
            ideBtnVisibleWithVsCode,
            ideBtnInsideMoreMenu,
            ctxRevealVisibleWithVsCode,
            compactCmdSent,
            optimisticCompactShown,
            hubSelectedFilePath,
            ideFileLeakCleared: !ideFileLeakCheck.includes('remote.js')
          };
        })()`);

        assert.strictEqual(p4Check.migratedInspectorTab, 'files', 'Saved canvas tab must migrate to files on boot');
        assert.strictEqual(p4Check.migratedRepoId, 'isabi-app', 'Retired selectedRepoId resort-operations must reset on boot');
        assert.deepStrictEqual(p4Check.tabIds, ['files', 'git', 'tasks'], 'Inspector must have exact 3 tabs: files, git, tasks');
        assert.strictEqual(p4Check.studioLensGone, true, '#studio-lens-bar must be removed');
        assert.ok(p4Check.hubSelectedFilePath.includes('remote.js'), `p4-hub-s1 should open remote.js preview, got: ${p4Check.hubSelectedFilePath}`);
        assert.strictEqual(p4Check.newDraftFileCleared, true, 'Switching from p4-hub-s1 to __new__ must clear activeInspectorFileTarget');
        assert.strictEqual(p4Check.memGitSubText.includes('Vault Sync') && p4Check.memGitVaultShown && !p4Check.memHasCommitBtn, true, 'theo-memory Git tab must show Vault Sync & Memory Vault Workspace with no commit button');
        assert.strictEqual(p4Check.ideFileLeakCleared, true, 'Switching from p4-hub-s1 to p4-ide-s2 must clear activeInspectorFileTarget so remote.js does not leak');
        assert.ok(p4Check.gitSubText.includes('THEO Hub') && p4Check.gitBodyHasHubFiles, `Git tab must bind to session workspace theo-hub, got: ${p4Check.gitSubText}`);
        assert.strictEqual(p4Check.tasksHasOutlineAndChecks, true, 'Tasks & Outline tab must render Outline, Tasks, and Checks sections');
        assert.strictEqual(p4Check.ideBtnHiddenNoVsCode, true, 'Open in IDE must stay hidden when host vscodeOpen is false');
        assert.strictEqual(p4Check.ctxRevealHiddenNoVsCode, true, 'Context menu Reveal in Desktop VS Code must hide when vscodeOpen is false');
        assert.strictEqual(p4Check.ideBtnVisibleWithVsCode && p4Check.ideBtnInsideMoreMenu, true, 'Open in IDE must appear inside #chat-more-menu when vscodeOpen is true');
        assert.strictEqual(p4Check.ctxRevealVisibleWithVsCode, true, 'Context menu Reveal in Desktop VS Code must appear when vscodeOpen is true');
        assert.strictEqual(p4Check.compactCmdSent && p4Check.optimisticCompactShown, true, '/compact must dispatch and show optimistic /compact pill');

        // Verify post-compaction token refresh drop (380k -> 92k) on [cp-post, a-summary], Pinned ⌘K Go to View routes, Attachment Cloud guard & Chunk-failure rollback
        await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
        await new Promise((r) => setTimeout(r, 700));
        const p4PostCompactAndCmdAndAttach = await evalJs(`(async () => {
          const ctxPillAfterCompact = document.getElementById('ctx-pill-label')?.textContent?.trim() || '';

          // Folded #1: Unfiltered ⌘K with 20 high-frequency threads MUST still pin all 4 Go-to-View routes
          document.getElementById('open-cmd-palette')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const cmdActs = Array.from(document.querySelectorAll('#cmd-results [data-cmd-act]')).map((b) => b.dataset.cmdAct);
          const hasAll4Views = ['tab-pulse', 'tab-sessions', 'tab-workspaces', 'tab-analytics'].every((v) => cmdActs.includes(v));
          document.getElementById('cmd-close')?.click();
          await new Promise((r) => setTimeout(r, 20));

          // Attachment 8 MB rejection + Cloud fallback (~250 KB) block
          window.__THEO_TEST_FORCE_TRANSPORT_MODE = 'cloud';
          const compInp = document.getElementById('composer-input');
          const dtBig = new DataTransfer();
          const over8MbFile = new File([new Uint8Array(8 * 1024 * 1024 + 32)], 'huge-video.bin', { type: 'application/octet-stream' });
          dtBig.items.add(over8MbFile);
          const fileInp = document.getElementById('composer-file-input');
          Object.defineProperty(fileInp, 'files', { value: dtBig.files, configurable: true });
          fileInp.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 40));
          const zeroGhostAfter8Mb = document.querySelectorAll('#composer-attachments .composer-attach-pill').length === 0;

          // 300 KB binary file (~400 KB base64) triggers Cloud Store fallback warning and blocks submit without losing draft
          const dtMed = new DataTransfer();
          const medBin = new File([new Uint8Array(300 * 1024)], 'capture.bin', { type: 'application/octet-stream' });
          dtMed.items.add(medBin);
          Object.defineProperty(fileInp, 'files', { value: dtMed.files, configurable: true });
          fileInp.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 80));
          const hasCloudWarn = Boolean(document.querySelector('#composer-attachments .composer-attach-warn'));
          const hasOverCapPill = Boolean(document.querySelector('#composer-attachments .composer-attach-pill.is-over-cloud-cap'));
          if (compInp) compInp.value = 'Inspect binary';
          window.__theoLastQuarantinedCmd = null;
          document.getElementById('chat-composer-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, 40));
          const cloudBlockedSend = window.__theoLastQuarantinedCmd === null;
          const draftPreserved = document.getElementById('composer-input')?.value === 'Inspect binary';
          document.querySelector('#composer-attachments [data-remove-attach]')?.click();
          if (compInp) compInp.value = '';
          delete window.__THEO_TEST_FORCE_TRANSPORT_MODE;

          // Failed send / chunk-upload rollback in submitComposerPrompt: preserves draft + attachment, removes optimistic message & Working state, shows error toast (no Outbox)
          const dtSmall = new DataTransfer();
          const smallFile = new File(['hello-world'], 'notes.txt', { type: 'text/plain' });
          dtSmall.items.add(smallFile);
          Object.defineProperty(fileInp, 'files', { value: dtSmall.files, configurable: true });
          fileInp.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 50));
          if (compInp) compInp.value = 'Chunk rollback test';
          window.__THEO_TEST_QUARANTINE_RES = { ok: false, blocked: 'attachment_chunk_failed', error: 'Large attachment chunk upload failed over Edge WS.' };
          let rollbackDraftRestored = false;
          let rollbackAttachRestored = false;
          let rollbackNoPhantomTurn = false;
          let rollbackNoOutboxToast = false;
          try {
            document.getElementById('chat-composer-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await new Promise((r) => setTimeout(r, 60));
            rollbackDraftRestored = document.getElementById('composer-input')?.value === 'Chunk rollback test';
            rollbackAttachRestored = document.querySelectorAll('#composer-attachments .composer-attach-pill').length === 1;
            rollbackNoPhantomTurn = !(document.getElementById('chat-stream')?.textContent || '').includes('Chunk rollback test');
            const toastTxt = document.getElementById('toast-stack')?.textContent || '';
            rollbackNoOutboxToast = toastTxt.includes('chunk upload failed') && !toastTxt.includes('Outbox');
          } finally {
            delete window.__THEO_TEST_QUARANTINE_RES;
            document.querySelector('#composer-attachments [data-remove-attach]')?.click();
            if (compInp) compInp.value = '';
          }

          // Open #chat-more-menu on desktop and check 0px overflow
          document.getElementById('btn-chat-more')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const desktopOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return {
            ctxPillAfterCompact,
            hasAll4Views,
            zeroGhostAfter8Mb,
            hasCloudWarn,
            hasOverCapPill,
            cloudBlockedSend,
            draftPreserved,
            rollbackDraftRestored,
            rollbackAttachRestored,
            rollbackNoPhantomTurn,
            rollbackNoOutboxToast,
            desktopOverflow,
            titleAttrsCount: document.querySelectorAll('[title]').length
          };
        })()`);

        assert.ok(p4PostCompactAndCmdAndAttach.ctxPillAfterCompact.includes('92k'), `Post-compaction context pill must refresh to 92k even when assistant summary follows checkpoint and row still cached 380k, got: ${p4PostCompactAndCmdAndAttach.ctxPillAfterCompact}`);
        assert.strictEqual(p4PostCompactAndCmdAndAttach.hasAll4Views, true, 'Folded #1: unfiltered ⌘K must keep all 4 Go-to-View routes pinned even with 20 high-frequency threads');
        assert.strictEqual(p4PostCompactAndCmdAndAttach.zeroGhostAfter8Mb, true, '>8 MB file must be rejected with 0 ghost attachment pills');
        assert.strictEqual(p4PostCompactAndCmdAndAttach.hasCloudWarn && p4PostCompactAndCmdAndAttach.hasOverCapPill, true, 'Cloud fallback must warn and highlight oversized binary attachments');
        assert.strictEqual(p4PostCompactAndCmdAndAttach.cloudBlockedSend && p4PostCompactAndCmdAndAttach.draftPreserved, true, 'Cloud fallback must block oversized send while preserving composer draft');
        assert.strictEqual(
          p4PostCompactAndCmdAndAttach.rollbackDraftRestored &&
            p4PostCompactAndCmdAndAttach.rollbackAttachRestored &&
            p4PostCompactAndCmdAndAttach.rollbackNoPhantomTurn &&
            p4PostCompactAndCmdAndAttach.rollbackNoOutboxToast,
          true,
          `submitComposerPrompt failure must restore draft/attachment without phantom turn or Outbox toast: ${JSON.stringify(p4PostCompactAndCmdAndAttach)}`
        );
        assert.strictEqual(p4PostCompactAndCmdAndAttach.desktopOverflow, 0, '0px desktop horizontal overflow');
        assert.strictEqual(p4PostCompactAndCmdAndAttach.titleAttrsCount, 0, '0 [title] attributes');

        // Verify subsequent post-compaction turns grow context tokens (92k -> 185k) even while activeRow.compacted=true and stale row=92000
        const p4SnapGrowth = JSON.parse(JSON.stringify(p4Snap));
        const gRow = p4SnapGrowth.rows.find((r) => r.id === 'p4-hub-s1');
        gRow.usedTokens = 92000;
        gRow.compacted = true;
        srv.mockStatePayload = p4SnapGrowth;
        await evalJs(`(() => {
          const cached = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || '{}');
          const td = cached.threads['p4-hub-s1'];
          const snapRow = (cached.snapshot?.rows || []).find((r) => r.id === 'p4-hub-s1');
          if (snapRow) { snapRow.usedTokens = 92000; snapRow.compacted = true; }
          if (cached.state?.rows) {
            const stRow = cached.state.rows.find((r) => r.id === 'p4-hub-s1');
            if (stRow) { stRow.usedTokens = 92000; stRow.compacted = true; }
          }
          td.contextWindow = { usedTokens: 185000, limitTokens: 512000, modelLabel: 'Gemini 4 Carbon (High)' };
          td.messages.push(
            { id: 'u-post', role: 'user', text: 'Next step after compact', createdAt: new Date().toISOString() },
            { id: 'a-post', role: 'assistant', text: 'Working on next step', createdAt: new Date().toISOString() }
          );
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify(cached));
        })()`);
        await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
        await new Promise((r) => setTimeout(r, 700));
        const ctxPillPostGrowth = await evalJs(`document.getElementById('ctx-pill-label')?.textContent?.trim() || ''`);
        assert.ok(ctxPillPostGrowth.includes('185k'), `Post-compaction subsequent turn must grow to 185k even with compacted=true on row, got: ${ctxPillPostGrowth}`);

        // Offline client check (native CDP offline sets navigator.onLine=false while cached snapshot still has host-vscode.online=true & vscodeOpen=true): MUST hide Open in IDE & Reveal
        await evalJs(`(async () => {
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-ide-s2"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
        })()`);
        const onlinePreCheck = await evalJs(`document.getElementById('btn-chat-open-vscode')?.hidden === false`);
        assert.strictEqual(onlinePreCheck, true, 'p4-ide-s2 Open in IDE must be visible online before offline transition');
        await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
        const offlineIdeCheck = await evalJs(`(async () => {
          window.dispatchEvent(new Event('offline'));
          await new Promise((r) => setTimeout(r, 30));
          const ideBtnHiddenOffline = document.getElementById('btn-chat-open-vscode')?.hidden === true;
          document.querySelector('.ide-tree-row[data-ide-open-session="p4-ide-s2"] [data-sess-ctx-menu]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const ctxRevealHiddenOffline = document.querySelector('#ide-context-menu [data-ctx-menu-act="open-vscode"]') === null;
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return { ideBtnHiddenOffline, ctxRevealHiddenOffline };
        })()`);
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
        await evalJs(`window.dispatchEvent(new Event('online'))`);
        assert.strictEqual(offlineIdeCheck.ideBtnHiddenOffline && offlineIdeCheck.ctxRevealHiddenOffline, true, 'Offline client must hide Open in IDE & context-menu Reveal even when cached host reports vscodeOpen: true');

        // Mobile 390x844 overflow check with #chat-more-menu open
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const mobOverflowP4 = await evalJs(`(async () => {
          document.getElementById('btn-chat-more')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const ov = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return ov;
        })()`);
        assert.strictEqual(mobOverflowP4, 0, '0px horizontal overflow on 390x844 mobile with #chat-more-menu open');
        console.log('[PASS] Adversarial #29: Phase 4 (v93) 3-Tab Inspector, Session Workspace Truth, No-VS-Code Gating, Offline Gating, Hardened /compact, Chunk Rollback, Attachment Cloud Guard & Pinned ⌘K Views verified');
      } finally {
        srv.mockStatePayload = null;
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId).catch(() => {});
      }
    }

    // Adversarial Check #30: Phase 5 (v94) 7-Module Architecture, Atomic deploy_cf.mjs Gate, Zero-Global Bootstrap & Desktop/iOS Live Parity
    {
      const runDeployDry = (args = []) =>
        new Promise((resolve) => {
          execFile(
            process.execPath,
            [path.join(REPO_ROOT, 'scripts', 'deploy_cf.mjs'), '--dry', ...args],
            { cwd: REPO_ROOT, timeout: 45000, windowsHide: true },
            (err, stdout, stderr) => {
              resolve({ code: err ? err.code || 1 : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
            }
          );
        });

      const appLineCount = jsByFile['app.js'].split(/\r?\n/).length;
      assert.ok(appLineCount < 9000, `Modularized js/app.js must stay < 9000 lines, got ${appLineCount}`);

      // Positive deploy_cf.mjs --dry parity check (async execFile so srv event loop never blocks)
      const tmpLiveDist = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-p5-dist-'));
      try {
        const okDeploy = await runDeployDry(['--dist', tmpLiveDist]);
        assert.strictEqual(okDeploy.code, 0, `deploy_cf.mjs --dry must pass on clean repo: ${okDeploy.stderr}`);
        assert.ok(okDeploy.stdout.includes('atomic parity PASS'), 'deploy_cf.mjs --dry must log atomic parity PASS');
      } finally {
        fs.rmSync(tmpLiveDist, { recursive: true, force: true });
      }

      // Negative deploy_cf.mjs --dry fixtures: 5 failure modes must all abort non-zero
      const copyTree = (srcDir, dstDir) => {
        fs.mkdirSync(dstDir, { recursive: true });
        for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
          if (ent.name === '.git' || ent.name === '.cf-dist' || ent.name === '.wrangler' || ent.name === 'node_modules') continue;
          const s = path.join(srcDir, ent.name);
          const d = path.join(dstDir, ent.name);
          if (ent.isDirectory()) copyTree(s, d);
          else if (ent.isFile()) fs.copyFileSync(s, d);
        }
      };
      const negFixtures = [
        ['index.html ?v= mismatch', (r) => {
          const p = path.join(r, 'index.html');
          fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(`js/app.js?v=${expectedVer}`, 'js/app.js?v=999'));
        }],
        ['manifest.json ?v= mismatch', (r) => {
          const p = path.join(r, 'manifest.json');
          fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(`icon.svg?v=${expectedVer}`, 'icon.svg?v=999'));
        }],
        ['js/app.js registerServiceWorker mismatch', (r) => {
          const p = path.join(r, 'js', 'app.js');
          fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(`sw.js?v=${expectedVer}`, 'sw.js?v=999'));
        }],
        ['unreferenced js module on disk', (r) => {
          fs.writeFileSync(path.join(r, 'js', 'orphan.js'), '(() => {})();\n');
        }],
        ['missing CORE_SHELL asset', (r) => {
          const p = path.join(r, 'sw.js');
          fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace("'./index.html',", "'./missing-shell-file.html',"));
        }]
      ];
      for (const [label, mutate] of negFixtures) {
        const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'theo-p5-neg-'));
        const tmpNegDist = path.join(tmpRepo, '.cf-dist-test');
        try {
          copyTree(REPO_ROOT, tmpRepo);
          mutate(tmpRepo);
          const failRes = await runDeployDry(['--root', tmpRepo, '--dist', tmpNegDist]);
          assert.notStrictEqual(failRes.code, 0, `deploy_cf.mjs --dry must fail on ${label}`);
        } finally {
          fs.rmSync(tmpRepo, { recursive: true, force: true });
        }
      }

      // Runtime CDP check: zero global module bootstrap leaks + Desktop & 390x844 iOS standalone Phase 5 parity
      const nowP5 = Date.now();
      const p5Snap = {
        type: 'state',
        generatedAt: nowP5,
        loading: false,
        device: { id: 'p5-host', name: 'P5 Host', role: 'host', capabilities: ['antigravity', 'claude'] },
        antigravityModelCatalog: {
          provider: 'antigravity',
          updatedAt: nowP5,
          activeDefaultModelId: 'MODEL_PLACEHOLDER_M667',
          activeDefaultLabel: 'Gemini 4 Carbon',
          models: [
            { modelId: 'MODEL_PLACEHOLDER_M667', slugId: 'gemini-4-carbon', label: 'Gemini 4 Carbon', displayName: 'Gemini 4 Carbon', isOrchestrator: true, isDefault: true, inClientPicker: true, supportsThinking: false, contextLimit: 512000, quotaRemainingFraction: 0.85, sortOrder: 0 },
            { modelId: 'MODEL_PLACEHOLDER_M440', slugId: 'gemini-4-legacy', label: 'Gemini 4 Legacy', displayName: 'Gemini 4 Legacy', isOrchestrator: false, tagTitle: 'Leaving Soon', inClientPicker: true, supportsThinking: true, effortTier: 'high', contextLimit: 512000, quotaRemainingFraction: 0.42, sortOrder: 1 },
            { modelId: 'MODEL_PLACEHOLDER_M901', slugId: 'gemini-4-neon', label: 'Gemini 4 Neon', displayName: 'Gemini 4 Neon', isOrchestrator: false, isNeon: true, inClientPicker: true, supportsThinking: true, effortTier: 'high', contextLimit: 512000, quotaRemainingFraction: 0.9, sortOrder: 2 }
          ]
        },
        claudeModelCatalog: {
          provider: 'claude',
          updatedAt: nowP5,
          activeDefaultModelId: 'claude-opus-5-5',
          activeDefaultLabel: 'Claude Opus 5.5',
          models: [
            { modelId: 'claude-opus-5-5', slugId: 'claude-opus-5-5', family: 'opus', label: 'Claude Opus 5.5', displayName: 'Claude Opus 5.5', defaultEffort: 'high', efforts: ['low', 'medium', 'high', 'xhigh'], supportsThinking: true, supportsXHigh: true, contextLimit: 1000000, inClientPicker: true, isDefault: true },
            { modelId: 'claude-sonnet-5-5', slugId: 'claude-sonnet-5-5', family: 'sonnet', label: 'Claude Sonnet 5.5', displayName: 'Claude Sonnet 5.5', defaultEffort: 'high', efforts: ['low', 'medium', 'high'], supportsThinking: true, contextLimit: 200000, inClientPicker: true }
          ]
        },
        providers: {
          antigravity: {
            id: 'antigravity',
            label: 'Antigravity',
            account: { available: true, email: 'p5-agy@example.com', plan: 'Google AI Ultra' },
            usage: { limits: [{ label: 'Session (5hr)', pct: 12, reset: nowP5 + 3600000 }] },
            accounts: [{ id: 'antigravity:p5-agy@example.com', provider: 'antigravity', label: 'Antigravity', nickname: '', active: true, account: { available: true, email: 'p5-agy@example.com', plan: 'Google AI Ultra' }, usage: { limits: [{ label: 'Session (5hr)', pct: 12, reset: nowP5 + 3600000 }] } }]
          },
          claude: {
            id: 'claude',
            label: 'Claude Code',
            account: { available: true, email: 'p5-claude@example.com', plan: 'Claude Max' },
            usage: null,
            accounts: [{ id: 'claude:p5-claude@example.com', provider: 'claude', label: 'Claude Code', nickname: '', active: true, account: { available: true, email: 'p5-claude@example.com', plan: 'Claude Max' }, usage: null }]
          }
        },
        accountOrder: ['antigravity:p5-agy@example.com', 'claude:p5-claude@example.com'],
        groups: [],
        rows: [
          { id: 'p5-agy-neon', key: 'p5-agy-neon', title: 'Neon Zero Tok', provider: 'antigravity', model: 'Gemini 4 Neon', neonWarning: true, usedTokens: 0, limitTokens: 512000, at: nowP5 - 1000, status: 'idle', deviceId: 'p5-host', open: true },
          { id: 'p5-claude-55', key: 'p5-claude-55', title: 'Claude 5.5 Row', provider: 'claude', model: 'Claude Opus 5.5', usedTokens: 0, limitTokens: 1000000, at: nowP5 - 2000, status: 'idle', deviceId: 'p5-host', open: true }
        ],
        approvals: [],
        workspaces: [{ id: 'theo', name: 'theo', branch: 'main', dirtyCount: 0, ahead: 0, behind: 0, changedFiles: [], recentCommits: [] }],
        devices: [{ id: 'p5-host', name: 'P5 Host', online: true, lastSeen: nowP5 }],
        deviceStates: { 'p5-host': { hostHealth: { vscodeOpen: false } } }
      };
      srv.mockStatePayload = p5Snap;

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false }, sessionId);
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          const now = Date.now();
          try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            theme: 'dark',
            themeUserSet: true,
            activeTab: 'chat',
            desktopWorkbenchBootV92: true,
            selectedThreadId: 'p5-agy-neon',
            composerMode: 'reply',
            sidebarFilter: 'all',
            customBridgeUrl: '',
            edgeRelayUrl: '',
            cloudUrl: ''
          }));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
            state: snap,
            snapshot: snap,
            threads: {
              'p5-agy-neon': { id: 'p5-agy-neon', provider: 'antigravity', model: 'Gemini 4 Neon', usedTokens: 0, limitTokens: 512000, messages: [{ id: 'p5-u1', role: 'user', text: 'Check Neon', createdAt: new Date(now - 1000).toISOString() }] },
              'p5-claude-55': { id: 'p5-claude-55', provider: 'claude', model: 'Claude Opus 5.5', usedTokens: 0, limitTokens: 1000000, messages: [{ id: 'p5-u2', role: 'user', text: 'Check Claude 5.5', createdAt: new Date(now - 2000).toISOString() }] }
            },
            updatedAt: now
          }));
          return true;
        })(${JSON.stringify(JSON.stringify(p5Snap))})`);
        await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
        await new Promise((r) => setTimeout(r, 700));

        const p5Desktop = await evalJs(`(async () => {
          const hasReg = '__theoRegisterModule' in window;
          const hasConsume = '__theoConsumeModules' in window;
          const hasSecretGlobal = 'S' in window || 'edgeAccessKey' in window || 'cloudCfg' in window;
          document.querySelector('[data-tab="chat"]')?.click();
          await new Promise((r) => setTimeout(r, 60));

          // Check Antigravity model picker + Leaving Soon + Neon
          document.querySelector('.ide-tree-row[data-ide-open-session="p5-agy-neon"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          document.getElementById('composer-model-btn')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const agyPickerHtml = document.getElementById('model-picker-body')?.innerHTML || '';
          document.getElementById('composer-model-btn')?.click();
          await new Promise((r) => setTimeout(r, 30));

          // Check Claude 5.5 picker
          document.querySelector('.ide-tree-row[data-ide-open-session="p5-claude-55"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          document.getElementById('composer-model-btn')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const claudePickerHtml = document.getElementById('model-picker-body')?.innerHTML || '';
          document.getElementById('composer-model-btn')?.click();

          const acctHtml = document.getElementById('ide-sidebar-accounts')?.innerHTML || '';
          const roleTexts = [...document.querySelectorAll('#ide-sidebar-accounts .ide-acct-role')].map((el) => el.textContent.trim());
          const hasDuplicateBadge = roleTexts.includes('Antigravity') || roleTexts.includes('Claude Code');
          const noFake250M = !acctHtml.includes('Fable limit') && !acctHtml.includes('250M');
          const neonPillCount = document.querySelectorAll('#ide-sidebar-tree .session-neon-pill').length;
          const ctxLabelText = document.getElementById('ctx-pill-label')?.textContent?.trim() || '';
          const overflowDesktop = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          return {
            hasReg,
            hasConsume,
            hasSecretGlobal,
            hasLeavingSoon: agyPickerHtml.includes('Leaving Soon'),
            hasNeonInPicker: agyPickerHtml.includes('Gemini 4 Neon'),
            hasClaudeOpus55: claudePickerHtml.includes('Claude Opus 5.5'),
            hasClaudeSonnet55: claudePickerHtml.includes('Claude Sonnet 5.5'),
            hasDuplicateBadge,
            noFake250M,
            neonPillCount,
            ctxLabelText,
            ctxZeroHonest: ctxLabelText.startsWith('0 / 1M') || ctxLabelText.startsWith('0 /'),
            overflowDesktop
          };
        })()`);

        assert.strictEqual(p5Desktop.hasReg || p5Desktop.hasConsume || p5Desktop.hasSecretGlobal, false, 'Module registration hooks & closure state S must not stay on window');
        assert.strictEqual(p5Desktop.hasLeavingSoon, true, 'Live GetUserStatus Leaving Soon tag must render after module split');
        assert.strictEqual(p5Desktop.hasNeonInPicker, true, 'Live Neon model must render in picker');
        assert.strictEqual(p5Desktop.hasClaudeOpus55 && p5Desktop.hasClaudeSonnet55, true, 'Claude 5.5 models must render in picker');
        assert.strictEqual(p5Desktop.hasDuplicateBadge, false, 'Sidebar accounts must have zero duplicate role badges');
        assert.strictEqual(p5Desktop.noFake250M, true, 'Empty Claude limits must never fabricate 250M or Fable limit');
        assert.ok(p5Desktop.neonPillCount >= 1, 'Neon pill must render on Neon session row');
        assert.strictEqual(p5Desktop.ctxZeroHonest, true, `0-token session must report 0 / ... honestly, got "${p5Desktop.ctxLabelText}"`);
        assert.strictEqual(p5Desktop.overflowDesktop, 0, '0px horizontal overflow on 1280x860 desktop');

        // 390x844 iOS standalone overflow check
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const p5IosOverflow = await evalJs(`(async () => {
          document.documentElement.classList.add('ios-standalone');
          document.querySelector('.mobile-bottom-dock [data-tab="chat"]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const ov = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          document.documentElement.classList.remove('ios-standalone');
          return ov;
        })()`);
        assert.strictEqual(p5IosOverflow, 0, '0px horizontal overflow on 390x844 iOS standalone');
        console.log('[PASS] Adversarial #30: Phase 5 (v94) 7-Module Architecture, Atomic deploy_cf.mjs Gate, Zero-Global Bootstrap & Desktop/iOS Parity verified');
      } finally {
        srv.mockStatePayload = null;
      }
    }

    // ---- Adversarial #31: v95 Inactive Pulse/Sessions DOM Skip, Per-View Render Boundaries, Safe Reset Cache & Boot Resilience ----
    {
      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false }, sessionId);
        const now31 = Date.now();
        const makeState31 = (waitingCount, dirtyWorkspaces) => ({
          seq: waitingCount + 100,
          generatedAt: now31,
          device: { id: 'host-v95', name: 'Host95', online: true },
          providers: {
            antigravity: {
              id: 'antigravity',
              accounts: [{ id: 'antigravity:v95@example.com', available: true, active: true, account: { email: 'v95@example.com', plan: 'Google AI Ultra' }, usage: { limits: [{ label: 'Session (5hr)', pct: 12 }] } }]
            },
            claude: {
              id: 'claude',
              accounts: [{ id: 'claude:v95@example.com', available: true, active: true, account: { email: 'v95@example.com', plan: 'Claude Max' }, usage: { limits: [] } }]
            }
          },
          groups: [{ id: 'grp-v95', name: 'V95', color: 'blue', collapsed: false }],
          workspaces: Array.from({ length: dirtyWorkspaces }, (_, idx) => ({
            id: `ws-${idx}`,
            name: `Repo-${idx}`,
            branch: 'main',
            dirtyCount: idx === 0 ? 3 : 1
          })),
          approvals: Array.from({ length: waitingCount }, (_, idx) => ({
            id: `app-31-${idx}`,
            approvalId: `app-31-${idx}`,
            sessionId: 'sess-31-a',
            provider: 'antigravity',
            title: 'Session 31 A',
            toolName: 'Run command',
            detail: 'echo ok'
          })),
          rows: [
            { id: 'sess-31-a', title: 'Session 31 A', provider: 'antigravity', group: 'grp-v95', status: waitingCount > 0 ? 'waiting' : 'idle', folder: 'theo', branch: 'main', model: 'Gemini 4 Carbon', at: now31 - 1000 },
            { id: 'sess-31-b', title: 'Session 31 B', provider: 'claude', group: 'grp-v95', status: 'idle', folder: 'theo-hub', branch: 'main', model: 'Claude Opus 5.5', at: now31 - 2000 }
          ]
        });

        srv.mockStatePayload = makeState31(0, 1);
        const threads31 = {
          'sess-31-a': {
            id: 'sess-31-a',
            title: 'Session 31 A',
            provider: 'antigravity',
            messages: [
              { role: 'user', text: 'Check render boundaries', createdAt: new Date(now31 - 5000).toISOString() },
              { role: 'assistant', text: 'Core chat stream stays alive.', createdAt: new Date(now31 - 4000).toISOString() }
            ]
          },
          'sess-31-b': {
            id: 'sess-31-b',
            title: 'Session 31 B',
            provider: 'claude',
            messages: [{ role: 'user', text: 'Secondary watch', createdAt: new Date(now31 - 3000).toISOString() }]
          }
        };

        await evalJs(`((snapJson, threadsJson) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.activeTab = 'chat';
          prefs.desktopWorkbenchBootV92 = true;
          prefs.selectedThreadId = 'sess-31-a';
          prefs.splitWatchThreadId = 'sess-31-b';
          prefs.inspectorOpen = false;
          prefs.splitWatchOpen = false;
          prefs.customBridgeUrl = location.origin;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
            state: snap,
            snapshot: snap,
            threads,
            updatedAt: Date.now()
          }));
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(srv.mockStatePayload))}, ${JSON.stringify(JSON.stringify(threads31))})`);
        await new Promise((r) => setTimeout(r, 700));
        await evalJs('window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; true');

        // (a) Inactive Pulse/Sessions DOM skip + live badge/provider parity
        await evalJs(`(() => {
          window.__v95MutCounts = { pulse: 0, sessions: 0 };
          const pGrid = document.getElementById('pulse-quota-grid');
          const sList = document.getElementById('sessions-full-list');
          window.__v95ObsPulse = new MutationObserver(() => { window.__v95MutCounts.pulse += 1; });
          window.__v95ObsSessions = new MutationObserver(() => { window.__v95MutCounts.sessions += 1; });
          if (pGrid) window.__v95ObsPulse.observe(pGrid, { childList: true, subtree: true });
          if (sList) window.__v95ObsSessions.observe(sList, { childList: true, subtree: true });
          return true;
        })()`);
        srv.mockStatePayload = makeState31(2, 3);
        await evalJs(`(async () => {
          await window.__theoTestWs.getState();
          // Trigger live sync via #rail-conn-btn or syncData path by switching offline/online or clicking refresh if needed, or fetch /api/state directly via UI sync button
          document.getElementById('mobile-sync-btn')?.click();
          await new Promise((r) => setTimeout(r, 120));
          return true;
        })()`);
        const skipProbe = await evalJs(`(async () => {
          const mutsWhileChat = { ...window.__v95MutCounts };
          const dockPulseHidden = document.getElementById('dock-badge-pulse')?.hidden;
          const dockSessText = document.getElementById('dock-badge-sessions')?.textContent?.trim();
          const wsBadgeText = document.getElementById('badge-workspaces')?.textContent?.trim();
          const hasAgyLauncher = !document.getElementById('rail-new-agy')?.hidden;
          const hasClaudeLauncher = !document.getElementById('rail-new-claude')?.hidden;
          document.querySelector('[data-tab="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const pulseRenderedNow = document.querySelectorAll('#pulse-quota-grid .quota-card').length >= 1 &&
            (document.getElementById('approvals-count-pill')?.textContent || '').includes('2 Pending');
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const sessionsRenderedNow = document.querySelectorAll('#sessions-full-list .session-card').length >= 2;
          document.querySelector('[data-tab="chat"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          window.__v95ObsPulse?.disconnect();
          window.__v95ObsSessions?.disconnect();
          return { mutsWhileChat, dockPulseHidden, dockSessText, wsBadgeText, hasAgyLauncher, hasClaudeLauncher, pulseRenderedNow, sessionsRenderedNow };
        })()`);
        assert.strictEqual(skipProbe.mutsWhileChat.pulse, 0, 'Hidden Pulse DOM must receive 0 mutations while on Chat');
        assert.strictEqual(skipProbe.mutsWhileChat.sessions, 0, 'Hidden Sessions DOM must receive 0 mutations while on Chat');
        assert.strictEqual(skipProbe.dockPulseHidden, false, '#dock-badge-pulse must update live even when Pulse DOM skipped');
        assert.strictEqual(skipProbe.dockSessText, '2', '#dock-badge-sessions must update live even when Pulse DOM skipped');
        assert.strictEqual(skipProbe.wsBadgeText, '3', '#badge-workspaces must update live even when Pulse DOM skipped');
        assert.strictEqual(skipProbe.hasAgyLauncher && skipProbe.hasClaudeLauncher, true, 'Provider launchers must stay synced when Sessions DOM skipped');
        assert.strictEqual(skipProbe.pulseRenderedNow && skipProbe.sessionsRenderedNow, true, 'Switching to Pulse or Sessions must render immediately');

        // (b) Isolated error boundaries across Pulse, Inspector, and Split-Watch + 390x844 overflow check
        const boundaryProbe = await evalJs(`(async () => {
          window.__theoTestWs.setRenderFault('pulse', 'Synthetic Pulse crash at C:\\\\Users\\\\hbdei\\\\bad.js');
          window.__theoTestWs.setRenderFault('inspector', 'Synthetic Inspector diff crash');
          window.__theoTestWs.setRenderFault('split-watch', 'Synthetic Split-Watch crash');

          // Closed Inspector & Split-Watch must remain hidden even when faulted
          document.getElementById('mobile-sync-btn')?.click();
          await new Promise((r) => setTimeout(r, 80));
          const closedInspHidden = document.getElementById('ide-inspector-pane')?.hidden === true;
          const closedSplitHidden = document.getElementById('chat-split-watch-pane')?.hidden === true;
          const chatIntact = (document.getElementById('chat-stream')?.textContent || '').includes('Core chat stream stays alive.');

          // Open Inspector & Split-Watch -> recovery cards appear without breaking #chat-stream
          document.getElementById('btn-toggle-inspector')?.click();
          document.getElementById('btn-chat-more')?.click();
          document.getElementById('btn-split-watch')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const inspCard = document.querySelector('#ide-inspector-body [data-render-boundary="inspector"]');
          const splitCard = document.querySelector('#chat-split-watch-pane [data-render-boundary="split-watch"]');
          const chatStillIntact = (document.getElementById('chat-stream')?.textContent || '').includes('Core chat stream stays alive.');

          // Switch to Pulse -> Pulse boundary card renders with sanitized path and Retry recovers
          document.querySelector('[data-tab="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const pulseCard = document.querySelector('#view-pulse [data-render-boundary="pulse"]');
          const pulseSanitized = pulseCard ? (!pulseCard.textContent.includes('C:\\\\Users') && pulseCard.textContent.includes('bad.js')) : false;
          const pulseBoundaryTitleAttrs = pulseCard ? pulseCard.querySelectorAll('[title]').length : -1;
          window.__theoTestWs.setRenderFault('pulse', '');
          pulseCard?.querySelector('[data-retry-render-boundary="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const pulseRecovered = !document.querySelector('#view-pulse [data-render-boundary="pulse"]') &&
            document.querySelectorAll('#pulse-quota-grid .quota-card').length >= 1;

          // Clear Inspector & Split-Watch faults and verify Retry/Close
          window.__theoTestWs.setRenderFault('inspector', '');
          window.__theoTestWs.setRenderFault('split-watch', '');
          document.querySelector('[data-tab="chat"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const inspRecovered = !document.querySelector('#ide-inspector-body [data-render-boundary="inspector"]');
          const splitRecovered = !document.querySelector('#chat-split-watch-pane [data-render-boundary="split-watch"]');
          document.getElementById('btn-close-inspector')?.click();
          document.getElementById('btn-split-watch-close')?.click();
          return {
            closedInspHidden,
            closedSplitHidden,
            chatIntact,
            hasInspCard: Boolean(inspCard),
            hasSplitCard: Boolean(splitCard),
            chatStillIntact,
            hasPulseCard: Boolean(pulseCard),
            pulseSanitized,
            pulseBoundaryTitleAttrs,
            pulseRecovered,
            inspRecovered,
            splitRecovered
          };
        })()`);
        assert.strictEqual(boundaryProbe.closedInspHidden && boundaryProbe.closedSplitHidden, true, 'Closed Inspector/Split-Watch must remain hidden on boundary error');
        assert.strictEqual(boundaryProbe.chatIntact && boundaryProbe.chatStillIntact, true, 'Primary Chat stream must stay intact when Inspector/Split-Watch/Pulse fail');
        assert.strictEqual(boundaryProbe.hasInspCard && boundaryProbe.hasSplitCard && boundaryProbe.hasPulseCard, true, 'Boundary recovery cards must mount inside failing surfaces');
        assert.strictEqual(boundaryProbe.pulseSanitized, true, 'Boundary card error message must scrub host home paths');
        assert.strictEqual(boundaryProbe.pulseBoundaryTitleAttrs, 0, 'Boundary card must contain zero native [title] attributes');
        assert.strictEqual(boundaryProbe.pulseRecovered && boundaryProbe.inspRecovered && boundaryProbe.splitRecovered, true, 'Boundary Retry / re-render must recover cleanly once fault clears');

        // 390x844 layout check for boundary card
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const mobBoundaryOverflow = await evalJs(`(async () => {
          window.__theoTestWs.setRenderFault('pulse', 'Mobile layout boundary check error string without spaces: ' + 'x'.repeat(80));
          document.querySelector('.mobile-bottom-dock [data-tab="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const card = document.querySelector('#view-pulse [data-render-boundary="pulse"]');
          const rect = card ? card.getBoundingClientRect() : null;
          const ov = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          window.__theoTestWs.setRenderFault('pulse', '');
          card?.querySelector('[data-retry-render-boundary="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          return { hasCard: Boolean(card), left: rect ? rect.left : -1, right: rect ? rect.right : 999, ov };
        })()`);
        assert.strictEqual(mobBoundaryOverflow.hasCard, true, 'Mobile Pulse must render boundary card');
        assert.strictEqual(mobBoundaryOverflow.ov, 0, 'Boundary card must cause 0px horizontal overflow at 390x844');
        assert.ok(mobBoundaryOverflow.left >= 0 && mobBoundaryOverflow.right <= 390, 'Boundary card must fit inside 390px mobile viewport');

        // (c) Safe Reset Cache (theo_remote_cache_v3 clear + credential preservation + PIN-lock guard) & reset.html check
        const resetProbe = await evalJs(`(async () => {
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: { rows: [] }, updatedAt: Date.now() }));
          localStorage.setItem('theo_remote_outbox_v1', JSON.stringify([{ id: 'keep-outbox' }]));
          localStorage.setItem('theo_personal_ledger_v1', JSON.stringify({ reminders: [{ id: 'keep-rem' }] }));
          const beforePrefs = localStorage.getItem('theo_remote_prefs_v1');
          const beforeOutbox = localStorage.getItem('theo_remote_outbox_v1');
          const beforePersonal = localStorage.getItem('theo_personal_ledger_v1');

          window.__theoTestWs.setRenderFault('pulse', 'Reset cache guard check');
          document.querySelector('.mobile-bottom-dock [data-tab="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          window.__THEO_INTERCEPT_CACHE_RESET = true;
          window.__theoCacheResetCount = 0;

          const pinOverlay = document.getElementById('pin-overlay');
          if (pinOverlay) pinOverlay.hidden = false;
          document.querySelector('#view-pulse [data-render-boundary="pulse"] [data-reset-theo-cache]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const blockedWhenLocked = window.__theoCacheResetCount === 0 && localStorage.getItem('theo_remote_cache_v3') !== null;

          if (pinOverlay) pinOverlay.hidden = true;
          document.querySelector('#view-pulse [data-render-boundary="pulse"] [data-reset-theo-cache]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const clearedWhenUnlocked = window.__theoCacheResetCount === 1 && localStorage.getItem('theo_remote_cache_v3') === null;
          const preservedOtherKeys =
            localStorage.getItem('theo_remote_prefs_v1') === beforePrefs &&
            localStorage.getItem('theo_remote_outbox_v1') === beforeOutbox &&
            localStorage.getItem('theo_personal_ledger_v1') === beforePersonal;

          window.__THEO_INTERCEPT_CACHE_RESET = false;
          window.__theoTestWs.setRenderFault('pulse', '');
          const resetHtmlRes = await fetch('./reset.html');
          const resetHtmlTxt = await resetHtmlRes.text();
          return {
            blockedWhenLocked,
            clearedWhenUnlocked,
            preservedOtherKeys,
            resetClearsV3: resetHtmlTxt.includes('theo_remote_cache_v3'),
            resetTouchesPrefs: resetHtmlTxt.includes('theo_remote_prefs_v1')
          };
        })()`);
        assert.strictEqual(resetProbe.blockedWhenLocked, true, 'PIN-locked overlay must block Reset Cache action');
        assert.strictEqual(resetProbe.clearedWhenUnlocked, true, 'Unlocked Reset Cache must clear theo_remote_cache_v3');
        assert.strictEqual(resetProbe.preservedOtherKeys, true, 'Reset Cache must preserve pairing prefs, outbox, and personal ledger');
        assert.strictEqual(resetProbe.resetClearsV3 && !resetProbe.resetTouchesPrefs, true, 'reset.html must evict theo_remote_cache_v3 while leaving pairing prefs intact');

        // Poisoned theo_remote_cache_v3 cold-boot safety
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          window.__THEO_INTERCEPT_CACHE_RESET = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
            state: {
              antigravityModelCatalog: { models: [null, 42] },
              rows: [null, { id: 'bad-row', title: { nested: 1 } }],
              approvals: [null]
            }
          }));
          location.reload();
          return true;
        })()`);
        await new Promise((r) => setTimeout(r, 700));
        const bootRecovered = await evalJs(`Boolean(document.getElementById('app-shell') && window.__theoTestWs && typeof window.__theoTestWs.getState === 'function')`);
        assert.strictEqual(bootRecovered, true, 'Cold boot with poisoned theo_remote_cache_v3 must still finish init() without throwing');
        console.log('[PASS] Adversarial #31: Inactive Pulse/Sessions DOM skip, isolated per-view boundaries, safe Reset Cache & poisoned-cache boot safety verified');
      } finally {
        srv.mockStatePayload = null;
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          window.__THEO_INTERCEPT_CACHE_RESET = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          return true;
        })()`).catch(() => {});
      }
    }

    // ---- Adversarial #32: Phase 7 (v97) desktop component polish, extension accents, keyboard focus & installed-window title bar ----
    {
      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
        const now32 = Date.now();
        const lim32 = (label, pct) => ({ label, pct, usedPercent: pct, reset: now32 + 3600000 });
        const state32 = {
          seq: 3200,
          generatedAt: now32,
          device: { id: 'host-v97', name: 'Host97', online: true },
          accountOrder: ['antigravity:a97@example.com', 'antigravity:b97@example.com', 'claude:a97@example.com', 'claude:b97@example.com'],
          providers: {
            antigravity: {
              id: 'antigravity',
              accounts: [
                { id: 'antigravity:a97@example.com', available: true, active: true, nickname: 'A deliberately long account label', account: { email: 'a97@example.com', plan: 'Google AI Ultra' }, usage: { limits: [lim32('Session (5hr)', 12), lim32('Weekly (7 day)', 40), lim32('Claude & GPT (5hr)', 91), lim32('Claude & GPT (7 day)', 14)] } },
                { id: 'antigravity:b97@example.com', available: true, active: false, nickname: 'Team shared seat', account: { email: 'b97@example.com', plan: 'Google AI Ultra' }, usage: { limits: [lim32('Session (5hr)', 5), lim32('Weekly (7 day)', 9)] } }
              ]
            },
            claude: {
              id: 'claude',
              accounts: [
                { id: 'claude:a97@example.com', available: true, active: true, nickname: 'Work', account: { email: 'a97@example.com', plan: 'Claude Max' }, usage: { limits: [lim32('Session (5hr)', 22), lim32('Weekly (7 day)', 41), lim32('Fable limit', 18)] } },
                { id: 'claude:b97@example.com', available: true, active: false, account: { email: 'b97-second-account@example.com', plan: 'Claude Max' }, usage: { limits: [lim32('Session (5hr)', 3)] } }
              ]
            }
          },
          groups: [{ id: 'grp-v97', name: 'V97', color: 'blue', collapsed: false }],
          workspaces: [],
          approvals: [],
          rows: [
            { id: 'sess-32-a', title: 'Session 32 A', provider: 'antigravity', group: 'grp-v97', status: 'working', folder: 'theo', branch: 'main', model: 'Gemini 4 Carbon', at: now32 - 1000 },
            { id: 'sess-32-b', title: 'Session 32 B', provider: 'claude', group: 'grp-v97', status: 'idle', folder: 'theo-hub', branch: 'main', model: 'Claude Opus 5.5', at: now32 - 2000 }
          ]
        };
        srv.mockStatePayload = state32;
        const threads32 = {
          'sess-32-a': {
            id: 'sess-32-a',
            title: 'Session 32 A',
            provider: 'antigravity',
            messages: [
              { role: 'user', text: 'Check the desktop polish', createdAt: new Date(now32 - 5000).toISOString() },
              { role: 'assistant', text: 'Inline code such as `css/theo.css` carries no outline.', createdAt: new Date(now32 - 4000).toISOString() }
            ]
          }
        };
        await evalJs(`((snapJson, threadsJson) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.theme = 'dark';
          prefs.themeUserSet = true;
          prefs.palette = 'graphite';
          prefs.activeTab = 'chat';
          prefs.desktopWorkbenchBootV92 = true;
          prefs.sidebarCollapsed = false;
          prefs.selectedThreadId = 'sess-32-a';
          prefs.openEditorTabs = ['sess-32-a', 'sess-32-b'];
          prefs.collapsedQuotaCards = {};
          prefs.inspectorOpen = false;
          prefs.splitWatchOpen = false;
          prefs.customBridgeUrl = location.origin;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
          try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(state32))}, ${JSON.stringify(JSON.stringify(threads32))})`);
        // Wait for the reloaded page to draw all four account cards (no fixed sleep: the PC may be busy).
        let cards32Ready = false;
        for (let i = 0; i < 80 && !cards32Ready; i++) {
          await new Promise((r) => setTimeout(r, 100));
          cards32Ready = await evalJs(`document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 4 && Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row'))`).catch(() => false);
        }
        assert.strictEqual(cards32Ready, true, 'Phase 7 probe page must draw 4 account cards and the session tree within 8 s');
        await evalJs('window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; true');

        const p32 = await evalJs(`(() => {
          const root = getComputedStyle(document.documentElement);
          const tok = (n) => root.getPropertyValue(n).trim().toUpperCase();
          const rect = (el) => el.getBoundingClientRect();
          const side = document.getElementById('ide-explorer-sidebar');
          const sideRect = rect(side);
          const shown = (el) => el && el.getClientRects().length > 0;
          const summaries = [...document.querySelectorAll('#ide-explorer-sidebar .ide-side-summary')].filter(shown).map((el) => {
            const label = el.querySelector('.ide-side-summary-left > span:not(.ide-chevron):not(.ide-side-count)');
            const right = el.querySelector('.ide-side-summary-right');
            return {
              text: (label?.textContent || '').trim(),
              height: Math.round(rect(el).height),
              labelClipped: label ? label.scrollWidth > label.clientWidth : false,
              labelLines: label ? Math.round(rect(label).height / parseFloat(getComputedStyle(label).lineHeight || '16')) : 0,
              rightEdge: right && shown(right) ? Math.round(rect(right).right) : 0,
              rowOverflow: el.scrollWidth > el.clientWidth
            };
          });
          const cards = [...document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card')].map((card) => {
            const name = card.querySelector('.ide-acct-name');
            const role = card.querySelector('.ide-acct-role');
            const head = card.querySelector('.ide-acct-head');
            return {
              name: (name?.textContent || '').trim(),
              nameClipped: name ? name.scrollWidth > Math.ceil(rect(name).width) : true,
              nameWidth: name ? Math.round(rect(name).width) : 0,
              role: (role?.textContent || '').trim(),
              roleRight: role ? Math.round(rect(role).right) : 0,
              headRight: head ? Math.round(rect(head).right) : 0,
              headOverflow: head ? head.scrollWidth > head.clientWidth : true,
              menuVisible: shown(card.querySelector('[data-acct-ctx-menu]'))
            };
          });
          const strip = document.getElementById('ide-sidebar-filters');
          const chips = [...strip.querySelectorAll('.ide-fchip')].filter(shown).map((c) => ({ text: c.textContent.trim(), left: Math.round(rect(c).left), right: Math.round(rect(c).right) }));
          const sessions = document.querySelector('#ide-explorer-sidebar .ide-side-sessions');
          const footer = document.getElementById('ide-sidebar-footer');
          const ctrlHeights = ['btn-ctx-window', 'btn-toggle-inspector', 'btn-chat-more'].map((id) => Math.round(rect(document.getElementById(id)).height));
          const ctrlRadii = ['btn-ctx-window', 'btn-toggle-inspector', 'btn-chat-more'].map((id) => getComputedStyle(document.getElementById(id)).borderTopLeftRadius);
          const activeTab = document.querySelector('#ide-editor-tabs .ide-editor-tab.active');
          const tabsBar = document.getElementById('ide-editor-tabs-bar');
          const code = document.querySelector('#chat-stream .turn-text code');
          const workingDot = document.querySelector('#ide-sidebar-tree .ide-dot.working');
          const groupPill = document.querySelector('#ide-sidebar-tree .ide-group-pill');
          const titlebar = document.getElementById('wco-titlebar');
          return {
            agy: tok('--agy'), claude: tok('--claude'), emerald: tok('--emerald'), steel: tok('--steel'), plate: tok('--bg-plate'),
            metaTheme: (document.getElementById('meta-theme-color')?.getAttribute('content') || '').toUpperCase(),
            sideWidth: Math.round(sideRect.width),
            sideRight: Math.round(sideRect.right),
            sideOverflowY: getComputedStyle(side).overflowY,
            sideScrollable: side.scrollHeight > side.clientHeight,
            sideScrollX: side.scrollWidth > side.clientWidth,
            summaries, cards, chips,
            stripRight: Math.round(rect(strip).right),
            sessionsHeight: Math.round(rect(sessions).height),
            footerBottom: Math.round(rect(footer).bottom),
            ctrlHeights, ctrlRadii,
            activeTabBottom: activeTab ? Math.round(rect(activeTab).bottom) : -1,
            tabsBarBottom: Math.round(rect(tabsBar).bottom),
            activeTabHasClose: Boolean(activeTab && shown(activeTab.querySelector('.ide-tab-close')) && Number(getComputedStyle(activeTab.querySelector('.ide-tab-close')).opacity) > 0.5),
            codeBorder: code ? getComputedStyle(code).borderTopStyle : 'missing',
            workingDotBg: workingDot ? getComputedStyle(workingDot).backgroundColor : 'missing',
            groupPillBg: groupPill ? getComputedStyle(groupPill).backgroundColor : 'missing',
            groupPillFg: groupPill ? getComputedStyle(groupPill).color : 'missing',
            titlebarDisplay: titlebar ? getComputedStyle(titlebar).display : 'missing',
            titlebarOpensPalette: Boolean(titlebar && titlebar.querySelector('[data-open-cmd-palette]')),
            shellRows: getComputedStyle(document.getElementById('app-shell')).gridTemplateRows,
            p8: (() => {
              const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
              const cast = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c); };
              const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
              const colourOf = (v) => { const s = document.createElement('span'); s.style.color = v; document.body.appendChild(s); const c = getComputedStyle(s).color; s.remove(); return c; };
              const obs = tok('--bg-obsidian'), ink = tok('--bg-ink'), muted = tok('--text-muted'), plate = tok('--bg-plate');
              const sec = document.getElementById('ide-sec-bgtasks');
              const body = document.getElementById('ide-sidebar-bgtasks');
              const wasHidden = sec.hidden, wasOpen = sec.open, prevHtml = body.innerHTML;
              sec.hidden = false; sec.open = true;
              body.innerHTML = Array.from({ length: 8 }, (_, i) => '<div class="ide-bg-row is-running" role="button" tabindex="0"><span class="ide-bg-ico">●</span><span class="ide-bg-copy"><span class="ide-bg-title">Probe task ' + i + '</span><span class="ide-bg-sub">Task · Session 32 A</span></span><span class="ide-bg-right tabular"><span class="ide-bg-age">1m</span></span></div>').join('');
              const row = body.querySelector('.ide-bg-row');
              const rcs = getComputedStyle(row);
              const task = {
                rowHeight: Math.round(rect(row).height),
                borderLeft: rcs.borderLeftWidth,
                borderTop: rcs.borderTopWidth,
                bodyHeight: Math.round(rect(body).height),
                sameLine: Math.abs(rect(row.querySelector('.ide-bg-title')).top - rect(row.querySelector('.ide-bg-sub')).top) <= 3
              };
              body.innerHTML = prevHtml; sec.hidden = wasHidden; sec.open = wasOpen;
              const sub = document.querySelector('#ide-sidebar-accounts .ide-acct-sub');
              const qlbl = document.querySelector('#ide-sidebar-accounts .ide-qlbl');
              const activeMulti = document.querySelector('#ide-sidebar-accounts .ide-acct-card.is-active.is-multi');
              const idleCard = document.querySelector('#ide-sidebar-accounts .ide-acct-card:not(.is-active)');
              const idleRow = document.querySelector('#ide-sidebar-tree .ide-tree-row:not(.active)');
              return {
                obs, plate, ink,
                casts: [cast(obs), cast(plate), cast(ink)],
                order: lum(obs) < lum(plate) && lum(plate) < lum(ink),
                mutedOnInk: ratio(muted, ink),
                subFont: sub ? parseFloat(getComputedStyle(sub).fontSize) : 0,
                qlblFont: qlbl ? parseFloat(getComputedStyle(qlbl).fontSize) : 0,
                qmetaFont: parseFloat(getComputedStyle(document.querySelector('#ide-sidebar-accounts .ide-qmeta')).fontSize),
                planFont: parseFloat(getComputedStyle(document.querySelector('#ide-sidebar-accounts .ide-plan-tag')).fontSize),
                activeBorder: activeMulti ? getComputedStyle(activeMulti).borderTopColor : 'missing',
                idleBorder: idleCard ? getComputedStyle(idleCard).borderTopColor : 'missing',
                idleRowColour: idleRow ? getComputedStyle(idleRow).color : 'missing',
                primaryColour: colourOf('var(--text-primary)'),
                connHeight: Math.round(rect(document.getElementById('rail-conn-btn')).height),
                quickSwitch: (document.getElementById('btn-chat-quick-switch')?.textContent || '').trim(),
                appleKeyboard: /Mac|iPhone|iPad|iPod/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '') || matchMedia('(pointer: coarse)').matches,
                task
              };
            })()
          };
        })()`);

        // (a) Extension accents (theo-hub/resources/hub.css) and a title-bar colour that follows the palette
        const spread32 = (c) => { const v = (String(c).match(/-?\d*\.?\d+/g) || []).slice(0, 3).map(Number); return v.length === 3 ? Math.max(...v) - Math.min(...v) : -1; };
        assert.strictEqual(p32.agy, '#3186FF', 'Graphite --agy must be the extension --progress-agy');
        assert.strictEqual(p32.claude, '#D97757', 'Graphite --claude must be the extension --progress-claude');
        assert.strictEqual(p32.emerald, '#89D185', 'Graphite --emerald must be the extension --status-busy');
        assert.strictEqual(p32.steel, '#3B82F6', 'Graphite --steel must be the extension --status-pending');
        assert.strictEqual(p32.metaTheme, p32.plate, '#meta-theme-color must equal the palette --bg-plate');
        assert.strictEqual(p32.workingDotBg, 'rgb(137, 209, 133)', `A running session dot must be solid extension green (got ${p32.workingDotBg})`);
        assert.strictEqual(spread32(p32.groupPillBg) <= 3 && p32.groupPillBg !== 'rgba(0, 0, 0, 0)', true, `Group count badges must use a calm neutral Graphite fill (got ${p32.groupPillBg})`);
        assert.strictEqual(p32.groupPillFg, p32.p8.primaryColour, `Group count badges must use readable primary ink on the neutral badge (got ${p32.groupPillFg})`);

        // (b) Sidebar headers stay on one line and inside the sidebar
        assert.strictEqual(p32.sideWidth, 300, 'Desktop sidebar must be 300px wide');
        assert.strictEqual(p32.sideScrollX, false, 'Desktop sidebar must not scroll sideways');
        assert.ok(p32.summaries.length >= 2, `Expected the Account and Sessions headers (got ${JSON.stringify(p32.summaries)})`);
        for (const sm of p32.summaries) {
          assert.strictEqual(sm.height, 28, `Sidebar header "${sm.text}" must be one 28px line (got ${sm.height}px)`);
          assert.strictEqual(sm.labelLines, 1, `Sidebar header "${sm.text}" must not wrap`);
          assert.strictEqual(sm.labelClipped, false, `Sidebar header "${sm.text}" must not be cut off`);
          assert.strictEqual(sm.rowOverflow, false, `Sidebar header "${sm.text}" must not overflow its row`);
          assert.ok(sm.rightEdge <= p32.sideRight - 8, `Sidebar header "${sm.text}" actions must end inside the sidebar (${sm.rightEdge} > ${p32.sideRight - 8})`);
        }

        // (c) Account cards: provider names are never cut, a long label gives way instead
        assert.strictEqual(p32.cards.length, 4, `Expected 4 account cards (got ${p32.cards.length})`);
        for (const card of p32.cards) {
          assert.ok(card.name === 'Antigravity' || card.name === 'Claude Code', `Unexpected account card name "${card.name}"`);
          assert.strictEqual(card.nameClipped, false, `Account name "${card.name}" must not be truncated`);
          assert.strictEqual(card.headOverflow, false, `Account card "${card.name}" head must not overflow`);
          assert.ok(card.roleRight <= card.headRight, `Account label "${card.role}" must stay inside its card`);
          assert.strictEqual(card.menuVisible, true, `Account card "${card.name}" must always show its menu button`);
        }
        assert.strictEqual(p32.cards[0].role, 'A deliberately long account label', 'First card must carry the long label');

        // (d) Filter chips all sit inside the sidebar (nothing clipped)
        assert.ok(p32.chips.length >= 6, `Expected 6 filter chips (got ${p32.chips.length})`);
        for (const chip of p32.chips) {
          assert.ok(chip.left >= 0 && chip.right <= p32.stripRight, `Filter chip "${chip.text}" must be fully visible (${chip.left}..${chip.right} of ${p32.stripRight})`);
        }

        // (e) With every account card open at 900px the session list keeps its room and the sidebar scrolls as one column
        assert.ok(p32.sessionsHeight >= 264, `Session list must keep at least 264px (got ${p32.sessionsHeight})`);
        assert.strictEqual(p32.sideOverflowY, 'auto', 'Desktop sidebar must scroll vertically when its sections outgrow the window');
        assert.strictEqual(p32.footerBottom, 900, 'Sidebar footer must stay pinned to the bottom edge');

        // (f) Chat header controls share one height and radius; the active tab reaches the editor and shows its close button
        assert.deepStrictEqual(p32.ctrlHeights, [26, 26, 26], `Header controls must all be 26px tall (got ${p32.ctrlHeights})`);
        assert.deepStrictEqual(p32.ctrlRadii, ['6px', '6px', '6px'], `Header controls must share the 6px radius (got ${p32.ctrlRadii})`);
        assert.strictEqual(p32.activeTabBottom, p32.tabsBarBottom, 'Active tab must reach the bottom of the tab strip');
        assert.strictEqual(p32.activeTabHasClose, true, 'Active tab must show its close button');
        assert.strictEqual(p32.codeBorder, 'none', 'Inline code in the thread must carry no outline on desktop');

        // (g) Keyboard focus draws the one focus ring
        await evalJs(`(() => { document.getElementById('btn-sidebar-brand').focus(); return true; })()`);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, sessionId);
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, sessionId);
        const focus32 = await evalJs(`(() => {
          const el = document.activeElement;
          const cs = getComputedStyle(el);
          const probe = document.createElement('span');
          probe.style.color = 'var(--focus)';
          document.body.appendChild(probe);
          const focusColour = getComputedStyle(probe).color;
          probe.remove();
          return { tag: el.tagName, isButton: el.matches('button'), focusVisible: el.matches(':focus-visible'), style: cs.outlineStyle, width: cs.outlineWidth, colour: cs.outlineColor, focusColour };
        })()`);
        assert.strictEqual(focus32.isButton, true, `Tab from the brand button must land on a button (got ${focus32.tag})`);
        assert.strictEqual(focus32.focusVisible, true, 'A button reached by Tab must match :focus-visible');
        assert.strictEqual(focus32.style, 'solid', 'Keyboard focus must draw a solid ring');
        assert.strictEqual(focus32.width, '1px', 'Keyboard focus ring must be 1px');
        assert.strictEqual(focus32.colour, focus32.focusColour, 'Keyboard focus ring must use --focus');
        await evalJs(`(() => { document.activeElement && document.activeElement.blur(); return true; })()`);

        // (h) Installed-window title bar: hidden in a browser tab, wired to the palette, opted into by the manifest
        assert.strictEqual(p32.titlebarDisplay, 'none', 'The THEO title bar must stay hidden outside the window controls overlay');
        assert.strictEqual(p32.titlebarOpensPalette, true, 'The THEO title bar search must open the command palette');
        assert.ok(!/\s/.test(p32.shellRows.trim()), `App shell must keep a single grid row outside the overlay (got "${p32.shellRows}")`);
        const manifest32 = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'manifest.json'), 'utf8'));
        assert.deepStrictEqual(manifest32.display_override, ['window-controls-overlay', 'standalone'], 'manifest.json must opt into the window controls overlay and fall back to standalone');
        assert.strictEqual(manifest32.display, 'standalone', 'manifest.json display must stay standalone');
        assert.strictEqual(String(manifest32.theme_color).toUpperCase(), '#191A1B', 'manifest.json theme_color must be the graphite --bg-plate');
        const css32 = fs.readFileSync(path.join(REPO_ROOT, 'css', 'theo.css'), 'utf8');
        const wcoAt = css32.indexOf('@media (display-mode: window-controls-overlay)');
        assert.ok(wcoAt > 0, 'css/theo.css must carry the window-controls-overlay rules');
        const wcoCss = css32.slice(wcoAt);
        assert.ok(/app-region:\s*drag/.test(wcoCss) && /app-region:\s*no-drag/.test(wcoCss), 'The title bar must be a drag region with its search button excluded');
        assert.ok(/env\(titlebar-area-height/.test(wcoCss), 'The title bar height must come from env(titlebar-area-height)');

        // (i) Other palettes keep their own selection colour, and the title-bar colour follows each of them
        const pal32 = await evalJs(`(async () => {
          const out = {};
          for (const pal of ['velvet', 'espresso', 'daylight', 'graphite']) {
            document.querySelector('[data-set-palette="' + pal + '"]')?.click();
            await new Promise((r) => setTimeout(r, 60));
            const root = getComputedStyle(document.documentElement);
            out[pal] = {
              applied: document.documentElement.getAttribute('data-palette'),
              agy: root.getPropertyValue('--agy').trim().toUpperCase(),
              emerald: root.getPropertyValue('--emerald').trim().toUpperCase(),
              plate: root.getPropertyValue('--bg-plate').trim().toUpperCase(),
              selection: (() => {
                // Read the settled colour, not a frame of the row's 0.1s background transition
                const row = document.querySelector('#ide-sidebar-tree .ide-tree-row.active');
                if (!row) return 'missing';
                row.style.transition = 'none';
                const colour = getComputedStyle(row).backgroundColor;
                row.style.transition = '';
                return colour;
              })(),
              meta: (document.getElementById('meta-theme-color')?.getAttribute('content') || '').toUpperCase()
            };
          }
          return out;
        })()`);
        for (const pal of Object.keys(pal32)) {
          assert.strictEqual(pal32[pal].applied, pal, `Palette "${pal}" must apply from the picker`);
          assert.ok(/^#[0-9A-F]{6}$/.test(pal32[pal].plate), `${pal}: --bg-plate must be a 6-digit hex (got "${pal32[pal].plate}")`);
          assert.strictEqual(pal32[pal].meta, pal32[pal].plate, `${pal}: #meta-theme-color must equal --bg-plate`);
        }
        assert.strictEqual(pal32.velvet.agy, '#6E95C8', 'Velvet keeps its own calm --agy (the extension accents are graphite only)');
        assert.strictEqual(pal32.velvet.emerald, '#6E9E82', 'Velvet keeps its own calm --emerald');
        assert.strictEqual(pal32.espresso.agy, '#6E95C8', 'Espresso keeps its own calm --agy (no vivid blue in the zero-blue-light palette)');
        assert.strictEqual(pal32.graphite.agy, '#3186FF', 'Graphite returns to the extension --agy after the palette round trip');
        assert.strictEqual(spread32(pal32.graphite.selection), 0, `Graphite selects a session in neutral grey (got ${pal32.graphite.selection})`);
        for (const pal of ['velvet', 'espresso', 'daylight']) {
          assert.ok(spread32(pal32[pal].selection) > 0.1, `${pal} keeps its own blue session selection (got ${pal32[pal].selection})`);
        }

        // (j) The two hard-coded title-bar colour maps (pre-paint script, applyTheme fallback) equal each palette's --bg-plate in the CSS
        const header32 = css32.slice(0, css32.indexOf('/* @scales:start */'));
        const plateOf = (selector) => {
          const at = header32.indexOf(selector + ' {');
          assert.ok(at >= 0, `Token header block "${selector}" not found`);
          const m = header32.slice(at, header32.indexOf('}', at)).match(/--bg-plate:\s*(#[0-9A-Fa-f]{6});/);
          assert.ok(m, `--bg-plate not found in "${selector}"`);
          return m[1].toUpperCase();
        };
        const cssPlates = {
          light: plateOf(':root,\nhtml[data-theme="light"]'),
          graphite: plateOf('html[data-theme="dark"]'),
          velvet: plateOf('html[data-theme="dark"][data-palette="velvet"]'),
          espresso: plateOf('html[data-theme="dark"][data-palette="espresso"]')
        };
        const mapOf = (src, label) => {
          const m = src.match(/'light'\s*\?\s*'(#[0-9A-Fa-f]{6})'\s*:\s*[a-zA-Z.]+\s*===\s*'velvet'\s*\?\s*'(#[0-9A-Fa-f]{6})'\s*:\s*[a-zA-Z.]+\s*===\s*'espresso'\s*\?\s*'(#[0-9A-Fa-f]{6})'\s*:\s*'(#[0-9A-Fa-f]{6})'/);
          assert.ok(m, `${label}: title-bar colour map not found`);
          return { light: m[1].toUpperCase(), velvet: m[2].toUpperCase(), espresso: m[3].toUpperCase(), graphite: m[4].toUpperCase() };
        };
        const indexSrc32 = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
        const appSrc32 = fs.readFileSync(path.join(REPO_ROOT, 'js', 'app.js'), 'utf8');
        assert.deepStrictEqual(mapOf(indexSrc32, 'index.html pre-paint script'), cssPlates, 'index.html pre-paint title-bar colours must equal each palette --bg-plate');
        assert.deepStrictEqual(mapOf(appSrc32, 'js/app.js applyTheme fallback'), cssPlates, 'applyTheme fallback title-bar colours must equal each palette --bg-plate');
        assert.ok(new RegExp(`<meta name="theme-color" content="${cssPlates.graphite}"`, 'i').test(indexSrc32), 'index.html static theme-color must equal the graphite --bg-plate');

        // (k) Collapsing the sidebar hands the whole window to the workbench
        const collapse32 = await evalJs(`(async () => {
          document.getElementById('btn-toggle-sidebar')?.click();
          await new Promise((r) => setTimeout(r, 120));
          const collapsed = document.documentElement.classList.contains('sidebar-collapsed');
          const r = document.querySelector('.main-stage').getBoundingClientRect();
          const out = { collapsed, left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth };
          document.getElementById('btn-expand-sidebar-inline')?.click();
          await new Promise((r2) => setTimeout(r2, 120));
          out.restored = !document.documentElement.classList.contains('sidebar-collapsed');
          return out;
        })()`);
        assert.strictEqual(collapse32.collapsed, true, 'Sidebar must collapse from its toggle');
        assert.strictEqual(collapse32.left, 0, 'Collapsed: workbench must start at the left edge');
        assert.strictEqual(collapse32.right, collapse32.vw, `Collapsed: workbench must reach the right edge (${collapse32.right} of ${collapse32.vw})`);
        assert.strictEqual(collapse32.restored, true, 'Sidebar must expand again');

        // (l) v100 (Phase 8): Graphite is VS Code's neutral dark, and the sidebar gives the session list the room
        const p8 = p32.p8;
        assert.ok(p8.casts.every((c) => c <= 3), `Graphite surfaces must carry no colour cast (channel spread ${p8.casts} for ${p8.obs} ${p8.plate} ${p8.ink})`);
        assert.strictEqual(p8.order, true, `Graphite planes must run reading area < sidebar < cards in lightness (${p8.obs} ${p8.plate} ${p8.ink})`);
        assert.ok(p8.mutedOnInk >= 4.4, `--text-muted must stay readable on a card (contrast ${p8.mutedOnInk.toFixed(2)}, need 4.4)`);
        assert.ok(Math.min(p8.subFont, p8.qlblFont, p8.qmetaFont, p8.planFont) >= 11, `Account detail text must be 11px or larger (email ${p8.subFont}px, quota label ${p8.qlblFont}px, reset and percent ${p8.qmetaFont}px, plan ${p8.planFont}px)`);
        assert.notStrictEqual(p8.activeBorder, p8.idleBorder, 'The account in use must be outlined differently from the others when a provider has several');
        assert.strictEqual(p8.idleRowColour, p8.primaryColour, `Session titles must use the primary text colour (got ${p8.idleRowColour})`);
        assert.ok(p8.connHeight <= 28, `Connection status must be one line (got ${p8.connHeight}px)`);
        // Negative/reversal test for exception-only #rail-conn-btn: hidden while connected (with #rail-fleet-btn still opening #conn-modal),
        // reappears <=28px when offline/unpaired, and hides again on reconnect
        await evalJs(`(() => { window.dispatchEvent(new Event('focus')); return true; })()`);
        let connInitHidden = false;
        for (let i = 0; i < 20 && !connInitHidden; i++) {
          await new Promise((r) => setTimeout(r, 50));
          connInitHidden = await evalJs(`Boolean(document.getElementById('rail-conn-btn')?.hidden)`);
        }
        assert.strictEqual(connInitHidden, true, 'Connected desktop must hide #rail-conn-btn');
        const fleetStillOpensConn = await evalJs(`(async () => {
          document.getElementById('rail-fleet-btn')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const opened = document.getElementById('conn-modal')?.hidden === false;
          document.getElementById('conn-modal-close')?.click();
          await new Promise((r) => setTimeout(r, 30));
          return opened;
        })()`);
        assert.strictEqual(fleetStillOpensConn, true, '#rail-fleet-btn must remain clickable to open #conn-modal when #rail-conn-btn is hidden');

        await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
        await evalJs(`(() => {
          window.dispatchEvent(new Event('offline'));
          document.getElementById('mobile-sync-btn')?.click();
          return true;
        })()`);
        let offConn = { hidden: true, height: 0 };
        for (let i = 0; i < 30 && offConn.hidden; i++) {
          await new Promise((r) => setTimeout(r, 60));
          offConn = await evalJs(`(() => {
            const b = document.getElementById('rail-conn-btn');
            return { hidden: Boolean(b?.hidden), height: b ? Math.round(b.getBoundingClientRect().height) : 0 };
          })()`);
        }
        assert.strictEqual(offConn.hidden, false, 'Offline/disconnected state must reveal exception-only #rail-conn-btn');
        assert.ok(offConn.height > 0 && offConn.height <= 28, `Visible exception #rail-conn-btn must be 1..28px tall (got ${offConn.height}px)`);

        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, sessionId);
        await evalJs(`(() => {
          window.dispatchEvent(new Event('online'));
          window.dispatchEvent(new Event('focus'));
          return true;
        })()`);
        let reConnHidden = false;
        for (let i = 0; i < 30 && !reConnHidden; i++) {
          await new Promise((r) => setTimeout(r, 60));
          reConnHidden = await evalJs(`Boolean(document.getElementById('rail-conn-btn')?.hidden)`);
        }
        assert.strictEqual(reConnHidden, true, 'Reconnecting online must hide #rail-conn-btn again');
        assert.strictEqual(p8.task.rowHeight, 26, `A side task must be one 26px row (got ${p8.task.rowHeight}px)`);
        assert.strictEqual(p8.task.borderLeft, '0px', 'A running side task must carry no side stripe');
        assert.strictEqual(p8.task.borderTop, '0px', 'A side task must not be a bordered card');
        assert.strictEqual(p8.task.sameLine, true, 'A side task title and its session must share one line');
        assert.ok(p8.task.bodyHeight <= 142, `Eight side tasks must scroll inside 142px (got ${p8.task.bodyHeight}px)`);
        assert.ok(p32.sessionsHeight >= 450, `Session list must keep at least half of a 900px window (got ${p32.sessionsHeight})`);
        assert.strictEqual(p8.quickSwitch, p8.appleKeyboard ? '⌘K' : 'Ctrl+K', `The switch-session hint must name this keyboard's key (got "${p8.quickSwitch}")`);

        // (m) A sidebar section the viewer collapses is remembered, and forgotten again once reopened
        const sec32 = await evalJs(`(async () => {
          const read = () => (JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').sideSectionsClosed || {})['ide-sec-accounts'];
          const el = document.getElementById('ide-sec-accounts');
          el.open = false;
          await new Promise((r) => setTimeout(r, 120));
          const closed = read();
          el.open = true;
          await new Promise((r) => setTimeout(r, 120));
          return { closed, reopened: read() };
        })()`);
        assert.strictEqual(sec32.closed, true, 'Collapsing Account & Usage must be saved in the prefs');
        assert.strictEqual(sec32.reopened, undefined, 'Reopening Account & Usage must clear the saved state');

        // (n) A collapsed section comes back collapsed after a reload; a malformed or hostile stored value is ignored
        const reload32 = async (seedJson) => {
          await evalJs(`((seed) => {
            const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
            if (seed === '__delete__') delete prefs.sideSectionsClosed;
            else prefs.sideSectionsClosed = JSON.parse(seed);
            localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
            window.__p8OldPage = true;
            location.reload();
            return true;
          })(${JSON.stringify(seedJson)})`).catch(() => {});
          let ready = false;
          for (let i = 0; i < 80 && !ready; i++) {
            await new Promise((r) => setTimeout(r, 100));
            // !window.__p8OldPage: only the reloaded page counts, never the one that asked for the reload
            ready = await evalJs(`!window.__p8OldPage && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 4 && Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row'))`).catch(() => false);
          }
          assert.strictEqual(ready, true, `Page must redraw after a reload with sideSectionsClosed = ${seedJson}`);
          return evalJs(`(() => {
            const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
            return {
              accounts: document.getElementById('ide-sec-accounts').open,
              tasks: document.getElementById('ide-sec-bgtasks').open,
              questions: document.getElementById('ide-sec-questions').open,
              palette: prefs.palette,
              selected: prefs.selectedThreadId
            };
          })()`);
        };
        const kept32 = await reload32('{"ide-sec-accounts":true}');
        assert.deepStrictEqual([kept32.accounts, kept32.tasks, kept32.questions], [false, true, true], `A saved collapse must restore Account & Usage closed and leave the others open (got ${JSON.stringify(kept32)})`);
        for (const seed of ['"x"', '[true]', 'null', '{"ide-sec-accounts":"true"}', '{"__proto__":{"ide-sec-accounts":true}}', '{"ide-sec-questions":true}']) {
          const got = await reload32(seed);
          assert.deepStrictEqual([got.accounts, got.tasks, got.questions], [true, true, true], `sideSectionsClosed = ${seed} must leave every section open (got ${JSON.stringify(got)})`);
          assert.strictEqual(got.palette, 'graphite', `sideSectionsClosed = ${seed} must not disturb the palette pref`);
          assert.strictEqual(got.selected, 'sess-32-a', `sideSectionsClosed = ${seed} must not disturb the selected session`);
        }
        await reload32('__delete__');
        await evalJs('window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; true');
        console.log('[PASS] Adversarial #32: Phase 7 (v97) one-line sidebar headers, untruncated account names, unclipped filter chips, session-list floor, 26px header controls, extension accents, keyboard focus ring & installed-window title bar, and Phase 8 (v100) neutral Graphite, readable account text, one-line side tasks & session-list room verified');
      } finally {
        srv.mockStatePayload = null;
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          delete prefs.sideSectionsClosed;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          return true;
        })()`).catch(() => {});
      }
    }

    // Adversarial #33: v101 Full VS Code Extension Parity (1.3px SVGs, 1-row filters + Hide Desktop in SESSIONS header,
    // default-collapsed idle multi-accounts + 1-click expand, stacked reorder arrows, provider bar, search clear, 6 labeled footer icons, md-h2>md-h3>md-h4)
    {
      try {
        const now33 = Date.now();
        const mkLimits33 = (p) => [{ label: 'Gemini 4 Carbon', usedPercent: p, pct: p, reset: now33 + 3600000, known: true }];
        const p33Payload = {
          generatedAt: now33,
          device: { id: 'host-33', name: 'Workstation', role: 'primary' },
          devices: [{ id: 'host-33', name: 'Workstation', online: true, lastSeenAt: now33 }],
          providers: {
            antigravity: {
              active: true,
              usage: { limits: mkLimits33(15) },
              account: { available: true, email: 'p33-a@example.com', plan: 'Google AI Ultra' },
              accounts: [
                { id: 'antigravity:p33-a@example.com', provider: 'antigravity', active: true, nickname: 'Main', account: { available: true, email: 'p33-a@example.com', plan: 'Google AI Ultra' }, usage: { limits: mkLimits33(15) } },
                { id: 'antigravity:p33-b@example.com', provider: 'antigravity', active: false, nickname: 'Second', account: { available: true, email: 'p33-b@example.com', plan: 'Google AI Pro' }, usage: { limits: mkLimits33(50) } }
              ]
            },
            claude: {
              active: true,
              usage: { limits: mkLimits33(20) },
              account: { available: true, email: 'p33-c@example.com', plan: 'Claude Max' },
              accounts: [
                { id: 'claude:p33-c@example.com', provider: 'claude', active: true, nickname: 'ClaudeMain', account: { available: true, email: 'p33-c@example.com', plan: 'Claude Max' }, usage: { limits: mkLimits33(20) } }
              ]
            }
          },
          rows: [
            { id: 's33-agy', provider: 'antigravity', title: 'Agy Running Parity', status: 'working', open: true, at: now33 - 1000, model: 'Gemini 4 Argon' },
            { id: 's33-claude', provider: 'claude', title: 'Claude Unread Thread', status: 'idle', unread: true, at: now33 - 2000, model: 'Claude Opus 4.7' },
            { id: 's33-closed', provider: 'antigravity', title: 'Closed Read Thread', status: 'idle', unread: false, open: false, at: now33 - 50000 },
            { id: 's33-desk', provider: 'claude', title: 'Desktop Session 33', status: 'idle', claudeDesktop: true, origin: 'claude_desktop', at: now33 - 60000 }
          ],
          groups: [{ id: 'grp-33', name: 'Team', collapsed: false }]
        };
        srv.mockStatePayload = p33Payload;
        const threads33 = {
          's33-agy': {
            id: 's33-agy',
            title: 'Agy Running Parity',
            provider: 'antigravity',
            messages: [
              { role: 'user', text: 'Render headings', createdAt: new Date(now33 - 5000).toISOString() },
              { role: 'assistant', text: '## Top\n\n### Mid\n\n#### Small', createdAt: new Date(now33 - 2000).toISOString() }
            ]
          }
        };
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`((snapJson, threadsJson, originUrl) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.theme = 'dark';
          prefs.themeUserSet = true;
          prefs.palette = 'graphite';
          prefs.activeTab = 'chat';
          prefs.desktopWorkbenchBootV92 = true;
          prefs.collapsedQuotaCards = {};
          prefs.sidebarFilter = 'all';
          prefs.sidebarProvider = 'all';
          prefs.selectedThreadId = 's33-agy';
          prefs.customBridgeUrl = originUrl;
          prefs.openEditorTabs = ['s33-agy'];
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
          try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
          window.__p9OldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(p33Payload))}, ${JSON.stringify(JSON.stringify(threads33))}, ${JSON.stringify(baseUrl)})`);
        let cards33Ready = false;
        for (let i = 0; i < 80 && !cards33Ready; i++) {
          await new Promise((r) => setTimeout(r, 100));
          cards33Ready = await evalJs(`!window.__p9OldPage && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 3 && Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row')) && Boolean(document.querySelector('#chat-stream .md-h2'))`).catch(() => false);
        }
        assert.strictEqual(cards33Ready, true, 'Adversarial #33 reload must draw 3 account cards, session tree, and markdown headings');

        const r33 = await evalJs(`(async () => {
          const idleCard = document.querySelector('#ide-sidebar-accounts .ide-acct-card:not(.is-active)');
          const idleCollapsedInit = Boolean(idleCard && idleCard.classList.contains('collapsed'));
          const idleBtn = idleCard?.querySelector('[data-quota-collapse]');
          idleBtn?.click();
          await new Promise((r) => setTimeout(r, 40));
          const idleAfter1Click = document.querySelector('#ide-sidebar-accounts .ide-acct-card:not(.is-active)')?.classList.contains('collapsed');

          const chips = [...document.querySelectorAll('#ide-sidebar-filters .ide-fchip')].filter((c) => getComputedStyle(c).display !== 'none');
          const chipTops = chips.map((c) => Math.round(c.getBoundingClientRect().top));
          const oneRowFilters = chipTops.length === 6 && Math.max(...chipTops) - Math.min(...chipTops) <= 2;
          const hideDeskBtn = document.querySelector('.ide-side-sessions > .ide-side-summary #ide-hide-desktop-chip');
          const hideDeskInHeader = Boolean(hideDeskBtn && !hideDeskBtn.hidden && getComputedStyle(hideDeskBtn).display !== 'none');
          const hideDeskIdleBg = hideDeskBtn ? getComputedStyle(hideDeskBtn).backgroundColor : '';
          hideDeskBtn?.click();
          await new Promise((r) => setTimeout(r, 40));
          const deskHiddenOnToggle = !document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s33-desk"]');
          const hideDeskActiveBg = hideDeskBtn ? getComputedStyle(hideDeskBtn).backgroundColor : '';
          const hideDeskHasActive = Boolean(hideDeskBtn && hideDeskBtn.classList.contains('active'));
          hideDeskBtn?.click();
          await new Promise((r) => setTimeout(r, 40));
          const deskRestoredOnReversal = Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s33-desk"]'));

          const footLabels = [...document.querySelectorAll('#ide-sidebar-footer .ide-foot-lbl')].map((l) => ({
            text: l.textContent.trim(),
            shown: getComputedStyle(l).display !== 'none'
          }));

          const unreadDot = document.querySelector('#ide-sidebar-tree .ide-dot.unread');
          const closedDot = document.querySelector('#ide-sidebar-tree .ide-dot.closed');
          const unreadDotShown = Boolean(unreadDot && getComputedStyle(unreadDot).display !== 'none');
          const closedDotHidden = Boolean(closedDot && getComputedStyle(closedDot).display === 'none');

          document.querySelector('#ide-provider-bar [data-side-prov="claude"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const claudeRows = [...document.querySelectorAll('#ide-sidebar-tree .ide-tree-row')].map((n) => n.dataset.sessionProv);
          document.querySelector('#ide-provider-bar [data-side-prov="all"]')?.click();
          await new Promise((r) => setTimeout(r, 40));

          const searchInp = document.getElementById('ide-sidebar-search');
          searchInp.value = 'Claude';
          searchInp.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 40));
          const hasQueryClass = searchInp.closest('.ide-search-wrap')?.classList.contains('has-query');
          document.getElementById('ide-sidebar-search-clear')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const clearedVal = searchInp.value;

          const stream = document.getElementById('chat-stream');
          const mdSizes = ['.md-h2', '.md-h3', '.md-h4'].map((s) => parseFloat(getComputedStyle(stream.querySelector(s)).fontSize));

          return { idleCollapsedInit, idleAfter1Click, oneRowFilters, hideDeskInHeader, hideDeskHasActive, hideDeskIdleBg, hideDeskActiveBg, deskHiddenOnToggle, deskRestoredOnReversal, footLabels, unreadDotShown, closedDotHidden, claudeRows, hasQueryClass, clearedVal, mdSizes };
        })()`);

        assert.strictEqual(r33.idleCollapsedInit, true, 'Idle multi-account card must default to collapsed on fresh prefs');
        assert.strictEqual(r33.idleAfter1Click, false, 'One click on default-collapsed idle card must expand it immediately');
        assert.strictEqual(r33.oneRowFilters, true, 'All 6 filter chips must stay on a single row');
        assert.strictEqual(r33.hideDeskInHeader, true, '#ide-hide-desktop-chip must be visible inside SESSIONS header');
        assert.strictEqual(r33.hideDeskHasActive, true, 'Clicking #ide-hide-desktop-chip must set .active class');
        assert.notStrictEqual(r33.hideDeskActiveBg, r33.hideDeskIdleBg, 'Active #ide-hide-desktop-chip must render distinct active background');
        assert.strictEqual(r33.deskHiddenOnToggle, true, 'Clicking #ide-hide-desktop-chip must hide Desktop sessions');
        assert.strictEqual(r33.deskRestoredOnReversal, true, 'Clicking #ide-hide-desktop-chip again must restore Desktop sessions');
        assert.deepStrictEqual(r33.footLabels.map((f) => f.text), ['Vault', 'Repos', 'Fleet', 'Alerts', 'Search', 'Theme']);
        assert.ok(r33.footLabels.every((f) => f.shown), 'All 6 sidebar footer labels must be visible on desktop');
        assert.strictEqual(r33.unreadDotShown, true, 'Unread session dot must render on unread sessions');
        assert.strictEqual(r33.closedDotHidden, true, 'Closed read idle session dot must stay hidden');
        assert.ok(r33.claudeRows.length >= 1 && r33.claudeRows.every((p) => p === 'claude'), 'Provider bar Claude tab must filter tree rows');
        assert.strictEqual(r33.hasQueryClass, true, 'Typing search must toggle .has-query');
        assert.strictEqual(r33.clearedVal, '', 'Clicking search clear button must empty search box');
        assert.ok(r33.mdSizes[0] > r33.mdSizes[1] && r33.mdSizes[1] > r33.mdSizes[2], `Heading sizes must descend h2 > h3 > h4 (got ${JSON.stringify(r33.mdSizes)})`);

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const mobFootHidden = await evalJs(`[...document.querySelectorAll('#ide-sidebar-footer .ide-foot-lbl')].every((l) => getComputedStyle(l).display === 'none')`);
        assert.strictEqual(mobFootHidden, true, 'Footer text labels must stay hidden below 1025px');
        console.log('[PASS] Adversarial #33: v101 Full VS Code Extension Parity (1-row filters, default idle collapse + 1-click expand, provider bar, search clear, 6 labeled footer icons, unread/closed dots, h2>h3>h4) verified');
      } finally {
        srv.mockStatePayload = null;
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          prefs.collapsedQuotaCards = {};
          prefs.sidebarFilter = 'all';
          prefs.sidebarProvider = 'all';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          return true;
        })()`).catch(() => {});
      }
    }

    // Adversarial #34: v103 Live bg-task reconciliation (stale cache + offline host + missing r.bgTask),
    // <task-notification> cards, stale unread auto-clear, footer badge containment, 1-row filter counts,
    // composer git strip + inline Claude mode pill + contextual route pill
    {
      const now34 = Date.now();
      const mkLim34 = (p) => [
        { label: 'Session (5hr)', pct: p, reset: now34 + 3600000, known: true },
        { label: 'Weekly (7 day)', pct: Math.min(99, p + 10), reset: now34 + 86400000, known: true }
      ];
      const p34Payload = {
        generatedAt: now34,
        claudePermissionMode: { defaultMode: 'bypassPermissions', rev: 1, updatedAt: now34 - 5000 },
        device: { id: 'host-34', name: 'Workstation', role: 'primary' },
        devices: [
          { id: 'host-34', name: 'Workstation', online: true, lastSeenAt: now34 },
          { id: 'dev-off-34', name: 'OfflineLaptop', online: false, lastSeenAt: now34 - 7200000 }
        ],
        providers: {
          antigravity: {
            active: true,
            usage: { limits: mkLim34(18) },
            account: { available: true, email: 'agy34@example.com', plan: 'Google AI Ultra' },
            accounts: [
              { id: 'antigravity:agy34@example.com', provider: 'antigravity', active: true, account: { available: true, email: 'agy34@example.com', plan: 'Google AI Ultra' }, usage: { limits: mkLim34(18) } }
            ]
          },
          claude: {
            active: true,
            usage: { limits: mkLim34(32) },
            account: { available: true, email: 'cl34@example.com', plan: 'Claude Ultra (10x)' },
            accounts: [
              { id: 'claude:cl34@example.com', provider: 'claude', active: true, account: { available: true, email: 'cl34@example.com', plan: 'Claude Ultra (10x)' }, usage: { limits: mkLim34(32) } }
            ]
          }
        },
        workspaces: [
          {
            id: 'theo-hub',
            name: 'theo-hub',
            path: 'C:\\Users\\hbdei\\bhfirms\\theo-hub',
            branch: 'main',
            dirtyCount: 13,
            insertions: 1053,
            deletions: 398,
            modifiedFiles: [{ status: 'M', path: 'remote.js', added: 1053, removed: 398 }]
          }
        ],
        rows: [
          {
            id: 's34-claude',
            provider: 'claude',
            title: 'Claude Task Notification Check',
            status: 'waiting',
            open: true,
            unread: false,
            at: now34 - 500,
            folder: 'theo-hub',
            branch: 'main',
            model: 'Claude Opus 4.7',
            deviceId: 'host-34'
          },
          {
            id: 's34-live',
            provider: 'antigravity',
            title: 'Live Agent Missing bgTask Prop',
            status: 'working',
            open: true,
            unread: false,
            at: now34 - 60000,
            folder: 'theo',
            model: 'Gemini 4 Argon',
            deviceId: 'host-34',
            bgRunningCount: 1,
            bgTasks: [
              { id: 't34-live', kind: 'subagent', state: 'running', summary: 'Live Parity Runner', startedAt: now34 - 15000 },
              { id: 't34-done', kind: 'task', state: 'completed', summary: 'Finished Task On Host', startedAt: now34 - 60000, completedAt: now34 - 5000 }
            ]
          },
          {
            id: 's34-unread',
            provider: 'antigravity',
            title: 'Unread Session 34',
            status: 'idle',
            unread: true,
            open: false,
            at: now34 - 2000,
            deviceId: 'host-34'
          },
          {
            id: 's34-z34',
            provider: 'antigravity',
            title: 'Fetched Earlier Now Settled Zero',
            status: 'idle',
            unread: false,
            open: false,
            at: now34 - 180000,
            deviceId: 'host-34',
            bgRunningCount: 0,
            bgTasks: [{ id: 'tz-1', kind: 'task', state: 'completed', summary: 'Settled Now', startedAt: now34 - 180000, completedAt: now34 - 1000 }]
          },
          {
            id: 's34-off',
            provider: 'antigravity',
            title: 'Offline Host Stale Running',
            status: 'working',
            unread: false,
            open: false,
            at: now34 - 3000,
            deviceId: 'dev-off-34',
            bgRunningCount: 1,
            bgTasks: [{ id: 't34-off', kind: 'task', state: 'running', summary: 'Offline Dead Runner', startedAt: now34 - 90000 }]
          }
        ],
        groups: []
      };

      const threads34 = {
        's34-claude': {
          id: 's34-claude',
          title: 'Claude Task Notification Check',
          provider: 'claude',
          folder: 'theo-hub',
          backgroundTasks: [
            { id: 't34-hist-sub', kind: 'subagent', state: 'completed', summary: 'Historical completed subagent', startedAt: now34 - 120000, completedAt: now34 - 90000 }
          ],
          messages: [
            {
              id: 'u34-clean',
              role: 'user',
              createdAt: new Date(now34 - 40000).toISOString(),
              text: '<system-reminder>Secret harness instruction</system-reminder>Real user prompt here'
            },
            {
              id: 'u34-tn-xml',
              role: 'user',
              createdAt: new Date(now34 - 20000).toISOString(),
              text: '<task-notification><task-id>af05934b</task-id><task-id>__orphan_summary__shell</task-id><output-file>C:\\Users\\hbdei\\AppData\\Local\\Temp\\secret34.output</output-file><status>stopped</status><summary>Background agent "Red-team" didn\'t finish</summary><note>Transcript saved cleanly.</note></task-notification>'
            },
            {
              id: 'u34-tn-struct',
              role: 'user',
              kind: 'task-notification',
              createdAt: new Date(now34 - 15000).toISOString(),
              text: '',
              taskNotifications: [
                { taskIds: ['bs6bxsued'], status: 'completed', summary: 'Build finished cleanly', note: '' }
              ]
            },
            {
              id: 'a34-1',
              role: 'assistant',
              createdAt: new Date(now34 - 10000).toISOString(),
              text: 'All set.'
            }
          ]
        },
        's34-live': {
          id: 's34-live',
          title: 'Live Agent Missing bgTask Prop',
          provider: 'antigravity',
          updatedAtMs: now34 - 120000,
          _fetchedAt: now34 - 5000,
          backgroundTasks: [
            { id: 't34-done', kind: 'task', state: 'running', summary: 'Stale Cached Finished Task', startedAt: now34 - 60000 },
            ...Array.from({ length: 10 }, (_, idx) => ({
              id: `t34-stale-${idx}`,
              kind: 'task',
              state: 'running',
              summary: `Stale Old Task ${idx}`,
              startedAt: now34 - 70000 - idx * 1000
            }))
          ],
          messages: [
            { id: 'u34-l1', role: 'user', text: 'Run task' },
            { id: 'a34-l1', role: 'assistant', text: 'Working...' }
          ]
        },
        's34-unread': {
          id: 's34-unread',
          title: 'Unread Session 34',
          provider: 'antigravity',
          messages: [
            { id: 'u34-q1', role: 'user', text: 'Ask me where to deploy' },
            {
              id: 'a34-q1',
              role: 'assistant',
              text: 'Choose target',
              questions: [
                {
                  question: 'Deploy target?',
                  header: 'Target',
                  options: [
                    { label: 'Staging', description: 'Pre-prod' },
                    { label: 'Production', description: 'Live' }
                  ],
                  multiSelect: false,
                  answered: false
                }
              ]
            },
            {
              id: 'u34-qtn',
              role: 'user',
              createdAt: new Date(now34 - 100).toISOString(),
              text: '<task-notification><task-id>bgq1</task-id><status>completed</status><summary>Preflight check passed</summary></task-notification>'
            }
          ]
        },
        's34-z34': {
          id: 's34-z34',
          title: 'Fetched Earlier Now Settled Zero',
          provider: 'antigravity',
          updatedAtMs: now34 - 180000,
          _fetchedAt: now34 - 60000,
          backgroundTasks: [
            { id: 'tz-1', kind: 'task', state: 'running', summary: 'Stale Running Zero Case', startedAt: now34 - 180000 },
            { id: 'tz-2', kind: 'task', state: 'running', summary: 'Evicted Zero Case', startedAt: now34 - 180000 }
          ],
          messages: [{ id: 'uz-1', role: 'user', text: 'Check zero' }]
        }
      };

      const staleNotifs34 = [
        { id: 'theo-unread-s34-live', tag: 'theo-unread-s34-live', threadId: 's34-live', title: 'Stale Read', checked: false, ts: now34 - 100000 },
        { id: 'done-s34-live', tag: 'theo-done-s34-live', threadId: 's34-live', title: 'Task Complete', checked: false, ts: now34 - 1000 },
        { id: 'theo-unread-ghost', tag: 'theo-unread-ghost', threadId: 's34-ghost-deleted', title: 'Deleted', checked: false, ts: now34 - 200000 },
        { id: 'theo-unread-s34-unread', tag: 'theo-unread-s34-unread', threadId: 's34-unread', title: 'Live Unread', checked: false, ts: now34 - 2000 }
      ];

      try {
        srv.mockStatePayload = p34Payload;
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`((snapJson, threadsJson, notifsJson, originUrl) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.theme = 'dark';
          prefs.themeUserSet = true;
          prefs.palette = 'graphite';
          prefs.activeTab = 'chat';
          prefs.desktopWorkbenchBootV92 = true;
          prefs.collapsedQuotaCards = {};
          prefs.sidebarFilter = 'all';
          prefs.sidebarProvider = 'all';
          prefs.pinnedBgSessionId = '';
          prefs.selectedThreadId = 's34-claude';
          prefs.customBridgeUrl = originUrl;
          prefs.openEditorTabs = ['s34-claude', 's34-live'];
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
          try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
          localStorage.setItem('theo_remote_notifications_v1', notifsJson);
          localStorage.removeItem('theo_remote_checked_notifs_v1');
          window.__p34OldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(p34Payload))}, ${JSON.stringify(JSON.stringify(threads34))}, ${JSON.stringify(JSON.stringify(staleNotifs34))}, ${JSON.stringify(baseUrl)})`);

        let ready34 = false;
        for (let i = 0; i < 80 && !ready34; i++) {
          await new Promise((r) => setTimeout(r, 100));
          ready34 = await evalJs(`!window.__p34OldPage && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-accounts .ide-acct-card').length === 2 && Boolean(document.querySelector('#chat-stream .vs-task-notif-card'))`).catch(() => false);
        }
        assert.strictEqual(ready34, true, 'Adversarial #34 reload must render account cards and .vs-task-notif-card');

        const r34 = await evalJs(`(async () => {
          const rect = (el) => el.getBoundingClientRect();
          const bgHead = (document.getElementById('ide-bgtasks-heading')?.textContent || '').trim();
          const bgCnt = (document.getElementById('ide-bgtasks-count')?.textContent || '').trim();
          const bgStopLbl = (document.getElementById('ide-bgtasks-stop-all')?.textContent || '').trim();
          const bgRowTitles = [...document.querySelectorAll('#ide-sidebar-bgtasks .ide-bg-title')].map((el) => el.textContent.trim());
          const liveRowBgPill = (document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s34-live"] .ide-row-pill.bg-pill')?.textContent || '').trim();
          const liveTabBgPill = (document.querySelector('#ide-editor-tabs .ide-editor-tab[data-editor-tab-id="s34-live"] .ide-row-pill.bg-pill')?.textContent || '').trim();

          const stream = document.getElementById('chat-stream');
          const streamTxt = stream?.textContent || '';
          const tnCards = [...stream.querySelectorAll('.vs-task-notif-card')];
          const firstDetails = stream.querySelector('details.vs-task-notif-card');
          firstDetails?.querySelector('summary')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const detailsExpanded = Boolean(firstDetails && firstDetails.open);
          const userBubbleTxt = [...stream.querySelectorAll('.turn-bubble.user .turn-text')].map((b) => b.textContent.trim()).join(' | ');

          const footer = document.getElementById('ide-sidebar-footer');
          const railBadge = document.getElementById('rail-push-badge');
          const railDot = document.getElementById('rail-push-dot');
          const badgeTxt = (railBadge?.textContent || '').trim();
          const storedNotifs34 = JSON.parse(localStorage.getItem('theo_remote_notifications_v1') || '[]');
          const staleLiveNotifChecked = Boolean(storedNotifs34.find((n) => n && n.id === 'theo-unread-s34-live')?.checked);
          const doneNotifKeptUnchecked = storedNotifs34.find((n) => n && n.id === 'done-s34-live')?.checked === false;
          const staleGhostNotifChecked = Boolean(storedNotifs34.find((n) => n && n.id === 'theo-unread-ghost')?.checked);
          const badgeRect = railBadge ? rect(railBadge) : null;
          const footerRect = footer ? rect(footer) : null;
          const badgeInsideFooter = Boolean(badgeRect && footerRect && badgeRect.top >= footerRect.top - 1);
          const railDotDisplay = railDot ? getComputedStyle(railDot).display : 'missing';

          const chips = [...document.querySelectorAll('#ide-sidebar-filters .ide-fchip')];
          const chipRects = chips.map((c) => ({ txt: c.textContent.trim(), top: Math.round(rect(c).top), right: Math.round(rect(c).right) }));
          const strip = document.getElementById('ide-sidebar-filters');
          const stripScrollX = Boolean(strip && strip.scrollWidth > strip.clientWidth + 1);
          const runningChipCnt = (strip.querySelector('[data-side-filter="working"] .ide-fchip-cnt')?.textContent || '').trim();
          const inputChipCnt = (strip.querySelector('[data-side-filter="needs_input"] .ide-fchip-cnt')?.textContent || '').trim();
          const unreadChipCnt = (strip.querySelector('[data-side-filter="unread"] .ide-fchip-cnt')?.textContent || '').trim();

          const routeLbl = (document.getElementById('composer-route-pill-label')?.textContent || '').trim();
          const gitStrip = document.getElementById('composer-git-strip');
          const gitStripShown = Boolean(gitStrip && !gitStrip.hidden && getComputedStyle(gitStrip).display !== 'none');
          const gitStripTxt = (gitStrip?.textContent || '').trim();
          gitStrip?.querySelector('[data-open-git-review]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const inspPane = document.getElementById('ide-inspector-pane');
          const inspOpenGit = Boolean(inspPane && !inspPane.hidden && document.querySelector('#ide-inspector-pane .ide-insp-tab.active')?.dataset.inspTab === 'git');

          const modeBtn = document.getElementById('composer-claude-mode-btn');
          const claudeModeShown = Boolean(modeBtn && !modeBtn.hidden && getComputedStyle(modeBtn).display !== 'none');
          const claudeModeBefore = (modeBtn?.textContent || '').trim();
          modeBtn?.click();
          await new Promise((r) => setTimeout(r, 60));
          const claudeModeAfter = (document.getElementById('composer-claude-mode-btn')?.textContent || '').trim();

          document.querySelector('#ide-editor-tabs [data-editor-tab-id="s34-live"]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const agyModeHidden = Boolean(document.getElementById('composer-claude-mode-btn')?.hidden);
          const agyRouteLbl = (document.getElementById('composer-route-pill-label')?.textContent || '').trim();

          const overflowBtn = document.getElementById('btn-editor-tabs-overflow');
          const overflowVisible = Boolean(overflowBtn && !overflowBtn.hidden);
          overflowBtn?.click();
          await new Promise((r) => setTimeout(r, 40));
          const ctxMenuOpen = document.getElementById('ide-context-menu')?.hidden === false;
          const ctxTabRows = document.querySelectorAll('#ide-context-menu .ctx-menu-tab-row').length;
          document.body.click();
          await new Promise((r) => setTimeout(r, 40));

          const tabsScrollEl = document.getElementById('ide-editor-tabs');
          let wheelScrolled = false;
          if (tabsScrollEl) {
            const prevMaxW = [...tabsScrollEl.querySelectorAll('.ide-editor-tab')].map((t) => t.style.minWidth);
            tabsScrollEl.querySelectorAll('.ide-editor-tab').forEach((t) => { t.style.minWidth = '600px'; });
            tabsScrollEl.scrollLeft = 0;
            tabsScrollEl.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, deltaX: 0, bubbles: true, cancelable: true }));
            wheelScrolled = tabsScrollEl.scrollLeft > 0;
            tabsScrollEl.querySelectorAll('.ide-editor-tab').forEach((t, idx) => { t.style.minWidth = prevMaxW[idx] || ''; });
          }

          strip.querySelector('[data-side-filter="working"]').innerHTML = '<span>Running</span><span class="ide-fchip-cnt tabular">99</span>';
          strip.querySelector('[data-side-filter="needs_input"]').innerHTML = '<span>Input</span><span class="ide-fchip-cnt tabular">99</span>';
          strip.querySelector('[data-side-filter="unread"]').innerHTML = '<span>Unread</span><span class="ide-fchip-cnt tabular">99</span>';
          const chipTops99 = [...strip.querySelectorAll('.ide-fchip')].map((c) => Math.round(rect(c).top));
          const fit99OneRow = Math.max(...chipTops99) - Math.min(...chipTops99) <= 2 && strip.scrollWidth <= strip.clientWidth;

          // Opening the single unread session with fresh checkedSet must clear badge to hidden (even while host row still says unread:true)
          localStorage.removeItem('theo_remote_checked_notifs_v1');
          localStorage.setItem('theo_remote_notifications_v1', '[]');
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s34-unread"]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const activeUnreadBadgeHidden = Boolean(document.getElementById('rail-push-badge')?.hidden);
          const qAfterTnInteractive = Boolean(document.querySelector('#chat-stream .vs-question-card:not(.is-answered)'));
          const sendBtn34 = document.getElementById('composer-send-btn');
          const unreadDot34 = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s34-unread"] .ide-dot');
          const rawTnNotRunning = Boolean(
            sendBtn34 &&
              !sendBtn34.classList.contains('is-stop') &&
              unreadDot34 &&
              !unreadDot34.classList.contains('working')
          );
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s34-live"]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const sameTurnSuppressed = Boolean(document.getElementById('rail-push-badge')?.hidden);
          const z34HasBgPill = Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s34-z34"] .ide-row-pill.bg-pill'));

          return {
            bgHead, bgCnt, bgStopLbl, bgRowTitles, liveRowBgPill, liveTabBgPill,
            tnCount: tnCards.length, detailsExpanded, streamTxt, userBubbleTxt,
            docTitle: document.title, badgeTxt, staleLiveNotifChecked, doneNotifKeptUnchecked, staleGhostNotifChecked, badgeInsideFooter, railDotDisplay,
            chipRects, stripScrollX, runningChipCnt, inputChipCnt, unreadChipCnt,
            routeLbl, gitStripShown, gitStripTxt, inspOpenGit,
            claudeModeShown, claudeModeBefore, claudeModeAfter, agyModeHidden, agyRouteLbl,
            overflowVisible, ctxMenuOpen, ctxTabRows, wheelScrolled, fit99OneRow,
            activeUnreadBadgeHidden,
            qAfterTnInteractive,
            rawTnNotRunning,
            sameTurnSuppressed,
            z34HasBgPill
          };
        })()`);

        assert.strictEqual(r34.bgHead, 'BACKGROUND TASKS', 'Sidebar task heading must match VS Code BACKGROUND TASKS');
        assert.strictEqual(r34.bgCnt, '1 live', `Must count only the 1 real live online task, ignoring stale cache + offline host + historical subagents (got "${r34.bgCnt}")`);
        assert.strictEqual(r34.bgStopLbl, 'Stop all', 'Header stop action must read Stop all');
        assert.deepStrictEqual(r34.bgRowTitles, ['Live Parity Runner'], `Must exclude stale cache, completed tasks, offline host, and historical subagents (got ${JSON.stringify(r34.bgRowTitles)})`);
        assert.strictEqual(r34.liveRowBgPill, '1', 'Session row must render .bg-pill even when r.bgTask is omitted');
        assert.strictEqual(r34.liveTabBgPill, '1', 'Editor tab must render .bg-pill even when r.bgTask is omitted');
        assert.strictEqual(r34.tnCount, 2, 'Both raw and structured <task-notification> blocks must render .vs-task-notif-card');
        assert.strictEqual(r34.detailsExpanded, true, 'Clicking expandable task notification card must open its details');
        assert.ok(!r34.streamTxt.includes('<task-notification>') && !r34.streamTxt.includes('__orphan_summary__') && !r34.streamTxt.includes('secret34.output') && !r34.streamTxt.includes('Secret harness instruction'), 'Raw internal XML and temp output-file paths must never appear in chat stream');
        assert.strictEqual(r34.userBubbleTxt, 'Real user prompt here', 'Only clean human user prompt must appear in .turn-bubble.user');
        assert.ok(!r34.docTitle.includes('—'), `document.title must never contain an em-dash (got "${r34.docTitle}")`);
        assert.strictEqual(r34.badgeTxt, '2', `Stale read/deleted session notifications must auto-clear while theo-done-s34-live + s34-unread stay active (got "${r34.badgeTxt}")`);
        assert.strictEqual(r34.doneNotifKeptUnchecked, true, 'theo-done-s34-live must remain unchecked even when s34-live host row has unread:false');
        assert.strictEqual(r34.staleLiveNotifChecked, true, 'Stale theo-unread-s34-live must be marked checked in theo_remote_notifications_v1');
        assert.strictEqual(r34.staleGhostNotifChecked, true, 'Deleted-session theo-unread-ghost must be marked checked in theo_remote_notifications_v1');
        assert.strictEqual(r34.activeUnreadBadgeHidden, true, 'Active viewed unread session must not trigger phantom badge count in liveExtra');
        assert.strictEqual(r34.qAfterTnInteractive, true, 'Trailing raw <task-notification> (without kind) after unanswered AskUserQuestion must leave question card interactive');
        assert.strictEqual(r34.rawTnNotRunning, true, 'Trailing recent raw <task-notification> must not trigger Stop button or working status');
        assert.strictEqual(r34.sameTurnSuppressed, true, 'Switching away from s34-unread without a new turn must keep badge suppressed for same turn');
        assert.strictEqual(r34.badgeInsideFooter, true, '#rail-push-badge must stay strictly inside #ide-sidebar-footer');
        assert.strictEqual(r34.railDotDisplay, 'none', '#rail-push-dot must hide when #rail-push-badge is shown');
        const tops34 = r34.chipRects.map((c) => c.top);
        assert.ok(tops34.length === 6 && Math.max(...tops34) - Math.min(...tops34) <= 2, `Filter chips with live counts must remain on 1 row: ${JSON.stringify(r34.chipRects)}`);
        assert.strictEqual(r34.stripScrollX, false, 'Filter strip with live counts must not overflow horizontally');
        assert.strictEqual(r34.runningChipCnt, '1', 'Running chip must display live online count');
        assert.strictEqual(r34.inputChipCnt, '1', 'Input chip must display live waiting count');
        assert.strictEqual(r34.unreadChipCnt, '1', 'Unread chip must display live unread count');
        assert.strictEqual(r34.routeLbl, 'theo-hub', 'Route pill label must display active session folder');
        assert.strictEqual(r34.gitStripShown, true, 'Dirty workspace must display #composer-git-strip above composer');
        assert.ok(r34.gitStripTxt.includes('13 files changed') && r34.gitStripTxt.includes('+1053') && r34.gitStripTxt.includes('-398'), `Git strip must show dirty count + diff stats (got "${r34.gitStripTxt}")`);
        assert.strictEqual(r34.inspOpenGit, true, 'Clicking git strip must open Split Inspector on git tab');
        assert.strictEqual(r34.claudeModeShown, true, 'Claude session must reveal inline #composer-claude-mode-btn');
        assert.strictEqual(r34.claudeModeBefore, 'Bypass', 'Claude mode pill must show current mode');
        assert.strictEqual(r34.claudeModeAfter, 'Auto', 'Clicking Claude mode pill must cycle mode');
        assert.strictEqual(r34.agyModeHidden, true, 'Switching to Antigravity session must hide #composer-claude-mode-btn');
        assert.strictEqual(r34.agyRouteLbl, 'theo', 'Switching to Antigravity session must update route pill label to theo');
        assert.strictEqual(r34.overflowVisible, true, '#btn-editor-tabs-overflow must be visible with multiple open tabs');
        assert.strictEqual(r34.ctxMenuOpen, true, 'Clicking #btn-editor-tabs-overflow must open #ide-context-menu');
        assert.strictEqual(r34.ctxTabRows, 2, 'Tab overflow menu must list all 2 open editor tabs');
        assert.strictEqual(r34.wheelScrolled, true, 'Vertical wheel over overflowing editor tabs must scroll horizontally');
        assert.strictEqual(r34.fit99OneRow, true, 'Filter strip with 99/99/99 counters must stay on 1 single row without horizontal overflow');
        assert.strictEqual(r34.z34HasBgPill, false, 'Live row with bgRunningCount:0 must override stale running detail even when _fetchedAt > row.at + 2000');

        // Also test a live /api/state poll where 14 tasks are running on host (8-item slice vs 10 stale cached tasks) + re-unread on s34-unread
        const burstPayload34 = {
          ...p34Payload,
          generatedAt: Date.now() + 5000,
          rows: p34Payload.rows.map((r) => {
            if (r.id === 's34-live') {
              return {
                ...r,
                bgRunningCount: 14,
                bgTasks: Array.from({ length: 8 }, (_, idx) => ({
                  id: `t34-b-${idx}`,
                  kind: 'task',
                  state: 'running',
                  summary: `Capped Live Task ${idx + 1}`,
                  startedAt: now34 - idx * 100
                }))
              };
            }
            if (r.id === 's34-unread') {
              return {
                ...r,
                unread: true,
                stepCount: 9,
                at: now34 + 9000,
                lastAssistantText: 'New follow-up reply ready'
              };
            }
            return r;
          })
        };
        srv.mockStatePayload = burstPayload34;
        await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; window.dispatchEvent(new Event('focus')); return true; })()`);
        let burstRes34 = null;
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 80));
          const probe = await evalJs(`(() => ({
            bgCnt: (document.getElementById('ide-bgtasks-count')?.textContent || '').trim(),
            rowPill: (document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s34-live"] .ide-row-pill.bg-pill')?.textContent || '').trim(),
            tabPill: (document.querySelector('#ide-editor-tabs [data-editor-tab-id="s34-live"] .ide-row-pill.bg-pill')?.textContent || '').trim(),
            bgListText: document.getElementById('ide-sidebar-bgtasks')?.textContent || '',
            badgeHidden: Boolean(document.getElementById('rail-push-badge')?.hidden),
            badgeTxt: (document.getElementById('rail-push-badge')?.textContent || '').trim()
          }))()`).catch(() => null);
          if (probe && probe.bgCnt === '14 live' && !probe.badgeHidden) {
            burstRes34 = probe;
            break;
          }
          burstRes34 = probe;
        }
        assert.strictEqual(burstRes34?.bgCnt, '14 live', `Capped 8-item bgTasks slice must preserve bgRunningCount: 14 without stale overflow (got ${JSON.stringify(burstRes34)})`);
        assert.strictEqual(burstRes34?.rowPill, '14', 'Row bg-pill must show 14 when bgRunningCount is 14');
        assert.strictEqual(burstRes34?.tabPill, '14', 'Tab bg-pill must show 14 when bgRunningCount is 14');
        assert.ok(!(burstRes34?.bgListText || '').includes('Stale Old Task 9'), 'Oldest stale cached running tasks beyond 14 must be evicted');
        assert.strictEqual(burstRes34?.badgeHidden, false, 'Previously viewed s34-unread receiving a new turn must unhide #rail-push-badge');
        assert.strictEqual(burstRes34?.badgeTxt, '1', 'Previously viewed s34-unread receiving a new turn must report badge count 1');

        // Verify Pulse running pill & Chat BG popover title reflect 14 running + markAllNotificationsChecked allows next turn to re-raise badge
        const postBurstChecks = await evalJs(`(async () => {
          document.querySelector('#ide-editor-tabs [data-pin-bg-session="s34-live"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const popTitleTxt = (document.getElementById('bg-popover-title')?.textContent || '').trim();
          document.getElementById('btn-close-bgtasks')?.click();
          await new Promise((r) => setTimeout(r, 30));
          document.querySelector('[data-tab="pulse"]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const pulseBgPill = (document.getElementById('pulse-bgtasks-count-pill')?.textContent || '').trim();
          document.querySelector('[data-tab="chat"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          document.getElementById('rail-push-btn')?.click();
          await new Promise((r) => setTimeout(r, 40));
          document.querySelector('#notif-modal [data-notif-act="check-all"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const afterCheckAllHidden = Boolean(document.getElementById('rail-push-badge')?.hidden);
          document.getElementById('notif-modal-close')?.click();
          await new Promise((r) => setTimeout(r, 30));
          return { popTitleTxt, pulseBgPill, afterCheckAllHidden };
        })()`);
        assert.ok(postBurstChecks.popTitleTxt.includes('14 running') && postBurstChecks.popTitleTxt.includes('19 total'), `Chat BG popover title must report 14 running · 19 total (got "${postBurstChecks.popTitleTxt}")`);
        assert.strictEqual(postBurstChecks.pulseBgPill, '14 Running', `Pulse running pill must include capped slice tasks (got "${postBurstChecks.pulseBgPill}")`);
        assert.strictEqual(postBurstChecks.afterCheckAllHidden, true, 'Mark All Checked must clear #rail-push-badge');

        const burstPayload34_2 = {
          ...burstPayload34,
          generatedAt: Date.now() + 15000,
          rows: burstPayload34.rows.map((r) =>
            r.id === 's34-unread'
              ? { ...r, unread: true, stepCount: 10, at: now34 + 15000, lastAssistantText: 'Follow-up after check-all' }
              : r
          )
        };
        srv.mockStatePayload = burstPayload34_2;
        await evalJs(`(() => { window.dispatchEvent(new Event('focus')); return true; })()`);
        let reRaised34 = null;
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 80));
          const probe = await evalJs(`(() => ({
            badgeHidden: Boolean(document.getElementById('rail-push-badge')?.hidden),
            badgeTxt: (document.getElementById('rail-push-badge')?.textContent || '').trim()
          }))()`).catch(() => null);
          if (probe && !probe.badgeHidden) {
            reRaised34 = probe;
            break;
          }
          reRaised34 = probe;
        }
        assert.strictEqual(reRaised34?.badgeHidden, false, 'New turn after Mark All Checked must re-raise #rail-push-badge');
        assert.strictEqual(reRaised34?.badgeTxt, '1', 'New turn after Mark All Checked must show badge count 1');
        console.log('[PASS] Adversarial #34: v103 Live Bg-Task Count/Badges, <task-notification> Cards, Unread Reconciliation, Footer Badge, 99/99/99 Filter Fit, Overflow Tabs, Git Strip & Inline Claude Mode verified');
      } finally {
        srv.mockStatePayload = null;
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          prefs.collapsedQuotaCards = {};
          prefs.sidebarFilter = 'all';
          prefs.sidebarProvider = 'all';
          prefs.inspectorOpen = false;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.removeItem('theo_remote_notifications_v1');
          localStorage.removeItem('theo_remote_checked_notifs_v1');
          return true;
        })()`).catch(() => {});
      }
    }

    // Adversarial #35: v105 ISABI release line in the sidebar (user 2026-11-29: "see which sessions are in the queue
    // of the batch and what position they are in"). The host sends appState.releaseQueue; the section lists the batch
    // being released, then the waiting changes numbered #1.. with a cut after the next batch's size, then LEFT / STALE.
    // A holder named after its session opens that session; labels are escaped; the section remembers being closed.
    {
      const now35 = Date.now();
      const rq35 = {
        v: 1,
        lock: { holder: 'THEO hbdei (auto-hide-zero-cols)', label: 'auto-hide-zero-cols', pc: 'Theo', version: '19.6.486', acquiredAt: now35 - 900000, expiresAt: now35 + 1800000, deployed: 0 },
        releasing: [
          { id: 'r35-a', holder: 'THEO hbdei (auto-hide-zero-cols)', label: 'auto-hide-zero-cols', summary: 'Hide zero columns', branch: 'wt/auto-hide-zero-cols', queuedAt: now35 - 9000000, seenAt: now35 - 60000 },
          { id: 'r35-b', holder: 'THEO hbdei (voucher-gates)', label: 'voucher-gates', summary: 'Voucher gates', branch: 'wt/ins-voucher-topup', queuedAt: now35 - 8000000, seenAt: now35 - 60000 }
        ],
        waiting: Array.from({ length: 8 }, (_, i) => ({
          id: `w35-${i + 1}`,
          pos: i + 1,
          holder: i === 0 ? 'claude-fb85cc06-att-card-tools' : `agy-0000000${i} (change-${i + 1})`,
          label: i === 0 ? 'att-card-tools' : i === 1 ? '<img src=x onerror="window.__XSS35=1">' : `change-${i + 1}`,
          summary: i === 1 ? '<svg onload="window.__XSS35=2">' : `Change number ${i + 1} with a long summary that must not widen the sidebar at all`,
          branch: `wt/change-${i + 1}`,
          queuedAt: now35 - (i + 1) * 600000,
          seenAt: now35 - 60000,
          session: i === 0 ? { provider: 'claude', idPrefix: 'fb85cc06' } : { provider: 'antigravity', idPrefix: `0000000${i}` }
        })),
        waitingTotal: 8,
        nextBatchSize: 6,
        stale: [{ id: 's35-1', holder: 'agy-11111111 (quiet)', label: 'quiet', summary: 'Quiet session', branch: 'wt/quiet', queuedAt: now35 - 36000000, seenAt: now35 - 12000000 }],
        leftOut: [{ id: 'l35-1', holder: 'agy-9940735c (shift-policy)', label: 'shift-policy', summary: 'Effective-dated cutover', branch: 'wt/shift-policy', queuedAt: now35 - 20000000, seenAt: now35 - 14000000, why: 'does not merge cleanly with main', leftOutAt: now35 - 13000000 }],
        changedAt: now35 - 30000
      };
      const p35Payload = {
        generatedAt: now35,
        device: { id: 'host-35', name: 'Workstation', role: 'host' },
        devices: [{ id: 'host-35', name: 'Workstation', online: true, lastSeenAt: now35 }],
        providers: {},
        rows: [
          { id: 'fb85cc06-aaaa-bbbb-cccc-dddddddddddd', provider: 'claude', title: 'Att Card Tools Session', status: 'idle', open: false, unread: false, at: now35 - 5000, deviceId: 'host-35' },
          { id: 's35-other', provider: 'antigravity', title: 'Unrelated Session', status: 'idle', open: false, unread: false, at: now35 - 9000, deviceId: 'host-35' }
        ],
        releaseQueue: rq35
      };
      try {
        srv.mockStatePayload = p35Payload;
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
        const seed35 = async () => {
          await evalJs(`((snapJson, originUrl) => {
            const snap = JSON.parse(snapJson);
            const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
            prefs.theme = 'dark';
            prefs.themeUserSet = true;
            prefs.activeTab = 'chat';
            prefs.desktopWorkbenchBootV92 = true;
            prefs.sidebarFilter = 'all';
            prefs.sidebarProvider = 'all';
            prefs.selectedThreadId = 's35-other';
            prefs.customBridgeUrl = originUrl;
            localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
            localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
            window.__p35OldPage = true;
            location.reload();
            return true;
          })(${JSON.stringify(JSON.stringify(p35Payload))}, ${JSON.stringify(baseUrl)})`);
          let ok = false;
          for (let i = 0; i < 80 && !ok; i++) {
            await new Promise((r) => setTimeout(r, 100));
            ok = await evalJs(`!window.__p35OldPage && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-release .ide-rl-row').length >= 12`).catch(() => false);
          }
          return ok;
        };
        assert.strictEqual(await seed35(), true, 'Adversarial #35 reload must render the release line rows');

        const r35 = await evalJs(`(() => {
          const sec = document.getElementById('ide-sec-release');
          const rows = Array.from(document.querySelectorAll('#ide-sidebar-release .ide-rl-row'));
          const badges = rows.map((r) => {
            const pos = r.querySelector('.ide-rl-pos');
            return (pos?.getAttribute('aria-label') || pos?.textContent || '').trim();
          });
          const glyphBadges = rows.filter((r) => r.querySelector('.ide-rl-pos.is-glyph svg.ui-icon')).length;
          const body = document.getElementById('ide-sidebar-release');
          const cutIdx = Array.from(body.children).findIndex((el) => el.classList.contains('ide-rl-cut'));
          const sixth = Array.from(body.children).findIndex((el) => (el.querySelector?.('.ide-rl-pos')?.textContent || '').trim() === '#6');
          const linked = rows.filter((r) => r.hasAttribute('data-ide-open-session')).map((r) => r.getAttribute('data-ide-open-session'));
          const overflow = rows.filter((r) => r.scrollWidth > r.clientWidth + 1 || r.getBoundingClientRect().right > sec.getBoundingClientRect().right + 1).length;
          return {
            hidden: sec.hidden,
            open: sec.open,
            count: (document.getElementById('ide-release-count')?.textContent || '').trim(),
            badges,
            glyphBadges,
            cutAfterSixth: cutIdx === sixth + 1,
            linked,
            xss: window.__XSS35 || 0,
            rawImg: body.querySelectorAll('img, svg[onload]').length,
            captions: Array.from(body.querySelectorAll('.ide-rl-caption')).map((c) => c.textContent.replace(/\\s+/g, ' ').trim()),
            lockCaptionParts: Array.from(body.querySelector('.ide-rl-caption[data-micro-tip]')?.children || []).map((s) => s.textContent.trim()),
            lockTip: body.querySelector('.ide-rl-caption[data-micro-tip]')?.getAttribute('data-micro-tip') || '',
            lockCaptionClipped: Array.from(body.querySelector('.ide-rl-caption[data-micro-tip]')?.children || []).some((s) => s.scrollWidth > s.clientWidth + 1),
            nextCls: rows.filter((r) => r.classList.contains('is-next')).length,
            overflow,
            rowH: Math.round(rows[2].getBoundingClientRect().height)
          };
        })()`);
        assert.strictEqual(r35.hidden, false, '#ide-sec-release must show when a line exists');
        assert.strictEqual(r35.count, '2 releasing · 8 waiting', 'count pill names releasing and waiting');
        assert.deepStrictEqual(r35.badges, ['Releasing', 'Releasing', '#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8', 'Left out', 'Stale'], 'release line order: batch, waiting by position, left out, stale');
        assert.strictEqual(r35.glyphBadges, 4, 'v110: rows off the waiting list carry their stage glyph, waiting rows their place');
        assert.strictEqual(r35.cutAfterSixth, true, 'a cut line must follow the last change the next batch takes');
        assert.strictEqual(r35.nextCls, 6, 'exactly nextBatchSize rows are marked next');
        assert.deepStrictEqual(r35.linked, ['fb85cc06-aaaa-bbbb-cccc-dddddddddddd'], 'only a holder whose session id prefix matches a row is linked');
        assert.strictEqual(r35.xss, 0, 'release labels and summaries must be escaped');
        assert.strictEqual(r35.rawImg, 0, 'no markup from a label may reach the DOM');
        // v113 (user 2026-12-01: "releasing v19.6.500 and the duration is enough"): the lock line is version + how long,
        // nothing else; the holder moved to the hover tip and neither part may be cut off.
        assert.strictEqual(r35.lockCaptionParts.length, 2, 'lock caption is two parts: what and how long');
        assert.strictEqual(r35.lockCaptionParts[0], 'Releasing v19.6.486', 'lock caption names the version only');
        assert.ok(/^\d+\s?[smhd]/.test(r35.lockCaptionParts[1]), `lock caption ends with how long the lock has been held (got "${r35.lockCaptionParts[1]}")`);
        assert.ok(!r35.captions.some((c) => /auto-hide-zero-cols/.test(c)), 'no caption names the lock holder');
        assert.ok(/auto-hide-zero-cols/.test(r35.lockTip) && /on Theo/.test(r35.lockTip), 'the lock holder and its PC stay in the hover tip');
        assert.strictEqual(r35.lockCaptionClipped, false, 'neither part of the lock caption is cut off');
        assert.ok(r35.captions.some((c) => /next batch takes up to 6/.test(c)), 'waiting caption names the batch size');
        assert.strictEqual(r35.overflow, 0, 'no release row may overflow the sidebar');
        assert.ok(r35.rowH > 0 && r35.rowH <= 40, `release rows stay one compact line (got ${r35.rowH}px)`);

        // v106 (user 2026-11-29: "show on the sidebar next to the name of the thread"): the session row itself carries
        // its place in line; a session with no change in line carries no pill.
        const p35Row = await evalJs(`(() => {
          const row = document.querySelector('.ide-tree-row[data-ide-open-session="fb85cc06-aaaa-bbbb-cccc-dddddddddddd"]');
          const other = document.querySelector('.ide-tree-row[data-ide-open-session="s35-other"]');
          const pill = row?.querySelector('.rel-pill');
          const title = row?.querySelector('.ide-tree-title');
          return {
            text: (pill?.textContent || '').trim(),
            next: Boolean(pill?.classList.contains('is-next')),
            tip: pill?.getAttribute('data-micro-tip') || '',
            afterTitle: Boolean(pill && title && (title.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING)),
            otherPills: other ? other.querySelectorAll('.rel-pill').length : -1,
            rowOverflow: row ? Number(row.scrollWidth > row.clientWidth + 1) : -1
          };
        })()`);
        assert.strictEqual(p35Row.text, '#1', 'the session row shows its place in line beside its name');
        assert.strictEqual(p35Row.next, true, 'a place inside the next batch is marked next');
        assert.ok(/1 of 8 waiting/.test(p35Row.tip) && /next batch/.test(p35Row.tip), `row pill tip names the place (got ${p35Row.tip})`);
        assert.strictEqual(p35Row.afterTitle, true, 'the pill sits after the session name');
        assert.strictEqual(p35Row.otherPills, 0, 'a session with nothing in line has no release pill');
        assert.strictEqual(p35Row.rowOverflow, 0, 'the pill must not overflow the session row');

        // Clicking a linked row opens that session.
        const opened35 = await evalJs(`(async () => {
          document.querySelector('#ide-sidebar-release .ide-rl-row[data-ide-open-session]').click();
          await new Promise((r) => setTimeout(r, 150));
          return JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId;
        })()`);
        assert.strictEqual(opened35, 'fb85cc06-aaaa-bbbb-cccc-dddddddddddd', 'a linked release row must open its session');

        // Closing the section is remembered across a reload.
        await evalJs(`(() => { document.getElementById('ide-sec-release').open = false; return true; })()`);
        await new Promise((r) => setTimeout(r, 120));
        const savedClosed = await evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').sideSectionsClosed?.['ide-sec-release'] === true`);
        assert.strictEqual(savedClosed, true, 'closing the release line must be saved');
        assert.strictEqual(await seed35(), true, 'Adversarial #35 second reload must render');
        const stillClosed = await evalJs(`document.getElementById('ide-sec-release').open === false`);
        assert.strictEqual(stillClosed, true, 'the release line must stay closed after a reload');
        await evalJs(`(() => { document.getElementById('ide-sec-release').open = true; return true; })()`);

        // Solo idle release (lock: null, 1 waiting): caption reads "Ready · starting solo release", never "next batch takes up to 3".
        const solo35Payload = {
          ...p35Payload,
          releaseQueue: {
            v: 1,
            lock: null,
            releasing: [],
            waiting: [{
              id: '20261130T011108Z-solo0001',
              holder: 'agy-77c48b72 (solo-change)',
              label: 'solo-change',
              summary: 'Solo change ready to ship',
              branch: 'wt/solo-change',
              queuedAt: now35 - 60000,
              session: { provider: 'antigravity', idPrefix: '77c48b72' },
              pos: 1
            }],
            waitingTotal: 1,
            nextBatchSize: 3,
            stale: [],
            leftOut: [],
            shipped: []
          }
        };
        srv.mockStatePayload = solo35Payload;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p35SoloOld = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(solo35Payload))})`);
        let soloOk = false;
        for (let i = 0; i < 60 && !soloOk; i++) {
          await new Promise((r) => setTimeout(r, 100));
          soloOk = await evalJs(`!window.__p35SoloOld && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-release .ide-rl-row').length === 1`).catch(() => false);
        }
        assert.strictEqual(soloOk, true, 'Adversarial #35 solo idle state must render 1 release row');
        const soloCaps = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-release .ide-rl-caption')).map((c) => c.textContent.replace(/\\s+/g, ' ').trim())`);
        assert.ok(soloCaps.some((c) => /Ready · starting solo release/.test(c)), `solo idle caption must read "Ready · starting solo release" (got ${JSON.stringify(soloCaps)})`);
        assert.ok(!soloCaps.some((c) => /next batch takes up to/.test(c)), 'solo idle caption must not claim next batch takes up to 3');

        // driverBlocked XSS + caption rendering when lock is free and host driver is paused.
        const blocked35Payload = {
          ...solo35Payload,
          releaseQueue: {
            ...solo35Payload.releaseQueue,
            driverBlocked: '<img src=x onerror="window.__XSS35=3">'
          }
        };
        srv.mockStatePayload = blocked35Payload;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p35BlockedOld = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(blocked35Payload))})`);
        let blkOk = false;
        for (let i = 0; i < 60 && !blkOk; i++) {
          await new Promise((r) => setTimeout(r, 100));
          blkOk = await evalJs(`!window.__p35BlockedOld && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-release .ide-rl-row').length === 1`).catch(() => false);
        }
        assert.strictEqual(blkOk, true, 'Adversarial #35 driverBlocked state must render');
        const blkInfo = await evalJs(`(() => {
          const body = document.getElementById('ide-sidebar-release');
          return {
            captions: Array.from(body.querySelectorAll('.ide-rl-caption')).map((c) => c.textContent.replace(/\\s+/g, ' ').trim()),
            xss: window.__XSS35 || 0,
            rawImg: body.querySelectorAll('img, svg[onload]').length
          };
        })()`);
        assert.ok(
          blkInfo.captions.some((c) => c.includes('Ready · host driver paused (<img src=x')),
          `driverBlocked caption must render escaped reason (got ${JSON.stringify(blkInfo.captions)})`
        );
        assert.strictEqual(blkInfo.xss, 0, 'driverBlocked must not execute XSS');
        assert.strictEqual(blkInfo.rawImg, 0, 'driverBlocked must not inject HTML elements');

        // v109: passive wakeState badges + 1-tap Retry across Desktop sidebar, Pulse #pulse-release-line-card (mobile), and Sessions cards
        const v109Payload = {
          ...p35Payload,
          rows: [
            ...(p35Payload.rows || []),
            { id: '77c48b72-aaaa-bbbb-cccc-dddddddddddd', provider: 'antigravity', title: 'Policy Check Session', status: 'idle', open: false, unread: false, at: now35 - 3000, deviceId: 'host-35' },
            { id: 'fb85cc06-9999-bbbb-cccc-dddddddddddd', provider: 'antigravity', title: 'Releasing Session', status: 'idle', open: false, unread: false, at: now35 - 3100, deviceId: 'host-35' },
            { id: 'c51115ed-aaaa-bbbb-cccc-dddddddddddd', provider: 'claude', title: 'Waiting Session', status: 'idle', open: false, unread: false, at: now35 - 3200, deviceId: 'host-35' },
            { id: 'ab0bdebb-aaaa-bbbb-cccc-dddddddddddd', provider: 'claude', title: 'Left Out Session', status: 'idle', open: false, unread: false, at: now35 - 3300, deviceId: 'host-35' },
            { id: '0000aaaa-aaaa-bbbb-cccc-dddddddddddd', provider: 'antigravity', title: 'Shipped Session', status: 'idle', open: true, unread: false, at: now35 - 3400, deviceId: 'host-35' },
            { id: '0000bbbb-aaaa-bbbb-cccc-dddddddddddd', provider: 'antigravity', title: 'Closed Shipped Session', status: 'idle', open: false, unread: false, at: now35 - 3500, deviceId: 'host-35' }
          ],
          releaseQueue: {
            v: 1,
            lock: { holder: 'agy-fb85cc06 (rel-now)', label: 'rel-now', pc: 'HB-Office', version: '19.6.500', acquiredAt: now35 - 60000, deployed: 0 },
            releasing: [{ id: 'r-now', holder: 'agy-fb85cc06 (rel-now)', label: 'rel-now', summary: 'Shipping batch', branch: 'wt/rel-now', session: { provider: 'antigravity', idPrefix: 'fb85cc06' } }],
            waiting: [{ id: 'w-1', holder: 'claude-c51115ed (next-item)', label: 'next-item', summary: 'Queued next', branch: 'wt/next-item', queuedAt: now35 - 40000, session: { provider: 'claude', idPrefix: 'c51115ed' }, pos: 1 }],
            waitingTotal: 1,
            nextBatchSize: 3,
            stale: [],
            leftOut: [
              { id: 'lo-pol', holder: 'agy-77c48b72 (pol-check)', label: 'pol-check', summary: 'Needs owner rule on CoA class 7 <img src=x onerror="window.__XSS109=1">', branch: 'wt/pol-check', leftOutAt: now35 - 90000, why: 'needs a design decision', wakeState: 'paused_policy', wakeDeviceId: 'dev-a', session: { provider: 'antigravity', idPrefix: '77c48b72' } },
              { id: 'lo-unconf', holder: 'claude-3535left (unconf)', label: 'unconf', summary: 'Gate failed on VAT check', branch: 'wt/unconf', leftOutAt: now35 - 70000, why: 'verify_mfg.mjs failed', wakeState: 'wake_unconfirmed', wakeDeviceId: 'dev-a', session: { provider: 'claude', idPrefix: '3535left' } },
              { id: 'lo-plain', holder: 'claude-ab0bdebb (plain-left)', label: 'plain-left', summary: 'Dropped from the batch', branch: 'wt/plain-left', leftOutAt: now35 - 50000, why: 'main:desktop failed', session: { provider: 'claude', idPrefix: 'ab0bdebb' } }
            ],
            // v110: a shipped change marks its session Live; one older than a later left-out entry stays history.
            shipped: [
              { id: 'sh-1', label: 'shipped-one', summary: 'Went live', version: '19.6.499', shippedAt: now35 - 30000, speed: 'running', session: { provider: 'antigravity', idPrefix: '0000aaaa' } },
              { id: 'sh-2', label: 'shipped-closed', summary: 'Went live earlier', version: '19.6.498', shippedAt: now35 - 40000, speed: 'waiting', session: { provider: 'antigravity', idPrefix: '0000bbbb' } },
              { id: 'sh-old', label: 'shipped-before-left', summary: 'Earlier ship', version: '19.6.480', shippedAt: now35 - 900000, session: { provider: 'claude', idPrefix: 'ab0bdebb' } }
            ]
          }
        };
        srv.mockStatePayload = v109Payload;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p35v109Old = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v109Payload))})`);
        let v109Ok = false;
        for (let i = 0; i < 60 && !v109Ok; i++) {
          await new Promise((r) => setTimeout(r, 100));
          v109Ok = await evalJs(`!window.__p35v109Old && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-release .ide-rl-wake-pill').length === 2`).catch(() => false);
        }
        assert.strictEqual(v109Ok, true, 'Adversarial #35 v109 wakeState pills must render in #ide-sidebar-release');

        // Read before the Retry click below: Retry optimistically clears the wake state of the entry it retries.
        // v110 (user 2026-11-30: "live sessions and releasing and left out and #s ... have similar icons and somewhat
        // similar colors"): every stage has its own glyph and its own hue, and a shipped change reads Live.
        const v110Pills = await evalJs(`(() => {
          const pick = (id) => {
            const pill = document.querySelector('.ide-tree-row[data-ide-open-session="' + id + '"] .rel-pill');
            if (!pill) return null;
            const svg = pill.querySelector('svg.ui-icon');
            const cs = getComputedStyle(pill);
            return {
              text: pill.textContent.trim(),
              cls: pill.className,
              glyph: svg ? svg.innerHTML : '',
              color: cs.color,
              iconW: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
              tip: pill.getAttribute('data-micro-tip') || ''
            };
          };
          const row = document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"]');
          return {
            releasing: pick('fb85cc06-9999-bbbb-cccc-dddddddddddd'),
            waiting: pick('c51115ed-aaaa-bbbb-cccc-dddddddddddd'),
            live: pick('0000aaaa-aaaa-bbbb-cccc-dddddddddddd'),
            left: pick('ab0bdebb-aaaa-bbbb-cccc-dddddddddddd'),
            paused: pick('77c48b72-aaaa-bbbb-cccc-dddddddddddd'),
            sectionGlyphs: Array.from(document.querySelectorAll('#ide-sidebar-release .ide-rl-pos.is-glyph')).map((el) => el.getAttribute('aria-label')),
            pausedRowAmber: Boolean(document.querySelector('#ide-sidebar-release .ide-rl-row.is-left.is-amber .ide-rl-pos.is-glyph')),
            rowOverflow: row ? Number(row.scrollWidth > row.clientWidth + 1) : -1
          };
        })()`);
        const stages110 = ['releasing', 'waiting', 'live', 'left', 'paused'];
        for (const k of stages110) assert.ok(v110Pills[k], `v110: the ${k} session row carries a release pill`);
        assert.deepStrictEqual(
          stages110.map((k) => v110Pills[k].text),
          ['Releasing', '#1', 'Live', 'Left out', 'Needs decision'],
          'v110: each stage is named on its session row'
        );
        assert.ok(/is-live/.test(v110Pills.live.cls) && /Live in v19\.6\.499/.test(v110Pills.live.tip), `v110: Live pill names its version (got ${v110Pills.live.tip})`);
        assert.ok(/is-left/.test(v110Pills.left.cls), 'v110: a left-out entry newer than an older ship keeps the session Left out');
        assert.strictEqual(new Set(stages110.map((k) => v110Pills[k].glyph)).size, 5, 'v110: five stages draw five different glyphs');
        assert.ok(stages110.every((k) => v110Pills[k].glyph && v110Pills[k].iconW === 10), 'v110: every release pill draws a 10px glyph');
        assert.strictEqual(
          new Set(stages110.map((k) => v110Pills[k].color)).size,
          5,
          `v110: five stages use five different colours (got ${JSON.stringify(stages110.map((k) => v110Pills[k].color))})`
        );
        assert.deepStrictEqual(
          v110Pills.sectionGlyphs,
          ['Releasing', 'Left out', 'Left out', 'Left out'],
          'v110: section rows off the waiting list carry a stage glyph'
        );
        assert.strictEqual(v110Pills.pausedRowAmber, true, 'v110: a row paused for the owner is drawn in the paused hue');
        assert.strictEqual(v110Pills.rowOverflow, 0, 'v110: the Live pill must not overflow its session row');

        // v115 (user 2026-12-01: "create an icon for the stopwatch after the live icon so that i can know it is being
        // worked on"): the stopwatch half of the ISABI speed gate runs after the release, and a live change that is
        // still being timed carries a stopwatch after the word "Live". Static glyph, on a Live pill only.
        const v115Watch = await evalJs(`(() => {
          const pill = document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill');
          const watch = pill ? pill.querySelector('.rel-watch') : null;
          const svg = watch ? watch.querySelector('svg.ui-icon') : null;
          const word = pill ? pill.querySelector(':scope > span') : null;
          const first = pill ? pill.querySelector(':scope > svg.ui-icon') : null;
          return {
            cls: watch ? watch.className : '',
            w: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
            afterWord: Boolean(watch && word && (word.compareDocumentPosition(watch) & Node.DOCUMENT_POSITION_FOLLOWING)),
            differs: Boolean(svg && first && svg.innerHTML !== first.innerHTML),
            animated: svg ? getComputedStyle(svg).animationName : '',
            tip: pill ? pill.getAttribute('data-micro-tip') || '' : '',
            others: document.querySelectorAll('.ide-tree-row .rel-pill:not(.is-live) .rel-watch').length
          };
        })()`);
        assert.ok(
          /rel-watch is-running/.test(v115Watch.cls) && v115Watch.w === 10 && v115Watch.afterWord && v115Watch.differs,
          `v115: a live change being timed carries a 10px stopwatch after the word Live (got ${JSON.stringify(v115Watch)})`
        );
        assert.ok(/Live in v19\.6\.499 . Speed check running now/.test(v115Watch.tip), `v115: the tip says the speed check is running (got ${v115Watch.tip})`);
        assert.strictEqual(v115Watch.animated, 'none', 'v115: the stopwatch is a static glyph, never a spinner');
        assert.strictEqual(v115Watch.others, 0, 'v115: only a Live pill carries the stopwatch');
        const v115Marks = await evalJs(`(() => {
          const S = window.THEO_PWA || window.S || null;
          const render = (speed, note) => {
            const host = document.createElement('div');
            host.innerHTML = '<span class="ide-row-pill rel-pill is-live rel-word"><span>Live</span><i class="rel-watch is-' + speed + '"><svg class="ui-icon" viewBox="0 0 16 16"></svg></i></span>';
            document.body.appendChild(host);
            const i = host.querySelector('.rel-watch');
            const out = { color: getComputedStyle(i).color, opacity: getComputedStyle(i.querySelector('svg')).opacity };
            host.remove();
            return out;
          };
          return { waiting: render('waiting'), running: render('running'), slower: render('slower') };
        })()`);
        assert.strictEqual(v115Marks.waiting.opacity, '0.5', 'v115: a speed check still waiting for a quiet line is drawn faint');
        assert.strictEqual(v115Marks.running.opacity, '1', 'v115: a speed check running now is drawn at full strength');
        assert.notStrictEqual(v115Marks.slower.color, v115Marks.running.color, 'v115: a slower result takes the amber hue, not the Live green');

        // v116 (user 2026-12-01: "when the session is not open then you shouldnt show 'live'"): a closed shipped
        // session carries no Live pill, while unfinished stages on closed sessions stay visible; closing an open
        // shipped tab hides its Live pill immediately and reopening restores it.
        const v116Check = await evalJs(`(async () => {
          const closedLiveBefore = Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="0000bbbb-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill'));
          const closeBtn = document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] [data-close-editor-tab]');
          closeBtn?.click();
          await new Promise((r) => setTimeout(r, 80));
          const liveAfterClose = Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill'));
          document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"]')?.click();
          await new Promise((r) => setTimeout(r, 80));
          const liveAfterReopen = (document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill')?.textContent || '').trim();
          return { closedLiveBefore, hasCloseBtn: Boolean(closeBtn), liveAfterClose, liveAfterReopen };
        })()`);
        assert.strictEqual(v116Check.closedLiveBefore, false, 'v116: a closed shipped session must not show a Live pill');
        assert.strictEqual(v116Check.hasCloseBtn, true, 'v116: open shipped session exposes close-tab button');
        assert.strictEqual(v116Check.liveAfterClose, false, 'v116: closing an open shipped session removes its Live pill immediately');
        assert.strictEqual(v116Check.liveAfterReopen, 'Live', 'v116: reopening the shipped session restores its Live pill');

        // v124 (user 2026-12-02: "i want when something is done to show live and the session does not close
        // but when the session closes the live button stops showing"):
        // (a) inactive Live tab at eviction slot 0 (with r.open=false) survives >12 openEditorTabs trimming while
        //     3 plain idle tabs are evicted down to 12;
        // (b) closing an open shipped session (even while host reports r.open=true) persists closedEditorTabIds
        //     across page reloads so Live stays hidden until reopened.
        const v123IdleIds = Array.from({ length: 14 }, (_, idx) => `1111${String(idx + 1).padStart(4, '0')}-aaaa-bbbb-cccc-dddddddddddd`);
        const v123EvictPayload = {
          ...v109Payload,
          rows: [
            ...v109Payload.rows.map((r) =>
              r.id === '0000aaaa-aaaa-bbbb-cccc-dddddddddddd' ? { ...r, open: false } : r
            ),
            ...v123IdleIds.map((id, idx) => ({
              id,
              provider: 'antigravity',
              title: `Idle Fill ${idx + 1}`,
              status: 'idle',
              open: false,
              unread: false,
              pinned: false,
              at: now35 - 50000 - idx * 1000,
              deviceId: 'host-35'
            }))
          ]
        };
        const savedBeforeV123Prefs = await evalJs(`localStorage.getItem('theo_remote_prefs_v1')`);
        srv.mockStatePayload = v123EvictPayload;
        await evalJs(`((snapJson, idleIds) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.activeTab = 'chat';
          prefs.composerMode = 'reply';
          prefs.selectedThreadId = idleIds[idleIds.length - 1];
          prefs.openEditorTabs = ['0000aaaa-aaaa-bbbb-cccc-dddddddddddd', ...idleIds];
          prefs.closedEditorTabIds = [];
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          window.__p35v123EvictOld = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v123EvictPayload))}, ${JSON.stringify(v123IdleIds)})`);
        let v123EvictReady = false;
        for (let i = 0; i < 60 && !v123EvictReady; i++) {
          await new Promise((r) => setTimeout(r, 100));
          v123EvictReady = await evalJs(`!window.__p35v123EvictOld && document.readyState === 'complete' && Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"]'))`).catch(() => false);
        }
        assert.strictEqual(v123EvictReady, true, 'v123: reload onto 15-tab eviction payload must complete');
        const v123EvictRes = await evalJs(`(() => {
          const afterPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const tabs = Array.isArray(afterPrefs.openEditorTabs) ? afterPrefs.openEditorTabs : [];
          const livePill = (document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill')?.textContent || '').trim();
          return {
            tabLen: tabs.length,
            liveKept: tabs.includes('0000aaaa-aaaa-bbbb-cccc-dddddddddddd'),
            firstIdleEvicted: !tabs.includes('11110001-aaaa-bbbb-cccc-dddddddddddd'),
            livePill
          };
        })()`);
        assert.strictEqual(v123EvictRes.tabLen, 12, `v123: 15 tabs with 1 protected Live + 14 idle must trim to 12 (got ${v123EvictRes.tabLen})`);
        assert.strictEqual(v123EvictRes.liveKept, true, 'v123: inactive Live tab at eviction slot 0 must never be auto-closed');
        assert.strictEqual(v123EvictRes.firstIdleEvicted, true, 'v123: oldest unprotected idle tab must be evicted instead');
        assert.strictEqual(v123EvictRes.livePill, 'Live', 'v123: kept Live tab continues showing Live pill');

        // Step B: restore v109Payload (where 0000aaaa has host r.open=true), close 0000aaaa in PWA, reload, and verify Live stays hidden
        srv.mockStatePayload = v109Payload;
        await evalJs(`((snapJson, rawPrefsBefore) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          if (rawPrefsBefore) localStorage.setItem('theo_remote_prefs_v1', rawPrefsBefore);
          window.__p35v123CloseBootOld = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v109Payload))}, ${JSON.stringify(savedBeforeV123Prefs)})`);
        let v123CloseBootReady = false;
        for (let i = 0; i < 60 && !v123CloseBootReady; i++) {
          await new Promise((r) => setTimeout(r, 100));
          v123CloseBootReady = await evalJs(`!window.__p35v123CloseBootOld && document.readyState === 'complete' && Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] [data-close-editor-tab]'))`).catch(() => false);
        }
        assert.strictEqual(v123CloseBootReady, true, 'v123: v109Payload baseline restored before reload-close check');
        const v123CloseImmediate = await evalJs(`(async () => {
          document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] [data-close-editor-tab]')?.click();
          await new Promise((r) => setTimeout(r, 60));
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const hiddenNow = !document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill');
          const persistedClosed = Array.isArray(p.closedEditorTabIds) && p.closedEditorTabIds.includes('0000aaaa-aaaa-bbbb-cccc-dddddddddddd');
          window.__p35v123AfterCloseReloadOld = true;
          location.reload();
          return { hiddenNow, persistedClosed };
        })()`);
        assert.strictEqual(v123CloseImmediate.hiddenNow, true, 'v123: closing Live tab hides Live immediately');
        assert.strictEqual(v123CloseImmediate.persistedClosed, true, 'v123: closedEditorTabIds persisted to localStorage');
        let v123AfterCloseReloadReady = false;
        for (let i = 0; i < 60 && !v123AfterCloseReloadReady; i++) {
          await new Promise((r) => setTimeout(r, 100));
          v123AfterCloseReloadReady = await evalJs(`!window.__p35v123AfterCloseReloadOld && document.readyState === 'complete' && Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"]'))`).catch(() => false);
        }
        assert.strictEqual(v123AfterCloseReloadReady, true, 'v123: reload after closing Live tab completed');
        const v123AfterReload = await evalJs(`(async () => {
          const stillHiddenAfterReload = !document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill');
          // Reopen for downstream v114 & mobile checks
          document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"]')?.click();
          await new Promise((r) => setTimeout(r, 80));
          const restoredLive = (document.querySelector('.ide-tree-row[data-ide-open-session="0000aaaa-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill')?.textContent || '').trim();
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const clearedClosed = !Array.isArray(p.closedEditorTabIds) || !p.closedEditorTabIds.includes('0000aaaa-aaaa-bbbb-cccc-dddddddddddd');
          return { stillHiddenAfterReload, restoredLive, clearedClosed };
        })()`);
        assert.strictEqual(v123AfterReload.stillHiddenAfterReload, true, 'v123: closed Live session must NOT resurrect Live pill across page reload');
        assert.strictEqual(v123AfterReload.restoredLive, 'Live', 'v123: reopening closed session restores Live pill');
        assert.strictEqual(v123AfterReload.clearedClosed, true, 'v123: reopening clears session from closedEditorTabIds');

        // v114 (user 2026-12-01: "when i look at a thread it now only shows icons, i cant see the words anymore"): a
        // hovered row keeps its name. It shows Stop, Pin and the menu only, and the word of its release pill folds to
        // the glyph; the word comes back when the pointer leaves. Close tab, Rename and Archive are in the menu.
        const leftRowSel114 = '.ide-tree-row[data-ide-open-session="ab0bdebb-aaaa-bbbb-cccc-dddddddddddd"]';
        const readRow114 = () => evalJs(`(() => {
          const row = document.querySelector(${JSON.stringify(leftRowSel114)});
          if (!row) return null;
          const shown = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
          const title = row.querySelector('.ide-tree-title');
          const pill = row.querySelector('.rel-pill');
          const word = pill?.querySelector(':scope > span');
          const b = row.getBoundingClientRect();
          return {
            cx: Math.round(b.left + 40),
            cy: Math.round(b.top + b.height / 2),
            titleW: title ? Math.round(title.getBoundingClientRect().width) : 0,
            pillIsWord: Boolean(pill?.classList.contains('rel-word')),
            wordShown: word ? shown(word) : null,
            pillW: pill ? Math.round(pill.getBoundingClientRect().width) : 0,
            glyphW: Math.round(pill?.querySelector('svg.ui-icon')?.getBoundingClientRect().width || 0),
            acts: Array.from(row.querySelectorAll('.ide-tree-acts .ide-row-act')).filter(shown).map((el) => el.getAttribute('aria-label')),
            hiddenArchive: Boolean(row.querySelector('.ide-tree-acts [data-sess-act="archive"]')),
            overflow: Number(row.scrollWidth > row.clientWidth + 1)
          };
        })()`);
        await evalJs(`document.querySelector(${JSON.stringify(leftRowSel114)})?.scrollIntoView({ block: 'center' })`);
        const rest114 = await readRow114();
        assert.ok(rest114 && rest114.pillIsWord && rest114.wordShown === true, `v114: at rest the Left out pill shows its word (got ${JSON.stringify(rest114)})`);
        assert.strictEqual(
          await evalJs(`Boolean(document.querySelector('.ide-tree-row[data-ide-open-session="c51115ed-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill')?.classList.contains('rel-word'))`),
          false,
          'v114: a place pill ("#1") is not a word pill and never folds'
        );
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rest114.cx, y: rest114.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 60));
        const hover114 = await readRow114();
        assert.ok(hover114.titleW >= 36, `v114: a hovered row keeps its session name (title ${hover114.titleW}px, at rest ${rest114.titleW}px)`);
        assert.ok(hover114.titleW >= rest114.titleW - 24, `v114: hovering must not squeeze the session name (title ${hover114.titleW}px, at rest ${rest114.titleW}px)`);
        assert.strictEqual(hover114.wordShown, false, 'v114: a hovered row folds the word of its release pill');
        assert.ok(hover114.glyphW === 10 && hover114.pillW <= 24, `v114: the folded pill is its glyph only (pill ${hover114.pillW}px)`);
        assert.ok(
          hover114.acts.length >= 2 && hover114.acts.length <= 3 && hover114.acts.includes('Session actions') && hover114.acts.includes('Pin chat'),
          `v114: a hovered row shows Stop, Pin and the menu only (got ${JSON.stringify(hover114.acts)})`
        );
        assert.ok(!hover114.acts.some((a) => /Archive|Rename|Close/.test(a || '')), `v114: Archive, Rename and Close tab are not hover buttons (got ${JSON.stringify(hover114.acts)})`);
        assert.strictEqual(hover114.hiddenArchive, true, 'v114: the archive button stays in the row for the Delete key');
        assert.strictEqual(hover114.overflow, 0, 'v114: a hovered row must not overflow');
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await new Promise((r) => setTimeout(r, 60));
        const away114 = await readRow114();
        assert.strictEqual(away114.wordShown, true, 'v114: the word of the release pill returns when the pointer leaves');
        const menu114 = await evalJs(`(() => {
          document.querySelector(${JSON.stringify(leftRowSel114)} + ' [data-sess-ctx-menu]')?.click();
          const menu = document.getElementById('ide-context-menu');
          const labels = Array.from(menu?.querySelectorAll('.ctx-menu-item') || []).map((el) => el.textContent.replace(/\\s+/g, ' ').trim());
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          if (menu && !menu.hidden) document.body.click();
          return labels;
        })()`);
        assert.ok(
          menu114.some((l) => /^Rename Session/.test(l)) && menu114.some((l) => /^Archive Session/.test(l)),
          `v114: the session menu carries Rename and Archive (got ${JSON.stringify(menu114)})`
        );
        if (process.env.THEO_PWA_SHOT_DIR) {
          // Opt-in visual check of the release stages in the desktop sidebar (same switch as the iPhone shots above).
          const clip = await evalJs(`(() => {
            const b = document.querySelector('.ide-sidebar')?.getBoundingClientRect();
            return b ? { x: Math.max(0, b.left), y: Math.max(0, b.top), width: b.width, height: Math.min(b.height, 900) } : null;
          })()`);
          const shot = await cdp.send(
            'Page.captureScreenshot',
            clip ? { format: 'png', clip: { ...clip, scale: 2 } } : { format: 'png' },
            sessionId
          );
          fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'release-stages-desktop-sidebar.png'), Buffer.from(shot.data, 'base64'));
        }

        const desktopRetry = await evalJs(`(async () => {
          const btns = Array.from(document.querySelectorAll('#ide-sidebar-release [data-rl-retry]'));
          const pills = Array.from(document.querySelectorAll('#ide-sidebar-release .ide-rl-wake-pill')).map((el) => el.textContent.trim());
          const selBefore = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '';
          const sent = [];
          const origFetch = window.fetch;
          window.fetch = async (url, init) => {
            if (String(url).includes('/api/cmd') && init?.body) sent.push(JSON.parse(init.body));
            return origFetch(url, init);
          };
          btns[0].click();
          await new Promise((r) => setTimeout(r, 80));
          window.fetch = origFetch;
          const selAfter = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '';
          return { count: btns.length, pills, sent, selBefore, selAfter, xss: window.__XSS109 || 0 };
        })()`);
        assert.strictEqual(desktopRetry.count, 2, 'Two leftOut items with wakeState show Retry buttons');
        assert.deepStrictEqual(desktopRetry.pills, ['Needs decision', 'Wake failed']);
        assert.strictEqual(desktopRetry.selAfter, desktopRetry.selBefore, 'Clicking Retry must not steal focus/navigate into row session');
        assert.strictEqual(desktopRetry.xss, 0, 'v109 release summary must not execute XSS');

        // v119 (owner 2026-12-01: "show on the sidebar and phone when a change waits without a ticket, when main itself
        // fails a check, or when a check is set aside"): a change the line passes over or holds back reads amber
        // "paused" in place of its number, on its row in the line and beside its session name; main failing a check and
        // checks set aside are captions at the top of the line and in the Pulse card. All of it escaped.
        const v119Payload = {
          ...p35Payload,
          rows: [
            ...(p35Payload.rows || []),
            { id: 'c51115ed-aaaa-bbbb-cccc-dddddddddddd', provider: 'claude', title: 'No Ticket Session', status: 'idle', open: false, unread: false, at: now35 - 3200, deviceId: 'host-35' },
            { id: '0e1d0e1d-aaaa-bbbb-cccc-dddddddddddd', provider: 'claude', title: 'Held Session', status: 'idle', open: false, unread: false, at: now35 - 3300, deviceId: 'host-35' }
          ],
          releaseQueue: {
            v: 1,
            lock: null,
            releasing: [],
            waiting: [
              { id: 'w119-1', label: 'plain-change', summary: 'Plain waiting change', branch: 'wt/plain', queuedAt: now35 - 50000, pos: 1 },
              { id: 'w119-2', label: 'no-ticket-change', summary: 'Waits without a ticket', branch: 'wt/nt', queuedAt: now35 - 40000, pos: 2, noTicket: true, ticketWhy: 'main:boot failed <img src=x onerror="window.__XSS119=1">', session: { provider: 'claude', idPrefix: 'c51115ed' } },
              { id: 'w119-3', label: 'held-change', summary: 'Held back', branch: 'wt/held', queuedAt: now35 - 30000, pos: 3, heldUntil: now35 + 40 * 60000, heldWhy: 'main:desktop', session: { provider: 'claude', idPrefix: '0e1d0e1d' } },
              { id: 'w119-4', label: 'hold-over', summary: 'Its hold ran out', branch: 'wt/over', queuedAt: now35 - 20000, pos: 4, heldUntil: now35 - 60000 }
            ],
            waitingTotal: 4,
            nextBatchSize: 3,
            stale: [],
            leftOut: [],
            shipped: [],
            mainRed: { label: 'verify_perk_values <b onmouseover="window.__XSS119=2">x</b>', at: now35 - 240000, until: now35 + 26 * 60000 },
            gatesAside: [
              { gate: 'isabi-app/build/verify_table_craft.mjs', name: 'verify_table_craft', since: now35 - 3600000, until: now35 + 47 * 3600000 },
              { gate: 'isabi-app/build/verify_ended.mjs', name: 'verify_ended', since: now35 - 7200000, until: now35 - 1000 }
            ]
          }
        };
        srv.mockStatePayload = v119Payload;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p35v119Old = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v119Payload))})`);
        let v119Ok = false;
        for (let i = 0; i < 60 && !v119Ok; i++) {
          await new Promise((r) => setTimeout(r, 100));
          v119Ok = await evalJs(`!window.__p35v119Old && document.readyState === 'complete' && document.querySelectorAll('#ide-sidebar-release .ide-rl-row').length === 4 && Boolean(document.querySelector('#ide-sidebar-release .ide-rl-caption.is-alert'))`).catch(() => false);
        }
        assert.strictEqual(v119Ok, true, 'Adversarial #35 v119 holds must render in #ide-sidebar-release');
        const v119 = await evalJs(`(() => {
          const body = document.getElementById('ide-sidebar-release');
          const rows = Array.from(body.querySelectorAll('.ide-rl-row'));
          const badge = (r) => { const p = r.querySelector('.ide-rl-pos'); return (p?.getAttribute('aria-label') || p?.textContent || '').trim(); };
          const pillOf = (id) => {
            const p = document.querySelector('.ide-tree-row[data-ide-open-session="' + id + '"] .rel-pill');
            return p ? { text: p.textContent.trim(), cls: p.className, tip: p.getAttribute('data-micro-tip') || '', color: getComputedStyle(p).color, glyph: Boolean(p.querySelector('svg.ui-icon')) } : null;
          };
          const alertEl = body.querySelector('.ide-rl-caption.is-alert');
          const holdEl = body.querySelector('.ide-rl-caption.is-hold');
          const txt = (el) => (el ? el.textContent.replace(/\\s+/g, ' ').trim() : '');
          return {
            badges: rows.map(badge),
            amberRows: rows.filter((r) => r.classList.contains('is-left') && r.classList.contains('is-amber')).length,
            holdGlyphs: rows.filter((r) => r.classList.contains('is-amber') && r.querySelector('.ide-rl-pos.is-glyph svg.ui-icon')).length,
            rowTips: rows.map((r) => r.getAttribute('data-micro-tip') || ''),
            alertText: txt(alertEl),
            alertTip: alertEl?.getAttribute('data-micro-tip') || '',
            alertFirst: body.firstElementChild === alertEl,
            alertColor: alertEl ? getComputedStyle(alertEl).color : '',
            holdText: txt(holdEl),
            holdColor: holdEl ? getComputedStyle(holdEl).color : '',
            mutedColor: getComputedStyle(body.querySelector('.ide-rl-caption:not(.is-alert):not(.is-hold)')).color,
            noTicketPill: pillOf('c51115ed-aaaa-bbbb-cccc-dddddddddddd'),
            heldPill: pillOf('0e1d0e1d-aaaa-bbbb-cccc-dddddddddddd'),
            xss: window.__XSS119 || 0,
            rawEls: body.querySelectorAll('img, b').length,
            overflow: rows.filter((r) => r.scrollWidth > r.clientWidth + 1).length
          };
        })()`);
        assert.deepStrictEqual(v119.badges, ['#1', 'No ticket', 'Held', '#4'], 'v119: a change passed over or held back names that in place of its number; a hold that ran out is a place again');
        assert.strictEqual(v119.amberRows, 2, 'v119: both read amber');
        assert.strictEqual(v119.holdGlyphs, 2, 'v119: both carry the paused glyph');
        assert.ok(/No entry ticket: its entry check failed \(main:boot failed/.test(v119.rowTips[1]) && /2 of 4 in line, place kept/.test(v119.rowTips[1]), `v119: the row says why and that the place is kept (got ${v119.rowTips[1]})`);
        assert.ok(/Held: main:desktop failed with nothing to compare it with/.test(v119.rowTips[2]) && /in (39|40)m at the latest/.test(v119.rowTips[2]), `v119: a held row says for which check and until when (got ${v119.rowTips[2]})`);
        assert.ok(/^Main fails a check: verify_perk_values/.test(v119.alertText) && /in 2[56]m$/.test(v119.alertText), `v119: main failing a check is the first caption, with when the hold ends (got "${v119.alertText}")`);
        assert.strictEqual(v119.alertFirst, true, 'v119: it comes before everything else in the line');
        assert.ok(/Nothing is released until main moves/.test(v119.alertTip));
        assert.strictEqual(v119.holdText, '1 check set aside: verify_table_craft', 'v119: checks set aside are named; one whose time is up is not');
        assert.ok(v119.alertColor !== v119.holdColor && v119.alertColor !== v119.mutedColor && v119.holdColor !== v119.mutedColor, 'v119: red for main, amber for set aside, neither in the muted caption colour');
        assert.deepStrictEqual([v119.noTicketPill?.text, v119.heldPill?.text], ['No ticket', 'Held'], 'v119: the session row carries the same words');
        assert.ok(/is-left/.test(v119.noTicketPill.cls) && /is-amber/.test(v119.noTicketPill.cls) && v119.noTicketPill.glyph, 'v119: amber paused pill beside the session name');
        assert.ok(/2 of 4 in the release line, place kept/.test(v119.noTicketPill.tip));
        assert.strictEqual(v119.xss, 0, 'v119: a reason or a check name must not execute');
        assert.strictEqual(v119.rawEls, 0, 'v119: no markup from a reason or a check name reaches the DOM');
        assert.strictEqual(v119.overflow, 0, 'v119: no row overflows the sidebar');
        // Holds are each PC's own, so they are gathered over the fleet: the newest "main fails a check" among the
        // hosts online now, each gate set aside once, nothing whose time is up, and nothing from a host that is offline
        // (its last snapshot stays in the app and must not read as current).
        const fleet119 = await evalJs(`(() => {
          const now = Date.now();
          const pick = window.__theoPickFleetReleaseHolds;
          const entries = [
            ['host-a', { releaseQueue: { v: 1, waiting: [] } }],
            ['host-b', { releaseQueue: { v: 1, mainRed: { label: 'main:boot', at: now - 240000, until: now + 1560000 },
              gatesAside: [{ gate: 'isabi-app/build/verify_table_craft.mjs', name: 'verify_table_craft', since: now - 1000, until: now + 3600000 },
                           { gate: 'isabi-app/build/verify_over.mjs', name: 'verify_over', since: now - 9000, until: now - 1 }] } }],
            ['host-c', { releaseQueue: { v: 1, mainRed: { label: 'from the offline host', at: now - 60000, until: now + 1740000 },
              gatesAside: [{ gate: 'isabi-app/build/verify_offline_only.mjs', name: 'verify_offline_only', since: now - 1000, until: now + 3600000 }] } }],
            ['host-d', { releaseQueue: { v: 1, mainRed: { label: 'older on another online host', at: now - 600000, until: now + 1200000 },
              gatesAside: [{ gate: 'isabi-app/build/verify_table_craft.mjs', name: 'the same gate again', since: now - 500, until: now + 3600000 }] } }],
            ['host-e', { releaseQueue: { v: 1, mainRed: { label: 'ended', at: now - 3600000, until: now - 1800000 } } }],
            ['host-f', null],
            ['host-g', { rows: [] }]
          ];
          const online = (id) => id !== 'host-c';
          const got = pick(entries, online, now);
          const none = pick([entries[0], entries[2], entries[4]], online, now);
          const src = String(window.__theoPickFleetReleaseHolds);
          return {
            fn: typeof pick,
            label: got.mainRed && got.mainRed.label,
            gates: got.gatesAside.map((g) => g.name),
            none: [none.mainRed, none.gatesAside.length],
            merged: window.__theoTestWs.getState()?.releaseQueue?.mainRed?.label || '',
            usesNow: /nowMs/.test(src)
          };
        })()`);
        assert.strictEqual(fleet119.fn, 'function', 'v119: the fleet pick is reachable from the browser check');
        assert.strictEqual(fleet119.label, 'main:boot', 'v119: the newest main-fails-a-check among online hosts wins; an offline host and an ended record never do');
        assert.deepStrictEqual(fleet119.gates, ['verify_table_craft'], 'v119: each gate once, not from an offline host, not past its time');
        assert.deepStrictEqual(fleet119.none, [null, 0], 'v119: only an offline host and an ended record: nothing is held');
        assert.ok(/^verify_perk_values/.test(fleet119.merged), 'v119: the unified state carries the hold of the host that sent it (the merge runs through the pick)');
        const transportSrc119 = fs.readFileSync(path.join(__dirname, '..', 'js', 'transport.js'), 'utf8');
        const rebuild119 = transportSrc119.slice(transportSrc119.indexOf('function rebuildUnifiedAppState'), transportSrc119.indexOf('releaseQueue: mergedReleaseQueue'));
        assert.ok(/pickFleetReleaseHolds\(entries, \(devId\) => fleetDevicesMap\.get\(devId\)\?\.online !== false, Date\.now\(\)\)/.test(rebuild119)
          && /mainRed: _bestMainRed, gatesAside: _bestGatesAside, \.\.\.bestQueueOnly/.test(rebuild119)
          && rebuild119.includes('fleetHolds.mainRed') && rebuild119.includes('fleetHolds.gatesAside'),
          'v119: the unified state takes holds only from the pick, never straight from the chosen copy of the line');
        if (process.env.THEO_PWA_SHOT_DIR) {
          const shot119 = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 420, height: 900, scale: 2 } }, sessionId);
          fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'release-line-holds-desktop.png'), Buffer.from(shot119.data, 'base64'));
        }

        // Re-seed v109Payload on mobile 390x844 to verify Pulse #pulse-release-line-card & Sessions .rel-pill with zero overflow
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          try { sessionStorage.clear(); } catch {}
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          if (!prefs.edgeAccessKey) {
            prefs.edgeAccessKey = 'a'.repeat(64);
            prefs.edgeRelayUrl = 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws';
            prefs.__p35TempEdge = true;
          }
          prefs.activeTab = 'pulse';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          window.__p35MobOld = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v109Payload))})`);
        let mobPulseOk = false;
        for (let i = 0; i < 60 && !mobPulseOk; i++) {
          await new Promise((r) => setTimeout(r, 100));
          mobPulseOk = await evalJs(`(() => {
            if (window.__p35MobOld || document.readyState !== 'complete') return false;
            if (!document.getElementById('view-pulse')?.classList.contains('active')) {
              document.querySelector('[data-tab="pulse"]')?.click();
            }
            return Boolean(document.querySelector('#pulse-release-line-card .ide-rl-wake-pill'));
          })()`).catch(() => false);
        }
        assert.strictEqual(mobPulseOk, true, 'Mobile Pulse #pulse-release-line-card must render wake pills');
        const mobCheck = await evalJs(`(async () => {
          const overflowPulse = document.documentElement.scrollWidth > window.innerWidth + 1;
          const wakeCount = document.querySelectorAll('#pulse-release-line-card [data-rl-retry]').length;
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise((r) => setTimeout(r, 80));
          const sessRelPills = Array.from(document.querySelectorAll('#sessions-full-list .session-card .rel-pill'));
          const sessRelTexts = sessRelPills.map((el) => el.textContent.trim());
          const sessRelGlyphs = sessRelPills.filter((el) => el.querySelector('svg.ui-icon')).length;
          const closedShippedCardPill = Boolean(document.querySelector('#sessions-full-list .session-card[data-session-id="0000bbbb-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill'));
          const overflowSess = document.documentElement.scrollWidth > window.innerWidth + 1;
          return { overflowPulse, wakeCount, sessRelTexts, sessRelGlyphs, closedShippedCardPill, overflowSess };
        })()`);
        if (process.env.THEO_PWA_SHOT_DIR) {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
          fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'release-stages-mobile-sessions.png'), Buffer.from(shot.data, 'base64'));
        }
        assert.strictEqual(mobCheck.wakeCount, 2, 'Mobile Pulse release card exposes Retry buttons');
        assert.strictEqual(mobCheck.overflowPulse, false, 'Mobile Pulse release card must cause 0px horizontal overflow');
        assert.strictEqual(mobCheck.overflowSess, false, 'Mobile Sessions release pills must cause 0px horizontal overflow');
        assert.strictEqual(mobCheck.closedShippedCardPill, false, 'v116: closed shipped Mobile Session card must not show a Live pill');
        assert.ok(mobCheck.sessRelTexts.includes('Needs decision'), `Mobile Session card shows Needs decision pill (got ${JSON.stringify(mobCheck.sessRelTexts)})`);
        assert.ok(
          ['Releasing', '#1', 'Live', 'Left out'].every((s) => mobCheck.sessRelTexts.includes(s)),
          `v110: Mobile Session cards name every stage (got ${JSON.stringify(mobCheck.sessRelTexts)})`
        );
        assert.strictEqual(mobCheck.sessRelGlyphs, mobCheck.sessRelTexts.length, 'v110: every Mobile Session release pill draws its glyph');

        // v119 on the phone: the Pulse card says the same, opens by itself, and nothing overflows at 390px.
        srv.mockStatePayload = v119Payload;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          try { sessionStorage.clear(); } catch {}
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.activeTab = 'pulse';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          window.__p35Mob119Old = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v119Payload))})`);
        let mob119Ok = false;
        for (let i = 0; i < 60 && !mob119Ok; i++) {
          await new Promise((r) => setTimeout(r, 100));
          mob119Ok = await evalJs(`(() => {
            if (window.__p35Mob119Old || document.readyState !== 'complete') return false;
            if (!document.getElementById('view-pulse')?.classList.contains('active')) {
              document.querySelector('[data-tab="pulse"]')?.click();
            }
            return Boolean(document.querySelector('#pulse-release-line-card .ide-rl-caption.is-alert'));
          })()`).catch(() => false);
        }
        assert.strictEqual(mob119Ok, true, 'v119: Mobile Pulse #pulse-release-line-card must render the main-fails-a-check caption');
        const mob119 = await evalJs(`(() => {
          const card = document.getElementById('pulse-release-line-card');
          const rows = Array.from(card.querySelectorAll('.ide-rl-row'));
          const badge = (r) => { const p = r.querySelector('.ide-rl-pos'); return (p?.getAttribute('aria-label') || p?.textContent || '').trim(); };
          return {
            sub: (card.querySelector('.meta-timestamp')?.textContent || '').replace(/\\s+/g, ' ').trim(),
            open: card.classList.contains('is-open'),
            tone: card.classList.contains('is-partial'),
            badges: rows.map(badge),
            captions: Array.from(card.querySelectorAll('.ide-rl-caption')).map((c) => c.textContent.replace(/\\s+/g, ' ').trim()),
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            xss: window.__XSS119 || 0,
            rawEls: card.querySelectorAll('img, b').length
          };
        })()`);
        if (process.env.THEO_PWA_SHOT_DIR) {
          const shotM119 = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
          fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'release-line-holds-mobile-pulse.png'), Buffer.from(shotM119.data, 'base64'));
        }
        assert.strictEqual(mob119.sub, 'main fails a check · 4 waiting · 1 without a ticket · 1 check set aside', 'v119: the Pulse card heading names what holds the line');
        assert.strictEqual(mob119.open, true, 'v119: the card opens by itself when main fails a check or a change has no ticket');
        assert.strictEqual(mob119.tone, true, 'v119: and takes the attention tone');
        assert.deepStrictEqual(mob119.badges, ['#1', 'No ticket', 'Held', '#4'], 'v119: Pulse rows read like the sidebar rows');
        assert.ok(mob119.captions.some((c) => /^Main fails a check: verify_perk_values/.test(c)) && mob119.captions.includes('1 check set aside: verify_table_craft'), `v119: both captions in the Pulse card (got ${JSON.stringify(mob119.captions)})`);
        assert.strictEqual(mob119.overflow, false, 'v119: Mobile Pulse card must cause 0px horizontal overflow');
        assert.strictEqual(mob119.xss, 0, 'v119: nothing executes on the phone either');
        assert.strictEqual(mob119.rawEls, 0, 'v119: no markup reaches the Pulse card');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

        // v123: leftOut entry waiting on an active blocking batch (waitBatchVer + waitBatchKind) renders calmly without Retry or attention tone
        const v123Payload = {
          ...p35Payload,
          rows: [
            ...(p35Payload.rows || []),
            { id: '88881234-aaaa-bbbb-cccc-dddddddddddd', provider: 'antigravity', title: 'Rebase Wait Session', status: 'idle', open: false, unread: false, at: now35 - 2500, deviceId: 'host-35' }
          ],
          releaseQueue: {
            v: 1,
            lock: { holder: 'agy-fb85cc06 (rel-now)', label: 'rel-now', pc: 'HB-Office', version: '19.6.507', acquiredAt: now35 - 60000, deployed: 0 },
            releasing: [{ id: 'r-now', holder: 'agy-fb85cc06 (rel-now)', label: 'rel-now', summary: 'Shipping batch', branch: 'wt/rel-now', session: { provider: 'antigravity', idPrefix: 'fb85cc06' } }],
            waiting: [],
            waitingTotal: 0,
            nextBatchSize: 3,
            stale: [],
            leftOut: [
              { id: 'lo-wait-batch', label: 'rebase-wait', summary: 'Conflict waiting on batch <img src=x onerror="window.__XSS_WB=1">', branch: 'wt/rebase-wait', leftOutAt: now35 - 30000, why: 'does not merge cleanly with main', waitBatchVer: '19.6.507', waitBatchKind: 'rebase', session: { provider: 'antigravity', idPrefix: '88881234' } }
            ],
            shipped: []
          }
        };
        srv.mockStatePayload = v123Payload;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p35v123Old = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v123Payload))})`);
        let v123DeskOk = false;
        for (let i = 0; i < 60 && !v123DeskOk; i++) {
          await new Promise((r) => setTimeout(r, 100));
          v123DeskOk = await evalJs(`!window.__p35v123Old && document.readyState === 'complete' && Boolean(document.querySelector('#ide-sidebar-release .ide-rl-wake-pill.is-wait'))`).catch(() => false);
        }
        assert.strictEqual(v123DeskOk, true, 'v123: desktop #ide-sidebar-release must render .ide-rl-wake-pill.is-wait');
        const v123Desk = await evalJs(`(() => {
          const pill = document.querySelector('#ide-sidebar-release .ide-rl-wake-pill.is-wait');
          const retryCount = document.querySelectorAll('#ide-sidebar-release [data-rl-retry]').length;
          const row = document.querySelector('.ide-tree-row[data-ide-open-session="88881234-aaaa-bbbb-cccc-dddddddddddd"]');
          const sessPill = row?.querySelector('.rel-pill');
          return {
            waitText: pill ? pill.textContent.trim() : '',
            retryCount,
            sessPillText: sessPill ? sessPill.textContent.trim() : '',
            sessPillCls: sessPill ? sessPill.className : '',
            sessPillTip: sessPill ? (sessPill.getAttribute('data-micro-tip') || '') : '',
            rowOverflow: row ? Number(row.scrollWidth > row.clientWidth + 1) : -1,
            xss: window.__XSS_WB || 0
          };
        })()`);
        assert.strictEqual(v123Desk.waitText, 'Rebases after v19.6.507');
        assert.strictEqual(v123Desk.retryCount, 0, 'v123: calm wait state renders zero Retry buttons');
        assert.strictEqual(v123Desk.sessPillText, 'Left out', 'v123: narrow desktop tree row keeps compact Left out pill');
        assert.ok(/is-left/.test(v123Desk.sessPillCls) && !/is-amber/.test(v123Desk.sessPillCls));
        assert.ok(v123Desk.sessPillTip.includes('Waiting for v19.6.507 to push main before auto-rebase'), `v123: desktop tip includes wait reason (got ${v123Desk.sessPillTip})`);
        assert.strictEqual(v123Desk.rowOverflow, 0);
        assert.strictEqual(v123Desk.xss, 0);

        // Mobile 390x844 check for v123 Pulse & Sessions
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          try { sessionStorage.clear(); } catch {}
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.activeTab = 'pulse';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          window.__p35Mob123Old = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(v123Payload))})`);
        let mob123Ok = false;
        for (let i = 0; i < 60 && !mob123Ok; i++) {
          await new Promise((r) => setTimeout(r, 100));
          mob123Ok = await evalJs(`(() => {
            if (window.__p35Mob123Old || document.readyState !== 'complete') return false;
            if (!document.getElementById('view-pulse')?.classList.contains('active')) {
              document.querySelector('[data-tab="pulse"]')?.click();
            }
            return Boolean(document.querySelector('#pulse-release-line-card .ide-rl-wake-pill.is-wait'));
          })()`).catch(() => false);
        }
        assert.strictEqual(mob123Ok, true, 'v123: mobile Pulse card must render .ide-rl-wake-pill.is-wait');
        const mob123 = await evalJs(`(async () => {
          const card = document.getElementById('pulse-release-line-card');
          const sub = (card?.querySelector('.meta-timestamp')?.textContent || '').replace(/\\s+/g, ' ').trim();
          const isPartial = Boolean(card?.classList.contains('is-partial'));
          const waitPill = card?.querySelector('.ide-rl-wake-pill.is-wait')?.textContent?.trim() || '';
          const retryCount = card?.querySelectorAll('[data-rl-retry]')?.length || 0;
          const pulseOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise((r) => setTimeout(r, 80));
          const sessPill = document.querySelector('#sessions-full-list .session-card[data-session-id="88881234-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill');
          const sessOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          return {
            sub,
            isPartial,
            waitPill,
            retryCount,
            pulseOverflow,
            sessPillText: sessPill ? sessPill.textContent.trim() : '',
            sessOverflow,
            xss: window.__XSS_WB || 0
          };
        })()`);
        assert.ok(mob123.sub.includes('1 left out (rebases after v19.6.507)') && !mob123.sub.includes('needs wake check'), `v123: Pulse subtitle explains wait calmly (got "${mob123.sub}")`);
        assert.strictEqual(mob123.isPartial, false, 'v123: calm batch wait must not mark Pulse card is-partial');
        assert.strictEqual(mob123.waitPill, 'Rebases after v19.6.507');
        assert.strictEqual(mob123.retryCount, 0);
        assert.strictEqual(mob123.pulseOverflow, false);
        assert.strictEqual(mob123.sessPillText, 'Left out · rebases after v19.6.507');
        assert.strictEqual(mob123.sessOverflow, false);
        assert.strictEqual(mob123.xss, 0);

        // Multi-host wakeState override + waitBatchKind: 'wake' + multi-row/mixed-version Pulse subtitles + malformed waitBatchVer guard
        const v123Extra = await evalJs(`(() => {
          document.querySelector('[data-tab="pulse"]')?.click();
          const ingestRq = (devId, genAt, changedAt, leftOut) => {
            window.__theoIngestHostState({
              device: { id: devId, name: devId, online: true },
              deviceId: devId,
              deviceName: devId,
              online: true,
              generatedAt: genAt,
              rows: [
                { id: '88881234-aaaa-bbbb-cccc-dddddddddddd', provider: 'antigravity', title: 'Wake Wait Session', status: 'idle', open: false, unread: false, at: genAt, deviceId: devId }
              ],
              releaseQueue: {
                v: 1, changedAt, lock: { version: '19.6.507', acquiredAt: genAt }, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], shipped: [],
                leftOut
              }
            }, devId);
          };
          const t0 = Date.now();
          // 1) Malformed waitBatchVer ('v' / '   ') must not render a wait pill
          ingestRq('host-35', t0, t0, [
            { id: 'lo-bad1', label: 'bad1', leftOutAt: t0, why: 'conflict', waitBatchVer: 'v', waitBatchKind: 'rebase' },
            { id: 'lo-bad2', label: 'bad2', leftOutAt: t0, why: 'conflict', waitBatchVer: '   ', waitBatchKind: 'rebase' }
          ]);
          const badPillCount = document.querySelectorAll('#pulse-release-line-card .ide-rl-wake-pill.is-wait').length;

          // 2) Same-version multi-row leftOut (one wake, one rebase) -> '2 left out (after v19.6.507)' + 'Wakes after v19.6.507' + Sessions card 'Left out · wakes after v19.6.507'
          ingestRq('host-35', t0 + 100, t0 + 100, [
            { id: 'lo-w1', label: 'w1', leftOutAt: t0, why: 'verify_mfg failed', waitBatchVer: '19.6.507', waitBatchKind: 'wake', session: { provider: 'antigravity', idPrefix: '88881234' } },
            { id: 'lo-w2', label: 'w2', leftOutAt: t0, why: 'conflict', waitBatchVer: '19.6.507', waitBatchKind: 'rebase' }
          ]);
          const sameVerSub = (document.querySelector('#pulse-release-line-card .meta-timestamp')?.textContent || '').replace(/\\s+/g, ' ').trim();
          const wakeWaitPill = document.querySelector('#pulse-release-line-card .ide-rl-wake-pill.is-wait')?.textContent?.trim() || '';
          document.querySelector('[data-tab="sessions"]')?.click();
          const wakeCardText = document.querySelector('#sessions-full-list .session-card[data-session-id="88881234-aaaa-bbbb-cccc-dddddddddddd"] .rel-pill')?.textContent?.trim() || '';

          // 3) Mixed-version multi-row leftOut -> falls back cleanly to '2 left out' without '(after v...)'
          document.querySelector('[data-tab="pulse"]')?.click();
          ingestRq('host-35', t0 + 200, t0 + 200, [
            { id: 'lo-w1', label: 'w1', leftOutAt: t0, why: 'verify_mfg failed', waitBatchVer: '19.6.507', waitBatchKind: 'wake' },
            { id: 'lo-w2', label: 'w2', leftOutAt: t0, why: 'conflict', waitBatchVer: '19.6.508', waitBatchKind: 'rebase' }
          ]);
          const mixedVerSub = (document.querySelector('#pulse-release-line-card .meta-timestamp')?.textContent || '').replace(/\\s+/g, ' ').trim();

          // 4) Multi-host merge: Host A reports waitBatchVer/Kind (newer changedAt), Host B reports wakeState for same entry id
          ingestRq('host-a', t0 + 300, t0 + 5000, [
            { id: 'lo-merge-1', label: 'm', leftOutAt: t0, why: 'conflict', waitBatchVer: '19.6.507', waitBatchKind: 'rebase' }
          ]);
          ingestRq('host-b', t0 + 400, t0 + 1000, [
            { id: 'lo-merge-1', label: 'm', leftOutAt: t0, why: 'conflict', wakeState: 'circuit_breaker', wakeDeviceId: 'host-b' }
          ]);
          const loMerged = window.__theoTestWs.getState()?.releaseQueue?.leftOut?.[0] || null;
          return { badPillCount, sameVerSub, wakeWaitPill, wakeCardText, mixedVerSub, loMerged };
        })()`);
        assert.strictEqual(v123Extra.badPillCount, 0, 'v123: bare "v" / whitespace waitBatchVer must not render wait pills');
        assert.ok(v123Extra.sameVerSub.includes('2 left out (after v19.6.507)'), `v123: same-version multi-row Pulse subtitle (got "${v123Extra.sameVerSub}")`);
        assert.strictEqual(v123Extra.wakeWaitPill, 'Wakes after v19.6.507');
        assert.strictEqual(v123Extra.wakeCardText, 'Left out · wakes after v19.6.507');
        assert.ok(v123Extra.mixedVerSub.includes('2 left out') && !v123Extra.mixedVerSub.includes('(after v19.6.507)'), `v123: mixed-version multi-row falls back cleanly (got "${v123Extra.mixedVerSub}")`);
        assert.strictEqual(v123Extra.loMerged?.wakeState, 'circuit_breaker', 'v123: peer wakeState overrides bestReleaseQueue waitBatchVer');
        assert.strictEqual(v123Extra.loMerged?.waitBatchVer, undefined, 'v123: waitBatchVer stripped when peer wakeState wins');
        assert.strictEqual(v123Extra.loMerged?.waitBatchKind, undefined, 'v123: waitBatchKind stripped when peer wakeState wins');

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
        console.log('[PASS] Adversarial #35: v105/v109/v110/v114/v115 ISABI release line (batch, positions, wakeState pills, 1-tap Retry, per-stage glyphs and hues, Live pill, stopwatch after Live while the speed check runs, hovered row keeps its name, mobile Pulse card + Sessions pills, escaping, no overflow) verified');
      } finally {
        srv.mockStatePayload = null;
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          if (prefs.__p35TempEdge) {
            delete prefs.edgeAccessKey;
            delete prefs.edgeRelayUrl;
            delete prefs.__p35TempEdge;
          }
          prefs.customBridgeUrl = '';
          if (prefs.sideSectionsClosed) delete prefs.sideSectionsClosed['ide-sec-release'];
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          return true;
        })()`).catch(() => {});
      }
    }

    // Static & Chromium isolation check: iOS 26/27 standalone top-edge progressive blur mitigation present
    {
      const theoHtmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
      const theoCssSrc = fs.readFileSync(path.join(__dirname, '..', 'css', 'theo.css'), 'utf8');
      const theoManSrc = fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8');
      const theoSwSrc = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
      const swVerMatch = theoSwSrc.match(/CACHE_NAME\s*=\s*['"]theo-remote-v(\d+)['"]/);
      assert.ok(swVerMatch && Number(swVerMatch[1]) >= 101, 'sw.js must declare CACHE_NAME = theo-remote-v101+');
      assert.ok(theoHtmlSrc.includes('class="pwa-status-bar-surface"'), 'index.html must include .pwa-status-bar-surface element');
      assert.ok(theoCssSrc.includes('--ios-pwa-top-clear') && theoCssSrc.includes('@supports (-webkit-touch-callout: none)'), 'css/theo.css must guard --ios-pwa-top-clear under @supports');
      assert.ok(theoManSrc.includes(`?v=${swVerMatch[1]}`), `manifest.json must be bumped to v${swVerMatch[1]}`);
      const nonIosDisp = await evalJs(`(() => {
        const els = document.querySelectorAll('.pwa-status-bar-surface');
        return { count: els.length, display: els[0] ? getComputedStyle(els[0]).display : null };
      })()`);
      assert.strictEqual(nonIosDisp.count, 1, 'exactly one .pwa-status-bar-surface element expected');
      assert.strictEqual(nonIosDisp.display, 'none', '.pwa-status-bar-surface must stay hidden on non-iOS browsers');
      console.log('[PASS] Static + Runtime: iOS 26/27 standalone status-bar surface, --ios-pwa-top-clear & non-iOS isolation verified');
    }

    // Adversarial #36: v107 inline completion screenshots (formatTurnMarkdown block <figure>, zero stray '!',
    // zero [title], /api/image-preview + THEO Store get_preview_thumb hydration, calm fallback chip, lightbox,
    // and 1:1 computePreviewLookupKey parity with theo-hub)
    {
      const samplePngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      const localImgUrl = 'file:///C:/Users/hbdei/.theo/task-previews/s36/local_ok.png';
      const cloudImgUrl = 'file:///C:/Users/HusseinBdeir/.theo/task-previews/s36/cloud_only.png';
      const missingImgUrl = 'file:///C:/Users/hbdei/.theo/task-previews/s36/missing_preview.png';
      const edgeWsImgUrl = 'file:///C:/Users/hbdei/.theo/task-previews/s36/edge_ws_only.png';
      const nodeCrypto36 = require('crypto');
      const ws36Clients = new Set();
      const edgeImgRpcPaths = [];
      let edge36AuthDone = false;
      const encodeWs36Text = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        const header = len < 126 ? Buffer.from([0x81, len]) : Buffer.from([0x81, 126, (len >> 8) & 0xff, len & 0xff]);
        return Buffer.concat([header, payload]);
      };
      const sendWs36Json = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodeWs36Text(obj));
        return true;
      };
      const mockEdge36Srv = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
      mockEdge36Srv.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) { socket.destroy(); return; }
        const accept = nodeCrypto36.createHash('sha1').update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
        ws36Clients.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const b0 = buf[0], b1 = buf[1], opcode = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
            let len = b1 & 0x7f, off = 2;
            if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
            else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
            const need = off + (masked ? 4 : 0) + len;
            if (buf.length < need) return;
            const mask = masked ? buf.subarray(off, off + 4) : null;
            const raw = Buffer.from(buf.subarray(off + (masked ? 4 : 0), need));
            buf = buf.subarray(need);
            if (masked && mask) for (let i = 0; i < raw.length; i += 1) raw[i] ^= mask[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode !== 0x1) continue;
            let msg = null;
            try { msg = JSON.parse(raw.toString('utf8')); } catch { continue; }
            if (msg?.type === 'auth_client') {
              edge36AuthDone = msg.token === 'edge-36-tok';
              sendWs36Json(socket, edge36AuthDone ? { type: 'auth_ok', device: { id: 'host-36', name: 'Workstation', role: 'host' }, devices: [{ id: 'host-36', name: 'Workstation', online: true }] } : { type: 'auth_err' });
            } else if (msg?.type === 'ping') {
              sendWs36Json(socket, { type: 'pong', echoTs: msg.ts });
            } else if (msg?.type === 'rpc_cmd' && msg.cmd?.type === 'getImagePreview') {
              const p = String(msg.cmd.path || '');
              edgeImgRpcPaths.push(p);
              const hit = p.includes('edge_ws_only.png');
              sendWs36Json(socket, {
                type: 'rpc_res',
                reqId: msg.reqId,
                result: hit ? { ok: true, mime: 'image/png', dataB64: samplePngB64 } : { ok: false, error: 'not_found' }
              });
            }
          }
        });
        socket.on('close', () => ws36Clients.delete(socket));
        socket.on('error', () => ws36Clients.delete(socket));
      });
      await new Promise((resolve, reject) => { mockEdge36Srv.listen(0, '127.0.0.1', resolve); mockEdge36Srv.on('error', reject); });
      const ws36Base = `http://127.0.0.1:${mockEdge36Srv.address().port}`;

      let hubLookupKey = '';
      const epPath = path.join(__dirname, '..', '..', 'theo-hub', 'compat', 'excel-preview.cjs');
      if (fs.existsSync(epPath)) {
        const epMod = require(epPath);
        hubLookupKey = epMod.computePreviewLookupKey(cloudImgUrl);
      }

      const cloudThumbKey = await evalJs(`(() => {
        const fn = window.__theoComputePreviewLookupKey;
        return fn ? fn(${JSON.stringify(cloudImgUrl)}) : '';
      })()`);
      assert.ok(/^[0-9a-f]{64}$/.test(cloudThumbKey), 'computePreviewLookupKeyClient must return 64-hex SHA-256');
      if (hubLookupKey) {
        assert.strictEqual(cloudThumbKey, hubLookupKey, 'PWA thumbId must match theo-hub computePreviewLookupKey 1:1');
      }

      const now36 = Date.now();
      const p36Payload = {
        generatedAt: now36,
        device: { id: 'host-36', name: 'Workstation', role: 'host' },
        devices: [{ id: 'host-36', name: 'Workstation', online: true, lastSeenAt: now36 }],
        providers: {},
        rows: [
          { id: 's36-img', provider: 'claude', title: 'Inline Preview Test', status: 'idle', open: true, unread: false, at: now36 - 1000, deviceId: 'host-36' },
          { id: 's36-edge', provider: 'claude', title: 'Edge WS Preview Test', status: 'idle', open: true, unread: false, at: now36 - 2000, deviceId: 'host-36' }
        ]
      };
      const threads36 = {
        's36-img': {
          id: 's36-img',
          provider: 'claude',
          title: 'Inline Preview Test',
          messages: [
            { id: 'u36-1', role: 'user', text: 'Update modal layout' },
            {
              id: 'a36-1',
              role: 'assistant',
              text: [
                'Updated the modal layout:',
                '',
                `![Local Render](${localImgUrl})`,
                '',
                `![Cloud Thumbnail](${cloudImgUrl})`,
                '',
                `![Missing Fallback](${missingImgUrl})`,
                '',
                'Inline literal: `![Inline Code](file:///C:/Users/hbdei/.theo/task-previews/s36/code_inline.png)`',
                '',
                '```md',
                '![Fenced Code](file:///C:/Users/hbdei/.theo/task-previews/s36/code_fenced.png)',
                '```'
              ].join('\n')
            }
          ]
        },
        's36-edge': {
          id: 's36-edge',
          provider: 'claude',
          title: 'Edge WS Preview Test',
          messages: [
            { id: 'u36-e1', role: 'user', text: 'Check edge WS fallback' },
            { id: 'a36-e1', role: 'assistant', text: `Edge preview:\n\n![Edge WS Render](${edgeWsImgUrl})` }
          ]
        }
      };

      try {
        srv.mockStatePayload = p36Payload;
        srv.mockPreviewThumbs = {
          [cloudThumbKey]: { mime: 'image/png', dataB64: samplePngB64 }
        };
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false }, sessionId);
        await evalJs(`((snapJson, threadsJson, originUrl) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.theme = 'dark';
          prefs.themeUserSet = true;
          prefs.palette = 'graphite';
          prefs.activeTab = 'chat';
          prefs.desktopWorkbenchBootV92 = true;
          prefs.pinnedNav = null;
          prefs.sidebarFilter = 'all';
          prefs.sidebarProvider = 'all';
          prefs.selectedThreadId = 's36-img';
          prefs.openEditorTabs = ['s36-img', 's36-edge'];
          prefs.customBridgeUrl = originUrl;
          prefs.__prevEdgeKey36 = prefs.edgeAccessKey || '';
          prefs.__prevEdgeUrl36 = prefs.edgeRelayUrl || '';
          prefs.edgeAccessKey = '';
          prefs.edgeRelayUrl = '';
          prefs.cloudUrl = originUrl + '/store';
          prefs.cloudKey = 'test-store-key';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
          try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
          window.__p36OldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(p36Payload))}, ${JSON.stringify(JSON.stringify(threads36))}, ${JSON.stringify(baseUrl)})`);

        let ready36 = false;
        let lastDiag36 = null;
        for (let i = 0; i < 80 && !ready36; i++) {
          await new Promise((r) => setTimeout(r, 100));
          lastDiag36 = await evalJs(`(() => {
            if (window.__p36OldPage || document.readyState !== 'complete') return { booting: true };
            window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
            const cards = Array.from(document.querySelectorAll('#chat-stream figure.md-inline-img-card'));
            return {
              booting: false,
              pinLocked: Boolean(document.getElementById('pin-overlay') && !document.getElementById('pin-overlay').hidden),
              selectedThreadId: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId,
              cardCount: cards.length,
              cards: cards.map((c) => ({
                src: c.getAttribute('data-inline-img-src'),
                hydrated: c.getAttribute('data-img-hydrated'),
                resolved: c.dataset.resolvedImgUrl || '',
                fbHidden: Boolean(c.querySelector('.md-inline-img-fallback')?.hidden)
              })),
              streamHtmlSample: (document.getElementById('chat-stream')?.innerHTML || '').slice(0, 400)
            };
          })()`).catch((e) => ({ evalErr: String(e) }));
          ready36 = Boolean(
            lastDiag36 &&
              !lastDiag36.booting &&
              lastDiag36.cardCount === 3 &&
              lastDiag36.cards.filter((c) => Boolean(c.resolved)).length === 2 &&
              lastDiag36.cards[2]?.fbHidden === false
          );
        }
        assert.strictEqual(ready36, true, `Adversarial #36 must render 3 figure cards (2 hydrated + 1 calm fallback chip), got: ${JSON.stringify(lastDiag36)}`);

        const r36 = await evalJs(`(async () => {
          const stream = document.getElementById('chat-stream');
          const cards = Array.from(stream.querySelectorAll('figure.md-inline-img-card'));
          const nestedInP = cards.some((c) => Boolean(c.closest('p')));
          const hasTitleAttr = Boolean(stream.querySelector('.md-inline-img-card[title], .md-inline-img-card [title]'));
          const strayBang = Array.from(stream.querySelectorAll('.turn-text')).some((el) => el.textContent.includes('!Local Render'));
          const img0Ok = Boolean(cards[0].querySelector('img.md-inline-img')?.complete && !cards[0].querySelector('img.md-inline-img')?.hidden);
          const img1Ok = Boolean(cards[1].querySelector('img.md-inline-img')?.complete && !cards[1].querySelector('img.md-inline-img')?.hidden);
          const fallbackChipTxt = (cards[2].querySelector('.md-inline-img-fallback .md-file-chip')?.textContent || '').trim();
          const cardsInCode = stream.querySelectorAll('code figure.md-inline-img-card, pre figure.md-inline-img-card').length;
          const codeTexts = Array.from(stream.querySelectorAll('code')).map((c) => c.textContent || '');
          const hasInlineCodeLiteral = codeTexts.some((t) => t.includes('![Inline Code]('));
          const hasFencedCodeLiteral = Array.from(stream.querySelectorAll('pre')).some((p) => (p.textContent || '').includes('![Fenced Code]('));

          // Open lightbox on click and close on Escape
          cards[0].querySelector('[data-zoom-inline-img="1"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const lbOpen = Boolean(document.getElementById('md-img-lightbox'));
          const lbTitleAttr = Boolean(document.querySelector('#md-img-lightbox[title], #md-img-lightbox [title]'));
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await new Promise((r) => setTimeout(r, 40));
          const lbClosed = !document.getElementById('md-img-lightbox');
          return { nestedInP, hasTitleAttr, strayBang, img0Ok, img1Ok, fallbackChipTxt, cardsInCode, hasInlineCodeLiteral, hasFencedCodeLiteral, lbOpen, lbTitleAttr, lbClosed };
        })()`);

        assert.strictEqual(r36.nestedInP, false, 'Block <figure.md-inline-img-card> must never nest inside <p>');
        assert.strictEqual(r36.hasTitleAttr, false, 'Inline image cards must have zero native [title] attributes');
        assert.strictEqual(r36.strayBang, false, 'Inline image markdown must not leave stray ! or file chips');
        assert.strictEqual(r36.img0Ok, true, 'Local /api/image-preview card must load');
        assert.strictEqual(r36.img1Ok, true, 'THEO Store get_preview_thumb fallback card must load');
        assert.ok(r36.fallbackChipTxt.includes('Missing Fallback'), `Missing image must degrade to file chip (got "${r36.fallbackChipTxt}")`);
        assert.strictEqual(r36.cardsInCode, 0, 'Inline backtick and fenced code blocks must produce 0 inline image cards');
        assert.strictEqual(r36.hasInlineCodeLiteral, true, 'Inline backtick image syntax must stay literal in <code>');
        assert.strictEqual(r36.hasFencedCodeLiteral, true, 'Fenced code block image syntax must stay literal in <pre>');
        assert.strictEqual(r36.lbOpen, true, 'Clicking inline preview card must open #md-img-lightbox');
        assert.strictEqual(r36.lbTitleAttr, false, 'Lightbox must have zero [title] attributes');
        assert.strictEqual(r36.lbClosed, true, 'Pressing Escape must close #md-img-lightbox');

        // Mobile 390x844 inline card + lightbox zero horizontal overflow check
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId);
        await new Promise((r) => setTimeout(r, 60));
        const r36Mob = await evalJs(`(async () => {
          const card = document.querySelector('#chat-stream figure.md-inline-img-card');
          const cardRight = card ? card.getBoundingClientRect().right : 999;
          const docOverflowBefore = document.documentElement.scrollWidth;
          card?.querySelector('[data-zoom-inline-img="1"]')?.click();
          await new Promise((r) => setTimeout(r, 50));
          const lb = document.getElementById('md-img-lightbox');
          const lbRect = lb ? lb.getBoundingClientRect() : null;
          const docOverflowOpen = document.documentElement.scrollWidth;
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await new Promise((r) => setTimeout(r, 40));
          return { cardRight, docOverflowBefore, lbWidth: lbRect ? lbRect.width : 999, docOverflowOpen, lbClosed: !document.getElementById('md-img-lightbox') };
        })()`);
        assert.ok(r36Mob.cardRight <= 390, `Mobile card must not exceed 390px viewport (right=${r36Mob.cardRight})`);
        assert.ok(r36Mob.docOverflowBefore <= 390, `Mobile document scrollWidth before lightbox must be <= 390 (got ${r36Mob.docOverflowBefore})`);
        assert.ok(r36Mob.lbWidth <= 390, `Mobile lightbox width must be <= 390 (got ${r36Mob.lbWidth})`);
        assert.ok(r36Mob.docOverflowOpen <= 390, `Mobile document scrollWidth with open lightbox must be <= 390 (got ${r36Mob.docOverflowOpen})`);
        assert.strictEqual(r36Mob.lbClosed, true, 'Mobile Escape must close lightbox');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false }, sessionId);

        // Tier 2 Edge WS getImagePreview RPC hydration check
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'edge-36-tok';
          window.__theoTestWs.connectEdgeWs(${JSON.stringify(ws36Base + '/edge/ws')});
          return true;
        })()`);
        for (let i = 0; i < 40 && !edge36AuthDone; i++) await new Promise((r) => setTimeout(r, 50));
        assert.strictEqual(edge36AuthDone, true, 'Adversarial #36 mock edgeWs must authenticate');
        await evalJs(`(() => {
          const tab = document.querySelector('[data-editor-tab-id="s36-edge"], [data-thread-id="s36-edge"]');
          tab?.click();
          return Boolean(tab);
        })()`);
        let edgeHydrated = false;
        let edgeDiag = null;
        for (let i = 0; i < 60 && !edgeHydrated; i++) {
          await new Promise((r) => setTimeout(r, 60));
          edgeDiag = await evalJs(`(() => {
            const card = document.querySelector('#chat-stream figure.md-inline-img-card');
            const img = card?.querySelector('img.md-inline-img');
            return {
              src: card?.getAttribute('data-inline-img-src') || '',
              imgOk: Boolean(img && img.complete && !img.hidden),
              resolved: card?.dataset?.resolvedImgUrl || ''
            };
          })()`);
          edgeHydrated = Boolean(edgeDiag?.src === edgeWsImgUrl && edgeDiag?.imgOk && edgeDiag?.resolved.startsWith('blob:'));
        }
        assert.strictEqual(edgeHydrated, true, `Tier 2 edgeWs getImagePreview RPC must hydrate card: ${JSON.stringify(edgeDiag)}`);
        assert.ok(edgeImgRpcPaths.some((p) => p.includes('edge_ws_only.png')), 'Expected edgeWs getImagePreview rpc_cmd for edge_ws_only.png');
        console.log('[PASS] Adversarial #36: v107 inline completion screenshots (block <figure>, code-span protection, zero [title], /api/image-preview + edgeWs RPC + THEO Store fallback, mobile & desktop lightbox) verified');
      } finally {
        await evalJs(`(() => {
          try { window.__theoTestWs?.disconnectEdge?.(); } catch {}
          window.__THEO_ALLOW_MOCK_WS = false;
          window.__THEO_MOCK_BRIDGE_TOKEN = '';
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          prefs.edgeAccessKey = prefs.__prevEdgeKey36 || '';
          prefs.edgeRelayUrl = prefs.__prevEdgeUrl36 || '';
          delete prefs.__prevEdgeKey36;
          delete prefs.__prevEdgeUrl36;
          prefs.cloudUrl = '';
          prefs.cloudKey = '';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          return true;
        })()`).catch(() => {});
        for (const sock of ws36Clients) { try { sock.destroy(); } catch {} }
        await new Promise((r) => mockEdge36Srv.close(r));
        srv.mockStatePayload = null;
        srv.mockPreviewThumbs = null;
      }
    }

    // Adversarial #37: Full-text session transcript search ("Mentioned in conversation"), output pill, Command Palette >20 pool & windowed jump bar
    {
      const rows37 = [
        {
          id: 's37-name',
          provider: 'claude',
          title: 'Zenithmarker Setup Title',
          folder: 'theo-hub',
          model: 'Claude Opus 4.5',
          status: 'done',
          deviceId: 'pc-1',
          deviceName: 'Home',
          at: Date.now() - 60000
        },
        {
          id: 's37-hist',
          provider: 'claude',
          title: 'Early Architecture Review',
          folder: 'bhfirms',
          model: 'Claude Sonnet 4.5',
          status: 'done',
          deviceId: 'pc-1',
          deviceName: 'Home',
          at: Date.now() - 120000
        },
        {
          id: 's37-archived',
          provider: 'antigravity',
          title: 'Archived Legacy Audit',
          folder: 'isabi',
          model: 'Gemini 3.1 Pro',
          status: 'done',
          archived: true,
          deviceId: 'pc-2',
          deviceName: 'Office',
          at: Date.now() - 3600000
        },
        {
          id: 's37-output',
          provider: 'antigravity',
          title: 'Build Log Diagnostics',
          folder: 'theo',
          model: 'Gemini 3.1 Pro',
          status: 'done',
          deviceId: 'pc-1',
          deviceName: 'Home',
          at: Date.now() - 180000
        }
      ];
      for (let i = 0; i < 22; i += 1) {
        rows37.push({
          id: `s37-pad-${i}`,
          provider: i % 2 === 0 ? 'antigravity' : 'claude',
          title: `Routine Task #${i}`,
          folder: 'bhfirms',
          model: 'Claude Sonnet 4.5',
          status: 'done',
          deviceId: 'pc-1',
          deviceName: 'Home',
          at: Date.now() - (i + 5) * 60000
        });
      }
      rows37.push({
        id: 's37-beyond20',
        provider: 'claude',
        title: 'BeyondTwentyDeepMatch',
        folder: 'theo',
        model: 'Claude Opus 4.5',
        status: 'done',
        deviceId: 'pc-1',
        deviceName: 'Home',
        at: Date.now() - 9000000
      });

      const p37Payload = {
        total: rows37.length,
        devices: [
          { id: 'pc-1', name: 'Home', online: true },
          { id: 'pc-2', name: 'Office', online: false }
        ],
        groups: [],
        rows: rows37
      };
      const threads37Tail = {
        's37-name': {
          id: 's37-name',
          provider: 'claude',
          title: 'Zenithmarker Setup Title',
          messages: [{ id: 'm37-n1', role: 'user', text: 'Let us verify zenithmarker config.' }]
        },
        's37-hist': {
          id: 's37-hist',
          provider: 'claude',
          title: 'Early Architecture Review',
          messages: [
            { id: 'm37-tail-1', role: 'user', text: 'Latest turn without keyword.' },
            { id: 'm37-tail-2', role: 'assistant', text: 'Recent summary completed.' }
          ]
        },
        's37-output': {
          id: 's37-output',
          provider: 'antigravity',
          title: 'Build Log Diagnostics',
          messages: [
            { id: 'm37-o1', role: 'user', text: 'Run build check' },
            {
              id: 'm37-o2',
              role: 'assistant',
              text: 'Command completed.',
              toolCalls: [{ name: 'run_command', command: 'npm test', snippet: 'STDOUT: deepoutputneedle37 ok' }]
            }
          ]
        }
      };

      const searchQueries37 = [];
      const threadReq37 = [];
      try {
        srv.mockStatePayload = p37Payload;
        srv.mockSearchHandler = (sp) => {
          const q = String(sp.get('q') || '').trim();
          const incOut = sp.get('includeOutput') === '1';
          const prov = String(sp.get('provider') || 'all');
          searchQueries37.push({ q, incOut, prov });
          const hits = [];
          if (/zenithmarker/i.test(q)) {
            hits.push(
              {
                sessionId: 's37-name',
                provider: 'claude',
                deviceId: 'pc-1',
                deviceName: 'Home',
                title: 'Zenithmarker Setup Title',
                folder: 'theo-hub',
                matchCount: 2,
                hasUserHit: true,
                hasExactHit: true,
                bestScore: 200,
                lastActivityMs: Date.now() - 60000,
                bestHit: {
                  messageId: 'm37-n1',
                  role: 'user',
                  turnOrd: 0,
                  byteOffset: 0,
                  snippet: { before: 'Let us verify ', match: 'zenithmarker', after: ' config.' },
                  inOutput: false
                },
                hits: [
                  { messageId: 'm37-n1', role: 'user', turnOrd: 0, byteOffset: 0, inOutput: false }
                ]
              },
              {
                sessionId: 's37-hist',
                provider: 'claude',
                deviceId: 'pc-1',
                deviceName: 'Home',
                title: 'Early Architecture Review',
                folder: 'bhfirms',
                matchCount: 2,
                hasUserHit: true,
                hasExactHit: true,
                bestScore: 180,
                lastActivityMs: Date.now() - 120000,
                bestHit: {
                  messageId: 'm37-h1',
                  role: 'user',
                  turnOrd: 2,
                  byteOffset: 4200,
                  snippet: { before: 'Check ', match: 'zenithmarker', after: ' before merge.' },
                  inOutput: false
                },
                hits: [
                  { messageId: 'm37-h1', role: 'user', turnOrd: 2, byteOffset: 4200, inOutput: false },
                  { messageId: 'm37-h2', role: 'assistant', turnOrd: 3, byteOffset: 4500, inOutput: false }
                ]
              },
              {
                sessionId: 's37-archived',
                provider: 'antigravity',
                deviceId: 'pc-2',
                deviceName: 'Office',
                title: 'Archived Legacy Audit',
                folder: 'isabi',
                archived: true,
                matchCount: 1,
                hasUserHit: false,
                hasExactHit: true,
                bestScore: 120,
                lastActivityMs: Date.now() - 3600000,
                bestHit: {
                  messageId: 'm37-a1',
                  role: 'assistant',
                  turnOrd: 1,
                  byteOffset: 100,
                  snippet: { before: 'Older ', match: 'zenithmarker', after: ' log note.' },
                  inOutput: false
                },
                hits: [
                  { messageId: 'm37-a1', role: 'assistant', turnOrd: 1, byteOffset: 100, inOutput: false }
                ]
              }
            );
          }
          if (/deepoutputneedle37/i.test(q) && incOut) {
            hits.push({
              sessionId: 's37-output',
              provider: 'antigravity',
              deviceId: 'pc-1',
              deviceName: 'Home',
              title: 'Build Log Diagnostics',
              folder: 'theo',
              matchCount: 1,
              hasUserHit: false,
              hasExactHit: true,
              bestScore: 110,
              lastActivityMs: Date.now() - 180000,
              bestHit: {
                messageId: 'm37-o2',
                role: 'assistant',
                turnOrd: 1,
                byteOffset: 0,
                snippet: { before: 'STDOUT: ', match: 'deepoutputneedle37', after: ' ok' },
                inOutput: true
              },
              hits: [{ messageId: 'm37-o2', role: 'assistant', turnOrd: 1, byteOffset: 0, inOutput: true }]
            });
          }
          const filt = hits.filter((h) => prov === 'all' || h.provider === prov);
          return {
            ok: true,
            query: q,
            includeOutput: incOut,
            results: filt,
            offlineHosts: [{ deviceId: 'pc-2', deviceName: 'Office', mode: 'recent_only' }]
          };
        };
        srv.mockThreadHandler = (sp) => {
          const tid = String(sp.get('id') || '');
          const off = Number(sp.get('aroundByteOffset') || 0);
          const mid = String(sp.get('aroundMessageId') || '');
          threadReq37.push({ tid, off, mid });
          if (tid === 's37-hist' && (off > 0 || mid)) {
            return {
              id: 's37-hist',
              provider: 'claude',
              title: 'Early Architecture Review',
              isHistoricalWindow: true,
              messages: [
                { id: 'm37-h1', role: 'user', text: 'First hit on zenithmarker in early turn.' },
                { id: 'm37-h2', role: 'assistant', text: 'Second hit on zenithmarker in assistant reply.' }
              ]
            };
          }
          return threads37Tail[tid] || null;
        };

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
        await evalJs(`((snapJson, threadsJson, originUrl) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.theme = 'dark';
          prefs.themeUserSet = true;
          prefs.palette = 'graphite';
          prefs.activeTab = 'chat';
          prefs.sidebarFilter = 'working';
          prefs.sidebarProvider = 'all';
          prefs.selectedDeviceFilter = 'all';
          prefs.selectedThreadId = 's37-name';
          prefs.openEditorTabs = ['s37-name'];
          prefs.customBridgeUrl = originUrl;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
          window.__p37Old = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(p37Payload))}, ${JSON.stringify(JSON.stringify(threads37Tail))}, ${JSON.stringify(baseUrl)})`);

        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 100));
          const rdy = await evalJs(`Boolean(!window.__p37Old && document.readyState === 'complete' && document.getElementById('ide-sidebar-search'))`).catch(() => false);
          if (rdy) break;
        }
        await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; })()`);

        // First render with 'all' filter so pre-existing .ide-tree-row nodes populate #ide-sidebar-tree,
        // then switch to 'working' (0 name matches) and search -> verifies stale tree nodes clear above Mentioned band.
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click();
        })()`);
        await new Promise((r) => setTimeout(r, 120));
        const preTreeRowCount = await evalJs(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length`);
        assert.ok(preTreeRowCount > 0, 'Precondition: #ide-sidebar-tree should have unsearched rows before filtering');
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-filters [data-side-filter="working"]')?.click();
          const inp = document.getElementById('ide-sidebar-search');
          inp.value = 'zenithmarker';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        let desktopDiag = null;
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 100));
          desktopDiag = await evalJs(`(() => {
            const band = document.querySelector('#ide-sidebar-tree .ide-search-band');
            const hits = band ? Array.from(band.querySelectorAll('.ide-search-hit-row')) : [];
            const arc = hits.find((h) => h.dataset.openSearchHit === 's37-archived');
            const note = band?.querySelector('.search-offline-note')?.textContent || '';
            const outBtn = band?.querySelector('[data-toggle-search-output]');
            return {
              bandHeader: band?.querySelector('.search-band-header')?.textContent || '',
              staleTreeCount: document.querySelectorAll('#ide-sidebar-tree .ide-tree-row, #ide-sidebar-tree .ide-tree-group, #ide-sidebar-tree .ide-tree-empty').length,
              hitIds: hits.map((h) => h.dataset.openSearchHit),
              hasArchivedDimmed: Boolean(arc && arc.classList.contains('is-archived')),
              note,
              outLabel: outBtn?.textContent || '',
              titlesFound: document.querySelectorAll('#ide-sidebar-tree [title]').length
            };
          })()`);
          if (desktopDiag && desktopDiag.hitIds.includes('s37-hist')) break;
        }
        assert.strictEqual(desktopDiag.staleTreeCount, 0, `reconcileIdeTreeDOM must clear stale rows/groups/empty when 0 name matches exist: ${JSON.stringify(desktopDiag)}`);
        assert.ok(desktopDiag.hitIds.includes('s37-hist'), `Desktop Mentioned band must ignore 'working' filter: ${JSON.stringify(desktopDiag)}`);
        assert.ok(desktopDiag.hitIds.includes('s37-archived') && desktopDiag.hasArchivedDimmed, 'Archived session must appear dimmed in Mentioned band');
        assert.ok(/1 PC offline/i.test(desktopDiag.note), `Expected offline PC note, got: ${desktopDiag.note}`);
        assert.strictEqual(desktopDiag.titlesFound, 0, 'Must never add native [title] attributes');

        // Also check Name-match 'N in chat' pill when sidebarFilter is 'all'
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click();
        })()`);
        await new Promise((r) => setTimeout(r, 150));
        const inChatPillTxt = await evalJs(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="s37-name"] .search-in-chat-pill')?.textContent || ''`);
        assert.strictEqual(inChatPillTxt, '2 in chat');

        // Toggle "+ Search command output too" pill on an output-only query
        await evalJs(`(() => {
          const inp = document.getElementById('ide-sidebar-search');
          inp.value = 'deepoutputneedle37';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await new Promise((r) => setTimeout(r, 320));
        const beforeOutToggle = await evalJs(`document.querySelector('#ide-sidebar-tree [data-open-search-hit="s37-output"]')?.dataset?.openSearchHit || ''`);
        assert.strictEqual(beforeOutToggle, '', 'Output-only query must not return output hit before pill toggle');
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-tree [data-toggle-search-output]')?.click();
        })()`);
        let afterOutToggle = '';
        let outPressed = '';
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 80));
          afterOutToggle = await evalJs(`document.querySelector('#ide-sidebar-tree [data-open-search-hit="s37-output"]')?.dataset?.openSearchHit || ''`);
          outPressed = await evalJs(`document.querySelector('#ide-sidebar-tree [data-toggle-search-output]')?.getAttribute('aria-pressed') || ''`);
          if (afterOutToggle === 's37-output' && outPressed === 'true') break;
        }
        assert.strictEqual(afterOutToggle, 's37-output');
        assert.strictEqual(outPressed, 'true');

        // Click output hit -> auto-opens <details class="code-step-card"> and highlights <mark class="chat-search-mark">
        await evalJs(`(() => { document.querySelector('#ide-sidebar-tree [data-open-search-hit="s37-output"]')?.click(); })()`);
        let outJumpDiag = null;
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 80));
          outJumpDiag = await evalJs(`(() => ({
            openDetails: document.querySelectorAll('#chat-stream details[open]').length,
            marks: document.querySelectorAll('#chat-stream mark.chat-search-mark').length
          }))()`);
          if (outJumpDiag.marks > 0 && outJumpDiag.openDetails > 0) break;
        }
        assert.ok(outJumpDiag.marks > 0 && outJumpDiag.openDetails > 0, `Output hit must open <details> and highlight: ${JSON.stringify(outJumpDiag)}`);

        // Re-search zenithmarker and jump into historical window s37-hist
        await evalJs(`(() => {
          const inp = document.getElementById('ide-sidebar-search');
          inp.value = 'zenithmarker';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await new Promise((r) => setTimeout(r, 320));
        await evalJs(`(() => { document.querySelector('#ide-sidebar-tree [data-open-search-hit="s37-hist"]')?.click(); })()`);
        let jumpBarDiag = null;
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 80));
          jumpBarDiag = await evalJs(`(() => {
            const bar = document.getElementById('chat-search-nav-bar');
            const marks = Array.from(document.querySelectorAll('#chat-stream mark.chat-search-mark'));
            return {
              visible: Boolean(bar && !bar.hidden),
              label: bar?.querySelector('.chat-search-nav-label')?.textContent || '',
              hasJumpLatest: Boolean(bar?.querySelector('[data-chat-search-nav="latest"]')),
              marksCount: marks.length,
              curCount: marks.filter((m) => m.classList.contains('is-current')).length
            };
          })()`);
          if (jumpBarDiag.visible && jumpBarDiag.marksCount >= 2 && jumpBarDiag.hasJumpLatest) break;
        }
        assert.strictEqual(jumpBarDiag.visible, true);
        assert.strictEqual(jumpBarDiag.label, 'Match 1 of 2');
        assert.strictEqual(jumpBarDiag.hasJumpLatest, true);
        assert.ok(threadReq37.some((r) => r.tid === 's37-hist' && r.off === 4200 && r.mid === 'm37-h1'), 'Must pass aroundByteOffset & aroundMessageId');

        // Step next match -> Match 2 of 2, then close search bar
        await evalJs(`(() => { document.querySelector('[data-chat-search-nav="next"]')?.click(); })()`);
        await new Promise((r) => setTimeout(r, 100));
        const nextLbl = await evalJs(`document.querySelector('#chat-search-nav-bar .chat-search-nav-label')?.textContent || ''`);
        assert.strictEqual(nextLbl, 'Match 2 of 2');
        await evalJs(`(() => { document.querySelector('[data-chat-search-nav="latest"]')?.click(); })()`);
        await new Promise((r) => setTimeout(r, 200));
        const afterLatest = await evalJs(`({
          barHidden: Boolean(document.getElementById('chat-search-nav-bar')?.hidden),
          hasTailTurn: (document.getElementById('chat-stream')?.textContent || '').includes('Latest turn without keyword')
        })`);
        assert.strictEqual(afterLatest.barHidden, true);
        assert.strictEqual(afterLatest.hasTailTurn, true);

        // Command Palette ⌘K candidate pool >20 check + Mentioned band
        await evalJs(`(() => {
          document.getElementById('open-cmd-palette')?.click();
          const ci = document.getElementById('cmd-input');
          ci.value = 'BeyondTwentyDeepMatch';
          ci.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await new Promise((r) => setTimeout(r, 150));
        const cmdBeyond20 = await evalJs(`Boolean(document.querySelector('#cmd-results [data-cmd-thread="s37-beyond20"]'))`);
        assert.strictEqual(cmdBeyond20, true, 'Command Palette must find session beyond row index 20');
        await evalJs(`(() => { document.getElementById('cmd-close')?.click(); })()`);

        // Mobile 390x844 Sessions zero horizontal overflow check
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        await evalJs(`(() => {
          document.querySelector('[data-tab="sessions"]')?.click();
          const si = document.getElementById('sess-search-input');
          si.value = 'zenithmarker';
          si.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await new Promise((r) => setTimeout(r, 320));
        const mobDiag = await evalJs(`(() => ({
          hitCards: document.querySelectorAll('#sessions-full-list .mobile-search-hit-card').length,
          scrollW: document.documentElement.scrollWidth,
          innerW: window.innerWidth,
          titles: document.querySelectorAll('#sessions-full-list [title]').length
        }))()`);
        assert.ok(mobDiag.hitCards >= 2, `Mobile Mentioned cards missing: ${JSON.stringify(mobDiag)}`);
        assert.ok(mobDiag.scrollW <= 390, `Mobile horizontal overflow at 390px: ${mobDiag.scrollW}`);
        assert.strictEqual(mobDiag.titles, 0);

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
        console.log('[PASS] Adversarial #37: v117 session content search (desktop sidebar, mobile 390px, Cmd+K >20 pool, output pill, offline note, windowed jump bar & TreeWalker mark) verified');
      } finally {
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.customBridgeUrl = '';
          prefs.sidebarFilter = 'all';
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          for (const id of ['ide-sidebar-search', 'sess-search-input']) {
            const el = document.getElementById(id);
            if (el && el.value) {
              el.value = '';
              el.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }
          return true;
        })()`).catch(() => {});
        srv.mockStatePayload = null;
        srv.mockSearchHandler = null;
        srv.mockThreadHandler = null;
      }
    }

    // -------------------------------------------------------------------------
    // Adversarial #38: v118 Collapsed Group & Ungrouped Working-Sessions Badge
    // -------------------------------------------------------------------------
    {
      const nodeCrypto38 = require('crypto');
      const workSockets = new Set();
      const now38 = Date.now();
      const workRows = [
        {
          id: 'w38-grp-agy-run',
          key: 'antigravity:w38-grp-agy-run',
          deviceId: 'w38-dev-local',
          provider: 'antigravity',
          title: 'AGY Running In Group',
          status: 'working',
          dot: 'running',
          group: 'grp-w38-a',
          open: true,
          pinned: true,
          pinnedAt: now38 - 5000,
          pinUpdatedAt: now38 - 5000,
          at: now38 - 2000
        },
        {
          id: 'w38-grp-wait',
          key: 'claude:w38-grp-wait',
          deviceId: 'w38-dev-local',
          provider: 'claude',
          title: 'Claude Waiting In Group',
          status: 'waiting',
          dot: 'waiting',
          group: 'grp-w38-a',
          open: true,
          pendingQuestion: { questions: [{ id: 'q38', question: 'Confirm?' }] },
          at: now38 - 4000
        },
        {
          id: 'w38-grp-idle',
          key: 'claude:w38-grp-idle',
          deviceId: 'w38-dev-local',
          provider: 'claude',
          title: 'Claude Idle In Group',
          status: 'completed',
          dot: 'idle',
          group: 'grp-w38-a',
          open: false,
          at: now38 - 5000
        },
        {
          id: 'w38-grp-offline',
          key: 'claude:w38-grp-offline',
          deviceId: 'w38-dev-offline',
          provider: 'claude',
          title: 'Offline Peer Working',
          status: 'working',
          dot: 'running',
          group: 'grp-w38-a',
          open: false,
          at: now38 - 6000
        },
        {
          id: 'w38-ug-claude-run',
          key: 'claude:w38-ug-claude-run',
          deviceId: 'w38-dev-local',
          provider: 'claude',
          title: 'Claude Working Ungrouped',
          status: 'working',
          dot: 'running',
          open: true,
          at: now38 - 1000
        },
        {
          id: 'w38-ug-bg-run',
          key: 'antigravity:w38-ug-bg-run',
          deviceId: 'w38-dev-local',
          provider: 'antigravity',
          title: 'AGY Bg Task Ungrouped',
          status: 'completed',
          dot: 'idle',
          bgRunningCount: 1,
          bgTasks: [{ id: 'bg38', state: 'running', summary: 'build', startedAt: now38 - 5000 }],
          open: true,
          at: now38 - 3000
        },
        {
          id: 'w38-ug-idle',
          key: 'claude:w38-ug-idle',
          deviceId: 'w38-dev-local',
          provider: 'claude',
          title: 'Closed Idle Ungrouped',
          status: 'completed',
          dot: 'closed',
          open: false,
          at: now38 - 60000
        },
        {
          id: 'w38-arc-working',
          key: 'claude:w38-arc-working',
          deviceId: 'w38-dev-local',
          provider: 'claude',
          title: 'Archived Stale Working',
          status: 'working',
          dot: 'running',
          archived: true,
          open: false,
          at: now38 - 90000
        }
      ];

      const encodeWorkWsFrame = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) header = Buffer.from([0x81, len]);
        else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        return Buffer.concat([header, payload]);
      };
      const sendWorkWsJson = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodeWorkWsFrame(obj));
        return true;
      };

      const workWsServer = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      workWsServer.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) { socket.destroy(); return; }
        const accept = nodeCrypto38
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
        );
        workSockets.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendWorkWsJson(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'w38-dev-local', name: 'Work Local PC', role: 'host' },
                devices: [
                  { id: 'w38-dev-local', name: 'Work Local PC', online: true, local: true },
                  { id: 'w38-dev-offline', name: 'Work Offline PC', online: false, local: false }
                ],
                state: {
                  generatedAt: now38,
                  device: { id: 'w38-dev-local', name: 'Work Local PC' },
                  groups: [
                    { id: 'grp-w38-a', name: 'Very Long Project Group Name Truncating Cleanly Beside Badges', color: 'blue', collapsed: false }
                  ],
                  rows: workRows.map((r) => ({ ...r }))
                }
              });
            }
          }
        });
        socket.on('close', () => workSockets.delete(socket));
        socket.on('error', () => workSockets.delete(socket));
      });

      const workPort = await new Promise((resolve) => workWsServer.listen(0, '127.0.0.1', () => resolve(workWsServer.address().port)));
      const waitWorkCond = async (fn, desc, timeoutMs = 4500) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (await fn()) return true;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Timed out waiting for: ${desc}`);
      };

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs.disconnectAll();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            collapsedSessionGroups: { 'grp-w38-a': false, ungrouped: false, archived: true }
          }));
          location.reload();
          return true;
        })()`);
        await waitWorkCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #38 clean boot reload committed'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${workPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitWorkCond(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-tree-row[data-ide-open-session="w38-grp-agy-run"]'))`),
          'Adversarial #38 desktop expanded rows rendered'
        );

        // 1. Expanded groups + collapsed Archived must render 0 work badges
        const expandedCheck = await evalJs(`({
          ideBadges: document.querySelectorAll('#ide-sidebar-tree .ide-group-work-badge').length,
          arcBadges: document.querySelectorAll('#ide-sidebar-tree [data-ide-group="archived"] .ide-group-work-badge').length
        })`);
        assert.strictEqual(expandedCheck.ideBadges, 0, 'Expanded groups and collapsed Archived must render 0 .ide-group-work-badge');
        assert.strictEqual(expandedCheck.arcBadges, 0);

        // 2. Collapse grp-w38-a (1 active, 1 waiting, 1 offline peer) & ungrouped (2 active) -> badges 1 & 2, slot order work before pin
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-w38-a"]')?.click();
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="ungrouped"]')?.click();
          return true;
        })()`);
        await waitWorkCond(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge'))`),
          'Collapsed grp-w38-a shows .ide-group-work-badge'
        );
        const collapsedIdeCheck = await evalJs(`(() => {
          const grpEl = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"]');
          const ugEl = document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]');
          const grpWork = grpEl?.querySelector('.ide-group-work-badge');
          const grpPin = grpEl?.querySelector('.ide-group-pin-badge');
          const ugWork = ugEl?.querySelector('.ide-group-work-badge');
          const grpBtnChildren = [...(grpEl?.querySelector('.ide-tree-group-btn')?.children || [])];
          const workSlotIdx = grpBtnChildren.indexOf(grpEl?.querySelector('.ide-group-work-slot'));
          const pinSlotIdx = grpBtnChildren.indexOf(grpEl?.querySelector('.ide-group-pin-slot'));
          const grpName = grpEl?.querySelector('.ide-tree-group-name');
          return {
            grpText: grpWork?.textContent?.trim() || '',
            grpTip: grpWork?.dataset?.microTip || '',
            grpAria: grpWork?.getAttribute('aria-label') || '',
            grpPinText: grpPin?.textContent?.trim() || '',
            ugText: ugWork?.textContent?.trim() || '',
            ugTip: ugWork?.dataset?.microTip || '',
            workBeforePin: workSlotIdx >= 0 && pinSlotIdx > workSlotIdx,
            grpTruncates: Boolean(grpName && grpName.scrollWidth > grpName.clientWidth),
            sideOverflowX: document.getElementById('ide-explorer-sidebar')?.scrollWidth > document.getElementById('ide-explorer-sidebar')?.clientWidth,
            arcBadges: document.querySelectorAll('#ide-sidebar-tree [data-ide-group="archived"] .ide-group-work-badge').length
          };
        })()`);
        assert.strictEqual(collapsedIdeCheck.grpText, '1');
        assert.strictEqual(collapsedIdeCheck.grpTip, '1 session running');
        assert.strictEqual(collapsedIdeCheck.grpAria, '1 session running');
        assert.strictEqual(collapsedIdeCheck.grpPinText, '1');
        assert.strictEqual(collapsedIdeCheck.ugText, '2');
        assert.strictEqual(collapsedIdeCheck.ugTip, '2 sessions running');
        assert.strictEqual(collapsedIdeCheck.workBeforePin, true, '.ide-group-work-slot must sit before .ide-group-pin-slot');
        assert.strictEqual(collapsedIdeCheck.grpTruncates, true, 'Long group name must truncate cleanly beside work + pin badges');
        assert.strictEqual(collapsedIdeCheck.sideOverflowX, false, 'Desktop sidebar must have 0px horizontal overflow');
        assert.strictEqual(collapsedIdeCheck.arcBadges, 0, 'Archived sessions header must never show work badge');

        // 3. Hover group header first so .ide-tree-group-acts expands, then hover .ide-group-work-badge -> #ide-micro-tip opens, rowPatch 1 -> 2 refreshes tip live, rowPatch 2 -> 0 removes badge & dismisses tip
        const hdrPt = await evalJs(`(() => {
          const h = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-tree-group-hdr');
          h?.scrollIntoView({ block: 'center' });
          const r = h?.getBoundingClientRect();
          return r ? { cx: Math.round(r.left + 28), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(hdrPt);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await new Promise((r) => setTimeout(r, 30));
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hdrPt.cx, y: hdrPt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 60));
        const badgePt = await evalJs(`(() => {
          const b = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge');
          const r = b?.getBoundingClientRect();
          return r ? { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(badgePt);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: badgePt.cx, y: badgePt.cy }, sessionId);
        try {
          await waitWorkCond(
            () => evalJs(`!document.getElementById('ide-micro-tip')?.hidden && document.getElementById('ide-micro-tip')?.textContent === '1 session running'`),
            '#ide-micro-tip opens on .ide-group-work-badge hover'
          );
        } catch (err) {
          const diag = await evalJs(`(() => {
            const tip = document.getElementById('ide-micro-tip');
            const hit = document.elementFromPoint(${badgePt.cx}, ${badgePt.cy});
            return {
              badgePt: ${JSON.stringify(badgePt)},
              hoverFine: window.matchMedia('(hover: hover) and (pointer: fine)').matches,
              tipHidden: tip?.hidden,
              tipText: tip?.textContent || '',
              hitClass: hit?.className || '',
              hitClosestMicro: hit?.closest?.('[data-micro-tip]')?.dataset?.microTip || ''
            };
          })()`).catch(() => null);
          throw new Error(`${err.message} | diag=${JSON.stringify(diag)}`);
        }
        const ts38Patch1 = Date.now() + 5000;
        for (const s of workSockets) {
          sendWorkWsJson(s, {
            type: 'rowPatch',
            deviceId: 'w38-dev-local',
            seq: 2,
            generatedAt: ts38Patch1,
            upserts: [
              { ...workRows[2], status: 'working', dot: 'running', open: true, at: ts38Patch1 }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitWorkCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge')?.textContent?.trim() === '2'`),
          'rowPatch updates collapsed grp-w38-a work badge from 1 -> 2'
        );
        const liveTipAfterBump = await evalJs(`({
          hidden: document.getElementById('ide-micro-tip')?.hidden,
          text: document.getElementById('ide-micro-tip')?.textContent || ''
        })`);
        assert.strictEqual(liveTipAfterBump.hidden, false);
        assert.strictEqual(liveTipAfterBump.text, '2 sessions running', 'Hovered #ide-micro-tip must update live from 1 -> 2 sessions running');

        const ts38Patch2 = ts38Patch1 + 5000;
        for (const s of workSockets) {
          sendWorkWsJson(s, {
            type: 'rowPatch',
            deviceId: 'w38-dev-local',
            seq: 3,
            generatedAt: ts38Patch2,
            upserts: [
              { ...workRows[0], status: 'completed', dot: 'idle', open: false, at: ts38Patch2 },
              { ...workRows[2], status: 'completed', dot: 'idle', open: false, at: ts38Patch2 }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitWorkCond(
          () => evalJs(`document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge').length === 0`),
          'rowPatch completing all sessions hides .ide-group-work-badge'
        );
        const tipAfterZero = await evalJs(`Boolean(document.getElementById('ide-micro-tip')?.hidden)`);
        assert.strictEqual(tipAfterZero, true, 'Hiding hovered .ide-group-work-badge must dismiss #ide-micro-tip');

        // Live stream_delta start ('working') and completion ('done') while on chat tab (both non-selected & selectedThreadId) must update collapsed badge immediately
        for (const selectTarget of [false, true]) {
          if (selectTarget) {
            await evalJs(`(() => {
              document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-w38-a"]')?.click();
              document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="w38-grp-idle"]')?.click();
              document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-w38-a"]')?.click();
              return true;
            })()`);
          }
          for (const s of workSockets) {
            sendWorkWsJson(s, {
              type: 'stream_delta',
              threadId: 'w38-grp-idle',
              provider: 'claude',
              runId: `run38-${selectTarget ? 'sel' : 'bg'}`,
              status: 'working',
              fullText: 'Streaming inside collapsed group...'
            });
          }
          await waitWorkCond(
            () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge')?.textContent?.trim() === '1'`),
            `stream_delta working (selected=${selectTarget}) updates collapsed grp-w38-a badge to 1`
          );
          for (const s of workSockets) {
            sendWorkWsJson(s, {
              type: 'stream_delta',
              threadId: 'w38-grp-idle',
              provider: 'claude',
              runId: `run38-${selectTarget ? 'sel' : 'bg'}`,
              status: 'done',
              fullText: 'Finished inside collapsed group.'
            });
          }
          await waitWorkCond(
            () => evalJs(`document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge').length === 0`),
            `stream_delta done (selected=${selectTarget}) clears collapsed grp-w38-a badge`
          );
        }

        // Re-activate 1 running session in grp-w38-a and click badge to expand group
        const ts38Patch3 = ts38Patch2 + 5000;
        for (const s of workSockets) {
          sendWorkWsJson(s, {
            type: 'rowPatch',
            deviceId: 'w38-dev-local',
            seq: 4,
            generatedAt: ts38Patch3,
            upserts: [{ ...workRows[0], status: 'working', dot: 'running', open: true, at: ts38Patch3 }],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitWorkCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge')?.textContent?.trim() === '1'`),
          'Re-activated running session restores .ide-group-work-badge'
        );
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge')?.click()`);
        await waitWorkCond(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree [data-ide-group="grp-w38-a"]')?.classList.contains('collapsed')`),
          'Clicking .ide-group-work-badge expands group'
        );
        assert.strictEqual(
          await evalJs(`document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-w38-a"] .ide-group-work-badge').length`),
          0
        );
        // Re-collapse grp-w38-a for Mobile Sessions check
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-w38-a"]')?.click()`);

        // 4. Mobile 390x844 Sessions view (dark & light themes, simultaneous work + pin + Archive closed (N) + 0px overflow)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        await evalJs(`document.querySelector('[data-tab="sessions"]')?.click()`);
        await waitWorkCond(
          () => evalJs(`Boolean(document.querySelector('#view-sessions [data-session-group="ungrouped"] .group-work-badge'))`),
          'Mobile Sessions collapsed Ungrouped renders .group-work-badge'
        );
        for (const theme of ['dark', 'light']) {
          const mobWork = await evalJs(`(() => {
            document.documentElement.setAttribute('data-theme', '${theme}');
            const grpBadge = document.querySelector('#view-sessions [data-session-group="grp-w38-a"] .group-work-badge');
            const ugBadge = document.querySelector('#view-sessions [data-session-group="ungrouped"] .group-work-badge');
            const ugPinOrArch = document.querySelector('#view-sessions [data-session-group="ungrouped"] [data-group-act="archive-closed"]');
            const toggleKids = [...(document.querySelector('#view-sessions [data-session-group="grp-w38-a"] .session-group-toggle')?.children || [])];
            const wIdx = toggleKids.indexOf(grpBadge);
            const pIdx = toggleKids.indexOf(document.querySelector('#view-sessions [data-session-group="grp-w38-a"] .group-pin-badge'));
            const cIdx = toggleKids.indexOf(document.querySelector('#view-sessions [data-session-group="grp-w38-a"] .group-count-pill'));
            const res = {
              grpText: grpBadge?.textContent?.trim() || '',
              grpTip: grpBadge?.dataset?.microTip || '',
              ugText: ugBadge?.textContent?.trim() || '',
              ugTip: ugBadge?.dataset?.microTip || '',
              hasArchiveBtn: Boolean(ugPinOrArch),
              orderOk: wIdx >= 0 && pIdx > wIdx && cIdx > pIdx,
              badgeColor: ugBadge ? getComputedStyle(ugBadge).color : '',
              overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            };
            document.documentElement.setAttribute('data-theme', 'dark');
            return res;
          })()`);
          assert.strictEqual(mobWork.grpText, '1');
          assert.strictEqual(mobWork.grpTip, '1 session running');
          assert.strictEqual(mobWork.ugText, '2');
          assert.strictEqual(mobWork.ugTip, '2 sessions running');
          assert.strictEqual(mobWork.hasArchiveBtn, true, 'Collapsed Ungrouped must keep Archive closed button alongside work badge');
          assert.strictEqual(mobWork.orderOk, true, 'Mobile toggle must render work -> pin -> count order');
          assert.strictEqual(mobWork.overflowX, 0, `Mobile ${theme} must have 0px horizontal overflow with simultaneous badges & long title`);
          if (theme === 'light') {
            assert.strictEqual(mobWork.badgeColor, 'rgb(31, 138, 91)', 'Light theme .group-work-badge must use --emerald (#1F8A5B)');
          }
        }

        // 5. v117 -> v118 localStorage upgrade continuity + light IDE contrast check
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            collapsedSessionGroups: { ungrouped: true }
          }));
          location.reload();
          return true;
        })()`);
        await waitWorkCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #38 v117->v118 reload committed'
        );
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${workPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitWorkCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-work-badge')?.textContent?.trim() === '2'`),
          'v117->v118 reload preserves collapsed Ungrouped working badge'
        );
        const ideLightColor = await evalJs(`(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          const c = getComputedStyle(document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-work-badge')).color;
          document.documentElement.setAttribute('data-theme', 'dark');
          return c;
        })()`);
        assert.strictEqual(ideLightColor, 'rgb(31, 138, 91)', 'Light theme .ide-group-work-badge must use --emerald (#1F8A5B)');

        console.log('[PASS] Adversarial #38: v118 collapsed custom group & Ungrouped working-sessions badge (desktop + mobile 390px + live rowPatch + micro-tip + exclusions + v117->v118 continuity) verified');
      } finally {
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of workSockets) { try { s.destroy(); } catch {} }
        try { workWsServer.closeAllConnections?.(); } catch {}
        await new Promise((r) => workWsServer.close(r));
      }
    }

    // ---- Adversarial #39: Phase 2 Encrypted Fleet Setup QR Generator, Memory E2EE zero-knowledge derivation & 390px layout ----
    {
      const edgeKey39 = 'd'.repeat(64);
      const nodeCrypto = require('node:crypto');
      const expectedAuthToken39 = nodeCrypto.createHash('sha256').update(`theo-edge-v1:${edgeKey39}`).digest('hex');
      const expectedPrivKey39 = nodeCrypto.createHash('sha256').update(`theo-memory-priv-v1:${edgeKey39}`).digest('hex');
      const mockSecrets39 = {
        theo: 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43UOV3HO6DZPI======',
        planner: 'KRUGKIDROVUWG2ZAMJZG653OEBTG66BANJ2W24DTEBXXMZLS',
        memory: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
        fitness: 'NB2W45DFOIZA====NB2W45DFOIZA====NB2W45DFOIZA===='
      };
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
      const enrollRes39 = await evalJs(`(async () => {
        const prevPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ ...prevPrefs, edgeAccessKey: ${JSON.stringify(edgeKey39)}, edgeRelayUrl: 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws' }));
        window.__THEO_ALLOW_PAIR_MOCK_FETCH = true;
        const origFetch = window.fetch;
        let enrolledSentAuth = '';
        let enrollReqBody = null;
        let revokeCalled = false;
        let postRevokeStatusDone = false;
        let enrolledNow = false;
        window.fetch = async (url, init) => {
          const u = String(url);
          if (u.endsWith('/pair/totp-status')) {
            if (revokeCalled) postRevokeStatusDone = true;
            return new Response(JSON.stringify({
              ok: true,
              enrolled: enrolledNow,
              allEnrolled: enrolledNow,
              fitnessReady: true,
              apps: {
                theo: { enrolled: enrolledNow, enrollGen: enrolledNow ? 1 : 0 },
                planner: { enrolled: enrolledNow, enrollGen: enrolledNow ? 1 : 0 },
                memory: { enrolled: enrolledNow, enrollGen: enrolledNow ? 1 : 0 },
                fitness: { enrolled: enrolledNow, enrollGen: enrolledNow ? 1 : 0 }
              }
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
          if (u.endsWith('/pair/totp-enroll')) {
            const h = init?.headers;
            enrolledSentAuth = (h && typeof h.get === 'function') ? (h.get('Authorization') || '') : (h?.Authorization || '');
            enrollReqBody = JSON.parse(init?.body || '{}');
            enrolledNow = true;
            return new Response(JSON.stringify({
              ok: true,
              fitnessReady: true,
              entries: [
                { id: 'theo', secret: ${JSON.stringify(mockSecrets39.theo)} },
                { id: 'planner', secret: ${JSON.stringify(mockSecrets39.planner)} },
                { id: 'memory', secret: ${JSON.stringify(mockSecrets39.memory)} },
                { id: 'fitness', secret: ${JSON.stringify(mockSecrets39.fitness)} }
              ]
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
          if (u.endsWith('/pair/totp-revoke')) {
            revokeCalled = true;
            enrolledNow = false;
            return new Response(JSON.stringify({ ok: true, revoked: ['theo', 'planner', 'memory', 'fitness'] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
          }
          return origFetch(url, init);
        };
        try {
          const pairTok = btoa(JSON.stringify({ v: 1, r: 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws', e: ${JSON.stringify(edgeKey39)}, u: '', k: '', p: 4318 }))
            .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
          location.hash = '#pair=' + pairTok;
          await new Promise((r) => setTimeout(r, 80));
          document.querySelector('.dock-btn[data-tab="analytics"]')?.click();
          for (let i = 0; i < 20; i++) {
            const vOk = document.getElementById('view-analytics')?.classList.contains('active');
            const b = document.getElementById('btn-gen-fleet-qr');
            if (vOk && b && !b.disabled) break;
            await new Promise((r) => setTimeout(r, 50));
          }
          const genBtn = document.getElementById('btn-gen-fleet-qr');
          if (!genBtn || genBtn.disabled) throw new Error('Missing or disabled #btn-gen-fleet-qr in Settings');
          genBtn.click();
          for (let i = 0; i < 40; i++) {
            if (document.getElementById('fleet-setup-passcode')) break;
            await new Promise((r) => setTimeout(r, 50));
          }
          const passText = (document.getElementById('fleet-setup-passcode')?.textContent || '').replace(/\\D+/g, '');
          const svgMarkup = document.querySelector('.fleet-qr-frame svg')?.outerHTML || '';
          const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          let copiedUri = '';
          const origWrite = navigator.clipboard?.writeText?.bind(navigator.clipboard);
          navigator.clipboard.writeText = async (t) => { copiedUri = t; };
          document.getElementById('btn-copy-fleet-uri')?.click();
          await new Promise((r) => setTimeout(r, 40));
          if (origWrite) navigator.clipboard.writeText = origWrite;

          document.getElementById('btn-hide-fleet-qr')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const panelHiddenOnHideBtn = !document.querySelector('.fleet-qr-panel');

          document.getElementById('btn-revoke-fleet-totp')?.click();
          for (let i = 0; i < 40; i++) {
            if (revokeCalled && postRevokeStatusDone && !document.querySelector('.fleet-qr-panel') && !document.getElementById('btn-revoke-fleet-totp')) break;
            await new Promise((r) => setTimeout(r, 25));
          }
          const panelGoneAfterRevoke = !document.querySelector('.fleet-qr-panel');
          return {
            enrolledSentAuth,
            enrollBodyKeys: Object.keys(enrollReqBody || {}),
            passText,
            svgHasViewBox: /viewBox="0 0 \\d+ \\d+"/.test(svgMarkup),
            svgHasBgRect: svgMarkup.includes('fill="#FFFFFF"'),
            svgHasPath: svgMarkup.includes('<path d="M'),
            overflowX,
            copiedUri,
            panelHiddenOnHideBtn,
            revokeCalled,
            panelGoneAfterRevoke
          };
        } finally {
          window.fetch = origFetch;
          window.__THEO_ALLOW_PAIR_MOCK_FETCH = false;
        }
      })()`);

      assert.strictEqual(
        enrollRes39.enrolledSentAuth,
        `Bearer ${expectedAuthToken39}`,
        'Enroll must authenticate with SHA-256 authToken Bearer'
      );
      assert.strictEqual(enrollRes39.enrollBodyKeys.includes('e2eeKeyHex'), false, 'THEO must NEVER send E2EE key to relay');
      assert.strictEqual(enrollRes39.enrollBodyKeys.includes('privateKeyHex'), false, 'THEO must NEVER send private key to relay');
      assert.ok(/^\d{6}$/.test(enrollRes39.passText), 'Setup passcode must be 6 digits');
      assert.strictEqual(enrollRes39.svgHasViewBox, true, 'QR SVG must have viewBox');
      assert.strictEqual(enrollRes39.svgHasBgRect, true, 'QR SVG must include white background rect');
      assert.strictEqual(enrollRes39.svgHasPath, true, 'Pure-JS QR encoder must render valid SVG <path>');
      assert.strictEqual(enrollRes39.overflowX, 0, 'Fleet QR Setup card must have 0px horizontal overflow at 390x844');
      assert.ok(enrollRes39.copiedUri.startsWith('bhfauth://enroll?e='), 'Encrypted setup URI must use bhfauth://enroll?e=');
      assert.strictEqual(enrollRes39.copiedUri.includes(edgeKey39), false, 'Encrypted URI must not leak plaintext edgeAccessKey');
      assert.strictEqual(enrollRes39.panelHiddenOnHideBtn, true, 'Hide QR button must clear QR panel and passcode');
      assert.strictEqual(enrollRes39.revokeCalled, true);
      assert.strictEqual(enrollRes39.panelGoneAfterRevoke, true);

      // Decrypt the generated bhfauth://enroll?e=... URI in Node using exact AuthCrypto binary spec
      const u39 = new URL(enrollRes39.copiedUri);
      const outer39 = Buffer.from(u39.searchParams.get('e'), 'base64url');
      assert.strictEqual(outer39[0], 0x01);
      const salt39 = outer39.subarray(1, 17);
      const iv39 = outer39.subarray(17, 29);
      const ctAndTag39 = outer39.subarray(29);
      const tag39 = ctAndTag39.subarray(ctAndTag39.length - 16);
      const ct39 = ctAndTag39.subarray(0, ctAndTag39.length - 16);
      const derivedKey39 = nodeCrypto.pbkdf2Sync(enrollRes39.passText, salt39, 310000, 32, 'sha256');
      const dec39 = nodeCrypto.createDecipheriv('aes-256-gcm', derivedKey39, iv39);
      dec39.setAAD(Buffer.from('bhf-auth-fleet-e1', 'utf8'));
      dec39.setAuthTag(tag39);
      const plain39 = Buffer.concat([dec39.update(ct39), dec39.final()]);
      assert.strictEqual(plain39[0], 0x01);
      assert.strictEqual(plain39[1], 4);
      let off39 = 2;
      const appMap39 = { 1: 'theo', 2: 'planner', 3: 'memory', 4: 'fitness' };
      const parsedEntries39 = {};
      for (let i = 0; i < plain39[1]; i++) {
        const appKey = appMap39[plain39[off39++]];
        const secLen = plain39[off39++];
        off39 += secLen;
        const flags = plain39[off39++];
        let e2eeHex = '';
        if (flags & 1) {
          e2eeHex = plain39.subarray(off39, off39 + 32).toString('hex');
          off39 += 32;
        }
        parsedEntries39[appKey] = { secLen, e2eeHex };
      }
      assert.strictEqual(off39, plain39.length, 'Binary fleet bundle must parse cleanly with no trailing bytes');
      assert.ok(parsedEntries39.theo && parsedEntries39.planner && parsedEntries39.memory && parsedEntries39.fitness);
      assert.strictEqual(parsedEntries39.memory.e2eeHex, expectedPrivKey39, 'Memory entry in Fleet QR must carry exact sha256(theo-memory-priv-v1:edgeKey)');
      console.log('[PASS] Adversarial #39: Phase 2 Encrypted Fleet Setup QR SVG + AuthCrypto binary roundtrip + zero-knowledge Memory E2EE verified');
    }

    // -------------------------------------------------------------------------
    // Adversarial #40: v121 Collapsed Group & Ungrouped Unread-Sessions Badge
    // -------------------------------------------------------------------------
    {
      const nodeCrypto40 = require('crypto');
      const unreadSockets = new Set();
      const now40 = Date.now();
      const unreadRows = [
        {
          id: 'u40-grp-run-unread',
          key: 'antigravity:u40-grp-run-unread',
          deviceId: 'u40-dev-local',
          provider: 'antigravity',
          title: 'AGY Running Also Unread',
          status: 'working',
          dot: 'running',
          unread: true,
          group: 'grp-u40-a',
          open: true,
          pinned: true,
          pinnedAt: now40 - 5000,
          pinUpdatedAt: now40 - 5000,
          at: now40 - 2000
        },
        {
          id: 'u40-grp-unread-1',
          key: 'claude:u40-grp-unread-1',
          deviceId: 'u40-dev-local',
          provider: 'claude',
          title: 'Claude Unread In Group',
          status: 'completed',
          dot: 'unread',
          unread: true,
          group: 'grp-u40-a',
          open: true,
          at: now40 - 3000
        },
        {
          id: 'u40-grp-wait-unread',
          key: 'claude:u40-grp-wait-unread',
          deviceId: 'u40-dev-local',
          provider: 'claude',
          title: 'Waiting Question Unread',
          status: 'waiting',
          dot: 'waiting',
          unread: true,
          group: 'grp-u40-a',
          open: true,
          pendingQuestion: { questions: [{ id: 'q40', question: 'Proceed?' }] },
          at: now40 - 4000
        },
        {
          id: 'u40-grp-held-unread',
          key: 'claude:u40-grp-held-unread',
          deviceId: 'u40-dev-local',
          provider: 'claude',
          title: 'Held Unread Excluded',
          status: 'completed',
          dot: 'queued',
          unread: true,
          releaseHold: 'waiting',
          group: 'grp-u40-a',
          open: true,
          at: now40 - 4500
        },
        {
          id: 'u40-grp-idle-read',
          key: 'antigravity:u40-grp-idle-read',
          deviceId: 'u40-dev-local',
          provider: 'antigravity',
          title: 'AGY Read Idle In Group',
          status: 'completed',
          dot: 'idle',
          unread: false,
          group: 'grp-u40-a',
          open: true,
          at: now40 - 5500
        },
        {
          id: 'u40-ug-unread-1',
          key: 'claude:u40-ug-unread-1',
          deviceId: 'u40-dev-local',
          provider: 'claude',
          title: 'Claude Unread Ungrouped',
          status: 'completed',
          dot: 'unread',
          unread: true,
          open: true,
          at: now40 - 1500
        },
        {
          id: 'u40-ug-offline-unread',
          key: 'antigravity:u40-ug-offline-unread',
          deviceId: 'u40-dev-offline',
          provider: 'antigravity',
          title: 'Offline Peer Unread Ungrouped',
          status: 'completed',
          dot: 'unread',
          unread: true,
          open: false,
          at: now40 - 2500
        },
        {
          id: 'u40-ug-idle',
          key: 'claude:u40-ug-idle',
          deviceId: 'u40-dev-local',
          provider: 'claude',
          title: 'Closed Idle Ungrouped',
          status: 'completed',
          dot: 'closed',
          unread: false,
          open: false,
          at: now40 - 60000
        },
        {
          id: 'u40-arc-unread',
          key: 'claude:u40-arc-unread',
          deviceId: 'u40-dev-local',
          provider: 'claude',
          title: 'Archived Unread Excluded',
          status: 'completed',
          dot: 'unread',
          unread: true,
          archived: true,
          open: false,
          at: now40 - 90000
        }
      ];

      const encodeUnreadWsFrame = (obj) => {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) header = Buffer.from([0x81, len]);
        else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        return Buffer.concat([header, payload]);
      };
      const sendUnreadWsJson = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        sock.write(encodeUnreadWsFrame(obj));
        return true;
      };

      const unreadWsServer = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      unreadWsServer.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) { socket.destroy(); return; }
        const accept = nodeCrypto40
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
        );
        unreadSockets.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendUnreadWsJson(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'u40-dev-local', name: 'Unread Local PC', role: 'host' },
                devices: [
                  { id: 'u40-dev-local', name: 'Unread Local PC', online: true, local: true },
                  { id: 'u40-dev-offline', name: 'Unread Offline PC', online: false, local: false }
                ],
                state: {
                  generatedAt: now40,
                  device: { id: 'u40-dev-local', name: 'Unread Local PC' },
                  groups: [
                    { id: 'grp-u40-a', name: 'Very Long Project Group Name Truncating Cleanly Beside Unread Badges', color: 'blue', collapsed: false }
                  ],
                  rows: unreadRows.map((r) => ({ ...r }))
                }
              });
            }
          }
        });
        socket.on('close', () => unreadSockets.delete(socket));
        socket.on('error', () => unreadSockets.delete(socket));
      });

      const unreadPort = await new Promise((resolve) => unreadWsServer.listen(0, '127.0.0.1', () => resolve(unreadWsServer.address().port)));
      const waitUnreadCond = async (fn, desc, timeoutMs = 4500) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (await fn()) return true;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Timed out waiting for: ${desc}`);
      };

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs.disconnectAll();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            collapsedSessionGroups: { 'grp-u40-a': false, ungrouped: false, archived: true }
          }));
          location.reload();
          return true;
        })()`);
        await waitUnreadCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #40 clean boot reload committed'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${unreadPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitUnreadCond(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-tree-row[data-ide-open-session="u40-grp-unread-1"]'))`),
          'Adversarial #40 desktop expanded rows rendered'
        );

        // 1. Expanded groups + collapsed Archived must render 0 unread badges
        const expandedU = await evalJs(`({
          ideBadges: document.querySelectorAll('#ide-sidebar-tree .ide-group-unread-badge').length,
          arcBadges: document.querySelectorAll('#ide-sidebar-tree [data-ide-group="archived"] .ide-group-unread-badge').length
        })`);
        assert.strictEqual(expandedU.ideBadges, 0, 'Expanded groups and collapsed Archived must render 0 .ide-group-unread-badge');
        assert.strictEqual(expandedU.arcBadges, 0);

        // 2. Collapse grp-u40-a (1 running, 1 unread, 1 pin) & ungrouped (2 unread incl. offline peer) -> slot order work -> unread -> pin
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-u40-a"]')?.click();
          document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="ungrouped"]')?.click();
          return true;
        })()`);
        await waitUnreadCond(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge'))`),
          'Collapsed grp-u40-a shows .ide-group-unread-badge'
        );
        const collapsedUCheck = await evalJs(`(() => {
          const grpEl = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"]');
          const ugEl = document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]');
          const grpWork = grpEl?.querySelector('.ide-group-work-badge');
          const grpUnread = grpEl?.querySelector('.ide-group-unread-badge');
          const grpPin = grpEl?.querySelector('.ide-group-pin-badge');
          const ugUnread = ugEl?.querySelector('.ide-group-unread-badge');
          const grpBtnChildren = [...(grpEl?.querySelector('.ide-tree-group-btn')?.children || [])];
          const wIdx = grpBtnChildren.indexOf(grpEl?.querySelector('.ide-group-work-slot'));
          const uIdx = grpBtnChildren.indexOf(grpEl?.querySelector('.ide-group-unread-slot'));
          const pIdx = grpBtnChildren.indexOf(grpEl?.querySelector('.ide-group-pin-slot'));
          const grpName = grpEl?.querySelector('.ide-tree-group-name');
          return {
            grpWorkText: grpWork?.textContent?.trim() || '',
            grpUnreadText: grpUnread?.textContent?.trim() || '',
            grpUnreadTip: grpUnread?.dataset?.microTip || '',
            grpUnreadAria: grpUnread?.getAttribute('aria-label') || '',
            grpPinText: grpPin?.textContent?.trim() || '',
            ugUnreadText: ugUnread?.textContent?.trim() || '',
            ugUnreadTip: ugUnread?.dataset?.microTip || '',
            orderOk: wIdx >= 0 && uIdx > wIdx && pIdx > uIdx,
            grpTruncates: Boolean(grpName && grpName.scrollWidth > grpName.clientWidth),
            sideOverflowX: document.getElementById('ide-explorer-sidebar')?.scrollWidth > document.getElementById('ide-explorer-sidebar')?.clientWidth,
            arcBadges: document.querySelectorAll('#ide-sidebar-tree [data-ide-group="archived"] .ide-group-unread-badge').length
          };
        })()`);
        assert.strictEqual(collapsedUCheck.grpWorkText, '1');
        assert.strictEqual(collapsedUCheck.grpUnreadText, '1');
        assert.strictEqual(collapsedUCheck.grpUnreadTip, '1 unread session');
        assert.strictEqual(collapsedUCheck.grpUnreadAria, '1 unread session');
        assert.strictEqual(collapsedUCheck.grpPinText, '1');
        assert.strictEqual(collapsedUCheck.ugUnreadText, '2');
        assert.strictEqual(collapsedUCheck.ugUnreadTip, '2 unread sessions');
        assert.strictEqual(collapsedUCheck.orderOk, true, 'Desktop group slots must order work -> unread -> pin');
        assert.strictEqual(collapsedUCheck.grpTruncates, true, 'Long group name must truncate cleanly beside work + unread + pin badges');
        assert.strictEqual(collapsedUCheck.sideOverflowX, false, 'Desktop sidebar must have 0px horizontal overflow');
        assert.strictEqual(collapsedUCheck.arcBadges, 0, 'Archived sessions header must never show unread badge');

        // 3. Hover .ide-group-unread-badge -> #ide-micro-tip opens, rowPatch 1 -> 2 refreshes tip live, stream_delta working avoids double-count, rowPatch -> 0 dismisses tip
        const uHdrPt = await evalJs(`(() => {
          const h = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-tree-group-hdr');
          h?.scrollIntoView({ block: 'center' });
          const r = h?.getBoundingClientRect();
          return r ? { cx: Math.round(r.left + 28), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(uHdrPt);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 }, sessionId);
        await new Promise((r) => setTimeout(r, 30));
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: uHdrPt.cx, y: uHdrPt.cy }, sessionId);
        await new Promise((r) => setTimeout(r, 60));
        const uBadgePt = await evalJs(`(() => {
          const b = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge');
          const r = b?.getBoundingClientRect();
          return r ? { cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) } : null;
        })()`);
        assert.ok(uBadgePt);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: uBadgePt.cx, y: uBadgePt.cy }, sessionId);
        await waitUnreadCond(
          () => evalJs(`!document.getElementById('ide-micro-tip')?.hidden && document.getElementById('ide-micro-tip')?.textContent === '1 unread session'`),
          '#ide-micro-tip opens on .ide-group-unread-badge hover'
        );

        const ts40Patch1 = Date.now() + 5000;
        for (const s of unreadSockets) {
          sendUnreadWsJson(s, {
            type: 'rowPatch',
            deviceId: 'u40-dev-local',
            seq: 2,
            generatedAt: ts40Patch1,
            upserts: [
              { ...unreadRows[4], dot: 'unread', unread: true, at: ts40Patch1 }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitUnreadCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge')?.textContent?.trim() === '2'`),
          'rowPatch updates collapsed grp-u40-a unread badge from 1 -> 2'
        );
        const liveTipBump40 = await evalJs(`({
          hidden: document.getElementById('ide-micro-tip')?.hidden,
          text: document.getElementById('ide-micro-tip')?.textContent || ''
        })`);
        assert.strictEqual(liveTipBump40.hidden, false);
        assert.strictEqual(liveTipBump40.text, '2 unread sessions', 'Hovered #ide-micro-tip must update live from 1 -> 2 unread sessions');

        // Starting a live stream on an unread row must switch it to working without double-counting unread
        for (const s of unreadSockets) {
          sendUnreadWsJson(s, {
            type: 'stream_delta',
            threadId: 'u40-grp-idle-read',
            provider: 'antigravity',
            runId: 'run40-switch',
            status: 'working',
            fullText: 'Resumed turn on previously unread thread...'
          });
        }
        await waitUnreadCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge')?.textContent?.trim() === '1' && document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-work-badge')?.textContent?.trim() === '2'`),
          'stream_delta working transitions row from unread -> working cleanly'
        );
        for (const s of unreadSockets) {
          sendUnreadWsJson(s, {
            type: 'stream_delta',
            threadId: 'u40-grp-idle-read',
            provider: 'antigravity',
            runId: 'run40-switch',
            status: 'done',
            fullText: 'Finished turn.'
          });
        }

        const ts40Patch2 = ts40Patch1 + 5000;
        for (const s of unreadSockets) {
          sendUnreadWsJson(s, {
            type: 'rowPatch',
            deviceId: 'u40-dev-local',
            seq: 3,
            generatedAt: ts40Patch2,
            upserts: [
              { ...unreadRows[1], dot: 'idle', unread: false, at: ts40Patch2 },
              { ...unreadRows[4], dot: 'idle', unread: false, at: ts40Patch2 }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitUnreadCond(
          () => evalJs(`document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge').length === 0`),
          'rowPatch marking all unread sessions read hides .ide-group-unread-badge'
        );
        const tipZero40 = await evalJs(`Boolean(document.getElementById('ide-micro-tip')?.hidden)`);
        assert.strictEqual(tipZero40, true, 'Hiding hovered .ide-group-unread-badge must dismiss #ide-micro-tip');

        // Restore 1 unread session and click badge to expand group (clearing badge)
        const ts40Patch3 = ts40Patch2 + 5000;
        for (const s of unreadSockets) {
          sendUnreadWsJson(s, {
            type: 'rowPatch',
            deviceId: 'u40-dev-local',
            seq: 4,
            generatedAt: ts40Patch3,
            upserts: [
              { ...unreadRows[1], dot: 'unread', unread: true, at: ts40Patch3 }
            ],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitUnreadCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge')?.textContent?.trim() === '1'`),
          'Restored unread session shows .ide-group-unread-badge'
        );
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge')?.click()`);
        await waitUnreadCond(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree [data-ide-group="grp-u40-a"]')?.classList.contains('collapsed')`),
          'Clicking .ide-group-unread-badge expands group'
        );
        assert.strictEqual(
          await evalJs(`document.querySelectorAll('#ide-sidebar-tree [data-ide-group="grp-u40-a"] .ide-group-unread-badge').length`),
          0
        );
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-group-act="toggle"][data-group-id="grp-u40-a"]')?.click()`);

        // 4. Mobile 390x844 Sessions view (dark & light themes, work + unread + pin + count, 0px overflow)
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        await evalJs(`document.querySelector('[data-tab="sessions"]')?.click()`);
        await waitUnreadCond(
          () => evalJs(`Boolean(document.querySelector('#view-sessions [data-session-group="ungrouped"] .group-unread-badge'))`),
          'Mobile Sessions collapsed Ungrouped renders .group-unread-badge'
        );
        for (const theme of ['dark', 'light']) {
          const mobU = await evalJs(`(() => {
            document.documentElement.setAttribute('data-theme', '${theme}');
            const grpUnread = document.querySelector('#view-sessions [data-session-group="grp-u40-a"] .group-unread-badge');
            const ugUnread = document.querySelector('#view-sessions [data-session-group="ungrouped"] .group-unread-badge');
            const toggleKids = [...(document.querySelector('#view-sessions [data-session-group="grp-u40-a"] .session-group-toggle')?.children || [])];
            const wIdx = toggleKids.indexOf(document.querySelector('#view-sessions [data-session-group="grp-u40-a"] .group-work-badge'));
            const uIdx = toggleKids.indexOf(grpUnread);
            const pIdx = toggleKids.indexOf(document.querySelector('#view-sessions [data-session-group="grp-u40-a"] .group-pin-badge'));
            const cIdx = toggleKids.indexOf(document.querySelector('#view-sessions [data-session-group="grp-u40-a"] .group-count-pill'));
            const res = {
              grpText: grpUnread?.textContent?.trim() || '',
              grpTip: grpUnread?.dataset?.microTip || '',
              ugText: ugUnread?.textContent?.trim() || '',
              ugTip: ugUnread?.dataset?.microTip || '',
              orderOk: wIdx >= 0 && uIdx > wIdx && pIdx > uIdx && cIdx > pIdx,
              badgeColor: ugUnread ? getComputedStyle(ugUnread).color : '',
              overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
            };
            document.documentElement.setAttribute('data-theme', 'dark');
            return res;
          })()`);
          assert.strictEqual(mobU.grpText, '1');
          assert.strictEqual(mobU.grpTip, '1 unread session');
          assert.strictEqual(mobU.ugText, '2');
          assert.strictEqual(mobU.ugTip, '2 unread sessions');
          assert.strictEqual(mobU.orderOk, true, 'Mobile toggle must render work -> unread -> pin -> count order');
          assert.strictEqual(mobU.overflowX, 0, `Mobile ${theme} must have 0px horizontal overflow with simultaneous badges & long title`);
          if (theme === 'light') {
            assert.strictEqual(mobU.badgeColor, 'rgb(196, 90, 58)', 'Light theme .group-unread-badge must use --claude (#C45A3A)');
          }
        }

        // 5. v120 -> v121 localStorage upgrade continuity + light IDE contrast check
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            collapsedSessionGroups: { ungrouped: true }
          }));
          location.reload();
          return true;
        })()`);
        await waitUnreadCond(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #40 v120->v121 reload committed'
        );
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${unreadPort}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitUnreadCond(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-unread-badge')?.textContent?.trim() === '2'`),
          'v120->v121 reload preserves collapsed Ungrouped unread badge'
        );
        const ideUnreadLightColor = await evalJs(`(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          const c = getComputedStyle(document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"] .ide-group-unread-badge')).color;
          document.documentElement.setAttribute('data-theme', 'dark');
          return c;
        })()`);
        assert.strictEqual(ideUnreadLightColor, 'rgb(196, 90, 58)', 'Light theme .ide-group-unread-badge must use --claude (#C45A3A)');

        console.log('[PASS] Adversarial #40: v121 collapsed custom group & Ungrouped unread-sessions badge (desktop + mobile 390px + live rowPatch + micro-tip + exclusions + v120->v121 continuity) verified');
      } finally {
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of unreadSockets) { try { s.destroy(); } catch {} }
        try { unreadWsServer.closeAllConnections?.(); } catch {}
        await new Promise((r) => unreadWsServer.close(r));
      }
    }

    // ---- Adversarial #41: Custom session group reordering (desktop buttons, context menu, Alt+Arrows, HTML5 DnD, filtered visibleGroupIds, LWW sync, mobile 390px dark/light 0px overflow) ----
    {
      const nodeCrypto40 = require('crypto');
      const wsSockets40 = new Set();
      const recvGroupCmds40 = [];
      const now40 = Date.now();
      const baseGroups40 = [
        { id: 'grp-40-a', name: 'Alpha Group', color: 'blue', collapsed: false },
        { id: 'grp-40-b', name: 'Beta Group', color: 'green', collapsed: false },
        { id: 'grp-40-c', name: 'Gamma Group', color: 'amber', collapsed: false }
      ];
      const baseRows40 = [
        {
          id: 'w40-a-run',
          key: 'antigravity:w40-a-run',
          deviceId: 'w40-dev-local',
          provider: 'antigravity',
          title: 'Alpha Active Session',
          status: 'working',
          dot: 'running',
          group: 'grp-40-a',
          open: true,
          at: now40 - 1000
        },
        {
          id: 'w40-b-closed',
          key: 'claude:w40-b-closed',
          deviceId: 'w40-dev-local',
          provider: 'claude',
          title: 'Beta Completed Session',
          status: 'completed',
          dot: 'idle',
          group: 'grp-40-b',
          open: false,
          at: now40 - 2000
        },
        {
          id: 'w40-c-run',
          key: 'claude:w40-c-run',
          deviceId: 'w40-dev-local',
          provider: 'claude',
          title: 'Gamma Active Session',
          status: 'working',
          dot: 'running',
          group: 'grp-40-c',
          open: true,
          at: now40 - 3000
        },
        {
          id: 'w40-ug',
          key: 'claude:w40-ug',
          deviceId: 'w40-dev-local',
          provider: 'claude',
          title: 'Ungrouped Item 40',
          status: 'completed',
          dot: 'idle',
          open: false,
          at: now40 - 4000
        },
        {
          id: 'w40-arc',
          key: 'claude:w40-arc',
          deviceId: 'w40-dev-local',
          provider: 'claude',
          title: 'Archived Item 40',
          status: 'completed',
          dot: 'closed',
          archived: true,
          open: false,
          at: now40 - 5000
        }
      ];
      const sendWsJson40 = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) header = Buffer.from([0x81, len]);
        else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        sock.write(Buffer.concat([header, payload]));
        return true;
      };
      const wsSrv40 = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      wsSrv40.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) { socket.destroy(); return; }
        const accept = nodeCrypto40
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
        );
        wsSockets40.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendWsJson40(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'w40-dev-local', name: 'Work Local 40', role: 'host' },
                devices: [{ id: 'w40-dev-local', name: 'Work Local 40', online: true, local: true }],
                state: {
                  generatedAt: now40,
                  device: { id: 'w40-dev-local', name: 'Work Local 40' },
                  groups: baseGroups40.map((g) => ({ ...g })),
                  groupOrder: ['grp-40-a', 'grp-40-b', 'grp-40-c'],
                  groupOrderUpdatedAt: now40,
                  rows: baseRows40.map((r) => ({ ...r }))
                }
              });
            } else if (m && m.type === 'rpc' && m.cmd?.action === 'groupReorder') {
              recvGroupCmds40.push(m.cmd);
              sendWsJson40(socket, { type: 'rpc_result', reqId: m.reqId, ok: true, result: { ok: true } });
            }
          }
        });
        socket.on('close', () => wsSockets40.delete(socket));
        socket.on('error', () => wsSockets40.delete(socket));
      });
      const wsPort40 = await new Promise((resolve) => wsSrv40.listen(0, '127.0.0.1', () => resolve(wsSrv40.address().port)));
      const waitCond40 = async (fn, desc, timeoutMs = 4500) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (await fn()) return true;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Timed out waiting for: ${desc}`);
      };

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs.disconnectAll();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            sessStatus: 'all',
            collapsedSessionGroups: { 'grp-40-a': false, 'grp-40-b': false, 'grp-40-c': false, ungrouped: false, archived: true }
          }));
          location.reload();
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #41 clean boot reload committed'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${wsPort40}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group="grp-40-a"]').length === 1`),
          'Adversarial #41 groups rendered in IDE sidebar'
        );

        // 1. Check initial order, boundary buttons, 26px header height & zero banned glyphs
        const init40 = await evalJs(`(() => {
          const grps = Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup);
          const a = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-a"]');
          const c = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-c"]');
          const hdrH = Math.round(a.querySelector('.ide-tree-group-hdr').getBoundingClientRect().height);
          return {
            grps,
            aUp: Boolean(a.querySelector('[data-group-act="move-up"]')),
            aDown: Boolean(a.querySelector('[data-group-act="move-down"]')),
            cUp: Boolean(c.querySelector('[data-group-act="move-up"]')),
            cDown: Boolean(c.querySelector('[data-group-act="move-down"]')),
            hdrH
          };
        })()`);
        assert.deepStrictEqual(init40.grps, ['grp-40-a', 'grp-40-b', 'grp-40-c', 'ungrouped', 'archived']);
        assert.strictEqual(init40.aUp, false);
        assert.strictEqual(init40.aDown, true);
        assert.strictEqual(init40.cUp, true);
        assert.strictEqual(init40.cDown, false);
        assert.strictEqual(init40.hdrH, 26, 'Group header must stay exact 26px height with move buttons');

        // 2. Click hover Move Down on Alpha -> Beta, Alpha, Gamma
        await evalJs(`(() => {
          window.__theoLastQuarantinedCmd = null;
          document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-a"] [data-group-act="move-down"]')?.click();
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`window.__theoLastQuarantinedCmd?.action === 'groupReorder'`),
          'Move Down quarantined command recorded'
        );
        const afterBtn40 = await evalJs(`(() => ({
          grps: Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup),
          prefOrder: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').groupOrder,
          cmd: window.__theoLastQuarantinedCmd
        }))()`);
        assert.deepStrictEqual(afterBtn40.grps, ['grp-40-b', 'grp-40-a', 'grp-40-c', 'ungrouped', 'archived']);
        assert.deepStrictEqual(afterBtn40.prefOrder, ['grp-40-b', 'grp-40-a', 'grp-40-c']);
        assert.strictEqual(afterBtn40.cmd.group, 'grp-40-a');
        assert.strictEqual(afterBtn40.cmd.direction, 'down');

        // 3. Context menu Move Group Up on Alpha -> back to Alpha, Beta, Gamma
        await evalJs(`(() => {
          const hdr = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-a"] .ide-tree-group-hdr');
          const r = hdr.getBoundingClientRect();
          hdr.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10 }));
          return true;
        })()`);
        const ctx40 = await evalJs(`(() => {
          const upBtn = document.querySelector('#ide-context-menu [data-group-act="move-up"][data-group-id="grp-40-a"]');
          const downBtn = document.querySelector('#ide-context-menu [data-group-act="move-down"][data-group-id="grp-40-a"]');
          const hasUp = Boolean(upBtn);
          const hasDown = Boolean(downBtn);
          upBtn?.click();
          return { hasUp, hasDown };
        })()`);
        assert.strictEqual(ctx40.hasUp, true);
        assert.strictEqual(ctx40.hasDown, true);
        const afterCtx40 = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup)`);
        assert.deepStrictEqual(afterCtx40, ['grp-40-a', 'grp-40-b', 'grp-40-c', 'ungrouped', 'archived']);

        // 4. Keyboard Alt+ArrowDown on Alpha keeps focus on moved group button
        const kbdRes40 = await evalJs(`(async () => {
          const btn = document.querySelector('#ide-sidebar-tree .ide-tree-group-btn[data-group-id="grp-40-a"]');
          btn.focus();
          btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
          await new Promise(r => setTimeout(r, 40));
          return {
            grps: Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup),
            focusedId: document.activeElement?.dataset?.groupId || ''
          };
        })()`);
        assert.deepStrictEqual(kbdRes40.grps, ['grp-40-b', 'grp-40-a', 'grp-40-c', 'ungrouped', 'archived']);
        assert.strictEqual(kbdRes40.focusedId, 'grp-40-a', 'Alt+ArrowDown must keep focus on moved group header button');

        // 5. HTML5 Drag-and-Drop Gamma before Beta -> Gamma, Beta, Alpha
        const dnd40 = await evalJs(`(async () => {
          window.__theoLastQuarantinedCmd = null;
          const srcHdr = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-c"] .ide-tree-group-hdr');
          const dstHdr = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-b"] .ide-tree-group-hdr');
          const dt = new DataTransfer();
          srcHdr.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
          const r = dstHdr.getBoundingClientRect();
          dstHdr.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 3, dataTransfer: dt }));
          dstHdr.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 3, dataTransfer: dt }));
          srcHdr.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
          await new Promise(r2 => setTimeout(r2, 40));
          return {
            grps: Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup),
            cmd: window.__theoLastQuarantinedCmd
          };
        })()`);
        assert.deepStrictEqual(dnd40.grps, ['grp-40-c', 'grp-40-b', 'grp-40-a', 'ungrouped', 'archived']);
        assert.strictEqual(dnd40.cmd?.targetGroup, 'grp-40-b');
        assert.strictEqual(dnd40.cmd?.position, 'before');

        // 6. Filtered view (sidebarFilter = 'working' hides empty Beta -> only Gamma & Alpha visible): Move Up Alpha swaps Alpha with Gamma
        const filteredRes40 = await evalJs(`(async () => {
          window.__theoLastQuarantinedCmd = null;
          document.querySelector('#ide-sidebar-filters [data-side-filter="working"]')?.click();
          await new Promise(r => setTimeout(r, 30));
          const visBefore = Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup);
          document.querySelector('#ide-sidebar-tree [data-ide-group="grp-40-a"] [data-group-act="move-up"]')?.click();
          await new Promise(r => setTimeout(r, 30));
          const visAfter = Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup);
          const visCmd = window.__theoLastQuarantinedCmd;
          document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click();
          await new Promise(r => setTimeout(r, 30));
          const allAfter = Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup);
          return { visBefore, visAfter, visCmd, allAfter };
        })()`);
        assert.deepStrictEqual(filteredRes40.visBefore, ['grp-40-c', 'grp-40-a']);
        assert.deepStrictEqual(filteredRes40.visAfter, ['grp-40-a', 'grp-40-c']);
        assert.deepStrictEqual(filteredRes40.visCmd?.visibleGroupIds, ['grp-40-c', 'grp-40-a']);
        assert.deepStrictEqual(filteredRes40.allAfter, ['grp-40-a', 'grp-40-c', 'grp-40-b', 'ungrouped', 'archived']);

        // 7. LWW snapshot sync: stale timestamp ignored, newer timestamp adopted
        for (const s of wsSockets40) {
          sendWsJson40(s, {
            type: 'state',
            seq: 2,
            state: {
              generatedAt: Date.now() + 1000,
              device: { id: 'w40-dev-local', name: 'Work Local 40' },
              groups: baseGroups40.map((g) => ({ ...g })),
              groupOrder: ['grp-40-c', 'grp-40-b', 'grp-40-a'],
              groupOrderUpdatedAt: 1000,
              rows: baseRows40.map((r) => ({ ...r }))
            }
          });
        }
        await new Promise((r) => setTimeout(r, 80));
        const afterStale40 = await evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup)`);
        assert.deepStrictEqual(afterStale40, ['grp-40-a', 'grp-40-c', 'grp-40-b', 'ungrouped', 'archived'], 'Stale remote groupOrderUpdatedAt must not clobber local move');

        const newerTs40 = Date.now() + 120000;
        for (const s of wsSockets40) {
          sendWsJson40(s, {
            type: 'state',
            seq: 3,
            state: {
              generatedAt: newerTs40,
              device: { id: 'w40-dev-local', name: 'Work Local 40' },
              groups: [baseGroups40[1], baseGroups40[2], baseGroups40[0]],
              groupOrder: ['grp-40-b', 'grp-40-c', 'grp-40-a'],
              groupOrderUpdatedAt: newerTs40,
              rows: baseRows40.map((r) => ({ ...r }))
            }
          });
        }
        await waitCond40(
          () => evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup)[0] === 'grp-40-b'`),
          'Newer remote groupOrderUpdatedAt updates sidebar order'
        );

        // 8. Mobile 390x844 dark + light Sessions tab reorder + 0px horizontal overflow
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const mob40 = await evalJs(`(async () => {
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise(r => setTimeout(r, 60));
          const beforeMob = Array.from(document.querySelectorAll('#view-sessions .session-group-block[data-session-group]')).map(el => el.dataset.sessionGroup);
          document.querySelector('#view-sessions [data-session-group="grp-40-b"] [data-group-act="move-down"]')?.click();
          await new Promise(r => setTimeout(r, 50));
          const afterMob = Array.from(document.querySelectorAll('#view-sessions .session-group-block[data-session-group]')).map(el => el.dataset.sessionGroup);
          const darkOver = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          document.documentElement.setAttribute('data-theme', 'light');
          await new Promise(r => setTimeout(r, 30));
          const lightOver = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          document.documentElement.setAttribute('data-theme', 'dark');
          return { beforeMob, afterMob, darkOver, lightOver };
        })()`);
        assert.deepStrictEqual(mob40.beforeMob, ['grp-40-b', 'grp-40-c', 'grp-40-a', 'ungrouped']);
        assert.deepStrictEqual(mob40.afterMob, ['grp-40-c', 'grp-40-b', 'grp-40-a', 'ungrouped']);
        assert.strictEqual(mob40.darkOver, 0, 'Mobile dark mode must have 0px overflow with move buttons');
        assert.strictEqual(mob40.lightOver, 0, 'Mobile light mode must have 0px overflow with move buttons');

        // 9. groupCreate with empty S.prefs.groupOrder appends at bottom instead of teleporting to top
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs.disconnectAll();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            sessStatus: 'all',
            groupOrder: [],
            groupOrderUpdatedAt: 0
          }));
          location.reload();
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #41 step 9 clean reload'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${wsPort40}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group="grp-40-a"]').length === 1`),
          'Step 9 groups hydrated'
        );
        for (const s of wsSockets40) {
          sendWsJson40(s, {
            type: 'state',
            seq: 10,
            state: {
              generatedAt: Date.now(),
              device: { id: 'w40-dev-local', name: 'Work Local 40' },
              groups: baseGroups40.map((g) => ({ ...g })),
              groupOrder: [],
              groupOrderUpdatedAt: 0,
              rows: baseRows40.map((r) => ({ ...r }))
            }
          });
        }
        await waitCond40(
          () => evalJs(`Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup)[0] === 'grp-40-a'`),
          'Step 9 baseline [a,b,c] ready with empty groupOrder'
        );
        const createRes40 = await evalJs(`(async () => {
          const curP = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const origPrompt = window.prompt;
          window.prompt = () => 'Delta 40 Group';
          document.querySelector('[data-group-act="create"]')?.click();
          window.prompt = origPrompt;
          await new Promise(r => setTimeout(r, 50));
          const grps = Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup);
          const nextP = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return { grps, prefOrder: nextP.groupOrder, hadZeroStart: (curP.groupOrder || []).length === 0 };
        })()`);
        assert.strictEqual(createRes40.grps.length, 6, 'Must render 4 custom groups + ungrouped + archived');
        assert.deepStrictEqual(createRes40.grps.slice(0, 3), ['grp-40-a', 'grp-40-b', 'grp-40-c'], 'New group must NOT teleport to top when prefs.groupOrder started empty');
        assert.deepStrictEqual(createRes40.grps.slice(4), ['ungrouped', 'archived']);
        assert.strictEqual(createRes40.prefOrder.length, 4);
        assert.strictEqual(createRes40.prefOrder[3], createRes40.grps[3]);

        // 10. Cloud Relay get_theo LWW sync updates S.prefs.groupOrder and DOM order
        const cloudSyncTs40 = Date.now() + 900000;
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs.disconnectAll();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            sessStatus: 'all',
            cloudUrl: ${JSON.stringify(baseUrl)} + '/mock-store-40',
            cloudKey: 'mock-cloud-key-40',
            groupOrder: ['grp-40-a', 'grp-40-b', 'grp-40-c'],
            groupOrderUpdatedAt: 1000
          }));
          location.reload();
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #41 step 10 clean reload'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
          window.__origFetch40 = window.fetch;
          window.fetch = async (url, init) => {
            const u = String(url || '');
            if (u.includes('/mock-store-40')) {
              return new Response(JSON.stringify({
                ok: true,
                docs: {
                  device_states: {
                    'w40-dev-local': {
                      updatedAt: ${cloudSyncTs40},
                      device: { id: 'w40-dev-local', name: 'Work Local 40' },
                      snapshot: {
                        generatedAt: ${cloudSyncTs40},
                        device: { id: 'w40-dev-local', name: 'Work Local 40' },
                        groups: ${JSON.stringify(baseGroups40)},
                        groupOrder: ['grp-40-c', 'grp-40-a', 'grp-40-b'],
                        groupOrderUpdatedAt: ${cloudSyncTs40},
                        rows: ${JSON.stringify(baseRows40)}
                      }
                    }
                  }
                }
              }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            if (u.includes('/api/ping') || u.includes('/api/state')) {
              return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
            }
            return window.__origFetch40(url, init);
          };
          window.dispatchEvent(new Event('focus'));
          return true;
        })()`);
        await waitCond40(
          () => evalJs(`Number(JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').groupOrderUpdatedAt || 0) === ${cloudSyncTs40}`),
          'Cloud Relay get_theo LWW updated prefs.groupOrderUpdatedAt'
        );
        const cloudRes40 = await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          if (window.__origFetch40) { window.fetch = window.__origFetch40; delete window.__origFetch40; }
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return {
            prefOrder: p.groupOrder,
            domOrder: Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')).map(el => el.dataset.ideGroup)
          };
        })()`);
        assert.deepStrictEqual(cloudRes40.prefOrder, ['grp-40-c', 'grp-40-a', 'grp-40-b']);
        assert.deepStrictEqual(cloudRes40.domOrder, ['grp-40-c', 'grp-40-a', 'grp-40-b', 'ungrouped', 'archived']);

        console.log('[PASS] Adversarial #41: Group reordering (desktop buttons, context menu, Alt+Arrows, HTML5 DnD, filtered visibleGroupIds, LWW sync, groupCreate bottom placement, get_theo LWW, mobile 390px dark/light) verified');
      } finally {
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of wsSockets40) { try { s.destroy(); } catch {} }
        try { wsSrv40.closeAllConnections?.(); } catch {}
        await new Promise((r) => wsSrv40.close(r));
      }
    }

    // ---- Adversarial #42: Smart Fold sidebar mode (open-tab-only chats, empty-group hide, auto-expand open groups, Hide Desktop co-visibility, manual header peek, hover-freeze rowPatch, immediate close-tab, zero-open empty state + no tab fabrication, flat/search/archived bypass, Cmd+K, mobile 390/320px dark/light, v126+ SW & reload) ----
    {
      const swSrc42 = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
      const swVerMatch42 = swSrc42.match(/const CACHE_NAME = 'theo-remote-v(\d+)'/);
      assert.ok(swVerMatch42 && Number(swVerMatch42[1]) >= 127, 'sw.js must declare theo-remote-v127+');
      const nodeCrypto42 = require('crypto');
      const wsSockets42 = new Set();
      const recvCmds42 = [];
      const now42 = Date.now();
      const baseGroups42 = [
        { id: 'grp-sf-quiet', name: 'Quiet Group', color: 'blue', collapsed: false },
        { id: 'grp-sf-run', name: 'Running Group', color: 'green', collapsed: true },
        { id: 'grp-sf-mix', name: 'Mixed Group', color: 'amber', collapsed: true },
        { id: 'grp-sf-sel', name: 'Selected Group', color: 'steel', collapsed: true }
      ];
      const baseRows42 = [
        {
          id: 'sf-quiet-1',
          key: 'claude:sf-quiet-1',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Quiet Read Thread',
          status: 'completed',
          dot: null,
          unread: false,
          group: 'grp-sf-quiet',
          open: false,
          at: now42 - 1000
        },
        {
          id: 'sf-quiet-unread',
          key: 'claude:sf-quiet-unread',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Closed Unread Thread',
          status: 'completed',
          dot: null,
          unread: true,
          group: 'grp-sf-quiet',
          open: false,
          at: now42 - 1500
        },
        {
          id: 'sf-run-1',
          key: 'antigravity:sf-run-1',
          deviceId: 'sf-dev-local',
          provider: 'antigravity',
          title: 'Running Thread',
          status: 'working',
          dot: 'running',
          unread: false,
          group: 'grp-sf-run',
          open: true,
          at: now42 - 2000
        },
        {
          id: 'sf-mix-open',
          key: 'claude:sf-mix-open',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Mixed Open Thread',
          status: 'completed',
          dot: 'idle',
          unread: false,
          group: 'grp-sf-mix',
          open: true,
          at: now42 - 3000
        },
        {
          id: 'sf-mix-closed',
          key: 'claude:sf-mix-closed',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Mixed Closed Wait',
          status: 'waiting',
          dot: null,
          unread: false,
          group: 'grp-sf-mix',
          open: false,
          at: now42 - 3500
        },
        {
          id: 'sf-sel-1',
          key: 'claude:sf-sel-1',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Active Selected Thread',
          status: 'completed',
          dot: 'idle',
          unread: false,
          group: 'grp-sf-sel',
          open: true,
          at: now42 - 5000
        },
        {
          id: 'sf-ug-open',
          key: 'claude:sf-ug-open',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Open Ungrouped Thread',
          status: 'completed',
          dot: 'idle',
          unread: false,
          open: true,
          at: now42 - 6000
        },
        {
          id: 'sf-ug-closed',
          key: 'claude:sf-ug-closed',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Closed Ungrouped Thread',
          status: 'completed',
          dot: null,
          unread: false,
          open: false,
          at: now42 - 6500
        },
        {
          id: 'sf-desktop-1',
          key: 'claude:sf-desktop-1',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Desktop Claude Quiet Chat',
          status: 'completed',
          dot: 'closed',
          claudeDesktop: true,
          origin: 'desktop',
          claudeOrigin: 'desktop',
          unread: false,
          open: false,
          at: now42 - 7000
        },
        {
          id: 'sf-arc-1',
          key: 'claude:sf-arc-1',
          deviceId: 'sf-dev-local',
          provider: 'claude',
          title: 'Archived Smart Fold Item',
          status: 'completed',
          dot: 'closed',
          archived: true,
          open: false,
          at: now42 - 8000
        }
      ];
      let serverSmartFold42 = false;
      let serverSmartFoldTs42 = 0;
      const sendWsJson42 = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) header = Buffer.from([0x81, len]);
        else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        sock.write(Buffer.concat([header, payload]));
        return true;
      };
      const wsSrv42 = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      wsSrv42.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) { socket.destroy(); return; }
        const accept = nodeCrypto42
          .createHash('sha1')
          .update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
          .digest('base64');
        socket.write(
          ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n')
        );
        wsSockets42.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) {
              if (buf.length < 4) return;
              len = buf.readUInt16BE(2);
              offset = 4;
            } else if (len === 127) {
              if (buf.length < 10) return;
              len = Number(buf.readBigUInt64BE(2));
              offset = 10;
            }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendWsJson42(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'sf-dev-local', name: 'Work Local 42', role: 'host' },
                devices: [{ id: 'sf-dev-local', name: 'Work Local 42', online: true, local: true }],
                state: {
                  generatedAt: now42,
                  device: { id: 'sf-dev-local', name: 'Work Local 42' },
                  groups: baseGroups42.map((g) => ({ ...g })),
                  groupOrder: baseGroups42.map((g) => g.id),
                  groupOrderUpdatedAt: now42,
                  smartFold: serverSmartFold42,
                  smartFoldUpdatedAt: serverSmartFoldTs42,
                  collapsed: { ungrouped: false, archived: true },
                  rows: baseRows42.map((r) => ({ ...r }))
                }
              });
            } else if (m && m.type === 'rpc') {
              recvCmds42.push(m.cmd);
              if (m.cmd?.type === 'setSmartFold' || m.cmd?.action === 'setSmartFold') {
                const ts = Number(m.cmd.updatedAt || Date.now());
                if (ts >= serverSmartFoldTs42) {
                  serverSmartFold42 = Boolean(m.cmd.value);
                  serverSmartFoldTs42 = ts;
                }
              }
              sendWsJson42(socket, { type: 'rpc_result', reqId: m.reqId, ok: true, result: { ok: true, smartFold: serverSmartFold42, smartFoldUpdatedAt: serverSmartFoldTs42 } });
            }
          }
        });
        socket.on('close', () => wsSockets42.delete(socket));
        socket.on('error', () => wsSockets42.delete(socket));
      });
      await new Promise((r) => wsSrv42.listen(0, '127.0.0.1', r));
      const wsPort42 = wsSrv42.address().port;
      const waitCond42 = async (fn, label, timeoutMs = 4500) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (await fn()) return true;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Adversarial #42 timeout: ${label}`);
      };

      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs?.disconnectAll?.();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            sessStatus: 'all',
            selectedThreadId: 'sf-sel-1',
            openEditorTabs: ['sf-mix-open', 'sf-sel-1', 'sf-ug-open'],
            composerMode: 'reply',
            smartFoldGroups: false,
            smartFoldGroupsUpdatedAt: 0,
            collapsedSessionGroups: {
              'grp-sf-quiet': false,
              'grp-sf-run': true,
              'grp-sf-mix': true,
              'grp-sf-sel': true,
              ungrouped: false,
              archived: true
            }
          }));
          location.reload();
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'clean boot for Adversarial #42'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${wsPort42}', { wsPath: '/ws' });
          document.querySelector('[data-tab="chat"]')?.click();
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group="grp-sf-quiet"]').length === 1`),
          'Smart Fold fixture tree hydrated'
        );

        // 1. Check baseline collapse states & Hide Desktop co-visibility (no clipping, 0px overflow)
        const preCheck42 = await evalJs(`(() => {
          const isExp = (g) => document.querySelector('#ide-sidebar-tree [data-ide-group="' + g + '"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true';
          const hasRow = (id) => Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="' + id + '"]'));
          const hdrLbl = document.querySelector('.ide-side-summary-left > span:not(.ide-chevron):not(.ide-side-count)');
          const sfBtn = document.getElementById('ide-smart-fold-btn');
          const hideBtn = document.getElementById('ide-hide-desktop-chip');
          const sideEl = document.getElementById('ide-explorer-sidebar');
          return {
            quietOpen: isExp('grp-sf-quiet'),
            runOpen: isExp('grp-sf-run'),
            mixOpen: isExp('grp-sf-mix'),
            ugOpen: isExp('ungrouped'),
            ugClosedShown: hasRow('sf-ug-closed'),
            arcOpen: isExp('archived'),
            hideVisible: Boolean(hideBtn && !hideBtn.hidden),
            sfVisible: Boolean(sfBtn && !sfBtn.hidden),
            sfHasTitle: Boolean(sfBtn?.hasAttribute('title')),
            sessionsClipped: Boolean(hdrLbl && hdrLbl.scrollWidth > hdrLbl.clientWidth + 1),
            sideOverflow: Math.max(0, (sideEl?.scrollWidth || 0) - (sideEl?.clientWidth || 0))
          };
        })()`);
        assert.strictEqual(preCheck42.quietOpen, true, 'Quiet group starts open manually');
        assert.strictEqual(preCheck42.runOpen, false, 'Running group starts collapsed manually');
        assert.strictEqual(preCheck42.mixOpen, false, 'Mixed group starts collapsed manually');
        assert.strictEqual(preCheck42.ugOpen, true, 'Ungrouped starts open manually');
        assert.strictEqual(preCheck42.ugClosedShown, true, 'Closed ungrouped row visible before Smart Fold');
        assert.strictEqual(preCheck42.arcOpen, false, 'Archived starts collapsed');
        assert.strictEqual(preCheck42.hideVisible, true, 'Hide Desktop chip should be visible when Desktop rows exist');
        assert.strictEqual(preCheck42.sfVisible, true, 'Smart Fold chip should be visible beside Hide Desktop');
        assert.strictEqual(preCheck42.sfHasTitle, false, 'Smart Fold button must not carry native title=');
        assert.strictEqual(preCheck42.sessionsClipped, false, 'SESSIONS label must not clip when Hide Desktop and Smart Fold co-exist');
        assert.strictEqual(preCheck42.sideOverflow, 0, '300px sidebar must have 0px horizontal overflow with both header chips');

        // 2. Toggle Smart Fold ON: hide ALL closed chats & empty groups, keep only open-tab chats
        await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.getElementById('ide-smart-fold-btn')?.click(); return true; })()`);
        await waitCond42(
          () => evalJs(`document.getElementById('ide-smart-fold-btn')?.getAttribute('aria-pressed') === 'true'`),
          'Smart Fold toggle ON'
        );
        const onCheck42 = await evalJs(`(() => {
          const isExp = (g) => document.querySelector('#ide-sidebar-tree [data-ide-group="' + g + '"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true';
          const hasGrp = (g) => Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="' + g + '"]'));
          const hasRow = (id) => Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="' + id + '"]'));
          const mixCnt = (document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-mix"] .ide-group-pill')?.textContent || '').trim();
          return {
            quietGrpExists: hasGrp('grp-sf-quiet'),
            quietShown: hasRow('sf-quiet-1') || hasRow('sf-quiet-unread'),
            runOpen: isExp('grp-sf-run'),
            runShown: hasRow('sf-run-1'),
            mixOpen: isExp('grp-sf-mix'),
            mixOpenShown: hasRow('sf-mix-open'),
            mixClosedShown: hasRow('sf-mix-closed'),
            mixCnt,
            selOpen: isExp('grp-sf-sel'),
            selShown: hasRow('sf-sel-1'),
            ugOpen: isExp('ungrouped'),
            ugOpenShown: hasRow('sf-ug-open'),
            ugClosedShown: hasRow('sf-ug-closed'),
            arcExists: hasGrp('archived')
          };
        })()`);
        assert.strictEqual(onCheck42.quietGrpExists, false, 'Smart Fold ON must hide 0-open-tab group Quiet');
        assert.strictEqual(onCheck42.quietShown, false, 'Smart Fold ON must hide all closed chats (including unread closed)');
        assert.strictEqual(onCheck42.runOpen, true, 'Smart Fold ON must expand running open-tab group');
        assert.strictEqual(onCheck42.runShown, true, 'Smart Fold ON must show open running row');
        assert.strictEqual(onCheck42.mixOpen, true, 'Smart Fold ON must expand mixed open-tab group');
        assert.strictEqual(onCheck42.mixOpenShown, true, 'Smart Fold ON must show open row inside mixed group');
        assert.strictEqual(onCheck42.mixClosedShown, false, 'Smart Fold ON must hide closed row inside mixed group');
        assert.strictEqual(onCheck42.mixCnt, '1', 'Smart Fold group count must reflect open-tab count');
        assert.strictEqual(onCheck42.selOpen, true, 'Smart Fold ON must expand active selected-row group');
        assert.strictEqual(onCheck42.selShown, true, 'Smart Fold ON must show active open tab row');
        assert.strictEqual(onCheck42.ugOpen, true, 'Smart Fold ON must show Ungrouped when it has open tabs');
        assert.strictEqual(onCheck42.ugOpenShown, true, 'Smart Fold ON must show open ungrouped row');
        assert.strictEqual(onCheck42.ugClosedShown, false, 'Smart Fold ON must hide closed ungrouped row');
        assert.strictEqual(onCheck42.arcExists, false, 'Smart Fold ON must hide Archived sessions');
        await waitCond42(
          () => evalJs(`window.__theoLastQuarantinedCmd?.action === 'setSmartFold' && window.__theoLastQuarantinedCmd?.value === true`),
          'quarantined setSmartFold=true command recorded'
        );

        // 3. Manual header collapse & re-expand on grp-sf-mix does not mutate persisted collapse prefs or emit groupToggle
        await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-mix"] [data-group-act="toggle"]')?.click(); return true; })()`);
        await waitCond42(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-mix"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'false'`),
          'Header click collapses visible open-tab group temporarily'
        );
        const peekCheck42 = await evalJs(`(() => {
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return { mixCollapsedPref: p.collapsedSessionGroups?.['grp-sf-mix'] };
        })()`);
        assert.strictEqual(peekCheck42.mixCollapsedPref, true, 'Header toggle under Smart Fold must not overwrite saved collapsedSessionGroups');
        assert.strictEqual(
          await evalJs(`window.__theoLastQuarantinedCmd`),
          null,
          'Header toggle under Smart Fold must not emit groupToggle RPC'
        );
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-mix"] [data-group-act="toggle"]')?.click()`);
        await waitCond42(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-mix"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true'`),
          'Second header click re-expands grp-sf-mix'
        );

        // 4. Hover-freeze anti-jitter + immediate explicit Close Tab
        await evalJs(`document.getElementById('ide-sidebar-tree')?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))`);
        for (const s of wsSockets42) {
          sendWsJson42(s, {
            type: 'rowPatch',
            deviceId: 'sf-dev-local',
            seq: 2,
            generatedAt: Date.now(),
            upserts: [{ ...baseRows42[2], status: 'completed', category: 'completed', dot: null, open: false, at: Date.now() }],
            removedIds: [],
            removedKeys: []
          });
        }
        await new Promise((r) => setTimeout(r, 90));
        const frozenWhileHovered = await evalJs(
          `Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-run-1"]'))`
        );
        assert.strictEqual(frozenWhileHovered, true, 'Hover-freeze must hold background-closed row while pointer is inside tree');
        // Clicking Close Tab explicitly removes sf-mix-open IMMEDIATELY even while hovered
        await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-mix-open"] [data-close-editor-tab]')?.click()`);
        await waitCond42(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-mix-open"]') && !document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-mix"]')`),
          'Explicit Close Tab hides closed row and empty group immediately even while hovered'
        );
        // Leave pointer so background-closed sf-run-1 clears cleanly
        await evalJs(`document.getElementById('ide-sidebar-tree')?.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))`);
        await waitCond42(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-run-1"]') && !document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-run"]')`),
          'Background-closed sf-run-1 and empty grp-sf-run hide after pointerleave'
        );

        // 4b. Boundary exclusions: Archived filter and flat search bypass Smart Fold; inline group rename works
        await evalJs(`document.querySelector('.ide-filter-strip [data-side-filter="archived"]')?.click()`);
        await waitCond42(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-arc-1"]'))`),
          'Archived filter bypasses Smart Fold'
        );
        await evalJs(`document.querySelector('.ide-filter-strip [data-side-filter="all"]')?.click()`);
        await waitCond42(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-arc-1"]') && Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-sel-1"]'))`),
          'Returning to All filter re-applies Smart Fold open-tab filtering'
        );
        await evalJs(`(() => {
          const sInp = document.getElementById('ide-sidebar-search');
          sInp.value = 'Quiet Read Thread';
          sInp.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-quiet"]') === null && document.querySelectorAll('#ide-sidebar-tree [data-ide-open-session="sf-quiet-1"]').length === 1`),
          'Flat search bypasses Smart Fold and shows matching closed row'
        );
        await evalJs(`(() => {
          const sInp = document.getElementById('ide-sidebar-search');
          sInp.value = '';
          sInp.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-quiet-1"]')`),
          'Clearing flat search re-hides closed rows'
        );
        // Inline group rename on visible open group mounts contenteditable and commits cleanly
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-sel"] [data-group-ctx-menu]')?.click();
          document.querySelector('#ide-context-menu [data-group-act="rename"]')?.click();
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-sel"] .ide-tree-group-name[contenteditable="true"]'))`),
          'Inline group rename mounts contenteditable under Smart Fold'
        );
        await evalJs(`(() => {
          const el = document.querySelector('#ide-sidebar-tree [data-ide-group="grp-sf-sel"] .ide-tree-group-name[contenteditable="true"]');
          if (el) {
            el.textContent = 'Selected Group Renamed';
            el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          }
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`!document.querySelector('#ide-sidebar-tree .ide-tree-group-name[contenteditable="true"]') && Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-sel-1"]'))`),
          'Inline rename commits and keeps open group visible'
        );

        // 5. Toggle Smart Fold OFF restores closed chats and pre-existing manual collapse states
        await evalJs(`document.getElementById('ide-smart-fold-btn')?.click()`);
        await waitCond42(
          () => evalJs(`document.getElementById('ide-smart-fold-btn')?.getAttribute('aria-pressed') === 'false'`),
          'Smart Fold toggle OFF'
        );
        const offCheck42 = await evalJs(`(() => {
          const isExp = (g) => document.querySelector('#ide-sidebar-tree [data-ide-group="' + g + '"] .ide-tree-group-btn')?.getAttribute('aria-expanded') === 'true';
          const hasRow = (id) => Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="' + id + '"]'));
          return {
            quietOpen: isExp('grp-sf-quiet'),
            quietRowBack: hasRow('sf-quiet-1'),
            mixOpen: isExp('grp-sf-mix'),
            selOpen: isExp('grp-sf-sel'),
            ugOpen: isExp('ungrouped'),
            ugClosedBack: hasRow('sf-ug-closed')
          };
        })()`);
        assert.strictEqual(offCheck42.quietOpen, true, 'Smart Fold OFF must restore Quiet Group open');
        assert.strictEqual(offCheck42.quietRowBack, true, 'Smart Fold OFF must restore closed rows inside Quiet Group');
        assert.strictEqual(offCheck42.mixOpen, false, 'Smart Fold OFF must restore Mixed Group collapsed');
        assert.strictEqual(offCheck42.selOpen, false, 'Smart Fold OFF must restore Selected Group collapsed');
        assert.strictEqual(offCheck42.ugOpen, true, 'Smart Fold OFF must restore Ungrouped open');
        assert.strictEqual(offCheck42.ugClosedBack, true, 'Smart Fold OFF must restore closed Ungrouped chats');

        // Verify mobile status-filter chip expands manually-collapsed group when Smart Fold is OFF
        const mobFilterExp42 = await evalJs(`(async () => {
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          document.querySelector('#sess-status-chips [data-status-filter="needs_input"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          const mixExp = document.querySelector('#sessions-full-list [data-session-group="grp-sf-mix"] [data-group-act="toggle"]')?.getAttribute('aria-expanded') === 'true';
          const waitShown = Boolean(document.querySelector('#sessions-full-list [data-session-id="sf-mix-closed"]'));
          document.querySelector('#sess-status-chips [data-status-filter="all"]')?.click();
          document.querySelector('[data-tab="chat"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
          return { mixExp, waitShown };
        })()`);
        assert.strictEqual(mobFilterExp42.mixExp, true, 'Mobile status filter must auto-expand manually collapsed group when Smart Fold is OFF');
        assert.strictEqual(mobFilterExp42.waitShown, true, 'Mobile status filter must reveal matching waiting card');

        // 6. Command Palette toggle-smart-fold turns Smart Fold back ON
        await evalJs(`(() => {
          document.getElementById('open-cmd-palette')?.click();
          const inp = document.getElementById('cmd-input');
          if (inp) {
            inp.value = 'smart fold';
            inp.dispatchEvent(new Event('input', { bubbles: true }));
          }
          document.querySelector('#cmd-results [data-cmd-act="toggle-smart-fold"]')?.click();
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`document.getElementById('ide-smart-fold-btn')?.getAttribute('aria-pressed') === 'true'`),
          'Cmd+K toggle-smart-fold enabled Smart Fold'
        );

        // 7. Mobile 390x844 (dark & light) + 320x568 zero horizontal overflow + #btn-sess-smart-fold + closing last open tab leaves 0 fabricated tabs
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const mob42 = await evalJs(`(async () => {
          document.querySelector('[data-tab="sessions"]')?.click();
          await new Promise((r) => setTimeout(r, 80));
          const btn = document.getElementById('btn-sess-smart-fold');
          const pressedOn = btn?.getAttribute('aria-pressed') === 'true';
          const btnVisible = Boolean(btn && !btn.hidden);
          const hasCard = (id) => Boolean(document.querySelector('#sessions-full-list [data-session-id="' + id + '"]'));
          const quietHiddenMob = !document.querySelector('#sessions-full-list [data-session-group="grp-sf-quiet"]');
          const closedHiddenMob = !hasCard('sf-ug-closed') && !hasCard('sf-quiet-1');
          const openShownMob = hasCard('sf-sel-1') && hasCard('sf-ug-open');
          const closeBtnShownMob = Boolean(document.querySelector('#sessions-full-list [data-session-id="sf-sel-1"] [data-close-editor-tab="sf-sel-1"]'));
          const over390Dark = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          document.documentElement.setAttribute('data-theme', 'light');
          await new Promise((r) => setTimeout(r, 30));
          const over390Light = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          document.documentElement.setAttribute('data-theme', 'dark');
          return { btnVisible, pressedOn, quietHiddenMob, closedHiddenMob, openShownMob, closeBtnShownMob, over390Dark, over390Light };
        })()`);
        assert.strictEqual(mob42.btnVisible, true, 'Mobile #btn-sess-smart-fold must be visible');
        assert.strictEqual(mob42.pressedOn, true, 'Mobile #btn-sess-smart-fold must reflect Smart Fold ON');
        assert.strictEqual(mob42.quietHiddenMob, true, 'Mobile Sessions Smart Fold must hide empty closed group');
        assert.strictEqual(mob42.closedHiddenMob, true, 'Mobile Sessions Smart Fold must hide closed chats');
        assert.strictEqual(mob42.openShownMob, true, 'Mobile Sessions Smart Fold must show open-tab chats');
        assert.strictEqual(mob42.closeBtnShownMob, true, 'Mobile Sessions open cards must render Close Tab button');
        assert.strictEqual(mob42.over390Dark, 0, 'Mobile 390x844 dark mode must have 0px horizontal overflow');
        assert.strictEqual(mob42.over390Light, 0, 'Mobile 390x844 light mode must have 0px horizontal overflow');

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 2, mobile: true }, sessionId);
        const over320 = await evalJs(`(async () => {
          await new Promise((r) => setTimeout(r, 40));
          return Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        })()`);
        assert.strictEqual(over320, 0, 'Mobile 320x568 must have 0px horizontal overflow with Smart Fold button');

        // Closing the remaining open tabs under Smart Fold shows empty state + Turn Off button WITHOUT fabricating closed rows into tabs
        await evalJs(`(() => {
          document.querySelector('#sessions-full-list [data-close-editor-tab="sf-sel-1"]')?.click();
          document.querySelector('#sessions-full-list [data-close-editor-tab="sf-ug-open"]')?.click();
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`Boolean(document.querySelector('#sessions-full-list .sess-empty-panel [data-toggle-smart-fold]'))`),
          'Mobile empty state shows Turn Off Smart Fold button when 0 tabs remain'
        );
        const noFabCheck42 = await evalJs(`(() => {
          const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          return { tabs: p.openEditorTabs || [], selected: p.selectedThreadId };
        })()`);
        assert.deepStrictEqual(noFabCheck42.tabs, [], 'Closing last open tab under Smart Fold must NOT fabricate closed rows into openEditorTabs');
        assert.strictEqual(noFabCheck42.selected, '__new__', 'Closing last open tab under Smart Fold must switch to __new__ draft');

        // Creating a new empty group under Smart Fold with 0 open tabs shows the new group on both Mobile & Desktop instead of empty state
        await evalJs(`(() => {
          window.__origPrompt42 = window.prompt;
          window.prompt = () => 'ZeroTab Group';
          document.querySelector('#ide-explorer-sidebar [data-group-act="create"]')?.click();
          window.prompt = window.__origPrompt42;
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`Array.from(document.querySelectorAll('#sessions-full-list [data-session-group]')).some((el) => el.textContent.includes('ZeroTab Group'))`),
          'Mobile Sessions renders newly created group even with 0 open tabs under Smart Fold'
        );

        // Archiving the sole selected/open tab on host push while Smart Fold is ON must switch ensureSelectedThread to __new__ and NEVER fabricate closed rows[0] into openEditorTabs
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          document.querySelector('[data-tab="chat"]')?.click();
          const sInp = document.getElementById('ide-sidebar-search');
          sInp.value = 'Active Selected Thread';
          sInp.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`Boolean(document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-sel-1"]'))`),
          'search reveals sf-sel-1 before reopen'
        );
        await evalJs(`(() => {
          document.querySelector('#ide-sidebar-tree [data-ide-open-session="sf-sel-1"]')?.click();
          const sInp = document.getElementById('ide-sidebar-search');
          sInp.value = '';
          sInp.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === 'sf-sel-1'`),
          'sf-sel-1 opened via real sidebar click'
        );
        for (const s of wsSockets42) {
          sendWsJson42(s, {
            type: 'rowPatch',
            deviceId: 'sf-dev-local',
            seq: 3,
            generatedAt: Date.now(),
            upserts: [{ ...baseRows42[5], archived: true, open: false, active: false, at: Date.now() }],
            removedIds: [],
            removedKeys: []
          });
        }
        await waitCond42(
          () => evalJs(`(() => {
            const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
            return p.selectedThreadId === '__new__' && (!Array.isArray(p.openEditorTabs) || p.openEditorTabs.length === 0) && Array.from(document.querySelectorAll('#ide-sidebar-tree .ide-tree-group')).some((el) => el.textContent.includes('ZeroTab Group'));
          })()`),
          'ensureSelectedThread switches to __new__ with 0 fabricated tabs and Desktop sidebar keeps ZeroTab Group visible'
        );

        // 8. Reload continuity keeps smartFoldGroups=true
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => { window.__theoPreReload = 1; location.reload(); return true; })()`);
        await waitCond42(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'reload continuity for Adversarial #42'
        );
        const reloadOn42 = await evalJs(
          `JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').smartFoldGroups === true`
        );
        assert.strictEqual(reloadOn42, true, 'Reload must retain smartFoldGroups=true preference');

        // 9. Cloud Relay get_theo LWW reconciles newer smartFold=false from peer device into S.prefs.smartFoldGroups
        const cloudSfTs42 = Date.now() + 950000;
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs.disconnectAll();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
            activeTab: 'chat',
            sidebarFilter: 'all',
            sessStatus: 'all',
            cloudUrl: ${JSON.stringify(baseUrl)} + '/mock-store-42',
            cloudKey: 'mock-cloud-key-42',
            smartFoldGroups: true,
            smartFoldGroupsUpdatedAt: 1000
          }));
          location.reload();
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`),
          'Adversarial #42 Cloud Relay reload'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
          window.__origFetch42 = window.fetch;
          window.fetch = async (url, init) => {
            const u = String(url || '');
            if (u.includes('/mock-store-42')) {
              return new Response(JSON.stringify({
                ok: true,
                docs: {
                  device_states: {
                    'sf-dev-local': {
                      updatedAt: ${cloudSfTs42},
                      device: { id: 'sf-dev-local', name: 'Work Local 42' },
                      snapshot: {
                        generatedAt: ${cloudSfTs42},
                        device: { id: 'sf-dev-local', name: 'Work Local 42' },
                        groups: ${JSON.stringify(baseGroups42)},
                        smartFold: false,
                        smartFoldUpdatedAt: ${cloudSfTs42},
                        rows: ${JSON.stringify(baseRows42)}
                      }
                    }
                  }
                }
              }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            if (u.includes('/api/ping') || u.includes('/api/state')) {
              return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
            }
            return window.__origFetch42(url, init);
          };
          window.dispatchEvent(new Event('focus'));
          return true;
        })()`);
        await waitCond42(
          () => evalJs(`(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.smartFoldGroups === false && Number(p.smartFoldGroupsUpdatedAt || 0) === ${cloudSfTs42}; })()`),
          'Cloud Relay get_theo LWW updates smartFoldGroups=false'
        );
        await evalJs(`(() => {
          window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
          if (window.__origFetch42) { window.fetch = window.__origFetch42; delete window.__origFetch42; }
          return true;
        })()`);

        console.log('[PASS] Adversarial #42: Smart Fold sidebar mode (open-tab-only, empty-group hide, auto-expand open groups, Hide Desktop co-visibility, header toggle, hover-freeze, explicit close-tab, zero-open empty state + no tab fabrication, flat/search/archived bypass, Cmd+K, mobile 390/320px dark/light, Cloud Relay LWW, v126 continuity) verified');
      } finally {
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of wsSockets42) { try { s.destroy(); } catch {} }
        try { wsSrv42.closeAllConnections?.(); } catch {}
        await new Promise((r) => wsSrv42.close(r));
      }
    }

    // ---- Adversarial #43: Pulse Manufacturing Top-Up card (behind -> Run CTA, running, done -> summary + Dismiss, failed -> Diagnose in Session, desktop + 390/320 mobile 0px overflow, v126 SW) ----
    {
      const nodeCrypto43 = require('crypto');
      const wsSockets43 = new Set();
      const recvCmds43 = [];
      let mfgState43 = {
        behind: true,
        cutoff: '2026-12-02',
        reportDate: '2026-12-03',
        coreHash: '01105f7d13',
        totalAddedDays: 3,
        totalEditedDays: 1,
        companies: [
          { company: 'WTC', addedDays: 2, editedDays: 1, editedNetUsd: 420 },
          { company: 'BBConstruction', addedDays: 1, editedDays: 0, editedNetUsd: 0 }
        ],
        phase: '',
        phaseLabel: '',
        runId: '',
        trigger: '',
        untilDate: '',
        startedAtMs: 0,
        finishedAtMs: 0,
        noChanges: false,
        summaryCard: null,
        failedStage: '',
        errorSummary: '',
        diagnosticPrompt: ''
      };
      const sendWsJson43 = (sock, obj) => {
        if (!sock || sock.destroyed || !sock.writable) return false;
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const len = payload.length;
        let header;
        if (len < 126) {
          header = Buffer.from([0x81, len]);
        } else if (len < 65536) {
          header = Buffer.allocUnsafe(4);
          header[0] = 0x81;
          header[1] = 126;
          header.writeUInt16BE(len, 2);
        } else {
          header = Buffer.allocUnsafe(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(BigInt(len), 2);
        }
        sock.write(Buffer.concat([header, payload]));
        return true;
      };
      const pushState43 = () => {
        const snap = {
          generatedAt: Date.now(),
          device: { id: 'mfg-dev-1', name: 'Office Desktop' },
          mfgTopup: { ...mfgState43 },
          groups: [],
          rows: []
        };
        for (const s of wsSockets43) {
          sendWsJson43(s, {
            type: 'state',
            device: { id: 'mfg-dev-1', name: 'Office Desktop', role: 'host' },
            devices: [{ id: 'mfg-dev-1', name: 'Office Desktop', online: true, local: true }],
            state: snap
          });
        }
      };
      const wsSrv43 = http.createServer((_req, res) => { res.writeHead(404); res.end(); });
      wsSrv43.on('upgrade', (req, socket) => {
        const key = req.headers['sec-websocket-key'];
        if (!key) { socket.destroy(); return; }
        const accept = nodeCrypto43.createHash('sha1').update(String(key).trim() + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '', ''].join('\r\n'));
        wsSockets43.add(socket);
        let buf = Buffer.alloc(0);
        socket.on('data', (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let offset = 2;
            if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); offset = 4; }
            else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); offset = 10; }
            const totalNeeded = offset + (masked ? 4 : 0) + len;
            if (buf.length < totalNeeded) return;
            const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
            const rawPayload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), totalNeeded));
            buf = buf.subarray(totalNeeded);
            if (masked && maskKey) for (let i = 0; i < rawPayload.length; i += 1) rawPayload[i] ^= maskKey[i % 4];
            if (opcode === 0x8) { try { socket.end(); } catch {} return; }
            if (opcode === 0x9) {
              if (!socket.destroyed && socket.writable) {
                socket.write(Buffer.concat([Buffer.from([0x8a, Math.min(125, rawPayload.length)]), rawPayload.subarray(0, 125)]));
              }
              continue;
            }
            if (opcode !== 0x1) continue;
            let m;
            try { m = JSON.parse(rawPayload.toString('utf8')); } catch { continue; }
            if (m && (m.type === 'auth' || m.type === 'auth_client')) {
              sendWsJson43(socket, {
                type: 'auth_ok',
                role: 'client',
                supportsRowPatch: true,
                seq: 1,
                device: { id: 'mfg-dev-1', name: 'Office Desktop', role: 'host' },
                devices: [{ id: 'mfg-dev-1', name: 'Office Desktop', online: true, local: true }],
                state: { generatedAt: Date.now(), device: { id: 'mfg-dev-1', name: 'Office Desktop' }, mfgTopup: { ...mfgState43 }, groups: [], rows: [] }
              });
            } else if (m && m.type === 'rpc') {
              recvCmds43.push(m.cmd);
              const act = m.cmd?.action || m.cmd?.subAction || '';
              if (act === 'runMfgTopup') {
                mfgState43 = { ...mfgState43, phase: 'extracting', phaseLabel: 'Extracting SharePoint workbooks', runId: 'run-43', startedAtMs: Date.now() - 12000, untilDate: '2026-12-02' };
                sendWsJson43(socket, { type: 'rpc_result', reqId: m.reqId, ok: true, result: { ok: true, started: true, runId: 'run-43' } });
                pushState43();
              } else if (act === 'dismissMfgTopupResult') {
                mfgState43 = { ...mfgState43, behind: false, phase: '', phaseLabel: '', summaryCard: null, errorSummary: '', failedStage: '', diagnosticPrompt: '' };
                sendWsJson43(socket, { type: 'rpc_result', reqId: m.reqId, ok: true, result: { ok: true, dismissed: true } });
                pushState43();
              } else {
                sendWsJson43(socket, { type: 'rpc_result', reqId: m.reqId, ok: true, result: { ok: true } });
              }
            }
          }
        });
        socket.on('close', () => wsSockets43.delete(socket));
        socket.on('error', () => wsSockets43.delete(socket));
      });
      await new Promise((r) => wsSrv43.listen(0, '127.0.0.1', r));
      const wsPort43 = wsSrv43.address().port;
      const waitCond43 = async (fn, label, timeoutMs = 4500) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (await fn()) return true;
          await new Promise((r) => setTimeout(r, 40));
        }
        throw new Error(`Adversarial #43 timeout: ${label}`);
      };
      try {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`(() => {
          window.__theoPreReload = 1;
          window.__theoTestWs?.disconnectAll?.();
          localStorage.setItem('theo_remote_cache_v3', '{}');
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'pulse', sidebarFilter: 'all', sessStatus: 'all' }));
          location.reload();
          return true;
        })()`);
        await waitCond43(() => evalJs(`Boolean(!window.__theoPreReload && document.readyState === 'complete' && window.__theoTestWs)`), 'clean boot #43');
        await evalJs(`(() => {
          window.__THEO_ALLOW_MOCK_WS = true;
          window.__THEO_MOCK_BRIDGE_TOKEN = 'test-token-hex';
          window.__theoTestWs.connectLocalWs('http://127.0.0.1:${wsPort43}', { wsPath: '/ws' });
          document.querySelector('[data-tab="pulse"]')?.click();
          return true;
        })()`);
        await waitCond43(() => evalJs(`Boolean(document.querySelector('#pulse-mfg-topup-card [data-mfg-topup-act="run"]'))`), 'behind CTA rendered');

        const behindInfo43 = await evalJs(`(() => {
          const card = document.getElementById('pulse-mfg-topup-card');
          const chips = Array.from(card?.querySelectorAll('.pulse-mfg-topup-chip') || []).map((el) => el.textContent.trim());
          return { text: card?.textContent || '', chips, over: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) };
        })()`);
        assert.ok(behindInfo43.text.includes('Manufacturing Workbooks Ahead of Seed'), 'Behind card title mismatch');
        assert.ok(behindInfo43.chips.some((c) => c.includes('WTC: +2d / 1d ed')), 'Behind card company chip mismatch');
        assert.strictEqual(behindInfo43.over, 0, 'Desktop Pulse behind card must have 0px overflow');

        await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.querySelector('#pulse-mfg-topup-card [data-mfg-topup-act="run"]')?.click(); return true; })()`);
        await waitCond43(() => evalJs(`window.__theoLastQuarantinedCmd?.action === 'runMfgTopup' && window.__theoLastQuarantinedCmd?.targetDeviceId === 'mfg-dev-1'`), 'runMfgTopup command dispatched');
        await waitCond43(() => evalJs(`Boolean(document.getElementById('pulse-mfg-topup-card')?.classList.contains('is-running'))`), 'optimistic running card rendered');

        mfgState43 = { ...mfgState43, phase: 'extracting', phaseLabel: 'Extracting SharePoint workbooks', runId: 'run-43', startedAtMs: Date.now() - 12000, untilDate: '2026-12-02' };
        pushState43();
        await waitCond43(() => evalJs(`String(document.getElementById('pulse-mfg-topup-card')?.textContent || '').includes('Extracting SharePoint workbooks')`), 'ws extracting phase rendered');

        mfgState43 = {
          ...mfgState43,
          behind: false,
          phase: 'done',
          phaseLabel: 'Live',
          finishedAtMs: Date.now(),
          summaryCard: {
            untilDate: '2026-12-02',
            coreHash: '01105f7d13',
            recordsHash: '9d4284e821',
            addedCount: 4,
            editedCount: 1,
            foldedCount: 2,
            salesTtcUsd: 123456.78,
            opProfitUsd: 23456.78,
            elapsedSec: 47,
            noChanges: false
          }
        };
        pushState43();
        await waitCond43(() => evalJs(`Boolean(document.querySelector('#pulse-mfg-topup-card.is-ready [data-mfg-topup-act="dismiss"]'))`), 'done card rendered');

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const doneMob43 = await evalJs(`(async () => {
          await new Promise((r) => setTimeout(r, 40));
          const card = document.getElementById('pulse-mfg-topup-card');
          return { text: card?.textContent || '', over390: Math.max(0, document.documentElement.scrollWidth - window.innerWidth) };
        })()`);
        assert.ok(doneMob43.text.includes('Sales TTC $123,456.78') && doneMob43.text.includes('Op Profit $23,456.78'), 'Done card must display financial summary chips');
        assert.strictEqual(doneMob43.over390, 0, 'Mobile 390x844 done card must have 0px overflow');

        await evalJs(`(() => { window.__theoLastQuarantinedCmd = null; document.querySelector('#pulse-mfg-topup-card [data-mfg-topup-act="dismiss"]')?.click(); return true; })()`);
        await waitCond43(() => evalJs(`window.__theoLastQuarantinedCmd?.action === 'dismissMfgTopupResult'`), 'dismissMfgTopupResult command dispatched');
        await waitCond43(() => evalJs(`!document.getElementById('pulse-mfg-topup-card')`), 'dismiss removes card');

        mfgState43 = {
          ...mfgState43,
          behind: true,
          phase: 'failed',
          phaseLabel: 'Stopped at extracting',
          finishedAtMs: Date.now(),
          failedStage: 'extracting',
          errorSummary: 'Graph timeout on WTC workbook',
          diagnosticPrompt: 'Diagnose Graph timeout in topup_from_sharepoint.py for WTC'
        };
        pushState43();
        await waitCond43(() => evalJs(`Boolean(document.querySelector('#pulse-mfg-topup-card.is-off [data-mfg-topup-act="diagnose"]'))`), 'failed card rendered');
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 2, mobile: true }, sessionId);
        const over320Failed = await evalJs(`(async () => { await new Promise((r) => setTimeout(r, 40)); return Math.max(0, document.documentElement.scrollWidth - window.innerWidth); })()`);
        assert.strictEqual(over320Failed, 0, 'Mobile 320x568 failed card must have 0px overflow');

        await evalJs(`(() => { document.querySelector('#pulse-mfg-topup-card [data-mfg-topup-act="diagnose"]')?.click(); return true; })()`);
        await waitCond43(() => evalJs(`String(document.getElementById('composer-input')?.value || '').includes('Diagnose Graph timeout')`), 'diagnose populates composer input');

        console.log('[PASS] Adversarial #43: Pulse Manufacturing Top-Up card (behind CTA, running state, done summary + Dismiss, failed Diagnose-in-Session, 390/320px 0px overflow) verified');
      } finally {
        try { await evalJs('window.__theoTestWs?.disconnectAll?.()'); } catch {}
        for (const s of wsSockets43) { try { s.destroy(); } catch {} }
        try { wsSrv43.closeAllConnections?.(); } catch {}
        await new Promise((r) => wsSrv43.close(r));
      }
    }

    // Adversarial #44: Assistant response copy button & fenced code copy button (#view-chat)
    {
      const now44 = Date.now();
      const sid44 = 's44-copy';
      const snap44 = {
        generatedAt: now44,
        device: { id: 'dev-44', name: 'Office PC' },
        groups: [],
        rows: [
          {
            id: sid44,
            key: `antigravity:${sid44}`,
            provider: 'antigravity',
            deviceId: 'dev-44',
            title: 'Accessing The Sandbox',
            status: 'completed',
            open: true,
            at: now44
          }
        ]
      };
      const threads44 = {
        [sid44]: {
          id: sid44,
          provider: 'antigravity',
          messages: [
            { id: 'u-44', role: 'user', text: 'whats the password?', createdAt: new Date(now44 - 25000).toISOString() },
            {
              id: 'a-44a',
              role: 'assistant',
              text: 'Let me check that first.',
              toolCalls: [{ name: 'run_command', kind: 'command', label: 'Ran', summary: 'Read demo_passcode from aeg-cloudflare-demo.json' }],
              createdAt: new Date(now44 - 20000).toISOString()
            },
            {
              id: 'a-44b',
              role: 'assistant',
              text: '`EA8W-WH4E-4873`',
              createdAt: new Date(now44 - 5000).toISOString()
            },
            { id: 'u-44c', role: 'user', text: 'show sql', createdAt: new Date(now44 - 4000).toISOString() },
            { id: 'a-44c', role: 'assistant', text: 'Run this:\n\n```sql\nSELECT 1;\n```', createdAt: new Date(now44 - 2000).toISOString() },
            { id: 'u-44d', role: 'user', text: 'check `USER-NO-COPY` please', createdAt: new Date(now44 - 1500).toISOString() },
            {
              id: 'a-44d',
              role: 'assistant',
              text: 'Deployed Worker `7107f808` with flag `--until 2026-12-02`; see [`--docs`](https://example.com/docs).',
              artifacts: [
                {
                  title: 'Walkthrough',
                  summary: 'Summary with `SUMMARY-NO-COPY`',
                  content: 'Body token `ART-BODY-TOKEN`.'
                }
              ],
              createdAt: new Date(now44 - 1000).toISOString()
            }
          ]
        }
      };

      const prevMock44 = srv.mockStatePayload;
      try {
        srv.mockStatePayload = snap44;
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`((snapJson, threadsJson, originUrl) => {
          const snap = JSON.parse(snapJson);
          const threads = JSON.parse(threadsJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          prefs.theme = 'dark';
          prefs.themeUserSet = true;
          prefs.palette = 'graphite';
          prefs.activeTab = 'chat';
          prefs.composerMode = 'reply';
          prefs.newSessionGroupId = '';
          prefs.desktopWorkbenchBootV92 = true;
          prefs.selectedThreadId = 's44-copy';
          prefs.openEditorTabs = ['s44-copy'];
          prefs.customBridgeUrl = originUrl;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
          try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
          window.__p44OldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap44))}, ${JSON.stringify(JSON.stringify(threads44))}, ${JSON.stringify(baseUrl)})`);

        let ready44 = false;
        for (let i = 0; i < 80 && !ready44; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready44 = await evalJs(`!window.__p44OldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream [data-copy-turn]')) && Boolean(document.querySelector('#chat-stream [data-copy-code-block]'))`).catch(() => false);
        }
        if (!ready44) {
          const diag44 = await evalJs(`({
            oldPage: Boolean(window.__p44OldPage),
            readyState: document.readyState,
            prefs: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'),
            turnCount: document.querySelectorAll('#chat-stream [data-copy-turn]').length,
            codeCount: document.querySelectorAll('#chat-stream [data-copy-code-block]').length,
            streamHtml: (document.getElementById('chat-stream')?.innerHTML || '').slice(0, 600)
          })`).catch((e) => ({ err: String(e) }));
          throw new Error('Adversarial #44 reload diag: ' + JSON.stringify(diag44));
        }
        assert.strictEqual(ready44, true, 'Adversarial #44 reload must render [data-copy-turn] and [data-copy-code-block]');

        const copyRes44 = await evalJs(`(async () => {
          const origWrite = navigator.clipboard?.writeText?.bind(navigator.clipboard);
          const copied = [];
          try {
            if (navigator.clipboard) {
              navigator.clipboard.writeText = async (t) => { copied.push(String(t)); };
            }
            const stream = document.getElementById('chat-stream');
            const turnBtn = stream?.querySelector('[data-copy-turn]');
            const codeBtn = stream?.querySelector('[data-copy-code-block]');
            const titleCount = stream?.querySelectorAll('[data-copy-turn][title], [data-copy-code-block][title], .md-inline-code[title]')?.length || 0;
            turnBtn?.click();
            await new Promise((r) => setTimeout(r, 30));
            const turnBtnCopiedCls = Boolean(turnBtn?.classList.contains('is-copied'));
            codeBtn?.click();
            await new Promise((r) => setTimeout(r, 30));
            const codeBtnCopiedCls = Boolean(codeBtn?.classList.contains('is-copied'));

            const toastCountBefore = document.querySelectorAll('#toast-stack .toast').length;
            const inlineCodes = Array.from(stream?.querySelectorAll('.turn-bubble.assistant .turn-text .md-inline-code') || []);
            const workerCode = inlineCodes.find((el) => el.textContent === '7107f808');
            const flagCode = inlineCodes.find((el) => el.textContent === '--until 2026-12-02');
            const linkCode = inlineCodes.find((el) => el.textContent === '--docs');
            const artBodyCode = stream?.querySelector('.vs-artifact-body.turn-text .md-inline-code');
            const artSummaryCode = stream?.querySelector('.vs-artifact-summary .md-inline-code');
            const userCode = stream?.querySelector('.turn-bubble.user .md-inline-code');
            linkCode?.closest('a')?.addEventListener('click', (e) => e.preventDefault(), { once: true });

            const rectBefore = workerCode?.getBoundingClientRect();
            workerCode?.click();
            await new Promise((r) => setTimeout(r, 30));
            const rectAfter = workerCode?.getBoundingClientRect();
            const workerWidthDelta = rectBefore && rectAfter ? Math.abs(rectAfter.width - rectBefore.width) : -1;
            const workerHeightDelta = rectBefore && rectAfter ? Math.abs(rectAfter.height - rectBefore.height) : -1;
            const workerCopiedCls = Boolean(workerCode?.classList.contains('is-copied') && workerCode?.getAttribute('data-copied') === '1');
            const workerTextUnchanged = workerCode?.textContent === '7107f808';

            flagCode?.click();
            await new Promise((r) => setTimeout(r, 30));
            const flagCopiedCls = Boolean(flagCode?.classList.contains('is-copied'));

            artBodyCode?.click();
            await new Promise((r) => setTimeout(r, 30));
            const artBodyCopiedCls = Boolean(artBodyCode?.classList.contains('is-copied'));

            const copiedCountBeforeIgnored = copied.length;
            linkCode?.click();
            artSummaryCode?.click();
            userCode?.click();
            await new Promise((r) => setTimeout(r, 30));
            const ignoredCopiedDelta = copied.length - copiedCountBeforeIgnored;

            // Non-collapsed selection guard
            let selIgnoredDelta = -1;
            if (flagCode && flagCode.firstChild && typeof window.getSelection === 'function') {
              const range = document.createRange();
              range.setStart(flagCode.firstChild, 0);
              range.setEnd(flagCode.firstChild, 5);
              const sel = window.getSelection();
              sel.removeAllRanges();
              sel.addRange(range);
              const beforeSel = copied.length;
              flagCode.click();
              await new Promise((r) => setTimeout(r, 30));
              selIgnoredDelta = copied.length - beforeSel;
              sel.removeAllRanges();
            }

            // Highlighted <mark class="chat-search-hit"> child preservation
            let markPreserved = false;
            let markCopiedVal = '';
            if (workerCode) {
              workerCode.innerHTML = '<mark class="chat-search-hit">7107</mark>f808';
              const beforeMark = copied.length;
              workerCode.click();
              await new Promise((r) => setTimeout(r, 30));
              markPreserved = Boolean(workerCode.querySelector('mark.chat-search-hit'));
              markCopiedVal = copied.length > beforeMark ? copied[copied.length - 1] : '';
            }

            const toastCountAfter = document.querySelectorAll('#toast-stack .toast').length;

            return {
              hasTurnBtn: Boolean(turnBtn),
              hasCodeBtn: Boolean(codeBtn),
              titleCount,
              copied,
              turnBtnCopiedCls,
              codeBtnCopiedCls,
              workerWidthDelta,
              workerHeightDelta,
              workerCopiedCls,
              workerTextUnchanged,
              flagCopiedCls,
              artBodyCopiedCls,
              ignoredCopiedDelta,
              selIgnoredDelta,
              markPreserved,
              markCopiedVal,
              toastAdded: toastCountAfter - toastCountBefore
            };
          } finally {
            if (origWrite && navigator.clipboard) navigator.clipboard.writeText = origWrite;
          }
        })()`);
        assert.strictEqual(copyRes44.hasTurnBtn, true, 'Assistant turn must render [data-copy-turn] button');
        assert.strictEqual(copyRes44.hasCodeBtn, true, 'Fenced code block must render [data-copy-code-block] button');
        assert.strictEqual(copyRes44.titleCount, 0, 'Copy controls and inline code pills must have zero native [title] attributes');
        assert.strictEqual(copyRes44.copied[0], 'EA8W-WH4E-4873', 'Assistant copy must exclude "Ran..." tool text, pre-tool narration, and surrounding backticks');
        assert.strictEqual(copyRes44.copied[1], 'SELECT 1;', 'Code block copy button must copy exact inner fenced code');
        assert.strictEqual(copyRes44.copied[2], '7107f808', 'Inline code pill click must copy exact token text');
        assert.strictEqual(copyRes44.copied[3], '--until 2026-12-02', 'Inline code pill with spaces/flags must copy exact text');
        assert.strictEqual(copyRes44.copied[4], 'ART-BODY-TOKEN', 'Inline code pill inside .vs-artifact-body.turn-text must copy exact text');
        assert.strictEqual(copyRes44.turnBtnCopiedCls, true);
        assert.strictEqual(copyRes44.codeBtnCopiedCls, true);
        assert.strictEqual(copyRes44.workerCopiedCls, true);
        assert.strictEqual(copyRes44.workerTextUnchanged, true);
        assert.strictEqual(copyRes44.workerWidthDelta, 0, 'Inline code copied flash must cause 0px width shift');
        assert.strictEqual(copyRes44.workerHeightDelta, 0, 'Inline code copied flash must cause 0px height shift');
        assert.strictEqual(copyRes44.flagCopiedCls, true);
        assert.strictEqual(copyRes44.artBodyCopiedCls, true);
        assert.strictEqual(copyRes44.ignoredCopiedDelta, 0, 'Inline code inside links, artifact summary, or user turns must not tap-copy');
        assert.strictEqual(copyRes44.selIgnoredDelta, 0, 'Non-collapsed text selection across inline code must not hijack click to copy');
        assert.strictEqual(copyRes44.markPreserved, true, 'Tap-to-copy must preserve child <mark class="chat-search-hit"> nodes');
        assert.strictEqual(copyRes44.markCopiedVal, '7107f808', 'Tap-to-copy with <mark> highlight must still copy exact textContent');
        assert.strictEqual(copyRes44.toastAdded, 0, 'Inline code tap-to-copy must not spam toast notifications');

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const mob44 = await evalJs(`(async () => {
          await new Promise((r) => setTimeout(r, 40));
          const origWrite = navigator.clipboard?.writeText?.bind(navigator.clipboard);
          const mobCopied = [];
          try {
            if (navigator.clipboard) {
              navigator.clipboard.writeText = async (t) => { mobCopied.push(String(t)); };
            }
            const pill = document.querySelector('#chat-stream .turn-bubble.assistant .turn-text .md-inline-code');
            pill?.click();
            await new Promise((r) => setTimeout(r, 30));
            return {
              over390: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
              mobCopied
            };
          } finally {
            if (origWrite && navigator.clipboard) navigator.clipboard.writeText = origWrite;
          }
        })()`);
        assert.strictEqual(mob44.over390, 0, 'Mobile 390x844 copy buttons view must have 0px overflow');
        assert.strictEqual(mob44.mobCopied.length, 1, 'Mobile 390x844 tap on inline code pill must copy');

        console.log('[PASS] Adversarial #44: Assistant response copy, fenced code copy & inline code tap-to-copy verified (0px mobile overflow)');
      } finally {
        srv.mockStatePayload = prevMock44 || null;
      }
    }

    // -------------------------------------------------------------------------
    // Adversarial Check #45: v134 Default Claude Opus 5.5 (XHigh) + Quota-Aware
    // 1-Tap Opus Pool Routing (Cross-Check / Propagate 5× / Trilingual / Docs)
    // -------------------------------------------------------------------------
    {
      const now45 = Date.now();
      const mkSnap45 = (agy3pPct, claudeWkPct, fablePct = 97) => ({
        ok: true,
        serverTime: now45,
        device: { id: 'host-45', name: 'Theo' },
        antigravityModelCatalog: {
          updatedAt: now45,
          activeDefaultModelId: 'MODEL_PLACEHOLDER_M427',
          models: [
            {
              modelId: 'MODEL_PLACEHOLDER_M427',
              slugId: 'gemini-4-carbon-high',
              label: 'Gemini 4 Carbon (High)',
              baseLabel: 'Gemini 4 Carbon',
              isFirstPartyGemini: true,
              supportsThinking: true,
              effortTier: 'high',
              inClientPicker: true,
              sortOrder: 0
            },
            {
              modelId: 'MODEL_PLACEHOLDER_M402',
              slugId: 'claude-opus-5-5-high',
              label: 'Claude Opus 5.5 (High)',
              baseLabel: 'Claude Opus 5.5',
              isClaudeLike: true,
              supportsThinking: true,
              effortTier: 'high',
              maxContextTokens: 840000,
              inClientPicker: true,
              sortOrder: 1
            }
          ]
        },
        providers: {
          antigravity: {
            accounts: [
              {
                id: 'antigravity:test',
                active: true,
                available: true,
                account: { email: 'agy-test@example.com', available: true, plan: 'Google AI Ultra' },
                usage: {
                  limits: [
                    { label: 'Weekly (7 day)', pct: 54, pool: 'gemini', key: 'weekly', expired: false, reset: now45 + 3600000 },
                    { label: 'Claude & GPT (5hr)', pct: 0, pool: '3p', key: '3p-session', expired: false, reset: now45 + 3600000 },
                    { label: 'Claude & GPT (7 day)', pct: agy3pPct, pool: '3p', key: '3p-weekly', expired: false, reset: now45 + 86400000 }
                  ]
                }
              }
            ]
          },
          claude: {
            accounts: [
              {
                id: 'claude:test',
                active: true,
                available: true,
                account: { email: 'claude-test@example.com', available: true, plan: 'Claude Ultra (10x)' },
                usage: {
                  limits: [
                    { label: 'Weekly (7 day)', pct: claudeWkPct, key: 'weekly', expired: false, reset: now45 + 86400000 },
                    { label: 'Fable limit', pct: fablePct, key: 'fable', expired: false, reset: now45 + 86400000 }
                  ]
                }
              }
            ]
          }
        },
        workspaces: [{ id: 'isabi-app', name: 'isabi-app', dirtyCount: 0 }],
        rows: [
          {
            id: 's45-agy',
            provider: 'antigravity',
            title: 'Check 45 Seed',
            status: 'completed',
            folder: 'isabi-app',
            open: true,
            at: now45 - 5000
          }
        ],
        groups: [],
        approvals: []
      });

      const prevMock45 = srv.mockStatePayload;
      try {
        const snap45A = mkSnap45(0, 62, 97);
        srv.mockStatePayload = snap45A;
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
        await evalJs(`((snapJson, originUrl) => {
          const snap = JSON.parse(snapJson);
          const prefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          delete prefs.opus55XhighDefaultMigrated;
          delete prefs.effortSelectionExplicit;
          prefs.modelSelectionExplicit = { antigravity: false, claude: false };
          prefs.selectedModelByProvider = { antigravity: 'gemini-4-argon', claude: 'claude-opus-4-7' };
          prefs.selectedThinkingEffort = { antigravity: 'high', claude: 'high' };
          prefs.activeTab = 'chat';
          prefs.composerMode = 'new-claude';
          prefs.selectedThreadId = '__new__';
          prefs.customBridgeUrl = originUrl;
          localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p45OldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap45A))}, ${JSON.stringify(baseUrl)})`);

        let ready45 = false;
        for (let i = 0; i < 80 && !ready45; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready45 = await evalJs(`!window.__p45OldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream .lp-opus-route-row [data-opus-route="cross-check"]'))`).catch(() => false);
        }
        assert.strictEqual(ready45, true, 'Adversarial #45 must render .lp-opus-route-row chips on Launchpad');

        const probe45A = await evalJs(`(async () => {
          const bootPrefs = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}');
          const claudeDefaultLabel = document.getElementById('composer-model-label')?.textContent?.trim() || '';
          const inp = document.getElementById('composer-input');
          if (inp) inp.value = 'Keep this draft prompt intact';
          const crossBadge = document.querySelector('[data-opus-route="cross-check"] .lp-opus-pool-tag')?.textContent?.trim() || '';
          document.querySelector('[data-opus-route="cross-check"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const afterCrossLabel = document.getElementById('composer-model-label')?.textContent?.trim() || '';
          const afterCrossDraft = document.getElementById('composer-input')?.value || '';
          const afterCrossProv = document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '';

          // PIN lock negative guard: must block [data-opus-route] mutation
          const pinOverlay = document.getElementById('pin-overlay');
          if (pinOverlay) pinOverlay.hidden = false;
          document.querySelector('[data-opus-route="propagate"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const afterPinLabel = document.getElementById('composer-model-label')?.textContent?.trim() || '';
          if (pinOverlay) pinOverlay.hidden = true;

          return {
            migratedFlag: bootPrefs.opus55XhighDefaultMigrated,
            migratedModel: bootPrefs.selectedModelByProvider?.claude,
            migratedEffort: bootPrefs.selectedThinkingEffort?.claude,
            claudeDefaultLabel,
            crossBadge,
            afterCrossLabel,
            afterCrossDraft,
            afterCrossProv,
            afterPinLabel,
            titleCount: document.querySelectorAll('[title]').length
          };
        })()`);
        assert.strictEqual(probe45A.migratedFlag, 1);
        assert.strictEqual(probe45A.migratedModel, 'claude-opus-5-5');
        assert.strictEqual(probe45A.migratedEffort, 'xhigh');
        assert.strictEqual(probe45A.claudeDefaultLabel, 'Claude Opus 5.5 (XHigh)', 'Claude Launchpad must default to Claude Opus 5.5 (XHigh)');
        assert.strictEqual(probe45A.crossBadge, '3P 100%', 'Cross-Check pill must surface untouched Antigravity 3P headroom');
        assert.strictEqual(probe45A.afterCrossProv, 'antigravity', 'Cross-Check must route to Antigravity 3P when untouched');
        assert.strictEqual(probe45A.afterCrossLabel, 'Claude Opus 5.5 (High)');
        assert.strictEqual(probe45A.afterCrossDraft, 'Keep this draft prompt intact', '1-tap Opus pool routing must preserve typed composer input');
        assert.strictEqual(probe45A.afterPinLabel, 'Claude Opus 5.5 (High)', 'PIN lock must block [data-opus-route] switches');
        assert.strictEqual(probe45A.titleCount, 0);

        // Failover when 3P is 95% used (5% free) and Claude Weekly is 35% used (65% free)
        const snap45B = mkSnap45(95, 35, 99);
        srv.mockStatePayload = snap45B;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p45bOldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap45B))})`);
        let ready45B = false;
        for (let i = 0; i < 80 && !ready45B; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready45B = await evalJs(`!window.__p45bOldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream [data-opus-route="cross-check"]'))`).catch(() => false);
        }
        assert.strictEqual(ready45B, true);

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
        const probe45B = await evalJs(`(async () => {
          await new Promise((r) => setTimeout(r, 40));
          const crossBadgeB = document.querySelector('[data-opus-route="cross-check"] .lp-opus-pool-tag')?.textContent?.trim() || '';
          document.querySelector('[data-opus-route="cross-check"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          return {
            crossBadgeB,
            provB: document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '',
            labelB: document.getElementById('composer-model-label')?.textContent?.trim() || '',
            over390: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
          };
        })()`);
        assert.strictEqual(probe45B.crossBadgeB, 'Wk 65%');
        assert.strictEqual(probe45B.provB, 'claude', 'When 3P < 15% free, Cross-Check must shift to Claude Weekly pool');
        assert.strictEqual(probe45B.labelB, 'Claude Opus 5.5 (XHigh)');
        assert.strictEqual(probe45B.over390, 0, 'Mobile 390x844 Launchpad with Opus route chips must have 0px overflow');

        // Additional Red-Team Gate #45 boundary, isolation & slash checks
        // 1) Propagate when Claude Weekly has 65% free vs Antigravity 3P 5% free -> claude
        const propRes = await evalJs(`(async () => {
          document.querySelector('[data-opus-route="propagate"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          return {
            prov: document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '',
            label: document.getElementById('composer-model-label')?.textContent?.trim() || ''
          };
        })()`);
        assert.strictEqual(propRes.prov, 'claude');
        assert.strictEqual(propRes.label, 'Claude Opus 5.5 (XHigh)');

        // 2) Prose on 3P 100% vs Claude Wk 38% + non-pollution on regular + New Antigravity + /opus-audit slash
        srv.mockStatePayload = snap45A;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p45cOldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap45A))})`);
        let ready45C = false;
        for (let i = 0; i < 80 && !ready45C; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready45C = await evalJs(`!window.__p45cOldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream [data-opus-route="prose"]'))`).catch(() => false);
        }
        assert.strictEqual(ready45C, true);
        const proseAndResetRes = await evalJs(`(async () => {
          document.querySelector('[data-opus-route="prose"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          const proseProv = document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '';
          const proseLabel = document.getElementById('composer-model-label')?.textContent?.trim() || '';
          document.querySelector('[data-comp-mode="new-antigravity"]')?.click();
          await new Promise((r) => setTimeout(r, 30));
          const resetLabel = document.getElementById('composer-model-label')?.textContent?.trim() || '';
          const resetPlaceholder = document.getElementById('composer-input')?.placeholder || '';
          const inp = document.getElementById('composer-input');
          if (inp) {
            inp.focus();
            inp.value = '/opus-audit';
            inp.setSelectionRange(inp.value.length, inp.value.length);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 25));
            document.querySelector('#composer-slash-popover .slash-pop-item[data-slash-pick="0"]')?.click();
            await new Promise((r) => setTimeout(r, 25));
          }
          const slashLabel = document.getElementById('composer-model-label')?.textContent?.trim() || '';
          const slashProv = document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '';
          return { proseProv, proseLabel, resetLabel, resetPlaceholder, slashLabel, slashProv };
        })()`);
        assert.strictEqual(proseAndResetRes.proseProv, 'antigravity', 'Prose must prefer Antigravity 3P (100% free) over Claude Wk (38% free)');
        assert.strictEqual(proseAndResetRes.proseLabel, 'Claude Opus 5.5 (High)');
        assert.strictEqual(/Opus/i.test(proseAndResetRes.resetLabel), false, 'Normal + Antigravity session after Opus route must keep its Gemini default');
        assert.strictEqual(proseAndResetRes.resetPlaceholder.includes('Ask anything'), true, 'Regular new session must reset Opus route placeholder');
        assert.strictEqual(proseAndResetRes.slashProv, 'antigravity');
        assert.strictEqual(proseAndResetRes.slashLabel, 'Claude Opus 5.5 (High)');

        // 3) Exhausted 3P (100% used = 0% free) vs 10%-free Claude Weekly (90% used) -> picks claude (Wk 10%)
        const snap45Exh = mkSnap45(100, 90, 99);
        srv.mockStatePayload = snap45Exh;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p45dOldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap45Exh))})`);
        let ready45D = false;
        for (let i = 0; i < 80 && !ready45D; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready45D = await evalJs(`!window.__p45dOldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream [data-opus-route="cross-check"]'))`).catch(() => false);
        }
        assert.strictEqual(ready45D, true);
        const exhRes = await evalJs(`(async () => {
          const badge = document.querySelector('[data-opus-route="cross-check"] .lp-opus-pool-tag')?.textContent?.trim() || '';
          document.querySelector('[data-opus-route="cross-check"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          return {
            badge,
            prov: document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '',
            label: document.getElementById('composer-model-label')?.textContent?.trim() || ''
          };
        })()`);
        assert.strictEqual(exhRes.badge, 'Wk 10%');
        assert.strictEqual(exhRes.prov, 'claude', 'Exhausted 0% 3P must lose to 10%-free Claude Weekly');
        assert.strictEqual(exhRes.label, 'Claude Opus 5.5 (XHigh)');

        // 4) Signed-out Claude + low 3P (95% used -> 5% free) with catalog present must NOT route to signed-out Claude
        const snap45NoCl = mkSnap45(95, 20, 99);
        snap45NoCl.providers.claude.accounts = [];
        srv.mockStatePayload = snap45NoCl;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p45eOldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap45NoCl))})`);
        let ready45E = false;
        for (let i = 0; i < 80 && !ready45E; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready45E = await evalJs(`!window.__p45eOldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream [data-opus-route="cross-check"]'))`).catch(() => false);
        }
        assert.strictEqual(ready45E, true);
        const signedOutRes = await evalJs(`(async () => {
          document.querySelector('[data-opus-route="cross-check"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          return {
            prov: document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '',
            label: document.getElementById('composer-model-label')?.textContent?.trim() || ''
          };
        })()`);
        assert.strictEqual(signedOutRes.prov, 'antigravity', 'Signed-out Claude must never win Cross-Check routing');
        assert.strictEqual(signedOutRes.label, 'Claude Opus 5.5 (High)');

        // 5) Missing antigravityModelCatalog must fail over to Claude Weekly (when signed in) and never downgrade to Gemini 4 Argon;
        //    when Claude is also signed out, route.unavailable fails closed without selecting Argon.
        const snap45NoCat = mkSnap45(0, 35, 99);
        delete snap45NoCat.antigravityModelCatalog;
        srv.mockStatePayload = snap45NoCat;
        await evalJs(`((snapJson) => {
          const snap = JSON.parse(snapJson);
          localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
          window.__p45fOldPage = true;
          location.reload();
          return true;
        })(${JSON.stringify(JSON.stringify(snap45NoCat))})`);
        let ready45F = false;
        for (let i = 0; i < 80 && !ready45F; i++) {
          await new Promise((r) => setTimeout(r, 80));
          ready45F = await evalJs(`!window.__p45fOldPage && document.readyState === 'complete' && Boolean(document.querySelector('#chat-stream [data-opus-route="cross-check"]'))`).catch(() => false);
        }
        assert.strictEqual(ready45F, true);
        const noCatFailoverRes = await evalJs(`(async () => {
          document.querySelector('[data-opus-route="cross-check"]')?.click();
          await new Promise((r) => setTimeout(r, 25));
          return {
            prov: document.querySelector('.new-session-launchpad')?.getAttribute('data-launchpad-prov') || '',
            label: document.getElementById('composer-model-label')?.textContent?.trim() || ''
          };
        })()`);
        assert.strictEqual(noCatFailoverRes.prov, 'claude', 'Absent antigravityModelCatalog must fail over to Claude Weekly');
        assert.strictEqual(noCatFailoverRes.label, 'Claude Opus 5.5 (XHigh)', 'Missing antigravityModelCatalog must never downgrade to Gemini 4 Argon');

        console.log('[PASS] Adversarial #45: Default Claude Opus 5.5 (XHigh) + Quota-Aware Opus Pool Routing verified (0px mobile overflow)');
      } finally {
        srv.mockStatePayload = prevMock45 || null;
      }
    }

    // Adversarial Check #46: v135 No-Raw-Source Rich Previews (.pdf, .docx, .md, .svg, .csv, .png) default to Preview
    {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      const richPreviewProbe = await evalJs(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const host = document.createElement('div');
        host.id = 'p46-chip-host';
        host.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:9999;display:flex;gap:4px';
        const targets = [
          'Reports/investment-study/study_v2.pdf',
          'Reports/board_brief.docx',
          'Reports/architecture.md',
          'Reports/chart.svg',
          'Reports/metrics.csv',
          'Reports/preview.png'
        ];
        targets.forEach((t) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-preview-file', t);
          btn.textContent = t;
          host.appendChild(btn);
        });
        document.body.appendChild(host);

        const clickAndInspect = async (target, checkFn) => {
          const el = host.querySelector('[data-preview-file="' + target + '"]');
          el.click();
          for (let i = 0; i < 40; i++) {
            await wait(35);
            if (checkFn()) break;
          }
          const body = document.getElementById('ide-inspector-body');
          const sub = document.getElementById('ide-inspector-subbar');
          const activeMode = sub?.querySelector('.insp-mini-btn.active[data-insp-view-mode]')?.getAttribute('data-insp-view-mode') || '';
          const hasCodeSurface = Boolean(body?.querySelector('.insp-code-surface'));
          const inlineSvgCount = body ? body.querySelectorAll('svg').length : -1;
          const overflow = document.documentElement.scrollWidth - window.innerWidth;
          return {
            target,
            activeMode,
            hasCodeSurface,
            inlineSvgCount,
            overflow,
            ok: Boolean(checkFn())
          };
        };

        try {
          const resPdf = await clickAndInspect('Reports/investment-study/study_v2.pdf', () => Boolean(document.querySelector('#ide-inspector-body .insp-page-card img')));
          const resDocx = await clickAndInspect('Reports/board_brief.docx', () => (document.querySelector('#ide-inspector-body .insp-doc-card')?.textContent || '').includes('Executive Word Brief'));
          const resMd = await clickAndInspect('Reports/architecture.md', () => Boolean(document.querySelector('#ide-inspector-body .insp-doc-fm-pill')) && (document.querySelector('#ide-inspector-body .insp-doc-card')?.textContent || '').includes('Clean Markdown Preview'));
          const resSvg = await clickAndInspect('Reports/chart.svg', () => Boolean(document.querySelector('#ide-inspector-body .insp-page-card img[src^="data:image/svg+xml;base64,"]')));
          const resCsv = await clickAndInspect('Reports/metrics.csv', () => Boolean(document.querySelector('#ide-inspector-body .insp-sheet-grid')));
          const resPng = await clickAndInspect('Reports/preview.png', () => Boolean(document.querySelector('#ide-inspector-body .insp-page-card img[src^="data:image/png;base64,"]')));
          return { resPdf, resDocx, resMd, resSvg, resCsv, resPng };
        } finally {
          host.remove();
        }
      })()`);

      for (const key of ['resPdf', 'resDocx', 'resMd', 'resSvg', 'resCsv', 'resPng']) {
        const item = richPreviewProbe[key];
        assert.strictEqual(item.ok, true, `${key} (${item.target}) must render rich preview DOM`);
        assert.strictEqual(item.activeMode, 'preview', `${key} must default to Preview tab`);
        assert.strictEqual(item.hasCodeSurface, false, `${key} must not show raw .insp-code-surface on click`);
        assert.strictEqual(item.overflow, 0, `${key} must have 0px overflow`);
      }
      assert.strictEqual(richPreviewProbe.resSvg.inlineSvgCount, 0, 'SVG preview must render strictly inside <img> without inline <svg>');
      console.log('[PASS] Adversarial #46: v135 Rich Previews (.pdf, .docx, .md, .svg, .csv, .png) default to Preview with 0px overflow');
    }

    // Final error & network quarantine assertions (#21)
    assert.strictEqual(pageExceptions.length, 0, `Uncaught page exceptions: ${JSON.stringify(pageExceptions)}`);
    assert.strictEqual(consoleErrors.length, 0, `Console errors: ${JSON.stringify(consoleErrors)}`);
    assert.strictEqual(
      leakedExternalUrls.length,
      0,
      `Headless quarantine violation — outbound requests leaked: ${JSON.stringify(leakedExternalUrls)}`
    );
    console.log('[PASS] Adversarial #4: 0 console errors, 0 uncaught exceptions, 0 outbound Cloud/Edge requests');
    console.log('ALL_THEO_PWA_CDP_CHECKS_PASSED');
  } finally {
    if (cdp) cdp.close();
    try {
      edgeProc.kill();
    } catch {}
    await new Promise((r) => srv.close(r));
    setTimeout(() => {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    }, 400);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
