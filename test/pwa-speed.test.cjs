'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { openGateBrowserSession, openIsolatedPageTarget } = require('../scripts/_gate_browser.cjs');

// Installed before the actual shell. All sockets are in-memory and the page
// can read only local assets. No real account, scan, session or release.
function fixture() {
  window.failures = [];
  window.addEventListener('error', e => failures.push(e.error?.stack || e.message));
  window.addEventListener('unhandledrejection', e => failures.push(e.reason?.stack || String(e.reason)));
  localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'pulse', edgeAccessKey: 'fixture' }));
  window.__THEO_ALLOW_MOCK_WS = true;
  window.__THEO_MOCK_BRIDGE_TOKEN = 'fixture';
  const device = { id: 'theo-laptop', name: 'Speed host' };
  const last = { date: '2026-12-15', result: 'healthy', text: 'Opened safely' };
  const row = (app, group, mode = 'auto') => ({
    app, label: app, group, mode, last, archived: app === 'Vault',
    reason: { text: 'Usage unknown' }, nextDate: group === 'excluded' ? '' : '2026-12-19',
    history: [{ date: last.date, result: last.result, fix: { beforeMs: 2100, afterMs: 850 },
      actions: [{ label: 'Opening', profile: 'phone', ms: 850, usualMs: 900 }] }]
  });
  const audit = window.audit = {
    deviceId: device.id, rev: 1, schedule: { time: '', nextAt: 0 }, status: { text: 'Choose time' },
    counts: { due: 1, later: 1, excluded: 2, unchecked: 1 },
    apps: [row('THEO','due'), row('Planner','later','weekly'), row('Fitness','excluded','disabled'), row('Vault','excluded')],
    lastRun: { date: '2026-12-18', completed: 1, total: 2, unchecked: [{ app: 'Planner', reason: '<img src=x> deployment' }] }
  };
  audit.apps[1].investigation = { status: 'sent', threadId: 'thread-1' };
  const snapshot = () => ({ device, rows: [], generatedAt: Date.now(), pwaAudit: window.omitSpeed ? undefined : audit });
  window.calls = [];
  window.WebSocket = class extends EventTarget {
    constructor() {
      super();
      this.readyState = 1;
      window.pushAudit = () => this.reply({ type: 'state', state: snapshot() });
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    reply(frame) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) })); }
    send(raw) {
      const frame = JSON.parse(raw);
      if (frame.type === 'auth') this.reply({ type: 'auth_ok', device, state: snapshot() });
      if (frame.cmd?.type !== 'pwaAudit') return;
      calls.push(frame);
      const c = frame.cmd.command;
      const result = { ok: true, deviceId: device.id, pwaAudit: audit };
      const schedule = { time: c.time, nextAt: Date.UTC(2026, 11, 19, 19, 30) };
      if (c.action === 'preview') {
        result.preview = { schedule, counts: audit.counts, apps: audit.apps.map(r =>
          r.app === c.app ? { ...r, mode: c.mode, build: { deferredTo: '2027-01-15' } } : r) };
      } else if (c.action !== 'state') {
        if (window.drop) return this.reply({ type: 'rpc_res', reqId: frame.reqId, error: 'private error' });
        audit.rev++;
        if (c.action === 'setTime') {
          audit.schedule = schedule;
          audit.status.text = 'Daily ' + c.time;
          result.note = 'tomorrow';
        }
        if (c.action === 'setMode') audit.apps.find(r => r.app === c.app).mode = c.mode;
        if (c.action === 'pause') audit.schedule.paused = true;
        if (c.action === 'resume') audit.schedule.paused = false;
        if (c.action === 'skipNext') audit.schedule.skipDate = c.skip ? '2026-12-19' : '';
        if (c.action === 'investigate') audit.apps[0].investigation = { threadId: 'thread-1', status: 'sent' };
      }
      this.reply({ type: 'rpc_res', reqId: frame.reqId, result });
    }
    close() { this.readyState = 3; }
  };
  window.$q = sel => document.querySelector(sel);
  window.act = name => $q('[data-speed="' + name + '"]').click();
  window.change = (sel, value) => {
    const el = $q(sel);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
}

