'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const src = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
const search = src.slice(src.indexOf('  let transcriptSearchState ='), src.indexOf('  const inlineImageUrlCache'));
function fixture(extra = {}) {
  const row = id => ({ id, provider: 'codex', deviceId: 'home', title: 'Notes' });
  const S = {
    prefs: { activeTab:'chat', selectedDeviceFilter:'home' },
    appState:{hideClaudeDesktop:true, rows:[
      row('recent'), {...row('list'), lastAssistantText:'New CEDAR plan'},
      {...row('other'), deviceId:'office', lastAssistantText:'cedar'},
      {...row('hidden'), claudeDesktop:true, lastAssistantText:'cedar'}
    ]},
    threadsCache:{ recent:{...row('recent'), messages:[
      {id:'1', role:'user', text:'A Cedar table', toolCalls:[{snippet:'logword'}]}
    ]}},
    providerOfFeature:v=>v, isClaudeDesktopRow:r=>r.claudeDesktop, $:()=>null
  };
  return require('node:vm').runInNewContext(search + 'requestTranscriptSearch', {
    S, window:{}, URLSearchParams, connMode:'edge', edgeWsAuthed:true, edgeWs:{readyState:1},
    getUnifiedFleetDevices:()=>[{id:'home'}], ...extra
  });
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
