'use strict';

// Delivery protocol v1 in the composer: a prompt is committed on this device before it is sent, each prompt keeps
// its own state from the PC's receipts, a draft is bound only by what names it, and nothing is ever sent twice.
// Synthetic fixtures only: no network, no real storage, no model.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function read(file, start, end) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8');
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `${file}: ${start}`);
  return source.slice(from, to);
}
const delivery = read('chat', 'const deliveryKey =', 'async function submitComposerPrompt(');
const wait = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 8; i++) await wait(); };

// A stand-in IndexedDB: writes land only when the transaction commits, a value must be cloneable, and a put can be
// made to fail (storage full) or the commit never to come (a stalled disk).
function fakeIndexedDb(data = new Map()) {
  const ctl = { data, failPut: false, hang: false, commits: 0, opens: 0 };
  let created = false;
  const db = {
    objectStoreNames: { contains: () => created },
    createObjectStore() { created = true; },
    close() {},
    transaction(_name, mode) {
      const tx = { error: null };
      const staged = [];
      let pending = 0, failed = false, finished = false;
      const finish = () => setImmediate(() => {
        if (pending || finished) return;
        finished = true;
        if (ctl.hang) return;
        if (failed) return tx.onabort?.();
        for (const write of staged) write();
        if (mode === 'readwrite') ctl.commits += 1;
        tx.oncomplete?.();
      });
      const request = work => {
        const req = {};
        pending += 1;
        setImmediate(() => {
          try { req.result = work(); req.onsuccess?.(); } catch (err) { failed = true; tx.error = err; }
          pending -= 1;
          finish();
        });
        return req;
      };
      return {
        set oncomplete(fn) { tx.oncomplete = fn; }, set onerror(fn) { tx.onerror = fn; }, set onabort(fn) { tx.onabort = fn; },
        get error() { return tx.error; },
        objectStore: () => ({
          put(value) {
            const copy = structuredClone(value);
            return request(() => {
              if (ctl.failPut) throw new Error('QuotaExceededError');
              staged.push(() => data.set(copy.cmdId, copy));
            });
          },
          delete: key => request(() => { staged.push(() => data.delete(key)); }),
          get: key => request(() => structuredClone(data.get(key))),
          getAll: () => request(() => structuredClone(Array.from(data.values())))
        })
      };
    }
  };
  ctl.api = {
    open() {
      ctl.opens += 1;
      const req = {};
      setImmediate(() => { req.result = db; if (!created) req.onupgradeneeded?.(); req.onsuccess?.(); });
      return req;
    }
  };
  return ctl;
}

function fixture({ storage = {}, idb = fakeIndexedDb(), threads = {} } = {}) {
  const state = { now: 1000, timers: [], lsFail: false, cloud: null, bound: [], renders: 0, toasts: [], merged: [], stops: [] };
  const S = {
    threadsCache: threads, outbox: [], prefs: {}, appState: { rows: [{ deviceId: 'pc-a', deviceName: 'Studio PC' }] },
    pendingNewSessionBinds: new Map(), cleanTargetThreadId: id => String(id || ''), persistCache() {},
    loadJson: key => JSON.parse(storage[key]), esc: v => String(v), showToast: t => state.toasts.push(t),
    readCloudSendResult: async () => state.cloud,
    bindDraftThreadToRealSession(draftId, realId, provider, opts) {
      state.bound.push({ draftId, realId, provider, opts });
      // As js/sidebar.js: the draft's waiting prompt goes with a certain bind.
      const from = S.threadsCache[draftId];
      if (from?.cloudSend && opts?.certain) context.movePendingDelivery(draftId, realId, true);
      return true;
    }
  };
  const context = {
    S, indexedDB: idb ? idb.api : undefined, structuredClone, console,
    localStorage: Object.defineProperties(storage, {
      setItem: { value(k, v) { if (state.lsFail) throw new Error('QuotaExceededError'); storage[k] = String(v); }, configurable: true },
      getItem: { value(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; }, configurable: true },
      removeItem: { value(k) { delete storage[k]; }, configurable: true }
    }),
    Date: { now: () => state.now, parse: Date.parse }, performance: { now: () => state.now },
    renderChatView() { state.renders += 1; }, forgetGroupingDraftStart() {}, updateComposerActionButton() {},
    mergeIntoComposerDraft: (...args) => state.merged.push(args), stopActiveSession: tid => state.stops.push(tid),
    // The watcher's slow timers are held for the test to run; the short save deadline is real.
    setTimeout: (fn, ms) => (ms >= 3000 || ms === 0 ?
      (state.lastDelay = ms, state.timers.push(fn), { held: fn }) : setTimeout(fn, ms)),
    clearTimeout: id => (id && id.held ? void (state.timers = state.timers.filter(f => f !== id.held)) : clearTimeout(id))
  };
  vm.runInNewContext(delivery + '\nthis.api = { deliveryFiles, deliveryInFlight, deliveryTimings, activePromptStarts, pendingResponsePaint };', context);
  const send = (tid, cmdId, extra = {}) => {
    S.threadsCache[tid] ||= { id: tid, provider: 'codex', messages: [] };
    const message = { id: 'local-' + cmdId, role: 'user', text: 'Prompt ' + cmdId, optimistic: true };
    S.threadsCache[tid].messages.push(message);
    context.saveDelivery(tid, { cmdId, started: state.now, state: 'sending', stage: 'saving', v: 1,
      text: 'Saving on this device.', rawText: 'Prompt ' + cmdId, message, ...extra });
    return message;
  };
  const tick = async (time, cloud = null) => {
    state.now = time;
    state.cloud = cloud;
    const due = state.timers.splice(0);
    for (const fn of due) await fn();
    await settle();
  };
  const receipt = (cmdId, stateName, revision, extra = {}) =>
    ({ ok: true, deliveryVersion: 1, cmdId, deviceId: 'pc-a', revision, state: stateName, ...extra });
  return { S, context, state, storage, idb, send, tick, receipt, d: tid => S.threadsCache[tid]?.cloudSend };
}

