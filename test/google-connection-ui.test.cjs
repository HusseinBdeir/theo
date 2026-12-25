'use strict';

// Isolated offline UI & security test suite for js/google-connection.js and css/google-connection.css.
// Run directly: node test/google-connection-ui.test.cjs
// Zero network, zero browser profile touch, deterministic fake clock, and trapped web storage.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO_ROOT = path.resolve(__dirname, '..');
const FIXTURES_PATH = path.join(REPO_ROOT, 'test', 'google-contract.json');
const JS_PATH = path.join(REPO_ROOT, 'js', 'google-connection.js');
const CSS_PATH = path.join(REPO_ROOT, 'css', 'google-connection.css');
const LOGO_PATH = path.join(REPO_ROOT, 'brand', 'isabi-google-logo.png');

const fixtures = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8'));

const BANNED_SCREEN_WORDS_RE =
  /\b(relays?|tokens?|scopes?|capabilit(?:y|ies)|apis?|requests?|sessions?|payloads?|pngs?|upload references?)\b/i;

let reachedEnd = false;
let passCount = 0;

process.on('beforeExit', () => {
  if (!reachedEnd && process.exitCode !== 1) {
    console.error('[FAIL] Test runner exited before reaching completion.');
    process.exitCode = 1;
  }
});

process.on('exit', (code) => {
  if (!reachedEnd && code === 0) {
    process.exit(1);
  }
});

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

async function flushMicrotasks(turns = 10) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

class SyntheticTextNode {
  constructor(data, ownerDocument) {
    this.nodeType = 3;
    this.data = String(data);
    this.parentElement = null;
    this.ownerDocument = ownerDocument;
  }
  get textContent() { return this.data; }
  set textContent(val) { this.data = String(val); }
}

