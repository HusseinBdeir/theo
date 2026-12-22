'use strict';

// Adversarial #141: the model guide works on both host paths without changing a session.
module.exports = {
  async run({ assert, evalJs }) {
    const result = await evalJs(`(async () => {
      const read = window.__theoTestWs.readModelGuide;
      const $ = id => document.getElementById(id);
      const dialog = $('model-guide');
      const task = $('guide-task');
      const peer = $('guide-peer');
      const input = $('composer-input').value;
      const ranks = [['gpt-9-test','high',2,1,true],['gemini-9-test','medium',1,0,false]];
      const data = { version:1, at:Date.now()/1000-10000, missing:[], gaps:[], checked:{},
        changes:[{at:1,added:['<img src=x>'],absent:[]}],
        models:{'claude-opus-5-6':{rates:null},'gpt-9-test':{rates:[2,8]},'gemini-9-test':{rates:null}},
        tasks:{code:ranks,ui:ranks.slice().reverse()},
        scores:[['frontiercode-2-0-main-anthropic',{'gpt-9-test':80,'gemini-9-test':79}],
          ['terminal-bench-science-0-1',{'gpt-9-test':50,'gemini-9-test':52}],
          ['terminal-bench-4-1',{'gpt-9-test':71,'claude-opus-5-6':72}]] };
      const payload = {ok:true,content:JSON.stringify(data)};
      const check = {};
      try {
        document.querySelector('#model-picker-popover [data-model-guide]').click();
        check.open = dialog.open && !!document.querySelector('#acct-details-modal [data-model-guide]');
        await read({connMode:'local',localBridgeBase:location.origin,authFetchLocal:async url => {
          check.path = new URL(url).searchParams.get('path') === 'Reports/theo-models/current.json';
          return new Response(JSON.stringify(payload));
        }});
        check.stale = $('guide-status').textContent.includes('Outdated');
        check.data = $('guide-result').textContent.includes('Anthropic') && $('guide-result').textContent.includes('80%') && !dialog.querySelector('img') && peer.options.length === 1;
        const select = key => {task.value=key;task.dispatchEvent(new Event('change'));};
        select('terminal-bench-science');
        check.science = task.options.length === 8 && $('guide-result').textContent.includes('52%') &&
          !$('guide-result').textContent.includes('72%') && peer.options.length === 3;
        select('terminal-bench');
        check.terminal = $('guide-result').textContent.includes('72%') && !$('guide-result').textContent.includes('52%');
        select('llm-training');
        check.policy = peer.parentElement.hidden && $('guide-result').textContent.includes('Excluded');
        select('frontiercode');
        check.benchmark = !peer.parentElement.hidden && $('guide-result').textContent.includes('Anthropic');
        task.value = 'ui';
        task.dispatchEvent(new Event('change'));
        check.pick = peer.value === 'gpt-9-test' && dialog.querySelector('.guide-model').textContent.includes('Gemini');
        await read({edgeWsAuthed:true,edgeWs:{readyState:1},getUnifiedFleetDevices:()=>[{id:'pc',online:true,name:'Desk'}],
          sendWsRpc:async (_,msg)=>({result:msg.targetDeviceId==='pc' && msg.cmd.type==='getFilePreview' ? payload : {}})});
        check.edge = $('guide-status').textContent.includes('Desk');
        await read({});
        check.offline = $('guide-content').hidden && $('guide-status').textContent.includes('No report');
        check.draft = input === $('composer-input').value;
        return check;
      } finally { dialog.close(); }
    })()`);
    for (const k of ['open','path','stale','data','science','terminal','policy','benchmark','pick','edge','offline','draft']) {
      assert.strictEqual(result[k], true, '#141 model guide ' + k);
    }
    console.log('[PASS] Adversarial #141: model guide compares host evidence and preserves the draft');
  }
};
