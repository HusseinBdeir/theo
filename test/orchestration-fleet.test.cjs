'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO_ROOT = path.resolve(__dirname, '..');
const FLEET_JS_PATH = path.join(REPO_ROOT, 'js', 'orchestration-fleet.js');
const CONTROLS_JS_PATH = path.join(REPO_ROOT, 'js', 'orchestration-controls.js');
const PANEL_JS_PATH = path.join(REPO_ROOT, 'js', 'orchestration-panel.js');
const FLEET_CSS_PATH = path.join(REPO_ROOT, 'css', 'orchestration-fleet.css');

const TheoAutoFleet = require(FLEET_JS_PATH);

const ACCT_A = 'a'.repeat(64);
const ACCT_B = 'b'.repeat(64);
const WS_THEO = 'C:\\Users\\hbdei\\bhfirms\\theo';
const WS_HUB = 'C:\\Users\\hbdei\\bhfirms\\theo-hub';

// --- Minimal synthetic DOM using only Node built-ins ---

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const UNESCAPE_MAP = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function decodeHtml(str) {
  return String(str).replace(/&(amp|lt|gt|quot|#39);/g, (m) => UNESCAPE_MAP[m] || m);
}

function encodeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

function toCamelDatasetKey(attrName) {
  return attrName
    .slice(5)
    .replace(/-([a-z0-9])/gi, (_, ch) => ch.toUpperCase());
}

class SyntheticText {
  constructor(text, ownerDocument) {
    this.nodeType = 3;
    this.data = String(text);
    this.parentElement = null;
    this.ownerDocument = ownerDocument;
  }

  get textContent() {
    return this.data;
  }

  set textContent(val) {
    this.data = String(val);
  }
}

class SyntheticElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentElement = null;
    this.childNodes = [];
    this.attributes = new Map();
    this.listeners = [];
    this.noValidate = false;
    this._value = null;
    this._checked = false;
    this._disabled = false;
    this._hidden = false;
    this._open = false;
    this.selectionStart = null;
    this.selectionEnd = null;
    this.dataset = new Proxy(
      {},
      {
        get: (_, prop) => {
          if (typeof prop !== 'string') return undefined;
          const dash = 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          return this.attributes.has(dash) ? this.attributes.get(dash) : undefined;
        },
        set: (_, prop, val) => {
          const dash = 'data-' + String(prop).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
          this.setAttribute(dash, String(val));
          return true;
        },
      }
    );
  }

  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }

  get firstElementChild() {
    return this.children[0] || null;
  }

  get className() {
    return this.attributes.get('class') || '';
  }

  set className(val) {
    this.setAttribute('class', String(val));
  }

  get id() {
    return this.attributes.get('id') || '';
  }

  set id(val) {
    this.setAttribute('id', String(val));
  }

  get name() {
    return this.attributes.get('name') || '';
  }

  set name(val) {
    this.setAttribute('name', String(val));
  }

  get type() {
    if (this.attributes.has('type')) return this.attributes.get('type');
    if (this.tagName === 'BUTTON') return 'submit';
    return '';
  }

  set type(val) {
    this.setAttribute('type', String(val));
  }

  get hidden() {
    return this._hidden;
  }

  set hidden(val) {
    const next = Boolean(val);
    this._hidden = next;
    if (next) this.attributes.set('hidden', '');
    else this.attributes.delete('hidden');
    if (next && this.ownerDocument && this.ownerDocument.activeElement && this.contains(this.ownerDocument.activeElement)) {
      this.ownerDocument.activeElement = null;
    }
  }

  get disabled() {
    return this._disabled;
  }

  set disabled(val) {
    const next = Boolean(val);
    this._disabled = next;
    if (next) this.attributes.set('disabled', '');
    else this.attributes.delete('disabled');
    if (next && this.ownerDocument && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = null;
    }
  }

  get checked() {
    return this._checked;
  }

  set checked(val) {
    this._checked = Boolean(val);
  }

  get open() {
    return this._open;
  }

  set open(val) {
    const next = Boolean(val);
    this._open = next;
    if (next) this.attributes.set('open', '');
    else this.attributes.delete('open');
  }

  get value() {
    if (this.tagName === 'SELECT') {
      const opts = this.querySelectorAll('option');
      const selected = opts.find((o) => o._selected) || opts[0];
      return selected ? selected.value : '';
    }
    if (this.tagName === 'OPTION') {
      return this.attributes.has('value') ? this.attributes.get('value') : this.textContent;
    }
    if (this._value !== null) return this._value;
    if (this.tagName === 'TEXTAREA') return this.textContent;
    return this.attributes.get('value') || '';
  }

  set value(val) {
    const str = String(val);
    if (this.tagName === 'SELECT') {
      const opts = this.querySelectorAll('option');
      let matched = false;
      for (const opt of opts) {
        if (!matched && opt.value === str) {
          opt._selected = true;
          matched = true;
        } else {
          opt._selected = false;
        }
      }
      if (!matched) {
        for (const opt of opts) opt._selected = false;
      }
      return;
    }
    this._value = str;
  }

  get elements() {
    if (this.tagName !== 'FORM') return undefined;
    const controls = this.querySelectorAll('input, textarea, select, button');
    const collection = {};
    for (const ctrl of controls) {
      const n = ctrl.name;
      if (n && !(n in collection)) {
        collection[n] = ctrl;
      }
    }
    return collection;
  }

  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    const str = String(value);
    this.attributes.set(key, str);
    if (key === 'hidden') this._hidden = true;
    if (key === 'disabled') this._disabled = true;
    if (key === 'checked') this._checked = true;
    if (key === 'open') this._open = true;
    if (key === 'selected') this._selected = true;
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(String(name).toLowerCase());
  }

  removeAttribute(name) {
    const key = String(name).toLowerCase();
    this.attributes.delete(key);
    if (key === 'hidden') this._hidden = false;
    if (key === 'disabled') this._disabled = false;
    if (key === 'open') this._open = false;
    if (key === 'selected') this._selected = false;
  }

  appendChild(node) {
    if (node.parentElement) {
      const idx = node.parentElement.childNodes.indexOf(node);
      if (idx >= 0) node.parentElement.childNodes.splice(idx, 1);
    }
    node.parentElement = this;
    this.childNodes.push(node);
    return node;
  }

  replaceChildren(...nodes) {
    const active = this.ownerDocument && this.ownerDocument.activeElement;
    const hadActive = active && active !== this && this.contains(active);
    for (const child of this.childNodes) {
      child.parentElement = null;
    }
    this.childNodes = [];
    for (const n of nodes) this.appendChild(n);
    if (hadActive && !this.contains(active)) {
      this.ownerDocument.activeElement = null;
    }
  }

  get textContent() {
    return this.childNodes.map((n) => n.textContent).join('');
  }

  set textContent(val) {
    this.replaceChildren();
    const str = String(val);
    if (str.length > 0) {
      this.appendChild(new SyntheticText(str, this.ownerDocument));
    }
    if (this.tagName === 'TEXTAREA') {
      this._value = str;
    }
  }

  get innerHTML() {
    return this.childNodes
      .map((n) => {
        if (n.nodeType === 3) return encodeHtml(n.data);
        const tag = n.tagName.toLowerCase();
        const attrs = Array.from(n.attributes.entries())
          .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${encodeHtml(v)}"`))
          .join('');
        if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
        return `<${tag}${attrs}>${n.innerHTML}</${tag}>`;
      })
      .join('');
  }

  set innerHTML(html) {
    this.replaceChildren();
    const parsed = parseFragment(String(html), this.ownerDocument);
    for (const child of parsed) {
      this.appendChild(child);
    }
    this._syncSelectDefaults();
  }

  _syncSelectDefaults() {
    const selects = this.tagName === 'SELECT' ? [this] : this.querySelectorAll('select');
    for (const sel of selects) {
      const opts = sel.querySelectorAll('option');
      if (opts.length && !opts.some((o) => o._selected)) {
        opts[0]._selected = true;
      }
    }
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  isEffectivelyHidden() {
    let cur = this;
    while (cur) {
      if (cur._hidden) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  focus() {
    if (this._disabled || this.isEffectivelyHidden()) return;
    if (this.ownerDocument) {
      this.ownerDocument.activeElement = this;
    }
  }

  setSelectionRange(start, end) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  matches(selectorGroup) {
    return selectorGroup
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .some((sel) => matchSelectorChain(this, sel));
  }

  closest(selectorGroup) {
    let cur = this;
    while (cur) {
      if (cur.nodeType === 1 && cur.matches(selectorGroup)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selectorGroup) {
    const results = [];
    const walk = (el) => {
      for (const child of el.children) {
        if (child.matches(selectorGroup)) results.push(child);
        walk(child);
      }
    };
    walk(this);
    return results;
  }

  querySelector(selectorGroup) {
    return this.querySelectorAll(selectorGroup)[0] || null;
  }

  addEventListener(type, listener, useCapture = false) {
    if (typeof listener !== 'function') return;
    const capture = Boolean(useCapture);
    if (!this.listeners.some((l) => l.type === type && l.listener === listener && l.capture === capture)) {
      this.listeners.push({ type, listener, capture });
    }
  }

  removeEventListener(type, listener, useCapture = false) {
    const capture = Boolean(useCapture);
    this.listeners = this.listeners.filter(
      (l) => !(l.type === type && l.listener === listener && l.capture === capture)
    );
  }

  dispatchEvent(event) {
    event.target = event.target || this;
    const pathNodes = [];
    let cur = this;
    while (cur) {
      pathNodes.push(cur);
      cur = cur.parentElement;
    }
    const ancestors = pathNodes.slice(1).reverse();

    for (const node of ancestors) {
      event.currentTarget = node;
      for (const entry of [...node.listeners]) {
        if (entry.type === event.type && entry.capture) {
          entry.listener.call(node, event);
        }
      }
    }

    event.currentTarget = this;
    for (const entry of [...this.listeners]) {
      if (entry.type === event.type) {
        entry.listener.call(this, event);
      }
    }

    if (event.bubbles !== false) {
      for (const node of pathNodes.slice(1)) {
        event.currentTarget = node;
        for (const entry of [...node.listeners]) {
          if (entry.type === event.type && !entry.capture) {
            entry.listener.call(node, event);
          }
        }
      }
    }
    return !event.defaultPrevented;
  }

  click() {
    if (this._disabled) return;
    const clickEvent = createEvent('click', { bubbles: true, cancelable: true });
    this.dispatchEvent(clickEvent);
    if (clickEvent.defaultPrevented) return;
    // Native summary activation toggles details after the click dispatch.
    if (this.tagName === 'SUMMARY' && this.parentElement?.tagName === 'DETAILS') {
      this.parentElement.open = !this.parentElement.open;
      this.parentElement.dispatchEvent(createEvent('toggle', { bubbles: false, cancelable: false }));
      return;
    }
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      this.checked = !this.checked;
      this.dispatchEvent(createEvent('change', { bubbles: true, cancelable: false }));
    } else if (this.tagName === 'BUTTON' && this.type === 'submit') {
      const form = this.closest('form');
      if (form) {
        form.dispatchEvent(createEvent('submit', { bubbles: true, cancelable: true }));
      }
    }
  }
}

function createEvent(type, { bubbles = true, cancelable = true } = {}) {
  return {
    type,
    bubbles,
    cancelable,
    defaultPrevented: false,
    target: null,
    currentTarget: null,
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    },
  };
}

function matchSimpleCompound(el, compound) {
  let rest = compound.trim();
  if (!rest) return false;
  if (rest === '*') return true;

  const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      const classes = el.className.split(/\s+/).filter(Boolean);
      if (!classes.includes(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('#')) {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith('[')) {
      const end = rest.indexOf(']');
      if (end < 0) return false;
      const inside = rest.slice(1, end).trim();
      const eq = inside.indexOf('=');
      if (eq < 0) {
        if (!el.hasAttribute(inside)) return false;
      } else {
        const attr = inside.slice(0, eq).trim().toLowerCase();
        const rawVal = inside.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (el.getAttribute(attr) !== rawVal) return false;
      }
      rest = rest.slice(end + 1);
    } else {
      return false;
    }
  }
  return true;
}

function tokenizeChain(selector) {
  const tokens = [];
  let buf = '';
  let depth = 0;
  for (const ch of selector.trim()) {
    if (ch === '[') depth += 1;
    if (ch === ']') depth -= 1;
    if (depth === 0 && /\s/.test(ch)) {
      if (buf) {
        tokens.push(buf);
        buf = '';
      }
    } else if (depth === 0 && ch === '>') {
      if (buf) {
        tokens.push(buf);
        buf = '';
      }
      tokens.push('>');
    } else {
      buf += ch;
    }
  }
  if (buf) tokens.push(buf);
  return tokens;
}

function matchSelectorChain(el, selector) {
  const parts = tokenizeChain(selector);
  if (!parts.length) return false;
  let idx = parts.length - 1;
  if (!matchSimpleCompound(el, parts[idx])) return false;
  let cur = el;
  idx -= 1;
  while (idx >= 0) {
    if (parts[idx] === '>') {
      idx -= 1;
      if (idx < 0 || !cur.parentElement || !matchSimpleCompound(cur.parentElement, parts[idx])) return false;
      cur = cur.parentElement;
      idx -= 1;
    } else {
      let anc = cur.parentElement;
      while (anc && !matchSimpleCompound(anc, parts[idx])) {
        anc = anc.parentElement;
      }
      if (!anc) return false;
      cur = anc;
      idx -= 1;
    }
  }
  return true;
}

function parseAttributes(attrChunk, el) {
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of attrChunk.matchAll(re)) {
    const name = m[1];
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    el.setAttribute(name, decodeHtml(val));
    if (name.toLowerCase().startsWith('data-')) {
      toCamelDatasetKey(name);
    }
  }
}

function parseFragment(html, ownerDocument) {
  const rootNodes = [];
  const stack = [];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*?)?)\s*\/?>|([^<]+)/g;
  for (const m of html.matchAll(tokenRe)) {
    if (m[1]) {
      const closeTag = m[1].toUpperCase();
      while (stack.length && stack[stack.length - 1].tagName !== closeTag) {
        stack.pop();
      }
      if (stack.length) stack.pop();
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const el = new SyntheticElement(tag, ownerDocument);
      if (m[3]) parseAttributes(m[3], el);
      if (stack.length) stack[stack.length - 1].appendChild(el);
      else rootNodes.push(el);
      if (!VOID_TAGS.has(tag) && !m[0].endsWith('/>')) {
        stack.push(el);
      }
    } else if (m[4] !== undefined) {
      const text = decodeHtml(m[4]);
      const node = new SyntheticText(text, ownerDocument);
      if (stack.length) stack[stack.length - 1].appendChild(node);
      else if (text.trim()) rootNodes.push(node);
    }
  }
  return rootNodes;
}