function matchesSimpleToken(el, token) {
  if (!el || el.nodeType !== 1) return false;
  let rest = token.trim();
  if (!rest) return false;
  const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      const classes = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
      if (!classes.includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('#')) {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.getAttribute('id') !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const end = rest.indexOf(']');
      if (end < 0) return false;
      const inner = rest.slice(1, end).trim();
      const eq = inner.indexOf('=');
      if (eq < 0) {
        if (!el.hasAttribute(inner)) return false;
      } else {
        const attr = inner.slice(0, eq).trim();
        const rawVal = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (el.getAttribute(attr) !== rawVal) return false;
      }
      rest = rest.slice(end + 1);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  return selector
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((part) => {
      const segments = part.split(/\s+/).filter(Boolean);
      let cur = el;
      if (!matchesSimpleToken(cur, segments[segments.length - 1])) return false;
      for (let i = segments.length - 2; i >= 0; i -= 1) {
        let ancestor = cur.parentElement;
        let found = false;
        while (ancestor) {
          if (matchesSimpleToken(ancestor, segments[i])) {
            found = true;
            cur = ancestor;
            break;
          }
          ancestor = ancestor.parentElement;
        }
        if (!found) return false;
      }
      return true;
    });
}

class SyntheticElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentElement = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this._hidden = false;
    this._disabled = false;
    this._checked = false;
    this._open = false;
    this.value = '';
    this.selectionStart = null;
    this.selectionEnd = null;
    this.writeCount = 0;
  }

  get children() { return this.childNodes.filter((c) => c.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get className() { return this.attributes.get('class') || ''; }
  set className(val) { this.setAttribute('class', String(val)); }

  get hidden() { return this._hidden; }
  set hidden(val) {
    const b = Boolean(val);
    this.writeCount += 1;
    this._hidden = b;
    if (b) this.attributes.set('hidden', '');
    else this.attributes.delete('hidden');
  }

  get disabled() { return this._disabled; }
  set disabled(val) {
    const b = Boolean(val);
    this.writeCount += 1;
    this._disabled = b;
    if (b) {
      this.attributes.set('disabled', '');
      if (this.ownerDocument && this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = null;
      }
    } else {
      this.attributes.delete('disabled');
    }
  }

  get checked() { return this._checked; }
  set checked(val) { this._checked = Boolean(val); }

  get open() { return this._open; }
  set open(val) {
    const b = Boolean(val);
    this._open = b;
    if (b) this.attributes.set('open', '');
    else this.attributes.delete('open');
  }

  set innerHTML(_val) {
    throw new Error('Forbidden innerHTML assignment in SyntheticElement');
  }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(val) {
    this.writeCount += 1;
    for (const c of this.childNodes) c.parentElement = null;
    this.childNodes = val === '' || val === null || val === undefined ? [] : [new SyntheticTextNode(String(val), this.ownerDocument)];
    for (const c of this.childNodes) c.parentElement = this;
  }

  get visibleText() {
    if (this.hidden) return '';
    if (this.className.includes('theo-google__sr-only')) return '';
    const parts = [];
    for (const child of this.childNodes) {
      if (child.nodeType === 3) {
        parts.push(child.data);
      } else if (child.nodeType === 1) {
        if (this.tagName === 'DETAILS' && !this.open && child.tagName !== 'SUMMARY') continue;
        const sub = child.visibleText;
        if (sub) parts.push(sub);
      }
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  isVisible() {
    let cur = this;
    while (cur) {
      if (cur.hidden) return false;
      if (cur.parentElement && cur.parentElement.tagName === 'DETAILS' && !cur.parentElement.open && cur.tagName !== 'SUMMARY') {
        return false;
      }
      cur = cur.parentElement;
    }
    return true;
  }

  setAttribute(name, value) {
    const k = String(name), v = String(value);
    this.attributes.set(k, v);
    if (k === 'hidden') this._hidden = true;
    if (k === 'disabled') this._disabled = true;
    if (k === 'open') this._open = true;
  }

  getAttribute(name) {
    const k = String(name);
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }

  hasAttribute(name) { return this.attributes.has(String(name)); }

  removeAttribute(name) {
    const k = String(name);
    this.attributes.delete(k);
    if (k === 'hidden') this._hidden = false;
    if (k === 'disabled') this._disabled = false;
    if (k === 'open') this._open = false;
  }

  appendChild(child) {
    if (child.parentElement) {
      const idx = child.parentElement.childNodes.indexOf(child);
      if (idx >= 0) child.parentElement.childNodes.splice(idx, 1);
    }
    child.parentElement = this;
    this.childNodes.push(child);
    return child;
  }

  replaceChildren(...nodes) {
    for (const c of this.childNodes) c.parentElement = null;
    this.childNodes = [];
    for (const n of nodes) {
      if (typeof n === 'string') this.appendChild(new SyntheticTextNode(n, this.ownerDocument));
      else if (n) this.appendChild(n);
    }
  }

  contains(other) {
    for (let cur = other; cur; cur = cur.parentElement) {
      if (cur === this) return true;
    }
    return false;
  }

  closest(selector) {
    for (let cur = this; cur && cur.nodeType === 1; cur = cur.parentElement) {
      if (matchesSelector(cur, selector)) return cur;
    }
    return null;
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (matchesSelector(child, selector)) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }

  querySelectorAll(selector) {
    const out = [];
    for (const child of this.children) {
      if (matchesSelector(child, selector)) out.push(child);
      out.push(...child.querySelectorAll(selector));
    }
    return out;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    if (this.listeners.has(type)) this.listeners.get(type).delete(fn);
  }

  dispatchEvent(event) {
    if (!event.target) event.target = this;
    for (let cur = this; cur; cur = cur.parentElement) {
      const set = cur.listeners && cur.listeners.get(event.type);
      if (set) {
        for (const fn of [...set]) fn.call(cur, event);
      }
      if (event.bubbles === false) break;
    }
  }

  focus() {
    if (this.disabled || !this.isVisible()) return;
    this.ownerDocument.activeElement = this;
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  click() {
    if (this.disabled) return;
    this.focus();
    if (this.tagName === 'INPUT' && this.getAttribute('type') === 'radio') {
      const name = this.getAttribute('name');
      if (name && this.ownerDocument.root) {
        for (const r of this.ownerDocument.root.querySelectorAll(`input[name="${name}"]`)) {
          r.checked = r === this;
        }
      } else {
        this.checked = true;
      }
      this.dispatchEvent({ type: 'change', target: this, bubbles: true, preventDefault() {} });
    }
    this.dispatchEvent({ type: 'click', target: this, bubbles: true, preventDefault() {} });
  }
}

class SyntheticDocument {
  constructor(win) {
    this.defaultView = win;
    this.hidden = false;
    this.visibilityState = 'visible';
    this.activeElement = null;
    this.listeners = new Map();
    this.root = new SyntheticElement('div', this);
  }
  createElement(tag) { return new SyntheticElement(tag, this); }
  createTextNode(text) { return new SyntheticTextNode(text, this); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    if (this.listeners.has(type)) this.listeners.get(type).delete(fn);
  }
  setVisibility(visible) {
    this.hidden = !visible;
    this.visibilityState = visible ? 'visible' : 'hidden';
    const set = this.listeners.get('visibilitychange');
    if (set) {
      for (const fn of [...set]) fn.call(this, { type: 'visibilitychange', target: this });
    }
  }
  listenerCount(type) {
    return this.listeners.has(type) ? this.listeners.get(type).size : 0;
  }
}

function createHarness(opts = {}) {
  let nowMs = typeof opts.nowMs === 'number' ? opts.nowMs : 1798200000000;
  let nextTimerId = 1;
  const timers = new Map();
  const storageAttempts = [];

  const makeForbiddenStorage = (label) =>
    new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === 'length') return 0;
          return (...args) => {
            storageAttempts.push({ label, prop: String(prop), args });
            throw new Error(`Forbidden ${label}.${String(prop)} access`);
          };
        },
        set(_, prop, val) {
          storageAttempts.push({ label, prop: String(prop), val });
          throw new Error(`Forbidden ${label}.${String(prop)} write`);
        }
      }
    );

  class FakeFile {
    constructor(parts, name, options = {}) {
      this.parts = parts;
      this.name = name;
      this.type = options.type || '';
      this.size = parts.reduce((sum, p) => sum + (p.byteLength || p.size || String(p).length || 0), 0);
    }
  }

  const sharedCalls = [];
  const navigatorObj = {
    onLine: true,
    ...(opts.canShareFiles
      ? {
          canShare(data) {
            return Boolean(data && Array.isArray(data.files) && data.files.length > 0 && data.files[0].type === 'image/png');
          },
          async share(data) {
            sharedCalls.push(data);
          }
        }
      : {})
  };

  const win = {
    navigator: navigatorObj,
    localStorage: makeForbiddenStorage('localStorage'),
    sessionStorage: makeForbiddenStorage('sessionStorage'),
    indexedDB: makeForbiddenStorage('indexedDB'),
    history: makeForbiddenStorage('history'),
    location: new Proxy(
      { href: 'https://theo.husseinbdeir.workers.dev/', search: '', hash: '' },
      {
        set(_, prop, val) {
          storageAttempts.push({ label: 'location', prop: String(prop), val });
          throw new Error(`Forbidden location.${String(prop)} mutation`);
        }
      }
    ),
    fetch: opts.fetch || (async (url) => ({
      ok: true,
      url,
      async blob() {
        return { size: 13655, type: 'image/png' };
      }
    }))
  };

  const doc = new SyntheticDocument(win);
  Object.defineProperty(doc, 'cookie', {
    get() { return ''; },
    set(val) {
      storageAttempts.push({ label: 'cookie', val });
      throw new Error('Forbidden document.cookie write');
    }
  });

  const sandbox = {
    console, URL, Intl, Date, Math, Number, String, Boolean, Array, Object, Map, Set, WeakMap, RegExp, Error, TypeError, Promise, Uint8Array,
    File: FakeFile,
    crypto: {
      randomUUID: () => crypto.randomUUID(),
      getRandomValues: (arr) => crypto.webcrypto.getRandomValues(arr)
    },
    navigator: navigatorObj,
    localStorage: win.localStorage,
    sessionStorage: win.sessionStorage,
    indexedDB: win.indexedDB,
    history: win.history,
    location: win.location,
    fetch: win.fetch,
    window: win,
    document: doc,
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timers.set(id, { id, fn, dueAt: nowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval() { throw new Error('Unexpected setInterval'); },
    clearInterval() {}
  };
  sandbox.globalThis = sandbox;
  win.document = doc;

  const src = fs.readFileSync(JS_PATH, 'utf8');
  vm.runInNewContext(src, sandbox, { filename: 'js/google-connection.js' });

  let sessionState = { kind: 'browser', online: true, locked: false, ...(opts.session || {}) };
  const requests = [];
  const toasts = [];
  const copied = [];
  let copyResult = true;
  let responder = opts.responder || (async () => ({ status: 200, data: clone(fixtures.status.ready) }));

  const ui = sandbox.TheoGoogleConnection.mount(doc.root, {
    request(action, body) {
      const cloned = clone(body || {});
      requests.push({ action, body: cloned });
      return responder(action, cloned);
    },
    session() { return { ...sessionState }; },
    async copyText(text) { copied.push(text); return copyResult; },
    toast(text) { toasts.push(text); },
    now() { return nowMs; },
    logoUrl: opts.logoUrl || '/brand/isabi-google-logo.png'
  });

  async function advanceTime(deltaMs) {
    const target = nowMs + deltaMs;
    while (true) {
      let earliest = null;
      for (const t of timers.values()) {
        if (t.dueAt <= target && (!earliest || t.dueAt < earliest.dueAt)) earliest = t;
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      if (earliest.dueAt > nowMs) nowMs = earliest.dueAt;
      earliest.fn();
      await flushMicrotasks();
    }
    nowMs = target;
    await flushMicrotasks();
  }

  function typeInput(selector, text) {
    const input = doc.root.querySelector(selector);
    assert.ok(input, `Missing input ${selector}`);
    assert.equal(input.disabled, false, `Input ${selector} is disabled`);
    input.focus();
    input.value = text;
    input.selectionStart = text.length;
    input.selectionEnd = text.length;
    input.dispatchEvent({ type: 'input', target: input, bubbles: true, preventDefault() {} });
    return input;
  }

  return {
    TheoGoogleConnection: sandbox.TheoGoogleConnection,
    doc,
    root: doc.root,
    ui,
    timers,
    requests,
    toasts,
    copied,
    sharedCalls,
    navigator: navigatorObj,
    storageAttempts,
    now() { return nowMs; },
    setResponder(fn) { responder = fn; },
    setSession(patch) { sessionState = { ...sessionState, ...patch }; },
    setCopyResult(val) { copyResult = val; },
    setNow(val) { nowMs = val; },
    advanceTime,
    typeInput
  };
}

function assertNoBannedJargon(text, where) {
  const m = String(text || '').match(BANNED_SCREEN_WORDS_RE);
  assert.equal(m, null, `Forbidden internal word "${m && m[0]}" shown on screen in ${where}: ${text}`);
}

async function runCheck(title, fn) {
  await fn();
  passCount += 1;
  console.log(`[PASS] ${title}`);
}

async function main() {
  await runCheck('Logo asset matches exact byte length and SHA-256 fixture', async () => {
    assert.ok(fs.existsSync(LOGO_PATH), 'brand/isabi-google-logo.png must exist');
    const bytes = fs.readFileSync(LOGO_PATH);
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(bytes.length, fixtures.logo.bytes);
    assert.equal(sha, fixtures.logo.sha256);
    assert.equal(sha, 'f97006a1810c05435b9ee2e339a7efa90f0daad54dc6df06d6cbf095f9b0b3b4');
  });

  await runCheck('Size budget (<60,000 bytes, <=1,300 lines), dual exports, zero innerHTML writes, and design-token CSS compliance', async () => {
    const cjs = require(JS_PATH);
    assert.equal(typeof cjs.mount, 'function');
    assert.equal(globalThis.TheoGoogleConnection, cjs);

    const jsSrc = fs.readFileSync(JS_PATH, 'utf8');
    const jsBytes = Buffer.byteLength(jsSrc, 'utf8');
    const jsLines = jsSrc.split('\n').length;
    assert.ok(jsBytes < 60000, `Expected js/google-connection.js < 60,000 bytes, got ${jsBytes} bytes`);
    assert.ok(jsLines <= 1300, `Expected js/google-connection.js <= 1,300 lines, got ${jsLines}`);
    assert.equal((jsSrc.match(/\.innerHTML\s*=/g) || []).length, 0, 'Must contain 0 innerHTML assignments');
    assert.doesNotMatch(jsSrc, /\b(localStorage|sessionStorage|indexedDB)\b/, 'Must never reference web storage');
    assert.doesNotMatch(jsSrc, /font-size:\s*\d|border-radius:\s*\d/, 'No raw inline px sizes or radii in JS');

    const cssSrc = fs.readFileSync(CSS_PATH, 'utf8');
    const cssBody = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(cssBody, /--fs-2xs/, 'No text at 10px (--fs-2xs)');
    assert.doesNotMatch(cssBody, /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|lab|lch)\(/, 'Zero raw colours in CSS');
    for (const block of cssBody.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = block[1].trim();
      for (const decl of block[2].matchAll(/(?:^|;)\s*([a-zA-Z-]+)\s*:\s*([^;]+)/g)) {
        const prop = decl[1].toLowerCase();
        const val = decl[2].trim().replace(/\s*!important$/, '');
        if (prop === 'font-size') {
          assert.match(val, /^(?:var\(--fs-(?:xs|sm|md|lg|xl|2xl)\)|inherit)$/, `${sel}: disallowed font-size ${val}`);
        }
        if (/border(-[a-z]+)*-radius$/.test(prop)) {
          for (const part of val.split(/\s+/)) {
            assert.match(part, /^(?:var\(--r-(?:sm|md|lg|pill)\)|0|50%|inherit)$/, `${sel}: disallowed radius ${val}`);
          }
        }
        if (prop === 'font-family') {
          assert.match(val, /^(?:var\(--font-(?:ui|mono)\)|inherit)$/, `${sel}: disallowed font-family ${val}`);
        }
      }
    }
    assert.match(cssBody, /\.theo-google__code-input[\s\S]*?font-size:\s*var\(--fs-xl\)/);
    assert.match(cssBody, /\.theo-google__btn[\s\S]*?min-height:\s*44px/);
    assert.match(cssBody, /:focus-visible[\s\S]*?outline:\s*2px solid var\(--focus\)/);
  });

  await runCheck('mount() loads nothing and renders nothing until refresh() is first called', async () => {
    let sessionCalled = 0;
    const h = createHarness();
    assert.equal(h.root.children.length, 0);
    assert.equal(h.requests.length, 0);
    assert.equal(h.timers.size, 0);

    const doc = new SyntheticDocument({});
    const cjs = require(JS_PATH);
    const ui2 = cjs.mount(doc.root, {
      request: async () => ({ status: 200, data: clone(fixtures.status.ready) }),
      session: () => {
        sessionCalled += 1;
        return { kind: 'browser', online: true, locked: false };
      }
    });
    assert.equal(sessionCalled, 0);
    await ui2.refresh();
    assert.ok(sessionCalled >= 1);
    ui2.destroy();
    h.ui.destroy();
  });

  await runCheck('Locked, offline (nothing queued), unpaired, fleet, and notConfigured states with plain words and manual route', async () => {
    const h = createHarness({ session: { kind: 'browser', online: false, locked: false } });

    await h.ui.refresh();
    assert.equal(h.requests.length, 0);
    assert.match(h.root.visibleText, /You are offline[\s\S]*not saved for later/);
    assertNoBannedJargon(h.root.visibleText, 'offline');

    const manual = h.root.querySelector('[data-manual]');
    assert.ok(manual && manual.open, 'Manual steps open while offline');
    assert.equal(manual.querySelector('[data-logo-link]').getAttribute('href'), '/brand/isabi-google-logo.png');
    assert.equal(manual.querySelector('[data-help-link]').getAttribute('href'), 'https://support.google.com/business/answer/6103862?hl=en');
    assert.equal(manual.querySelector('[data-sc-link]').getAttribute('href'), 'https://search.google.com/search-console');
    manual.querySelector('[data-act="copy-homepage"]').click();
    await flushMicrotasks();
    assert.deepEqual(h.copied, ['https://isabisystems.com/']);

    h.setSession({ online: true });
    await h.advanceTime(10000);
    assert.equal(h.requests.length, 0, 'Nothing queued while offline');

    h.setSession({ kind: 'none', online: true, locked: false });
    await h.ui.refresh();
    assert.equal(h.requests.length, 0);
    assert.match(h.root.visibleText, /Sign in to THEO[\s\S]*Devices & Pairing/);
    assertNoBannedJargon(h.root.visibleText, 'unpaired');

    h.setSession({ kind: 'fleet', online: true, locked: false });
    h.setResponder(async (action) => {
      if (action === 'status') return { status: 200, data: clone(fixtures.status.fleet) };
      if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
      throw new Error(`Unexpected fleet action: ${action}`);
    });
    await h.ui.refresh();
    assert.match(h.root.visibleText, /Sign in to THEO with your Authenticator code/);
    assert.ok(!h.root.querySelector('[data-card="disconnect"]').hidden);
    assertNoBannedJargon(h.root.visibleText, 'fleet');

    h.setSession({ kind: 'browser', online: true, locked: false });
    h.setResponder(async () => ({ status: 200, data: clone(fixtures.status.notConfigured) }));
    await h.ui.refresh();
    assert.match(h.root.visibleText, /Google is not set up yet[\s\S]*You can do both steps by hand below\./);
    assert.doesNotMatch(h.root.visibleText, /google_setup\.ps1|setup guide/i);
    assertNoBannedJargon(h.root.visibleText, 'notConfigured');

    h.setResponder(async () => ({ status: 200, data: clone(fixtures.status.ready) }));
    await h.ui.refresh();
    const startCode = h.typeInput('[data-input="start-code"]', '123456');
    assert.equal(startCode.value, '123456');
    h.setSession({ locked: true });
    await h.ui.refresh();
    assert.equal(startCode.value, '', 'Code cleared on lock');
    assert.match(h.root.visibleText, /THEO is locked[\s\S]*Unlock THEO/);
    assert.ok(h.root.querySelector('[data-card="connect"]').hidden);
    assertNoBannedJargon(h.root.visibleText, 'locked');

    h.ui.destroy();
  });

  await runCheck('Manual route uses Web Share file sheet when navigator.canShare allows files', async () => {
    const h = createHarness({
      canShareFiles: true,
      responder: async () => ({ status: 200, data: clone(fixtures.status.notConfigured) })
    });
    await h.ui.refresh();
    const shareBtn = h.root.querySelector('[data-act="share-logo"]');
    assert.ok(shareBtn && shareBtn.tagName === 'BUTTON');
    assert.equal(h.root.querySelector('[data-logo-link]'), null);
    shareBtn.click();
    await flushMicrotasks();
    assert.equal(h.sharedCalls.length, 1);
    assert.equal(h.sharedCalls[0].files[0].name, 'isabi-google-logo.png');
    assertNoBannedJargon(h.root.visibleText, 'manual share');
    h.ui.destroy();
  });

  await runCheck('Save logo shares a file loaded before the tap, and offers press and hold when the share sheet fails', async () => {
    let loads = 0;
    const h = createHarness({
      canShareFiles: true,
      fetch: async () => { loads += 1; return { ok: true, blob: async () => ({ size: 13655, type: 'image/png' }) }; },
      responder: async () => ({ status: 200, data: clone(fixtures.status.notConfigured) })
    });
    await h.ui.refresh();
    const manual = h.root.querySelector('[data-manual]');
    manual.open = true;
    manual.dispatchEvent({ type: 'toggle' });
    await flushMicrotasks();
    assert.equal(loads, 1, 'loaded when the steps open');
    h.root.querySelector('[data-act="share-logo"]').click();
    assert.equal(h.sharedCalls.length, 1, 'shared in the same turn as the tap');
    await flushMicrotasks();
    assert.equal(loads, 1);
    h.navigator.share = async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); };
    h.root.querySelector('[data-act="share-logo"]').click();
    await flushMicrotasks();
    assert.match(h.root.visibleText, /Press and hold the logo picture below/);
    h.ui.destroy();
  });

  await runCheck('Connecting flow: capability choice, breadth disclosure, Continue to Google link, Safari note, 3s polling, visibility pause & expiry', async () => {
    const h = createHarness({
      responder: async () => ({ status: 200, data: clone(fixtures.status.ready) })
    });
    await h.ui.refresh();

    const connectText = h.root.querySelector('[data-card="connect"]').visibleText;
    assert.match(connectText, /Homepage check[\s\S]*See whether Google indexes isabisystems\.com/);
    assert.match(connectText, /Business Profile logo[\s\S]*Waiting for Google's approval/);
    assert.match(connectText, /Google has not approved this yet\. You can change the logo by hand below\./);
    assert.doesNotMatch(connectText, /manage the whole profile on Google/i);
    assert.doesNotMatch(connectText, /\bAvailable\b/);
    assertNoBannedJargon(h.root.visibleText, 'ready connect');
    assert.equal(h.root.querySelector('[data-cap="search"]').checked, true);
    assert.equal(h.root.querySelector('[data-cap="business"]').disabled, true);

    const codeInput = h.typeInput('[data-input="start-code"]', '654321');
    h.setResponder(async (action, body) => {
      if (action === 'start') {
        assert.deepEqual(body, { capability: 'search', stepUp: { code: '654321' } });
        return { status: 200, data: clone(fixtures.start) };
      }
      if (action === 'finish') return { status: 200, data: clone(fixtures.finish.waiting) };
      return { status: 200, data: clone(fixtures.status.ready) };
    });

    h.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();

    assert.equal(codeInput.value, '', 'Code cleared on submit');
    const authLink = h.root.querySelector('[data-auth-link]');
    assert.ok(authLink && !authLink.hidden);
    assert.equal(authLink.getAttribute('href'), fixtures.start.authUrl);
    assert.equal(authLink.getAttribute('target'), '_blank');
    assert.equal(authLink.getAttribute('rel'), 'noopener noreferrer');
    assert.match(h.root.querySelector('[data-card="flow"]').visibleText, /iPhone[\s\S]*Safari[\s\S]*switch back to THEO/);
    assertNoBannedJargon(h.root.visibleText, 'flow waiting');

    const finishCount = () => h.requests.filter((r) => r.action === 'finish').length;
    assert.equal(finishCount(), 0);
    await h.advanceTime(3000);
    assert.equal(finishCount(), 1);
    await h.advanceTime(3000);
    assert.equal(finishCount(), 2);

    h.doc.setVisibility(false);
    assert.equal(h.timers.size, 0);
    await h.advanceTime(15000);
    assert.equal(finishCount(), 2);

    h.doc.setVisibility(true);
    await flushMicrotasks();
    assert.equal(finishCount(), 3);
    await h.advanceTime(3000);
    assert.equal(finishCount(), 4);

    h.setNow(fixtures.start.expiresAt + 1000);
    await h.advanceTime(3000);
    assert.equal(finishCount(), 4);
    assert.equal(h.timers.size, 0);
    assert.match(h.root.visibleText, /expired after 10 minutes/);
    assert.ok(h.root.querySelector('[data-card="flow"]').hidden);

    h.ui.destroy();
  });

  await runCheck('status.waiting resumes open flow after app close; confirmPartial blocks unticked permission; confirm accepts', async () => {
    let stage = 'partial';
    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') {
          return { status: 200, data: clone(stage === 'connected' ? fixtures.status.connected : fixtures.status.waiting) };
        }
        if (action === 'finish') {
          if (body.accept === false) return { status: 200, data: clone(fixtures.finish.declined) };
          if (body.accept === true) {
            assert.equal(body.accountTag, fixtures.finish.confirm.accountTag);
            stage = 'connected';
            return { status: 200, data: clone(fixtures.finish.done) };
          }
          return { status: 200, data: clone(stage === 'partial' ? fixtures.finish.confirmPartial : fixtures.finish.confirm) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    assert.equal(h.timers.size, 0);
    assert.match(h.root.visibleText, /owner@example\.com[\s\S]*permission box was not ticked/);
    assert.equal(h.root.querySelector('[data-act="finish-accept"]').hidden, true);
    assertNoBannedJargon(h.root.visibleText, 'confirmPartial');

    h.root.querySelector('[data-act="finish-decline"]').click();
    await flushMicrotasks();
    assert.match(h.root.visibleText, /Google sign-in cancelled\. Nothing was saved\./);

    stage = 'confirm';
    await h.ui.refresh();
    await h.advanceTime(400);
    assert.equal(h.root.querySelector('[data-act="finish-accept"]').hidden, false);
    h.root.querySelector('[data-act="finish-accept"]').click();
    await flushMicrotasks();
    assert.match(h.root.visibleText, /Google account[\s\S]*owner@example\.com/);
    assert.ok(h.toasts.includes('Google connected.'));

    h.ui.destroy();
  });

  await runCheck('Lost answer to finish (accept: true) retried with flow_not_found checks status and shows connected without error', async () => {
    let finishAcceptCalls = 0;
    let connectedOnServer = false;

    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') {
          return { status: 200, data: clone(connectedOnServer ? fixtures.status.connected : fixtures.status.waiting) };
        }
        if (action === 'finish') {
          if (body.accept === true) {
            finishAcceptCalls += 1;
            if (finishAcceptCalls === 1) {
              // Server finished connecting, but the client lost the network response!
              connectedOnServer = true;
              return { status: 0, data: null };
            }
            return { status: 409, data: { ok: false, contract: 1, code: 'flow_not_found' } };
          }
          return { status: 200, data: clone(fixtures.finish.confirm) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    assert.equal(h.root.querySelector('[data-card="confirm"]').hidden, false);

    // 1st click: answer lost -> stays on confirm card so owner can retry
    h.root.querySelector('[data-act="finish-accept"]').click();
    await flushMicrotasks();
    assert.equal(finishAcceptCalls, 1);
    assert.equal(h.root.querySelector('[data-card="confirm"]').hidden, false);
    assert.match(h.root.visibleText, /Could not reach THEO’s server/);

    // 2nd click: server returns flow_not_found -> UI queries status -> status says connected -> shows connected, no error!
    h.root.querySelector('[data-act="finish-accept"]').click();
    await flushMicrotasks();
    assert.equal(finishAcceptCalls, 2);
    assert.equal(h.root.querySelector('[data-card="account"]').hidden, false);
    assert.match(h.root.visibleText, /Google account[\s\S]*owner@example\.com/);
    assert.doesNotMatch(h.root.visibleText, /no longer open|Could not reach/);
    assert.ok(h.toasts.includes('Google connected.'));

    // Conversely, if status is NOT connected when flow_not_found comes back, show flow_not_found calmly
    connectedOnServer = false;
    let secondCaseAccept = 0;
    const hNotConn = createHarness({
      responder: async (action, body) => {
        if (action === 'status') {
          return { status: 200, data: clone(secondCaseAccept > 0 ? fixtures.status.ready : fixtures.status.waiting) };
        }
        if (action === 'finish') {
          if (body.accept === true) {
            secondCaseAccept += 1;
            return { status: 409, data: { ok: false, contract: 1, code: 'flow_not_found' } };
          }
          return { status: 200, data: clone(fixtures.finish.confirm) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });
    await hNotConn.ui.refresh();
    hNotConn.root.querySelector('[data-act="finish-accept"]').click();
    await flushMicrotasks();
    assert.match(hNotConn.root.visibleText, /That Google sign-in is no longer open\./);
    hNotConn.ui.destroy();
    h.ui.destroy();
  });

  await runCheck('Homepage inspection shows indexed/unindexed status, crawl date, icon limits, and manual Search Console guidance', async () => {
    let mode = 'indexed';
    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.connected) };
        if (action === 'inspect' && body.what === 'homepage') {
          return { status: 200, data: clone(mode === 'indexed' ? fixtures.inspect.homepage : fixtures.inspect.homepageUnknown) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.root.querySelector('[data-act="inspect-homepage"]').click();
    await flushMicrotasks();

    const homeCard = h.root.querySelector('[data-card="homepage"]');
    assert.match(homeCard.visibleText, /Indexed[\s\S]*Submitted and indexed/);
    assert.match(homeCard.visibleText, /crawl date does not show which icon Google uses[\s\S]*days to weeks/);
    assert.match(homeCard.visibleText, /manual step in Search Console; THEO never submits it/);
    assertNoBannedJargon(homeCard.visibleText, 'homepage indexed');
    const scLink = homeCard.querySelector('[data-home-link]');
    assert.equal(scLink.hidden, false);
    assert.equal(scLink.getAttribute('href'), fixtures.inspect.homepage.resultLink);

    mode = 'unknown';
    h.root.querySelector('[data-act="inspect-homepage"]').click();
    await flushMicrotasks();
    assert.match(homeCard.visibleText, /Not indexed[\s\S]*URL is unknown to Google[\s\S]*None recorded/);
    assert.match(homeCard.visibleText, /view-only access in Search Console/);
    assert.equal(scLink.hidden, true);
    assertNoBannedJargon(homeCard.visibleText, 'homepage unknown');

    h.ui.destroy();
  });

  await runCheck('Logo preview, focus retention, double-tap single publish, lost-answer requestId reuse, all 9 concise publish statuses, and changed -> seen', async () => {
    const cleanConnected = clone(fixtures.status.connected);
    cleanConnected.publish = null;

    let holdPublish = null;
    let previewPayload = clone(fixtures.previewNoPhoto);
    let publishResponse = { status: 0, data: null };

    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(cleanConnected) };
        if (action === 'inspect') return { status: 200, data: clone(fixtures.inspect.location) };
        if (action === 'preview') return { status: 200, data: clone(previewPayload) };
        if (action === 'publish') {
          if (holdPublish) await new Promise((resolve) => { holdPublish = resolve; });
          return clone(publishResponse);
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.root.querySelector('[data-act="inspect-location"]').click();
    await flushMicrotasks();
    assert.match(h.root.querySelector('[data-card="logo"]').visibleText, /ISABI Systems[\s\S]*Verified/);

    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();
    assert.match(h.root.querySelector('[data-card="logo"]').visibleText, /No picture yet/);

    await h.advanceTime(400);
    h.root.querySelector('[data-act="cancel-preview"]').click();
    previewPayload = clone(fixtures.preview);
    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();
    await h.advanceTime(400);

    const imgs = h.root.querySelectorAll('[data-photos] img');
    assert.equal(imgs.length, 2);
    assert.equal(imgs[0].getAttribute('src'), fixtures.preview.current.dataUrl);
    assert.equal(imgs[1].getAttribute('src'), '/brand/isabi-google-logo.png');

    // Focus & caret kept across background refresh()
    const pubInput = h.typeInput('[data-input="publish-code"]', '123');
    pubInput.setSelectionRange(2, 2);
    await h.ui.refresh();
    assert.equal(h.doc.activeElement, pubInput);
    assert.equal(pubInput.value, '123');
    assert.equal(pubInput.selectionStart, 2);

    // Double tap sends ONE publish
    h.typeInput('[data-input="publish-code"]', '112233');
    holdPublish = true;
    const pubBtn = h.root.querySelector('[data-act="publish"]');
    pubBtn.click();
    assert.equal(pubInput.value, '');
    assert.equal(pubBtn.disabled, true);
    pubBtn.click();
    await flushMicrotasks();

    const publishCalls = () => h.requests.filter((r) => r.action === 'publish');
    assert.equal(publishCalls().length, 1);
    const firstRequestId = publishCalls()[0].body.requestId;
    assert.match(firstRequestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

    // Release with status 0 -> retry reuses exact same requestId
    const releaseFirst = holdPublish;
    holdPublish = null;
    releaseFirst();
    await flushMicrotasks();
    assertNoBannedJargon(h.root.visibleText, 'lost publish');

    publishResponse = { status: 200, data: clone(fixtures.publish.accepted) };
    h.typeInput('[data-input="publish-code"]', '445566');
    pubBtn.click();
    await flushMicrotasks();
    assert.equal(publishCalls().length, 2);
    assert.equal(publishCalls()[1].body.requestId, firstRequestId);

    // All 9 publish statuses with short 1-3 word labels and clear separation of accepted / old picture / live
    const nineStatuses = [
      ['preparing', 'Preparing', /Getting the new logo ready\. Nothing has been sent yet\./],
      ['submitting', 'Sending', /Sending the new logo to Google now\. Do not send it twice\./],
      ['accepted', 'Accepted by Google', /Google has the new logo, and the old picture is still showing\. It can take up to two days to appear\./],
      ['uncertain', 'No clear answer', /Google did not answer clearly\. Check again instead of sending it twice\./],
      ['changed', 'Picture changed', /Google is showing a different picture now\. Compare both below\./],
      ['visible', 'Live', /The new ISABI logo is live on Google\./],
      ['not_applied', 'Not applied', /Three days passed and the old picture is still showing\./],
      ['rejected', 'Refused', /Google refused the logo before taking it\./],
      ['failed', 'Not sent', /Stopped before anything was sent to Google\./]
    ];

    for (const [stName, expectedPill, pattern] of nineStatuses) {
      h.setResponder(async (action, body) => {
        if (action === 'inspect' && body.what === 'publish') {
          if (stName === 'changed') return { status: 200, data: clone(fixtures.inspect.publishChanged) };
          if (stName === 'visible') return { status: 200, data: clone(fixtures.inspect.publishVisible) };
          const base = clone(fixtures.inspect.publishAccepted);
          base.publish.status = stName;
          base.publish.reason = stName === 'rejected' ? 'google_denied' : stName === 'uncertain' ? 'google_unavailable' : '';
          return { status: 200, data: base };
        }
        const st = clone(fixtures.status.connected);
        st.publish.status = stName;
        return { status: 200, data: st };
      });
      await h.ui.refresh();
      await h.advanceTime(400);
      const checkBtn = h.root.querySelector('[data-act="inspect-publish"]');
      if (!checkBtn.hidden) {
        checkBtn.click();
        await flushMicrotasks();
      }
      const logoCard = h.root.querySelector('[data-card="logo"]');
      assert.ok(logoCard.visibleText.includes(expectedPill), `Expected pill "${expectedPill}" in ${logoCard.visibleText}`);
      assert.match(logoCard.visibleText, pattern);
      if (stName !== 'visible') assert.doesNotMatch(logoCard.visibleText, /logo is live on Google/);
      assertNoBannedJargon(h.root.visibleText, `publish status ${stName}`);
    }

    // changed -> seen true -> visible
    let capturedSeen = null;
    h.setResponder(async (action, body) => {
      if (action === 'status') {
        const st = clone(fixtures.status.connected);
        st.publish.status = 'changed';
        return { status: 200, data: st };
      }
      if (action === 'inspect' && body.what === 'publish') {
        if (body.seen) {
          capturedSeen = body.seen;
          return { status: 200, data: clone(fixtures.inspect.publishVisible) };
        }
        return { status: 200, data: clone(fixtures.inspect.publishChanged) };
      }
      throw new Error(`Unexpected ${action}`);
    });
    await h.ui.refresh();
    await h.advanceTime(400);
    h.root.querySelector('[data-act="inspect-publish"]').click();
    await flushMicrotasks();
    await h.advanceTime(400);
    assert.equal(h.root.querySelector('[data-seen]').hidden, false);
    h.root.querySelector('[data-act="seen-yes"]').click();
    await flushMicrotasks();
    assert.deepEqual(capturedSeen, { imageSha256: fixtures.inspect.publishChanged.current.imageSha256, isNewLogo: true });
    assert.match(h.root.querySelector('[data-card="logo"]').visibleText, /The new ISABI logo is live on Google\./);
    assert.ok(h.root.querySelectorAll('.theo-google__btn--primary').filter((b) => b.isVisible()).length <= 1);

    h.ui.destroy();
  });

  await runCheck('Disconnect confirms in place, preserves THEO & AI provider accounts, and handles sign-out pending and reconnect', async () => {
    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.connected) };
        if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    assert.match(h.root.querySelector('[data-card="disconnect"]').visibleText, /THEO sign-in and your AI provider accounts are not affected/);

    h.root.querySelector('[data-act="disconnect-ask"]').click();
    assert.equal(h.requests.filter((r) => r.action === 'disconnect').length, 0);
    assert.equal(h.root.querySelector('[data-disc-confirm]').hidden, false);

    h.root.querySelector('[data-act="disconnect-cancel"]').click();
    assert.equal(h.root.querySelector('[data-disc-confirm]').hidden, true);

    h.root.querySelector('[data-act="disconnect-ask"]').click();
    h.root.querySelector('[data-act="disconnect-confirm"]').click();
    await flushMicrotasks();
    assert.equal(h.requests.filter((r) => r.action === 'disconnect').length, 1);
    assert.match(h.root.visibleText, /Google disconnected\. THEO sign-in and your AI provider accounts are not affected\./);
    assert.doesNotMatch(h.root.visibleText, /owner@example\.com/);
    assertNoBannedJargon(h.root.visibleText, 'disconnected');

    h.setResponder(async () => ({ status: 200, data: clone(fixtures.status.disconnectedRevokePending) }));
    await h.ui.refresh();
    assert.match(h.root.visibleText, /THEO has disconnected and is still finishing at Google\. You can connect again in a few minutes\./);
    assert.equal(h.root.querySelector('[data-card="connect"]').hidden, true);
    assertNoBannedJargon(h.root.visibleText, 'revocation pending');

    h.setResponder(async () => ({ status: 200, data: clone(fixtures.status.reconnect) }));
    await h.ui.refresh();
    assert.match(h.root.visibleText, /Reconnect needed[\s\S]*Reconnect Google[\s\S]*owner@example\.com/);
    assertNoBannedJargon(h.root.visibleText, 'reconnect');

    h.ui.destroy();
  });

  await runCheck('Every contract error code and unknown code shows short plain owner wording with zero forbidden internal words', async () => {
    const specificChecks = [
      [fixtures.errors.locked.http, fixtures.errors.locked.body, /Locked for 14 more minutes\./],
      [fixtures.errors.invalidCode.http, fixtures.errors.invalidCode.body, /6-digit code was not accepted\./],
      [fixtures.errors.ambiguous.http, fixtures.errors.ambiguous.body, /More than one Business Profile matched[\s\S]*ISABI Systems[\s\S]*ISABI Systems SAL/],
      [fixtures.errors.accessPending.http, fixtures.errors.accessPending.body, /Google has not approved this yet\.[\s\S]*You can change the logo by hand below\./],
      [fixtures.errors.quota.http, fixtures.errors.quota.body, /limit was reached[\s\S]*Wait about 1 minute/],
      [fixtures.errors.alreadyPublished.http, fixtures.errors.alreadyPublished.body, /already sent for ISABI Systems/],
      [fixtures.errors.revoked.http, fixtures.errors.revoked.body, /Sign in to THEO with your Authenticator code/],
      [403, { ok: false, contract: 1, code: 'forbidden_origin' }, /Open THEO at theo\.husseinbdeir\.workers\.dev to connect Google\./],
      [409, { ok: false, contract: 1, code: 'account_mismatch' }, /This is not the Google account already connected\.[\s\S]*Disconnect that one first\./],
      [503, { ok: false, contract: 1, code: 'not_configured' }, /Google is not set up yet\.[\s\S]*You can do both steps by hand below\./]
    ];

    const allCodes = [
      'bad_request', 'unauthorized', 'browser_trust_revoked', 'forbidden_origin', 'forbidden_scope',
      'browser_session_required', 'stepup_required', 'stepup_invalid', 'stepup_reused', 'stepup_not_enrolled',
      'stepup_too_new', 'stepup_locked', 'not_configured', 'capability_off', 'not_connected', 'reconnect_required',
      'capability_missing', 'flow_not_found', 'flow_expired', 'flow_denied', 'flow_failed', 'superseded',
      'connection_changed', 'account_mismatch', 'scope_not_granted', 'no_offline_access', 'property_not_found',
      'location_not_found', 'location_ambiguous', 'location_not_verified', 'preview_expired', 'preview_used',
      'binding_mismatch', 'profile_changed', 'already_published', 'publish_not_found', 'google_access_pending',
      'google_quota', 'google_denied', 'google_unavailable', 'revocation_pending', 'future_unrecognized_code_xyz'
    ];

    const h = createHarness();

    for (const [httpStatus, errBody, expectedPattern] of specificChecks) {
      const clean = clone(fixtures.status.connected);
      clean.publish = null;
      h.setResponder(async (action) => {
        if (action === 'status') return { status: 200, data: clean };
        if (action === 'preview') return { status: httpStatus, data: clone(errBody) };
        return { status: 200, data: clean };
      });
      await h.ui.refresh();
      await h.advanceTime(400);
      h.root.querySelector('[data-act="preview"]').click();
      await flushMicrotasks();
      assert.match(h.root.visibleText, expectedPattern, `Error ${errBody.code} mismatch: ${h.root.visibleText}`);
      assertNoBannedJargon(h.root.visibleText, `error ${errBody.code}`);
    }

    for (const code of allCodes) {
      const clean = clone(fixtures.status.connected);
      clean.publish = null;
      h.setResponder(async (action) => {
        if (action === 'status') return { status: 200, data: clean };
        if (action === 'preview') return { status: 409, data: { ok: false, contract: 1, code, retryAfterSec: 120 } };
        return { status: 200, data: clean };
      });
      await h.ui.refresh();
      await h.advanceTime(400);
      h.root.querySelector('[data-act="preview"]').click();
      await flushMicrotasks();
      assertNoBannedJargon(h.root.visibleText, `error sweep ${code}`);
    }

    h.ui.destroy();
  });

  await runCheck('Late answers after destroy(), app lock, or a newer step change nothing', async () => {
    let resolveHomepage = null;
    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.connected) };
        if (action === 'inspect') return new Promise((resolve) => { resolveHomepage = resolve; });
        if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
        throw new Error(`Unexpected ${action}`);
      }
    });
    await h.ui.refresh();
    h.root.querySelector('[data-act="inspect-homepage"]').click();
    await flushMicrotasks();

    h.root.querySelector('[data-act="disconnect-ask"]').click();
    h.root.querySelector('[data-act="disconnect-confirm"]').click();
    await flushMicrotasks();
    const textAfterDisconnect = h.root.visibleText;

    resolveHomepage({ status: 200, data: clone(fixtures.inspect.homepage) });
    await flushMicrotasks();
    assert.equal(h.root.visibleText, textAfterDisconnect);

    let resolvePreview = null;
    const clean = clone(fixtures.status.connected);
    clean.publish = null;
    h.setResponder(async (action) => {
      if (action === 'status') return { status: 200, data: clone(clean) };
      if (action === 'preview') return new Promise((resolve) => { resolvePreview = resolve; });
      throw new Error(`Unexpected ${action}`);
    });
    await h.ui.refresh();
    await h.advanceTime(400);
    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();
    h.setSession({ locked: true });
    await h.ui.refresh();
    const lockedSnap = h.root.visibleText;
    resolvePreview({ status: 200, data: clone(fixtures.preview) });
    await flushMicrotasks();
    assert.equal(h.root.visibleText, lockedSnap);

    h.setSession({ locked: false });
    let resolveStatusLate = null;
    h.setResponder(async () => new Promise((resolve) => { resolveStatusLate = resolve; }));
    const pendingRefresh = h.ui.refresh();
    h.ui.destroy();
    assert.equal(h.root.children.length, 0);
    assert.equal(h.timers.size, 0);
    assert.equal(h.doc.listenerCount('visibilitychange'), 0);
    resolveStatusLate({ status: 200, data: clone(fixtures.status.connected) });
    await pendingRefresh;
    await flushMicrotasks();
    assert.equal(h.root.children.length, 0);
  });

  await runCheck('Hostile Google text stays escaped with dir="auto"; bad authUrl, resultLink, and dataUrl are refused; zero storage writes', async () => {
    const hostileEmail = '<img src=x onerror=alert(1)>owner@example.com';
    const hostileTitle = '<script>window.pwn=1</script>ISABI Systems';
    const hostileCoverage = '<svg onload=alert(2)>Submitted & indexed';
    const hostileProp = '"><iframe src="javascript:alert(3)">';

    const hostileStatus = clone(fixtures.status.connected);
    hostileStatus.publish = null;
    hostileStatus.account.email = hostileEmail;

    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') return { status: 200, data: clone(hostileStatus) };
        if (action === 'inspect' && body.what === 'homepage') {
          const hp = clone(fixtures.inspect.homepage);
          hp.coverage = hostileCoverage;
          hp.property = hostileProp;
          hp.resultLink = 'https://search.google.com.evil.example/inspect';
          return { status: 200, data: hp };
        }
        if (action === 'preview') {
          const pv = clone(fixtures.preview);
          pv.location.title = hostileTitle;
          pv.account.email = hostileEmail;
          pv.current.dataUrl = 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+';
          return { status: 200, data: pv };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.root.querySelector('[data-act="inspect-homepage"]').click();
    await flushMicrotasks();
    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();

    assert.equal(h.root.querySelectorAll('script').length, 0);
    assert.equal(h.root.querySelectorAll('svg').length, 0);
    assert.equal(h.root.querySelectorAll('iframe').length, 0);

    const emailEl = h.root.querySelector('[data-account-email]');
    assert.equal(emailEl.textContent, hostileEmail);
    assert.equal(emailEl.getAttribute('dir'), 'auto');

    const autoTexts = h.root.querySelectorAll('[dir="auto"]').map((n) => n.textContent);
    assert.ok(autoTexts.includes(hostileEmail));
    assert.ok(autoTexts.includes(hostileTitle));
    assert.ok(autoTexts.includes(hostileCoverage));
    assert.ok(autoTexts.includes(hostileProp));

    const homeLink = h.root.querySelector('[data-home-link]');
    assert.equal(homeLink.hidden, true);
    assert.equal(homeLink.getAttribute('href'), null);

    assert.equal(h.root.querySelectorAll('[data-photo="current"] img').length, 0);
    assert.match(h.root.querySelector('[data-photo="current"]').visibleText, /Picture unavailable/);

    for (const badDataUrl of [
      'https://lh3.googleusercontent.com/photo.png',
      'javascript:alert(1)',
      'data:text/html;base64,PGh0bWw+',
      'data:image/png,<script>alert(1)</script>'
    ]) {
      h.setResponder(async (action) => {
        if (action === 'preview') {
          const pv = clone(fixtures.preview);
          pv.current.dataUrl = badDataUrl;
          return { status: 200, data: pv };
        }
        return { status: 200, data: clone(hostileStatus) };
      });
      await h.advanceTime(400);
      h.root.querySelector('[data-act="cancel-preview"]').click();
      h.root.querySelector('[data-act="preview"]').click();
      await flushMicrotasks();
      assert.equal(h.root.querySelectorAll('[data-photo="current"] img').length, 0);
    }

    for (const badAuthUrl of [
      'http://accounts.google.com/o/oauth2/v2/auth',
      'https://accounts.google.com.evil.example/o/oauth2/v2/auth',
      'https://evil.example/https://accounts.google.com/',
      'https://user:pass@accounts.google.com/o/oauth2/v2/auth',
      'javascript:alert(1)'
    ]) {
      const hAuth = createHarness({
        responder: async (action) => {
          if (action === 'status') return { status: 200, data: clone(fixtures.status.ready) };
          if (action === 'start') return { status: 200, data: { ...clone(fixtures.start), authUrl: badAuthUrl } };
          return { status: 200, data: clone(fixtures.status.ready) };
        }
      });
      await hAuth.ui.refresh();
      hAuth.typeInput('[data-input="start-code"]', '123456');
      hAuth.root.querySelector('[data-act="start"]').click();
      await flushMicrotasks();
      const link = hAuth.root.querySelector('[data-auth-link]');
      assert.equal(link.hidden, true);
      assert.equal(link.getAttribute('href'), null);
      assert.equal(hAuth.storageAttempts.length, 0);
      hAuth.ui.destroy();
    }

    assert.equal(h.storageAttempts.length, 0);
    h.ui.destroy();
  });

  await runCheck('Adding second permission while connected, seen:false path, Enter key submit, clipboard fallback, aria-live & remount cleanup', async () => {
    const partialConnected = clone(fixtures.status.connected);
    partialConnected.capabilities.business = { offered: true, granted: false };
    partialConnected.publish = null;

    let startedCap = '';
    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') return { status: 200, data: clone(partialConnected) };
        if (action === 'start') {
          startedCap = body.capability;
          return { status: 200, data: clone(fixtures.start) };
        }
        if (action === 'finish') return { status: 200, data: clone(fixtures.finish.waiting) };
        return { status: 200, data: clone(partialConnected) };
      }
    });

    await h.ui.refresh();
    const liveEl = h.root.querySelector('[data-live]');
    assert.equal(liveEl.getAttribute('role'), 'status');
    assert.equal(liveEl.getAttribute('aria-live'), 'polite');
    assert.match(liveEl.textContent, /Google connected/);

    h.setCopyResult(false);
    h.root.querySelector('[data-card="homepage"] [data-act="copy-homepage"]').click();
    await flushMicrotasks();
    assert.match(h.root.visibleText, /Copy https:\/\/isabisystems\.com\/ by hand/);

    const addBtn = h.root.querySelector('[data-act="open-connect"]');
    assert.equal(addBtn.hidden, false);
    assert.match(addBtn.textContent, /Add Business Profile logo/);
    addBtn.click();
    assert.equal(h.root.querySelector('[data-card="connect"]').hidden, false);
    assert.equal(h.root.querySelector('[data-cap="business"]').checked, true);

    h.root.querySelector('[data-act="close-connect"]').click();
    assert.equal(h.root.querySelector('[data-card="connect"]').hidden, true);

    addBtn.click();
    const input = h.typeInput('[data-input="start-code"]', '998877');
    input.dispatchEvent({ type: 'keydown', key: 'Enter', target: input, bubbles: true, preventDefault() {} });
    await flushMicrotasks();
    assert.equal(startedCap, 'business');
    assert.ok(h.timers.size > 0);

    let seenPayload = null;
    const uiSecond = h.TheoGoogleConnection.mount(h.root, {
      request: async (action, rawBody) => {
        const body = clone(rawBody || {});
        if (action === 'status') {
          const st = clone(fixtures.status.connected);
          st.publish.status = 'changed';
          return { status: 200, data: st };
        }
        if (action === 'inspect' && body.what === 'publish') {
          if (body.seen) {
            seenPayload = body.seen;
            return { status: 200, data: clone(fixtures.inspect.publishAccepted) };
          }
          return { status: 200, data: clone(fixtures.inspect.publishChanged) };
        }
        throw new Error(`Unexpected ${action}`);
      },
      session: () => ({ kind: 'browser', online: true, locked: false }),
      now: h.now
    });
    assert.equal(h.timers.size, 0);

    await uiSecond.refresh();
    h.root.querySelector('[data-act="inspect-publish"]').click();
    await flushMicrotasks();
    await h.advanceTime(400);
    h.root.querySelector('[data-act="seen-no"]').click();
    await flushMicrotasks();
    assert.deepEqual(seenPayload, {
      imageSha256: fixtures.inspect.publishChanged.current.imageSha256,
      isNewLogo: false
    });
    assert.match(h.root.querySelector('[data-card="logo"]').visibleText, /Accepted by Google[\s\S]*old picture is still showing/);
    uiSecond.destroy();
  });

  await runCheck('Waiting sign-in keeps Continue to Google link across refresh() with same flowId and drops it on change, confirm, expiry, cancel, or lock', async () => {
    let statusFlow = clone(fixtures.status.waiting);
    let finishPayload = clone(fixtures.finish.waiting);

    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') {
          return { status: 200, data: clone(statusFlow || fixtures.status.ready) };
        }
        if (action === 'start') return { status: 200, data: clone(fixtures.start) };
        if (action === 'finish') {
          if (body.accept === false) return { status: 200, data: clone(fixtures.finish.declined) };
          return { status: 200, data: clone(finishPayload) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    const startNewFlow = async () => {
      statusFlow = clone(fixtures.status.ready);
      finishPayload = clone(fixtures.finish.waiting);
      await h.ui.refresh();
      await h.advanceTime(400);
      h.typeInput('[data-input="start-code"]', '123456');
      h.root.querySelector('[data-act="start"]').click();
      await flushMicrotasks();
      const link = h.root.querySelector('[data-auth-link]');
      assert.equal(link.hidden, false);
      assert.equal(link.getAttribute('href'), fixtures.start.authUrl);
      return link;
    };

    // 1. Same flowId on refresh() keeps authUrl
    let authLink = await startNewFlow();
    statusFlow = clone(fixtures.status.waiting);
    await h.ui.refresh();
    assert.equal(authLink.hidden, false, 'Continue to Google link must stay visible across refresh() for same flowId');
    assert.equal(authLink.getAttribute('href'), fixtures.start.authUrl);

    // 2. Different flowId drops authUrl
    statusFlow = clone(fixtures.status.waiting);
    statusFlow.flow.flowId = '99999999-3f0a-4c2b-9a55-1e6f0c9b7a21';
    await h.ui.refresh();
    assert.equal(authLink.hidden, true);
    assert.equal(authLink.getAttribute('href'), null);

    // 3. Confirmed drops authUrl
    authLink = await startNewFlow();
    finishPayload = clone(fixtures.finish.confirm);
    await h.advanceTime(3000);
    assert.equal(authLink.hidden, true);
    assert.equal(authLink.getAttribute('href'), null);

    // 4. Expired drops authUrl
    authLink = await startNewFlow();
    h.setNow(fixtures.start.expiresAt + 1000);
    statusFlow = clone(fixtures.status.waiting);
    statusFlow.serverTime = fixtures.start.expiresAt + 1000;
    await h.ui.refresh();
    assert.equal(authLink.hidden, true);
    assert.equal(authLink.getAttribute('href'), null);
    h.setNow(1798200000000);

    // 5. Cancelled drops authUrl
    authLink = await startNewFlow();
    await h.advanceTime(400);
    h.root.querySelector('[data-act="finish-decline"]').click();
    await flushMicrotasks();
    assert.equal(authLink.hidden, true);
    assert.equal(authLink.getAttribute('href'), null);

    // 6. THEO lock drops authUrl
    authLink = await startNewFlow();
    h.setSession({ locked: true });
    await h.ui.refresh();
    assert.equal(authLink.hidden, true);
    assert.equal(authLink.getAttribute('href'), null);

    h.ui.destroy();
  });

  await runCheck('Automatic 3-second waiting checks draw nothing and keep keyboard focus on Check now; manual press shows checking', async () => {
    let holdFinish = null;
    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.ready) };
        if (action === 'start') return { status: 200, data: clone(fixtures.start) };
        if (action === 'finish') {
          if (holdFinish) await new Promise((resolve) => { holdFinish = resolve; });
          return { status: 200, data: clone(fixtures.finish.waiting) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.typeInput('[data-input="start-code"]', '123456');
    h.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();

    const fCheck = h.root.querySelector('[data-act="finish-check"]');
    const fCard = h.root.querySelector('[data-card="flow"]');
    fCheck.focus();
    assert.equal(h.doc.activeElement, fCheck);

    const sumWrites = (node) => node.writeCount + node.children.reduce((acc, c) => acc + sumWrites(c), 0);
    const baselineWrites = sumWrites(fCard);

    // Automatic 3-second check in flight: must NOT disable Check now, redraw, or drop focus
    holdFinish = true;
    await h.advanceTime(3000);
    assert.equal(typeof holdFinish, 'function', 'Automatic finish check should be in flight');
    assert.equal(fCheck.disabled, false, 'Automatic check must not disable Check now');
    assert.equal(fCheck.textContent, 'Check now');
    assert.equal(h.doc.activeElement, fCheck, 'Keyboard focus must stay on Check now during automatic check');
    assert.equal(sumWrites(fCard), baselineWrites, 'Automatic check must draw nothing while waiting');

    const releaseAuto = holdFinish;
    holdFinish = null;
    releaseAuto();
    await flushMicrotasks();
    assert.equal(fCheck.disabled, false);
    assert.equal(h.doc.activeElement, fCheck);
    assert.equal(sumWrites(fCard), baselineWrites, 'Automatic waiting reply must draw nothing when still waiting');

    // Manual press on Check now: MUST show checking while running, then restore button & focus
    holdFinish = true;
    fCheck.click();
    await flushMicrotasks();
    assert.equal(fCheck.disabled, true, 'Manual Check now press must disable button while checking');
    assert.match(fCheck.textContent, /Checking/);

    const releaseManual = holdFinish;
    holdFinish = null;
    releaseManual();
    await flushMicrotasks();
    assert.equal(fCheck.disabled, false);
    assert.equal(fCheck.textContent, 'Check now');
    assert.equal(h.doc.activeElement, fCheck);

    h.ui.destroy();
  });

  await runCheck('In-flight publish, start, and accept make other buttons wait (except Disconnect) and survive external refresh()', async () => {
    // 1. In-flight publish blocks other buttons & survives external refresh()
    let resolvePublish = null;
    let statusEmail = 'owner@example.com';
    const baseConn = () => {
      const st = clone(fixtures.status.connected);
      st.publish = null;
      st.account.email = statusEmail;
      return st;
    };

    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: baseConn() };
        if (action === 'preview') return { status: 200, data: clone(fixtures.preview) };
        if (action === 'publish') return new Promise((resolve) => { resolvePublish = resolve; });
        if (action === 'inspect') throw new Error('inspect must not run while publish is in flight');
        if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();
    await h.advanceTime(400);
    h.typeInput('[data-input="publish-code"]', '223344');
    h.root.querySelector('[data-act="publish"]').click();
    await flushMicrotasks();
    assert.equal(typeof resolvePublish, 'function');

    const homeBtn = h.root.querySelector('[data-act="inspect-homepage"]');
    const cancelPrevBtn = h.root.querySelector('[data-act="cancel-preview"]');
    const refreshBtn = h.root.querySelector('[data-act="refresh"]');
    const discBtn = h.root.querySelector('[data-act="disconnect-ask"]');
    assert.equal(homeBtn.disabled, true, 'Check homepage must wait while publish runs');
    assert.equal(cancelPrevBtn.disabled, true, 'Cancel beside code must wait while publish runs');
    assert.equal(refreshBtn.disabled, true, 'Refresh button must wait while publish runs');
    assert.equal(discBtn.disabled, false, 'Disconnect must remain enabled while publish runs');

    homeBtn.click();
    cancelPrevBtn.click();
    await flushMicrotasks();

    // External refresh() updates status but does NOT drop running publish
    statusEmail = 'updated-owner@example.com';
    await h.ui.refresh();
    assert.equal(h.root.querySelector('[data-account-email]').textContent, 'updated-owner@example.com');

    resolvePublish({ status: 200, data: clone(fixtures.publish.accepted) });
    await flushMicrotasks();
    assert.match(h.root.querySelector('[data-card="logo"]').visibleText, /Accepted by Google/);
    assert.equal(homeBtn.disabled, false);

    // 2. Disconnect IS allowed while publish is running and supersedes it
    let resolveSecondPublish = null;
    h.setResponder(async (action) => {
      if (action === 'status') return { status: 200, data: baseConn() };
      if (action === 'preview') return { status: 200, data: clone(fixtures.preview) };
      if (action === 'publish') return new Promise((resolve) => { resolveSecondPublish = resolve; });
      if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
      throw new Error(`Unexpected ${action}`);
    });
    await h.ui.refresh();
    await h.advanceTime(400);
    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();
    await h.advanceTime(400);
    h.typeInput('[data-input="publish-code"]', '556677');
    h.root.querySelector('[data-act="publish"]').click();
    await flushMicrotasks();
    h.root.querySelector('[data-act="disconnect-ask"]').click();
    h.root.querySelector('[data-act="disconnect-confirm"]').click();
    await flushMicrotasks();
    assert.match(h.root.visibleText, /Google disconnected/);
    const snapAfterDisc = h.root.visibleText;
    resolveSecondPublish({ status: 200, data: clone(fixtures.publish.accepted) });
    await flushMicrotasks();
    assert.equal(h.root.visibleText, snapAfterDisc);
    h.ui.destroy();

    // 3. In-flight start blocks other buttons & survives external refresh()
    let resolveStart = null;
    const searchOnly = clone(fixtures.status.connected);
    searchOnly.capabilities.business = { offered: true, granted: false };
    searchOnly.publish = null;
    const hStart = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(searchOnly) };
        if (action === 'start') return new Promise((resolve) => { resolveStart = resolve; });
        if (action === 'finish') return { status: 200, data: clone(fixtures.finish.waiting) };
        if (action === 'inspect') throw new Error('inspect must not run while start is in flight');
        throw new Error(`Unexpected ${action}`);
      }
    });
    await hStart.ui.refresh();
    hStart.root.querySelector('[data-act="open-connect"]').click();
    hStart.typeInput('[data-input="start-code"]', '778899');
    hStart.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();
    assert.equal(hStart.root.querySelector('[data-act="inspect-homepage"]').disabled, true);
    assert.equal(hStart.root.querySelector('[data-act="close-connect"]').disabled, true);
    assert.equal(hStart.root.querySelector('[data-act="disconnect-ask"]').disabled, false);
    await hStart.ui.refresh();
    resolveStart({ status: 200, data: clone(fixtures.start) });
    await flushMicrotasks();
    assert.equal(hStart.root.querySelector('[data-auth-link]').hidden, false);
    hStart.ui.destroy();

    // 4. In-flight accept blocks Decline & survives external refresh()
    let resolveAccept = null;
    let acceptedOnServer = false;
    const hAccept = createHarness({
      responder: async (action, body) => {
        if (action === 'status') {
          return { status: 200, data: clone(acceptedOnServer ? fixtures.status.connected : fixtures.status.waiting) };
        }
        if (action === 'finish') {
          if (body.accept === true) {
            acceptedOnServer = true;
            return new Promise((resolve) => { resolveAccept = resolve; });
          }
          return { status: 200, data: clone(fixtures.finish.confirm) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });
    await hAccept.ui.refresh();
    assert.equal(hAccept.root.querySelector('[data-card="confirm"]').hidden, false);
    hAccept.root.querySelector('[data-act="finish-accept"]').click();
    await flushMicrotasks();
    assert.equal(hAccept.root.querySelector('[data-act="finish-decline"]').disabled, true);
    await hAccept.ui.refresh();
    resolveAccept({ status: 200, data: clone(fixtures.finish.done) });
    await flushMicrotasks();
    assert.equal(hAccept.root.querySelector('[data-card="account"]').hidden, false);
    assert.ok(hAccept.toasts.includes('Google connected.'));
    hAccept.ui.destroy();
  });

  await runCheck('Switched off while connected or needing reconnect shows switched-off notice with working Disconnect card', async () => {
    const offConnected = {
      ...clone(fixtures.status.connected),
      configured: false,
      capabilities: { search: { offered: false, granted: true }, business: { offered: false, granted: true } }
    };
    const offReconnect = {
      ...clone(fixtures.status.reconnect),
      configured: false,
      capabilities: { search: { offered: false, granted: false }, business: { offered: false, granted: false } }
    };

    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(offConnected) };
        if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    assert.match(h.root.visibleText, /Google is switched off\. You can still disconnect\./);
    assert.equal(h.root.querySelector('[data-card="disconnect"]').hidden, false);
    assertNoBannedJargon(h.root.visibleText, 'switched off while connected');

    h.setResponder(async (action) => {
      if (action === 'status') return { status: 200, data: clone(offReconnect) };
      if (action === 'disconnect') return { status: 200, data: clone(fixtures.disconnect) };
      throw new Error(`Unexpected ${action}`);
    });
    await h.ui.refresh();
    assert.match(h.root.visibleText, /Google is switched off\. You can still disconnect\./);
    assert.equal(h.root.querySelector('[data-card="disconnect"]').hidden, false);

    h.root.querySelector('[data-act="disconnect-ask"]').click();
    h.root.querySelector('[data-act="disconnect-confirm"]').click();
    await flushMicrotasks();
    assert.equal(h.requests.filter((r) => r.action === 'disconnect').length, 1);
    assert.equal(h.root.querySelector('[data-card="disconnect"]').hidden, true);
    assert.match(h.root.visibleText, /Google is not set up yet[\s\S]*You can do both steps by hand below\./);
    assertNoBannedJargon(h.root.visibleText, 'after switched-off disconnect');

    h.ui.destroy();
  });

  await runCheck('Connect step shows Business Profile permission sentence only while logo is selected and omits Available label', async () => {
    const bothOffered = clone(fixtures.status.ready);
    bothOffered.capabilities.business.offered = true;

    const h = createHarness({
      responder: async () => ({ status: 200, data: clone(bothOffered) })
    });
    await h.ui.refresh();

    const connectCard = h.root.querySelector('[data-card="connect"]');
    assert.equal(h.root.querySelector('[data-cap="search"]').checked, true);
    assert.doesNotMatch(connectCard.visibleText, /manage the whole profile on Google/i, 'Breadth sentence hidden while Homepage check is selected');
    assert.doesNotMatch(connectCard.visibleText, /\bAvailable\b/, 'Available label must not be shown');

    // Selecting Business Profile logo shows the permission sentence
    h.root.querySelector('[data-cap="business"]').click();
    assert.equal(h.root.querySelector('[data-cap="business"]').checked, true);
    assert.match(connectCard.visibleText, /manage the whole profile on Google.*THEO only uses it/i);
    assert.doesNotMatch(connectCard.visibleText, /\bAvailable\b/);

    // Switching back to Homepage check hides the permission sentence again
    h.root.querySelector('[data-cap="search"]').click();
    assert.doesNotMatch(connectCard.visibleText, /manage the whole profile on Google/i);

    // Check the only three labels used on connect choices: Connected, Not set up, Waiting for Google's approval
    const partialAndUnset = clone(fixtures.status.connected);
    partialAndUnset.publish = null;
    partialAndUnset.capabilities = {
      search: { offered: true, granted: true },
      business: { offered: false, granted: false }
    };
    const unsetSearch = clone(fixtures.status.ready);
    unsetSearch.capabilities = {
      search: { offered: false, granted: false },
      business: { offered: false, granted: false }
    };

    h.setResponder(async () => ({ status: 200, data: clone(unsetSearch) }));
    await h.ui.refresh();
    assert.match(connectCard.visibleText, /Not set up/);
    assert.match(connectCard.visibleText, /Waiting for Google's approval/);
    assert.doesNotMatch(connectCard.visibleText, /\bAvailable\b/);

    const addSearchConn = clone(fixtures.status.connected);
    addSearchConn.publish = null;
    addSearchConn.capabilities = {
      search: { offered: true, granted: true },
      business: { offered: true, granted: false }
    };
    h.setResponder(async () => ({ status: 200, data: clone(addSearchConn) }));
    await h.ui.refresh();
    await h.advanceTime(400);
    h.root.querySelector('[data-act="open-connect"]').click();
    assert.match(connectCard.visibleText, /Connected/);
    assert.doesNotMatch(connectCard.visibleText, /\bAvailable\b/);
    assert.match(connectCard.visibleText, /manage the whole profile on Google/i);
    assertNoBannedJargon(h.root.visibleText, 'connect labels');

    h.ui.destroy();
  });

  await runCheck('Button-swapping answer ignores presses for 400 ms (double press on Continue or Update logo) while typing and links still work', async () => {
    // 1. Double press on Continue: answer arrives between the two presses; second press on Cancel does nothing
    let resolveStart = null;
    const h = createHarness({
      responder: async (action, body) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.ready) };
        if (action === 'start') return new Promise((resolve) => { resolveStart = resolve; });
        if (action === 'finish') {
          if (body.accept === false) return { status: 200, data: clone(fixtures.finish.declined) };
          return { status: 200, data: clone(fixtures.finish.waiting) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.typeInput('[data-input="start-code"]', '123456');

    // First press starts sign-in
    h.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();

    // Answer arrives between the two presses, swapping Continue for Open Google (Continue to Google link, Check now, Cancel)
    resolveStart({ status: 200, data: clone(fixtures.start) });
    await flushMicrotasks();
    assert.equal(h.root.querySelector('[data-card="flow"]').hidden, false);

    // Links are NOT affected during the 400 ms window
    let linkDefaultPrevented = false;
    const authLink = h.root.querySelector('[data-auth-link]');
    authLink.dispatchEvent({
      type: 'click',
      target: authLink,
      bubbles: true,
      preventDefault() { linkDefaultPrevented = true; }
    });
    assert.equal(linkDefaultPrevented, false, 'Continue to Google link must not be blocked during 400 ms window');

    // Second press lands on Cancel 120 ms later (< 400 ms): must do nothing!
    await h.advanceTime(120);
    h.root.querySelector('[data-act="finish-decline"]').click();
    await flushMicrotasks();
    assert.equal(h.requests.filter((r) => r.action === 'finish').length, 0, 'Second press within 400 ms must do nothing');
    assert.equal(h.root.querySelector('[data-card="flow"]').hidden, false, 'Sign-in must stay open');

    // At 399 ms total (< 400 ms), still ignored
    await h.advanceTime(279);
    h.root.querySelector('[data-act="finish-decline"]').click();
    await flushMicrotasks();
    assert.equal(h.requests.filter((r) => r.action === 'finish').length, 0);

    // At 400 ms total, Cancel works normally
    await h.advanceTime(1);
    h.root.querySelector('[data-act="finish-decline"]').click();
    await flushMicrotasks();
    assert.equal(h.requests.filter((r) => r.action === 'finish' && r.body.accept === false).length, 1);
    h.ui.destroy();

    // 2. Preview answer swaps buttons: typing works immediately during 400 ms, and Update logo swap blocks stray second press
    const cleanConn = clone(fixtures.status.connected);
    cleanConn.publish = null;
    let resolvePublish = null;
    const hPub = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(cleanConn) };
        if (action === 'preview') return { status: 200, data: clone(fixtures.preview) };
        if (action === 'publish') return new Promise((resolve) => { resolvePublish = resolve; });
        if (action === 'inspect') return { status: 200, data: clone(fixtures.inspect.publishAccepted) };
        throw new Error(`Unexpected ${action}`);
      }
    });

    await hPub.ui.refresh();
    hPub.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();

    // Within 400 ms of preview swapping buttons, Cancel press is ignored, while typing 6 digits works
    hPub.root.querySelector('[data-act="cancel-preview"]').click();
    assert.equal(hPub.root.querySelector('[data-input="publish-code"]').isVisible(), true);
    hPub.typeInput('[data-input="publish-code"]', '654321');
    assert.equal(hPub.root.querySelector('[data-act="publish"]').disabled, false, 'Typing must work during 400 ms guard');

    await hPub.advanceTime(400);
    hPub.root.querySelector('[data-act="publish"]').click();
    await flushMicrotasks();
    resolvePublish({ status: 200, data: clone(fixtures.publish.accepted) });
    await flushMicrotasks();

    // Answer swapped Update logo -> Check on Google; stray second press at 100 ms does nothing
    await hPub.advanceTime(100);
    hPub.root.querySelector('[data-act="inspect-publish"]').click();
    await flushMicrotasks();
    assert.equal(hPub.requests.filter((r) => r.action === 'inspect').length, 0);

    await hPub.advanceTime(300);
    hPub.root.querySelector('[data-act="inspect-publish"]').click();
    await flushMicrotasks();
    assert.equal(hPub.requests.filter((r) => r.action === 'inspect').length, 1);
    hPub.ui.destroy();
  });

  await runCheck('Publish keeps preview and requestId only on lost answer (status 0) or stepup_* errors and drops both on other refusals', async () => {
    const cleanConn = clone(fixtures.status.connected);
    cleanConn.publish = null;

    let publishRes = { status: 0, data: null };
    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(cleanConn) };
        if (action === 'preview') return { status: 200, data: clone(fixtures.preview) };
        if (action === 'publish') return clone(publishRes);
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    h.root.querySelector('[data-act="preview"]').click();
    await flushMicrotasks();
    await h.advanceTime(400);

    // 1. status 0 keeps preview & requestId
    publishRes = { status: 0, data: null };
    h.typeInput('[data-input="publish-code"]', '111111');
    h.root.querySelector('[data-act="publish"]').click();
    await flushMicrotasks();
    assert.equal(h.root.querySelector('[data-input="publish-code"]').isVisible(), true);
    assert.equal(h.root.querySelector('[data-act="preview"]').hidden, true);

    // 2. stepup_* errors keep preview & exact same requestId
    for (const stepupErr of [
      { status: 403, data: { ok: false, contract: 1, code: 'stepup_invalid' } },
      { status: 403, data: { ok: false, contract: 1, code: 'stepup_reused' } },
      { status: 429, data: { ok: false, contract: 1, code: 'stepup_locked', retryAfterSec: 120 } }
    ]) {
      publishRes = stepupErr;
      h.typeInput('[data-input="publish-code"]', '222222');
      h.root.querySelector('[data-act="publish"]').click();
      await flushMicrotasks();
      assert.equal(h.root.querySelector('[data-input="publish-code"]').isVisible(), true, `${stepupErr.data.code} must keep preview open`);
      assert.equal(h.root.querySelector('[data-act="preview"]').hidden, true);
    }

    const pubCalls = () => h.requests.filter((r) => r.action === 'publish');
    assert.equal(pubCalls().length, 4);
    const keptRequestId = pubCalls()[0].body.requestId;
    for (const c of pubCalls()) assert.equal(c.body.requestId, keptRequestId);

    // 3. Non-stepup refusals drop preview & requestId and offer Preview logo update
    for (const refusal of [
      { status: 503, data: { ok: false, contract: 1, code: 'google_unavailable' } },
      { status: 403, data: { ok: false, contract: 1, code: 'google_denied' } },
      { status: 429, data: { ok: false, contract: 1, code: 'google_quota', retryAfterSec: 60 } },
      { status: 409, data: { ok: false, contract: 1, code: 'google_access_pending' } }
    ]) {
      if (!h.root.querySelector('[data-input="publish-code"]').isVisible()) {
        await h.advanceTime(400);
        h.root.querySelector('[data-act="preview"]').click();
        await flushMicrotasks();
        await h.advanceTime(400);
      }
      const prevCount = pubCalls().length;
      publishRes = refusal;
      h.typeInput('[data-input="publish-code"]', '333333');
      h.root.querySelector('[data-act="publish"]').click();
      await flushMicrotasks();

      assert.equal(pubCalls().length, prevCount + 1);
      if (prevCount >= 4 && prevCount > 4) {
        assert.notEqual(pubCalls()[pubCalls().length - 1].body.requestId, keptRequestId, 'New preview after refusal must mint fresh requestId');
      }
      assert.equal(h.root.querySelector('[data-input="publish-code"]').isVisible(), false, `${refusal.data.code} must close code box`);
      const prevBtn = h.root.querySelector('[data-act="preview"]');
      assert.equal(prevBtn.hidden, false, `${refusal.data.code} must offer Preview logo update`);
      assert.match(prevBtn.textContent, /Preview logo update/);
    }
    assert.notEqual(pubCalls()[5].body.requestId, keptRequestId);

    h.ui.destroy();
  });

  await runCheck('Fast or slow client clock uses status.serverTime offset for sign-in expiry, and without serverTime lets server decide', async () => {
    // 1. Client clock is 15 minutes fast (> 10 min flow lifetime)
    const fastClockStart = fixtures.status.ready.serverTime + 15 * 60 * 1000;
    const hFast = createHarness({
      nowMs: fastClockStart,
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.ready) };
        if (action === 'start') return { status: 200, data: clone(fixtures.start) };
        if (action === 'finish') return { status: 200, data: clone(fixtures.finish.waiting) };
        throw new Error(`Unexpected ${action}`);
      }
    });

    await hFast.ui.refresh();
    hFast.typeInput('[data-input="start-code"]', '123456');
    hFast.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();

    assert.equal(hFast.root.querySelector('[data-card="flow"]').hidden, false, 'Fast client clock must not discard new sign-in as expired');
    assert.equal(hFast.root.querySelector('[data-auth-link]').hidden, false);

    await hFast.advanceTime(3000);
    assert.equal(hFast.requests.filter((r) => r.action === 'finish').length, 1);
    assert.equal(hFast.root.querySelector('[data-card="flow"]').hidden, false);

    // After 10 minutes + 1s of elapsed time, adjusted server clock reaches expiresAt -> expires
    hFast.setNow(fastClockStart + 10 * 60 * 1000 + 1000);
    await hFast.advanceTime(3000);
    assert.equal(hFast.root.querySelector('[data-card="flow"]').hidden, true);
    assert.match(hFast.root.visibleText, /expired after 10 minutes/);
    hFast.ui.destroy();

    // 2. Client clock is 15 minutes slow -> still expires after 10 minutes + 1s of elapsed time
    const slowClockStart = fixtures.status.ready.serverTime - 15 * 60 * 1000;
    const hSlow = createHarness({
      nowMs: slowClockStart,
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(fixtures.status.ready) };
        if (action === 'start') return { status: 200, data: clone(fixtures.start) };
        if (action === 'finish') return { status: 200, data: clone(fixtures.finish.waiting) };
        throw new Error(`Unexpected ${action}`);
      }
    });
    await hSlow.ui.refresh();
    hSlow.typeInput('[data-input="start-code"]', '123456');
    hSlow.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();
    assert.equal(hSlow.root.querySelector('[data-card="flow"]').hidden, false);
    hSlow.setNow(slowClockStart + 10 * 60 * 1000 + 1000);
    await hSlow.advanceTime(3000);
    assert.equal(hSlow.root.querySelector('[data-card="flow"]').hidden, true);
    hSlow.ui.destroy();

    // 3. Without serverTime in status, client lets the server decide about expiry
    const noServerTimeReady = clone(fixtures.status.ready);
    delete noServerTimeReady.serverTime;
    let finishExpired = false;
    const hNoTime = createHarness({
      nowMs: fixtures.start.expiresAt + 2 * 60 * 60 * 1000,
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(noServerTimeReady) };
        if (action === 'start') return { status: 200, data: clone(fixtures.start) };
        if (action === 'finish') {
          if (finishExpired) return { status: 409, data: { ok: false, contract: 1, code: 'flow_expired' } };
          return { status: 200, data: clone(fixtures.finish.waiting) };
        }
        throw new Error(`Unexpected ${action}`);
      }
    });

    await hNoTime.ui.refresh();
    hNoTime.typeInput('[data-input="start-code"]', '654321');
    hNoTime.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();
    assert.equal(hNoTime.root.querySelector('[data-card="flow"]').hidden, false, 'Without serverTime, client must not locally expire flow');

    await hNoTime.advanceTime(3000);
    assert.equal(hNoTime.root.querySelector('[data-card="flow"]').hidden, false);

    finishExpired = true;
    await hNoTime.advanceTime(3000);
    assert.equal(hNoTime.root.querySelector('[data-card="flow"]').hidden, true);
    assert.match(hNoTime.root.visibleText, /expired after 10 minutes/);
    hNoTime.ui.destroy();
  });

  await runCheck('Pending revocation hides connect form with Check again message, and revocation_pending error code shows the same meaning', async () => {
    let statusPayload = clone(fixtures.status.disconnectedRevokePending);
    const h = createHarness({
      responder: async (action) => {
        if (action === 'status') return { status: 200, data: clone(statusPayload) };
        if (action === 'start') return { status: 409, data: { ok: false, contract: 1, code: 'revocation_pending' } };
        throw new Error(`Unexpected ${action}`);
      }
    });

    await h.ui.refresh();
    assert.equal(h.root.querySelector('[data-card="connect"]').hidden, true, 'Connect form must stay hidden while revocation is pending');
    assert.equal(h.root.querySelector('[data-card="state"]').hidden, false);
    assert.match(h.root.visibleText, /THEO has disconnected and is still finishing at Google\. You can connect again in a few minutes\./);
    const checkAgainBtn = h.root.querySelector('[data-card="state"] [data-act="refresh"]');
    assert.equal(checkAgainBtn.hidden, false);
    assert.equal(checkAgainBtn.textContent, 'Check again');
    assertNoBannedJargon(h.root.visibleText, 'revocation pending card');

    // Pressing Check again when revocation finishes reveals Connect Google
    statusPayload = clone(fixtures.status.ready);
    checkAgainBtn.click();
    await flushMicrotasks();
    assert.equal(h.root.querySelector('[data-card="connect"]').hidden, false);

    // If another tab started a disconnect and start returns revocation_pending, show same meaning and hide connect form
    await h.advanceTime(400);
    h.typeInput('[data-input="start-code"]', '123456');
    h.root.querySelector('[data-act="start"]').click();
    await flushMicrotasks();
    assert.match(h.root.visibleText, /THEO has disconnected and is still finishing at Google\.[\s\S]*You can connect again in a few minutes\./);
    assert.equal(h.root.querySelector('[data-card="connect"]').hidden, true);
    assertNoBannedJargon(h.root.visibleText, 'revocation_pending error');

    h.ui.destroy();
  });

  assert.equal(passCount, 25, `Expected 25 checks to run, got ${passCount}`);
  reachedEnd = true;
  console.log(`[PASS] All ${passCount}/${passCount} Google connection UI checks passed.`);
}

main().catch((err) => {
  console.error('[FAIL]', err && err.stack ? err.stack : err);
  process.exit(1);
});