const request = (cmdId, attachments = []) => ({ type: 'send', cmdId, deliveryVersion: 1, prompt: 'Prompt ' + cmdId, attachments });

async function savedBeforeSend() {
  const f = fixture();
  f.send('thread-1', 'cmd-1');
  const files = [{ id: 'a1', name: 'plan.pdf', mime: 'application/pdf', size: 3, dataUrl: 'data:application/pdf;base64,QUJD', el: () => {} }];
  const pending = f.context.storeDeliveryBeforeSend('thread-1', 'cmd-1',
    request('cmd-1', [{ name: 'plan.pdf', mime: 'application/pdf', size: 3, dataUrl: 'data:application/pdf;base64,QUJD' }]), files);
  assert.equal(f.d('thread-1').stage, 'saving', 'nothing reads as sent while the save is still open');
  assert.equal(f.idb.data.size, 0);
  assert.equal(await pending, true);
  const entry = f.idb.data.get('cmd-1');
  assert.equal(f.idb.commits, 1, 'the record is committed before the send may start');
  assert.equal(entry.record.rawText, 'Prompt cmd-1');
  assert.equal(entry.attachments[0].dataUrl, 'data:application/pdf;base64,QUJD', 'file bodies are kept');
  assert.equal(entry.request.attachments[0].dataUrl, undefined, 'the request keeps references, not a second copy');
  assert.equal(entry.request.deliveryVersion, 1);
  assert.equal(entry.primary, false);
  assert.equal(f.d('thread-1').stage, 'transit');
  assert.equal(f.d('thread-1').durable, true);
  assert.equal(f.context.deliverySummary('thread-1').label, 'In transit');
  // Known terminal: both copies go.
  f.context.clearDelivery('thread-1', 'cmd-1');
  await settle();
  assert.equal(f.idb.data.size, 0);
  assert.equal(Object.keys(f.storage).length, 0);
}

async function storageFailure() {
  // IndexedDB refuses, localStorage holds the prompt: the send goes on as it did before this outbox.
  const light = fixture();
  light.send('thread-1', 'cmd-1');
  light.idb.failPut = true;
  assert.equal(await light.context.storeDeliveryBeforeSend('thread-1', 'cmd-1', request('cmd-1'), []), true);
  assert.equal(light.d('thread-1').durable, false);
  // A stalled disk reads as a failed save, within the deadline.
  const stalled = fixture();
  stalled.send('thread-1', 'cmd-1');
  stalled.idb.hang = true;
  assert.equal(await stalled.context.storeDeliveryBeforeSend('thread-1', 'cmd-1', request('cmd-1'), [], 20), true);
  // Neither store took it: nothing may be sent.
  const none = fixture();
  none.state.lsFail = true;
  none.send('thread-1', 'cmd-1');
  none.idb.failPut = true;
  assert.equal(await none.context.storeDeliveryBeforeSend('thread-1', 'cmd-1', request('cmd-1'), []), false);
  assert.equal(none.d('thread-1').stage, 'saving', 'a prompt that was not saved never reads as in transit');
  assert.equal(none.state.toasts.length, 0, 'the send answers for it: the draft goes back in the box');
  // No IndexedDB at all (an old or locked-down browser).
  const bare = fixture({ idb: null });
  bare.send('thread-1', 'cmd-1');
  assert.equal(await bare.context.storeDeliveryBeforeSend('thread-1', 'cmd-1', request('cmd-1'), []), true);
  // localStorage full, IndexedDB holds it: the durable record is the only copy and says so.
  const heavy = fixture();
  heavy.state.lsFail = true;
  heavy.send('thread-1', 'cmd-1');
  assert.equal(await heavy.context.storeDeliveryBeforeSend('thread-1', 'cmd-1', request('cmd-1'), []), true);
  assert.equal(heavy.idb.data.get('cmd-1').primary, true);
  assert.equal(heavy.state.toasts.length, 0);
}

