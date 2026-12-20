'use strict';

/**
 * Shared headless Chromium + _browser_slot lifecycle helper for THEO PWA gates.
 *
 * Lets deploy_cf.mjs acquire one enterLightSuiteSync seat and one headless Chromium CDP
 * session, then run verify_experience.cjs in isolated Target.createBrowserContext() sessions
 * without queueing twice or leaking seats. (The VS Code parity gate that shared this seat was
 * retired on 2026-12-12.)
 */

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const _sleepSab = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  if (ms > 0) Atomics.wait(_sleepSab, 0, 0, Math.max(1, Math.floor(ms)));
}

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
});

function findEdgeBinary() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not find msedge.exe or chrome.exe for headless verification');
}

function reserveFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close((err) => (err ? reject(err) : resolve(p)));
    });
    s.on('error', reject);
  });
}

function closeHttpServer(srv) {
  if (!srv) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
    } catch {}
    try {
      srv.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

function rmDirWithRetrySync(dirPath, attempts = 6) {
  if (!dirPath) return;
  for (let i = 0; i < attempts; i++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch (err) {
      const code = err && err.code;
      if ((code === 'EBUSY' || code === 'EPERM' || code === 'ENOTEMPTY') && i + 1 < attempts) {
        sleepSync(60);
        continue;
      }
      return;
    }
  }
}

async function waitForJson(url, timeoutMs = 10000, earlyExitCheck = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (typeof earlyExitCheck === 'function') {
      const exitInfo = earlyExitCheck();
      if (exitInfo) {
        throw new Error(`Headless browser exited before CDP became ready (${exitInfo})`);
      }
    }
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
    this.wsUrl = String(wsUrl || '');
    this.ws = null;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Set();
    this.closed = false;
  }

  isHealthy() {
    return Boolean(!this.closed && this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  onMessage(fn) {
    if (typeof fn !== 'function') return () => {};
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  async connect() {
    this.closed = false;
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = (err) => {
        cleanup();
        this.closed = true;
        reject(err instanceof Error ? err : new Error('Failed to connect CDP WebSocket'));
      };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onError);
      };
      this.ws.addEventListener('open', onOpen, { once: true });
      this.ws.addEventListener('error', onError, { once: true });
    });
    this.ws.addEventListener('close', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        p.reject(new Error('CDP WebSocket closed'));
      }
      this.pending.clear();
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      }
      for (const listener of [...this.listeners]) {
        try {
          listener(msg);
        } catch {}
      }
    });
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 20000) {
    if (!this.isHealthy()) {
      return Promise.reject(new Error(`CDP WebSocket closed before ${method}`));
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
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
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  close() {
    this.closed = true;
    this.listeners.clear();
    for (const p of this.pending.values()) {
      p.reject(new Error('CDP session closed'));
    }
    this.pending.clear();
    try {
      if (this.ws) this.ws.close();
    } catch {}
  }
}

async function acquireLightSeat({ label = 'theo-gate', rootDir = '', priority = false, skip = false } = {}) {
  if (skip || process.env.THEO_SKIP_BROWSER_SLOT === '1') {
    return { entered: false, skipped: true, waitedMs: 0, token: '', lockFile: '', leaveSync() {} };
  }
  try {
    const candidates = [
      process.env.ISABI_APP_SRC ? path.join(process.env.ISABI_APP_SRC, 'build', '_browser_slot.mjs') : '',
      rootDir ? path.resolve(rootDir, '..', 'isabi-app', 'build', '_browser_slot.mjs') : '',
      path.resolve(__dirname, '..', '..', 'isabi-app', 'build', '_browser_slot.mjs'),
      path.join(os.homedir(), 'bhfirms', 'isabi-app', 'build', '_browser_slot.mjs')
    ].filter(Boolean);
    const slotPath = candidates.find((p) => fs.existsSync(p));
    if (!slotPath) return { entered: false, waitedMs: 0, token: '', lockFile: '', leaveSync() {} };
    const mod = await import(pathToFileURL(slotPath).href);
    // A scheduled measurement should yield to competing launches and let
    // the next tick retry. Do not block the child for a whole seat timeout.
    const timing = label.startsWith('pwa-audit-');
    return typeof mod.enterLightSuiteSync === 'function'
      ? mod.enterLightSuiteSync({ label, priority, ...(timing ? {waitMs: 250, pollMs: 40, quiet: true} : {}) })
      : { entered: false, waitedMs: 0, token: '', lockFile: '', leaveSync() {} };
  } catch {
    return { entered: false, waitedMs: 0, token: '', lockFile: '', leaveSync() {} };
  }
}

async function killProcessTreeGracefully(proc) {
  if (!proc) return;
  const exited = proc.exitCode !== null || proc.signalCode !== null;
  if (exited) return;
  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.removeListener('exit', done);
      resolve();
    };
    const timer = setTimeout(() => {
      if (process.platform === 'win32' && proc.pid) {
        try {
          spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore'
          });
        } catch {}
      }
      done();
    }, 1500);
    proc.once('exit', done);
    try {
      proc.kill();
    } catch {
      done();
    }
  });
}

