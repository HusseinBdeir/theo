'use strict';
// Reproduce a notification racing an RPC on two independent channels.
const assert = require('node:assert/strict');
const {page,receipt,prompt,started}=require('./_prompt_fixture.cjs');
// Run the actual socket pending map, including the original 45s timeout.
// Only advance the timer we choose. A late reply must find no pending RPC.
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
async function stalledReply(route, scenario) {
  const p = page({links:[route]});
  const pending = new Map(), timers = new Map(), writes = [];
  Object.assign(p.box, {
    wsPendingRpcs: pending,
    setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  });
  vm.runInNewContext(src.slice(src.indexOf('  function sendWsRpc('), src.indexOf('  const wsBaselineBySocket')), p.box);
  const socket = route === 'local' ? p.box.localWs : p.box.edgeWs;
  socket.send = json => writes.push(JSON.parse(json));
  const answer = (index, result) => {
    const req = writes[index];
    const slot = pending.get(req.reqId);
    if (!slot) return false;
    timers.delete(slot.timer);
    pending.delete(req.reqId);
    slot.resolve({ok:true, result});
    return true;
  };
  const done = receipt('done', 4, {outcome:started});
  const sent = p.api.dispatchRemoteCommand(prompt({targetDeviceId:'pc-a'}));
  assert.equal(writes[0].cmd.type, 'send');
  const hint = {deliveryId:'cmd-a1',deviceId:'pc-a',revision:3};
  p.api.wakeDeliveryLookup({...hint,deviceId:'pc-b'});
  assert.equal(writes.length, 1);
  if (scenario === 'normal') {
    answer(0, done);
  } else if (scenario === 'hint') {
    p.api.wakeDeliveryLookup(hint);
    p.api.wakeDeliveryLookup({...hint,revision:4});
    assert.equal(writes.length, 2);
    answer(1, done);
  } else if (scenario === 'manual') {
    const lookup = p.api.readDeliveryStatus('pc-a','cmd-a1');
    answer(1, done);
    await lookup;
  } else {
    const tick = [...timers].find(([,ms]) => ms === 1250);
    assert.ok(tick, 'check before the 3s warning');
    tick[0]();
    if (scenario === 'timeout') answer(1, done);
    else {
      answer(1, {...done,deviceId:'pc-b'});
      await new Promise(setImmediate);
      assert.ok(pending.has(writes[0].reqId), 'wrong PC cannot release a send');
      answer(0, done);
    }
  }
  await new Promise(setImmediate);
  assert.equal(pending.size, 0, scenario);
  assert.equal(timers.size, 0, scenario);
  assert.equal(answer(0, receipt('received',1)), false);
  assert.equal((await sent).ok,true);
  assert.equal(p.api.offerCount(),0);
  assert.equal(writes.length, scenario === 'normal' ? 1 : 2);
  for (const w of writes.slice(1)) assert.deepEqual(w.cmd,{type:'deliveryStatus',targetDeviceId:'pc-a',deliveryId:'cmd-a1'});
}

async function chunks(route, fail) {
  const writes = [], acks = [];
  const upload = vm.runInNewContext('(' + src.slice(src.indexOf('  async function uploadLargeAttachmentsOverWs('),
    src.indexOf('  // --- Delivery v1:')).trim() + ')', {
    sendWsRpc: (_,frame) => new Promise(resolve => { writes.push(frame.cmd); acks.push(resolve); })
  });
  const dataUrl = 'A'.repeat(480000) + 'B'.repeat(480000) + 'C';
  const sent = upload({},route === 'edge','pc-a',[{name:'test.png',dataUrl}]);
  assert.equal(writes.length,3);
  acks[2]({ok:true,result:{ok:!fail}});
  acks[0]({ok:true});
  acks[1]({ok:true});
  await new Promise(setImmediate);
  assert.equal(writes.length, fail ? 3 : 5);
  for (const ack of acks.slice(3)) ack({ok:true});
  const [file] = await sent;
  if (fail) assert.equal(file.chunkUploadFailed,true);
  else {
    assert.equal(file.totalChunks,5);
    assert.ok(writes.every((w,i)=>w.chunkIndex === i && w.uploadId === file.uploadId));
    assert.equal(writes.map(w=>w.data).join(''),dataUrl);
  }
}
async function trial(route, when, device='pc-a',revision=4) {
  let step=0;
  const p=page({links:[route],rpc:cmd=>{
    const n=step++;
    if(n===when) p.api.wakeDeliveryLookup({deliveryId:'cmd-a1',deviceId:device,revision});
    const result=n===0 ? receipt('received',1) : n===1 && when===1 ? receipt('starting',2) :
      receipt('done',4,{outcome:started});
    return {ok:true,result};
  }});
  const result=await p.api.dispatchRemoteCommand(prompt({targetDeviceId:'pc-a'}));
  assert.equal(result.ok,true);
  assert.equal(p.sends().length,1);
  assert.equal(p.api.offerCount(),0);
  assert.equal(p.lookups().length,when+1);
  return p.clock()-1000;
}
(async()=>{
  for(const route of ['local','edge']) {
    const first=await trial(route,0),second=await trial(route,1);
    console.log({route,first,second});
    assert.equal(await trial(route,0,'other'),200);
    assert.equal(await trial(route,0,'pc-a',1),200);
    if (!process.argv.includes('--baseline')) {
      for (const scenario of ['normal','hint','manual','timeout','wrong']) await stalledReply(route,scenario);
      await chunks(route,false);
      await chunks(route,true);
      assert.equal(first,0);
      assert.equal(second,200);
      let reads=0;
      const p=page({links:[route],rpc:()=>{
        p.api.wakeDeliveryLookup({deliveryId:'cmd-a1',deviceId:'pc-a',revision:4});
        return {ok:true,result:++reads<=2?receipt('received',1):receipt('done',4,{outcome:started})};
      }});
      assert.equal((await p.api.dispatchRemoteCommand(prompt({targetDeviceId:'pc-a'}))).ok,true);
      assert.equal(p.clock()-1000,300,'duplicate hints cannot force a polling loop');
      assert.equal(p.api.offerCount(),0);
      const race=page({links:[route],rpc:cmd=>{
        if (cmd.type==='send') {
          race.S.cancelledSendIds=new Set([cmd.cmdId]);
          return {ok:true,result:receipt('received',1)};
        }
        assert.equal(cmd.deliveryId,'cmd-a1');
        assert.equal(cmd.type,'deliveryCancel');
        return {ok:true,result:receipt('cancelled',2)};
      }});
      const stopped=await race.api.dispatchRemoteCommand(prompt({targetDeviceId:'pc-a'}));
      assert.equal(stopped.ok,false);
      assert.deepEqual(Array.from(race.log.frames,f=>f.cmd.type),['send','deliveryCancel']);
      assert.equal(race.api.offerCount(),0);
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
