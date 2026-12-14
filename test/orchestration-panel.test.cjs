'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { mountPanel, renderPanel } = require('../js/orchestration-panel.js');

const props = Object.freeze({
  supported: true,
  expanded: false,
  job: Object.freeze({
    jobId: 'synthetic-job',
    status: 'Running',
    tasks: Object.freeze([
      Object.freeze({
        taskId: 't"&<1>',
        role: 'Reviewer <input autofocus>',
        model: 'Synthetic & "Local"',
        status: 'working',
        summary: '<img src=x onerror=alert(1)> ' + 'unbroken'.repeat(60),
      }),
      Object.freeze({
        taskId: 't2',
        role: 'Builder',
        model: 'Synthetic Local',
        status: 'done',
        summary: 'Build completed.',
      }),
    ]),
  }),
});

test('renders deterministic escaped progress, actions and optional details', () => {
  const markup = renderPanel(props);
  assert.equal(renderPanel(JSON.parse(JSON.stringify(props))), markup);
  assert.match(markup, /2 tasks · 1 working · 1 done/);
  assert.match(markup, /<details>/);
  assert.match(renderPanel({ ...props, expanded: true }), /<details open>/);
  assert.match(markup, /data-task-id="t&quot;&amp;&lt;1&gt;"/);
  assert.match(markup, /Reviewer &lt;input autofocus&gt;/);
  assert.match(markup, /Synthetic &amp; &quot;Local&quot;/);
  assert.match(markup, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(markup, /<(input|img)\b/);
  assert.equal(renderPanel({ supported: false }), '');
  assert.match(renderPanel({ ...props, job: { ...props.job, tasks: [] } }), /0 tasks/);
});

test('rejects malformed props and ambiguous task IDs', () => {
  assert.throws(() => renderPanel({ ...props, supported: 'false' }), TypeError);
  assert.throws(() => renderPanel({ ...props, expanded: 'false' }), TypeError);
  assert.throws(() => renderPanel({ ...props, job: null }), TypeError);
  for (const tasks of [
    [props.job.tasks[0], props.job.tasks[0]],
    [{ ...props.job.tasks[0], taskId: 't\r1' }],
    [{ ...props.job.tasks[0], summary: null }],
    new Array(1),
  ]) {
    assert.throws(() => renderPanel({ ...props, job: { ...props.job, tasks } }), TypeError);
  }
});

test('owns one delegated listener, ignores foreign clicks and cleans up idempotently', () => {
  const listeners = new Set();
  const button = { dataset: { action: 'inspect', taskId: props.job.tasks[0].taskId } };
  const panel = { contains: (node) => node === button };
  const element = {
    set innerHTML(markup) { this.firstElementChild = markup ? panel : null; },
    addEventListener(type, listener) {
      assert.equal(type, 'click');
      listeners.add(listener);
    },
    removeEventListener(type, listener) {
      assert.equal(type, 'click');
      listeners.delete(listener);
    },
  };
  const actions = [];
  const oldCleanup = mountPanel(element, props, () => assert.fail('Old listener fired'));
  const cleanup = mountPanel(element, props, (action) => actions.push(action));
  oldCleanup();
  assert.equal(listeners.size, 1);
  const [listener] = listeners;
  listener({ target: { closest: () => ({ ...button }) } });
  listener({ target: { closest: () => button } });
  assert.deepEqual(actions, [{ action: 'inspect', jobId: props.job.jobId, taskId: button.dataset.taskId }]);
  cleanup();
  cleanup();
  assert.equal(listeners.size, 0);
  mountPanel(element, props, () => assert.fail('Unsupported panel retained a listener'));
  mountPanel(element, { supported: false }, () => assert.fail('Unsupported panel emitted an action'));
  assert.equal(element.firstElementChild, null);
  assert.equal(listeners.size, 0);
});

const chrome = process.env.THEO_PANEL_CHROME;
test('offline Chrome renders and exercises synthetic panels at 390 and 1280 CSS px', {
  skip: chrome ? false : 'Set THEO_PANEL_CHROME to a local Chrome executable',
}, () => {
  const source = fs.readFileSync(path.join(__dirname, '../js/orchestration-panel.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../css/orchestration-panel.css'), 'utf8');
  const framePage = `<!doctype html><meta charset="utf-8"><style>${css}</style>
    <label>Manual model <select><option>Default</option><option>Manual fixture</option></select></label>
    <main></main><script>${source}</script>`;
  const scriptData = JSON.stringify({ framePage, props }).replace(/</g, '\\u003c');

  const page = `<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre>
    <script>
    const { framePage, props } = ${scriptData};
    const result = document.querySelector('#result');
    function check(condition, message) { if (!condition) throw new Error(message); }
    function load(frame) {
      return new Promise(resolve => {
        frame.addEventListener('load', resolve, { once: true });
        frame.srcdoc = framePage;
      });
    }
    async function exercise() {
      const evidence = [];
      let phoneSnapshot;
      for (const width of [390, 1280]) {
        const frame = document.createElement('iframe');
        frame.width = width;
        frame.height = 650;
        const loaded = load(frame);
        document.body.append(frame);
        await loaded;
        const win = frame.contentWindow;
        const doc = frame.contentDocument;
        const target = doc.querySelector('main');
        const select = doc.querySelector('select');
        select.value = 'Manual fixture';
        select.focus();
        const { mountPanel } = win.TheoOrchestrationPanel;
        const actions = [];
        const stale = mountPanel(target, props, () => actions.push('stale'));
        const cleanup = mountPanel(target, props, action => actions.push(action));
        stale();
        const snapshot = target.innerHTML;
        if (width === 390) phoneSnapshot = snapshot;
        else check(snapshot === phoneSnapshot, 'Desktop markup differs from phone markup');
        const section = target.firstElementChild;
        check(doc.activeElement === select, 'Mount moved focus');
        check(!target.querySelector('input,img'), 'Fixture injected an element');
        check(target.querySelector('strong').textContent === props.job.status, 'Wrong status');
        const details = target.querySelector('details');
        check(!details.open, 'Details initially open');
        const summary = target.querySelector('summary');
        summary.focus();
        check(doc.activeElement === summary, 'Summary cannot receive focus');
        summary.click();
        check(details.open, 'Summary did not open details');
        const buttons = Array.from(target.querySelectorAll('button')).slice(0, 4);
        for (const button of buttons) {
          check(button.getAttribute('aria-label').length > 0, 'Missing accessible name');
          button.focus();
          check(doc.activeElement === button, 'Button cannot receive focus');
          button.click();
        }
        check(actions.map(entry => entry.action).join(',') === 'pause,stop,inspect,steer', 'Wrong actions');
        check(actions.every(entry => entry.jobId === props.job.jobId), 'Wrong job routing');
        check(actions.slice(2).every(entry => entry.taskId === props.job.tasks[0].taskId), 'Wrong task routing');
        check(select.value === 'Manual fixture', 'Manual selection changed');
        check(win.innerWidth === width, 'Wrong viewport width');
        const { scrollWidth, clientWidth } = doc.documentElement;
        check(scrollWidth <= clientWidth, 'Document overflow at ' + width + ': ' + scrollWidth);
        check(section.scrollWidth <= section.clientWidth, 'Panel overflow at ' + width);
        for (const button of target.querySelectorAll('button')) {
          check(button.getBoundingClientRect().height >= 44, 'Action target is too short');
        }
        cleanup();
        buttons[0].click();
        check(actions.length === 4, 'Cleanup left listener active');

        await load(frame);
        const freshDoc = frame.contentDocument;
        const freshTarget = freshDoc.querySelector('main');
        const freshSelect = freshDoc.querySelector('select');
        freshSelect.value = 'Manual fixture';
        frame.contentWindow.TheoOrchestrationPanel.mountPanel(freshTarget, props, () => {});
        check(freshTarget.innerHTML === snapshot, 'Fresh document changed the panel snapshot');
        check(freshSelect.value === 'Manual fixture', 'Remount changed fixture selection');
        evidence.push(width + 'px scrollWidth=' + scrollWidth + ' actions=' + actions.length);
        frame.remove();
      }
      result.textContent = 'PASS ' + evidence.join(' | ');
    }
    exercise().catch(error => { result.textContent = 'FAIL ' + error.message; });
    </script>`;

  // Use a data URL and ephemeral profile so no fixture page or personal profile is loaded.
  const tempRoot = fs.realpathSync(os.tmpdir());
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(tempRoot, 'theo-panel-')));
  assert.equal(path.dirname(profile), tempRoot);
  try {
    const run = spawnSync(chrome, [
      '--headless', '--disable-gpu', '--disable-background-networking', '--disable-sync',
      '--disable-component-update', '--no-first-run', '--no-default-browser-check',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:0',
      `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom',
      'data:text/html;base64,' + Buffer.from(page).toString('base64'),
    ], { encoding: 'utf8', timeout: 25000, windowsHide: true });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    const result = run.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.equal(result, 'PASS 390px scrollWidth=390 actions=4 | 1280px scrollWidth=1280 actions=4');
    console.log(result);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