async function receiptsPerPrompt() {
  const f = fixture();
  f.send('draft-new-1', 'cmd-1');
  await f.context.storeDeliveryBeforeSend('draft-new-1', 'cmd-1', request('cmd-1'), []);
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'received', 1)), true);
  let d = f.d('draft-new-1');
  assert.equal(d.stage, 'received');
  assert.equal(d.deviceId, 'pc-a', 'the PC that took it is remembered');
  assert.match(d.text, /Received by Studio PC/);
  assert.equal(d.state, 'sending', 'a receipt is not a start');
  assert.equal(f.state.bound.length, 0, 'a receipt binds nothing');
  await settle();
  assert.equal(f.idb.data.get('cmd-1').record.deviceId, 'pc-a', 'and kept in the durable record');
  assert.equal(JSON.parse(f.storage['theo_delivery_v1:cmd-1']).deviceId, 'pc-a');
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'starting', 3)), true);
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'queued', 2, { reason: 'Account limit' })), false,
    'an older revision changes nothing');
  assert.equal(f.d('draft-new-1').stage, 'starting');
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'queued', 4, { deviceId: 'pc-b' })), false,
    'another PC cannot speak for this prompt');
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-other', 'queued', 5)), false);
  assert.equal(f.context.noteDeliveryProgress('cmd-1', { ...f.receipt('cmd-1', 'queued', 5), deliveryVersion: 0 }), false);
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'running', 5)), false, 'an unknown state is ignored');
  assert.equal(f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'queued', 5, { reason: 'Waiting for\nan earlier turn' })), true);
  assert.equal(f.d('draft-new-1').text, 'Queued on Studio PC: Waiting for an earlier turn');
  assert.equal(f.context.deliverySummary('draft-new-1').stage, 'queued');
  // Its own request is still open: the terminal receipt is noted, the request's answer settles it.
  f.context.api.deliveryInFlight.add('cmd-1');
  f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'done', 6, { outcome: { ok: true, threadId: 'real-1' } }));
  assert.equal(f.state.bound.length, 0);
  assert.equal(f.d('draft-new-1').revision, 6);
}

async function twentyDraftsOutOfOrder() {
  const f = fixture();
  const ids = Array.from({ length: 20 }, (_, i) => i + 1);
  for (const i of ids) f.send('draft-new-' + i, 'cmd-' + i);
  await Promise.all(ids.map(i => f.context.storeDeliveryBeforeSend('draft-new-' + i, 'cmd-' + i, request('cmd-' + i), [])));
  assert.equal(f.idb.data.size, 20);
  const order = [...ids].reverse().sort((a, b) => (a * 7) % 20 - (b * 7) % 20);
  for (const i of order) f.context.noteDeliveryProgress('cmd-' + i, f.receipt('cmd-' + i, i % 2 ? 'received' : 'queued', 1));
  for (const i of ids) {
    assert.equal(f.d('draft-new-' + i).stage, i % 2 ? 'received' : 'queued', 'each prompt keeps its own state');
    assert.equal(f.d('draft-new-' + i).message.id, 'local-cmd-' + i);
  }
  const html = f.context.deliveryStatus('draft-new-7')[0].html;
  assert.match(html, /data-delivery-cmd="cmd-7"/);
  assert.match(html, /data-delivery-message="local-cmd-7"/);
  assert.match(html, /data-delivery-stage="received"/);
  assert.match(html, /data-delivery-action="cancel"/, 'a prompt the PC holds can be cancelled');
  // The starts come back in another order again; one names a draft that is not its own.
  f.context.noteDeliveryProgress('cmd-3', f.receipt('cmd-3', 'done', 2, { outcome: { ok: true, threadId: 'real-x', draftId: 'draft-new-9' } }));
  assert.equal(f.state.bound.length, 0, 'a result naming another draft binds nothing');
  assert.ok(f.d('draft-new-3'), 'and the prompt keeps its saved copy');
  for (const i of order.filter(n => n !== 3)) {
    f.context.noteDeliveryProgress('cmd-' + i,
      f.receipt('cmd-' + i, 'done', 2, { outcome: { ok: true, threadId: 'real-' + i, draftId: 'draft-new-' + i, provider: 'codex' } }));
  }
  assert.equal(f.state.bound.length, 19);
  for (const b of f.state.bound) {
    const n = b.draftId.replace('draft-new-', '');
    assert.equal(b.realId, 'real-' + n, 'every draft gets its own session');
    assert.deepEqual({ ...b.opts }, { certain: true, cmdId: 'cmd-' + n });
  }
  await settle();
  assert.deepEqual(Array.from(f.idb.data.keys()), ['cmd-3'], 'a known start removes its record');
}

