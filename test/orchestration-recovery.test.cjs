'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');

const chrome = process.env.THEO_PANEL_CHROME;
const asset = (file, mime) => {
  const bytes = fs.readFileSync(path.resolve(__dirname, '..', file));
  return `data:${mime};base64,${bytes.toString('base64')}`;
};
const modules = ['panel', 'controls', 'fleet'];
const framePage = `<!doctype html><meta charset="utf-8">
  ${modules.map(name => `<link rel="stylesheet" href="${asset('css/orchestration-' + name + '.css', 'text/css')}">`).join('')}
  <details id="theo-auto" class="section-block theo-auto-fleet-picker">
    <summary>Orchestration</summary>
    <label>Server <select id="auto-host"></select></label>
    <p id="auto-route"></p><div id="auto-controls"></div>
  </details>
  ${modules.map(name => `<script src="${asset('js/orchestration-' + name + '.js', 'text/javascript')}"></script>`).join('')}`;

// Runs in the outer page. Only the synthetic services survive replacing the client frame.
async function exercise(framePage, scenario) {
  const account = 'a'.repeat(64);
  const cwd = 'C:\\Users\\synth\\repos\\alpha';
  const deviceId = 'pc-synth';
  const jobId = 'job-synth-1';
  const queueCalls = [], hostCalls = [];
  let online = true, connected = true, paused = false, terminal = false;
  let receipt = jobId, reportedJob = jobId;
  let intent, releaseStart, missing = false;
  const recovery = { version: 3, step: 'build', stopRequested: false, events: [] };
  function record(phase) {
    recovery.events.push({ phase, at: Date.now(), stopRequested: recovery.stopRequested,
      step: phase === 'running' ? recovery.step : undefined });
  }
  async function queue(cmd) {
    queueCalls.push(structuredClone(cmd));
    if (!connected) throw Error('Synthetic disconnect');
    if (cmd.action === 'enqueue') {
      intent = cmd.id;
      record('waiting');
      record('sent');
      record('running');
      await new Promise(resolve => { releaseStart = resolve; });
      if (!connected) throw Error('Lost Start reply');
    } else if (cmd.action === 'cancel') {
      recovery.stopRequested = true;
      record('running');
    } else if(cmd.action==='resolve'&&scenario==='refused'){
      return {id:intent,phase:'blocked',terminal:true};
    } else if (cmd.action !== 'status') throw Error('Unexpected queue action');
    if (missing) return { missing: true };
    return structuredClone({ id: intent, deviceId, jobId, terminal, recovery,
      phase: terminal ? 'finished' : 'running' });
  }
  async function request(id, input) {
    hostCalls.push({ id, ...structuredClone(input) });
    if (!online) throw Error('Synthetic host offline');
    if (input.action === 'pause') paused = true;
    else if (input.action === 'resume') paused = false;
    else if (input.action==='stop'&&scenario==='directStop')terminal=true;
    else if (input.action !== 'state') throw Error('Unexpected host action');
    return {
      supported: true, workspaces: [cwd], accounts: [{ ref: account, label: 'Synthetic' }],
      load: { version: 1, slots: 1, eligible: [account], accountRef: account,
        baseline: 'b'.repeat(64), projects: [{ id: 'alpha', path: cwd }],
        receipt: intent ? receipt : undefined },
      job: intent ? { jobId: reportedJob, status: terminal ? 'Stopped' : paused ? 'Paused' : 'Running',
        paused, terminal, tasks: [{ taskId: 'task-synth', role: 'build', model: 'Synthetic',
          status: terminal ? 'stopped' : 'running', summary: 'Synthetic host task' }] } : null,
    };
  }

  let frame, poll;
  const find = selector => frame.contentDocument.querySelector(selector);
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  function check(ok, message) {
    if (!ok) throw Error(message);
  }
  async function reopen() {
    if (frame) {
      find('#theo-auto').open = false;
      await flush();
      check(!find('form'), 'Closing the panel did not dispose the fleet');
      frame.remove();
    }
    const before = queueCalls.length;
    frame = document.createElement('iframe');
    frame.width = '390';
    frame.height = '1800';
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    frame.srcdoc = framePage;
    document.body.append(frame);
    await loaded;
    const win = frame.contentWindow;
    // Drive the real fleet interval on demand, without waiting eight seconds per poll.
    win.setInterval = callback => { poll = callback; return 1; };
    win.TheoAutoFleet.bind({
      devices: () => [{ id: deviceId, name: 'Synthetic PC', online }],
      context: () => ({ threadId: 'chat-synth', deviceId, cwd, prompt: 'Synthetic task' }),
      connected: () => connected, locked: () => false, openThread() {}, request, queue,
    });
    find('summary').click();
    await flush();
    if (intent) check(queueCalls[before]?.action === 'status' && queueCalls[before].id === intent,
      'Reopen did not check the original queue intent');
  }
  const button = action => find(action === 'resume' ? '[data-resume]' : '[data-action="' + action + '"]');
  function controls(status, expected) {
    const actual = find('.orchestration-panel__job-status')?.textContent;
    check(actual === status, 'Expected ' + status + ', got ' + actual);
    check(find('form').hidden === (status !== 'Stopped'), status + ' Start form visibility');
    for (const action of ['pause', 'resume', 'stop']) {
      const el = button(action);
      const visible = el && el.getClientRects().length > 0;
      check(expected.includes(action) ? visible && !el.disabled : !visible, status + ' unexpected ' + action + ' control');
    }
  }
  function historyRows() {
    const details = find('.orchestration-panel details');
    if (!details.open) details.querySelector('summary').click();
    return [...details.querySelectorAll('h3 + ol > li')].map(li => li.textContent);
  }
  function history(labels) {
    const rows = historyRows();
    check(rows.length === labels.length && labels.every((label, i) => rows[i].includes(label)),
      'Expected history ' + labels + ', got ' + JSON.stringify(rows));
    check(find('.orchestration-panel').textContent.includes('Last confirmed step · Build'), 'Missing confirmed build step');
  }
  function oneStart() {
    check(intent && queueCalls.filter(c => c.action === 'enqueue').length === 1, 'Duplicate or missing enqueue');
    check(queueCalls.every(c => c.id === intent), 'Changed queue intent');
    check(!hostCalls.some(c => c.action === 'start'), 'Unexpected direct Start');
  }
  async function stop() {
    button('stop').click();
    await flush();
    const cancels = queueCalls.filter(c => c.action === 'cancel');
    check(cancels.length === 1 && cancels[0].id === intent, 'Stop must cancel the original queue intent');
    check(!hostCalls.some(c => c.action === 'stop'), 'Stop went directly to a host');
    controls('Stop requested', []);
  }

  await reopen();
  const start = find('button[type=submit]');
  start.click();
  await flush();
  check(releaseStart && start.disabled, 'Start did not lock pending enqueue');
  start.click();
  find('form').requestSubmit();
  await flush();
  oneStart();
  const initial = ['Waiting for a server', 'Start sent', 'Running'];
  if(scenario==='refused'){
    connected=false;releaseStart();await flush();
    connected=true;missing=true;await reopen();await poll();
    check(!find('#auto-host').disabled,'Confirmed refusal retained the server lock');
    check(!find('button[type=submit]').disabled,'Confirmed refusal retained the start lock');
  } else if (scenario === 'lost') {
    connected = false;
    releaseStart();
    await flush();
    start.click();
    await flush();
    oneStart();
    await reopen();
    check(find('button[type=submit]').disabled, 'Start enabled while queue unreachable');
    connected = true;
    missing = true;
    await poll();
    check(find('button[type=submit]').disabled, 'Start enabled on missing queue receipt');
    missing = false;
    online = false;
    await poll();
    controls('Waiting for Synthetic PC', ['stop']);
    history(initial);
    await stop();
    await reopen();
    controls('Stop requested', []);
    history([...initial, 'Stop requested']);
    online = true;
    await poll();
    controls('Stop requested', []);
    terminal = true;
    record('finished');
    await poll();
    controls('Stopped', []);
    history([...initial, 'Stop requested', 'Run ended']);
    check(!find('#auto-host').disabled, 'Terminal queue retained ownership');
  } else {
    releaseStart();
    await flush();
    controls('Running', ['pause', 'stop']);
    history(initial);
    check(hostCalls.at(-1).intentId === intent, 'Live probe did not carry the queue intent');
    if(scenario==='directStop'){
      connected=false;
      await poll();controls('Running',['stop']);
      button('stop').click();await flush();
      const stops=hostCalls.filter(c=>c.action==='stop');
      check(stops.length===1&&stops[0].id===deviceId&&stops[0].jobId===jobId,'Wrong direct Stop');
      controls('Stopped',[]);
    } else if(scenario==='pruned'){
      missing=true;await poll();controls('Running',['stop']);
      terminal=true;await poll();controls('Stopped',[]);
      check(!find('#auto-host').disabled,'Pruned job retained the server lock');
    } else if (scenario === 'disconnect') {
      connected = false;
      await poll();
      controls('Running',['stop']);
      check(find('form').hidden, 'Disconnected live job exposed Start');
      history(initial);
      connected = true;
      online = false;
      await poll();
      controls('Waiting for Synthetic PC', ['stop']);
      await reopen();
      controls('Waiting for Synthetic PC', ['stop']);
      online = true;
      await poll();
      controls('Running', ['pause', 'stop']);
      history(initial);
      await stop();
    } else if (scenario === 'mismatch') {
      receipt = 'job-other';
      await reopen();
      controls('Waiting for Synthetic PC', ['stop']);
      history(initial);
      check(!find('.orchestration-panel__tasks'), 'Unconfirmed host task shown');
      receipt = jobId;
      reportedJob = 'job-other';
      await poll();
      controls('Waiting for Synthetic PC', ['stop']);
      check(!find('.orchestration-panel__tasks'), 'Another job shown');
      await stop();
      reportedJob = jobId;
      await reopen();
      controls('Stop requested', []);
    } else if (scenario === 'history') {
      const counts = [];
      for (const action of ['pause', 'resume']) {
        button(action).click();
        await flush();
        counts.push(historyRows().length);
        await poll();
        history(initial);
      }
      check(counts.every(count => count === initial.length),
        'History rows before next poll after Pause=' + counts[0] + ', Resume=' + counts[1]);
    } else {
      check(find('.orchestration-panel__tasks'), 'Missing confirmed live task');
      button('pause').click();
      await flush();
      controls('Paused', ['resume', 'stop']);
      button('resume').click();
      await flush();
      controls('Running', ['pause', 'stop']);
      const commands = hostCalls.filter(c => c.action !== 'state');
      check(commands.map(c => c.action).join(',') === 'pause,resume' &&
        commands.every(c => c.id === deviceId && c.jobId === jobId), 'Wrong live command or target');
      await stop();
      history([...initial, 'Stop requested']);
    }
  }
  oneStart();
  check(queueCalls.every(c => ['enqueue', 'status', 'cancel', 'resolve'].includes(c.action)), 'Unexpected queue command');
}