function createDomMount() {
  const doc = { activeElement: null };
  const root = new SyntheticElement('div', doc);
  doc.body = root;
  return { doc, root };
}

async function flushAsync(turns = 6) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function makeBaseState(overrides = {}) {
  return {
    supported: true,
    reviewAvailable: true,
    job: null,
    reason: '',
    accounts: [
      { ref: ACCT_A, label: 'Personal Codex', active: true },
      { ref: ACCT_B, label: 'Work Codex', active: false },
    ],
    workspaces: [WS_THEO, WS_HUB, '\\\\server\\share', 'C:\\', '/', 'C:\\Users\\hbdei\\..\\other'],
    ...overrides,
  };
}

function makeRunningJob(overrides = {}) {
  return {
    jobId: '2f1b4c8e-9a10-4b23-8c45-6789abcdef01',
    status: 'Running',
    paused: false,
    terminal: false,
    threadId: 'thread-owner-root-01',
    tasks: [
      {
        taskId: 'task-build-1',
        role: 'build',
        model: 'Build Sol High',
        status: 'running',
        summary: 'Updated fleet opt-in controls.',
        threadId: 'thread-worker-build-1',
      },
      {
        taskId: 'task-review-1',
        role: 'review',
        model: 'Astra',
        status: 'queued',
        summary: 'Waiting for worker diff.',
        threadId: '',
      },
    ],
    ...overrides,
  };
}

