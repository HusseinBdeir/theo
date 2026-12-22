'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { openGateBrowserSession, openIsolatedPageTarget } = require('../scripts/_gate_browser.cjs');

// Browser work views against the Wave 2 contract. Installed before the real shell: every socket is in memory,
// all network is blocked and the page reads only local assets. No relay, account, browser job or release.
function fixture() {
  window.failures = [];
  window.addEventListener('error', e => failures.push(e.error?.stack || e.message));
  window.addEventListener('unhandledrejection', e => failures.push(e.reason?.stack || String(e.reason)));
  localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'pulse', edgeAccessKey: 'fixture' }));
  window.__THEO_ALLOW_MOCK_WS = true;
  window.__THEO_MOCK_BRIDGE_TOKEN = 'fixture';
  // Reach the shared module object once, so this file can stand in for the transport door
  // (S.requestBrowserWork, S.appState.browserWork) wherever the checkout does not have it yet.
  const define = Object.defineProperties;
  Object.defineProperties = function (target, props) {
    if (target === window && props?.__theoRegisterModule) {
      Object.defineProperties = define;
      const register = props.__theoRegisterModule.value;
      props = { ...props, __theoRegisterModule: { ...props.__theoRegisterModule, value: (name, fn) =>
        register(name, name === 'views' ? S => { window.fixtureS = S; return fn(S); } : fn) } };
    }
    return define.call(Object, target, props);
  };
  const device = { id: 'theo-laptop', name: 'Work host' };
  const row = (id, title) => ({ id, provider: 'claude', title, group: 'theo', folder: 'theo', status: 'idle',
    deviceId: device.id, deviceName: device.name, updatedAt: Date.now() });
  window.rows = [row('thread-1', 'Checkout check'), row('thread-2', 'Invoice lookup')];
  const apps = ['isabi-app', 'theo', 'command', 'fitness', 'pos', 'attendance', 'auth', 'cloudflare-memory', 'isabi-site'];
  window.audit = {
    deviceId: device.id, rev: 1, schedule: { time: '03:00', nextAt: Date.UTC(2026, 11, 21, 1) },
    status: { text: 'Daily 03:00' }, capabilities: { automatic: true }, counts: { due: 9, unchecked: 0 }, dueNow: apps,
    apps: apps.map(app => ({ app, label: app, mode: 'auto', tier: 'daily', group: 'due', archived: false, history: [],
      baseline: false, unchecked: null, usage: { state: 'unknown' }, reason: { code: 'never_scanned' }, build: { version: '1.0' } })),
    lastRun: null
  };
  window.work = undefined; // undefined: an older Hub that never sends the field
  const snapshot = () => ({ device, rows: window.rows, generatedAt: Date.now(), pwaAudit: window.audit,
    ...(window.work === undefined ? {} : { browserWork: window.work }) });
  window.job = (id, state, extra = {}) => ({ id, threadId: 'thread-1', kind: 'public', state, reason: '',
    updatedAt: Date.now(), startedAt: Date.now() - 125000, cancellable: true, ...extra });

  // The Hub's side of the contract: cancel one job by its ID and reply with the list.
  window.calls = [];
  window.mode = 'ok';
  window.hub = (targetDeviceId, command) => {
    calls.push({ targetDeviceId, action: command.action, id: command.id, keys: Object.keys(command).sort().join() });
    const reply = () => {
      const found = work?.jobs.find(j => j.id === command.id);
      if (mode === 'wrong') return { ok: true, deviceId: 'peer', browserWork: { deviceId: 'peer', jobs: [] } };
      if (mode === 'deny') return { ok: false, deviceId: device.id, browserWork: work,
        error: 'Already finishing at https://private.example/pay?token=secret123' };
      if (found) Object.assign(found, { state: 'cancelled', cancellable: false, updatedAt: Date.now(), reason: 'Cancelled by the owner' });
      return { ok: true, deviceId: device.id, browserWork: work };
    };
    if (mode === 'drop') return Promise.reject(Error('offline'));
    if (mode === 'hold') return new Promise(resolve => { window.release = () => resolve(reply()); });
    return Promise.resolve(reply());
  };
  window.WebSocket = class extends EventTarget {
    constructor() {
      super();
      this.readyState = 1;
      window.pushState = () => this.reply({ type: 'state', state: snapshot() });
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    reply(frame) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) })); }
    send(raw) {
      const frame = JSON.parse(raw);
      if (frame.type === 'auth') this.reply({ type: 'auth_ok', device, state: snapshot() });
      if (frame.cmd?.type === 'pwaAudit') {
        speedCalls.push(frame.cmd.command.action);
        this.reply({ type: 'rpc_res', reqId: frame.reqId, result: { ok: true, deviceId: device.id, pwaAudit: audit } });
      }
      if (frame.cmd?.type === 'browserWork') {
        hub(frame.targetDeviceId, frame.cmd.command).then(
          result => this.reply({ type: 'rpc_res', reqId: frame.reqId, result }),
          () => this.reply({ type: 'rpc_res', reqId: frame.reqId, error: 'offline' }));
      }
    }
    close() { this.readyState = 3; }
  };
  window.speedCalls = [];
  window.$q = sel => document.querySelector(sel);
  window.$all = sel => [...document.querySelectorAll(sel)];
  // Publish a list the way a host snapshot does. Where the transport does not carry the field yet, place it
  // on the app state directly.
  window.setWork = jobs => {
    window.work = jobs === undefined ? undefined : jobs === null ? null : { deviceId: device.id, jobs };
    pushState();
    const state = __theoTestWs.getState();
    if (state && state.browserWork === undefined && window.work !== undefined) {
      state.browserWork = window.work && JSON.parse(JSON.stringify(window.work));
    }
    __theoTestWs.renderAll();
  };
}

