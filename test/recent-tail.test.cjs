'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync(require.resolve('../js/transport.js'), 'utf8');
const helpers = code.slice(code.indexOf('  const recentTails ='), code.indexOf('  // opts.saved: the relay'));
const tick = () => new Promise(setImmediate);
function client(sendWsRpc) {
  const ctx = { edgeWs: {readyState:1}, edgeWsAuthed:true, sendWsRpc, isLocalWsAuthoritativeForDevice:()=>false };
  vm.runInNewContext(helpers, ctx);
  ctx.ingestIncomingHostState = (st, id='pc', opts={}) => {
    ctx.state = ctx.withRecentTail(st,id,opts);
  };
  return ctx;
}
test('fills a truncated week, keeps current patch and does not page the same revision twice', async () => {
  const tail = Array.from({length:94},(_,i)=>({ id:'older-'+i, deviceId:'pc', at:Date.now()-(5+i%2)*86400000 }));
  const calls = [];
  const c = client(async (_, {targetDeviceId,cmd})=>{
    calls.push([targetDeviceId,cmd.offset]);
    return {result:{ok:true, ...cmd, results:tail.slice(cmd.offset,cmd.offset+50), more:cmd.offset===0}};
  });
  const frame = {recentTail:'a', rows:[{id:'new'}]};
  c.ingestIncomingHostState(frame);
  const patch = {recentTail:'a', rows:[{id:'new',title:'edited'},{id:'older-0',title:'updated'}]};
  c.ingestIncomingHostState(patch);
  await tick();
  assert.equal(c.state.rows.length,95);
  assert.equal(c.state.rows[0].title,'edited');
  assert.equal(c.state.rows[1].title,'updated');
  assert.equal(patch.rows.length,2);
  c.ingestIncomingHostState(frame);
  assert.equal(c.state.rows.length,95);
  assert.deepEqual(calls,[['pc',0],['pc',50]]);
});
test('late responses never restore archived sessions or cross devices',async()=>{
  let finish;
  const c = client((_,{cmd})=>new Promise(resolve=>{finish=row=>resolve({ok:true,...cmd,results:[row]});}));
  c.ingestIncomingHostState({recentTail:'a',rows:[]});
  c.ingestIncomingHostState({rows:[]});
  finish({id:'gone'});
  await tick();
  assert.equal(c.state.rows.length,0);
  c.ingestIncomingHostState({recentTail:'b',rows:[]});
  finish({id:'peer',deviceId:'elsewhere'});
  await tick();
  assert.equal(c.state.rows.length,0);
});
