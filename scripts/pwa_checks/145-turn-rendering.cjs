'use strict';

// Adversarial #145. Keep the release contract and the longer interaction checks on disposable pages.
function seed(cases, palette) {
  // Each viewport boots from a clean cache in this disposable browser context.
  localStorage.clear();
  sessionStorage.clear();
  const now = Date.now();
  const rows = cases.map(({ provider, name, capabilities, expected }, index) => ({
    id: 'turn-' + index, provider, title: name, at: now, readOnly: !capabilities.send,
    status: ({ needs_input: 'waiting', error: 'failed', cancelled: 'cancelled', done: 'completed' })[expected.state],
    pendingQuestion: expected.state === 'needs_input', active: false, dot: 'idle', key: provider + ':turn-' + index
  }));
  const threads = Object.fromEntries(rows.map((row, i) => [row.id, { ...row, messages: cases[i].messages }]));
  // A named question is actionable only while its matching request is pending.
  const approvals = cases.flatMap(({ provider, messages }, i) =>
    messages.filter(m => m.questionsRequestId).map(m => ({
      id: m.questionsRequestId, sessionId: rows[i].id, provider, kind: 'question', questions: m.questions
    })));
  const state = { rows, generatedAt: now, devices: [], providers: {}, approvals };
  const prefs = {
    activeTab: 'chat', selectedThreadId: rows[0].id, openEditorTabs: [rows[0].id],
    composerMode: 'reply', desktopWorkbenchBootV92: true, themeUserSet: true,
    theme: palette === 'daylight' ? 'light' : 'dark', palette
  };
  localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state, threads, updatedAt: now }));
  localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(prefs));
}

function installProbe() {
  window.__THEO_HEADLESS_TEST = true;
  window.turnCopies = [];
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.turnCopies.push(text); } }
  });
  document.execCommand = () => false;
  // Boot deliberately filters unregistered providers. Keep the original cache for
  // testing just their renderer fallback, without extending the provider registry.
  window.turnSeed = JSON.parse(localStorage.getItem('theo_remote_cache_v3') || 'null');
}

