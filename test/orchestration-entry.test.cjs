'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const css = read('css/theo.css');
const app = read('js/app.js');
const chat = read('js/chat.js');

function sourceBlock(source, start, end) {
  const startIndex = source.indexOf(start);
  assert.notEqual(startIndex, -1, start);
  const endIndex = source.indexOf(end, startIndex);
  assert.notEqual(endIndex, -1, end);
  return source.slice(startIndex, endIndex + end.length);
}

function functionSource(source, name) {
  return sourceBlock(source, `  function ${name}(`, '\n  }');
}

function makeFixture({ width, startHistory = [{ theoTab: 'chat', overlay: '' }], locked = false, draftSession = false }) {
  const elements = new Map();
  const panes = [];
  const dock = [];
  const sidebar = [];
  const windowListeners = new Map();
  const document = { activeElement: null };
  const calls = [];
  const stored = new Map();
  const attachments = [{ name: 'note.txt', type: 'text/plain' }];
  const prefs = {
    activeTab: 'chat',
    selectedThreadId: draftSession ? '__new__' : 'session-a',
    composerMode: draftSession ? 'new-codex' : 'reply',
    inspectorOpen: width <= 1024,
    splitWatchOpen: width <= 900,
    claudeMode: 'manual',
    composerDeviceId: 'chat-device'
  };
  const draftKey = 'chat-draft:' + prefs.selectedThreadId;
  const draftText = 'A draft with @file';
  const makeElement = (id, dataset = {}) => {
    const classes = new Set();
    const listeners = new Map();
    const element = {
      dataset,
      hidden: false,
      open: false,
      classList: {
        contains: (name) => classes.has(name),
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }
      },
      addEventListener(name, fn) { listeners.set(name, fn); },
      dispatch(name, event) { listeners.get(name)?.(event); },
      click() { listeners.get('click')(); },
      focus() { document.activeElement = this; },
      blur() { if (document.activeElement === this) document.activeElement = null; },
      removeAttribute(name) { if (name === 'open') this.open = false; },
      scrollIntoView() { calls.push('scrolled to ' + id); }
    };
    elements.set(id, element);
    return element;
  };
  for (const tab of ['chat', 'analytics']) {
    panes.push(makeElement('view-' + tab, { view: tab }));
    dock.push(makeElement('dock-' + tab, { tab }));
    sidebar.push(makeElement('sidebar-' + tab, { sidebarNav: tab }));
  }
  document.documentElement = makeElement('html');
  document.documentElement.classList.toggle('composer-kb-open', width === 390);
  document.body = makeElement('body');
  document.querySelectorAll = (selector) => ({
    '.view-pane': panes,
    '[data-sidebar-nav]': sidebar,
    '.mobile-bottom-dock .dock-btn': dock
  })[selector];

  const entry = makeElement('btn-composer-orchestrate');
  const back = makeElement('btn-auto-back-to-chat');
  back.hidden = true;
  const details = makeElement('theo-auto');
  const summary = makeElement('theo-auto-summary');
  const host = makeElement('auto-host');
  host.value = 'auto-device';
  makeElement('composer-box');
  const input = makeElement('composer-input');
  input.value = draftText;
  input.selectionStart = 3;
  input.selectionEnd = 7;
  input.focus();
  makeElement('ctx-popover');
  makeElement('bg-tasks-popover').hidden = true;

  const states = startHistory.slice();
  let stateIndex = states.length - 1;
  const history = {
    get state() { return states[stateIndex] || null; },
    pushState(state) { states.splice(++stateIndex, states.length, state); },
    back() {
      assert.ok(stateIndex > 0, 'Back must have a chat entry to return to');
      stateIndex -= 1;
      windowListeners.get('popstate')({ state: history.state });
    },
    forward() {
      assert.ok(stateIndex < states.length - 1);
      stateIndex += 1;
      windowListeners.get('popstate')({ state: history.state });
    }
  };
  const context = {
    $: (id) => elements.get(id),
    document,
    history,
    prefs,
    window: {
      innerWidth: width,
      addEventListener(name, fn) { windowListeners.set(name, fn); }
    },
    S: {
      $: (id) => elements.get(id),
      renderAnalyticsView() { calls.push('render analytics'); },
      renderChatView() { calls.push('render chat'); },
      ensureSelectedThread() {},
      renderIdeSidebar() {},
      stopVoiceDictation() {},
      fetchThreadDetail() {},
      setInspectorOpen() { assert.fail('Orchestration Back should navigate before changing the inspector'); },
      renderSplitWatchPane() { assert.fail('Orchestration Back should navigate before changing split watch'); }
    },
    STORAGE_KEYS: { PREFS: 'prefs' },
    saveJson() {},
    updateAppBadgeCount() {},
    requestAnimationFrame(fn) { fn(); },
    closeFloatingUiMenus() {},
    isPinLocked: () => locked,
    pinnedNavProvider: 'codex',
    suppressHistoryPush: false,
    composerDraftBoundKey: draftKey,
    composerDraftBoundSig: '',
    composerDraftSaveTimer: 42,
    composerAttachments: attachments,
    composerDraftSig: (text, files) => JSON.stringify([text, files]),
    writeComposerDraftEntry(key, text, files) { stored.set(key, { text, files }); },
    clearTimeout(timer) { if (timer) calls.push('cleared draft timer'); },
    closeSlashPopover() { calls.push('closed autocomplete'); },
    followComposerKeyboardViewport() {},
    dropComposerKeyboard() { calls.push('released composer keyboard'); }
  };
  vm.createContext(context);
  vm.runInContext([
    functionSource(app, 'pushUiHistoryState'),
    functionSource(app, 'switchTab'),
    functionSource(app, 'bindComposerOrchestrationNavigation'),
    sourceBlock(app, '  const ORCHESTRATION_HISTORY_ENTRY', ';'),
    sourceBlock(app, "    window.addEventListener('popstate',", '\n    });'),
    functionSource(chat, 'bindComposerKeyboard'),
    functionSource(chat, 'prepareComposerForOrchestration'),
    functionSource(chat, 'flushComposerDraftSave'),
    functionSource(chat, 'stashComposerDraft'),
    'S.prepareComposerForOrchestration = prepareComposerForOrchestration;',
    'bindComposerKeyboard();',
    'bindComposerOrchestrationNavigation();'
  ].join('\n'), context);
  return { context, prefs, calls, stored, draftKey, draftText, attachments, document, history, states,
    panes, dock, sidebar, entry, back, details, summary, input, host };
}