async function terminalOutcomes() {
  const f = fixture();
  f.send('thread-fail', 'cmd-f');
  f.context.noteDeliveryProgress('cmd-f', f.receipt('cmd-f', 'failed', 1, { outcome: { ok: false, error: 'Account signed out' } }));
  assert.equal(f.d('thread-fail').state, 'failed');
  assert.match(f.d('thread-fail').text, /Account signed out/);
  assert.equal(f.context.deliverySummary('thread-fail').label, 'Needs attention');
  f.send('thread-unsure', 'cmd-u');
  f.context.noteDeliveryProgress('cmd-u', f.receipt('cmd-u', 'uncertain', 1));
  assert.equal(f.d('thread-unsure').state, 'checking', 'uncertain is looked into, never sent again');
  f.send('thread-ok', 'cmd-o');
  f.context.noteDeliveryProgress('cmd-o', f.receipt('cmd-o', 'done', 1, { outcome: { ok: true, id: 'thread-ok' } }));
  assert.equal(f.d('thread-ok'), undefined, 'a verified start ends the wait');
  // Stop, then the PC's answers: a late start never revives it and is said plainly.
  f.send('thread-stop', 'cmd-s', { stage: 'transit', targetDeviceId: 'pc-a' });
  const asked = [];
  f.S.cancelDelivery = async (pc, id) => { asked.push([pc, id]); return f.receipt(id, 'cancelled', 2); };
  const saved = f.d('thread-stop');
  f.context.saveDelivery('thread-stop', { ...saved, state: 'cancelled', text: 'Stop requested.' });
  f.context.requestDeliveryCancel(saved);
  await settle();
  assert.deepEqual(asked, [['pc-a', 'cmd-s']], 'the same PC is asked to cancel that one command');
  assert.equal(f.d('thread-stop').state, 'cancelled');
  assert.match(f.d('thread-stop').text, /Cancelled before it started/);
  f.context.noteDeliveryProgress('cmd-s', f.receipt('cmd-s', 'done', 3, { outcome: { ok: true, id: 'thread-stop' } }));
  assert.equal(f.d('thread-stop').state, 'cancelled');
  assert.match(f.d('thread-stop').text, /too late/);
  assert.equal(f.state.bound.length, 0);
  // Still being saved: nothing left this device, so no PC is asked.
  f.send('thread-early', 'cmd-e', { targetDeviceId: 'pc-a' });
  f.context.requestDeliveryCancel(f.d('thread-early'));
  await settle();
  assert.equal(asked.length, 1);
}

// Cancel on one prompt the PC holds: that command only, never a Stop of the session's running turn.
async function cancelOnePrompt() {
  const f = fixture();
  const asked = [];
  let answer = id => f.receipt(id, 'cancelled', 5);
  f.S.cancelDelivery = async (pc, id) => { asked.push(pc + ':' + id); return answer(id); };
  const click = (tid, cmdId, action) => f.context.handleDeliveryAction({ target: { closest: () => ({ dataset:
    { deliveryThread: tid, deliveryId: cmdId, deliveryAction: action } }) } });
  f.send('draft-new-1', 'cmd-1', { stage: 'transit', targetDeviceId: 'pc-a' });
  f.S.pendingNewSessionBinds.set('draft-new-1', { draftThreadId: 'draft-new-1', cmdId: 'cmd-1' });
  f.S.pendingNewSessionBinds.set('draft-new-2', { draftThreadId: 'draft-new-2', cmdId: 'cmd-2' });
  await click('draft-new-1', 'cmd-1', 'cancel');
  assert.equal(f.d('draft-new-1').state, 'sending', 'nothing to cancel on a PC that has not confirmed the prompt');
  f.context.noteDeliveryProgress('cmd-1', f.receipt('cmd-1', 'queued', 1));
  await click('draft-new-1', 'cmd-1', 'cancel');
  await settle();
  assert.deepEqual(asked, ['pc-a:cmd-1']);
  assert.equal(f.state.stops.length, 0, 'the session is not stopped');
  assert.equal(f.d('draft-new-1').state, 'cancelled');
  assert.match(f.d('draft-new-1').text, /Cancelled before it started/);
  assert.equal(f.S.cancelledSendIds.has('cmd-1'), true);
  assert.deepEqual(Array.from(f.S.pendingNewSessionBinds.keys()), ['draft-new-2'], 'only its own draft stops waiting');
  assert.equal(f.state.timers.length, 0, 'and is no longer watched');
  // Too late: the PC had started it. Said plainly, and the saved prompt stays.
  f.send('thread-2', 'cmd-9', { stage: 'transit', targetDeviceId: 'pc-a' });
  f.context.noteDeliveryProgress('cmd-9', f.receipt('cmd-9', 'starting', 1));
  answer = id => f.receipt(id, 'done', 2, { outcome: { ok: true, id: 'thread-2' } });
  await click('thread-2', 'cmd-9', 'cancel');
  await settle();
  assert.equal(f.d('thread-2').state, 'cancelled');
  assert.match(f.d('thread-2').text, /too late/);
  // A prompt still on this device goes the old way (the existing outbox drops it).
  f.send('thread-3', 'cmd-3');
  f.S.outbox.push({ id: 'cmd-3' });
  await click('thread-3', 'cmd-3', 'cancel');
  assert.deepEqual(f.state.stops, ['thread-3']);
}