function replay(cases, phase) {
  const ws = window.__theoTestWs;
  const prefs = ws.getModelRecommenderApi().getPrefs();
  const threads = ws.getThreadsCache();
  const rows = ws.getState().rows;
  const styles = {};
  const normalize = s => s.replace(/\s+/g, ' ').trim();
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const style = el => {
    const css = getComputedStyle(el);
    return ['display', 'color', 'backgroundColor', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight',
      'letterSpacing', 'margin', 'padding', 'textAlign', 'whiteSpace', 'overflowWrap', 'borderRadius']
      .map(key => css[key]);
  };
  for (const [index, f] of cases.entries()) {
    const { name, provider, expected: exp, capabilities } = f;
    const id = 'turn-' + index;
    const check = (ok, reason) => {
      if (!ok) throw new Error([phase, provider, name, reason].join(' / '));
    };
    if (!capabilities.known) {
      check(!ws.knownProvider(provider) && !ws.canStartProviderSession(provider), 'unknown gained access');
      if (!threads[id]) threads[id] = window.turnSeed.threads[id];
      if (!rows.some(row => row.id === id)) rows.push(window.turnSeed.state.rows.find(row => row.id === id));
      const requests = ws.getState().approvals;
      if (!requests.some(a => a.sessionId === id)) {
        requests.push(...window.turnSeed.state.approvals.filter(a => a.sessionId === id));
      }
    }
    const thread = threads[id];
    check(thread?.provider === provider, 'missing cached thread');
    const original = thread.messages;
    const assistant = ws.coalesceThreadMessages(original).filter(m => m.role === 'assistant');
    check(assistant.length === 1, 'expected one coalesced assistant');
    const projected = ws.projectPublicTurn(assistant[0]);
    check(projected.answer === exp.answer && projected.source === exp.source &&
      JSON.stringify(projected.progress) === JSON.stringify(exp.progress), 'public projection');
    prefs.selectedThreadId = id;
    const stream = document.querySelector('#chat-stream');
    const body = '[data-dp-key="turn-body"]';
    const history = 'details[data-turn-activity]';
    const renderedText = raw => {
      const template = document.createElement('template');
      template.innerHTML = ws.formatTurnMarkdown(raw);
      return normalize(template.content.textContent);
    };
    const expectedText = renderedText(exp.answer);
    const inspect = live => {
      const turns = stream.querySelectorAll('.turn-bubble.assistant');
      check(turns.length === 1, 'assistant count ' + turns.length + ' ' + stream.innerText.slice(0, 120));
      const turn = turns[0];
      const all = selector => Array.from(turn.querySelectorAll(selector));
      const bodies = all(body);
      const answer = bodies[0];
      check(bodies.length <= 1 && (!exp.answer || visible(answer)), 'answer visibility/count');
      check(normalize(answer?.textContent || '') === expectedText, 'answer text ' + answer?.textContent);
      const activity = turn.querySelector(history);
      check(all(history).length === Number(!!exp.history.length), 'activity count');
      const progress = all('[data-public-progress]');
      check(JSON.stringify(progress.map(el => normalize(el.textContent))) === JSON.stringify(exp.progress.map(renderedText)) &&
        progress.every(el => activity?.contains(el)), 'public update order or duplication');
      const summary = activity?.querySelector(':scope > summary');
      if (activity) {
        check(visible(summary) && normalize(summary.innerText || summary.ariaLabel || ''), 'activity name');
        check(!answer || (!activity.contains(answer) &&
          (live || activity.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING)),
          'completed history must precede the independent answer');
      }
      const copy = all('[data-copy-turn]');
      if (live) {
        check(turn.hasAttribute('data-streaming-turn'), 'did not exercise streaming renderer');
        check(!copy.length, 'premature Copy');
        return;
      }
      check(!turn.hasAttribute('data-streaming-turn'), 'stuck streaming');
      check(copy.length === Number(!!exp.answer), 'Copy count');
      if (copy.length) {
        check(visible(copy[0]) && copy[0].ariaLabel === 'Copy response' &&
          (answer.compareDocumentPosition(copy[0]) & Node.DOCUMENT_POSITION_FOLLOWING), 'Copy name or order');
      }
      if (exp.error) check(stream.innerText.includes(exp.error), 'missing visible error ' + exp.error);
      for (const text of exp.questions || []) {
        const dock = document.querySelector('#chat-question-dock');
        const surface = visible(dock) && dock.innerText.includes(text) ? dock : stream;
        check(surface.innerText.includes(text) && visible(surface.querySelector('[data-q-opt-toggle]')),
          'missing visible question or options ' + text);
      }
      for (const text of exp.excluded || []) check(!answer?.textContent.includes(text), 'leaked summary');
      for (const file of exp.attachments || []) check(stream.textContent.includes(file), 'missing ' + file);
      if (exp.artifacts) check(all('.vs-artifact-card').length === exp.artifacts.length, 'artifact count');
      if (name === 'code-and-table') {
        check(answer.querySelector('pre code')?.textContent.includes('"routes": 5') &&
          answer.querySelector('table')?.textContent.includes('/a|b') &&
          answer.querySelector('a[href="https://example.test/routes?x=1&y=2"]'), 'rich content');
      }
      if (activity) {
        if (exp.answer) check(!activity.open, 'history initially expanded');
        activity.open = true;
        check(progress.every(visible), 'unreachable progress');
        check(activity.querySelectorAll('.code-step-card').length === exp.history.length - progress.length,
          'missing or duplicate tools');
      }
      const actions = all('[data-copy-turn], [data-copy-code-block], [data-wrap-code-block], a[href]').map(el =>
        [el.tagName, el.ariaLabel || normalize(el.innerText), el.getAttribute('href')]);
      const elements = [turn, summary, ...progress, answer,
        ...all(body + ' :is(p, strong, code, pre, table, h2, li, a)'), ...copy].filter(Boolean);
      const signature = JSON.stringify([elements.map(style), actions]);
      check(!styles[name] || styles[name] === signature, 'provider-specific styles or actions');
      styles[name] = signature;
      if (activity) activity.open = false;
      if (copy.length) {
        window.turnCopies.length = 0;
        copy[0].click();
        check(JSON.stringify(window.turnCopies) === JSON.stringify([exp.answer]), 'Copy payload');
      }
      check(document.documentElement.scrollWidth <= innerWidth + 1, 'page overflow');
    };
    if (phase === 'live') {
      thread.messages = structuredClone(original);
      // Duplicate deliveries must remain byte-for-byte equal in the live replay.
      for (const m of thread.messages) {
        if (m.role === 'assistant' && m.id === thread.messages.at(-1).id) m.isStreaming = true;
      }
      ws.renderChatView(false);
      inspect(true);
      thread.messages = original;
    }
    ws.renderChatView(false);
    inspect(false);
  }
  return styles;
}