// --- Tests ---

test('validates mount arguments and exposes both CommonJS and browser global TheoAutoFleet', async () => {
  const { root } = createDomMount();
  assert.throws(() => TheoAutoFleet.mount(null, { deviceId: 'dev-1', request: async () => ({}), openThread() {} }), TypeError);
  assert.throws(() => TheoAutoFleet.mount(root, { deviceId: 'dev-1', openThread() {} }), TypeError);
  assert.throws(() => TheoAutoFleet.mount(root, { deviceId: 'dev-1', request: async () => ({}) }), TypeError);
  assert.throws(() => TheoAutoFleet.mount(root, { deviceId: 99, request: async () => ({}), openThread() {} }), TypeError);

  // Browser global VM integration without module/exports
  const sandbox = {};
  sandbox.globalThis = sandbox;
  sandbox.setInterval = setInterval;
  sandbox.clearInterval = clearInterval;
  vm.runInNewContext(fs.readFileSync(PANEL_JS_PATH, 'utf8'), sandbox, { filename: 'orchestration-panel.js' });
  vm.runInNewContext(fs.readFileSync(CONTROLS_JS_PATH, 'utf8'), sandbox, { filename: 'orchestration-controls.js' });
  vm.runInNewContext(fs.readFileSync(FLEET_JS_PATH, 'utf8'), sandbox, { filename: 'orchestration-fleet.js' });

  assert.equal(typeof sandbox.TheoAutoFleet?.mount, 'function');
  const vmMount = createDomMount();
  const calls = [];
  const handle = sandbox.TheoAutoFleet.mount(vmMount.root, {
    deviceId: 'host-alpha',
    request: async (cmd) => {
      calls.push(cmd);
      return makeBaseState();
    },
    openThread() {},
  });
  await flushAsync();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ action: 'state' }]);
  assert.ok(vmMount.root.querySelector('.theo-auto-fleet'));
  handle.dispose();
  assert.equal(vmMount.root.firstElementChild, null);
});

test('review requires explicit host support even on an older connected device', async () => {
  for (const reviewAvailable of [false, undefined, 'true']) {
    const {root} = createDomMount();
    const handle = TheoAutoFleet.mount(root, {
      deviceId: 'pc-studio', request: async () => makeBaseState({reviewAvailable}), openThread() {}
    });
    await flushAsync();
    assert.equal(root.querySelector('input[name="review"]').disabled, true);
    assert.match(root.textContent, /review unavailable until this host verifies isolation/i);
    handle.dispose();
  }
});

test('a poll cannot silently drop requested review when the host loses isolation', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const {root} = createDomMount();
  const actions = [];
  let reviewAvailable = true;
  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio', request: async cmd => {
      actions.push(cmd.action);
      return makeBaseState({reviewAvailable});
    }, openThread() {}
  });
  await flushAsync();
  const review = root.querySelector('input[name="review"]');
  review.checked = true;
  root.querySelector('textarea[name="prompt"]').value = 'Synthetic task';
  root.querySelector('select[name="cwd"]').value = WS_HUB;
  root.querySelector('select[name="accountRef"]').value = ACCT_A;
  reviewAvailable = false;
  t.mock.timers.tick(8000);
  await flushAsync();
  assert.equal(review.checked, true);
  assert.equal(review.disabled, false);
  root.querySelector('button[type="submit"]').click();
  await flushAsync();
  assert.deepEqual(actions, ['state','state']);
  assert.match(root.textContent, /Clear the checkbox/);
  handle.dispose();
});

