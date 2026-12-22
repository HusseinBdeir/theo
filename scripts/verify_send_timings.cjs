'use strict';
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
const factory = source.slice(source.indexOf('function createSendTimings('), source.indexOf('  S.sendTimings ='));
const create = require('node:vm').runInNewContext('(' + factory.trim() + ')');

// 1. Original baseline contract: bounded 128 FIFO, draft bind, privacy & frame scheduling.
{
  let tick = 0;
  const frames = [], trace = create(() => ++tick, f => frames.push(f));
  trace.begin('cmd-secret', 'draft-private', 0);
  trace.begin('cmd-two', 'thread-two', 1);
  trace.mark('cmd-secret', 'dispatch');
  trace.mark('cmd-secret', 'private');
  trace.bind('draft-private', 'thread-private');
  trace.output('thread-private', '');
  trace.output('thread-private', '');
  while (frames.length) frames.shift()();
  assert.equal(JSON.stringify(trace.snapshot()), '[{"dispatch":1,"firstOutput":2,"paintBy":3},{"paintBy":3}]');
  for (let i = 0; i < 200; i++) trace.begin(i, 'id', 1);
  assert.equal(trace.snapshot().length, 128);
}

// 2. Allowlisted Hub receipt.timing, privacy filtering, 2s boundary injections & unknown intervals.
{
  let clock = 100;
  const frames = [];
  const flushFrames = (dt = 8) => {
    const batch = frames.splice(0);
    clock += dt;
    for (const fn of batch) fn();
  };
  const trace = create(() => clock, f => frames.push(f));
  const corrHex = 'a'.repeat(32);

  // Inject 2000ms at local save, socket write, wire RTT, Hub commit, start, activity, and text boundaries.
  trace.begin('cmd-secret-1', 'draft-new-secret-1', clock);
  trace.noteStage('cmd-secret-1', 'saving');
  flushFrames(8); // first rAF
  flushFrames(8); // second rAF -> paintBy = 16
  clock = 100 + 2010; // +2s local commit
  trace.mark('cmd-secret-1', 'saved');
  trace.noteStage('cmd-secret-1', 'transit');
  clock += 2005; // +2s before socket write (e.g. reconnect)
  trace.noteReconnect(false);
  trace.noteReconnect(true);
  trace.noteWrite('cmd-secret-1', 'relay', 1);
  clock += 2030; // +2s wire RTT + 30ms Hub receiptReady
  trace.mark('cmd-secret-1', 'receipt');
  trace.noteHubTiming('cmd-secret-1', {
    token: corrHex,
    route: 'relay',
    cmdId: 'cmd-secret-1',
    threadId: 'real-secret-1',
    account: 'private@example.com',
    ms: {
      validated: 4,
      committed: 20,
      receiptReady: 30,
      queued: 32, admitted: 47,
      providerAccepted: 1990,
      rawId: 'leak',
      negative: -10,
      badNan: NaN,
      tooBig: 999999999
    }
  });
  clock += 2000; // +2s from receipt to verified start
  trace.noteStarted('cmd-secret-1', 'relay');
  trace.bind('draft-new-secret-1', 'real-secret-1', 'cmd-secret-1');

  clock += 2000; // +2s from verified start to first activity (tool/thinking, not text)
  trace.noteStream({ thread: 'real-secret-1', hasActivity: true, hasText: false });
  trace.noteStreamPaint({ thread: 'real-secret-1', hasActivity: true, hasText: false });
  flushFrames(12);

  clock += 2000; // +2s from first activity to first answer text
  trace.noteStream({ thread: 'real-secret-1', hasActivity: true, hasText: true, isDone: true });
  trace.noteStreamPaint({ thread: 'real-secret-1', hasActivity: true, hasText: true });
  flushFrames(14);

  const [tr] = trace.traces();
  assert.equal(tr.token, corrHex);
  assert.equal(tr.route, 'relay');
  assert.equal(tr.hubRoute, 'relay');
  assert.equal(tr.reconnects, 1);
  assert.equal(tr.outcome, 'started');
  assert.deepEqual(JSON.parse(JSON.stringify(tr.hub)),
    { validated: 4, committed: 20, receiptReady: 30, queued: 32, admitted: 47, providerAccepted: 1990 });

  // Verify every injected ~2000ms boundary is recovered within 150ms.
  const within = (val, target) => typeof val === 'number' && Math.abs(val - target) <= 150;
  assert.ok(within(tr.intervals.tapToSaved, 2000), `tapToSaved=${tr.intervals.tapToSaved}`);
  assert.ok(within(tr.intervals.saveToWrite, 2000), `saveToWrite=${tr.intervals.saveToWrite}`);
  assert.ok(within(tr.intervals.residualReceiptRtt, 2000), `residualReceiptRtt=${tr.intervals.residualReceiptRtt}`);
  assert.ok(within(tr.intervals.receiptToStarted, 2000), `receiptToStarted=${tr.intervals.receiptToStarted}`);
  assert.ok(within(tr.intervals.startedToActivity, 2000), `startedToActivity=${tr.intervals.startedToActivity}`);
  assert.ok(within(tr.intervals.activityToText, 2000), `activityToText=${tr.intervals.activityToText}`);
  assert.equal(tr.intervals.activityToPaint, 12);
  assert.equal(tr.intervals.textToPaint, 14);
  assert.equal(tr.intervals.hubCommit, 20);
  assert.equal(tr.intervals.hubReceiptReady, 10);
  assert.equal(tr.intervals.hubQueueWait, 15);
  assert.equal(tr.intervals.hubToProviderAccepted, 1970);

  assert.equal(tr.intervals.hubAcceptedToText, null);
  assert.equal(tr.intervals.hubTextToFlush, null);
  trace.noteHubStreamTiming({ token: corrHex, route: 'local', ms: { firstOutput: 100 } });
  trace.noteHubStreamTiming({ token: 'b'.repeat(32), route: 'relay', ms: { firstOutput: 200 } });
  trace.noteHubStreamTiming({
    token: corrHex, route: 'relay', ms: { firstOutput: 4100, firstTextFlush: 4117, secret: 42 }
  });
  trace.noteHubStreamTiming({ token: corrHex, route: 'relay', ms: { firstOutput: 4200 } });
  const updated = trace.traces()[0];
  assert.equal(updated.hub.secret, undefined);
  assert.equal(updated.intervals.hubAcceptedToText, 2110);
  assert.equal(updated.intervals.hubTextToFlush, 17);

  // Privacy guard: zero raw IDs, account names, or unallowlisted tokens anywhere in exports.
  trace.begin('cmd-bad-tok', 'thread-bad', clock);
  const badRawId = ['cmd', 'bad', 'tok'].join('-');
  trace.noteHubTiming('cmd-bad-tok', {
    token: badRawId,
    route: 'websocket_raw',
    ms: { committed: 2005 }
  }, { late: true });
  trace.mark('cmd-bad-tok', 'receipt');
  const [, lateTr] = trace.traces();
  assert.equal(lateTr.token, null, 'non-HMAC token rejected');
  assert.equal(lateTr.hubRoute, null, 'non-allowlisted route rejected');
  assert.equal(lateTr.lateReceipt, true);
  assert.equal(lateTr.intervals.residualReceiptRtt, null, 'late receipt keeps residual RTT unknown');
  assert.equal(lateTr.intervals.tapToStarted, null, 'unstarted turn keeps tapToStarted unknown');
  assert.equal(lateTr.intervals.startedToText, null, 'missing text keeps startedToText unknown');

  const view = trace.formatTraces();
  const serialized = JSON.stringify({ snap: trace.snapshot(), traces: trace.traces(), view });
  for (const secret of ['cmd-secret-1', 'draft-new-secret-1', 'real-secret-1', 'private@example.com', 'cmd-bad-tok', 'thread-bad', 'leak']) {
    assert.equal(serialized.includes(secret), false, `exported trace must not leak ${secret}`);
  }
  assert.equal(view.count, 2);
  assert.ok(view.text.includes('[relay]') && view.summary.tapToSaved.p50 === 2010);
}