const CONTROLS = '[data-bw-act], .bw-thread > summary, .bw-job [data-open-chat]';

async function openPage(cdp, { phone, width, height, scale = 1 }) {
  const page = await openIsolatedPageTarget(cdp);
  const send = (method, params) => cdp.send(method, params, page.sessionId);
  const js = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(expression + ' ' + r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixture + ')()' });
  await send('Emulation.setDeviceMetricsOverride', { width, height, mobile: phone, deviceScaleFactor: scale });
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.navigate', { url: pathToFileURL(path.resolve(__dirname, '../index.html')).href });
  for (let i = 0; i < 100 && !(await js('!!window.__theoTestWs')); i++) await new Promise(r => setTimeout(r, 50));
  await js(`__theoTestWs.connectLocalWs('http://fixture.invalid')`);
  if (phone) await js(`$q('[data-phone-go="pulse"]').click()`);
  await js('__theoTestWs.renderAll()');
  assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
  // Until the transport exports the door, a stand-in routes the same command to the simulated Hub.
  const standIn = await js(`(() => { const real = typeof fixtureS.requestBrowserWork === 'function';
    if (!real) fixtureS.requestBrowserWork = (deviceId, input) => hub(deviceId, { ...input }); return !real; })()`);
  const key = async (name, code = name, vk = 13) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', {
      type, key: name, code, windowsVirtualKeyCode: vk, text: type === 'keyDown' && name === 'Enter' ? '\r' : ''
    });
  };
  // Activate the way the owner would: a real tap on a phone, focus and Enter on a desktop.
  const activate = async selector => {
    const point = await js(`(() => { const b = $q(${JSON.stringify(selector)}); if (!b) return null;
      b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true });
      const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`);
    assert.ok(point && point.w > 0 && point.h >= (phone ? 44 : 1), selector + ' ' + JSON.stringify(point));
    if (phone) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: point.x, y: point.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else await key('Enter');
    await js('new Promise(resolve => setTimeout(resolve, 40))');
  };
  const shot = async name => {
    const dir = process.env.THEO_BW_SHOTS;
    if (!dir) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(dir, name + '.png'), Buffer.from(data, 'base64'));
  };
  return { page, send, js, key, activate, shot, standIn };
}

// Nothing may push the page sideways, and on a phone every control is a full tap target.
async function layout(js, surface, phone) {
  const box = await js(`(() => { const el = $q('${surface}'); const r = el.getBoundingClientRect();
    return { wide: el.scrollWidth - el.clientWidth, left: r.left, right: r.right, vw: innerWidth,
      page: document.documentElement.scrollWidth - innerWidth, shown: el.offsetWidth > 0 }; })()`);
  assert.ok(box.shown && box.wide <= 1 && box.left >= -1 && box.right <= box.vw + 1 && box.page <= 1,
    surface + ' ' + JSON.stringify(box));
  if (phone) assert.deepEqual(await js(`$all('${surface} :is(${CONTROLS})').filter(b => b.offsetWidth && b.offsetHeight < 44)
    .map(b => b.outerHTML.slice(0, 120))`), []);
}