test('renders model names, unchecked optional checks, task-first prompt, and required disclosures', async () => {
  const { root } = createDomMount();
  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async () => makeBaseState(),
    openThread() {},
  });
  await flushAsync();

  const text = root.textContent;
  assert.match(text, /What should the worker deliver/i);
  assert.match(text, /Build Sol High/);
  assert.match(text, /Design Astra High/);
  assert.match(text, /Codex review/i);
  assert.match(text, /Astra for Build, Sol for Design/);
  assert.match(text, /Checks static screenshots of index\.html or a local page\. Scripts do not run/);
  assert.match(text, /Folder permission/i);
  assert.match(text, /Filtered source excerpts/i);
  assert.match(text, /No automatic correction/i);
  assert.match(text, /Stale account limits/i);

  const roleSelect = root.querySelector('select[name="role"]');
  const reviewCheckbox = root.querySelector('input[name="review"]');
  const visualCheckbox = root.querySelector('input[name="visual"]');
  const cwdSelect = root.querySelector('select[name="cwd"]');
  const accountSelect = root.querySelector('select[name="accountRef"]');

  assert.equal(roleSelect.value, 'build');
  assert.equal(reviewCheckbox.checked, false, 'Codex review must default to unchecked');
  assert.equal(visualCheckbox.checked, false, 'Terra visual capture must default to unchecked');
  assert.equal(cwdSelect.value, '', 'Workspace must not auto-select a default');
  assert.deepEqual(
    cwdSelect.querySelectorAll('option').map((o) => o.value),
    ['', WS_THEO, WS_HUB],
    'Must filter out UNC, root, and traversal workspace paths'
  );
  assert.equal(accountSelect.value, '', 'Account must not auto-select active account');

  handle.dispose();
});

test('requires explicit workspace and explicit account selection with zero fallback on start', async () => {
  const { root } = createDomMount();
  const sent = [];
  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async (cmd) => {
      sent.push(cmd);
      return makeBaseState({ reason: 'Previous run completed.' });
    },
    openThread() {},
  });
  await flushAsync();
  assert.equal(sent.length, 1);

  const promptInput = root.querySelector('textarea[name="prompt"]');
  const cwdSelect = root.querySelector('select[name="cwd"]');
  const accountSelect = root.querySelector('select[name="accountRef"]');
  const submitBtn = root.querySelector('button[type="submit"]');
  const messageEl = root.querySelector('.orchestration-controls__message');

  // 1. Prompt entered, neither workspace nor account selected
  promptInput.value = 'Refactor fleet view';
  submitBtn.click();
  await flushAsync();
  assert.equal(sent.length, 1, 'Must not send start without workspace');
  assert.match(messageEl.textContent, /workspace/i);

  // 2. Workspace selected, active account exists in list, but user did NOT select an account -> no fallback!
  cwdSelect.value = WS_THEO;
  submitBtn.click();
  await flushAsync();
  assert.equal(sent.length, 1, 'Must not fall back to active account');
  assert.match(messageEl.textContent, /Codex account/i);

  // 3. Invalid non-loopback previewUrl rejected before request
  accountSelect.value = ACCT_B;
  const previewInput = root.querySelector('input[name="previewUrl"]');
  root.querySelector('input[name="visual"]').checked = true;
  previewInput.value = 'https://example.com/index.html';
  submitBtn.click();
  await flushAsync();
  assert.equal(sent.length, 1, 'Must reject external preview URL');
  assert.match(messageEl.textContent, /loopback HTTP URL/i);

  // 4. Valid explicit workspace + explicit non-active account + valid loopback URL pathname
  previewInput.value = 'http://127.0.0.1:4173/planner/index.html';
  root.querySelector('select[name="role"]').value = 'design';
  root.querySelector('input[name="review"]').checked = true;
  root.querySelector('input[name="visual"]').checked = true;

  submitBtn.click();
  await flushAsync();

  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], {
    action: 'start',
    accountRef: ACCT_B,
    role: 'design',
    prompt: 'Refactor fleet view',
    cwd: WS_THEO,
    review: true,
    visual: true,
    previewUrl: 'http://127.0.0.1:4173/planner/index.html',
  });

  handle.dispose();
});

test('renewal is a host option and submits only its opaque account reference', async (t) => {
  const { root } = createDomMount();
  const sent = [];
  const renewal = 'c'.repeat(64);
  const accounts = [
    { ref: ACCT_A, label: 'Codex · Most available quota' },
    { ref: ACCT_B, label: 'Work Codex' },
    { ref: renewal, label: 'Codex · Use quota before reset' }
  ];
  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    draft: { cwd: WS_THEO },
    request: async cmd => {
      sent.push(cmd);
      return makeBaseState({ accounts, defaults: { accountRef: ACCT_A } });
    },
    openThread() {}
  });
  t.after(() => handle.dispose());
  await flushAsync();
  const select = root.querySelector('select[name="accountRef"]');
  const meta = root.querySelector('[data-fleet-account-meta]');
  assert.equal(select.value, ACCT_A);
  assert.match(meta.textContent, /Use quota before reset/);
  select.value = renewal;
  select.dispatchEvent(createEvent('change', { bubbles: true }));
  assert.match(meta.textContent, /Weekly balances/);
  root.querySelector('textarea[name="prompt"]').value = 'Check the workspace';
  root.querySelector('button[type="submit"]').click();
  await flushAsync();
  assert.equal(sent[1].action, 'start');
  assert.equal(sent[1].accountRef, renewal);
  assert.equal('quotaPolicy' in sent[1], false);
});

test('passes core command without accountRef on pause, resume, and stop', async () => {
  const { root } = createDomMount();
  const sent = [];
  let jobState = makeRunningJob();

  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async (cmd) => {
      sent.push(cmd);
      if (cmd.action === 'pause') jobState = { ...jobState, paused: true, status: 'Paused' };
      else if (cmd.action === 'resume') jobState = { ...jobState, paused: false, status: 'Running' };
      else if (cmd.action === 'stop') jobState = { ...jobState, paused: false, terminal: true, status: 'Stopped' };
      return makeBaseState({ job: jobState });
    },
    openThread() {},
  });
  await flushAsync();

  const pauseBtn = root.querySelector('button[data-action="pause"]');
  pauseBtn.click();
  await flushAsync();
  assert.deepEqual(sent[1], { action: 'pause', jobId: jobState.jobId });
  assert.equal('accountRef' in sent[1], false);

  const resumeBtn = root.querySelector('button[data-resume]');
  assert.equal(resumeBtn.hidden, false);
  resumeBtn.click();
  await flushAsync();
  assert.deepEqual(sent[2], { action: 'resume', jobId: jobState.jobId });
  assert.equal('accountRef' in sent[2], false);

  const stopBtn = root.querySelector('button[data-action="stop"]');
  stopBtn.click();
  await flushAsync();
  assert.deepEqual(sent[3], { action: 'stop', jobId: jobState.jobId });
  assert.equal('accountRef' in sent[3], false);

  handle.dispose();
});