function browserTest(name, scenario) {
  test(name, { skip: chrome ? false : 'Set THEO_PANEL_CHROME to a local Chrome executable' }, () => {
    const tempRoot = fs.realpathSync(os.tmpdir());
    const profile = fs.realpathSync(fs.mkdtempSync(path.join(tempRoot, 'theo-recovery-')));
    assert.equal(path.dirname(profile), tempRoot);
    try {
      const page = path.join(profile, 'fixture.html');
      fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre>
        <script>
          const result = document.querySelector('#result');
          (${exercise})(${JSON.stringify(framePage).replace(/</g, '\\u003c')}, ${JSON.stringify(scenario)})
            .then(() => result.textContent = 'PASS', error => result.textContent = error.stack || String(error));
        </script>`);
      const run = spawnSync(chrome, [
        '--headless', '--disable-gpu', '--disable-background-networking', '--disable-sync',
        '--disable-component-update', '--no-first-run', '--no-default-browser-check',
        '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:0',
        `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(page).href,
      ], { encoding: 'utf8', timeout: 25000, windowsHide: true });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      assert.equal(run.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1], 'PASS');
    } finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
}

browserTest('v3 live controls target the confirmed job and Stop cancels the queue intent', 'live');
browserTest('v3 confirmed job survives queue disconnect, offline host and reopen', 'disconnect');
browserTest('v3 lost Start reply survives repeated Start, reopen, offline Stop and reconnect', 'lost');
browserTest('v3 mismatched host receipt or job hides unrelated tasks and keeps durable Stop', 'mismatch');
browserTest('v3 confirmed history survives live Pause and Resume', 'history');

browserTest('v3 original host permits receipt-bound Stop during a relay outage', 'directStop');
browserTest('v3 pruned queue job reconciles original terminal receipt', 'pruned');
browserTest('v3 missing enqueue needs durable resolution before unlocking Start', 'refused');