// 3. Overlapping turns on the same session and concurrent drafts correlated by cmd.
{
  let clock = 500;
  const trace = create(() => clock, f => f());

  // Turn A is started and actively running on thread-shared.
  trace.begin('cmd-turn-a', 'thread-shared', 500);
  clock = 510;
  trace.mark('cmd-turn-a', 'saved');
  trace.noteWrite('cmd-turn-a', 'local', 0);
  clock = 530;
  trace.mark('cmd-turn-a', 'receipt');
  clock = 600;
  trace.noteStarted('cmd-turn-a', 'local');

  // Turn B is submitted on the same thread-shared and queued on the PC behind Turn A.
  clock = 650;
  trace.begin('cmd-turn-b', 'thread-shared', 650);
  clock = 655;
  trace.mark('cmd-turn-b', 'saved');
  trace.noteWrite('cmd-turn-b', 'local', 0);
  clock = 670;
  trace.mark('cmd-turn-b', 'receipt');
  trace.noteStage('cmd-turn-b', 'queued');

  // Turn A streams tool activity at 700 and answer text at 850 while Turn B is still queued.
  clock = 700;
  trace.noteStream({ thread: 'thread-shared', hasActivity: true, hasText: false });
  clock = 850;
  trace.noteStream({ thread: 'thread-shared', hasActivity: true, hasText: true, isDone: true });

  let [trA, trB] = trace.traces();
  assert.equal(trA.client.firstActivity, 200, 'Turn A gets its own activity');
  assert.equal(trA.client.firstText, 350, 'Turn A gets its own answer text');
  assert.equal(trB.client.firstActivity, undefined, 'queued Turn B must not steal Turn A stream activity');
  assert.equal(trB.client.firstText, undefined, 'queued Turn B must not steal Turn A stream text');

  // Turn B now claims the slot, starts at 900, streams activity at 960 and text at 1100.
  clock = 880;
  trace.noteStage('cmd-turn-b', 'starting');
  clock = 900;
  trace.noteStarted('cmd-turn-b', 'local');
  trace.output('thread-shared', '', 'cmd-turn-a');
  trace.noteStream({thread:'thread-shared', cmdId:'cmd-turn-a', hasText:true, isDone:true});
  trace.noteStreamPaint({thread:'thread-shared', cmdId:'cmd-turn-a', hasText:true});
  assert.equal(trace.traces()[1].client.firstOutput, undefined, 'a late frame belongs to the earlier turn');
  assert.equal(trace.traces()[1].client.firstText, undefined);
  clock = 960;
  trace.noteStream({ thread: 'thread-shared', hasActivity: true, hasText: false });
  clock = 1100;
  trace.noteStream({ thread: 'thread-shared', hasActivity: true, hasText: true, isDone: true });

  [trA, trB] = trace.traces();
  assert.equal(trA.client.firstText, 350, 'completed Turn A timings remain immutable');
  assert.equal(trB.client.started, 250);
  assert.equal(trB.client.firstActivity, 310);
  assert.equal(trB.client.firstText, 450);
}

