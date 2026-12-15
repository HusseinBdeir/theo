'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
const toDataUrl = (mime, content) =>
  `data:${mime};charset=utf-8;base64,${Buffer.from(content, 'utf8').toString('base64')}`;

function extractDesignTokensCss() {
  const theoCss = readRepoFile('css/theo.css');
  const marker = '/* END GENERATED DESIGN TOKENS */';
  const endIndex = theoCss.indexOf(marker);
  assert.notEqual(endIndex, -1, 'Expected generated design tokens block in css/theo.css');
  return theoCss.slice(0, endIndex + marker.length);
}

const chrome = process.env.THEO_PANEL_CHROME;
test('offline Chrome exercises integrated phone journey for fleet, controls and panel at 390 CSS px', {
  skip: chrome ? false : 'Set THEO_PANEL_CHROME to a local Chrome executable',
}, () => {
  const shellCss = `${extractDesignTokensCss()}
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: var(--bg-obsidian);
      color: var(--text-primary);
      font-family: var(--font-ui);
      font-size: var(--fs-md);
      line-height: 1.48;
    }
    main { padding: 12px; width: 100%; }
    #theo-auto > label { display: grid; font-size: var(--fs-md); font-weight: 600; }
    #theo-auto > label select { min-width: 0; max-width: 100%; }`;

  const framePage = `<!doctype html>
    <html lang="en" data-theme="dark" data-palette="graphite">
    <head>
      <meta charset="utf-8">
      <link rel="stylesheet" href="${toDataUrl('text/css', shellCss)}">
      <link rel="stylesheet" href="${toDataUrl('text/css', readRepoFile('css/orchestration-panel.css'))}">
      <link rel="stylesheet" href="${toDataUrl('text/css', readRepoFile('css/orchestration-controls.css'))}">
      <link rel="stylesheet" href="${toDataUrl('text/css', readRepoFile('css/orchestration-fleet.css'))}">
    </head>
    <body>
      <main><button id="btn-composer-orchestrate"><span>Orchestrate</span></button>
        <details class="section-block theo-auto-fleet-picker" id="theo-auto">
          <summary id="theo-auto-summary">Orchestration</summary>
          <label>Server <select id="auto-host"></select><small id="auto-route"></small></label>
          <div><button id="auto-retry" hidden>Retry now</button></div>
          <div id="auto-controls"></div>
        </details>
      </main>
      <script src="${toDataUrl('text/javascript', readRepoFile('js/orchestration-panel.js'))}"></script>
      <script src="${toDataUrl('text/javascript', readRepoFile('js/orchestration-controls.js'))}"></script>
      <script src="${toDataUrl('text/javascript', readRepoFile('js/orchestration-fleet.js'))}"></script>
    </body>
    </html>`;

  const scriptData = JSON.stringify({ framePage }).replace(/</g, '\\u003c');
  const page = `<!doctype html><meta charset="utf-8">
    <style>html, body { margin: 0; padding: 0; }</style>
    <pre id="result">PENDING</pre>
    <script>
    const { framePage } = ${scriptData};
    const result = document.querySelector('#result');
    const ACCT_A = 'a'.repeat(64);
    const ACCT_B = 'b'.repeat(64);
    const WS_MAIN = 'C:\\\\Users\\\\synth\\\\repos\\\\alpha';
    const WS_LONG = 'C:\\\\Users\\\\synth\\\\repos\\\\' + 'long-mobile-workspace-segment-'.repeat(3) + 'client';
    const RAW_SUMMARY = 'Refining mobile layout ' + 'unbroken_segment_'.repeat(12) + ' <img src=x onerror=alert(1)>';

    function check(cond, msg) { if (!cond) throw new Error(msg); }

    async function flush(win) {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      await new Promise(resolve => win.setTimeout(resolve, 0));
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    }

    function setControlValue(win, el, value) {
      el.value = value;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
    }

    function checkNarrowLayout(doc, win, phase) {
      check(win.innerWidth === 390, phase + ': expected 390px viewport, got ' + win.innerWidth);
      const root = doc.documentElement;
      check(root.scrollWidth <= root.clientWidth,
        phase + ': document overflow ' + root.scrollWidth + '>' + root.clientWidth);
      const fleet = doc.querySelector('.theo-auto-fleet');
      check(fleet && fleet.scrollWidth <= fleet.clientWidth,
        phase + ': fleet overflow ' + (fleet && fleet.scrollWidth) + '>' + (fleet && fleet.clientWidth));
      const panel = doc.querySelector('.orchestration-panel');
      if (panel && panel.getClientRects().length > 0) {
        check(panel.scrollWidth <= panel.clientWidth,
          phase + ': panel overflow ' + panel.scrollWidth + '>' + panel.clientWidth);
      }
      for (const ctrl of doc.querySelectorAll('#theo-auto :is(button, select, textarea, input, summary)')) {
        if (ctrl.getClientRects().length === 0) continue;
        const rect = ctrl.getBoundingClientRect();
        if (rect.width > 2 && rect.height > 2) {
          const tag = ctrl.tagName.toLowerCase() + (ctrl.name ? '[' + ctrl.name + ']' : '');
          check(rect.left >= -0.5 && rect.right <= root.clientWidth + 0.5,
            phase + ': control ' + tag + ' exceeds viewport (' + rect.left + '..' + rect.right + ')');
        }
      }
    }

    async function exercise() {
      const frame = document.createElement('iframe');
      frame.width = '390';
      frame.height = '2200';
      frame.style.border = '0';
      frame.style.display = 'block';
      const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
      frame.srcdoc = framePage;
      document.body.append(frame);
      await loaded;

      const win = frame.contentWindow;
      const doc = frame.contentDocument;
      check(win.TheoOrchestrationPanel && win.TheoOrchestrationControls && win.TheoAutoFleet,
        'Expected preloaded browser globals');

      const requests = [];
      const steered = [];
      let releaseStart = null;
      let hostState = {
        supported: true,
        reviewAvailable: true,
        job: null,
        reason: '',
        accounts: [
          { ref: ACCT_A, label: 'Primary Synth', active: true },
          { ref: ACCT_B, label: 'Secondary Synth', active: false },
        ],
        workspaces: [WS_MAIN, WS_LONG, '\\\\\\\\remote\\\\share', 'C:\\\\', 'C:\\\\Users\\\\synth\\\\..\\\\other'],
      };

      const baseTasks = [
        {
          taskId: 'task-design-1',
          role: 'design',
          model: 'Astra High',
          status: 'running',
          summary: RAW_SUMMARY,
          threadId: 'thread-worker-' + 'd'.repeat(48),
        },
        {
          taskId: 'task-review-1',
          role: 'review',
          model: 'Sol High',
          status: 'passed',
          summary: 'Contract and isolation checks clean.',
          threadId: '',
        },
      ];

      win.TheoAutoFleet.bind({
        devices: () => [{ id: 'pc-synth', name: 'Synthetic Host' }],
        locked: () => false,
        openThread(deviceId, threadId) {
          steered.push(deviceId + ':' + threadId);
        },
        async request(deviceId, input) {
          requests.push({ deviceId, input: JSON.parse(JSON.stringify(input)) });
          if (input.action === 'state') return hostState;
          if (input.action === 'start') {
            await new Promise(resolve => { releaseStart = resolve; });
            hostState = {
              ...hostState,
              job: {
                jobId: 'job-synth-1',
                status: 'Running',
                paused: false,
                terminal: false,
                threadId: 'thread-job-root-1',
                tasks: baseTasks,
              },
            };
            return hostState;
          }
          if (input.action === 'pause') {
            hostState = { ...hostState, job: { ...hostState.job, status: 'Paused', paused: true } };
            return hostState;
          }
          if (input.action === 'resume') {
            hostState = { ...hostState, job: { ...hostState.job, status: 'Running', paused: false } };
            return hostState;
          }
          if (input.action === 'stop') {
            hostState = {
              ...hostState,
              reason: 'Stopped locally.',
              job: {
                ...hostState.job,
                status: 'Stopped',
                paused: false,
                terminal: true,
                tasks: [
                  { ...baseTasks[0], status: 'stopped' },
                  { ...baseTasks[1], status: 'correct', summary: 'Follow-up layout note.' },
                ],
              },
            };
            return hostState;
          }
          throw new Error('Unexpected action: ' + input.action);
        },
      });

      const autoDetails = doc.getElementById('theo-auto');
      doc.getElementById('theo-auto-summary').click();
      await flush(win);

      check(autoDetails.open, 'Expected #theo-auto details to open');
      check(doc.getElementById('auto-host').value === 'auto', 'Expected automatic selection');
      check(requests.length === 1 && requests[0].input.action === 'state', 'Expected initial state load');

      const controls = doc.querySelector('.orchestration-controls');
      const form = controls && controls.querySelector('form');
      const message = controls && controls.querySelector('.orchestration-controls__message');
      check(controls && !controls.hidden && form && !form.hidden, 'Expected visible setup form');

      const promptInput = form.querySelector('textarea[name="prompt"]');
      const cwdSelect = form.querySelector('select[name="cwd"]');
      const accountSelect = form.querySelector('select[name="accountRef"]');
      const roleSelect = form.querySelector('select[name="role"]');
      const reviewInput = form.querySelector('input[name="review"]');
      const visualInput = form.querySelector('input[name="visual"]');
      const previewInput = form.querySelector('input[name="previewUrl"]');
      const submitBtn = form.querySelector('button[type="submit"]');
      check(promptInput && cwdSelect && accountSelect && roleSelect && reviewInput && visualInput && previewInput && submitBtn,
        'Missing required stable form fields');

      check(cwdSelect.value === '' && accountSelect.value === '', 'Workspace and account must not auto-select');
      check(Array.from(cwdSelect.options, o => o.value).join('|') === ['', WS_MAIN, WS_LONG].join('|'),
        'Unsafe workspace paths were not filtered');
      check(Array.from(accountSelect.options, o => o.value).join('|') === ['', ACCT_A, ACCT_B].join('|'),
        'Expected normalized account options');
      check(roleSelect.value === 'build', 'Expected default build role');
      const roleValues = Array.from(roleSelect.options, o => o.value);
      check(roleValues.includes('build') && roleValues.includes('design'), 'Expected build/design in select[name=role]');
      check(!reviewInput.checked && !reviewInput.disabled, 'Expected opt-in enabled review checkbox');
      check(!visualInput.checked, 'Expected unchecked visual checkbox');
      checkNarrowLayout(doc, win, 'form-initial');

      // Guard check: missing explicit account must block start without network/request dispatch.
      setControlValue(win, promptInput, 'Synthetic phone journey');
      setControlValue(win, cwdSelect, WS_LONG);
      submitBtn.click();
      await flush(win);
      check(requests.length === 1, 'Start dispatched without explicit account');
      check(message && message.textContent.trim().length > 0, 'Expected validation feedback');

      // Populate full job via stable form contract.
      setControlValue(win, accountSelect, ACCT_B);
      setControlValue(win, roleSelect, 'design');
      check(roleSelect.value === 'design', 'select[name=role] did not switch to design');
      reviewInput.click();
      visualInput.click();
      check(reviewInput.checked && visualInput.checked, 'Expected review and visual checked');
      setControlValue(win, previewInput, 'http://localhost:3000/preview');
      checkNarrowLayout(doc, win, 'form-configured');

      // Start and verify duplicate submit lock while pending.
      submitBtn.click();
      await flush(win);
      check(requests[1]?.input.action === 'state', 'Start must recheck server capacity');
      requests.splice(1,1);
      check(requests.length === 2 && requests[1].input.action === 'start', 'Expected start request');
      check(doc.querySelector('.theo-auto-fleet').getAttribute('aria-busy') === 'true', 'Expected fleet busy state');
      submitBtn.click();
      check(requests.length === 2, 'Duplicate start was not blocked');
      const startPayload = requests[1].input;
      check(
        startPayload.accountRef === ACCT_B &&
        startPayload.role === 'design' &&
        startPayload.prompt === 'Synthetic phone journey' &&
        startPayload.cwd === WS_LONG &&
        startPayload.review === true &&
        startPayload.visual === true &&
        startPayload.previewUrl === 'http://localhost:3000/preview',
        'Unexpected start payload: ' + JSON.stringify(startPayload)
      );

      releaseStart();
      await flush(win);

      const resumeBtn = controls.querySelector('[data-resume]');
      let panel = controls.querySelector('.orchestration-panel');
      check(form.hidden, 'Form must hide while job is active');
      check(panel && !panel.querySelector('img, input'), 'Running panel missing or failed HTML escaping');
      check(!panel.querySelector('button[data-action="pause"]').hidden, 'Expected visible pause action');
      check(!panel.querySelector('button[data-action="stop"]').hidden, 'Expected visible stop action');
      check(resumeBtn && resumeBtn.hidden, 'Resume must stay hidden while running');
      checkNarrowLayout(doc, win, 'running');

      // Expand task details, inspect task, and check steer callback + narrow overflow.
      const inspectBtn = panel.querySelector('button[data-action="inspect"][data-task-id="task-design-1"]');
      check(inspectBtn, 'Missing task inspect button');
      const taskDetails = inspectBtn.closest('details') || panel.querySelector('details');
      check(taskDetails && !taskDetails.open, 'Expected collapsed task details initially');
      taskDetails.querySelector('summary').click();
      await flush(win);
      check(taskDetails.open, 'Task details did not expand');

      const inspectCard = doc.querySelector('.theo-auto-fleet__inspect');
      check(inspectCard && inspectCard.hidden, 'Inspect card should start hidden');
      inspectBtn.click();
      await flush(win);
      check(!inspectCard.hidden, 'Inspect card did not open');
      check(doc.querySelector('[data-fleet-inspect-thread]').textContent === baseTasks[0].threadId,
        'Wrong inspected thread ID');
      check(doc.querySelector('[data-fleet-inspect-summary]').textContent === RAW_SUMMARY,
        'Wrong inspected task summary');
      check(!doc.querySelector('.theo-auto-fleet img'), 'Inspect injected unescaped HTML');

      panel.querySelector('button[data-action="steer"][data-task-id="task-design-1"]').click();
      check(steered.join(',') === 'pc-synth:thread-job-root-1', 'Unexpected steer target');
      checkNarrowLayout(doc, win, 'inspected');

      // Pause -> preserves expanded details & inspect card, swaps pause for resume.
      panel.querySelector('button[data-action="pause"]').click();
      await flush(win);
      panel = controls.querySelector('.orchestration-panel');
      check(requests.length === 3 && requests[2].input.action === 'pause' && requests[2].input.jobId === 'job-synth-1',
        'Expected pause command');
      check(panel.querySelector('button[data-action="pause"]').hidden, 'Pause should hide while paused');
      check(!resumeBtn.hidden && !resumeBtn.disabled, 'Resume should show while paused');
      const pausedInspectBtn = panel.querySelector('button[data-action="inspect"][data-task-id="task-design-1"]');
      const pausedTaskDetails = (pausedInspectBtn && pausedInspectBtn.closest('details')) || panel.querySelector('details');
      check(pausedTaskDetails && pausedTaskDetails.open === true, 'Pause collapsed expanded task details');
      check(!inspectCard.hidden, 'Pause closed active inspection');
      checkNarrowLayout(doc, win, 'paused');

      // Resume -> restores pause control and hides resume.
      resumeBtn.click();
      await flush(win);
      panel = controls.querySelector('.orchestration-panel');
      check(requests.length === 4 && requests[3].input.action === 'resume' && requests[3].input.jobId === 'job-synth-1',
        'Expected resume command');
      check(resumeBtn.hidden, 'Resume should hide after resuming');
      check(!panel.querySelector('button[data-action="pause"]').hidden, 'Pause should return after resume');

      doc.querySelector('[data-fleet-close-inspect]').click();
      check(inspectCard.hidden, 'Close button did not hide inspect card');

      // Stop -> terminal state re-exposes start form alongside terminal job panel without overflow.
      panel.querySelector('button[data-action="stop"]').click();
      await flush(win);
      panel = controls.querySelector('.orchestration-panel');
      check(requests.length === 5 && requests[4].input.action === 'stop', 'Expected stop command');
      check(!form.hidden && form.querySelector('select[name="role"]'), 'Terminal job did not restore setup form');
      check(panel.querySelector('button[data-action="pause"]').hidden && panel.querySelector('button[data-action="stop"]').hidden,
        'Terminal job left active job actions visible');
      check(resumeBtn.hidden, 'Terminal job left resume visible');
      checkNarrowLayout(doc, win, 'terminal');

      // Collapse #theo-auto to dispose fleet timers cleanly.
      autoDetails.open = false;
      autoDetails.dispatchEvent(new win.Event('toggle'));
      await flush(win);
      check(doc.getElementById('auto-controls').children.length === 0, 'Closing #theo-auto did not dispose fleet');

      const next = autoDetails.cloneNode(true);
      autoDetails.replaceWith(next);
      const grants = [];
      let timeout = false;
      win.TheoAutoFleet.bind({
        devices:()=>[{id:'one'},{id:'two'},{id:'offline',online:false}],
        locked:()=>false, connected:()=>true, openThread(){},
        context:()=>({threadId:'chat',deviceId:'one',cwd:WS_MAIN,prompt:'From my current chat'}),
        async request(id,input) {
          check(input.action==='state' && id!=='offline' && !input.prompt,'Unexpected prompt or offline request');
          if (timeout) throw Error('ws_rpc_timeout');
          const local = id==='one' ? WS_MAIN : WS_LONG;
          return {...hostState,job:null,workspaces:[local],load:{version:1,slots:1,running:id==='one'?5:1,
            eligible:[ACCT_B],accountRef:ACCT_B,projects:[{id:'repo',path:local}],baseline:'a'.repeat(64)}};
        },
        async queue(cmd){
          grants.push(cmd);
          return {id:cmd.id,phase:cmd.action==='cancel'?'cancelled':'waiting',
            expires:Date.now()+1800000,terminal:cmd.action==='cancel'};
        }
      });
      next.open=true;
      await flush(win);
      const taskForm=next.querySelector('form');
      check(taskForm.elements.prompt.value==='From my current chat','Missing draft');
      check(taskForm.elements.cwd.value==='' && taskForm.querySelector('[data-fleet-cwd-meta]').textContent===WS_MAIN && taskForm.elements.accountRef.value===ACCT_B,'Missing chat constraints');
      check(!taskForm.querySelector('.theo-auto-settings').open,'Expected compact settings');
      taskForm.querySelector('button[type=submit]').click();
      await flush(win);
      check(grants.length===1 && grants[0].preferred==='two' && grants[0].candidates[0].cwd===WS_LONG,'Incorrect placement');
      check(taskForm.hidden,'Queued task should replace the form');
      check(doc.querySelector('#btn-composer-orchestrate span').textContent==='View job','Missing job shortcut');
      next.querySelector('button[data-action=stop]').click();
      await flush(win);
      check(grants[1].action==='cancel' && !taskForm.hidden,'Cancel must release the queue');
      next.open=false;
      await flush(win);

      next.open=true;
      await flush(win);
      const draftForm = next.querySelector('form');
      setControlValue(win,draftForm.elements.prompt,'work on alpha');
      setControlValue(win,draftForm.elements.cwd,WS_MAIN);
      next.open=false;
      await flush(win);
      next.open=true;
      await flush(win);
      check(next.querySelector('form').elements.prompt.value==='work on alpha','Lost task draft');
      check(next.querySelector('form').elements.cwd.value===WS_MAIN,'Lost project override');
      next.open=false;
      await flush(win);

      timeout=true;
      next.open=true;
      await flush(win);
      const retry=next.querySelector('#auto-retry');
      check(!retry.hidden && next.querySelector('#auto-route').textContent.includes('timed out'),'Missing timeout reason');
      check(next.querySelector('.theo-auto-fleet__status').hidden,'Duplicate offline banner');
      check(next.querySelector('[type="submit"]').disabled,'Failed probe must block submission');
      timeout=false;
      retry.click();
      await flush(win);
      check(retry.hidden && !next.querySelector('[type="submit"]').disabled,'Retry failed to restore worker');
      check(next.querySelector('form').elements.prompt.value==='work on alpha','Retry dropped draft');
      check(grants.length===2,'Retry must not enqueue work');
      next.open=false;
      await flush(win);
      // Reopen a dispatched run after a disconnect. Until the exact
      // receipt arrives, neither another job nor a replacement may be used.
      const restored=next.cloneNode(true);
      next.replaceWith(restored);
      let online=true, wrong=true, stop=false;
      const calls=[];
      win.TheoAutoFleet.bind({
        devices:()=>[{id:'one',name:'First',online},{id:'two',name:'Second'}],
        locked:()=>false,connected:()=>true,openThread(){},
        context:()=>({threadId:'reopen',deviceId:'one',cwd:WS_MAIN,prompt:'Verify'}),
        async request(id,input){
          check(input.action==='state','Unexpected direct command during recovery');
          const job=input.intentId ? {jobId:wrong?'other':'confirmed',status:'Checking',tasks:[],terminal:false}:null;
          return {...hostState,job,workspaces:[WS_MAIN],load:{version:1,slots:1,running:0,
            eligible:[ACCT_B],accountRef:ACCT_B,projects:[{id:'repo',path:WS_MAIN}],baseline:'a'.repeat(64),
            receipt:job?.jobId}};
        },
        async queue(cmd){
          calls.push(cmd);
          if(cmd.action==='cancel')stop=true;
          return {id:cmd.id,phase:'running',deviceId:'one',jobId:'confirmed',terminal:false,
            recovery:{version:3,attempt:1,generation:1,stopRequested:stop,step:'review',
              events:[{phase:'running',at:10000,deviceId:'one',step:'review',stopRequested:stop}]}};
        }
      });
      restored.open=true;
      await flush(win);
      restored.querySelector('button[type=submit]').click();
      await flush(win);
      check(restored.textContent.includes('Waiting for First'),'Wrong receipt must wait');
      check(restored.querySelector('form').hidden,'Start visible during unresolved dispatch');
      check(restored.textContent.includes('Run history') && restored.textContent.includes('Last confirmed step'),'Missing history');
      const reopen=async()=>{restored.open=false;await flush(win);restored.open=true;await flush(win)};
      wrong=false;
      await reopen();
      check(restored.textContent.includes('Checking'),'Receipt did not restore the run');
      online=false;
      await reopen();
      check(restored.textContent.includes('Waiting for First'),'Server loss missing');
      checkNarrowLayout(doc,win,'offline history');
      restored.querySelector('button[data-action=stop]').click();
      await flush(win);
      await reopen();
      check(restored.textContent.includes('Stop requested'),'Unconfirmed Stop lost on reopen');
      check(calls.filter(x=>x.action==='enqueue').length===1 && calls.filter(x=>x.action==='cancel').length===1 &&
        calls.every(x=>x.id===calls[0].id),'Incorrect intent or duplicate dispatch');
      restored.open=false;
      await flush(win);

      const actions = requests.map(r => r.input.action).join(',');
      result.textContent = 'PASS 390px actions=' + actions + ' scrollWidth=' + doc.documentElement.scrollWidth;
    }

    exercise().catch(error => {
      result.textContent = 'FAIL ' + (error && error.message ? error.message : String(error));
    });
    </script>`;

  const tempRoot = fs.realpathSync(os.tmpdir());
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(tempRoot, 'theo-journey-')));
  assert.equal(path.dirname(profile), tempRoot);
  try {
    const pageFile = path.join(profile, 'journey-fixture.html');
    fs.writeFileSync(pageFile, page, 'utf8');
    const run = spawnSync(chrome, [
      '--headless', '--disable-gpu', '--disable-background-networking', '--disable-sync',
      '--disable-component-update', '--no-first-run', '--no-default-browser-check',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--proxy-server=127.0.0.1:0',
      `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom',
      pathToFileURL(pageFile).href,
    ], { encoding: 'utf8', timeout: 25000, windowsHide: true });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    const result = run.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.equal(result, 'PASS 390px actions=state,start,pause,resume,stop scrollWidth=390');
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
