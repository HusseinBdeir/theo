'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const {openGateBrowserSession, openIsolatedPageTarget} = require('../scripts/_gate_browser.cjs');
test('Smart Fold shows older dates only for open THEO tabs', async t => {
  const browser = await openGateBrowserSession({label:'theo-smart-fold-dates'});
  t.after(()=>browser.close());
  for (const mode of ['desktop','phone','refused on Home','refused on another tab','recovery desktop','recovery phone']) await t.test(mode, async () => {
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
      const phone=mode.endsWith('phone');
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
      const refused=mode.startsWith('refused');
      if (refused) await send('Page.addScriptToEvaluateOnNewDocument',{source:`
        const fixture=JSON.parse(localStorage.getItem('theo_remote_cache_v3'));
        fixture.state.rows.forEach(r=>Object.assign(r,{provider:'claude',open:false,unread:false}));
        fixture.state.providers.claude={available:true,email:'worker@example.com',
          accounts:[{id:'claude:worker',email:'worker@example.com',active:true,available:true,eligible:true}]};
        localStorage.setItem('theo_remote_cache_v3',JSON.stringify(fixture));
        localStorage.setItem('theo_composer_drafts_v1',JSON.stringify({v:1,items:{__new__:{
          text:'Keep this route',at:Date.now(),parentId:ids[0],
          modelOverride:{provider:'claude',modelId:'claude-sonnet-5-6',effort:'high',accountId:'claude:worker'}
        }}}));
        const prefs=JSON.parse(localStorage.getItem('theo_remote_prefs_v1'));
        prefs.newDraftTabProv='claude';
        localStorage.setItem('theo_remote_prefs_v1',JSON.stringify(prefs));
      `});
      await send('Page.navigate',{url:pathToFileURL(path.resolve(__dirname,'../index.html')).href});
      for(let i=0;i<120 && !await js('!!window.__theoTestWs?.renderAll');i++) await new Promise(r=>setTimeout(r,50));
      if (refused) {
        await js(`window.__THEO_TEST_QUARANTINE_RES=cmd=>cmd.type==='send' ?
          new Promise(resolve=>window.refuse=()=>resolve({ok:false,noRetry:true,error:'Start refused'})) :
          {ok:true};
          window.__theoTestWs.enterNewSessionMode('claude');
          document.getElementById('chat-composer-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
        for(let i=0;i<80 && !await js('!!window.refuse');i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(await js('!!window.refuse'),true,await js("document.getElementById('toast-stack')?.textContent"));
        const home=mode.endsWith('Home');
        if (home) await js('window.__theoTestWs.openHomeTab()');
        else await js("window.__theoTestWs.applyNotificationNav({clicked:true,threadId:ids[0],provider:'claude'})");
        await js('refuse()');
        await new Promise(r=>setTimeout(r,200));
        if (home) {
          assert.deepEqual(await js(`[!!document.querySelector('#ide-editor-tabs [data-editor-tab-id="__new__"]'),
            !!document.querySelector('#ide-sidebar-tree [data-ide-open-session="__new__"]')]`),[false,false],
            'Home preserves the draft without inventing a New tab or row');
        }
        const result=await js(`(() => {
          const w=window.__theoTestWs, api=w.getModelRecommenderApi(), p=api.getPrefs();
          const selected=p.selectedThreadId, provider=p.newDraftTabProv;
          w.enterNewSessionMode(provider);
          const model=api.getNewDraftModelOverride();
          return [selected,provider,p.newSessionParentId,model?.modelId,model?.effort,model?.accountId,
            document.getElementById('composer-input').value];
        })()`);
        const parent=await js('ids[0]');
        assert.deepEqual(result,[home?'__home__':parent,'claude',parent,'claude-sonnet-5-6','high','claude:worker','Keep this route']);
        return;
      }
      if (mode.startsWith('recovery')) {
        const setup = (row, indices=[0,1], selected=0) => js(`(() => {
          const w=window.__theoTestWs, p=w.getModelRecommenderApi().getPrefs();
          window.tabPrefs=p;
          window.target=w.getState().rows.find(r=>r.id===ids[1]);
          for (const r of w.getState().rows) Object.assign(r,{open:false,unread:false,status:'completed'});
          Object.assign(target,{queuedFollowUp:null,statusLabel:'',parentId:'',dot:null,turnComplete:false},${JSON.stringify(row)});
          Object.assign(p,{selectedThreadId:ids[${selected}],openEditorTabs:${JSON.stringify(indices)}.map(i=>ids[i]),
            closedEditorTabIds:[],composerMode:'reply',smartFoldGroups:false});
          w.renderAll();
        })()`);
        const waitingLight = () => js(`!!document.querySelector('${phone
          ? '#sessions-full-list .session-card[data-session-id="' : '#ide-sidebar-tree [data-ide-open-session="'}'+ids[1]+'"] ${phone ? '.sess-status-dot' : '.ide-dot'}.waiting')`);
        const close = index => js(`(() => {
          const id=ids[${index}];
          ${phone ? `document.querySelector('#sessions-full-list [data-sess-ctx-menu="'+id+'"]').click();
          document.querySelector('#ide-context-menu [data-ctx-menu-act="close-tab"]').click();` :
          `document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+id+'"] .ide-tab-close').click();`}
        })()`);
        const snapshot = () => js(`(() => {
          const p=JSON.parse(localStorage.getItem('theo_remote_prefs_v1'));
          return [p.openEditorTabs.map(id=>ids.indexOf(id)),p.selectedThreadId==='__home__'?'home':ids.indexOf(p.selectedThreadId),
            p.closedEditorTabIds.includes(ids[1])];
        })()`);
        for (const row of [{status:'working'},{status:'working',turnComplete:true},{status:'waiting'},{status:'queued'},
          {queuedFollowUp:{prompt:'Next'}},{status:'needs_input'}]) {
          await setup(row);
          if (row.status==='needs_input') assert.equal(await waitingLight(),true,'Waiting light');
          await close(1);
          assert.deepEqual(await snapshot(),[[0,1],0,false],JSON.stringify(row));
          if (!phone && row.status==='waiting') assert.equal(await js(`!!document.querySelector(
            '#ide-editor-tabs [data-editor-tab-id="'+ids[1]+'"] .ide-dot.waiting')`),true);
          assert.equal(await js(`window.__theoTestWs.applyNotificationNav({
            type:'theo-nav',threadId:ids[1],provider:target.provider,clicked:false})`),false);
        }
        await setup({status:'completed'});
        await js(`window.__theoTestWs.getThreadsCache()[ids[1]]={id:ids[1],messages:[],
          cloudSend:{cmdId:'test-delivery',stage:'saving',state:'sending'}}`);
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false],'Saving a prompt');
        await js("window.__theoTestWs.getThreadsCache()[ids[1]].cloudSend.state='cancelled'");
        await close(1);
        assert.deepEqual(await snapshot(),[[0],0,true],'Cancelled delivery');
        await js("delete window.__theoTestWs.getThreadsCache()[ids[1]].cloudSend");
        await setup({status:'working'},[0,1],1);
        await js("window.__theoTestWs.getState().rows.find(r=>r.id===ids[0]).status='working'");
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false]);
        await close(0);
        assert.deepEqual(await snapshot(),[[0,1],'home',false],'Repeated closes never bounce between recovered tabs');
        await setup({status:'completed',turnComplete:true});
        await js("window.__theoTestWs.getState().activeDirectRuns=[{status:'starting',threadId:ids[1]}]");
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false],'A fresh direct run supersedes the old completed row');
        await js("window.__theoTestWs.getState().activeDirectRuns=[]");
        await close(1);
        assert.deepEqual(await snapshot(),[[0],0,true]);
        await setup({status:'completed'});
        await js("window.__theoTestWs.getThreadsCache()[ids[1]]={id:ids[1],messages:[],queuedFollowUp:{prompt:'Local'}}");
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false],'A follow-up can precede its row');
        await js("delete window.__theoTestWs.getThreadsCache()[ids[1]].queuedFollowUp");
        await close(1);
        assert.deepEqual(await snapshot(),[[0],0,true]);
        await setup({status:'completed',scheduledWorkUntil:Date.now()/1000+120});
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false]);
        await js("target.scheduledWorkUntil=0; target.bgRunningCount=1; target.bgTasks=[{id:'side',kind:'command',state:'running'}]");
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false],'Running side command');
        await js("target.bgTasks[0].isDaemon=true");
        await close(1);
        assert.deepEqual(await snapshot(),[[0],0,true],'Daemon alone can close');
        await js("delete target.bgTasks; delete target.bgRunningCount");
        await setup({status:'waiting',deviceId:'test-offline'});
        await js(`window.__theoTestWs.getState().devices=[{id:'test-offline',online:false,local:false}];
          window.__theoTestWs.setFleetDeviceOnline('test-offline',false); window.__theoTestWs.renderAll()`);
        assert.equal(await waitingLight(),false,'Offline waiting state is stale');
        await close(1);
        assert.deepEqual(await snapshot(),[[0],0,true],'Stale offline requests can close');
        await js("delete target.deviceId");
        await setup({status:'completed',limitWait:{since:Date.now(),label:'Usage limit'}});
        await close(1);
        assert.deepEqual(await snapshot(),[[0,1],0,false],'Automatic resume pending');
        await js("target.statusLabel='Stopped'; delete target.limitWait");
        await close(1);
        assert.deepEqual(await snapshot(),[[0],0,true],'Stop automatic resume');
        await setup({status:'working'},[1],1);
        await close(1);
        assert.deepEqual(await snapshot(),[[1],'home',false]);
        await js("target.status='completed'; window.__theoTestWs.renderAll()");
        await close(1);
        assert.deepEqual(await snapshot(),[[],'home',true]);
        for (const row of [{status:'stopped'},{status:'cancelled'},{statusLabel:'Stopped',status:'working'},
            {status:'completed',dot:'running'},{status:'failed'}]) {
          await setup(row);
          await close(1);
          assert.deepEqual(await snapshot(),[[0],0,true],JSON.stringify(row));
        }
        await setup({status:'working'},[0,1,2],1);
        await close(1);
        const [order,focus,closed]=await snapshot();
        assert.deepEqual(order,[0,1,2]);
        assert.ok([0,2].includes(focus));
        assert.equal(closed,false);
        if (!phone) {
          await setup({status:'working'},[0,1,2]);
          await js(`Object.assign(tabPrefs,{splitViewOpen:true,splitLeftThreadId:ids[0],
            splitRightThreadId:ids[1],splitFocusedPane:'left'}); window.__theoTestWs.renderAll()`);
          await close(1);
          assert.deepEqual(await snapshot(),[[0,1,2],0,false],'Split close keeps the other pane active');
          await setup({queuedFollowUp:{prompt:'Keep this'}},[0,1,2]);
          await js(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+ids[0]+'"]')
            .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
            document.querySelector('#ide-context-menu [data-ctx-menu-act="close-read-tabs"]').click()`);
          assert.deepEqual(await snapshot(),[[0,1],0,false],'Close Read excludes queued work');
          await setup({status:'working'},[0,1,2]);
          await js(`target.parentId=ids[0]; window.__theoTestWs.renderAll()`);
          await close(0);
          assert.deepEqual(await snapshot(),[[1,2],2,false]);
          await setup({status:'waiting'},[0,1,2]);
          await js(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+ids[0]+'"]')
            .dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2}));
            document.querySelector('#ide-context-menu [data-ctx-menu-act="close-others"]').click()`);
          assert.deepEqual(await snapshot(),[[0,1],0,false]);
          await js("target.archived=true; window.__theoTestWs.renderAll()");
          assert.deepEqual((await snapshot())[0],[0]);
        }
        if (phone) {
          await setup({status:'working'});
          await js(`{ const state=window.__theoTestWs.getState();
            state.rows=state.rows.filter(r=>r.id!==ids[2]);
            state.rows.forEach(r=>r.lastWorkedAt=Date.now());
            window.__theoTestWs.renderAll();
            document.querySelector('#btn-sess-select-toggle').click() }`);
          await js("document.querySelector('#btn-sess-bulk-all').click()");
          assert.equal(await js("document.querySelector('#sess-bulk-count').textContent"),'2 selected');
          await js("document.querySelector('#btn-sess-bulk-close').click()");
          assert.deepEqual(await snapshot(),[[1],'home',false],'Bulk close protects active work');
        }
        await js("target.archived=false");
        await setup({status:'working'});
        await close(1);
        assert.equal(await js("JSON.parse(sessionStorage.getItem('theo_window_closed_tabs_v1')).recovered.includes(ids[1])"),true);
        assert.deepEqual(await js('window.__theoTestWs.getBoundaryErrors()'),{});
        await send('Page.reload');
        for (let i=0;i<120 && !await js('!!window.__theoTestWs?.renderAll && performance.getEntriesByType("navigation")[0]?.type==="reload"').catch(()=>false);i++)
          await new Promise(r=>setTimeout(r,50));
        assert.equal(await js(`window.__theoTestWs.applyNotificationNav({type:'theo-nav',threadId:' '+ids[1]+' ',provider:'codex',clicked:false})`),false);
        assert.deepEqual(await snapshot(),[[0,1],0,false],'Reload preserves background recovery');
        return;
      }
      const groups=async()=>js(`Array.from(document.querySelectorAll('${phone?
        '#sessions-full-list [data-session-group]':'#ide-sidebar-tree .ide-tree-group-btn[data-group-id]'}'),
        el=>el.dataset.sessionGroup || el.dataset.groupId).filter(k=>k.startsWith('recent:')).sort()`);
      const tabs=async count=>{
        await js(`window.__theoTestWs.getModelRecommenderApi().getPrefs().openEditorTabs=ids.slice(0,${count});
          window.__theoTestWs.renderAll()`);
        return groups();
      };
      assert.deepEqual(await groups(),[]);
      const release = async (text, unread) => {
        await js(`Object.assign(window.__theoTestWs.getState().rows.find(r=>r.id===ids[1]), {
          unread:${unread}, releaseMark:{cls:'rel-later', text:${JSON.stringify(text)}, glyph:'queue'}
        }); window.__theoTestWs.renderAll()`);
        return groups();
      };
      assert.deepEqual(await release('Pushed',false),[]);
      // Queued releases use the same class as Pushed.
      assert.deepEqual(await release('#4',false),[]);
      assert.deepEqual(await release('Pushed',true),[]);
      const pills = () => js(`Array.from(document.querySelectorAll('${phone?'#sessions-full-list':'#ide-sidebar-tree'} .rel-pill'), el=>el.textContent.trim())`);
      assert.ok(!(await pills()).includes('Pushed'));
      if (!phone) {
        const pointer = event => js(`document.querySelector('#ide-sidebar-tree').dispatchEvent(new PointerEvent('${event}',{pointerType:'mouse'}))`);
        const unread = value => js(`window.__theoTestWs.getState().rows.find(r=>r.id===ids[1]).unread=${value};
          window.__theoTestWs.renderSidebar()`);
        await pointer('pointerenter');
        await unread(false);
        assert.deepEqual(await groups(),[]);
        await pointer('pointerleave');
        assert.deepEqual(await groups(),[]);
        await unread(true);
      }
      assert.deepEqual(await tabs(2),['recent:yesterday']);
      assert.deepEqual(await tabs(3),['recent:week','recent:yesterday']);
      assert.deepEqual(await tabs(1),[]);
      // Only this window's tabs count, even across providers.
      const family = async (update='') => js(`(() => {
        const ws=window.__theoTestWs, prefs=ws.getModelRecommenderApi().getPrefs();
        const [child,parent,sibling]=ids.map(id=>ws.getState().rows.find(r=>r.id===id));
        ${update}
        ws.renderAll();
        const cards=Array.from(document.querySelectorAll('${phone ?
          '#sessions-full-list .session-card[data-session-id]' : '#ide-sidebar-tree .ide-tree-row[data-ide-open-session]'}'));
        return cards.map(el=>[ids.indexOf(el.dataset.sessionId || el.dataset.ideOpenSession),
          el.classList.contains('${phone?'is-sub-card':'is-sub-row'}')]);
      })()`);
      const nested=[[1,false],[0,true]], alone=[[0,false]];
      assert.deepEqual(await family(`
        parent.provider='claude'; parent.unread=false; parent.releaseMark=null;
        child.parentId=sibling.parentId=parent.id; sibling.open=true;
        prefs.collapsedParentSessions={[parent.id]:false};
      `),alone,'Neither a closed parent nor a host-open sibling is a local tab');
      assert.deepEqual(await family(`
        ws.getState().groups=[{id:'elsewhere',name:'Elsewhere'}]; parent.group='elsewhere';
        sibling.provider='antigravity'; sibling.unread=true; parent.status='working';
        prefs.collapsedParentSessions[parent.id]=true;
      `),alone,'A collapsed, running parent cannot hide a local tab');
      assert.deepEqual(await family(`
        prefs.collapsedParentSessions[parent.id]=false;
        prefs.openEditorTabs=[child.id,parent.id];
      `),nested,'Two local tabs still nest, without the unread sibling');
      assert.equal(await js("window.__theoTestWs.getState().rows.some(r=>r.parentId && r.group)"),false);
      assert.deepEqual(await family(`
        ws.getState().groups=[]; child.group=parent.group=''; parent.deviceId='pc2'; child.deviceId='pc1';
        prefs.selectedDeviceFilter='pc1';
      `),alone);
      assert.deepEqual(await family("prefs.selectedDeviceFilter='all'; child.deviceId=parent.deviceId=''"),nested);
      if (phone) {
        assert.deepEqual(await family("child.folder='client'; parent.folder='server'; prefs.phoneProject='client'"),alone);
        assert.deepEqual(await family("prefs.phoneProject=''"),nested);
      }
      assert.deepEqual(await family(`prefs.${phone?'sessProvider':'sidebarProvider'}='codex'`),alone);
      const hover = event => js(`document.querySelector('#ide-sidebar-tree').dispatchEvent(new PointerEvent('${event}',{pointerType:'mouse'}))`);
      if (!phone) await hover('pointerenter');
      assert.deepEqual(await family(`
        prefs.${phone?'sessProvider':'sidebarProvider'}='all';
        child.status='waiting'; sibling.draft='Unsent'; parent.pinned=true;
        prefs.openEditorTabs=[]; prefs.selectedThreadId='__home__';
      `),[],'Zero tabs hides waiting, running, pinned, drafted and unread rows immediately');
      if (!phone) await hover('pointerleave');
      assert.deepEqual(await groups(),[]);
      assert.deepEqual(await family(`
        child.status=parent.status='completed'; sibling.unread=parent.pinned=false; delete sibling.draft;
        prefs.openEditorTabs=[parent.id]; prefs.selectedThreadId=parent.id;
      `),[[1,false]]);
      if (!phone) {
        await js(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+ids[1]+'"] .ide-tab-close').click()`);
      } else {
        await js(`document.querySelector('#sessions-full-list [data-sess-ctx-menu="'+ids[1]+'"]').click();
          document.querySelector('#ide-context-menu [data-ctx-menu-act="close-tab"]').click()`);
      }
      assert.deepEqual(await family(),[],'Closing the last tab leaves no family behind');
      assert.equal(await js("JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).collapsedParentSessions[ids[1]]"),true);
      await family(`
        child.parentId=sibling.parentId=''; child.lastWorkedAt=Date.now(); sibling.open=true;
        prefs.openEditorTabs=[child.id]; prefs.selectedThreadId=child.id;
      `);
      await js(`document.querySelector('${phone?'#btn-sess-smart-fold':'#ide-smart-fold-btn'}').click()`);
      assert.deepEqual(await groups(),['recent:week','recent:yesterday']);
      await release('Pushed',false);
      assert.ok((await pills()).includes('Pushed'));
      const archiveIds = () => js(`Array.from(document.querySelectorAll('${phone?'#sessions-full-list':'#ide-sidebar-tree'} [data-archive-ids]')).flatMap(el=>el.dataset.archiveIds.split(',')).includes(ids[1])`);
      assert.equal(await archiveIds(),false);
      await release('',false);
      assert.equal(await archiveIds(),true);
      if (!phone) {
        const initial = await js(`(() => {
          const w=window.__theoTestWs, p=w.getModelRecommenderApi().getPrefs();
          window.tap={type:'theo-nav',clicked:true,ts:Date.now(),threadId:ids[1],provider:'claude',id:'old'};
          return w.applyNotificationNav(tap) && p.selectedThreadId===ids[1];
        })()`);
        assert.equal(initial,true);
        await js(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+ids[1]+'"] .ide-tab-close').click()`);
        const snap = () => js(`(() => {
          const p=window.__theoTestWs.getModelRecommenderApi().getPrefs();
          return [p.openEditorTabs.includes(ids[1]),p.selectedThreadId===ids[1],p.closedEditorTabIds.includes(ids[1])];
        })()`);
        assert.deepEqual(await snap(),[false,false,true]);
        assert.equal(await js('window.__theoTestWs.applyNotificationNav(tap)'),false);
        assert.equal(await js('window.__theoTestWs.applyNotificationNav({...tap,clicked:false})'),false);
        await js("window.__theoComposerDrafts.bindDraftToReal('draft-new-delayed',ids[1])");
        assert.deepEqual(await snap(),[false,false,true],'Late delivery leaves a closed real tab alone');
        assert.equal(await js('window.__theoTestWs.applyNotificationNav({...tap,ts:tap.ts+1})'),true);
        assert.deepEqual(await snap(),[true,true,false],'A fresh explicit click still reopens');
        const {identifier}=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
          const key='theo_remote_prefs_v1',p=JSON.parse(localStorage.getItem(key));
          Object.assign(p,{openEditorTabs:[ids[0],ids[1]],closedEditorTabIds:[ids[1]],
            selectedThreadId:ids[1],lastReplyThreadId:ids[1],
            splitViewOpen:true,splitLeftThreadId:ids[1],splitRightThreadId:ids[0]});
          localStorage.setItem(key,JSON.stringify(p));
          // Seed the contradiction in this window too. A change to shared
          // preferences alone represents a sibling, not a local close.
          sessionStorage.setItem('theo_window_closed_tabs_v1', JSON.stringify({
            device:JSON.parse(localStorage.getItem('theo_remote_devid_v1') || '""'),
            ids:p.closedEditorTabIds, tabs:p
          }));
          window.staleBoot=true;
        `});
        await send('Page.reload');
        for(let i=0;i<120 && !await js('!!window.staleBoot && !!window.__theoTestWs?.renderAll').catch(()=>false);i++)
          await new Promise(r=>setTimeout(r,50));
        assert.equal(await js('!!window.staleBoot'),true);
        assert.deepEqual(await snap(),[false,false,true],'Close wins over stale strip and selection at startup');
        assert.deepEqual(await js(`(() => {
          const p=window.__theoTestWs.getModelRecommenderApi().getPrefs();
          p.selectedThreadId='draft-new-stale'; p.openEditorTabs.push(p.selectedThreadId);
          window.__theoComposerDrafts.bindDraftToReal('draft-new-stale',ids[1]);
          return [p.splitViewOpen,p.selectedThreadId===ids[0],p.openEditorTabs.length];
        })()`),[false,true,1]);
        assert.deepEqual(await snap(),[false,false,true]);
        await send('Page.removeScriptToEvaluateOnNewDocument',{identifier});
        // A sibling has an older view of the same profile. Its preference
        // write after our close must not resurrect our tab on reload.
        await js(`window.__theoTestWs.applyNotificationNav({clicked:true,threadId:ids[1],provider:'codex'})`);
        assert.deepEqual(await snap(),[true,true,false]);
        const {targetId}=await browser.cdp.send('Target.createTarget',{
          url:'about:blank',browserContextId:page.browserContextId
        });
        const {sessionId}=await browser.cdp.send('Target.attachToTarget',{targetId,flatten:true});
        const peer=(method,params)=>browser.cdp.send(method,params,sessionId);
        await peer('Network.enable',{});
        await peer('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
        await peer('Page.navigate',{url:pathToFileURL(path.resolve(__dirname,'../manifest.json')).href});
        const peerJs=async expression=>(await peer('Runtime.evaluate',{expression,returnByValue:true})).result.value;
        for(let i=0;i<60 && !await peerJs('location.protocol==="file:"').catch(()=>false);i++)
          await new Promise(r=>setTimeout(r,50));
        assert.equal(await peerJs(`window.key='theo_remote_prefs_v1'; window.old=JSON.parse(localStorage.getItem(key));
          old.openEditorTabs.includes('${await js('ids[1]')}')`),true);
        await js(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+ids[1]+'"] .ide-tab-close').click()`);
        assert.deepEqual(await snap(),[false,false,true]);
        await peerJs("old.theme='dark'; localStorage.setItem(key,JSON.stringify(old))");
        await browser.cdp.send('Target.closeTarget',{targetId});
        assert.equal(await js("JSON.parse(localStorage.getItem('theo_remote_prefs_v1')).openEditorTabs.includes(ids[1])"),true);
        await send('Page.addScriptToEvaluateOnNewDocument',{source:`
          localStorage.setItem('theo_remote_prefs_v1', ${JSON.stringify(await js("localStorage.getItem('theo_remote_prefs_v1')"))});
          window.peerBoot=true;
        `});
        await send('Page.reload');
        for(let i=0;i<120 && !await js('!!window.peerBoot && !!window.__theoTestWs?.renderAll').catch(()=>false);i++)
          await new Promise(r=>setTimeout(r,50));
        assert.equal(await js('!!window.peerBoot'),true);
        assert.deepEqual(await snap(),[false,false,true]);
        await js(`document.getElementById('btn-sess-new-session').click();
          const input=document.getElementById('composer-input');
          input.value='Refuse this test start';
          input.dispatchEvent(new Event('input',{bubbles:true}));
          window.__THEO_TEST_QUARANTINE_RES=cmd=>cmd.type==='send' ?
            new Promise(resolve=>window.rejectStart=()=>resolve({ok:false,noRetry:true,error:'Start refused'})) :
            {ok:true};
          document.getElementById('chat-composer-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
        for(let i=0;i<60 && !await js('!!window.rejectStart');i++) await new Promise(r=>setTimeout(r,50));
        assert.equal(await js('!!window.rejectStart'),true);
        await js(`document.querySelector('#ide-editor-tabs [data-editor-tab-id="'+ids[0]+'"] .ide-tab-close').click();
          window.__theoTestWs.applyNotificationNav({clicked:true,threadId:ids[1],provider:'codex'});
          rejectStart();`);
        await new Promise(r=>setTimeout(r,200));
        assert.deepEqual(await js(`(() => {
          const p=window.__theoTestWs.getModelRecommenderApi().getPrefs();
          return [p.selectedThreadId===ids[1],p.openEditorTabs.includes(ids[1]),p.openEditorTabs.includes(ids[0]),
            p.openEditorTabs.some(id=>id.startsWith('draft-new-'))];
        })()`),[true,true,false,false],'Refusal preserves newer tab actions and selection');
      }
      assert.deepEqual(await js('window.__theoTestWs.getBoundaryErrors()'),{});
    } finally { await page.close(); }
  });
});