// A stale frame must not close the current timing record or retire Working.
{
  const vm = require('node:vm');
  const trace = create(() => 25);
  trace.begin('cmd-test', 'session', 0);
  trace.noteStarted('cmd-test', 'relay');
  const activity = [];
  const box = {
    S: { sendTimings: trace, isDoorProvider: () => true, providerOfFeature: p => p,
      noteTurnRealActivity: (...args) => activity.push(args) },
    liveStreamsByThreadId: new Map([['session', { runKey: 'run', seq: 12, updatedAt: 120 }]]),
    cleanTargetThreadId: x => x || ''
  };
  const start = source.indexOf('  function handleStreamDelta(rawDelta) {');
  const end = source.indexOf('  function rejectPendingRpcsForSocket', start);
  assert.ok(start > 0 && end > start);
  vm.runInNewContext(source.slice(start, end), box);
  box.handleStreamDelta({ provider: 'claude', threadId: 'session', runKey: 'run', seq: 11,
    updatedAt: 110, status: 'completed', textDelta: 'old', fullText: 'old' });
  assert.equal(activity.length, 0);
  assert.equal(trace.traces()[0].client.firstText, undefined);
  assert.equal(trace.noteStream({ thread: 'session', hasText: true }), true);
}

console.log('PASS bounded browser timing, correct draft, privacy, Hub timing allowlist, 2s boundary recovery, overlapping turns and trace viewer');