async function exercise(cdp, phone) {
  const page = await openIsolatedPageTarget(cdp);
  const send = (method, params) => cdp.send(method, params, page.sessionId);
  const js = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(expression + ' ' + r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  try {
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixture + ')()' });
    await send('Emulation.setDeviceMetricsOverride', {
      width: phone ? 390 : 1366, height: phone ? 844 : 768, mobile: phone, deviceScaleFactor: 1
    });
    if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await send('Page.navigate', { url: pathToFileURL(path.resolve(__dirname, '../index.html')).href });
    for (let i = 0; i < 100 && !(await js('!!window.__theoTestWs')); i++) await new Promise(r => setTimeout(r, 50));
    await js(`window.omitSpeed = ${!phone}; __theoTestWs.connectLocalWs('http://fixture.invalid')`);
    if (phone) await js(`$q('[data-phone-go="pulse"]').click()`);
    await js('__theoTestWs.renderAll()');
    assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
    const trigger = (phone ? '#pulse-release-line-card' : '#ide-pwa-speed') + ' .speed-button';
    if (!phone) await js(`$q('#ide-status-release').click()`);
    assert.equal(await js(`$q('${trigger}')?.textContent`), phone ? 'PWA Speed - Choose time' : 'PWA Speed - Connect');
    const point = await js(`(() => { const b = $q('${trigger}'); b.scrollIntoView({block:'center'});
      const r = b.getBoundingClientRect(); return { x: r.x+r.width/2, y: r.y+r.height/2, w: r.width }; })()`);
    assert.ok(point.w > 0, JSON.stringify(point));
    if (phone) {
      await send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x:point.x,y:point.y}] });
      await send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else {
      await js(`$q('${trigger}').focus()`);
      for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent', {
        type, key:'Enter', code:'Enter', windowsVirtualKeyCode:13, text: type === 'keyDown' ? '\r' : ''
      });
    }
    for (let i=0; i<30 && !(await js('calls.length')); i++) await new Promise(r=>setTimeout(r,30));
    assert.deepEqual(await js('calls.map(f=>f.cmd.command.action)'), ['state'],
      await js(`JSON.stringify({errors:failures, focus:document.activeElement.outerHTML.slice(0,150),
        open:$q('#pwa-speed').open, message:$q('#speed-feedback').innerText})`));
    assert.equal(await js(`$q('#speed-time').value`), '');
    assert.ok(await js(`$q('[data-scope="apps"]').offsetWidth > 0`));
    await js('window.omitSpeed=false');
    await js("act('close')");
    if (phone) {
      await js(`$q('.mobile-topbar .phone-menu-trigger').click(); $q('#phone-menu[open] [data-phone-speed]').click()`);
      assert.equal(await js(`$q('#phone-menu').open`), false);
    } else {
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'k', ctrlKey:true, bubbles:true}));
        change('#cmd-input','PWA Speed')`);
      for (let i=0; i<30 && !(await js(`!!$q('[data-cmd-act="pwa-speed"]')`)); i++) await new Promise(r=>setTimeout(r,30));
      await js(`$q('[data-cmd-act="pwa-speed"]').click()`);
    }
    assert.equal(await js(`$q('#pwa-speed').open`), true);
    assert.deepEqual(await js('calls.map(f=>f.cmd.command.action)'), ['state','state']);
    assert.equal(await js(`$q('#speed-body img')`), null);
    await js(`change('#speed-time','21:30')`);
    assert.match(await js(`$q('.speed-edit').textContent`), /19 Dec 2026.*21:30/);
    assert.equal(await js('audit.schedule.time'), '');
    await js(`window.drop=true; act('save')`);
    assert.match(await js(`$q('#speed-feedback').textContent`), /Pending.*No confirmation/);
    await js(`act('close'); pushAudit(); $q('${trigger}').click()`);
    assert.equal(await js(`$q('#speed-time').value`), '21:30');
    await js(`window.drop=false; act('retry')`);
    assert.equal(await js(`new Set(calls.filter(f=>f.cmd.command.action==='setTime').map(f=>f.cmd.command.requestId)).size`), 1);
    assert.match(await js(`$q('${trigger}').textContent`), /Daily 21:30/);
    assert.match(await js(`$q('#speed-feedback').textContent`), /tomorrow/);
    for (const action of ['pause','resume','skipNext','skipNext']) await js(`act('${action}')`);
    assert.deepEqual(await js(`calls.slice(-2).map(f=>f.cmd.command.skip)`), [true,false]);
    await js(`audit.rev++; audit.status.text='Scanning 1 of 2';
      audit.run={current:'THEO', remaining:['Planner'], total:2, done:0}; pushAudit()`);
    assert.match(await js(`$q('[data-dp-key="progress"]').innerText`), /Scanning 1 of 2.*THEO[\s\S]*Planner/);
    assert.equal(await js(`$q('#pwa-speed progress').max`), 2);
    assert.equal(await js(`$q('[data-speed="start"]')`), null);
    await js(`audit.rev++; audit.status.text='1 app slow'; audit.run=null;
      audit.apps[1].problems=[{label:'First open', profile:'phone', ms:3100, usualMs:900, lostMs:2200}]; pushAudit()`);
    assert.match(await js(`$q('[data-dp-key="issues"]').innerText`), /First open.*2.2 s lost/);
    await js(`document.querySelectorAll('#speed-body details').forEach(d=>d.open=true); change('[data-mode="Planner"]','monthly')`);
    assert.match(await js(`$q('.speed-edit').innerText`), /Update deferred to 2027-01-15/);
    await js(`act('save')`);
    assert.equal(await js('audit.apps[1].mode'), 'monthly');
    assert.match(await js(`$q('[data-dp-key="app-Planner"]').innerText`), /2026-12-15.*healthy/);
    assert.match(await js(`$q('#speed-body').innerText`), /Fixed 2.1 s → 850 ms/);
    await js(`$q('[data-scope="all"]').click()`);
    const manual = await js(`$q('[data-dp-key="run"]').innerText`);
    assert.match(manual, /THEO, Planner, Fitness/);
    assert.doesNotMatch(manual, /Vault/);
    await js(`act('start')`);
    assert.equal(await js('calls.at(-1).cmd.command.scope'), 'all');
    await js(`$q('[data-scope="apps"]').click(); $q('[data-choose="Fitness"]').click(); act('start')`);
    assert.deepEqual(await js('calls.at(-1).cmd.command.apps'), ['Fitness']);
    await js(`act('unchecked')`);
    assert.equal(await js('calls.at(-1).cmd.command.scope'), 'unchecked');
    await js(`change('#speed-app','Fitness'); change('#speed-symptom','typing'); change('#speed-note','slow keys'); act('report')`);
    assert.deepEqual(await js(`['action','app','symptom','note'].map(k=>calls.at(-1).cmd.command[k])`),
      ['report','Fitness','typing','slow keys']);
    assert.ok(await js(`$q('#speed-body').scrollWidth <= $q('#speed-body').clientWidth`));
    await js(`act('investigate')`);
    assert.equal(await js('calls.at(-1).cmd.command.app'), 'THEO');
    assert.ok(await js(`calls.every(f=>f.type==='rpc_cmd' && f.targetDeviceId==='theo-laptop' && f.cmd.targetDeviceId===f.targetDeviceId &&
      f.cmd.command.requestId.length===36 && f.cmd.command.createdAt>0)`));
    await js(`$q('[data-dp-key="app-THEO"] [data-ide-open-session="thread-1"]').click()`);
    assert.equal(await js(`$q('#pwa-speed').open`), false);
    assert.equal(await js('__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId'), 'thread-1');
    assert.deepEqual(await js('failures'), []);
    assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
  } finally { await page.close(); }
}

test('PWA Speed with a simulated Hub', async t => {
  const browser = await openGateBrowserSession({ label: 'theo-pwa-speed' });
  try {
    await t.test('desktop release popover and keyboard', () => exercise(browser.cdp, false));
    await t.test('phone Pulse card and touch', () => exercise(browser.cdp, true));
  } finally { await browser.close(); }
});