test('polls every 8s while mounted, locks concurrent actions, ignores stale polls, and cleans up on dispose', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { root } = createDomMount();
  const sent = [];
  let pendingStartResolve = null;
  let pendingPollResolve = null;
  let stateCallCount = 0;

  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: (cmd) => {
      sent.push(cmd);
      if (cmd.action === 'state') {
        stateCallCount += 1;
        if (stateCallCount === 3) {
          return new Promise((resolve) => {
            pendingPollResolve = resolve;
          });
        }
        return Promise.resolve(makeBaseState());
      }
      if (cmd.action === 'start') {
        return new Promise((resolve) => {
          pendingStartResolve = resolve;
        });
      }
      return Promise.resolve(makeBaseState());
    },
    openThread() {},
  });
  await flushAsync();
  assert.equal(sent.length, 1);

  // Advance 8s -> triggers second state poll
  t.mock.timers.tick(8000);
  await flushAsync();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], { action: 'state' });

  // Advance another 8s -> triggers third state poll which stays in-flight
  t.mock.timers.tick(8000);
  assert.equal(sent.length, 3);

  // User starts a job while poll #3 is still in flight
  root.querySelector('textarea[name="prompt"]').value = 'Ship controls';
  root.querySelector('select[name="cwd"]').value = WS_HUB;
  root.querySelector('select[name="accountRef"]').value = ACCT_A;
  const submitBtn = root.querySelector('button[type="submit"]');
  submitBtn.click();
  assert.equal(sent.length, 4);
  assert.equal(sent[3].action, 'start');
  assert.equal(submitBtn.disabled, true, 'Submit button must lock while start is awaited');

  // Second click and 8s timer while start is pending must be ignored
  submitBtn.click();
  t.mock.timers.tick(8000);
  assert.equal(sent.length, 4, 'Must block duplicate commands and polls during pending action');

  // Resolve start with active job first, then resolve stale poll #3 with job: null
  const activeJob = makeRunningJob();
  pendingStartResolve(makeBaseState({ job: activeJob }));
  await flushAsync();
  pendingPollResolve(makeBaseState({ job: null }));
  await flushAsync();

  assert.equal(root.querySelector('form').hidden, true, 'Stale poll must not overwrite newly started job');
  assert.ok(root.querySelector('.orchestration-panel'));

  // Dispose stops future 8s polls
  const countBeforeDispose = sent.length;
  handle.dispose();
  handle.dispose(); // idempotent
  t.mock.timers.tick(24000);
  await flushAsync();
  assert.equal(sent.length, countBeforeDispose, 'Disposed instance must not poll');
});

test('retains inputs, expanded details state, and focus across 8s polls and job actions', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { doc, root } = createDomMount();
  let currentJob = makeRunningJob({ terminal: true, status: 'Completed' });
  let currentAccounts = [
    { ref: ACCT_A, label: 'Personal Codex', active: true },
    { ref: ACCT_B, label: 'Work Codex', active: false },
  ];

  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async (cmd) => {
      if (cmd.action === 'pause') {
        currentJob = { ...currentJob, paused: true, status: 'Paused' };
      }
      return makeBaseState({ job: currentJob, accounts: currentAccounts });
    },
    openThread() {},
  });
  await flushAsync();

  // Fill form inputs while terminal job panel is also visible below form
  const promptEl = root.querySelector('textarea[name="prompt"]');
  const cwdEl = root.querySelector('select[name="cwd"]');
  const acctEl = root.querySelector('select[name="accountRef"]');
  const roleEl = root.querySelector('select[name="role"]');
  const reviewEl = root.querySelector('input[name="review"]');
  const visualEl = root.querySelector('input[name="visual"]');
  const previewEl = root.querySelector('input[name="previewUrl"]');

  promptEl.value = 'Keep my draft across polls';
  promptEl.focus();
  promptEl.setSelectionRange(5, 13);
  cwdEl.value = WS_HUB;
  acctEl.value = ACCT_B;
  roleEl.value = 'design';
  reviewEl.checked = true;
  visualEl.checked = true;
  previewEl.value = 'http://localhost:3000/subpath';

  // Expand Task details in panel
  const summary = root.querySelector('.orchestration-panel summary');
  summary.click();
  await flushAsync();
  assert.equal(root.querySelector('.orchestration-panel details').open, true);

  // Poll arrives with updated account active marker & updated task summary
  currentAccounts = [
    { ref: ACCT_A, label: 'Personal Codex', active: false },
    { ref: ACCT_B, label: 'Work Codex', active: true },
  ];
  currentJob = {
    ...currentJob,
    tasks: currentJob.tasks.map((task, idx) => (idx === 0 ? { ...task, summary: 'Updated summary after poll' } : task)),
  };
  t.mock.timers.tick(8000);
  await flushAsync();

  assert.equal(promptEl.value, 'Keep my draft across polls');
  assert.equal(cwdEl.value, WS_HUB);
  assert.equal(acctEl.value, ACCT_B);
  assert.equal(roleEl.value, 'design');
  assert.equal(reviewEl.checked, true);
  assert.equal(visualEl.checked, true);
  assert.equal(previewEl.value, 'http://localhost:3000/subpath');
  assert.equal(doc.activeElement, promptEl, 'Prompt focus retained across poll');
  assert.equal(root.querySelector('.orchestration-panel details').open, true, 'Expanded details retained across poll');

  // Switch to active running job, focus an action button inside re-rendered panel, and poll again
  currentJob = { ...currentJob, terminal: false, status: 'Running' };
  t.mock.timers.tick(8000);
  await flushAsync();

  const inspectBtnBefore = root.querySelector('button[data-action="inspect"][data-task-id="task-build-1"]');
  inspectBtnBefore.focus();
  assert.equal(doc.activeElement, inspectBtnBefore);

  currentJob = {
    ...currentJob,
    tasks: currentJob.tasks.map((task, idx) => (idx === 0 ? { ...task, summary: 'Second poll summary' } : task)),
  };
  t.mock.timers.tick(8000);
  await flushAsync();

  const inspectBtnAfter = root.querySelector('button[data-action="inspect"][data-task-id="task-build-1"]');
  assert.equal(doc.activeElement, inspectBtnAfter, 'Focus restored to replacement task button after panel re-render');
  assert.equal(root.querySelector('.orchestration-panel details').open, true);

  // Also verify pause action keeps details expanded after orchestration-controls finally render
  root.querySelector('button[data-action="pause"]').click();
  await flushAsync();
  assert.equal(root.querySelector('.orchestration-panel details').open, true, 'Expanded details retained after pause');

  // If selected account disappears on a later poll, selection clears rather than falling back to ACCT_A
  currentJob = null;
  currentAccounts = [{ ref: ACCT_A, label: 'Personal Codex', active: true }];
  t.mock.timers.tick(8000);
  await flushAsync();
  assert.equal(acctEl.value, '', 'Removed account must clear selection with no fallback');

  handle.dispose();
});