// A deterministic frame clock also covers two sends reusing one runner key,
// a delayed original grant, an old status reply and an offline batch.
{
  const reporter = source.slice(source.indexOf('function createResponseReporter('),source.indexOf('  async function responseRequest('));
  let clock=0;
  const jobs=[],frames=[],batches=[];
  const node={isConnected:true,checkVisibility:()=>true,contains:n=>n===node};
  const document={hidden:false,elementFromPoint:()=>node,
    createTreeWalker:()=>({nextNode:()=>({data:'answer',parentElement:{closest:()=>null}})}),
    createRange:()=>({setStart(){},setEnd(){},getBoundingClientRect:()=>({width:40,height:10,x:1,y:1})})};
  const make=require('node:vm').runInNewContext('('+reporter.trim()+')',{
    document,NodeFilter:{SHOW_TEXT:4},performance:{now:()=>clock},requestAnimationFrame:f=>frames.push(f),
    setTimeout:(f,n)=>jobs.push({f,n})
  });
  const view=make(async (pc,{items})=>{batches.push(...items);throw Error('offline');},'155.144.0');
  const frame={runKey:'same',deviceId:'one'};
  for (let i=1;i<=5;i++){
    const token=String(i).repeat(32),key='cmd-'+i;
    const give=()=>view.receipt(key,'one',{deviceId:'one',cmdId:key,timing:{token},responseGrant:'a'.repeat(32)});
    view.begin(key,clock);
    view.receipt(key,'one',{deviceId:'one',cmdId:key,timing:{token}});
    if (i<4) give();
    clock+=500;
    view.delta(frame,token,true,true,false);
    document.hidden=i===3;
    view.visibility();
    view.render('same',node,()=>i!==2);
    while(frames.length){clock+=16;frames.shift()();}
    document.hidden=false;
    if (i===4) give();
  }
  for (const job of jobs) job.f();
  assert.equal(JSON.stringify(batches.map(r=>r.reason||r.paint)),'[532,"stale","hidden",532]');
  assert.ok(batches.every(r=>r.paintState===undefined));
  assert.ok(!/cmd-|answer|same/.test(JSON.stringify(batches)));
  console.log('PASS response turn reuse, one-use grant, hidden and stale renders, offline, reordered and mixed-version delivery');
}