async function watcherAsksTheSamePc() {
  const f = fixture();
  const asked = [];
  let answer = null;
  f.S.readDeliveryStatus = async (pc, id) => { asked.push(pc + ':' + id); return answer; };
  f.S.dispatchRemoteCommand = () => assert.fail('a watcher never sends');
  f.send('draft-new-1', 'cmd-1', { stage: 'transit', targetDeviceId: 'pc-a' });
  f.context.watchCloudDraft('draft-new-1', 'cmd-1', 1000);
  answer = f.receipt('cmd-1', 'queued', 1, { reason: 'An earlier turn is running' });
  await f.tick(4000);
  assert.deepEqual(asked, ['pc-a:cmd-1']);
  assert.equal(f.d('draft-new-1').stage, 'queued');
  await f.tick(95000);
  assert.equal(f.d('draft-new-1').state, 'sending', 'a prompt the PC holds is not called delayed');
  await f.tick(40 * 60000);
  assert.equal(f.state.timers.length, 1, 'and is still followed after 15 minutes');
  answer = f.receipt('cmd-1', 'done', 2, { outcome: { ok: true, threadId: 'real-1' } });
  await f.tick(41 * 60000);
  assert.equal(f.state.bound[0].realId, 'real-1');
  assert.equal(f.d('draft-new-1'), undefined);
  // No record on the PC (an older PC, or the cloud queue took it): the cloud result still answers.
  const old = fixture();
  old.S.readDeliveryStatus = async () => null;
  old.send('draft-new-2', 'cmd-2', { stage: 'transit', targetDeviceId: 'pc-a' });
  old.context.watchCloudDraft('draft-new-2', 'cmd-2', 1000);
  await old.tick(4000, { ok: true, result: { sessionId: 'real-2' } });
  assert.equal(old.state.bound[0].realId, 'real-2');
  // Back online: every waiting prompt is looked up again, including one whose watcher had stopped.
  const back = fixture();
  let lookups = 0;
  back.S.readDeliveryStatus = async () => { lookups += 1; return null; };
  back.send('thread-1', 'cmd-1', { stage: 'transit', targetDeviceId: 'pc-a', state: 'uncertain', checkUntil: 0 });
  back.context.recheckDeliveries();
  assert.equal(back.state.lastDelay, 0, 'foregrounding must not wait three more seconds');
  await back.tick(20 * 60000);
  assert.equal(lookups, 1);
  assert.equal(back.d('thread-1').state, 'uncertain', 'still unknown stays unknown');
  assert.equal(back.state.timers.length, 0);
}

async function reloadRecovery() {
  const before = fixture();
  before.send('thread-1', 'cmd-1');
  const files = [{ id: 'a1', name: 'photo.png', mime: 'image/png', size: 4, dataUrl: 'data:image/png;base64,AAAA' }];
  await before.context.storeDeliveryBeforeSend('thread-1', 'cmd-1', request('cmd-1'), files);
  before.context.noteDeliveryProgress('cmd-1', before.receipt('cmd-1', 'failed', 1, { outcome: { ok: false, error: 'No account' } }));
  // A finished delivery whose record outlived it, and a prompt localStorage had no room for.
  before.idb.data.set('cmd-stale', { cmdId: 'cmd-stale', tid: 'thread-9', primary: false, record: { cmdId: 'cmd-stale' } });
  before.idb.data.set('cmd-only', { cmdId: 'cmd-only', tid: 'draft-new-5', provider: 'codex', primary: true,
    record: { cmdId: 'cmd-only', started: 900, state: 'sending', stage: 'saving', v: 1, rawText: 'Only here',
      targetDeviceId: 'pc-a', message: { id: 'local-only', text: 'Only here', optimistic: true } } });
  // The page went away mid-save, long ago.
  before.storage['theo_delivery_v1:cmd-half'] = JSON.stringify({ tid: 'thread-half', provider: 'codex', cmdId: 'cmd-half',
    started: 1, state: 'sending', stage: 'saving', v: 1, rawText: 'Half', message: { id: 'local-half', text: 'Half', optimistic: true } });
  await settle();

  const after = fixture({ storage: before.storage, idb: fakeIndexedDb(before.idb.data) });
  after.state.now = 60000;
  after.S.dispatchRemoteCommand = () => assert.fail('a reload never sends a saved prompt again');
  after.context.resumeDeliveries();
  await settle();
  assert.equal(after.d('thread-1').state, 'failed');
  assert.equal(after.context.api.deliveryFiles.get('cmd-1')[0].dataUrl, 'data:image/png;base64,AAAA', 'file bodies are back');
  assert.equal(after.idb.data.has('cmd-stale'), false, 'a left-over record is removed');
  assert.equal(after.d('thread-half').state, 'failed');
  assert.match(after.d('thread-half').text, /never sent/);
  const only = after.d('draft-new-5');
  assert.equal(only.stage, 'transit', 'a prompt that may have left is unconfirmed, not unsent');
  assert.equal(after.S.pendingNewSessionBinds.get('draft-new-5').cmdId, 'cmd-only', 'its draft waits under its own ids again');
  assert.equal(after.S.pendingNewSessionBinds.size, 1);
  // Restore puts the prompt and its files back in the box, and the records go.
  await after.context.handleDeliveryAction({ target: { closest: () => ({ dataset:
    { deliveryThread: 'thread-1', deliveryId: 'cmd-1', deliveryAction: 'restore' } }) } });
  assert.equal(after.state.merged[0][1], 'Prompt cmd-1');
  assert.equal(after.state.merged[0][2][0].name, 'photo.png');
  assert.equal(after.d('thread-1'), undefined);
  await settle();
  assert.equal(after.idb.data.has('cmd-1'), false);
}

