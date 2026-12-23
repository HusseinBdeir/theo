'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const src = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
const search = src.slice(src.indexOf('  let transcriptSearchState ='), src.indexOf('  const inlineImageUrlCache'));
function fixture(extra = {}, reply = 'A Cedar table') {
  const row = id => ({ id, provider: 'codex', deviceId: 'home', title: 'Notes' });
  const S = {
    prefs: { activeTab:'chat', selectedDeviceFilter:'home' },
    appState:{hideClaudeDesktop:true, rows:[
      {...row('recent'), lastAssistantText:reply.replace(/\s+/g,' ').slice(0,219) + (reply.length > 220 ? '\u2026' : '')}, {...row('list'), lastAssistantText:'New CEDAR plan'},
      {...row('other'), deviceId:'office', lastAssistantText:'cedar'},
      {...row('hidden'), claudeDesktop:true, lastAssistantText:'cedar'}
    ]},
    threadsCache:{ recent:{...row('recent'), messages:[
      {id:'1', role:'assistant', text:reply, toolCalls:[{snippet:'logword'}]}
    ]}},
    providerOfFeature:v=>v, isClaudeDesktopRow:r=>r.claudeDesktop, $:()=>null
  };
  const api = require('node:vm').runInNewContext(search + '({requestTranscriptSearch, retryPartialSearch, state:()=>transcriptSearchState})', {
    S, window:{}, URLSearchParams, connMode:'edge', edgeWsAuthed:true, edgeWs:{readyState:1},
    getUnifiedFleetDevices:()=>[{id:'home'}], ...extra
  });
  return Object.assign(api.requestTranscriptSearch, api);
}

test('partial fleet search merges matching replies and cached threads without replacing indexed jumps', async () => {
  const run = fixture({sendWsRpc:async()=>({cached:true,result:{ok:true,results:[
    {sessionId:'recent',provider:'codex',bestHit:{messageId:'indexed'}}
  ]}})});
  const ts = await run('cedar');
  assert.equal(ts.partial,true);
  assert.equal(ts.hitBySessionId.size,2);
  assert.equal(ts.hitBySessionId.get('recent').bestHit.messageId,'indexed');
  assert.equal(ts.hitBySessionId.get('list').bestHit.snippet.match,'CEDAR');
});

test('a building local index and unavailable hosts still find cached messages', async () => {
  for (const route of [
    {connMode:'local',localBridgeBase:'http://local', authFetchLocal:async()=>({
      ok:true,json:async()=>({ok:true,indexing:{backfillDone:false},results:[]})
    })},
    {sendWsRpc:async()=>{throw Error('timeout')}},
    {edgeWsAuthed:false}
  ]) {
    const run = fixture(route);
    const ts = await run('cedar');
    assert.equal(ts.partial,true);
    assert.equal(ts.hitBySessionId.get('recent').bestHit.messageId,'1');
    assert.equal(ts.results.length,2);
    assert.equal((await run('logword')).results.length,0);
    assert.equal((await run('logword',{includeOutput:true})).results.length,1);
    assert.equal((await run('ce')).includeOutput,false);
  }
});

test('a shortened reply and its full cached message count once', async () => {
  for (const reply of ['A Cedar table','A Cedar\ntable','Cedar '+ 'long reply '.repeat(30)]) {
    const run = fixture({edgeWsAuthed:false},reply);
    const ts = await run('cedar');
    assert.equal(ts.hitBySessionId.get('recent').matchCount,1);
    assert.equal(ts.hitBySessionId.get('recent').bestHit.messageId,'1');
  }
});

test('a late partial reply cannot replace the next search', async () => {
  let finish;
  const run = fixture({sendWsRpc:async (_,frame)=>frame.cmd.query === 'cedar'
    ? new Promise(resolve=>{finish=resolve;}) : {ok:true,results:[]}});
  const old = run('cedar');
  await run('oak');
  finish({ok:true,cached:true,results:[]});
  await old;
  assert.equal(run.state().query,'oak');
  assert.equal(run.state().partial,false);
  assert.equal(run.state().results.length,0);
});

test('reconnection retries only a still-visible, unchanged partial search', async () => {
  let value = 'oak';
  const timers = [];
  const run = fixture({
    S:{prefs:{}, appState:{rows:[]}, threadsCache:{},
      $:id=>id==='ide-sidebar-search' ? {value,getClientRects:()=>[{}]} : null},
    setTimeout:fn=>timers.push(fn), edgeWsAuthed:false
  });
  await run('cedar');
  run.retryPartialSearch();
  assert.equal(timers.length,0);
  value = 'Cedar';
  run.retryPartialSearch();
  run.retryPartialSearch();
  assert.equal(timers.length,1);
  timers[0]();
  assert.equal(run.state().reqSeq,2);
});