async function checkProgressTransitions(id) {
  const ws = window.__theoTestWs;
  const thread = ws.getThreadsCache()[id];
  const row = ws.getState().rows.find(r => r.id === id);
  const stream = document.querySelector('#chat-stream');
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  ws.getModelRecommenderApi().getPrefs().selectedThreadId = id;
  const show = (status, message) => {
    row.status = thread.status = status;
    thread.messages = [thread.messages[0], { role: 'assistant', ...message }];
    ws.renderChatView(false);
    return stream.querySelector('.turn-bubble.assistant');
  };
  const note = '**Checking** [the guide](https://example.test/guide)';
  const finished = show('completed', {
    id: 'linked', text: note + '\n\nComplete', publicSegments: [
      { id: 'link', kind: 'progress', text: note }, { id: 'done', kind: 'answer', text: 'Complete' }
    ]
  });
  const progress = finished.querySelector('[data-public-progress]');
  check(progress?.querySelector('strong')?.textContent === 'Checking' &&
    progress.querySelector('a[href="https://example.test/guide"]')?.textContent === 'the guide',
    'Progress lost Markdown emphasis or link');

  const labelled = {
    text: 'p1\n\np2',
    publicSegments: ['p1', 'p2'].map(text => ({ id: text, kind: 'progress', text }))
  };
  const stopped = show('cancelled', { ...labelled, id: 'stopped', turnStatus: 'cancelled' });
  check(['p1', 'p2'].every(s => stopped.innerText.includes(s)), 'Cancelled progress is hidden');
  window.turnCopies.length = 0;
  stopped.querySelector('[data-copy-turn]')?.click();
  check(window.turnCopies.length === 1 && window.turnCopies[0] === labelled.text, 'Cancelled progress Copy');

  // Start with a real streaming DOM node. Only the delta handler may update it.
  const live = show('working', { ...labelled, id: 'stream-flat', isStreaming: true });
  check(live.matches('[data-streaming-turn]') && live.querySelectorAll('[data-public-progress]').length === 2 &&
    !live.querySelector('[data-stream-text-body]').textContent.trim(), 'Expected only labelled progress before patch');
  ws.handleStreamDelta({
    type: 'stream_delta', provider: thread.provider, threadId: id, runKey: 'flat', seq: 1,
    status: 'working', textDelta: '\n\nTotal', fullText: labelled.text + '\n\nTotal'
  });
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const patched = stream.querySelectorAll('.turn-bubble.assistant');
  check(patched.length === 1 && patched[0].querySelector('[data-stream-text-body]')?.innerText.includes('Total'),
    'Flattened delta never reached the answer');
  for (const token of ['p1', 'p2', 'Total']) {
    check(patched[0].textContent.split(token).length === 2, 'Missing or duplicated after stream patch: ' + token);
  }
}