test('handles unsupported hosts and device offline errors safely and recovers when back online', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { root } = createDomMount();
  let mode = 'unsupported';

  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-remote',
    request: async () => {
      if (mode === 'unsupported') {
        return { supported: false, job: null, reason: 'Update THEO Hub on pc-remote to enable Auto.', accounts: [], workspaces: [] };
      }
      if (mode === 'offline') {
        throw new Error('pc-remote is offline.');
      }
      return makeBaseState();
    },
    openThread() {},
  });
  await flushAsync();

  const controlsSection = root.querySelector('.orchestration-controls');
  const statusBanner = root.querySelector('.theo-auto-fleet__status');
  assert.equal(controlsSection.hidden, true);
  assert.equal(statusBanner.hidden, false);
  assert.match(statusBanner.textContent, /Update THEO Hub on pc-remote/);

  // Device becomes supported on next poll
  mode = 'online';
  t.mock.timers.tick(8000);
  await flushAsync();
  assert.equal(controlsSection.hidden, false);
  assert.equal(statusBanner.hidden, true);

  // User starts typing draft, then device drops offline on next poll
  const promptEl = root.querySelector('textarea[name="prompt"]');
  promptEl.value = 'Draft preserved during offline blip';
  mode = 'offline';
  t.mock.timers.tick(8000);
  await flushAsync();

  assert.equal(statusBanner.hidden, false);
  assert.match(statusBanner.textContent, /pc-remote is offline/);
  assert.equal(root.querySelector('input[name="review"]').disabled, true);
  assert.match(root.querySelector('[data-fleet-review-badge]').textContent, /Offline/);
  assert.equal(root.querySelector('[data-role-pair="build"]').hidden, true);
  assert.equal(root.querySelector('button[type="submit"]').disabled, true, 'Actions locked while device offline');
  assert.equal(promptEl.value, 'Draft preserved during offline blip');

  // Device comes back online
  mode = 'online';
  t.mock.timers.tick(8000);
  await flushAsync();
  assert.equal(statusBanner.hidden, true);
  assert.equal(root.querySelector('button[type="submit"]').disabled, false);
  assert.equal(promptEl.value, 'Draft preserved during offline blip');

  handle.dispose();
});

test('Inspect displays task summary and threadId; Steer calls openThread(job.threadId)', async () => {
  const { root } = createDomMount();
  const opened = [];
  const job = makeRunningJob();

  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async () => makeBaseState({ job }),
    openThread: (threadId) => {
      opened.push(threadId);
    },
  });
  await flushAsync();

  const inspectCard = root.querySelector('.theo-auto-fleet__inspect');
  assert.equal(inspectCard.hidden, true);
  assert.equal(root.textContent.includes('thread-worker-build-1'), false);

  // Inspect task 1 (has own task.threadId)
  root.querySelector('button[data-action="inspect"][data-task-id="task-build-1"]').click();
  assert.equal(inspectCard.hidden, false);
  assert.equal(root.querySelector('[data-fleet-inspect-thread]').textContent, 'thread-worker-build-1');
  assert.equal(root.querySelector('[data-fleet-inspect-summary]').textContent, 'Updated fleet opt-in controls.');

  // Inspect task 2 (empty task.threadId -> falls back to job.threadId)
  root.querySelector('button[data-action="inspect"][data-task-id="task-review-1"]').click();
  assert.equal(root.querySelector('[data-fleet-inspect-thread]').textContent, 'thread-owner-root-01');
  assert.equal(root.querySelector('[data-fleet-inspect-summary]').textContent, 'Waiting for worker diff.');

  // Close inspect card
  root.querySelector('[data-fleet-close-inspect]').click();
  assert.equal(inspectCard.hidden, true);

  // Steer calls openThread(job.threadId) synchronously
  root.querySelector('button[data-action="steer"][data-task-id="task-build-1"]').click();
  assert.deepEqual(opened, ['thread-owner-root-01']);

  handle.dispose();
});

test('handles remounting, in-flight disposal, command rejections, missing threadId, and malformed job payloads', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { root } = createDomMount();
  let callsA = 0;
  let callsB = 0;

  const first = TheoAutoFleet.mount(root, {
    deviceId: 'pc-a',
    request: async () => {
      callsA += 1;
      return makeBaseState();
    },
    openThread() {},
  });
  await flushAsync();
  assert.equal(callsA, 1);

  // Remount on same element automatically disposes first timer
  const second = TheoAutoFleet.mount(root, {
    deviceId: 'pc-b',
    request: async (cmd) => {
      callsB += 1;
      if (cmd.action === 'start') {
        throw new Error('Codex account hit usage limit.');
      }
      return makeBaseState({ reason: 'Previous run note.' });
    },
    openThread() {},
  });
  await flushAsync();
  first.dispose(); // stale dispose must not tear down second mount
  assert.ok(root.querySelector('.theo-auto-fleet'));

  t.mock.timers.tick(8000);
  await flushAsync();
  assert.equal(callsA, 1, 'Remounted first instance must not keep polling');
  assert.equal(callsB, 2);

  // Command rejection surfaces error even when state.reason was non-empty and retains inputs
  const promptEl = root.querySelector('textarea[name="prompt"]');
  promptEl.value = 'Keep my prompt on error';
  root.querySelector('select[name="cwd"]').value = WS_THEO;
  root.querySelector('select[name="accountRef"]').value = ACCT_A;
  root.querySelector('button[type="submit"]').click();
  await flushAsync(8);

  assert.match(root.querySelector('.orchestration-controls__message').textContent, /Codex account hit usage limit/);
  assert.equal(promptEl.value, 'Keep my prompt on error');
  second.dispose();

  // Malformed job state and missing job.threadId on steer do not crash
  const opened = [];
  let returnMalformed = true;
  const third = TheoAutoFleet.mount(root, {
    deviceId: 'pc-c',
    request: async () => {
      if (returnMalformed) {
        return { supported: true, job: { jobId: '', status: '', tasks: null }, accounts: [], workspaces: [] };
      }
      return makeBaseState({ job: makeRunningJob({ threadId: '' }) });
    },
    openThread: (id) => opened.push(id),
  });
  await flushAsync();
  assert.equal(root.querySelector('.theo-auto-fleet__status').hidden, false);
  assert.match(root.querySelector('.theo-auto-fleet__status').textContent, /malformed job state/i);

  returnMalformed = false;
  t.mock.timers.tick(8000);
  await flushAsync();
  root.querySelector('button[data-action="steer"][data-task-id="task-build-1"]').click();
  assert.deepEqual(opened, [], 'Must not call openThread when job.threadId is empty');
  assert.match(root.querySelector('.orchestration-controls__message').textContent, /thread is not ready/i);

  // Disposing while a poll is in-flight ignores late resolution safely
  let resolveLate;
  const fourth = TheoAutoFleet.mount(root, {
    deviceId: 'pc-d',
    request: () => new Promise((res) => { resolveLate = res; }),
    openThread() {},
  });
  fourth.dispose();
  resolveLate(makeBaseState());
  await flushAsync();
  assert.equal(root.firstElementChild, null);
});

