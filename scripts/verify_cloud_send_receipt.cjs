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
const watch = read('chat', 'function watchCloudDraft(', 'async function submitComposerPrompt(');
const receipt = read('transport', 'async function readCloudSendResult(', 'async function dispatchRemoteCommand(');
function fixture() {
  let now = 1, next, result;
  const bound = [], draft = { provider: 'codex', messages: [{ text: 'Question' }] };
  const S = {
    threadsCache: { 'draft-new-1': draft }, pendingNewSessionBind: { draftThreadId: 'draft-new-1' },
    cleanTargetThreadId: id => id, persistCache() {},
    bindDraftThreadToRealSession: (...args) => bound.push(args)
  };
  const context = {
    S, Date: { now: () => now }, renderChatView() {}, forgetGroupingDraftStart() {},
    setTimeout: fn => { next = fn; }, clearTimeout() {}, AbortController,
    lastCloudQueue: null, cloudCfg: { url: 'local', key: 'test' },
    fetch: async (_, options) => {
      assert.equal(JSON.parse(options.body).op, 'get_control');
      return { ok: true, json: async () => ({ docs: { queue: { results: { other: { id: 'wrong' }, cmd: result } } } }) };
    }
  };
  vm.runInNewContext(receipt + watch + "S.readCloudSendResult = readCloudSendResult; watchCloudDraft('draft-new-1', 'cmd');", context);
  return { S, draft, bound, tick: async (time, value) => { now = time; result = value; await next(); } };
}
(async () => {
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
  assert.match(failure.draft.cloudSend.text, /Account & Usage/);
  assert.equal(failure.draft.messages[0].text, 'Question');
  assert.equal(failure.S.pendingNewSessionBind.draftThreadId, 'draft-new-2');
  const race = fixture();
  race.S.appState = { activeDirectRuns: [{ draftId: 'draft-new-1', provider: 'codex', threadId: 'real' }] };
  await race.tick(80000, { ok: false, blocked: 'missing_provider' });
  assert.equal(race.bound[0][1], 'real');
  const stopped = fixture();
  delete stopped.draft.cloudSend;
  await stopped.tick(10000, { ok: true, id: 'late' });
  assert.equal(stopped.bound.length, 0);
  console.log('PASS cloud sends: delay, rejection, concurrent draft, exact run, stopped draft');
})().catch(err => { console.error(err); process.exitCode = 1; });