async function exercise({ cdp, sessionId, baseUrl, evalJs, sleep, assert }, broad) {
  const cases = require('../../test/turn-fixtures/cases.json');
  const send = (method, params = {}) => cdp.send(method, params, sessionId);
  const evaluate = evalJs || (async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  });
  const wait = async condition => {
    for (let i = 0; i < 120; i++) {
      if (await evaluate(condition)) return;
      await sleep(25);
    }
    throw new Error('Turn rendering timeout waiting for ' + condition);
  };
  const viewport = width => send('Emulation.setDeviceMetricsOverride',
    { width, height: 840, deviceScaleFactor: 1, mobile: width < 500 });
  const ready = async () => {
    await wait('!!window.__theoTestWs?.getThreadsCache?.()["turn-0"] && document.readyState === "complete"');
    assert.ok(await evaluate('typeof __theoTestWs.projectPublicTurn === "function" && typeof __theoTestWs.coalesceThreadMessages === "function"'),
      'Missing headless turn hooks');
  };
  await send('Page.enable');
  await send('Runtime.enable');
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installProbe + ')()' });
  const load = async (width, palette) => {
    await viewport(width);
    await send('Page.navigate', { url: baseUrl + '/manifest.json' });
    await wait('location.pathname.endsWith("/manifest.json") && document.readyState === "complete"');
    await evaluate('(' + seed + ')(' + JSON.stringify(cases) + ',' + JSON.stringify(palette) + ')');
    await send('Page.navigate', { url: baseUrl + '/?nosse=1' });
    await ready();
    assert.equal(await evaluate('document.documentElement.dataset.palette'), palette);
  };
  const runCases = phase => evaluate('(' + replay + ')(' + JSON.stringify(cases) + ',' + JSON.stringify(phase) + ')');
  try {
    await load(1440, 'graphite');
    const completed = await runCases('live');
    await evaluate('window.beforeTurnReload = true');
    await send('Page.reload');
    await wait('!window.beforeTurnReload');
    await ready();
    assert.deepStrictEqual(await runCases('reload'), completed, 'turn styles/actions changed on reload');
    const writable = cases.findIndex(f => f.capabilities.send);
    await evaluate('(' + checkProgressTransitions + ')("turn-' + writable + '")');
    if (broad) await interactions({ load, evaluate, send, wait, runCases, assert, cases });
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await send('Emulation.clearDeviceMetricsOverride');
  }
}

// Exercise real composer handlers with dispatch intercepted inside the disposable page.
async function composer(left, right) {
  const ws = window.__theoTestWs;
  const api = ws.getModelRecommenderApi();
  const prefs = api.getPrefs();
  const input = document.querySelector('#composer-input');
  const strip = document.querySelector('#composer-suggest-strip');
  const thread = ws.getThreadsCache()[left];
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const select = id => {
    prefs.selectedThreadId = id;
    ws.renderChatView(false);
  };
  const progress = 'Ready to start Phase 9.';
  const answer = 'The plan is ready. Send "implement the plan".';
  const prompt = 'Implement the plan';
  const commands = [];
  await api.withMockRemoteDispatchForTest(async () => {
    thread.promptSuggestion = 'Run synthetic test with nested RARs';
    select(left);
    check(strip.hidden && !strip.getClientRects().length && input.placeholder === input.dataset.defaultPlaceholder,
      'generated reply visible before request');
    document.getElementById('btn-composer-attach').click();
    document.getElementById('btn-composer-suggestions').click();
    check(!strip.hidden && input.placeholder === thread.promptSuggestion, 'generated reply missing on request');
    select(right);
    select(left);
    check(strip.hidden && input.placeholder !== thread.promptSuggestion, 'generated reply reopened on return');
    thread.messages = [
      thread.messages[0],
      { id: 'plan', role: 'assistant', text: progress + '\n\n' + answer, publicSegments: [
        { id: 'p', kind: 'progress', text: progress }, { id: 'a', kind: 'answer', text: answer }
      ] }
    ];
    select(left);
    for (const key of ['Tab', 'ArrowLeft', ' ', 'Escape']) {
      check(!input.value && strip.hidden && input.placeholder === prompt, 'suggestion must use the answer');
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      if (key === 'Escape') {
        ws.renderChatView(false);
        check(strip.hidden && !input.value && input.placeholder !== prompt, 'Escape did not dismiss');
        break;
      }
      check(input.value === prompt && input.selectionStart === prompt.length && !input.disabled, 'fill ' + key);
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.value = 'My unsent draft';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    select(right);
    check(!input.value, 'draft leaked to another session');
    select(left);
    check(input.value === 'My unsent draft', 'lost draft on return');
    await new Promise(resolve => setTimeout(resolve, 50));
    check(thread.messages.length === 2 && !commands.some(cmd => /send|prompt|queue/i.test(cmd.type)),
      'suggestion sent or queued a message');
  }, async cmd => { commands.push(cmd); return { ok: false }; });
}

function splitPanes(left, right) {
  const ws = window.__theoTestWs;
  const prefs = ws.getModelRecommenderApi().getPrefs();
  Object.assign(prefs, { splitViewOpen: true, splitLeftThreadId: left, splitRightThreadId: right,
    splitFocusedPane: 'left', selectedThreadId: left });
  ws.renderChatView(false);
  window.turnCopies.length = 0;
  for (const selector of ['#chat-stream', '#chat-split-stream']) {
    const pane = document.querySelector(selector);
    if (!pane.offsetWidth || pane.querySelectorAll('[data-copy-turn]').length !== 1 ||
      pane.querySelectorAll('details[data-turn-activity]').length !== 1 ||
      pane.querySelectorAll('[data-dp-key="turn-body"]').length !== 1) throw new Error('split layout ' + selector);
    pane.querySelector('[data-copy-turn]').click();
  }
  return window.turnCopies;
}

function scrollProbe(id) {
  const ws = window.__theoTestWs;
  const thread = ws.getThreadsCache()[id];
  const long = 'route'.repeat(100);
  const row = value => '| ' + Array(24).fill(value).join(' | ') + ' |';
  thread.messages = [thread.messages[0], { id: 'wide', role: 'assistant',
    text: ['```js', long, '```', '', row('Route'), row('---'), row('OK')].join('\n') }];
  ws.getModelRecommenderApi().getPrefs().selectedThreadId = id;
  ws.renderChatView(false);
  const body = document.querySelector('#chat-stream [data-dp-key="turn-body"]');
  for (const selector of ['pre', 'table']) {
    let el = body.querySelector(selector);
    while (el && el !== body && !(el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX))) {
      el = el.parentElement;
    }
    if (!el || el === body) throw new Error('No local scroll for ' + selector);
    el.scrollLeft = 40;
    if (!el.scrollLeft || el.clientWidth > innerWidth) throw new Error('Cannot scroll ' + selector);
  }
  return document.documentElement.scrollWidth <= innerWidth + 1;
}

