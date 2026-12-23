'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {openGateBrowserSession, openIsolatedPageTarget} = require('../scripts/_gate_browser.cjs');
test('Smart Fold shows older dates only for open THEO tabs', async t => {
  const browser = await openGateBrowserSession({label:'theo-smart-fold-dates'});
  t.after(()=>browser.close());
  for (const mode of ['desktop','phone']) await t.test(mode, async () => {
    const page = await openIsolatedPageTarget(browser.cdp);
    const send = (method,params={})=>browser.cdp.send(method,params,page.sessionId);
    const js = async expression=>{
      const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    try {
      await send('Network.enable');
      await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
      await send('Page.enable');
      const phone=mode==='phone';
      await send('Emulation.setDeviceMetricsOverride',{width:phone?390:1366,height:820,mobile:phone,deviceScaleFactor:1});
      if(phone) await send('Emulation.setTouchEmulationEnabled',{enabled:true});
      await send('Page.addScriptToEvaluateOnNewDocument',{source:`
        window.__THEO_HEADLESS_TEST=true;
        window.__THEO_MOCK_BRIDGE_TOKEN='fixture';

        const now=Date.now(), yesterday=new Date(now);
        yesterday.setDate(yesterday.getDate()-1);
        yesterday.setHours(12,0,0,0);
        const rows=['Today','Unread reply','Earlier work'].map((title,i)=>({
          id:'7700bbbb-0000-4000-8000-00000000000'+i, provider:'codex', title,
          status:'completed', unread:i===1, open:i===2,
          lastWorkedAt:[now,+yesterday,now-4*86400000][i]
        }));
        const state={rows,generatedAt:now,groups:[],devices:[],providers:{},approvals:[]};
        window.ids=rows.map(r=>r.id);
        localStorage.setItem('theo_remote_cache_v3',JSON.stringify({state,threads:{},updatedAt:now}));
        localStorage.setItem('theo_remote_prefs_v1',JSON.stringify({
          edgeAccessKey:'fixture',activeTab:'${phone?'sessions':'chat'}',selectedThreadId:ids[0],
          openEditorTabs:[ids[0]],smartFoldGroups:true,composerMode:'reply',desktopWorkbenchBootV92:true
        }));
      `});
      await send('Page.navigate',{url:pathToFileURL(path.resolve(__dirname,'../index.html')).href});
      for(let i=0;i<120 && !await js('!!window.__theoTestWs?.renderAll');i++) await new Promise(r=>setTimeout(r,50));
      const groups=async()=>js(`Array.from(document.querySelectorAll('${phone?
        '#sessions-full-list [data-session-group]':'#ide-sidebar-tree .ide-tree-group-btn[data-group-id]'}'),
        el=>el.dataset.sessionGroup || el.dataset.groupId).filter(k=>k.startsWith('recent:')).sort()`);
      const tabs=async count=>{
        await js(`window.__theoTestWs.getModelRecommenderApi().getPrefs().openEditorTabs=ids.slice(0,${count});
          window.__theoTestWs.renderAll()`);
        return groups();
      };
      assert.deepEqual(await groups(),['recent:attention']);
      const release = async (text, unread) => {
        await js(`Object.assign(window.__theoTestWs.getState().rows.find(r=>r.id===ids[1]), {
          unread:${unread}, releaseMark:{cls:'rel-later', text:${JSON.stringify(text)}, glyph:'queue'}
        }); window.__theoTestWs.renderAll()`);
        return groups();
      };
      assert.deepEqual(await release('Pushed',false),[]);
      // Queued releases use the same class as Pushed.
      assert.deepEqual(await release('#4',false),['recent:attention']);
      assert.deepEqual(await release('Pushed',true),['recent:attention']);
      const pills = () => js(`Array.from(document.querySelectorAll('${phone?'#sessions-full-list':'#ide-sidebar-tree'} .rel-pill'), el=>el.textContent.trim())`);
      assert.ok((await pills()).includes('Pushed'));
      if (!phone) {
        const pointer = event => js(`document.querySelector('#ide-sidebar-tree').dispatchEvent(new PointerEvent('${event}',{pointerType:'mouse'}))`);
        const unread = value => js(`window.__theoTestWs.getState().rows.find(r=>r.id===ids[1]).unread=${value};
          window.__theoTestWs.renderSidebar()`);
        await pointer('pointerenter');
        await unread(false);
        assert.deepEqual(await groups(),['recent:attention']);
        await pointer('pointerleave');
        assert.deepEqual(await groups(),[]);
        await unread(true);
      }
      assert.deepEqual(await tabs(2),['recent:yesterday']);
      assert.deepEqual(await tabs(3),['recent:week','recent:yesterday']);
      assert.deepEqual(await tabs(1),['recent:attention']);
      await js(`document.querySelector('${phone?'#btn-sess-smart-fold':'#ide-smart-fold-btn'}').click()`);
      assert.deepEqual(await groups(),['recent:week','recent:yesterday']);
      await release('Pushed',false);
      assert.ok((await pills()).includes('Pushed'));
      const archiveIds = () => js(`Array.from(document.querySelectorAll('${phone?'#sessions-full-list':'#ide-sidebar-tree'} [data-archive-ids]')).flatMap(el=>el.dataset.archiveIds.split(',')).includes(ids[1])`);
      assert.equal(await archiveIds(),false);
      await release('',false);
      assert.equal(await archiveIds(),true);
      assert.deepEqual(await js('window.__theoTestWs.getBoundaryErrors()'),{});
    } finally { await page.close(); }
  });
});