async function openGateBrowserSession({
  label = 'theo-gate',
  rootDir = '',
  cdp = null,
  browserWsUrl = '',
  skipBrowserSlot = false,
  userDataPrefix = 'theo-gate-edge-'
} = {}) {
  if (cdp) {
    if (typeof cdp.isHealthy === 'function' ? !cdp.isHealthy() : cdp.closed) {
      throw new Error('Shared CDP session is not open');
    }
    return {
      cdp,
      browserWsUrl: cdp.wsUrl || '',
      ownsSeat: false,
      ownsBrowser: false,
      ownsCdp: false,
      stats: { slotAcquires: 0, browserSpawns: 0 },
      async close() {},
      closeSync() {}
    };
  }

  const attachExitSignals = (closeFn) => {
    const handlers = [];
    const onExit = () => closeFn();
    handlers.push(['exit', onExit]);
    process.once('exit', onExit);
    for (const [sig, exitCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
      const onSig = () => {
        closeFn();
        if (process.listenerCount(sig) === 0) {
          process.exit(exitCode);
        }
      };
      handlers.push([sig, onSig]);
      process.once(sig, onSig);
    }
    return () => {
      for (const [evName, fn] of handlers.splice(0)) {
        process.removeListener(evName, fn);
      }
    };
  };

  const extWsUrl = String(browserWsUrl || process.env.THEO_SHARED_CDP_WS || '').trim();
  const skipSeat = Boolean(skipBrowserSlot || process.env.THEO_SKIP_BROWSER_SLOT === '1');
  if (extWsUrl) {
    const lightSeat = await acquireLightSeat({ label, rootDir, priority: false, skip: skipSeat });
    const extCdp = new CdpSession(extWsUrl);
    try {
      await extCdp.connect();
    } catch (err) {
      try { lightSeat.leaveSync(); } catch {}
      throw err;
    }
    let closed = false;
    let detachSignals = () => {};
    const closeSync = () => {
      if (closed) return;
      closed = true;
      detachSignals();
      try { extCdp.close(); } catch {}
      try { lightSeat.leaveSync(); } catch {}
    };
    detachSignals = attachExitSignals(closeSync);
    return {
      cdp: extCdp,
      browserWsUrl: extWsUrl,
      ownsSeat: Boolean(lightSeat && lightSeat.entered),
      ownsBrowser: false,
      ownsCdp: true,
      stats: { slotAcquires: lightSeat && lightSeat.entered ? 1 : 0, browserSpawns: 0 },
      async close() {
        closeSync();
      },
      closeSync
    };
  }

  const edgeExe = findEdgeBinary();
  const lightSeat = await acquireLightSeat({ label, rootDir, priority: false, skip: skipSeat });
  if (!skipSeat && (!lightSeat.entered || lightSeat.failOpen || !lightSeat.token)) {
    lightSeat.leaveSync();
    throw Error('The browser gate requires a live seat. Retry when capacity returns.');
  }
  let edgeProc = null;
  let userDataDir = '';
  let ownedCdp = null;
  let browserSpawns = 0;
  let cleaned = false;
  let detachSignalHandlers = () => {};

  const closeSync = () => {
    if (cleaned) return;
    cleaned = true;
    detachSignalHandlers();
    try { if (ownedCdp) ownedCdp.close(); } catch {}
    try {
      if (edgeProc && edgeProc.exitCode === null && edgeProc.signalCode === null) {
        edgeProc.kill();
      }
    } catch {}
    rmDirWithRetrySync(userDataDir);
    try { lightSeat.leaveSync(); } catch {}
  };

  detachSignalHandlers = attachExitSignals(closeSync);

  try {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), userDataPrefix));
      const reservedPort = await reserveFreePort();
      browserSpawns += 1;
      let spawnErr = null;
      edgeProc = spawn(
        edgeExe,
        [
          '--headless=new',
          `--remote-debugging-port=${reservedPort}`,
          `--user-data-dir=${userDataDir}`,
          '--enable-automation',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-gpu',
          '--mute-audio',
          // The page's default locale (dates, numbers) follows this, not the Windows display language, so a gate
          // and a remembered gate pass (scripts/_gate_pass_cache.cjs) mean the same thing on every PC.
          '--lang=en-US',
          'about:blank'
        ],
        { stdio: 'ignore', windowsHide: true }
      );
      edgeProc.once('error', (err) => {
        spawnErr = err;
      });
      try {
        const verInfo = await waitForJson(`http://127.0.0.1:${reservedPort}/json/version`, 10000, () => {
          if (spawnErr) return spawnErr.message || String(spawnErr);
          if (edgeProc.exitCode !== null) return `code=${edgeProc.exitCode}`;
          if (edgeProc.signalCode !== null) return `signal=${edgeProc.signalCode}`;
          return '';
        });
        ownedCdp = new CdpSession(verInfo.webSocketDebuggerUrl);
        await ownedCdp.connect();
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        try { if (ownedCdp) ownedCdp.close(); } catch {}
        ownedCdp = null;
        await killProcessTreeGracefully(edgeProc);
        edgeProc = null;
        rmDirWithRetrySync(userDataDir);
        userDataDir = '';
      }
    }
    if (lastErr || !ownedCdp) {
      throw lastErr || new Error('Failed to launch headless Chromium CDP session');
    }

    return {
      cdp: ownedCdp,
      browserWsUrl: ownedCdp.wsUrl,
      userDataDir,
      ownsSeat: Boolean(lightSeat && lightSeat.entered),
      ownsBrowser: true,
      ownsCdp: true,
      stats: { slotAcquires: lightSeat && lightSeat.entered ? 1 : 0, browserSpawns },
      async close() {
        if (cleaned) return;
        cleaned = true;
        detachSignalHandlers();
        try { if (ownedCdp) ownedCdp.close(); } catch {}
        await killProcessTreeGracefully(edgeProc);
        rmDirWithRetrySync(userDataDir);
        try { lightSeat.leaveSync(); } catch {}
      },
      closeSync
    };
  } catch (err) {
    closeSync();
    throw err;
  }
}

async function openIsolatedPageTarget(cdp) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', {
    url: 'about:blank',
    browserContextId
  });
  const { sessionId } = await cdp.send('Target.attachToTarget', {
    targetId,
    flatten: true
  });
  let closed = false;
  return {
    browserContextId,
    targetId,
    sessionId,
    async close() {
      if (closed) return;
      closed = true;
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
      await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
    }
  };
}

module.exports = {
  MIME_TYPES,
  findEdgeBinary,
  reserveFreePort,
  closeHttpServer,
  rmDirWithRetrySync,
  waitForJson,
  CdpSession,
  acquireLightSeat,
  openGateBrowserSession,
  openIsolatedPageTarget
};
