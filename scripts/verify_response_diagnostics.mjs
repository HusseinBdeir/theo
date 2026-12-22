// Isolated loopback fixture, no app data, accounts or external requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {withBrowserWork} from './browser-work.mjs';
const read = name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const src = read('js/transport.js');
const reporter = src.slice(src.indexOf('  function createResponseReporter('),src.indexOf('  async function responseRequest('));
const server=http.createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"});
  res.end('<!doctype html><meta name="viewport" content="width=device-width"><div id="answer">Readable answer</div><script>'+reporter+'</script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try {
  await withBrowserWork(['http://127.0.0.1:'+server.address().port],async ([page])=>{
    for(const width of [1280,360]) {
      await page.setViewport({width,height:720});
      const results=await page.evaluate(async()=>{
        const reports=[],sleep=n=>new Promise(r=>setTimeout(r,n));
        const client=createResponseReporter((device,data)=>reports.push(...data.items),'155.144.0');
        const node=document.querySelector('#answer');
        for(const [i,choice] of ['visible','offscreen','stale','hidden','late','other','cancelled'].entries()){
          const key='cmd-private-'+i,token=String(i).repeat(32),deviceId='pc';
          const reply={cmdId:key,deviceId,timing:{token},responseGrant:'a'.repeat(32)};
          const give=()=>client.receipt(key,deviceId,reply);
          const frame={deviceId,runKey:'private-'+i};
          client.begin(key,performance.now());
          if(!['late','other'].includes(choice)) give();
          if(choice==='cancelled') {client.outcome(key,choice);continue;}
          client.delta(frame,null,true,false,false);
          if(choice==='visible') {client.reconnect();await sleep(200);}
          if(choice==='hidden') {Object.defineProperty(document,'hidden',{value:true,configurable:true});client.visibility();}
          node.style.marginTop=choice==='offscreen'?'1200px':'0px';
          client.delta(frame,token,true,true,false);
          client.render(frame.runKey,node,()=>choice!=='stale');
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          if(choice==='hidden') delete document.hidden;
          if(choice==='late') give();
          client.render(frame.runKey,node,()=>true);
        }
        await sleep(600);
        return reports;
      });
      assert.equal(results.length,6,JSON.stringify(results));
      assert.deepEqual(results.map(r=>r.reason||'ok'),['ok','offscreen','stale','hidden','ok','cancelled']);
      assert.ok(Math.abs(results[0].paint-200)<=150,JSON.stringify(results[0]));
      assert.ok(results[0].activity<results[0].firstText && results[0].paint>=results[0].firstText);
      assert.equal(results[0].reconnects,1);
      assert.ok(!/private|Readable/.test(JSON.stringify(results)));
      console.log('PASS',width,'paint',results[0].paint,'ms, offscreen, stale, hidden, reordered, non-origin, cancelled');
      // Exercise the real view and markup without loading an app shell or connecting to a host.
      await page.addStyleTag({content:read('css/theo.css')});
      const views=read('js/views.js');
      const html=read('index.html');
      await page.evaluate(html=>{
        const parsed=new DOMParser().parseFromString(html,'text/html');
        document.body.replaceChildren(parsed.getElementById('response-open'),parsed.getElementById('response-panel'));
        window.S={esc:v=>String(v),prefs:{},getUnifiedFleetDevices:()=>[{id:'one',name:'Test PC'}],
          responseRequest:async(pc,{op,days})=>{
            const q={n:65,median:1200,p90:3100,builds:['1.2.3 / abc']};
            const group={provider:'provider',model:'model',account:'Account 1',route:'local',effort:'high',kind:'new',
              n:66,failed:0,cancelled:0,reconnects:1,stages:new Proxy({},{get:()=>q}),missing:{hidden:1},
              current:q,prior:q,alert:'warning'};
            return {enabled:op!=='disable',total:days===1?0:6600,dropped:1,warnings:1,release:'abc',
              groups:days===1||op==='clear'?[]:Array.from({length:96},(_,i)=>({...group,model:'model'+i}))};
          }};
      },html);
      await page.addScriptTag({content:views.slice(views.indexOf('  function installResponsePanel('),views.indexOf('  // PWA Speed belongs'))});
      await page.focus('#response-open');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#response-body details');
      assert.equal(await page.$eval('#response-filter',el=>el.length),96);
      await page.focus('#response-body summary');
      await page.keyboard.press('Enter');
      const view=await page.$eval('#response-panel',d=>({width:d.getBoundingClientRect().width,over:d.scrollWidth-d.clientWidth,
        text:d.innerText,open:d.querySelector('details').open}));
      assert.ok(view.width<=width && view.over<=1 && view.open,JSON.stringify(view));
      assert.match(view.text,/Slowdown detected/);
      assert.match(view.text,/1\.20 s/);
      await page.select('#response-days','1');
      await page.waitForFunction(()=>document.querySelector('#response-body').textContent.includes('Waiting for a real send'));
      await page.click('#response-toggle');
      await page.waitForFunction(()=>document.querySelector('#response-status').textContent.includes('Paused'));
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>!document.querySelector('#response-panel').open);
      assert.equal(await page.$eval('#response-body',el=>el.childElementCount),0);
      console.log('PASS',width,'owner view, keyboard, warning, 96 groups, pause, empty state');
      await page.reload();
    }
  },{waitMs:600000,testKey:'theo/response/visible',onStatus:s=>console.log(s.status||s.state||'browser seat')});
} finally { server.close(); }