test('exposes a non-submit Orchestrate button in the composer and preserves the existing fleet targets', () => {
  const form = sourceBlock(html, '<form class="chat-composer"', '</form>');
  assert.match(form, /<button type="button"[^>]*id="btn-composer-orchestrate" aria-controls="theo-auto">\s*<svg[^>]*aria-hidden="true"[^>]*>.*<\/svg>\s*<span>Orchestrate<\/span>/s);
  const settings = sourceBlock(html, '<section class="view-pane" id="view-analytics"', '</details>');
  assert.match(settings, /<button type="button"[^>]*id="btn-auto-back-to-chat"[^>]* hidden>/);
  assert.match(settings, /<span>Back to chat<\/span>/);
  assert.match(settings, /<details[^>]*id="theo-auto">\s*<summary[^>]*id="theo-auto-summary"/);
  assert.match(settings, /<select id="auto-host"><\/select>/);
  assert.match(settings, /<div id="auto-controls"><\/div>/);
  assert.match(app, /function bindEvents\(\) \{\s*bindComposerOrchestrationNavigation\(\)/);
  assert.match(chat, /Object\.assign\(S, \{[^}]*\bprepareComposerForOrchestration,/);
  assert.match(css, /\.chat-composer\.is-read-only > :not\(\.composer-readonly-note, \.composer-orchestration-actions\)/);
  assert.match(css, /\.composer-orchestrate-btn:focus-visible,/);
  assert.match(css, /@media \(max-width: 640px\), \(pointer: coarse\)\s*\{\s*\.composer-orchestrate-btn,[^}]*min-height: 44px;/);
});

for (const width of [390, 1280]) {
  test(`at ${width}px the composer navigates to Auto and returns with focus, draft and session intact`, () => {
    const f = makeFixture({ width, draftSession: width === 390 });
    const before = { ...f.prefs };
    let pointerFocusPrevented = false;
    f.entry.dispatch('pointerdown', { preventDefault() { pointerFocusPrevented = true; } });
    assert.equal(pointerFocusPrevented, width === 390);
    f.entry.click();
    assert.equal(f.prefs.activeTab, 'analytics');
    for (const controls of [f.panes, f.dock, f.sidebar]) {
      assert.equal(controls[0].classList.contains('active'), false);
      assert.equal(controls[1].classList.contains('active'), true);
    }
    assert.equal(f.history.state.theoTab, 'analytics');
    assert.equal(f.history.state.overlay, 'theo-auto');
    assert.equal(f.details.open, true);
    assert.equal(f.back.hidden, false);
    assert.equal(f.document.activeElement, f.summary);
    assert.ok(f.calls.includes('scrolled to btn-auto-back-to-chat'));
    assert.ok(f.calls.includes('released composer keyboard'));
    assert.deepEqual(f.stored.get(f.draftKey), { text: f.draftText, files: f.attachments });
    assert.equal(f.host.value, 'auto-device');

    // The return button stays available if the native summary collapses Auto.
    f.details.open = false;
    f.back.click();
    assert.deepEqual(f.prefs, before);
    assert.equal(f.details.open, false);
    assert.equal(f.back.hidden, true);
    assert.equal(f.document.activeElement, f.entry);
    assert.equal(f.input.value, f.draftText);
    assert.equal(f.input.selectionStart, 3);
    assert.equal(f.input.selectionEnd, 7);
    assert.equal(f.states.length, 2);
    for (const controls of [f.panes, f.dock, f.sidebar]) {
      assert.equal(controls[0].classList.contains('active'), true);
      assert.equal(controls[1].classList.contains('active'), false);
    }

    f.history.forward();
    assert.equal(f.prefs.activeTab, 'analytics');
    assert.equal(f.details.open, true);
    assert.equal(f.document.activeElement, f.summary);
    f.history.back();
    assert.deepEqual(f.prefs, before);
    assert.equal(f.document.activeElement, f.entry);
    assert.equal(f.states.length, 2);
  });
}

test('records chat before Auto when a deep link left chat out of tab history', () => {
  const f = makeFixture({ width: 390, startHistory: [{ theoTab: 'pulse', overlay: '' }] });
  f.entry.click();
  f.back.click();
  assert.equal(f.history.state.theoTab, 'chat');
  assert.equal(f.states.length, 3);
});

test('keeps normal Settings collapsed and guards composer navigation while locked', () => {
  const f = makeFixture({ width: 1280, locked: true });
  f.entry.click();
  assert.equal(f.prefs.activeTab, 'chat');
  assert.equal(f.stored.size, 0);
  f.context.switchTab('analytics');
  assert.equal(f.details.open, false);
  assert.equal(f.back.hidden, true);
  assert.equal(f.history.state.overlay, '');
});

test('Settings and the focused job remain distinct across Back and Forward', () => {
  const f = makeFixture({ width: 1280 });
  f.entry.click();
  f.context.switchTab('analytics');
  assert.equal(f.history.state.overlay, '');
  assert.equal(f.back.hidden, true);
  f.history.back();
  assert.equal(f.back.hidden, false);
  assert.equal(f.details.open, true);
  f.history.forward();
  assert.equal(f.back.hidden, true);
  assert.equal(f.details.open, false);
});