async function interactions({ load, evaluate, send, wait, runCases, assert, cases }) {
  const left = cases.findIndex(f => f.capabilities.send && f.name === 'progress-tools-final');
  const right = cases.findIndex(f => f.capabilities.send && f.provider !== cases[left].provider && f.name === 'mixed-language');
  const invoke = (fn, ...indices) => evaluate('(' + fn + ')(...'+ JSON.stringify(indices.map(i => 'turn-' + i)) + ')');
  await load(1440, 'espresso');
  await runCases('espresso');
  await invoke(composer, left, right);
  await load(1440, 'velvet');
  await runCases('velvet');
  assert.deepStrictEqual(await invoke(splitPanes, left, right), [cases[left].expected.answer, cases[right].expected.answer]);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  for (const width of [390, 320]) {
    await load(width, width === 390 ? 'daylight' : 'graphite');
    assert.ok(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches && navigator.maxTouchPoints'));
    // Touch can leave the summary hovered. Compare styles before any interaction.
    await runCases('phone-' + width);
    const selector = '#chat-stream details[data-turn-activity] > summary';
    const point = await evaluate(`(() => {
      __theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId = 'turn-${left}';
      __theoTestWs.renderChatView(false);
      const summary = document.querySelector('${selector}');
      summary.scrollIntoView({block: 'center'});
      const r = summary.getBoundingClientRect();
      return {x: r.left + r.width / 2, y: r.top + r.height / 2};
    })()`);
    for (const open of [true, false]) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait(`document.querySelector('${selector}').parentElement.open === ${open}`);
    }
    assert.ok(await invoke(scrollProbe, left), 'wide content overflows ' + width);
  }
}

async function runParity({ cdp, sessionId, baseUrl, evalJs, sleep, assert }) {
  await exercise({ cdp, sessionId, baseUrl, evalJs, sleep, assert }, false);
}

module.exports = {
  runParity,
  async run({ cdp, baseUrl, sleep, assert }) {
    const page = await require('../_gate_browser.cjs').openIsolatedPageTarget(cdp);
    try {
      await exercise({ cdp, sessionId: page.sessionId, baseUrl, sleep, assert }, true);
      console.log('[PASS] Adversarial #145: public turn rendering, provider parity and interactions');
    } finally {
      await page.close();
    }
  }
};
