'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
const code = src.slice(src.indexOf('  async function requestPwaAudit('), src.indexOf('  async function requestAutoQueue('));
const owner = 'theo-laptop';
const ack = { ok: true, deviceId: owner, rev: 2, pwaAudit: { deviceId: owner, rev: 2 } };

function checkConfirmed(reply) {
  assert.ok(Number.isSafeInteger(reply.pwaAudit.confirmedAt));
  assert.equal(reply.pwaAudit.offline, false);
  assert.deepEqual(JSON.parse(JSON.stringify(reply)), {
    ...ack, pwaAudit:{...ack.pwaAudit, confirmedAt:reply.pwaAudit.confirmedAt, offline:false}
  });
  assert.equal(ack.pwaAudit.confirmedAt, undefined);
}

function request(context) {
  return vm.runInNewContext(code + 'requestPwaAudit', {
    crypto, AbortSignal, localWsDevice: { id: owner }, localWs: {}, edgeWs: { readyState: 1 },
    isLocalWsAuthoritativeForDevice: () => true, edgeWsAuthed: true,
    connMode: 'local', localBridgeBase: 'http://fixture.invalid', ...context
  });
}

test('local HTTP uses the authenticated bridge and preserves the request ID', async () => {
  let body;
  const send = request({
    edgeWsAuthed: false, isLocalWsAuthoritativeForDevice: () => false,
    authFetchLocal: async (url, init) => {
      assert.equal(url, 'http://fixture.invalid/api/rpc');
      assert.equal(init.method, 'POST');
      body = JSON.parse(init.body);
      return { json: () => ack };
    }
  });
  const cmd = { action: 'setMode', app: 'theo', mode: 'auto', requestId: crypto.randomUUID() };
  checkConfirmed(await send(owner, cmd));
  assert.ok(Number.isSafeInteger(body.command.createdAt));
  assert.deepEqual(body, { type: 'pwaAudit', targetDeviceId: owner, command: { ...cmd, createdAt: body.command.createdAt } });
});

test('a mirrored owner goes through the relay and a lost reply never replays a write', async () => {
  const edgeWs = { readyState: 1 };
  let count = 0;
  const send = request({
    edgeWs, localWsDevice: { id: 'peer' },
    sendWsRpc: async (socket, frame) => {
      count++;
      assert.equal(socket, edgeWs);
      assert.equal(frame.type, 'rpc_cmd');
      assert.equal(frame.targetDeviceId, owner);
      assert.equal(frame.cmd.command.action, 'run');
      throw Error('timeout');
    }
  });
  await assert.rejects(send(owner, { action: 'run', scope: 'all' }), /timeout/);
  assert.equal(count, 1);
});

test('state and command confirmations require the right host and revision', async () => {
  for (const result of [
    { ...ack, deviceId: 'peer' }, { ...ack, pwaAudit: { deviceId: 'peer', rev: 3 } },
    { ...ack, rev: 3 }, { ...ack, pwaAudit: null }
  ]) {
    const send = request({ sendWsRpc: async () => ({ result }) });
    await assert.rejects(send(owner, { action: 'pause' }), /Unconfirmed/);
  }
  const send = request({ sendWsRpc: async (_, frame) => {
    assert.match(frame.cmd.command.requestId, /^[a-f0-9-]{36}$/);
    return { result: ack };
  } });
  checkConfirmed(await send(owner, { action: 'state' }));
});

test('browser cancellation uses only the selected live host and never retries a lost reply',async()=>{
  const id=crypto.randomUUID();
  const active={deviceId:owner,jobs:[{id,state:'queued'}]};
  for (const route of ['http','local','relay','lost','wrong']) {
    const localWs={},edgeWs={readyState:1};
    let calls=0;
    function confirm(cmd) {
      calls++;
      assert.equal(cmd.type,'browserWork');
      assert.equal(cmd.targetDeviceId,owner);
      assert.equal(cmd.command.id,id);
      assert.equal(cmd.command.action,'cancel');
      assert.ok(Number.isSafeInteger(cmd.command.createdAt));
      if (route==='lost') throw Error('lost');
      return {ok:true,deviceId:route==='wrong'?'peer':owner,browserWork:active};
    }
    const send=vm.runInNewContext(code+'requestBrowserWork',{
      AbortSignal, localWsDevice:{id:owner},localWs,edgeWs,
      isLocalWsAuthoritativeForDevice:()=>route==='local',edgeWsAuthed:route!=='http',
      connMode:'local',localBridgeBase:'http://fixture.invalid',
      sendWsRpc:async(socket,frame)=>{
        assert.equal(socket,route==='local'?localWs:edgeWs);
        return {result:confirm(frame.cmd)};
      },
      authFetchLocal:async(url,init)=>({json:()=>confirm(JSON.parse(init.body))})
    });
    const sent=send(owner,{id,action:'cancel'});
    if(route==='lost'||route==='wrong') await assert.rejects(sent);
    else assert.equal((await sent).browserWork,active);
    assert.equal(calls,1);
  }
});
