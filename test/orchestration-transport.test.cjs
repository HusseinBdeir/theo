'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
const code = src.slice(src.indexOf('  async function requestAutoJob('),src.indexOf('  function isLocalWsAuthoritativeForDevice('));

function harness(reply) {
  const calls = [];
  const request = vm.runInNewContext(code + 'requestAutoJob', {
    crypto, localWsDevice:{id:'one'}, isLocalWsAuthoritativeForDevice:()=>true,
    localWs:{id:'local'}, edgeWs:{id:'edge',readyState:1}, edgeWsAuthed:true, connMode:'edge',
    requestWsStateResync:()=>calls.push('refresh'),
    sendWsRpc: async (ws,frame) => {
      calls.push(ws.id);
      if (reply && ws.id==='local') return reply();
      return {result:{ok:true,version:1,deviceId:frame.targetDeviceId,supported:true}};
    }
  });
  return {request,calls};
}

test('mirrored peers are queried through the relay, never the wrong local owner', async () => {
  const {request,calls}=harness();
  await request('two',{action:'state'});
  assert.deepEqual(calls,['edge']);
});

test('only reads can recover via another connection after timeout',async () => {
  const {request,calls}=harness(()=>{throw Error('ws_rpc_timeout');});
  await request('one',{action:'state'});
  assert.deepEqual(calls,['local','edge']);
  calls.length=0;
  await assert.rejects(request('one',{action:'start'}),/timeout/);
  assert.deepEqual(calls,['local']);
});

test('stale server state asks for a fresh snapshot and preserves the reason',async () => {
  const {request,calls}=harness(()=>({result:{ok:false,error:'Waiting for fresh THEO state'}}));
  await assert.rejects(request('one',{action:'state'}),/fresh THEO state/);
  assert.deepEqual(calls,['local','refresh']);
});