async function exercise(cdp, phone) {
  const view = await openPage(cdp, phone ? { phone, width: 390, height: 844 } : { phone, width: 1366, height: 768 });
  const { js, send, key, activate, shot } = view;
  const list = phone ? '#pulse-browser-work' : '#ide-browser-work';
  const text = sel => js(`$q('${sel}')?.innerText || ''`);
  const calls = () => js('calls.length');
  const strip = '#chat-browser-work';
  try {
    if (!phone) await js(`$q('#ide-status-release').click()`);

    // Older Hub (no field), null and an empty list: no card, no row, no control. Speed is unchanged.
    for (const value of ['undefined', 'null', '[]']) {
      await js(`setWork(${value})`);
      assert.equal(await js(`$all('.bw-activity, .bw-thread, [data-bw-act]').length`), 0, value);
      assert.ok(await js(`!$q('${strip}') || $q('${strip}').hidden`), value);
    }
    assert.match(await js(`$q('${phone ? '#pulse-release-line-card' : '#ide-pwa-speed'} .speed-button').textContent`), /^PWA Speed - /);

    // Partial: one waiting, one working in another conversation, one independent suite that cannot be cancelled.
    await js(`setWork([
      job('job-a', 'queued', { reason: 'ISABI is measuring release speed' }),
      job('job-b', 'working', { threadId: 'thread-2', kind: 'signed', reason: 'Reading the December statement' }),
      job('job-c', 'opening', { threadId: '', kind: 'suite', cancellable: false })])`);
    const activity = await text(list);
    assert.match(activity, /Browser work[\s\S]*2 working · 1 waiting/);
    assert.match(activity, /Signed-in browser task[\s\S]*Invoice lookup[\s\S]*Reading the December statement[\s\S]*Running 2 min/);
    assert.match(activity, /Browser suite[\s\S]*Independent task[\s\S]*This step cannot be cancelled\./);
    assert.match(activity, /Public browser task[\s\S]*Checkout check[\s\S]*ISABI is measuring release speed[\s\S]*Waiting 2 min/);
    assert.deepEqual(await js(`$all('${list} [data-bw-act]').map(b => b.dataset.bwAct + ':' + b.dataset.bwId).sort()`),
      ['cancel:job-a', 'cancel:job-b']);
    assert.deepEqual(await js(`$all('${list} [data-open-chat]').map(b => b.dataset.openChat).sort()`), ['thread-1', 'thread-2']);
    // Nothing offers a retry, a resume or a second way to start work.
    assert.equal(await js(`$all('.bw-job button').filter(b => /retry|resume|again|start/i.test(b.textContent)).length`), 0);
    await layout(js, list, phone);
    await shot((phone ? 'phone' : 'desktop') + '-activity');

    // PWA Speed shows the same counts as one line and keeps its own controls. No browser task control inside it.
    await js(`audit.rev++; audit.run = { id: 'redacted-nine', total: 9, done: 0, startedAt: Date.now() - 306000,
      waiting: 'Another browser suite is running', remaining: audit.dueNow, prepared: { verified: 8, changing: 1 } }; setWork(work.jobs)`);
    await js(`$q('${phone ? '#pulse-release-line-card' : '#ide-pwa-speed'} .speed-button').click()`);
    for (let i = 0; i < 40 && !(await js('speedCalls.length')); i++) await new Promise(r => setTimeout(r, 25));
    const speed = () => text('#speed-body');
    assert.equal(await js(`$q('#speed-body h2').innerText`), 'Checking 9 apps · 8 ready, 1 updating');
    assert.match(await speed(), /Browser work on this PC · 2 working · 1 waiting/);
    assert.match(await speed(), /Ready means the build is verified\. No app has been timed yet\. The updating app is timed after its release settles\./);
    assert.match(await speed(), /Queued for 5 min/);
    assert.doesNotMatch(await speed(), /0 of|measured|finished/);
    assert.equal(await js(`$q('#speed-body progress')`), null);
    assert.equal(await js(`$all('#pwa-speed [data-bw-act], #pwa-speed .bw-job').length`), 0);
    assert.deepEqual(await js(`[$all('#pwa-speed [data-speed="cancel"]').length, $q('#speed-body .speed-primary').innerText]`),
      [1, 'Continue in background']);
    await layout(js, '#speed-scroll', false);
    await shot((phone ? 'phone' : 'desktop') + '-speed');
    // Counts that do not fit the batch are not shown as readiness.
    await js(`audit.rev++; audit.run.prepared = { verified: 9, changing: 1 }; pushState()`);
    assert.equal(await js(`$q('#speed-body h2').innerText`), '9 apps queued');
    assert.doesNotMatch(await speed(), /Ready means|ready,/);
    // Preparation never moves the progress bar: three timed apps stay three.
    await js(`audit.rev++; Object.assign(audit.run, { done: 3, current: '', remaining: audit.dueNow.slice(3), prepared: { verified: 5, changing: 1 } }); pushState()`);
    assert.equal(await js(`$q('#speed-body h2').innerText`), 'Waiting to resume');
    assert.match(await speed(), /3 of 9 finished[\s\S]*Still to time · 5 ready · 1 updating\./);
    assert.deepEqual(await js(`[$q('#speed-body progress').value, $q('#speed-body progress').max]`), [3, 9]);
    // The line follows the clock too: a task that goes stale leaves the live counts with no new report.
    await js(`window.first = work.jobs; setWork([job('job-z', 'working', { updatedAt: Date.now() - 29300 })])`);
    assert.match(await speed(), /Browser work on this PC · 1 working/);
    for (let i = 0; i < 60 && /Browser work on this PC/.test(await speed()); i++) await new Promise(r => setTimeout(r, 50));
    assert.doesNotMatch(await speed(), /Browser work on this PC/);
    await js(`$q('[data-speed="close"]').click(); audit.rev++; audit.run = null;
      setWork(first.map(j => ({ ...j, updatedAt: Date.now() })))`);
    assert.equal(await calls(), 0);

    // The conversation that asked: one row, its own job only, folded and opened without sending anything.
    if (!phone) await js(`if ($q('#ide-sec-release').hidden) $q('#ide-status-release').click()`);
    await activate(`${list} [data-open-chat="thread-1"]`);
    for (let i = 0; i < 40 && !(await js(`$q('${strip} .bw-thread')?.offsetWidth > 0`)); i++) await new Promise(r => setTimeout(r, 25));
    assert.equal(await js('__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId'), 'thread-1');
    assert.deepEqual(await js(`[$all('${strip} .bw-thread').length, $q('${strip} .bw-thread').open, $all('${strip} .bw-job').map(j => j.dataset.bwJob).join()]`),
      [1, true, 'job-a']);
    const showReview = status => js(`(() => {
      const row = __theoTestWs.getState().rows.find(r => r.id === 'thread-1');
      row.planReview = ${JSON.stringify(status)};
      __theoTestWs.renderAll();
      const notice = $q('#composer-plan-review');
      return notice?.offsetHeight ? notice.textContent : '';
    })()`);
    assert.equal(await showReview('Recheck the plan before execution'), 'Recheck the plan before execution');
    assert.equal(await showReview('Planning checks passed 11/11 \u00b7 Execution verification pending'), '');
    assert.equal(await showReview('Planning checks passed 11/11 \u00b7 2 worker links verified'), '');
    assert.equal(await showReview('Draft \u00b7 plan changed'), 'Draft \u00b7 plan changed');
    await showReview('');
    const toggleY = () => js(`$q('${strip} summary').getBoundingClientRect().top`);
    const openY = await toggleY();
    // The bottom and right borders form the chevron. Track where their corner points.
    const pointsUp = () => js(`(() => {
      const style = getComputedStyle($q('${strip} summary'), '::after');
      const rotation = new DOMMatrix(style.transform);
      return rotation.b + rotation.d < 0;
    })()`);
    assert.equal(await pointsUp(), true, 'open arrow points up at the findings');
    assert.ok(await js(`$q('${strip} .bw-job').getBoundingClientRect().top`) < openY);
    // Keep the task and status visible in both states.
    assert.match(await text(strip + ' summary'), /Public page check\s*Waiting/);
    assert.equal(await js(`$all('${strip} [data-open-chat]').length`), 0);
    assert.deepEqual(await js(`$all('${strip} [data-bw-act]').map(b => b.dataset.bwAct)`), ['cancel', 'keep']);
    await layout(js, strip, phone);
    await shot((phone ? 'phone' : 'desktop') + '-thread');
    await activate(`${strip} [data-bw-act="keep"]`);
    assert.deepEqual(await js(`[$q('${strip} .bw-thread').open, $q('${strip}').hidden, document.activeElement.tagName]`), [false, false, 'SUMMARY']);
    assert.ok(Math.abs(await toggleY() - openY) < 1, 'folding leaves the title in place');
    assert.equal(await pointsUp(), false, 'folded arrow points down');
    assert.equal(await js(`$q('${strip} [data-bw-act="keep"]').checkVisibility()`), false);
    assert.match(await text(strip + ' summary'), /Public page check\s*Waiting\s*ISABI is measuring release speed/);
    await js('setWork(work.jobs)');
    assert.equal(await js(`$q('${strip} .bw-thread').open`), false, 'a new snapshot leaves hidden progress hidden');
    await activate(`${strip} summary`);
    assert.equal(await js(`$q('${strip} .bw-thread').open`), true);
    await js('setWork(work.jobs)');
    assert.equal(await js(`$q('${strip} .bw-thread').open`), true);
    assert.equal(await calls(), 0);

    // Cancel: one live command for that one ID. A second press while it is in flight sends nothing.
    await js(`window.mode = 'hold'`);
    await activate(`${strip} [data-bw-act="cancel"]`);
    assert.deepEqual(await js(`(() => { const b = $q('${strip} [data-bw-act="cancel"]');
      return [b.textContent, b.getAttribute('aria-disabled'), document.activeElement === b]; })()`), ['Cancelling…', 'true', true]);
    await activate(`${strip} [data-bw-act="cancel"]`);
    assert.deepEqual(await js('calls'), [{ targetDeviceId: 'theo-laptop', action: 'cancel', id: 'job-a', keys: await js('calls[0].keys') }]);
    assert.match(await js('calls[0].keys'), /^action,(createdAt,)?id(,requestId)?$/);
    await js(`window.mode = 'ok'; release(); new Promise(resolve => setTimeout(resolve, 60))`);
    assert.match(await text(strip), /Cancelled[\s\S]*Cancelled by the owner/);
    assert.deepEqual(await js(`$all('${strip} [data-bw-act]').map(b => b.dataset.bwAct)`), ['dismiss']);
    assert.deepEqual(await js(`work.jobs.map(j => j.state)`), ['cancelled', 'working', 'opening'], 'only the chosen job');
    // An older snapshot still in flight must not bring the cancelled job back to life.
    await js(`__theoTestWs.getState().browserWork = { deviceId: 'theo-laptop', jobs: [job('job-a', 'queued', { updatedAt: Date.now() - 5000 })] };
      __theoTestWs.renderAll()`);
    assert.match(await text(strip + ' .bw-sum-text'), /^Cancelled$/);
    await js('setWork(work.jobs)');
    await activate(`${strip} [data-bw-act="dismiss"]`);
    assert.ok(await js(`$q('${strip}').hidden && !$q('${strip} .bw-job')`));
    if (!phone) assert.equal(await js('document.activeElement.id'), 'composer-input');
    assert.equal(await calls(), 1);

    // Denied: the PC's reason is shown without the address it carried, and the owner may try again by hand.
    await js(`window.mode = 'deny'; setWork([job('job-d', 'working', { reason: 'Comparing two pages' })])`);
    await activate(`${strip} [data-bw-act="cancel"]`);
    assert.match(await text(strip), /Working[\s\S]*Not cancelled\. Already finishing at \[link removed\]/);
    assert.doesNotMatch(await text(strip), /private\.example|secret123/);
    assert.equal(await js(`$q('${strip} [data-bw-act="cancel"]').getAttribute('aria-disabled')`), null);
    // No reply: nothing is assumed and nothing is sent again by itself.
    await js(`window.mode = 'drop'`);
    await activate(`${strip} [data-bw-act="cancel"]`);
    assert.match(await text(strip), /Working[\s\S]*No confirmation from the PC\. Check the status here before trying again\./);
    // A reply from another PC confirms nothing.
    await js(`window.mode = 'wrong'`);
    await activate(`${strip} [data-bw-act="cancel"]`);
    assert.match(await text(strip), /Working[\s\S]*No confirmation from the PC/);
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await js('calls.slice(1).map(c => c.action + ":" + c.id)'), ['cancel:job-d', 'cancel:job-d', 'cancel:job-d']);

    // Stale after 30 s without an update: controls pause, a press sends nothing, the clock stops.
    await js(`window.mode = 'ok'; setWork([job('job-e', 'working', { updatedAt: Date.now() - 95000, startedAt: Date.now() - 215000 })])`);
    assert.match(await text(strip), /Stale[\s\S]*No update for 1 min · Ran 2 min before that[\s\S]*Controls are paused until it does\./);
    assert.equal(await js(`$q('${strip} [data-bw-act="cancel"]').getAttribute('aria-disabled')`), 'true');
    await activate(`${strip} [data-bw-act="cancel"]`);
    assert.equal(await calls(), 4);
    // The row turns stale by the clock, with no new snapshot.
    await js(`setWork([job('job-f', 'working', { updatedAt: Date.now() - 29300 })])`);
    assert.equal(await js(`$q('${strip} .bw-job').dataset.bwState`), 'working');
    for (let i = 0; i < 60 && (await js(`$q('${strip} .bw-job').dataset.bwState`)) !== 'stale'; i++) await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(await js(`[$q('${strip} .bw-job').dataset.bwState, $q('${strip} [data-bw-act="cancel"]').getAttribute('aria-disabled')]`), ['stale', 'true']);
    // A PC clock far ahead of this device is not trusted either.
    await js(`setWork([job('job-g', 'working', { updatedAt: Date.now() + 120000 })])`);
    assert.match(await text(strip), /Stale[\s\S]*disagree on the time[\s\S]*Controls are paused until the times agree\./);
    assert.equal(await js(`$q('${strip} [data-bw-act="cancel"]').getAttribute('aria-disabled')`), 'true');
    // Offline: last known status, no control, and nothing is kept to send after the connection returns.
    await js(`setWork([job('job-h', 'working', {})])`);
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await js(`__theoTestWs.renderAll()`);
    assert.match(await text(strip), /Last known · Working[\s\S]*The PC is offline\. This is the last status it sent\./);
    await activate(`${strip} [data-bw-act="cancel"]`);
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await js(`setWork([job('job-h', 'working', {})])`);
    await new Promise(r => setTimeout(r, 200));
    assert.equal(await js(`$q('${strip} [data-bw-act="cancel"]').getAttribute('aria-disabled')`), null);
    assert.equal(await calls(), 4, 'no command was kept for later');

    // Finished work stays compact and can be cleared without opening the details.
    await js(`setWork([job('job-i', 'working', {})])`);
    await activate(`${strip} [data-bw-act="keep"]`);
    assert.equal(await js(`$q('${strip} .bw-thread').open`), false);
    await js(`setWork([job('job-i', 'completed', { reason: 'Both pages returned 200', cancellable: false })])`);
    assert.equal(await js(`$q('${strip} .bw-thread').open`), false);
    assert.match(await text(strip), /Completed[\s\S]*Both pages returned 200/);
    await activate(`${strip} summary`);
    assert.match(await text(strip), /Updated just now/);
    await js('setWork(work.jobs)');
    assert.equal(await js(`$q('${strip} .bw-thread').open`), true);
    await js(`setWork([job('job-t', 'working', {kind:'signed'})])`);
    await js(`setWork([job('job-t', 'completed', {kind:'signed'})])`);
    assert.equal(await js(`$q('${strip} .bw-thread').open`), false);
    assert.match(await text(strip), /Signed-in browser\s*Completed/);
    assert.ok(await js(`$q('${strip}').offsetHeight <= 48`));
    await layout(js, strip, phone);
    await shot((phone ? 'phone' : 'desktop') + '-completed');
    await activate(`${strip} [data-bw-act="dismiss"]`);
    assert.equal(await js(`$q('${strip}').hidden`), true);
    assert.equal(await calls(), 4);
    await js(`setWork([job('job-u', 'working'), job('job-v', 'working')])`);
    await activate(`${strip} [data-bw-act="keep"]`);
    await js(`setWork([job('job-u', 'working'), job('job-v', 'completed')])`);
    assert.equal(await js(`$q('${strip} .bw-thread').open`), false, 'one success keeps other progress hidden');
    await js(`setWork([job('job-u', 'failed')])`);
    assert.equal(await js(`$q('${strip}').hidden`), true);
    await js(`setWork([
      job('test-a','failed',{purpose:'test'}), job('check-b','failed',{purpose:'check'}),
      job('test-c','failed',{purpose:'test',resolved:true}), job('test-d','completed',{purpose:'test'}),
      job('other','failed',{purpose:'test',threadId:'thread-2'})])`);
    assert.equal(await js(`$q('${strip}').hidden`), true);
    const history = await js("fixtureS.browserWork.inspectorHtml('thread-1')");
    for (const label of ['Test failed','Check failed','Resolved by a later pass','Passed']) assert.ok(history.includes(label));
    assert.doesNotMatch(history,/other|uncertain|receipt|needs attention/i);
    await js(`fixtureS.prefs.inspectorOpen=true; fixtureS.prefs.inspectorTab='tasks'; __theoTestWs.renderAll()`);
    assert.match(await text('#ide-inspector-body'), /Resolved by a later pass/);
    await js(`fixtureS.prefs.inspectorOpen=false; __theoTestWs.renderAll()`);
    assert.equal(await js("fixtureS.browserWork.activityHtml('ide')"), '');
    await js(`setWork([job('test-a','failed',{purpose:'test'}),
      job('payment','uncertain',{kind:'signed',purpose:'payment',reason:'Check the receipt before retrying'})])`);
    assert.match(await text(strip),/Payment confirmation unavailable[\s\S]*Check your payment history/);
    assert.doesNotMatch(await text(strip),/receipt|Test failed/);
    await layout(js, strip, phone);
    // Uncertain, interrupted, failed and a state this build does not know: words only, never a retry or resume.
    await js(`setWork([
      job('job-j', 'uncertain', { kind: 'signed', reason: 'The save reply was lost' }),
      job('job-k', 'interrupted', { reason: 'The PC restarted' }),
      job('job-l', 'failed', { reason: 'Page did not load' }),
      job('job-m', 'paused_signin', {})])`);
    const ended = await text(strip);
    assert.match(ended, /Browser work\s*2 need attention/);
    assert.match(ended, /Outcome uncertain[\s\S]*The save reply was lost[\s\S]*Check the receipt before trying again\./);
    assert.doesNotMatch(ended, /Interrupted|Page did not load/);
    const stopped = await js("fixtureS.browserWork.inspectorHtml('thread-1')");
    assert.match(stopped, /Interrupted[\s\S]*The PC restarted/);
    assert.match(stopped, /Failed[\s\S]*Page did not load/);
    assert.match(ended, /Status unknown/);
    assert.deepEqual(await js(`$all('${strip} [data-bw-act]').map(b => b.dataset.bwAct + ':' + b.dataset.bwId)`),
      ['dismiss:job-j']);
    assert.equal(await js(`$all('.bw-job button').filter(b => /retry|resume|again|start/i.test(b.textContent)).length`), 0);
    await layout(js, strip, phone);
    await shot((phone ? 'phone' : 'desktop') + '-ended');

    // Text from the PC is text: no markup, no address, no local path. One ID listed twice cannot be cancelled.
    await js(`setWork([
      job('job-n', 'working', { reason: '<img src=x onerror=failures.push(1)> see https://isabisystems.com/pay/portal?token=secret123 and C:\\\\Users\\\\owner\\\\Downloads\\\\statement.pdf' }),
      job('job-o', 'working', {}), job('job-o', 'queued', {})])`);
    assert.equal(await js(`$all('${strip} img, ${strip} a').length`), 0);
    assert.match(await text(strip), /<img src=x onerror=failures\.push\(1\)> see \[link removed\] and \[path removed\]/);
    assert.doesNotMatch(await text(strip), /secret123|isabisystems|owner|statement/);
    assert.equal(await js(`$all('${strip} .bw-job').length`), 2);
    assert.match(await text(strip + ' [data-bw-job="job-o"]'), /listed this task twice/);
    assert.equal(await js(`$q('${strip} [data-bw-job="job-o"] [data-bw-act="cancel"]').getAttribute('aria-disabled')`), 'true');
    await activate(`${strip} [data-bw-job="job-o"] [data-bw-act="cancel"]`);
    assert.equal(await calls(), 4);

    // A client whose transport has no cancel door shows status only.
    await js(`window.door = fixtureS.requestBrowserWork; fixtureS.requestBrowserWork = undefined; setWork([job('job-p', 'working', {})])`);
    assert.match(await text(strip), /Working/);
    assert.deepEqual(await js(`$all('${strip} [data-bw-act]').map(b => b.dataset.bwAct)`), ['keep']);
    assert.doesNotMatch(await text(strip), /cannot be cancelled/);
    await js(`fixtureS.requestBrowserWork = door`);

    // Narrow phone, and a desktop at 200% zoom (1280 x 900 has a 640 x 450 layout viewport).
    await js(`setWork([
      job('job-q', 'working', { reason: 'Checking checkout on a phone and a desktop layout with a long explanation that must wrap' }),
      job('job-r', 'queued', { kind: 'signed', reason: 'ISABI is measuring release speed' }),
      job('job-s', 'uncertain', { reason: 'The save reply was lost' })])`);
    if (phone) await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 1, mobile: true });
    else {
      await send('Emulation.setDeviceMetricsOverride', { width: 640, height: 450, deviceScaleFactor: 2, mobile: false });
      assert.deepEqual(await js('[innerWidth, innerHeight, devicePixelRatio]'), [640, 450, 2]);
    }
    await js(`__theoTestWs.renderAll(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
    await layout(js, strip, phone);
    const fit = await js(`(() => { const s = $q('${strip}').getBoundingClientRect(), c = $q('#composer-input').getBoundingClientRect();
      return { strip: s.height, limit: innerHeight * 0.34, top: s.top, composerBottom: c.bottom, composerHeight: c.height, vh: innerHeight }; })()`);
    assert.ok(fit.strip <= fit.limit + 1 && fit.top >= 0 && fit.composerHeight > 0 && fit.composerBottom <= fit.vh + 1, JSON.stringify(fit));
    // Keyboard reaches every control of the row in order, and the last row can be scrolled into view.
    if (!phone) {
      await js(`$q('${strip} summary').focus()`);
      const seen = [];
      for (let i = 0; i < 6; i++) {
        await key('Tab', 'Tab', 9);
        seen.push(await js(`document.activeElement.closest('${strip}') ? (document.activeElement.dataset.bwAct || '') + ':' + (document.activeElement.dataset.bwId || '') : 'out'`));
      }
      assert.deepEqual(seen.slice(0, 4), ['dismiss:job-s', 'cancel:job-q', 'cancel:job-r', 'keep:thread-1']);
      // The focused control shows the focus ring and sits inside the scrolled row.
      await js(`$q('${strip} summary').focus()`);
      for (let i = 0; i < 4; i++) await key('Tab', 'Tab', 9);
      const ring = await js(`(() => { const b = document.activeElement, r = b.getBoundingClientRect(), s = $q('${strip}').getBoundingClientRect();
        const c = getComputedStyle(b); return { act: b.dataset.bwAct, style: c.outlineStyle, width: c.outlineWidth,
          inside: r.top >= s.top - 1 && r.bottom <= s.bottom + 1 }; })()`);
      assert.deepEqual(ring, { act: 'keep', style: 'solid', width: '2px', inside: true });
      // Scrolled to the end, the fold control is still in view.
      assert.ok(await js(`(() => { const s = $q('${strip}'), f = $q('${strip} summary').getBoundingClientRect(), r = s.getBoundingClientRect();
        const b = document.activeElement.getBoundingClientRect();
        return b.bottom <= f.top + 1 && Math.abs(f.bottom - r.bottom) < 1; })()`));
    }
    await shot(phone ? 'phone-320' : 'desktop-zoom-200');
    if (phone) {
      await js(`$q('[data-phone-go="pulse"]').click(); __theoTestWs.renderAll()`);
      await layout(js, list, true);
      await shot('phone-320-pulse');
    } else {
      await js(`if ($q('#ide-sec-release').hidden) $q('#ide-status-release').click()`);
      if (await js(`$q('${list}')?.offsetWidth > 0`)) await layout(js, list, false);
    }
    assert.equal(await calls(), 4);
    assert.deepEqual(await js('failures'), []);
    assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
    return view.standIn;
  } finally { await view.page.close(); }
}

test('Browser work views with a simulated Hub', async t => {
  const browser = await openGateBrowserSession({ label: 'theo-browser-work-ui' });
  try {
    let standIn;
    await t.test('desktop: release popover, conversation row, keyboard and 200% zoom', async () => { standIn = await exercise(browser.cdp, false); });
    await t.test('phone: Pulse card, conversation row, touch and 320px', async () => { standIn = await exercise(browser.cdp, true); });
    t.diagnostic(standIn ? 'transport door: stand-in (js/transport.js has no requestBrowserWork yet)' : 'transport door: js/transport.js');
  } finally { await browser.close(); }
});
