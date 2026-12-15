'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { mountPanel, renderPanel, toneOf } = require('../js/orchestration-panel.js');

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

function text(markup) {
  return markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function task(taskId, status, extra = {}) {
  return { taskId, role: `Role ${taskId}`, model: 'Synthetic Model', status, summary: `Summary ${taskId}`, ...extra };
}

function jobWith(tasks, extra = {}) {
  return { ...props, job: { jobId: 'synthetic-job', status: 'Running', tasks, ...extra } };
}

test('renders deterministic escaped progress, actions and optional details', () => {
  const markup = renderPanel(props);
  assert.equal(renderPanel(JSON.parse(JSON.stringify(props))), markup);
  assert.match(text(markup), /Running 1 of 2 tasks finished/);
  assert.match(text(markup), /1 finished 1 running/);
  assert.match(markup, /aria-label="Task states: 1 finished, 1 running"/);
  assert.match(markup, /<details>/);
  assert.match(renderPanel({ ...props, expanded: true }), /<details open>/);
  assert.match(text(markup), /Task details 2 tasks/);
  assert.match(markup, /data-task-id="t&quot;&amp;&lt;1&gt;"/);
  assert.match(markup, /Reviewer &lt;input autofocus&gt;/);
  assert.match(markup, /Synthetic &amp; &quot;Local&quot;/);
  assert.match(markup, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(markup, /<(input|img)\b/);
  assert.equal(renderPanel({ supported: false }), '');
  // One job status, then job controls before the task controls (focus order).
  const order = Array.from(markup.matchAll(/data-action="(\w+)"/g), (m) => m[1]);
  assert.deepEqual(order, ['pause', 'stop', 'inspect', 'steer', 'inspect', 'steer']);
  // Each task keeps the host's exact status text next to its group colour.
  assert.match(markup, /data-tone="active">[\s\S]*?orchestration-panel__state">working</);
  assert.match(markup, /data-tone="done">[\s\S]*?orchestration-panel__state">done</);
});

test('groups only unambiguous statuses and keeps the rest visibly unrecognized', () => {
  for (const [status, tone] of [
    ['Completed', 'done'], ['in_progress', 'active'], ['In-Progress', 'active'], ['QUEUED', 'waiting'],
    ['paused', 'paused'], ['rate-limited', 'blocked'], ['blocked (needs review)', 'blocked'],
    ['failed: tests', 'failed'], ['cancelled', 'stopped'], ['triaging', 'unknown'], ['approved', 'unknown'],
    ['idle', 'unknown'], ['   ', 'unknown'],
  ]) {
    assert.equal(toneOf(status), tone, status);
  }
  const markup = renderPanel(jobWith([
    task('a', 'done'), task('b', 'triaging'), task('c', 'Triaging'), task('d', 'queued'), task('e', 'running'),
  ]));
  assert.match(text(markup), /1 of 5 tasks finished/);
  assert.match(text(markup), /1 finished 1 running 1 waiting 2 unrecognized \(triaging, Triaging\)/);
  // The strip has one cell per task, grouped in a fixed order, with no percentages.
  const cells = Array.from(markup.matchAll(/orchestration-panel__cell" data-tone="(\w+)"/g), (m) => m[1]);
  assert.deepEqual(cells, ['done', 'active', 'waiting', 'unknown', 'unknown']);
  assert.doesNotMatch(markup, /%|percent|style=/i);
});

test('V2 job states retain their wording and cannot create review results on their own', () => {
  for (const [status, tone] of [
    ['Lead working', 'active'], ['Checking', 'active'], ['Correction required', 'blocked'],
    ['Checks passed', 'done'], ['Stopped (local only)', 'stopped'],
  ]) {
    const markup = renderPanel(jobWith([
      task('a', 'completed', { role: 'build' }), task('b', 'ready', { role: 'design' }),
      task('visual', 'reviewing', { role: 'review lead' }),
    ], { status }));
    assert.ok(markup.includes(`__job-status" data-tone="${tone}">${status}</strong>`));
    assert.doesNotMatch(markup, /Review results|Static screenshots/);
  }
});

test('review outcomes distinguish corrections, completion, and pending checks from a pass', () => {
  for (const [status, label, tone, finished] of [
    ['correct', 'Changes needed', 'blocked', 0],
    ['completed', 'Task finished', 'finished', 1],
    ['passed', 'Passed', 'done', 1],
    ['ready', 'Waiting', 'waiting', 0],
    ['launching', 'Starting', 'active', 0],
    ['retryable', 'Needs attention', 'blocked', 0],
    ['<pending?>', '&lt;pending?&gt;', 'unknown', 0],
  ]) {
    const markup = renderPanel(jobWith([task('r', status, { role: 'review', summary: '  ' })]));
    const [overview, details] = markup.split('<details>');
    assert.ok(text(overview).includes(`${finished} of 1 task finished`));
    assert.ok(overview.includes(`__result" data-tone="${tone}"`));
    assert.ok(text(overview).includes(`Review results Review ${label}`));
    assert.ok(text(details).includes(`review ${label}`));
    assert.doesNotMatch(markup, /__attention|__summary"|<pending|>correct</);
    if (status !== 'passed') assert.doesNotMatch(markup, /passed|success/i);
  }
});

test('reported findings appear once above task details with original inspect and steer targets', () => {
  const markup = renderPanel({ ...jobWith([
    task('b', 'completed', { role: 'build' }),
    task('r', 'correct', { role: 'review', summary: 'Fix <input> & focus.' }),
    task('v', 'passed', { role: 'visual', model: 'Model <img>', summary: 'Checked header.' }),
  ], { status: 'Correction required' }), expanded: true });
  const [overview, details] = markup.split('<details open>');
  assert.match(text(overview), /2 of 3 tasks finished/);
  assert.match(text(overview), /Review Changes needed Synthetic Model Fix &lt;input&gt; &amp; focus\./);
  assert.match(text(overview), /Visual · Static screenshots only Passed Model &lt;img&gt; Checked header\./);
  assert.doesNotMatch(markup, /<input|<img|__attention/);
  assert.doesNotMatch(overview, /Summary b|data-task-id/);
  assert.match(details, /Summary b/);
  assert.doesNotMatch(details, /Fix |Checked header/);
  assert.deepEqual(Array.from(details.matchAll(/data-action="(\w+)" data-task-id="(\w+)"/g), m => m.slice(1)),
    ['b', 'r', 'v'].flatMap(id => [['inspect', id], ['steer', id]]));
});

test('shows blocked, failed, paused and ended states honestly', () => {
  const stuck = renderPanel(jobWith([
    task('a', 'blocked'), task('b', 'failed: lint', { role: 'Checker <b>' }), task('c', 'done'),
  ]));
  assert.match(stuck, /orchestration-panel__attention" data-tone="failed"/);
  assert.match(text(stuck), /Needs attention: Checker &lt;b&gt; \(failed: lint\), Role a \(blocked\)/);
  assert.match(renderPanel(jobWith([task('a', 'blocked')])), /attention" data-tone="blocked"/);
  assert.doesNotMatch(renderPanel(jobWith([task('a', 'running')])), /Needs attention/);

  const paused = renderPanel(jobWith([task('a', 'running')], { status: 'Running', paused: true }));
  assert.match(paused, /<section class="orchestration-panel" aria-label="Auto job" data-tone="paused">/);
  assert.match(paused, /data-tone="paused">Paused</);
  // A status that already says paused does not get a second Paused chip.
  assert.doesNotMatch(renderPanel(jobWith([], { status: 'Paused', paused: true })), /__flag/);

  const ended = renderPanel(jobWith([task('a', 'running')], { status: 'Running', terminal: true }));
  assert.match(ended, /data-tone="stopped">Ended</);
  assert.match(ended, /aria-label="Auto job" data-tone="unknown"/, 'An ended job still reading Running claims no tone');
  assert.match(renderPanel(jobWith([], { status: 'Completed', terminal: true })), /aria-label="Auto job" data-tone="done"/);
  assert.match(renderPanel(jobWith([], { status: 'Reconciling' })), /aria-label="Auto job" data-tone="unknown"/);
  // Only a real boolean true sets a flag.
  assert.doesNotMatch(renderPanel(jobWith([], { paused: 'true', terminal: 1 })), /__flag/);

  const empty = renderPanel(jobWith([]));
  assert.match(text(empty), /No tasks reported yet/);
  assert.match(text(empty), /Task details 0 tasks/);
  assert.doesNotMatch(empty, /__meter|__legend/);

  const quiet = renderPanel(jobWith([task('a', 'running', { summary: '  ', threadId: 'thread-secret-1' })]));
  assert.match(quiet, /data-empty>No summary reported yet\./);
  assert.doesNotMatch(quiet, /thread-secret-1/, 'Thread IDs stay in the inspect card');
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

test('mount forwards only boolean job flags and drops other job fields', () => {
  let markup = '';
  const element = {
    set innerHTML(value) { markup = value; this.firstElementChild = value ? {} : null; },
    addEventListener() {},
    removeEventListener() {},
  };
  const job = { ...props.job, paused: true, terminal: false, threadId: 'thread-job-secret', extra: 'ignored' };
  mountPanel(element, { supported: true, job }, () => {});
  assert.equal(markup, renderPanel({ supported: true, job: { ...props.job, paused: true, terminal: false } }));
  assert.match(markup, /data-tone="paused">Paused</);
  assert.doesNotMatch(markup, /thread-job-secret|ignored/);
  mountPanel(element, { supported: true, job: { ...props.job, paused: 'yes' } }, () => {});
  assert.doesNotMatch(markup, /__flag/);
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
        const meter = target.querySelector('.orchestration-panel__meter');
        check(meter.getBoundingClientRect().height >= 6 && meter.children.length === props.job.tasks.length, 'State strip missing');
        for (const cell of meter.children) check(cell.getBoundingClientRect().width > 0, 'Empty state cell');
        const firstTask = target.querySelector('.orchestration-panel__task');
        const main = firstTask.querySelector('.orchestration-panel__task-main').getBoundingClientRect();
        const taskActions = firstTask.querySelector('.orchestration-panel__task-actions').getBoundingClientRect();
        if (width === 1280) check(taskActions.left >= main.right - 1 && taskActions.top < main.bottom, 'Desktop task controls not beside the task');
        else check(taskActions.top >= main.bottom - 1, 'Phone task controls not below the task');
        const jobButtons = target.querySelectorAll('.orchestration-panel__job-actions button');
        if (width === 390) {
          const [pause, stop] = Array.from(jobButtons, b => b.getBoundingClientRect());
          const progress = target.querySelector('.orchestration-panel__progress').getBoundingClientRect();
          check(pause.width >= 44 && stop.width >= 44 && pause.height >= 44 && stop.height >= 44, 'Phone touch targets too small');
          check(pause.right < stop.left && Math.abs(pause.top - stop.top) < 1, 'Phone buttons overlap or wrap');
          check(progress.right <= pause.left && progress.top < pause.bottom, 'Phone status and actions must share a row');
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

  // Use an ephemeral profile and a page file inside it (a data URL outgrew the
  // Windows command-line limit) so no personal profile or repo page is loaded.
  const tempRoot = fs.realpathSync(os.tmpdir());
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(tempRoot, 'theo-panel-')));
  assert.equal(path.dirname(profile), tempRoot);
  try {
    const pageFile = path.join(profile, 'panel-fixture.html');
    fs.writeFileSync(pageFile, page, 'utf8');
    const run = spawnSync(chrome, [
      '--headless', '--disable-gpu', '--disable-background-networking', '--disable-sync',
      '--disable-component-update', '--no-first-run', '--no-default-browser-check',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:0',
      `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom',
      require('node:url').pathToFileURL(pageFile).href,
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

test('the host can retain the paused flag after a local Stop', () => {
  const stopped = renderPanel(jobWith([], { status: 'Stopped', paused: true, terminal: true }));
  assert.doesNotMatch(stopped, /Paused|data-tone="paused"/);
  assert.match(stopped, /data-tone="stopped"/);
});