function stagesAndTimings() {
  const f = fixture();
  f.send('thread-1', 'cmd-1');
  assert.equal(f.context.deliverySummary('thread-1').label, 'Saving');
  f.S.outbox.push({ id: 'cmd-1' });
  assert.equal(f.context.deliverySummary('thread-1').label, 'Saved on this device');
  assert.equal(f.context.deliverySummary('thread-none'), null);
  const t = f.context.api.deliveryTimings;
  t.begin('cmd-secret', 1000);
  f.state.now = 1004;
  t.mark('cmd-secret', 'saved');
  t.mark('cmd-secret', 'private prompt text');
  f.state.now = 1090;
  t.mark('cmd-secret', 'received');
  t.mark('cmd-secret', 'saved');
  assert.equal(JSON.stringify(t.snapshot()), '[{"saved":4,"received":90}]', 'numbers only, first mark wins');
  for (let i = 0; i < 300; i++) t.begin('cmd-' + i, 1);
  assert.equal(t.snapshot().length, 128);
}

// js/sidebar.js: several drafts wait at once, each for evidence that names it.
function sidebarFixture() {
  const guard = read('sidebar', 'function bindDraftThreadToRealSession(', '    if (opts.certain && draftId) S.sendTimings')
    + '    return "pass";\n  }\n';
  const reconcile = read('sidebar', 'function applyPendingNewSessionLinkToRow(', 'function ensureSelectedThread(');
  const binds = [];
  const context = {
    S: { threadsCache: {}, prefs: {}, cleanTargetThreadId: id => String(id || ''), sessionProviderOf: p => p,
      deliveryUncertain: r => r?.blocked === 'delivery_unknown', noteRowOverride() {} },
    pendingNewSessionBinds: new Map(), draftAliasByRealId: new Map(), Date, noteRowOverride() {},
    realIdBoundFromDraft(draftId) {
      let real = '';
      for (const [rid, did] of context.draftAliasByRealId) if (did === draftId) real = rid;
      return real;
    }
  };
  vm.runInNewContext(guard + 'this.guard = bindDraftThreadToRealSession;', context);
  vm.runInNewContext(reconcile.replace(/\bbindDraftThreadToRealSession\(/g, 'bindSpy('), Object.assign(context, {
    bindSpy(draftId, realId, provider, opts) {
      if (context.guard(draftId, realId, provider, opts) !== 'pass') return false;
      binds.push({ draftId, realId, opts });
      context.draftAliasByRealId.set(realId, draftId);
      context.pendingNewSessionBinds.delete(draftId);
      delete context.S.threadsCache[draftId];
      return true;
    }
  }));
  const wait = (n, extra = {}) => {
    const id = 'draft-new-' + n;
    context.S.threadsCache[id] = { id, provider: 'codex', messages: [] };
    context.pendingNewSessionBinds.set(id, { draftThreadId: id, cmdId: 'cmd-' + n, provider: 'codex',
      targetDeviceId: 'pc-a', createdAt: Date.now(), ...extra });
    return id;
  };
  return { context, binds, wait };
}

function draftsBindByNameOnly() {
  const f = sidebarFixture();
  for (let i = 1; i <= 20; i++) f.wait(i);
  // New rows of the right provider on the right PC, and nothing that names a draft: no draft is bound.
  f.context.reconcilePendingNewSessionBind({ rows: [{ id: 'fresh-1', provider: 'codex', deviceId: 'pc-a', at: Date.now() }] }, null);
  assert.equal(f.binds.length, 0, 'a fresh row is not evidence');
  assert.equal(f.context.guard('draft-new-1', 'fresh-1', 'codex', {}), false, 'nor is a stream that names no draft');
  assert.equal(f.context.guard('draft-new-1', 'real-1', 'claude', { certain: true }), false, 'another provider');
  assert.equal(f.context.guard('draft-new-1', 'real-1', 'codex', { certain: true, cmdId: 'cmd-2' }), false, 'another command');
  // Results arrive in another order; some name the wrong PC, draft or provider.
  const results = {};
  for (let i = 20; i >= 1; i--) results['cmd-' + i] = { ok: true, threadId: 'real-' + i, deviceId: 'pc-a', draftId: 'draft-new-' + i };
  results['cmd-4'].deviceId = 'pc-b';
  results['cmd-5'].draftId = 'draft-new-6';
  results['cmd-6'].result = { provider: 'claude' };
  results['cmd-7'] = { ok: false, blocked: 'delivery_unknown', threadId: 'real-7' };
  f.context.reconcilePendingNewSessionBind({ rows: [] }, { results });
  assert.equal(f.binds.length, 16);
  for (const b of f.binds) {
    assert.equal(b.realId, b.draftId.replace('draft-new-', 'real-'));
    assert.equal(b.opts.certain, true);
    assert.equal(b.opts.cmdId, b.draftId.replace('draft-new-', 'cmd-'));
  }
  assert.deepEqual(Array.from(f.context.pendingNewSessionBinds.keys()).sort(),
    ['draft-new-4', 'draft-new-5', 'draft-new-6', 'draft-new-7']);
  // A listed run that names its draft binds it (not certain: it can still die); one session never serves two drafts.
  f.context.pendingNewSessionBinds.get('draft-new-4').groupId = 'group-4';
  const takenRow = { id: 'real-1' };
  f.context.reconcilePendingNewSessionBind({ rows: [takenRow], activeDirectRuns: [
    { draftId: 'draft-new-4', provider: 'codex', threadId: 'real-1' },
    { draftId: 'draft-new-5', provider: 'codex', threadId: 'run-5', deviceId: 'pc-a' },
    { draftId: 'draft-new-6', provider: 'codex', threadId: 'run-6', deviceId: 'pc-b' }
  ] }, null);
  assert.equal(takenRow.group, undefined, "another draft's session is not given this draft's group");
  assert.deepEqual(f.binds.slice(16).map(b => [b.draftId, b.realId, b.opts.exact, b.opts.certain]),
    [['draft-new-5', 'run-5', true, false]]);
  // The send's own answer replaces a tentative id; a second tentative one does not.
  f.context.draftAliasByRealId.set('run-early', 'draft-new-30');
  assert.equal(f.context.guard('draft-new-30', 'run-other', 'codex', { exact: true }), false);
  assert.equal(f.context.guard('draft-new-30', 'real-30', 'codex', { certain: true }), 'pass');
  // A draft that is gone waits for nothing.
  delete f.context.S.threadsCache['draft-new-7'];
  f.context.reconcilePendingNewSessionBind({ rows: [] }, null);
  assert.equal(f.context.pendingNewSessionBinds.has('draft-new-7'), false);
}

function draftTimingFollowsOnlyItsOwnBind() {
  const f = fixture();
  for (const i of [1, 2]) {
    const draft = 'draft-new-' + i, cmd = 'cmd-' + i;
    const msg = f.send(draft, cmd);
    f.context.notePromptWorkingStart(draft, cmd, msg.id);
  }
  f.S.threadsCache['real-1'] = { provider: 'codex', messages: [] };
  for (const certain of [false, true]) {
    f.context.movePendingDelivery('draft-new-1', 'real-1', certain);
    for (const map of [f.context.api.activePromptStarts, f.context.api.pendingResponsePaint]) {
      assert.equal(map.has('draft-new-1'), false);
      assert.equal(map.get('real-1').cmdId, 'cmd-1');
      assert.equal(map.get('draft-new-2').cmdId, 'cmd-2');
      assert.equal(map.size, 2);
    }
  }
}

async function checkStatusAndRefusalOutcomes() {
  const f = fixture();
  f.S.dispatchRemoteCommand = () => assert.fail('Check status and outcome settlement must never dispatch a send');
  const click = (tid, cmdId, action) => f.context.handleDeliveryAction({ target: { closest: () => ({ dataset:
    { deliveryThread: tid, deliveryId: cmdId, deliveryAction: action } }) } });

  // Explicit rejections with an error settle as failed. A bare negative acknowledgment needs confirmation.
  f.send('thread-acc', 'cmd-acc');
  f.context.noteDeliveryProgress('cmd-acc', f.receipt('cmd-acc', 'done', 1, {
    outcome: { ok: true, accepted: false, error: 'Prompt rejected by quota gate' }
  }));
  assert.equal(f.d('thread-acc').state, 'failed');
  assert.match(f.d('thread-acc').text, /Prompt rejected by quota gate/);
  assert.equal(f.context.deliveryStatus('thread-acc')[0].html.includes('data-prompt-status="working"'), false);

  f.send('thread-stf', 'cmd-stf');
  f.context.noteDeliveryProgress('cmd-stf', f.receipt('cmd-stf', 'done', 1, {
    outcome: { ok: true, started: false, error: 'Runner did not start' }
  }));
  assert.equal(f.d('thread-stf').state, 'failed');
  assert.match(f.d('thread-stf').text, /Runner did not start/);

  f.send('draft-new-acc', 'cmd-new-acc');
  f.context.noteDeliveryProgress('cmd-new-acc', f.receipt('cmd-new-acc', 'done', 1, {
    outcome: { ok: true, accepted: false, threadId: 'real-acc' }
  }));
  assert.equal(f.state.bound.length, 0, 'accepted:false must never bind a draft session');
  assert.equal(f.d('draft-new-acc').state, 'checking');
  assert.match(f.d('draft-new-acc').text, /Checking/);
  assert.doesNotMatch(f.context.deliveryStatus('draft-new-acc')[0].html, /data-prompt-status="working"/);
  f.context.noteDeliveryProgress('cmd-new-acc', f.receipt('cmd-new-acc', 'done', 2, {
    outcome: { ok: false, accepted: false, threadId: 'real-acc', error: 'Host did not accept this prompt' }
  }));
  assert.equal(f.state.bound.length, 0);
  assert.equal(f.d('draft-new-acc').state, 'failed');
  assert.match(f.d('draft-new-acc').text, /did not accept/);

  // An empty done outcome without verified ok/started enters checking/unconfirmed, never Working.
  f.send('thread-empty-done', 'cmd-empty-done');
  f.context.noteDeliveryProgress('cmd-empty-done', f.receipt('cmd-empty-done', 'done', 1, { outcome: {} }));
  assert.equal(f.d('thread-empty-done').state, 'checking');

  // 2. Check status is strictly read-only, respects offline mode, and preserves recovery controls when still uncertain.
  let lookups = 0;
  let answer = null;
  f.S.readDeliveryStatus = async (pc, id) => { lookups += 1; return typeof answer === 'function' ? answer(pc, id) : answer; };
  f.send('thread-rec', 'cmd-rec', { stage: 'transit', targetDeviceId: 'pc-a', state: 'uncertain', text: 'Delivery unconfirmed.' });

  // Offline Check status performs zero network lookups and keeps recovery actions intact.
  f.S.connMode = 'offline';
  await click('thread-rec', 'cmd-rec', 'check');
  assert.equal(lookups, 0, 'offline Check status makes zero RPC lookups');
  assert.equal(f.d('thread-rec').state, 'uncertain', 'recovery state preserved offline');
  assert.match(f.context.deliveryStatus('thread-rec')[0].html, /data-delivery-action="restore"/);

  // Back online, an unanswered/ambiguous Check status keeps uncertain recovery instead of locking out Restore for 30s.
  f.S.connMode = 'local';
  f.state.cloud = { ok: false, blocked: 'delivery_unknown' };
  await click('thread-rec', 'cmd-rec', 'check');
  assert.equal(lookups, 1);
  assert.equal(f.d('thread-rec').state, 'uncertain', 'still-uncertain lookup preserves Restore draft / Dismiss');
  assert.match(f.context.deliveryStatus('thread-rec')[0].html, /data-delivery-action="restore"/);

  // Once the PC reports a verified start on Check status, recovery resolves into Working.
  answer = () => f.receipt('cmd-rec', 'done', 2, { outcome: { ok: true, id: 'thread-rec' } });
  await click('thread-rec', 'cmd-rec', 'check');
  assert.equal(lookups, 2);
  assert.equal(f.d('thread-rec'), undefined);
  assert.match(f.context.deliveryStatus('thread-rec')[0].html, /data-prompt-status="working"/);
}

(async () => {
  await savedBeforeSend();
  await storageFailure();
  await receiptsPerPrompt();
  await twentyDraftsOutOfOrder();
  await terminalOutcomes();
  await cancelOnePrompt();
  await watcherAsksTheSamePc();
  await reloadRecovery();
  stagesAndTimings();
  draftsBindByNameOnly();
  draftTimingFollowsOnlyItsOwnBind();
  await checkStatusAndRefusalOutcomes();
  console.log('PASS delivery outbox: saved before send, storage failure, per-prompt receipts, 20 drafts out of order, ' +
    'stop, cancel of one held prompt, same-PC lookup, reload with files, timings, drafts bound by name only, ' +
    'accepted/started refusals & read-only Check status');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
