'use strict';
// Run against a matching Hub checkout. Both endpoints use the real receipt
// protocol. Only the socket, provider and device state are fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fixture = require('./_prompt_fixture.cjs');
const { setTimeout: sleep } = require('node:timers/promises');
const root = path.resolve(process.env.THEO_PWA_ROOT || path.join(__dirname, '..'));
const hub = path.resolve(process.env.THEO_HUB_ROOT || path.join(root, '../theo-hub'));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-path-'));
os.homedir = () => home;
process.env.THEO_SMOKE_TEST = '1';
process.env.THEO_CLAIMED_CMDS_PATH = path.join(home, 'claims.json');
global.fetch = () => { throw Error('offline'); };
const { TheoRemoteBridge } = require(path.join(hub, 'remote'));
// Match the constructor's reload while keeping all actual servers offline.
for (const file of ['session-timing', 'session-delivery'])
  delete require.cache[require.resolve(path.join(hub, file))];
const delivery = require(path.join(hub, 'session-delivery'));
const starts = new Map(), listeners = new Map(), serviceMs = new Map();
const bridge = Object.assign(Object.create(TheoRemoteBridge.prototype), {
  deviceInfo: {id:'pc-a'}, processedCmdIds: new Set(),
  forwardStreamDeltaToLocalClients(frame) { listeners.get(frame.deliveryId)?.(frame); },
  async executeRemoteCommand(cmd) {
    starts.set(cmd.cmdId, (starts.get(cmd.cmdId) || 0) + 1);
    await sleep(serviceMs.get(cmd.cmdId));
    return {ok:true,started:true,id:cmd.threadId || 'real-' + cmd.cmdId};
  }
});
let seq = 0;
async function run(route, i) {
  const cmdId = 'cmd-path-' + (++seq);
  const isNew = !(i % 2);
  // Explicit simulated setup cost, independent of new vs resumed.
  const cold = (i % 4) < 2;
  serviceMs.set(cmdId, cold ? 50 : 5);
  const cmd = fixture.prompt({cmdId, targetDeviceId:'pc-a', createdAt: Date.now(), newSession:isNew,
    ...(isNew ? {draftThreadId:'draft-'+cmdId} : {id:'existing-'+cmdId, threadId:'existing-'+cmdId}),
    ...(i === 5 ? {attachments:[{name:'file.txt',dataUrl:'data:text/plain;base64,eA=='}]} : {})});
  let received, timing, notification;
  const link = route === 'local' ? 'local' : 'edge';
  const down = route === 'local' ? 1 : 25;
  const page = fixture.page({links:[link],rpc:async (msg, via) => {
    assert.equal(via,link);
    if (msg.type === 'send') client.noteWrite?.(msg.cmdId, route); // absent in the baseline
    await sleep(down);
    const result = await bridge.handleWsOrEdgeRpc(msg, {route,ingress:performance.now()});
    await sleep(down);
    if (msg.type === 'send') {
      assert.equal(result.deliveryVersion,1);
      received = performance.now();
    }
    if (result.timing) timing = result.timing;
    return {ok:true,result};
  }});
  Object.assign(page.box,{Date,performance,setTimeout,clearTimeout,edgeReconnectAttempts:0,localWsReconnectAttempts:0});
  const client = page.S.sendTimings = fixture.createTimings(()=>performance.now(),setImmediate);
  // A receipt can be slower than a small invalidation frame, especially
  // when an intermediary delays an RPC reply. Do not drop that hint.
  listeners.set(cmdId, frame => setTimeout(()=>{
    notification=performance.now();
    page.api.wakeDeliveryLookup(frame);
  },1));
  const begin = performance.now();
  client.begin(cmdId,cmd.draftThreadId || cmd.threadId,begin);
  const res = await page.api.dispatchRemoteCommand(cmd);
  const elapsed = performance.now()-begin;
  listeners.delete(cmdId);
  assert.equal(res.ok,true,JSON.stringify(res));
  assert.equal(page.sends().length,1);
  assert.equal(page.api.offerCount(),0);
  assert.equal(starts.get(cmdId),1);
  assert.ok(received);
  if (!process.argv.includes('--baseline')) {
    assert.match(timing?.token || '',/^[a-f0-9]{32}$/);
    assert.equal(timing.route,route);
    assert.ok(timing.ms.committed >= 0);
    assert.ok(!JSON.stringify(timing).includes(cmdId));
    const [trace] = client.traces();
    assert.equal(trace.token,timing.token);
    assert.equal(trace.hubRoute,route);
    assert.equal(trace.route,route);
    assert.ok(trace.client.started>=trace.client.receipt);
    assert.ok(trace.client.receipt>=trace.client.socketWrite);
    assert.ok(!JSON.stringify(trace).includes(cmdId));
    for (const [stage,value] of Object.entries(timing.ms))
      assert.ok(Math.abs(trace.hub[stage]-value)<=1,'missing or inaccurate Hub stage '+stage);
  }
  return {elapsed,receipt:received-begin,queries:page.lookups().length,trace:!!timing,isNew,cold,
    early:notification < received, ms:timing?.ms};
}
function stats(values) {
  const a = values.sort((a,b)=>a-b);
  const p = q => +a[Math.ceil(q*a.length)-1].toFixed(1);
  return {n:a.length, median:p(.5),p90:p(.9),worst:p(1),over5s:a.filter(x=>x>5000).length};
}
(async()=>{
  try {
    await delivery.recover(bridge);
    for (const route of ['local','relay']) {
      const combined=[];
      for (let batch=1;batch<=3;batch++) {
        const rows=[];
        for (const n of [1,1,8,20]) rows.push(...await Promise.all(Array.from({length:n},()=>run(route,seq%30))));
        combined.push(...rows);
        console.log(JSON.stringify({route,batch,receipt:stats(rows.map(r=>r.receipt)),start:stats(rows.map(r=>r.elapsed)),
          new:stats(rows.filter(r=>r.isNew).map(r=>r.elapsed)),resume:stats(rows.filter(r=>!r.isNew).map(r=>r.elapsed)),
          cold:stats(rows.filter(r=>r.cold).map(r=>r.elapsed)),warm:stats(rows.filter(r=>!r.cold).map(r=>r.elapsed)),
          early:rows.filter(r=>r.early).length,
          slowest:rows.slice().sort((a,b)=>b.elapsed-a.elapsed).slice(0,3).map(r=>r.ms && ({
            commit:r.ms.committed,admit:r.ms.admitted,claim:r.ms.claimed,record:r.ms.recorded})),
          missing:rows.filter(r=>!r.trace).length,queries:rows.reduce((n,r)=>n+r.queries,0)}));
      }
      const by = predicate => stats(combined.filter(predicate).map(r=>r.elapsed));
      console.log(JSON.stringify({route,batch:'all',receipt:stats(combined.map(r=>r.receipt)),
        start:by(()=>true),new:by(r=>r.isNew),resume:by(r=>!r.isNew),cold:by(r=>r.cold),warm:by(r=>!r.cold),
        early:combined.filter(r=>r.early).length,missing:combined.filter(r=>!r.trace).length}));
    }
    assert.equal(starts.size,180);
    assert.ok([...starts.values()].every(x=>x===1));
  } finally {
    await delivery.close(bridge);
    fs.rmSync(home,{recursive:true,force:true,maxRetries:4});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
