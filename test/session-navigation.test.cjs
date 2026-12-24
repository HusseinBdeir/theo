'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {openGateBrowserSession, openIsolatedPageTarget} = require('../scripts/_gate_browser.cjs');
const id = '7700bbbb-0000-4000-8000-000000000001';
const base = 'https://theo.husseinbdeir.workers.dev/';
const longTitle = 'General PWA speed plan for desktop and phone, including navigation performance immediately after a browser update';
const url = base + '?tab=chat&thread=' + id + '&provider=codex';

test('session links use the current THEO window', async t => {
  const browser = await openGateBrowserSession({label:'theo-session-navigation'});
  t.after(()=>browser.close());
  for (const mode of ['mouse','keyboard','touch','direct','titles','titles-touch']) await t.test(mode, async () => {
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
      const phone=mode.endsWith('touch');
      const titles=mode.startsWith('titles');
      await send('Emulation.setDeviceMetricsOverride',{width:phone?390:1366,height:820,mobile:phone,deviceScaleFactor:1});
      if(phone) await send('Emulation.setTouchEmulationEnabled',{enabled:true});
      await send('Page.addScriptToEvaluateOnNewDocument',{source:`
        window.__THEO_HEADLESS_TEST=true;
        window.__THEO_MOCK_BRIDGE_TOKEN='fixture';
        const now=Date.now(), id='${id}', source='7700aaaa-0000-4000-8000-000000000002';
        const rows=[source,id,'01a28a87'+id.slice(8),'deadbeef'+id.slice(8),'deadbeef'+source.slice(8)].map((id,i)=>({id,provider:'codex',key:'codex:'+id,title:['Source','Optimize Isabi Sidebar Navigation','${longTitle}','A','B'][i],at:now,status:'completed'}));
        const state={rows,generatedAt:now,devices:[],providers:{},approvals:[]};
        const threads=Object.fromEntries(rows.map((row,i)=>[row.id,{...row,messages:[
          {role:'user',text:'Open [this session](${url}) or ${url}',at:now-1000},
          {role:'assistant',text:i?'Navigation arrived':${titles ? JSON.stringify('Claude session `7700BBBB` covered navigation. Codex sessions `01a28a87` and `7700bbbb` covered PWA speed.') : JSON.stringify('[Open the **implementation** session]('+url+')')},at:now}
        ]}]));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({state,threads,updatedAt:now}));
        localStorage.setItem('theo_remote_prefs_v1',JSON.stringify({edgeAccessKey:'fixture',activeTab:'chat',selectedThreadId:source,
          openEditorTabs:[source],composerMode:'reply',desktopWorkbenchBootV92:true}));
      `});
      await send('Page.navigate',{url:pathToFileURL(path.resolve(__dirname,'../index.html')).href+(mode==='direct'?new URL(url).search:'')});
      for(let i=0;i<120 && !await js('!!window.__theoTestWs?.formatTurnMarkdown');i++) await new Promise(r=>setTimeout(r,50));
      if (mode==='direct') {
        assert.equal(await js("JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).selectedThreadId"),id);
        assert.equal(await js("document.body.innerText.includes('Navigation arrived')"),true);
        return;
      }
      const check=await js(`(()=>{
        const api=window.__theoTestWs;
        const id='${id}',url='${url}';
        const render=href=>api.formatTurnMarkdown('[Open the **implementation** session]('+href+')');
        const chips=[...document.querySelectorAll('#chat-stream .md-rich [data-open-conv]')];
        const a=${titles} ? chips[0] : document.querySelector('#chat-stream .md-rich a[data-ide-open-session] strong')?.closest('a');
        if (!a) throw Error('Missing link: '+document.body.innerText.slice(-400));
        a.scrollIntoView({block:'center'});
        a.focus();
        const b=a.getBoundingClientRect();
        window.clickedHere=false;
        window.addEventListener('click',e=>setTimeout(()=>window.clickedHere=e.defaultPrevented,0),true);
        return {fits:chips.every(c=>c.scrollWidth<=c.clientWidth+1 && c.getBoundingClientRect().right<=innerWidth),
          titles:chips.map(c=>[c.dataset.openConv,c.lastElementChild.textContent]),
          negative:api.formatTurnMarkdown('Commit 7700bbbb, session deadbeef, session 11111111, https://example.org/7700bbbb'),
          links:[...document.querySelectorAll('#chat-stream a[data-ide-open-session]')].map(link=>link.href),
          html:a.outerHTML,x:b.left+b.width/2,y:b.top+b.height/2,
          outside:[url.replace('workers.dev','workers.dev.example.org'),url.replace('/?', '/other?'),url+'&thread='+id,
            url+'&new=claude',url.replace(id,'__new__'),url.replace('codex','unknown')].map(render),
          alias:render('${base}?session='+id), native:render('conversation://'+id)};
      })()`);
      if (titles) {
        assert.ok(check.fits);
        const first=[id,'@Optimize Isabi Sidebar Navigation'];
        assert.deepEqual(check.titles,[first,['01a28a87'+id.slice(8),'@'+longTitle],first]);
        assert.doesNotMatch(check.negative,/data-open-conv/);
      } else {
        assert.deepEqual(check.links,[url,url,url]);
        assert.match(check.html,new RegExp('data-ide-open-session="'+id+'"'));
        assert.match(check.html,/data-session-prov="codex"/);
        assert.doesNotMatch(check.html,/target="_blank"/);
        for (const other of check.outside) {
          assert.doesNotMatch(other,/data-ide-open-session/);
          assert.match(other,/target="_blank" rel="noopener noreferrer"/);
        }
        assert.match(check.alias,/data-ide-open-session/);
        assert.match(check.native,/data-open-conv/);
      }
      const {x,y}=check;
      if (phone) {
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      } else if (mode==='keyboard') {
        for (const type of ['keyDown','keyUp']) await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      } else {
        for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
      }
      await js('new Promise(r=>setTimeout(r,250))');
      assert.equal(await js('window.clickedHere'),true);
      assert.equal(await js("JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).selectedThreadId"),id);
      assert.equal(await js("document.body.innerText.includes('Navigation arrived')"),true,await js("document.body.innerText.slice(-500)"));
      assert.deepEqual(await js('window.__theoTestWs.getBoundaryErrors()'),{});
    } finally { await page.close(); }
  });
});
