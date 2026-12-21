'use strict';
// Reproduce a notification racing an RPC on two independent channels.
const assert = require('node:assert/strict');
const {page,receipt,prompt,started}=require('./_prompt_fixture.cjs');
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
