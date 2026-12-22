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
  assert.ok(!/cmd-|answer|same/.test(JSON.stringify(batches)));
  console.log('PASS response turn reuse, one-use grant, hidden and stale renders, offline, reordered and mixed-version delivery');
}