test('enforces scoped .theo-auto-fleet CSS, THEO design tokens, and zero inline event attributes', () => {
  const jsSrc = fs.readFileSync(FLEET_JS_PATH, 'utf8');
  const cssSrc = fs.readFileSync(FLEET_CSS_PATH, 'utf8');

  assert.equal(/\bon[a-z]+\s*=/i.test(jsSrc), false, 'Must not contain inline event handlers');
  assert.equal(/\bstyle\s*=/i.test(jsSrc), false, 'Must not contain inline style attributes');
  assert.equal(/[—→]/.test(jsSrc), false, 'Must not contain em-dashes or arrows');
  assert.equal(/[—→]/.test(cssSrc), false, 'CSS must not contain em-dashes or arrows');

  // Strip comments and extract all CSS style rules (including inside @media blocks)
  const stripped = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');
  function extractStyleRules(source) {
    const out = [];
    let i = 0;
    while (i < source.length) {
      while (i < source.length && /\s/.test(source[i])) i += 1;
      if (i >= source.length) break;
      const openBrace = source.indexOf('{', i);
      if (openBrace < 0) break;
      const prelude = source.slice(i, openBrace).trim();
      let depth = 1;
      let j = openBrace + 1;
      while (j < source.length && depth > 0) {
        if (source[j] === '{') depth += 1;
        else if (source[j] === '}') depth -= 1;
        j += 1;
      }
      const inner = source.slice(openBrace + 1, j - 1);
      if (prelude.startsWith('@media')) {
        out.push(...extractStyleRules(inner));
      } else {
        out.push([prelude, inner]);
      }
      i = j;
    }
    return out;
  }
  function splitTopLevelSelectors(rawSel) {
    const list = [];
    let buf = '';
    let paren = 0;
    let bracket = 0;
    for (const ch of rawSel) {
      if (ch === '(') paren += 1;
      else if (ch === ')') paren -= 1;
      else if (ch === '[') bracket += 1;
      else if (ch === ']') bracket -= 1;
      if (ch === ',' && paren === 0 && bracket === 0) {
        if (buf.trim()) list.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) list.push(buf.trim());
    return list;
  }

  const ruleMatches = extractStyleRules(stripped);
  assert.ok(ruleMatches.length >= 20, 'Expected substantive scoped CSS rules');

  const allowedFs = /^var\(--fs-(2xs|xs|sm|md|lg|xl|2xl)\)$/;
  const allowedRadius = /^var\(--r-(sm|md|lg|pill)\)$/;
  const rawColour = /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(/;

  for (const [rawSel, body] of ruleMatches) {
    const selectors = splitTopLevelSelectors(rawSel);
    for (const sel of selectors) {
      assert.ok(
        sel.startsWith('.theo-auto-fleet'),
        `CSS selector "${sel}" must be scoped to .theo-auto-fleet`
      );
    }
    for (const decl of body.split(';').map((d) => d.trim()).filter(Boolean)) {
      const colon = decl.indexOf(':');
      assert.ok(colon > 0, `Invalid CSS declaration: ${decl}`);
      const prop = decl.slice(0, colon).trim().toLowerCase();
      const val = decl.slice(colon + 1).trim().replace(/\s*!important$/, '');
      assert.equal(rawColour.test(val), false, `Raw colour forbidden in "${prop}: ${val}"`);
      if (prop === 'font-size') {
        assert.ok(allowedFs.test(val), `font-size must use --fs-* token, got "${val}"`);
      }
      if (prop === 'border-radius') {
        assert.ok(allowedRadius.test(val), `border-radius must use --r-* token, got "${val}"`);
      }
      if (prop === 'font-family') {
        assert.ok(val === 'var(--font-ui)' || val === 'var(--font-mono)', `font-family must use --font-ui or --font-mono, got "${val}"`);
      }
    }
  }
});

test('interactive role cards sync two-way with role select, update reviewer pairing context, and dispatch selected role', async () => {
  const { root } = createDomMount();
  const sent = [];
  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async (cmd) => {
      sent.push(cmd);
      return makeBaseState({ reviewAvailable: true });
    },
    openThread() {},
  });
  await flushAsync();

  const roleSelect = root.querySelector('select[name="role"]');
  const buildCard = root.querySelector('[data-role-card="build"]');
  const designCard = root.querySelector('[data-role-card="design"]');
  const buildRadio = root.querySelector('input[data-role-radio="build"]');
  const designRadio = root.querySelector('input[data-role-radio="design"]');
  const roleHint = root.querySelector('[data-fleet-role-hint]');
  const reviewNote = root.querySelector('[data-fleet-review-note]');

  assert.equal(roleSelect.value, 'build');
  assert.equal(buildRadio.checked, true);
  assert.equal(designRadio.checked, false);
  assert.equal(buildCard.dataset.selected, 'true');
  assert.equal(designCard.dataset.selected, 'false');
  assert.match(reviewNote.textContent, /Astra/);

  // Click Design card -> updates roleSelect, radio state, selected attribute, and Sol reviewer pairing
  designCard.click();
  assert.equal(roleSelect.value, 'design');
  assert.equal(designRadio.checked, true);
  assert.equal(buildRadio.checked, false);
  assert.equal(designCard.dataset.selected, 'true');
  assert.equal(buildCard.dataset.selected, 'false');
  assert.match(roleHint.textContent, /Astra High/);
  assert.match(reviewNote.textContent, /Sol/);

  // Simulate keyboard arrow radio change back to Build
  buildRadio.checked = true;
  designRadio.checked = false;
  buildRadio.dispatchEvent(createEvent('change', { bubbles: true, cancelable: false }));
  assert.equal(roleSelect.value, 'build');
  assert.equal(buildCard.dataset.selected, 'true');
  assert.match(reviewNote.textContent, /Astra/);

  // Switch back to Design via card click and start job
  designCard.click();
  root.querySelector('select[name="cwd"]').value = WS_THEO;
  root.querySelector('select[name="accountRef"]').value = ACCT_A;
  root.querySelector('textarea[name="prompt"]').value = 'Polish responsive setup cards';
  root.querySelector('button[type="submit"]').click();
  await flushAsync();

  assert.equal(sent.length, 2);
  assert.equal(sent[1].action, 'start');
  assert.equal(sent[1].role, 'design');

  handle.dispose();
});