// Contract v1 visibility states (offscreen vs unobserved), late mounting, delayed eligibility,
// token-after-render, background wait, stale tokenless runKey reuse, duplicates, and OF-2 merge identity.
(async () => {
  const vm = require('node:vm');
  const reporter = source.slice(source.indexOf('function createResponseReporter('), source.indexOf('  async function responseRequest('));
  let clock = 100;
  let hidden = false;
  let isVisible = true;
  const jobs = [], frames = [], batches = [];
  const node = { isConnected: true, checkVisibility: () => true, contains: n => n === node };
  const document = {
    get hidden() { return hidden; },
    elementFromPoint: () => (isVisible ? node : null),
    createTreeWalker: () => ({ nextNode: () => ({ data: 'answer', parentElement: { closest: () => null } }) }),
    createRange: () => ({ setStart() {}, setEnd() {}, getBoundingClientRect: () => ({ width: 40, height: 10, x: 1, y: 1 }) })
  };
  const make = vm.runInNewContext('(' + reporter.trim() + ')', {
    document,
    NodeFilter: { SHOW_TEXT: 4 },
    performance: { now: () => clock },
    requestAnimationFrame: f => frames.push(f),
    setTimeout: (f, n) => { const j = { f, at: clock + n, off: false }; jobs.push(j); return j; },
    clearTimeout: j => { if (j) j.off = true; }
  });
  const advance = async dt => {
    clock += dt;
    for (const j of jobs.splice(0)) {
      if (j.off) continue;
      if (j.at <= clock) j.f();
      else jobs.push(j);
    }
    await Promise.resolve();
    await Promise.resolve();
  };
  const flushRaf = (dt = 16) => {
    const fns = frames.splice(0);
    clock += dt;
    for (const fn of fns) fn();
  };
  const view = make(async (_pc, { items }) => batches.push(...items), '155.160.3', 400);
  const tok = c => String(c).repeat(32);
  const grant = c => String(c).repeat(32);

  // 1. Unobserved: never mounted before 400ms deadline; late render after deadline produces no second sample.
  view.begin('cmd-unobs', clock);
  view.receipt('cmd-unobs', 'pc1', { cmdId: 'cmd-unobs', deviceId: 'pc1', timing: { token: tok('1') }, responseGrant: grant('a') });
  await advance(50);
  view.delta({ runKey: 'rk-unobs', deviceId: 'pc1' }, tok('1'), true, true, true);
  await advance(410);
  isVisible = true;
  view.render('rk-unobs', node, () => true);
  flushRaf(); flushRaf();
  await advance(300);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].reason, 'offscreen');
  assert.equal(batches[0].paintState, 'unobserved');
  assert.equal(batches[0].paint, undefined);

  // 2. Confirmed real offscreen: mounted and checked while non-visible through deadline.
  isVisible = false;
  view.begin('cmd-off', clock);
  view.receipt('cmd-off', 'pc1', { cmdId: 'cmd-off', deviceId: 'pc1', timing: { token: tok('2') }, responseGrant: grant('b') });
  await advance(40);
  view.delta({ runKey: 'rk-off', deviceId: 'pc1' }, tok('2'), true, true, false);
  view.render('rk-off', node, () => true);
  flushRaf();
  await advance(420);
  await advance(300);
  assert.equal(batches.length, 2);
  assert.equal(batches[1].reason, 'offscreen');
  assert.equal(batches[1].paintState, 'offscreen');

  // 3. Late mounting within bounded window: arrival at +40ms, mounted at +200ms -> paint reflects mount, not arrival.
  isVisible = true;
  const tLate0 = clock;
  view.begin('cmd-late-mount', tLate0);
  view.receipt('cmd-late-mount', 'pc1', { cmdId: 'cmd-late-mount', deviceId: 'pc1', timing: { token: tok('3') }, responseGrant: grant('c') });
  await advance(40);
  view.delta({ runKey: 'rk-late-mount', deviceId: 'pc1' }, tok('3'), true, true, false);
  await advance(160);
  view.render('rk-late-mount', node, () => true);
  flushRaf(16); flushRaf(16);
  await advance(500);
  assert.equal(batches.length, 3);
  assert.equal(batches[2].firstText, 40);
  assert.equal(batches[2].paint, 232);
  assert.equal(batches[2].reason, undefined);
  assert.equal(batches[2].paintState, undefined);

  // 4. Delayed eligibility while mounted (e.g. scrolled up / fadeIn at +30ms, scrolled into view at +190ms).
  isVisible = false;
  const tDelay0 = clock;
  view.begin('cmd-delay-vis', tDelay0);
  view.receipt('cmd-delay-vis', 'pc1', { cmdId: 'cmd-delay-vis', deviceId: 'pc1', timing: { token: tok('4') }, responseGrant: grant('d') });
  await advance(30);
  view.delta({ runKey: 'rk-delay-vis', deviceId: 'pc1' }, tok('4'), true, true, false);
  view.render('rk-delay-vis', node, () => true);
  flushRaf(16);
  await advance(144); // +190ms total (< 430ms deadline)
  isVisible = true;
  view.recheck();
  flushRaf(16); flushRaf(16);
  await advance(500);
  assert.equal(batches.length, 4);
  assert.equal(batches[3].paint, 222);
  assert.equal(batches[3].paintState, undefined);

  // 5. Token arriving after render and reused runKey after tokenless stream.
  view.begin('cmd-stale-orphan', clock);
  await advance(20);
  view.delta({ runKey: 'rk-shared', deviceId: 'pc1' }, undefined, true, false, false);
  await advance(80);
  const tReuse0 = clock;
  view.begin('cmd-reuse-clean', tReuse0);
  view.receipt('cmd-reuse-clean', 'pc1', { cmdId: 'cmd-reuse-clean', deviceId: 'pc1', timing: { token: tok('5') }, responseGrant: grant('e') });
  // Duplicate receipt & duplicate token ignored:
  view.receipt('cmd-reuse-clean', 'pc1', { cmdId: 'cmd-reuse-clean', deviceId: 'pc1', timing: { token: tok('5') }, responseGrant: grant('f') });
  await advance(30);
  view.delta({ runKey: 'rk-shared', deviceId: 'pc1' }, undefined, true, false, false);
  await advance(50);
  // Text arrives before token, render runs, then token arrives on follow-up frame:
  view.delta({ runKey: 'rk-shared', deviceId: 'pc1' }, undefined, true, true, false);
  view.render('rk-shared', node, () => true);
  await advance(20);
  view.delta({ runKey: 'rk-shared', deviceId: 'pc1' }, tok('5'), true, true, true);
  flushRaf(16); flushRaf(16);
  await advance(300);
  assert.equal(batches.length, 5);
  assert.equal(batches[4].paint, 132);
  assert.equal(batches[4].reason, undefined);
  assert.equal(batches[4].paintState, undefined);

  // A rerender replaces a detached target between the two frame callbacks.
  const key = 'cmd-redraw';
  view.begin(key, clock);
  view.receipt(key, 'pc1', { cmdId: key, deviceId: 'pc1', timing: { token: tok('6') }, responseGrant: grant('f') });
  view.delta({ runKey: key, cmdId: key, deviceId: 'pc1' }, tok('6'), true, true, false);
  const old = { ...node };
  view.render(key, old, () => true);
  flushRaf();
  old.isConnected = false;
  view.render(key, node, () => true);
  flushRaf(); flushRaf(); flushRaf();
  await advance(300);
  assert.equal(batches.length, 6);
  assert.ok(batches[5].paint >= 32);
  assert.equal(batches[5].reason, undefined);

  // A valid token from a different command must not link to this send.
  const mismatch = 'cmd-conflict';
  view.begin(mismatch, clock);
  view.receipt(mismatch, 'pc1', { cmdId: mismatch, deviceId: 'pc1', timing: { token: tok('7') }, responseGrant: grant('a') });
  view.delta({ runKey: mismatch, cmdId: 'other', deviceId: 'pc1' }, tok('7'), true, true, false);
  view.render(mismatch, node, () => true);
  flushRaf(); flushRaf();
  await advance(700);
  assert.equal(batches.length, 6);

  // A suspended phone can deliver the first text only after returning.
  const resumed = 'cmd-resume';
  view.begin(resumed, clock);
  view.receipt(resumed, 'pc1', { cmdId: resumed, deviceId: 'pc1', timing: { token: tok('8') }, responseGrant: grant('a') });
  hidden = true; view.visibility();
  await advance(40000);
  hidden = false; view.visibility();
  view.delta({ runKey: resumed, deviceId: 'pc1' }, tok('8'), true, true, false);
  view.render(resumed, node, () => true);
  flushRaf(); flushRaf();
  await advance(300);
  assert.equal(batches.length, 7);
  assert.equal(batches[6].reason, 'hidden');
  assert.equal(batches[6].firstText, 40000);
  assert.equal(batches[6].paint, undefined);

  // Revealed at the deadline without a fresh frame pair.
  const edge = 'cmd-at-deadline';
  view.begin(edge, clock);
  view.receipt(edge, 'pc1', { cmdId: edge, deviceId: 'pc1', timing: { token: tok('9') }, responseGrant: grant('a') });
  view.delta({ runKey: edge, deviceId: 'pc1' }, tok('9'), true, true, false);
  isVisible = false;
  view.render(edge, node, () => true);
  flushRaf();
  isVisible = true;
  await advance(400); await advance(300);
  assert.equal(batches.length, 8);
  assert.equal(batches[7].paintState, 'unobserved');
  assert.equal(batches[7].paint, undefined);

  // 6. OF-2 mergeRemoteThreads preserves non-enumerable responseRun only for verified matching turn, never guessing.
  const mergeStart = source.indexOf('  function mergeRemoteThreads(');
  const mergeEnd = source.indexOf('  // Grouping starts', mergeStart);
  const lsrStart = source.indexOf('  function lastSubstantiveResponseRun(');
  const lsrEnd = source.indexOf('  S.lastSubstantiveResponseRun =', lsrStart);
  const streamMsg = { id: 'stream-rk1', role: 'assistant', text: 'Answer text', isStreaming: true };
  Object.defineProperty(streamMsg, 'responseRun', { value: 'rk-merge-1', configurable: true });
  const mBox = {
    S: {
      isDoorProvider: () => true,
      setBoundedMap() {},
      appState: { rows: [] },
      threadsCache: {
        t1: {
          id: 't1', provider: 'claude', deviceId: 'pc1',
          messages: [
            { id: 'u0', role: 'user', text: 'Repeat prompt' },
            { id: 'a0', role: 'assistant', text: 'Answer text' },
            { id: 'opt-1', role: 'user', text: 'Repeat prompt\n\nAttached: a.txt', optimistic: true, optimisticAt: Date.now() },
            streamMsg
          ]
        }
      }
    },
    remoteThreadEndsStream: () => true,
    storedThreadCopyIsTaken: () => true,
    liveStreamsByThreadId: new Map(),
    lastLiveThreadCopyAtById: new Map(),
    pendingThreadRequests: new Map(),
    Date, Object, Array, Number, String, Boolean, Math
  };
  vm.runInNewContext(
    source.slice(lsrStart, lsrEnd) + '\n' + source.slice(mergeStart, mergeEnd) +
    '\nthis.merge = mergeRemoteThreads; this.lastRun = lastSubstantiveResponseRun;',
    mBox
  );
  const liveMessages = mBox.S.threadsCache.t1.messages.slice();
  const incoming = (answer, userId = 'opt-1') => [
    ...liveMessages.slice(0, 2),
    { id: userId, role: 'user', text: 'Repeat prompt' },
    Object.freeze({ id: 'new', role: 'assistant', text: 'Answer text', ...answer })
  ];
  function assertNoTransfer(messages, fields = {}, cached = false) {
    const thread = { id: 't1', provider: 'claude', deviceId: 'pc1' };
    mBox.S.threadsCache.t1 = { ...thread, messages: liveMessages.slice() };
    mBox.merge({ t1: { ...thread, messages, ...fields } }, { markFresh: true, cached });
    assert.equal(mBox.lastRun('t1'), '');
  }
  assertNoTransfer(incoming({text:'Some other answer',isStreaming:true}));
  assertNoTransfer(incoming({streamCmdId:'different'}));
  assertNoTransfer(incoming({}), {provider:'codex'});
  assertNoTransfer(incoming({}), {deviceId:'pc2'});
  assertNoTransfer(incoming({}), {}, true);
  assertNoTransfer(incoming({},'unrelated').slice(2));
  assertNoTransfer(incoming({}), {isHistoricalWindow:true});
  mBox.S.threadsCache.t1 = { id: 't1', provider: 'claude', deviceId: 'pc1', messages: liveMessages.slice(2) };
  mBox.merge({ t1: { id: 't1', provider: 'claude', deviceId: 'pc1', hasEarlier: true,
    messages: incoming({}, 'persisted-first').slice(2) } }, { markFresh: true });
  assert.equal(mBox.lastRun('t1'), '');
  mBox.S.threadsCache.t1 = { id: 't1', provider: 'claude', deviceId: 'pc1', messages: liveMessages.slice(2) };
  mBox.merge({ t1: { id: 't1', provider: 'claude', deviceId: 'pc1',
    messages: incoming({}, 'persisted-first').slice(2) } }, { markFresh: true });
  assert.equal(mBox.lastRun('t1'), 'rk-merge-1');
  mBox.S.threadsCache.t1.messages = liveMessages.slice();
  // Stale snapshot containing only prior turn a0 with identical prompt must NOT steal rk-merge-1:
  mBox.merge({
    t1: {
      id: 't1', provider: 'claude', deviceId: 'pc1',
      messages: [
        { id: 'u0', role: 'user', text: 'Repeat prompt' },
        { id: 'a0', role: 'assistant', text: 'Answer text' }
      ]
    }
  }, { markFresh: true });
  assert.equal(mBox.lastRun('t1'), '', 'prior turn a0 must not inherit newer turn responseRun');

  // Re-seed active stream turn and merge fresh persisted turn a1 for that exact prompt:
  mBox.S.threadsCache.t1.messages = liveMessages.slice();
  mBox.merge({
    t1: {
      id: 't1', provider: 'claude', deviceId: 'pc1',
      messages: [
        { id: 'u0', role: 'user', text: 'Repeat prompt' },
        { id: 'a0', role: 'assistant', text: 'Answer text' },
        { id: 'u1', role: 'user', text: '[Repo: theo (bhfirms/theo)]\nRepeat prompt\n\n[Attached Files saved on workstation]:\n- a.txt: `C:/x`' },
        Object.freeze({ id: 'a1', role: 'assistant', text: 'Answer text complete.' })
      ]
    }
  }, { markFresh: true });
  assert.equal(mBox.lastRun('t1'), 'rk-merge-1', 'verified persisted turn preserves responseRun');
  assert.equal(JSON.stringify(mBox.S.threadsCache.t1).includes('rk-merge-1'), false, 'responseRun stays non-enumerable');
  console.log('PASS paintState contract, late mount vs unobserved, delayed eligibility, sticky identity and OF-2 merge guard');
})();
