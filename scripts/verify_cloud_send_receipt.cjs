'use strict';

// A cloud acknowledgement means queued. Only a matching receipt or named run proves the start.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function read(file, start, end) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8');
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
}
const watch = read('chat', 'const deliveryKey =', 'async function submitComposerPrompt(');
const receipt = read('transport', 'async function readCloudSendResult(', 'async function dispatchRemoteCommand(');
const dispatch = read('transport', 'async function dispatchRemoteCommand(', 'async function flushOutbox(');
async function verifyUncertainSend() {
  const posts = [];
  const S = {
    prefs: {}, outbox: [], STORAGE_KEYS: {}, recordFreqUsage() {}, saveJson() {},
    commandProviderRefusal() { return null; }
  };
  const api = {
    S, AbortController, setTimeout, clearTimeout, cleanTargetThreadId: v => v || '',
    localWsAuthed: false, localWsDevice: null, edgeWsAuthed: false, connMode: 'cloud',
    cloudCfg: { url: 'test', key: 'test' }, cloudCmdChain: Promise.resolve(),
    refreshCloudConfig() {}, renderOutboxBadge() {},
    async fetch(_, opts) {
      const body = JSON.parse(opts.body);
      if (body.op === 'get_control') return { ok: true, json: async () => ({ docs: {} }) };
      posts.push(body.patch.queue.commands[0]);
      return { ok: false, status: 504 };
    }
  };
  vm.runInNewContext(dispatch, api);
  const item = { type: 'send', id: 'cmd-test', threadId: 'thread', prompt: 'Start', createdAt: 12 };
  const result = await api.dispatchRemoteCommand({ ...item, id: item.threadId, cmdId: item.id });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].threadId, item.threadId);
  assert.equal(posts[0].id, item.id);
  assert.equal(result.blocked, 'delivery_unknown');
  assert.equal(S.outbox.length, 0);
  api.edgeWsAuthed = true;
  api.edgeWs = { readyState: 1 };
  api.sendWsRpc = async () => { throw new Error('ws_rpc_timeout'); };
  const lost = await api.dispatchRemoteCommand(item);
  assert.equal(lost.blocked, 'delivery_unknown');
  assert.equal(posts.length, 1, 'socket timeout must not dispatch again via cloud');
  assert.equal(S.outbox.length, 0);
  api.edgeWsAuthed = false;
  for (const ok of [true, false]) {
    S.cancelledSendIds = new Set();
    api.fetch = async (_, opts) => {
      posts.push(JSON.parse(opts.body).op);
      S.cancelledSendIds.add(item.id);
      return { ok, json: async () => ({ docs: {} }) };
    };
    const stopped = await api.dispatchRemoteCommand(item);
    assert.equal(stopped.blocked, 'cancelled');
    assert.deepEqual(posts.splice(1), ['get_control'], 'Stop during lookup must prevent posting');
    assert.equal(S.outbox.length, 0, 'a cancelled send must never enter the offline queue');
  }
}
function fixture(storage = {}, existing = false) {
  let now = 1, next, result;
  const bound = [], draft = { provider: 'codex', messages: [{ text: 'Question' }] };
  const S = {
    threadsCache: { 'draft-new-1': draft }, pendingNewSessionBind: { draftThreadId: 'draft-new-1' },
    cleanTargetThreadId: id => id, persistCache() {}, loadJson: key => JSON.parse(storage[key]),
    bindDraftThreadToRealSession: (...args) => bound.push(args)
  };
  const context = {
    localStorage: Object.defineProperties(storage, {
      setItem: { value(k, v) { storage[k] = v; }, configurable: true },
      removeItem: { value(k) { delete storage[k]; }, configurable: true }
    }),
    S, Date: { now: () => now, parse: Date.parse }, renderChatView() {}, forgetGroupingDraftStart() {},
    setTimeout: fn => { next = fn; }, clearTimeout() {}, AbortController,
    lastCloudQueue: null, cloudCfg: { url: 'local', key: 'test' },
    fetch: async (_, options) => {
      assert.equal(JSON.parse(options.body).op, 'get_control');
      return { ok: true, json: async () => ({ docs: { queue: { results: { other: { id: 'wrong' }, cmd: result } } } }) };
    }
  };
  vm.runInNewContext(receipt + watch + 'S.readCloudSendResult = readCloudSendResult;', context);
  if (!existing) context.watchCloudDraft('draft-new-1', 'cmd');
  return { S, draft, bound, context, tick: async (time, value) => { now = time; result = value; await next(); } };
}
(async () => {
  await verifyUncertainSend();
  const delay = fixture();
  assert.equal(delay.draft.cloudSend.state, 'waiting');
  await delay.tick(91000);
  assert.equal(delay.draft.cloudSend.state, 'delayed');
  assert.equal(delay.bound.length, 0);
  await delay.tick(735000, { ok: true, result: { sessionId: 'correct' } });
  assert.equal(delay.bound[0][1], 'correct');
  const failure = fixture();
  failure.S.pendingNewSessionBind = { draftThreadId: 'draft-new-2' };
  await failure.tick(80000, { ok: false, blocked: 'missing_provider', noRetry: true });
  assert.equal(failure.draft.cloudSend.state, 'failed');
  assert.match(failure.draft.cloudSend.text, /Accounts & Usage/);
  assert.equal(failure.draft.messages[0].text, 'Question');
  assert.equal(failure.S.pendingNewSessionBind.draftThreadId, 'draft-new-2');
  const gemini = fixture();
  gemini.draft.provider = 'antigravity';
  const pending = { ok: false, blocked: 'account_binding_uncertain', noRetry: true, draftId: 'draft-new-1' };
  gemini.context.noteDeliveryProgress('cmd', {
    deliveryVersion: 1, state: 'failed', revision: 1, cmdId: 'cmd', outcome: pending
  });
  assert.equal(gemini.draft.cloudSend.state, 'checking');
  await gemini.tick(5000, { ok: false, result: pending });
  assert.equal(gemini.bound.length, 0);
  assert.equal(gemini.draft.cloudSend.state, 'checking');
  gemini.S.appState = { activeDirectRuns: [{ draftId: 'draft-new-1', provider: 'antigravity', threadId: 'late' }] };
  await gemini.tick(10000);
  assert.equal(gemini.bound[0][1], 'late');
  const race = fixture();
  race.S.appState = { activeDirectRuns: [{ draftId: 'draft-new-1', provider: 'codex', threadId: 'real' }] };
  await race.tick(80000, { ok: false, blocked: 'missing_provider' });
  assert.equal(race.bound.length, 0, 'an explicit refusal wins over a tentative run');
  assert.equal(race.draft.cloudSend.state, 'failed');
  const early = fixture();
  early.S.threadsCache.real = { provider: 'codex', messages: [] };
  early.context.movePendingDelivery('draft-new-1', 'real', false);
  await early.tick(40000, { ok: false, error: 'Account unavailable' });
  assert.equal(early.S.threadsCache.real.cloudSend.state, 'failed');
  assert.equal(early.S.threadsCache.real.cloudSend.originalDraftId, 'draft-new-1');
  const cancelled = fixture();
  cancelled.draft.cloudSend.state = 'cancelled';
  await cancelled.tick(40000, { ok: true, id: 'late' });
  assert.equal(cancelled.draft.cloudSend.state, 'cancelled');
  assert.equal(cancelled.bound.length, 0);
  const stopped = fixture();
  delete stopped.draft.cloudSend;
  await stopped.tick(10000, { ok: true, id: 'late' });
  assert.equal(stopped.bound.length, 0);
  const storage = {};
  const sent = fixture(storage, true);
  sent.S.threadsCache.reply = { provider: 'codex', messages: [] };
  sent.context.saveDelivery('reply', { started: 1, state: 'sending', cmdId: 'cmd',
    rawText: 'Review it', refs: [{ name: 'report', stagedFile: 'file-1' }],
    message: { text: 'Review it', optimistic: true } });
  const refreshed = fixture(storage, true);
  refreshed.context.resumeDeliveries();
  await refreshed.tick(35000);
  const saved = refreshed.S.threadsCache.reply;
  assert.equal(saved.cloudSend.state, 'delayed');
  assert.equal(saved.cloudSend.refs[0].stagedFile, 'file-1');
  await refreshed.tick(50000, { ok: true, result: { ok: false, blocked: 'account_state_unavailable', error: 'Account busy' } });
  assert.equal(saved.cloudSend.state, 'failed');
  assert.match(saved.cloudSend.text, /Account busy/);
  assert.equal(saved.cloudSend.rawText, 'Review it');
  assert.equal(refreshed.bound.length, 0);
  const recovered = fixture(storage, true);
  recovered.context.resumeDeliveries();
  assert.equal(recovered.S.threadsCache.reply.cloudSend.state, 'failed');
  recovered.context.noteSendFlushed({ id: 'other', threadId: 'reply' }, { ok: true });
  assert.equal(recovered.S.threadsCache.reply.cloudSend.state, 'failed');
  recovered.context.noteSendFlushed({ id: 'cmd', threadId: 'reply' }, { ok: false, blocked: 'dispatch_uncertain' });
  assert.equal(recovered.S.threadsCache.reply.cloudSend.state, 'checking');
  await recovered.tick(31000);
  assert.equal(recovered.S.threadsCache.reply.cloudSend.state, 'uncertain');
  recovered.context.noteSendFlushed({ id: 'cmd', threadId: 'reply' }, { ok: true, out: { ok: true, via: 'direct' } });
  assert.equal(recovered.S.threadsCache.reply.cloudSend, undefined);
  assert.equal(Object.keys(storage).length, 0);
  // A socket deadline at 45s can precede successful direct completion at 60s.
  const unknown = { ok: false, blocked: 'delivery_unknown' };
  function slowReply() {
    const f = fixture({}, true);
    f.S.threadsCache.reply = { provider: 'codex', messages: [] };
    f.S.fetchThreadDetail = async tid => { assert.equal(tid, 'reply'); };
    f.context.saveDelivery('reply', { started: 1, state: 'sending', cmdId: 'cmd',
      rawText: 'Review it', reattach: ['photo.png'], message: { text: 'Review it', optimistic: true } });
    f.context.watchCloudDraft('reply', 'cmd', 1);
    return f;
  }
  const slow = slowReply();
  await slow.tick(45000, unknown);
  assert.equal(slow.S.threadsCache.reply.cloudSend.state, 'checking');
  await slow.tick(52000);
  assert.equal(slow.S.threadsCache.reply.cloudSend.state, 'checking');
  await slow.tick(60000, { ok: true, via: 'direct' });
  assert.equal(slow.S.threadsCache.reply.cloudSend, undefined);
  const lost = slowReply(), reply = lost.S.threadsCache.reply;
  const logged = { role: 'user', createdAt: new Date(61000).toISOString(),
    text: 'Review it\n\n[Attached Files saved on workstation]:\n- photo.png: `C:\\uploads\\photo.png`' };
  reply.messages.push({ ...logged, optimistic: true }, { ...logged, createdAt: new Date(0).toISOString() },
    { ...logged, text: 'Review it' }, { ...logged, text: logged.text.replace('photo.png', 'other.png') },
    { ...logged, text: 'Do not ' + logged.text });
  await lost.tick(45000, unknown);
  assert.equal(reply.cloudSend.state, 'checking');
  reply.messages.push(logged);
  await lost.tick(62000, unknown);
  assert.equal(reply.cloudSend, undefined, 'a saved attachment resolves an ambiguous failure');
  const refused = slowReply();
  await refused.tick(45000, unknown);
  refused.S.threadsCache.reply.messages.push(logged);
  await refused.tick(62000, { ok: false, blocked: 'missing_provider' });
  assert.equal(refused.S.threadsCache.reply.cloudSend.state, 'failed');
  const filesOnly = slowReply();
  Object.assign(filesOnly.S.threadsCache.reply.cloudSend, {
    rawText: '', sentPrompt: 'Please inspect the attached file(s): photo.png', sentFileNames: ['photo.png']
  });
  filesOnly.S.threadsCache.reply.messages.push({ ...logged,
    text: logged.text.replace('Review it', 'Please inspect the attached file(s): photo.png') });
  await filesOnly.tick(65000);
  assert.equal(filesOnly.S.threadsCache.reply.cloudSend, undefined);
  console.log('PASS cloud sends: delay, rejection, concurrent draft, exact run, stopped draft, reply reload and recovery');
})().catch(err => { console.error(err); process.exitCode = 1; });