test('contextual previewUrl follows Terra visual toggle and retains drafts and surfaces live loopback hints', async () => {
  const { root } = createDomMount();
  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async () => makeBaseState(),
    openThread() {},
  });
  await flushAsync();

  const visualCheckbox = root.querySelector('input[name="visual"]');
  const previewWrap = root.querySelector('[data-fleet-preview-wrap]');
  const previewInput = root.querySelector('input[name="previewUrl"]');
  const previewBadge = root.querySelector('[data-fleet-preview-badge]');
  const previewHint = root.querySelector('[data-fleet-preview-hint]');
  const readiness = root.querySelector('[data-fleet-readiness]');

  assert.equal(visualCheckbox.checked, false);
  assert.equal(previewWrap.hidden, true, 'Preview URL field stays collapsed until visual capture is enabled');

  // Checking Terra visual capture reveals contextual previewUrl field
  visualCheckbox.click();
  assert.equal(visualCheckbox.checked, true);
  assert.equal(previewWrap.hidden, false);
  assert.match(previewBadge.textContent, /index\.html/);

  // Typing non-loopback URL warns immediately
  previewInput.value = 'https://example.com/preview';
  previewInput.dispatchEvent(createEvent('input', { bubbles: true, cancelable: false }));
  assert.equal(previewBadge.dataset.pillTone, 'warn');
  assert.match(previewHint.textContent, /loopback HTTP URL/i);
  assert.match(readiness.textContent, /loopback HTTP preview URL/i);

  // Unused drafts stay local and cannot block a job without a visual check.
  visualCheckbox.click();
  assert.equal(visualCheckbox.checked, false);
  assert.equal(previewWrap.hidden, true);
  assert.doesNotMatch(readiness.textContent, /loopback/i);
  visualCheckbox.click();
  assert.equal(previewWrap.hidden, false);
  assert.equal(previewInput.value, 'https://example.com/preview');
  assert.match(readiness.textContent, /loopback HTTP preview URL/i);
  previewInput.value = 'http://127.0.0.1:4173/app/index.html';
  previewInput.dispatchEvent(createEvent('input', { bubbles: true, cancelable: false }));
  assert.equal(previewBadge.dataset.pillTone, 'ready');
  assert.match(previewHint.textContent, /127\.0\.0\.1:4173\/app\/index\.html/);

  // Clearing URL and unchecking visual collapses contextual field again
  previewInput.value = '';
  previewInput.dispatchEvent(createEvent('input', { bubbles: true, cancelable: false }));
  visualCheckbox.click();
  assert.equal(previewWrap.hidden, true);

  handle.dispose();
});

test('explains available, locked, and conflict states honestly without inventing quota and recovers when clearing stale review', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { root } = createDomMount();
  const sent = [];
  let hostState = makeBaseState({
    reviewAvailable: false,
    workspaces: [],
    accounts: [],
  });

  const handle = TheoAutoFleet.mount(root, {
    deviceId: 'pc-studio',
    request: async (cmd) => {
      sent.push(cmd);
      return hostState;
    },
    openThread() {},
  });
  await flushAsync();

  const cwdSelect = root.querySelector('select[name="cwd"]');
  const accountSelect = root.querySelector('select[name="accountRef"]');
  const promptInput = root.querySelector('textarea[name="prompt"]');
  const reviewCheckbox = root.querySelector('input[name="review"]');
  const reviewCard = root.querySelector('[data-fleet-review-card]');
  const reviewBadge = root.querySelector('[data-fleet-review-badge]');
  const cwdBadge = root.querySelector('[data-fleet-cwd-badge]');
  const accountBadge = root.querySelector('[data-fleet-account-badge]');
  const readiness = root.querySelector('[data-fleet-readiness]');
  const disclosuresDetails = root.querySelector('.theo-auto-fleet__disclosures-details');
  const disclosuresSummary = root.querySelector('.theo-auto-fleet__disclosures-summary');

  assert.equal(cwdBadge.dataset.pillTone, 'locked');
  assert.equal(accountBadge.dataset.pillTone, 'locked');
  assert.equal(reviewCard.dataset.lockState, 'locked');
  assert.match(reviewBadge.textContent, /Unavailable/i);
  assert.match(readiness.textContent, /local git workspace and a signed-in Codex account/);
  assert.doesNotMatch(root.textContent, /\d+%\s*(remaining|left|used)|credits left|messages remaining/i);

  // Expand disclosures and verify open state persists across polls
  assert.equal(disclosuresDetails.open, false);
  disclosuresSummary.click();
  await flushAsync();
  assert.equal(disclosuresDetails.open, true);

  // Host reports workspaces, accounts, and isolated review support
  hostState = makeBaseState({ reviewAvailable: true });
  t.mock.timers.tick(8000);
  await flushAsync();

  assert.equal(disclosuresDetails.open, true, 'Disclosures open state must persist across polls');
  assert.match(cwdSelect.querySelectorAll('option')[1].textContent, /^theo · /);
  assert.equal(reviewCard.dataset.lockState, 'available');
  assert.match(reviewBadge.textContent, /Available/i);
  assert.match(root.querySelector('[data-fleet-account-meta]').textContent, /Personal Codex/);

  // Complete setup with review enabled
  cwdSelect.value = WS_THEO;
  cwdSelect.dispatchEvent(createEvent('change', { bubbles: true, cancelable: false }));
  accountSelect.value = ACCT_B;
  accountSelect.dispatchEvent(createEvent('change', { bubbles: true, cancelable: false }));
  promptInput.value = 'Verify readiness and lock recovery';
  promptInput.dispatchEvent(createEvent('input', { bubbles: true, cancelable: false }));
  reviewCheckbox.click();

  assert.equal(reviewCard.dataset.lockState, 'enabled');
  assert.equal(readiness.dataset.readyState, 'ready');
  assert.match(readiness.textContent, /Ready: Build Sol High in theo \(Work Codex\) · \+ Astra review\./);

  // Host loses reviewer isolation on poll -> conflict state explained, user clears check to recover
  hostState = makeBaseState({ reviewAvailable: false });
  t.mock.timers.tick(8000);
  await flushAsync();

  assert.equal(reviewCheckbox.checked, true);
  assert.equal(reviewCheckbox.disabled, false);
  assert.equal(reviewCard.dataset.lockState, 'conflict');
  assert.match(reviewBadge.textContent, /Blocked/i);
  assert.equal(readiness.dataset.readyState, 'blocked');

  reviewCheckbox.click();
  assert.equal(reviewCheckbox.checked, false);
  assert.equal(reviewCheckbox.disabled, true);
  assert.equal(reviewCard.dataset.lockState, 'locked');
  assert.equal(readiness.dataset.readyState, 'ready');

  root.querySelector('button[type="submit"]').click();
  await flushAsync();
  const startCalls = sent.filter((c) => c.action === 'start');
  assert.equal(startCalls.length, 1);
  assert.equal(startCalls[0].review, false);
  assert.equal(startCalls[0].accountRef, ACCT_B);
  assert.equal(startCalls[0].cwd, WS_THEO);

  handle.dispose();
});
