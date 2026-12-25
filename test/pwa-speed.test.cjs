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
  audit.apps[1].investigation = { id: 'existing', status: 'sent', threadId: 'thread-1' };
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
      if (c.action === 'state' && window.probe) result.availability = window.probe;
      const schedule = { time: c.time, nextAt: Date.UTC(2026, 11, 19, 19, 30) };
      if (window.disconnected) return this.reply({ type: 'rpc_res', reqId: frame.reqId, error: 'offline' });
      if (window.oldReply && c.action !== 'state') {
        result.pwaAudit = { ...audit, rev: audit.rev - 1 };
      } else if (window.conflict && c.action !== 'state' && c.action !== 'preview') {
        audit.rev++;
        audit.dueNow = audit.enablePreview.apps = ['command'];
        Object.assign(result, { ok: false, code: 'stale_preview', error: 'Review the revised list.' });
      } else if (c.action === 'preview') {
        result.preview = { schedule, counts: audit.counts, apps: audit.apps.map(r =>
          r.app === c.app ? { ...r, mode: c.mode, build: { deferredTo: '2027-01-15' } } : r) };
        if (audit.enablePreview && c.time) result.preview.enablePreview = { ...audit.enablePreview, ...schedule };
      } else if (c.action !== 'state') {
        if (window.drop) return this.reply({ type: 'rpc_res', reqId: frame.reqId, error: 'private error' });
        audit.rev++;
        if (c.action === 'enable') {
          audit.schedule = schedule;
          audit.enablePreview = null;
          audit.run = { total: c.apps.length, done: 0, waiting: 'Quiet Host', recheckAt: schedule.nextAt, remaining: c.apps };
        }
        if (c.action === 'setArchived') audit.apps.find(r => r.app === c.app).archived = c.archived;
        if (c.action === 'cancel') audit.run = null;
        const app = audit.apps.find(r => r.app === c.app);
        if (c.action === 'report' && app?.investigation) {
          const reportId = 'report-' + audit.rev;
          const investigationId = app.investigation.id;
          const delivery = !audit.capabilities ? {} : window.savedOnly ? { saved: true, followUp: null } :
            { saved: false, followUp: { kind: 'report', status: 'queued', reportId, app: c.app } };
          (audit.reports ||= []).unshift({ id: reportId, app: c.app, symptom: c.symptom, note: c.note,
            investigationId, runId: '', ...delivery });
          Object.assign(result, { already: true, changed: true, reportId, investigationId, ...delivery });
        }
        if (c.action === 'setTime') {
          audit.schedule = schedule;
          audit.status.text = 'Daily ' + c.time;
          result.note = 'tomorrow';
        }
        if (c.action === 'setMode') audit.apps.find(r => r.app === c.app).mode = c.mode;
        if (c.action === 'pause') audit.schedule.paused = true;
        if (c.action === 'resume') audit.schedule.paused = false;
        if (c.action === 'skipNext') audit.schedule.skipDate = c.skip ? '2026-12-19' : '';
        if (c.action === 'investigate' && app.investigation) {
          const report = audit.reports.find(r => r.investigationId === app.investigation.id && r.followUp?.status === 'blocked');
          if (report) report.followUp.status = 'queued';
          app.blocker = '';
          Object.assign(result, { already: true, changed: !!report, investigationId: app.investigation.id });
        } else if (c.action === 'investigate') app.investigation = { threadId: 'thread-1', status: 'sent' };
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

async function exercise(cdp, phone, automatic = false) {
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
    await send('Page.navigate', { url: pathToFileURL(path.resolve(__dirname, '../index.html')).href +
      (automatic ? '?tab=pulse&speed=command' : '') });
    for (let i = 0; i < 100 && !(await js('!!window.__theoTestWs')); i++) await new Promise(r => setTimeout(r, 50));
    await js(`window.omitSpeed = ${automatic || !phone}; __theoTestWs.connectLocalWs('http://fixture.invalid')`);
    if (phone) await js(`$q('[data-phone-go="pulse"]').click()`);
    await js('__theoTestWs.renderAll()');
    assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
    if (automatic) return await exerciseAutomatic({ js, send, phone });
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
    assert.equal(await js(`$q('[data-speed="enable"]')`), null);
    assert.ok(await js(`$q('[data-speed="manual"]').offsetWidth > 0`));
    await js('window.omitSpeed=false');
    await js("act('close')");
    if (phone) {
      await js(`$q('.mobile-topbar .phone-menu-trigger').click(); $q('#phone-menu[open] [data-phone-go="analytics"]').click()`);
      await js(`(() => {
        $q('#settings-diagnostics > summary').click();
        const speed = $q('#settings-diagnostics[open] [data-open-pwa-speed]');
        if (speed.offsetWidth) speed.click();
      })()`);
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
    await js(`act('settings')`);
    assert.equal(await js(`$q('#speed-time').value`), '');
    await js(`change('#speed-time','21:30')`);
    assert.match(await js(`$q('.speed-edit').textContent`), /19 Dec 2026.*9:30 PM/);
    assert.equal(await js('audit.schedule.time'), '');
    await js(`window.drop=true; act('save')`);
    assert.match(await js(`$q('#speed-feedback').textContent`), /Pending.*No confirmation/);
    await js(`act('close'); pushAudit()`);
    if (phone) {
      await js(`$q('.mobile-topbar .phone-menu-trigger').click(); $q('#phone-menu[open] [data-phone-go="pulse"]').click()`);
      assert.ok(await js(`$q('${trigger}').offsetWidth > 0`));
    }
    await js(`$q('${trigger}').click()`);
    assert.equal(await js(`$q('#speed-time').value`), '21:30');
    await js(`window.drop=false; act('retry')`);
    assert.equal(await js(`new Set(calls.filter(f=>f.cmd.command.action==='setTime').map(f=>f.cmd.command.requestId)).size`), 1);
    assert.match(await js(`$q('${trigger}').textContent`), /Daily 21:30/);
    assert.match(await js(`$q('#speed-feedback').textContent`), /tomorrow/);
    for (const action of ['pause','resume','skipNext','skipNext']) await js(`act('${action}')`);
    assert.deepEqual(await js(`calls.slice(-2).map(f=>f.cmd.command.skip)`), [true,false]);
    await js(`act('back'); audit.rev++; audit.status.text='Scanning 1 of 2';
      audit.run={current:'THEO', remaining:['Planner'], total:2, done:0}; pushAudit()`);
    assert.match(await js(`$q('[data-dp-key="progress"]').innerText`), /Checking THEO.*0 of 2[\s\S]*Next up · Planner/);
    assert.equal(await js(`$q('#pwa-speed progress').max`), 2);
    assert.equal(await js(`$q('[data-speed="start"]')`), null);
    await js(`audit.rev++; audit.status.text='1 app slow'; audit.run=null;
      audit.apps[1].problems=[{label:'First open', profile:'phone', ms:3100, usualMs:900, lostMs:2200}]; pushAudit()`);
    assert.match(await js(`$q('[data-dp-key="issues"]').innerText`), /phone · 3\.1 s, usually 900 ms/);
    assert.equal(await js(`$q('#speed-body [data-ide-open-session]').innerText`), 'View investigation');
    await js(`audit.rev++; audit.apps[1].problems.push(
      {kind:'reload',profile:'phone'}, {kind:'reload',profile:'desktop'}, {kind:'reload',profile:'phone'});
      audit.apps[0].problems=[{label:'Update while open',kind:'failed_action',profile:'desktop'}]; pushAudit()`);
    assert.match(await js(`$q('[data-dp-key="issue-Planner"]').innerText`), /Unexpected reload · phone · desktop(?! · phone)/);
    assert.match(await js(`$q('[data-dp-key="issue-THEO"]').innerText`), /Action failed · desktop/);
    await js(`audit.rev++; audit.apps[0].problems=[]; pushAudit()`);
    assert.equal(await js(`$q('[data-dp-key="issue-THEO"]')`), null);
    await js(`$q('[data-dp-key="issue-Planner"]').click()`);
    assert.match(await js(`$q('#speed-body').innerText`), /Unexpected reload/);
    await js(`act('back'); act('apps'); $q('[data-app="Planner"]').click()`);
    assert.match(await js(`$q('#speed-body').innerText`), /First open.*2\.2 s lost/);
    await js(`change('[data-mode="Planner"]','monthly')`);
    assert.match(await js(`$q('.speed-edit').innerText`), /Update deferred to 2027-01-15/);
    await js(`act('save')`);
    assert.equal(await js('audit.apps[1].mode'), 'monthly');
    await js(`$q('[data-dp-key="history"]').open=true`);
    assert.match(await js(`$q('[data-dp-key="app-Planner"]').innerText`), /2026-12-15.*healthy/);
    assert.match(await js(`$q('#speed-body').innerText`), /Fixed 2.1 s → 850 ms/);
    await js(`act('back'); act('back'); act('manual'); act('start')`);
    assert.equal(await js('calls.at(-1).cmd.command.scope'), 'due');
    assert.equal(await js('calls.at(-1).cmd.command.apps'), undefined);
    await js(`act('manual'); act('pick'); act('all')`);
    const manual = await js(`$q('#speed-body').innerText`);
    assert.match(manual, /THEO[\s\S]*Planner/);
    assert.doesNotMatch(manual, /Vault/);
    assert.equal(await js(`$q('[data-choose="Fitness"]')`), null);
    await js(`$q('#speed-disabled').click(); act('all')`);
    assert.equal(await js(`$q('[data-choose="Fitness"]').checked`), false);
    await js(`act('clear'); $q('[data-choose="Fitness"]').click(); act('selected')`);
    assert.deepEqual(await js('calls.at(-1).cmd.command.apps'), ['Fitness']);
    await js(`act('manual'); act('unchecked')`);
    assert.deepEqual(await js('calls.at(-1).cmd.command.apps'), ['Planner']);
    await js(`act('form'); change('#speed-app','Fitness'); $q('[value="typing"]').click(); change('#speed-note','slow keys'); act('report')`);
    assert.deepEqual(await js(`['action','app','symptom','note'].map(k=>calls.at(-1).cmd.command[k])`),
      ['report','Fitness','typing','slow keys']);
    assert.ok(await js(`$q('#speed-body').scrollWidth <= $q('#speed-body').clientWidth`));
    await js(`act('back'); act('form'); change('#speed-app','Planner'); $q('[value="typing"]').click();
      change('#speed-note','legacy private note'); act('report')`);
    assert.match(await js(`$q('#pwa-speed').innerText`), /Report saved on the Hub.*unconfirmed/);
    assert.doesNotMatch(await js(`$q('#pwa-speed').innerText`), /sent|legacy private note/i);
    await js(`act('back'); act('apps'); $q('[data-app="THEO"]').click(); act('investigate')`);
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

async function exerciseAutomatic({ js, send, phone }) {
  const body = () => js(`$q('#speed-body').innerText`);
  const activate = async selector => {
    const point = await js(`(() => {
      const b=$q('${selector}'); b.focus(); b.scrollIntoView({block:'center'});
      const r=b.getBoundingClientRect();
      return {x:r.x+r.width/2, y:r.y+r.height/2, h:r.height, w:r.width};
    })()`);
    assert.ok(point.w > 0 && point.h >= (phone ? 44 : 1), selector + JSON.stringify(point));
    if (phone) {
      await send('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[{x:point.x,y:point.y}] });
      await send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
    } else {
      for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent', {
        type, key:'Enter', code:'Enter', windowsVirtualKeyCode:13, text:type === 'keyDown' ? '\r' : ''
      });
    }
  };
  const layout = async () => {
    assert.ok(await js(`$q('#speed-scroll').scrollWidth <= $q('#speed-scroll').clientWidth + 1`), await body());
    if (phone) assert.deepEqual(await js(`[...document.querySelectorAll('#pwa-speed :is(button,summary,select,.speed-choice,input[type=time])')]
      .filter(b=>b.offsetWidth && b.offsetHeight < 44).map(b=>b.outerHTML)`), []);
  };
  assert.equal(await js(`$q('#pwa-speed').open`), true);
  await js(`window.omitSpeed=false; window.disconnected=false;
    audit.rev=22; audit.apps=['theo','command','fitness','pos','auth','site','memory','attendance','center'].map(app=>({
      app,label:app==='command'?'Planner':app,mode:'auto',tier:'daily',group:'due',archived:false,history:[],
      baseline:false,unchecked:null,usage:{state:'unknown'},reason:{code:'never_scanned'},build:{version:'1.0'}
    }));
    audit.counts={due:9,unchecked:0}; audit.lastRun=null; audit.capabilities={automatic:true};
    audit.dueNow=audit.apps.map(r=>r.app);
    audit.enablePreview={time:'03:00',nextAt:Date.UTC(2026,11,20,1),apps:audit.dueNow,excluded:[]}; pushAudit()`);
  assert.match(await body(), /Planner/);
  assert.equal(await js(`$q('[data-speed="investigate"]')`), null);
  await js(`act('close'); $q('${phone ? '[data-phone-go="analytics"]' : '#rail-settings-btn'}').click()`);
  await activate('#settings-diagnostics > summary');
  await activate('#view-analytics [data-open-pwa-speed]');
  assert.match(await body(), /Automatic checks are off[\s\S]*9 apps[\s\S]*3 AM Beirut/);
  assert.doesNotMatch(await body(), /0 excluded|View apps/);
  assert.equal(await js(`getComputedStyle($q('#speed-body h2')).outlineStyle`), 'none');
  assert.equal(await js(`document.querySelectorAll('#speed-body .speed-primary').length`), 1);
  assert.ok(await js(`$q('[data-speed="enable"]').getBoundingClientRect().bottom < innerHeight`));
  await layout();
  await js(`act('close')`);
  await js(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
  assert.ok(await js(`document.activeElement.matches('.speed-settings')`));
  await activate('.speed-settings');
  await js(`act('settings'); change('#speed-time','21:30')`);
  assert.match(await body(), /9:30 PM/);
  assert.ok(await js(`calls.every(f=>['state','preview'].includes(f.cmd.command.action))`));
  if (phone) {
    await js(`act('discard'); act('back')`);
    await activate('[data-speed="enable"]');
  } else {
    await js(`window.conflict=true; act('save')`);
    assert.match(await js(`$q('#speed-feedback').textContent`), /revised list/);
    assert.equal(await js(`$q('[data-speed="save"]')`), null);
    await js(`window.conflict=false; act('preview')`);
    await activate('[data-speed="save"]');
  }
  const command = await js('calls.at(-1).cmd.command');
  assert.equal(command.action, 'enable');
  assert.equal(command.time, phone ? '03:00' : '21:30');
  assert.equal(command.expectedRev, phone ? 22 : 23);
  assert.deepEqual(command.apps, await js('audit.dueNow'));
  assert.match(await body(), /Quiet Host[\s\S]*Trying again/);
  await js(`audit.rev++; audit.run.recheckAt=0; pushAudit()`);
  assert.match(await body(), /Quiet Host[\s\S]*continue when the PC is free/);
  await js(`audit.rev++; Object.assign(audit.run,{ id:'batch-1',startedAt:Date.now()-245000,waiting:'Another browser suite is running' });
    window.probe={runId:audit.run.id, reason:'isabi', at:Date.now(), ageMs:6000}; pushAudit();act('refresh')`);
  assert.match(await body(), /apps? queued[\s\S]*ISABI release tests[\s\S]*Queued for 4 min[\s\S]*Availability checked at/);
  assert.doesNotMatch(await body(), /0 of|Next check|apps due/);
  assert.equal(await js(`$q('#speed-body progress')`),null);
  assert.equal(await js(`$q('#speed-body .speed-primary').innerText`),'Continue in background');
  assert.equal(await js('calls.at(-1).cmd.command.action'),'state');
  await js(`probe.ageMs=90000; act('refresh')`);
  assert.match(await body(), /checked availability recently/);
  await js(`audit.rev++;audit.run.id='batch-2';pushAudit()`);
  assert.doesNotMatch(await body(), /ISABI release tests|checked availability recently/);
  await js('delete window.probe');
  await js(`act('cancel')`);
  await js(`audit.rev++; audit.apps.forEach(r=>{r.baseline=true;r.last={result:'healthy',at:Date.now()}});
    audit.lastRun={total:9,completed:9,healthy:9,slow:0,baselines:9,finishedAt:Date.now(),clean:true};
    audit.dueNow=[]; pushAudit()`);
  assert.match(await body(), /9 baselines recorded/);
  assert.doesNotMatch(await body(), /passed|No slowdowns|9 of 9/);
  await js(`act('manual')`);
  assert.match(await body(), /No apps due now/);
  assert.equal(await js(`$q('[data-speed="start"]')`), null);
  await js(`act('back'); audit.rev++; audit.apps.forEach(r=>r.baseline=false); audit.lastRun.baselines=0; pushAudit()`);
  assert.match(await body(), /No slowdowns/);
  await js(`audit.rev++; audit.summaryRun=audit.lastRun; audit.lastRun={total:0,completed:0}; pushAudit()`);
  assert.match(await body(), /All 9 apps checked/);
  await js(`audit.rev++; audit.summaryRun={total:3,completed:2,healthy:1,slow:1,baselines:0};
    audit.apps[1].problems=[{label:'Opening',profile:'phone',ms:3100,usualMs:900,lostMs:2200}];
    audit.apps[1].unchecked={reason:'Other gap'}; audit.apps[1].investigation={status:'queued'};
    audit.apps[2].unchecked={reason:'Busy'}; audit.apps[2].retryAt=Date.now()+900000;
    audit.dueNow=['command','fitness'];pushAudit()`);
  assert.match(await body(), /1 passed · 1 slow · 1 incomplete[\s\S]*fitness retries/);
  assert.match(await body(), /View details/);
  await js(`audit.rev++; window.savedRows=structuredClone(audit.apps);
    for(const r of audit.apps) r.problems=[
      {label:'Opening',profile:'phone',kind:'slow',ms:3400,usualMs:3100,lostMs:400},
      {label:'Update while open',profile:'desktop',kind:'reload',ms:549,usualMs:29}];
    audit.apps[0].investigation={id:'first',status:'sent',threadId:'one'};
    audit.apps[8].problems=[]; audit.apps[8].last={result:'slow'}; pushAudit()`);
  await layout();
  assert.match(await body(), /theo · Investigation sent/);
  assert.match(await js(`$q('[data-dp-key="issue-theo"]').innerText`),
    /Opening · 400 ms over the limit[\s\S]*Update while open[\s\S]*Unexpected reload · desktop/);
  assert.match(await js(`$q('[data-dp-key="issue-center"]').innerText`), /View details/);
  await js(`audit.rev++; audit.apps=savedRows; pushAudit()`);
  await js(`act('settings')`);
  assert.match(await body(), /Skip next also cancels scheduled retries/);
  if (phone) assert.ok(await js(`parseFloat(getComputedStyle($q('#speed-time')).fontSize)>=16`));
  await js(`act('back')`);
  await js(`audit.rev++; audit.schedule.paused=true; audit.apps[2].retryAt=0; pushAudit()`);
  const paused = await body();
  assert.equal(paused.match(/paused/gi)?.length, 1);
  assert.equal(paused.match(/Opening/g)?.length, 1);
  assert.equal(paused.match(/2\.2 s/g)?.length, 1);
  assert.match(paused, /phone · 3\.1 s, usually 900 ms/);
  await js(`audit.rev++; audit.schedule.paused=false;
    audit.apps[2].blocker='theo scripts/_gate_browser.cjs not found (looked in C:/Users/owner/theo).'; pushAudit()`);
  assert.match(await body(), /file needed for speed checks is missing.*restore/);
  assert.doesNotMatch(await body(), /_gate_browser|Users\/owner/);
  await js(`act('detail')`);
  assert.match(await body(), /_gate_browser\.cjs not found.*Users\/owner/);
  await js(`act('back')`);
  await js(`audit.rev++; audit.apps[2].blocker='Sign in to continue';
    audit.apps[1].investigation={id:'existing',threadId:'thread-1',status:'sent',text:'Sent to the investigation session'}; pushAudit()`);
  assert.match(await body(), /fitness needs attention[\s\S]*Sign in/);
  await js(`act('manual');act('pick')`);
  assert.equal(await js(`document.querySelectorAll('[data-choose]:checked').length`), 2);
  await js(`$q('[data-choose="fitness"]').click();act('selected')`);
  assert.deepEqual(await js('calls.at(-1).cmd.command.apps'), ['command']);
  await js(`act('manual'); act('start')`);
  assert.deepEqual(await js('calls.at(-1).cmd.command.apps'), ['command','fitness']);
  await js(`act('form')`);
  assert.ok(await js(`$q('[data-speed="report"]').disabled && !$q('#speed-app').value`));
  await js(`act('back'); act('apps'); $q('[data-app="command"]').click(); act('form')`);
  assert.equal(await js(`$q('#speed-app').value`), 'command');
  if (phone) {
    await send('Emulation.setDeviceMetricsOverride', {width:320,height:568,deviceScaleFactor:1,mobile:true});
  } else {
    // 1280 × 900 at 200% desktop zoom has a 640 × 450 CSS layout viewport.
    await send('Emulation.setDeviceMetricsOverride', {width:640,height:450,deviceScaleFactor:2,mobile:false});
    assert.deepEqual(await js('[innerWidth,innerHeight,devicePixelRatio]'), [640,450,2]);
  }
  await layout();
  const reads = () => js(`calls.filter(f=>f.cmd.command.action==='state').length`);
  const beforeExpiry = await reads();
  await js(`$q('[value="typing"]').click(); change('#speed-note','slow typing'); $q('#speed-note').focus();
    $q('#speed-note').setSelectionRange(2,4); audit.rev++; audit.confirmedAt=Date.now()-119900; pushAudit()`);
  for (let i=0; i<40 && await reads()===beforeExpiry; i++) await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal(await reads(), beforeExpiry+1);
  assert.equal(await js(`$q('[data-speed="refresh"]')`), null);
  await js(`window.disconnected=true; audit.rev++; audit.confirmedAt=Date.now()-300000; pushAudit()`);
  assert.match(await js(`$q('#speed-feedback').textContent`), /Last confirmed/);
  assert.ok(await js(`$q('[data-speed="report"]').disabled`));
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(await reads(), beforeExpiry+2);
  assert.match(await js(`$q('#speed-feedback').textContent`), /offline/);
  await js(`window.disconnected=false; delete audit.confirmedAt; pushAudit()`);
  await js(`window.tapSpeedAlert = () => __theoTestWs.applyNotificationNav({
    clicked:true, tab:'pulse', tag:'pwa-speed-incident', url:'./?tab=pulse&speed=fitness'
  }); tapSpeedAlert()`);
  assert.equal(await js(`$q('#speed-body h2').innerText`), 'fitness',
    await js(`JSON.stringify([location.origin,new URL('./',location.href).origin,failures])`));
  const afterTap = await js('calls.length');
  await js(`tapSpeedAlert(); act('back')`);
  assert.equal(await js('calls.length'), afterTap);
  assert.deepEqual(await js(`[$q('#speed-app').value,$q('[name="speed-symptom"]:checked').value]`), ['command','typing']);
  assert.deepEqual(await js(`[document.activeElement.id,$q('#speed-note').value,$q('#speed-note').selectionStart]`),
    ['speed-note','slow typing',2]);
  await activate('[data-speed="report"]');
  assert.equal(await js(`calls.filter(f=>f.cmd.command.action==='report').length`), 1);
  const panel = () => js(`$q('#pwa-speed').innerText`);
  assert.equal((await panel()).match(/Report queued/g)?.length, 1);
  assert.doesNotMatch(await panel(), /sent|slow typing/i);
  await js(`audit.rev++; audit.reports[0].followUp.status='waiting'; pushAudit()`);
  assert.match(await panel(), /Report waiting for delivery/);
  await js(`audit.rev++; audit.reports[0].followUp.status='blocked';
    audit.apps[1].blocker='Your report could not be added to the investigation: session unavailable'; pushAudit()`);
  assert.match(await panel(), /Your report could not be added[\s\S]*Retry delivery/);
  assert.doesNotMatch(await panel(), /Report delivery blocked|slow typing|sent/i);
  await activate('[data-speed="investigate"]');
  assert.deepEqual(await js(`calls.slice(-2).map(f=>[f.cmd.command.action,f.cmd.command.app])`),
    [['report','command'],['investigate','command']]);
  assert.equal(await js('audit.reports.length'), 1);
  assert.match(await panel(), /Report queued/);
  await js(`audit.rev++;audit.reports[0].followUp.status='sent';pushAudit()`);
  assert.match(await panel(), /Report sent to the existing investigation/);
  assert.equal(await js(`$q('[data-ide-open-session]').dataset.ideOpenSession`), 'thread-1');
  await js(`window.savedOnly=true; act('form'); $q('[value="opening"]').click(); change('#speed-note','private note'); act('report')`);
  assert.match(await panel(), /Report saved on the Hub only/);
  assert.doesNotMatch(await panel(), /sent|private note|slow typing/i);
  // A lost retry must not create a fresh investigation after this one closes.
  await js(`audit.rev++; audit.reports[1].followUp.status='blocked'; pushAudit();
    window.drop=true; act('investigate')`);
  const beforeClose = await js('calls.length');
  await js(`window.drop=false; audit.rev++; audit.apps[1].investigation=null;
    audit.reports[1].followUp.status='closed'; pushAudit(); act('retry')`);
  assert.equal(await js('calls.length'), beforeClose);
  assert.match(await panel(), /investigation changed/);
  await js(`act('back'); act('settings');change('#speed-time','10:00');audit.rev++;audit.schedule.time='11:00';pushAudit()`);
  assert.equal(await js(`$q('[data-speed="save"]')`), null);
  assert.equal(await js(`$q('#speed-time').value`), '10:00');
  await js(`act('back')`);
  assert.match(await body(), /Unsaved time · 10:00 Beirut/);
  await js(`act('settings');act('preview')`);
  await js(`window.drop=true; act('save')`);
  assert.match(await panel(), /No confirmation/);
  await js(`audit.schedule.time='10:00';pushAudit()`);
  assert.match(await panel(), /No confirmation/);
  await js(`audit.rev++;pushAudit()`);
  assert.match(await panel(), /Settings confirmed/);
  assert.equal(await js(`$q('[data-speed="retry"]')`), null);
  await js(`act('pause')`);
  await js(`audit.rev++;audit.schedule.paused=true;window.disconnected=true;audit.confirmedAt=Date.now()-300000;pushAudit()`);
  assert.match(await panel(), /No confirmation/);
  await js(`window.disconnected=false;delete audit.confirmedAt;pushAudit()`);
  assert.match(await panel(), /Settings confirmed/);
  assert.equal(await js(`calls.filter(f=>f.cmd.command.action==='pause').length`), 1);
  await js(`act('back');act('manual');act('start')`);
  await js(`audit.rev++; pushAudit()`);
  assert.match(await panel(), /No confirmation/);
  await js(`act('dismiss'); act('back'); act('form'); change('#speed-app','command'); $q('[value="opening"]').click(); act('report')`);
  await js(`audit.rev++; audit.schedule.paused=false; pushAudit()`);
  assert.match(await panel(), /No confirmation/);
  await js(`act('dismiss');act('back');act('settings');window.drop=false;window.oldReply=true;act('pause')`);
  assert.doesNotMatch(await js(`$q('#speed-feedback').textContent`), /Saved/);
  assert.ok(await js(`!!$q('[data-speed="refresh"]')`));
  assert.deepEqual(await js('failures'), []);
  assert.deepEqual(await js('__theoTestWs.getBoundaryErrors()'), {});
}

test('PWA Speed with a simulated Hub', async t => {
  const browser = await openGateBrowserSession({ label: 'theo-pwa-speed' });
  try {
    await t.test('desktop release popover and keyboard', () => exercise(browser.cdp, false));
    await t.test('phone Pulse card and touch', () => exercise(browser.cdp, true));
    await t.test('automatic checks, keyboard, settings, reconnect and 200% layout', () => exercise(browser.cdp, false, true));
    await t.test('automatic checks by touch and 320px viewport', () => exercise(browser.cdp, true, true));
  } finally { await browser.close(); }
});
