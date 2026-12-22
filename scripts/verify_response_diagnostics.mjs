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
  res.end('<!doctype html><meta name="viewport" content="width=device-width"><div id="stage"></div><script>'+reporter+'</script>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try {
  await withBrowserWork(['http://127.0.0.1:'+server.address().port],async ([page])=>{
    for(const width of [1280,360]) {
      await page.setViewport({width,height:720});
      const results=await page.evaluate(async()=>{
        const reports=[],sleep=n=>new Promise(r=>setTimeout(r,n));
        const stage=document.querySelector('#stage');
        const makeNode=(text='Readable answer')=>{
          const el=document.createElement('div');
          el.textContent=text;
          stage.append(el);
          return el;
        };
        const client=createResponseReporter((device,data)=>reports.push(...data.items),'155.160.3',320);
        const cases=['visible','offscreen','unobserved','lateMount','delayedVisible','tallBottom','stale','hidden','late','reused','resumed','other','cancelled','failed'];
        for(const [i,choice] of cases.entries()){
          const idx=String(i+1).padStart(2,'0');
          const key='cmd-private-'+idx,token=idx.repeat(16),grant=('f'+idx).repeat(16).slice(0,32),deviceId='pc';
          const reply={cmdId:key,deviceId,timing:{token},responseGrant:grant};
          const give=()=>client.receipt(key,deviceId,reply);
          const runKey=choice==='reused'?'shared-run':'private-'+idx;
          const frame={deviceId,runKey};
          if(choice==='reused'){
            client.begin('cmd-stale-pre',performance.now()-90);
            client.delta({deviceId,runKey},null,true,false,false);
            await sleep(20);
          }
          client.begin(key,performance.now());
          if(!['late','other'].includes(choice)) give();
          if(choice==='cancelled'){client.outcome(key,'cancelled');continue;}
          if(choice==='failed'){client.outcome(key,'failed');continue;}
          client.delta(frame,null,true,false,false);
          if(choice==='visible'){client.reconnect();await sleep(180);}
          if(choice==='hidden'){Object.defineProperty(document,'hidden',{value:true,configurable:true});client.visibility();}
          if(choice==='resumed'){
            Object.defineProperty(document,'hidden',{value:true,configurable:true});client.visibility();
            delete document.hidden;client.visibility();
          }
          client.delta(frame,token,true,true,false);
          // Duplicate frame must never create a duplicate report:
          client.delta(frame,token,true,true,false);
          if(choice==='unobserved'){
            await sleep(360);
            const lateEl=makeNode();
            client.render(runKey,lateEl,()=>true);
            continue;
          }
          if(choice==='lateMount'){
            await sleep(140);
            const lateEl=makeNode();
            client.render(runKey,lateEl,()=>true);
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            continue;
          }
          if(choice==='tallBottom'){
            const scroller=document.createElement('div');
            scroller.style.cssText='height:180px;overflow-y:auto;border:1px solid #333';
            const tall=document.createElement('div');
            for(let p=0;p<44;p++){
              const row=document.createElement('p');
              row.textContent='Item '+p+' visible check line';
              tall.append(row);
            }
            scroller.append(tall);
            stage.append(scroller);
            scroller.scrollTop=scroller.scrollHeight;
            client.render(runKey,tall,()=>true);
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
            scroller.remove();
            continue;
          }
          const node=makeNode();
          if(choice==='offscreen'||choice==='delayedVisible') node.style.marginTop='1400px';
          client.render(runKey,node,()=>choice!=='stale');
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          if(choice==='delayedVisible'){
            await sleep(110);
            node.style.marginTop='0px';
            client.recheck();
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          }
          if(choice==='hidden') delete document.hidden;
          if(choice==='late') give();
          client.render(runKey,node,()=>choice!=='stale');
          if(choice==='offscreen') await sleep(360);
          node.remove();
        }
        await sleep(450);
        return reports;
      });
      assert.equal(results.length,13,JSON.stringify(results));
      assert.deepEqual(
        results.map(r=>r.reason ? (r.paintState ? r.reason+':'+r.paintState : r.reason) : 'ok'),
        ['ok','offscreen:offscreen','offscreen:unobserved','ok','ok','ok','stale','hidden','ok','ok','hidden','cancelled','failed']
      );
      assert.ok(results.every(r=>r.reason==='offscreen' ? ['offscreen','unobserved'].includes(r.paintState) : r.paintState===undefined));
      assert.ok(Math.abs(results[0].paint-180)<=150,JSON.stringify(results[0]));
      assert.ok(results[0].activity<results[0].firstText && results[0].paint>=results[0].firstText);
      assert.equal(results[0].reconnects,1);
      assert.ok(results[3].paint>=results[3].firstText+120 && Math.abs((results[3].paint-results[3].firstText)-140)<=150,JSON.stringify(results[3]));
      assert.ok(results[4].paint>=results[4].firstText+90 && Math.abs((results[4].paint-results[4].firstText)-110)<=150,JSON.stringify(results[4]));
      assert.ok(!/private|Readable|shared-run/.test(JSON.stringify(results)));
      console.log('PASS',width,'paint',results[0].paint,'ms, real offscreen vs unobserved, late mount, delayed reveal, tall scroll, stale, hidden, reordered, reused, non-origin, cancelled, failed');
      // Exercise the real view and markup (new Hub breakdown + mixed-build fallback) without loading an app shell or connecting to a host.
      await page.addStyleTag({content:read('css/theo.css')});
      const views=read('js/views.js');
      const html=read('index.html');
      await page.evaluate(html=>{
        const parsed=new DOMParser().parseFromString(html,'text/html');
        document.body.replaceChildren(parsed.getElementById('response-open'),parsed.getElementById('response-panel'));
        window.S={esc:v=>String(v),prefs:{},getUnifiedFleetDevices:()=>[{id:'one',name:'Test PC'}],
          responseRequest:async(pc,{op,days})=>{
            const q={n:65,median:1200,p90:3100,builds:['1.2.3 / abc']};
            const modern={provider:'provider',model:'model0',account:'Account 1',route:'local',effort:'high',kind:'new',
              n:74,failed:5,failures:{refused:1,uncertain:1,beforeOutput:2,afterOutput:1,unknown:0},cancelled:1,reconnects:1,
              stages:new Proxy({},{get:()=>q}),
              missing:{hidden:1,offscreen:2,unobserved:3,legacyOffscreen:4,stale:0},
              current:q,prior:q,alert:'warning'};
            const legacyHub={...modern,model:'model1',failed:2,failures:undefined,
              missing:{offscreen:5,futureReason:1}};
            const filler=Array.from({length:94},(_,i)=>({...modern,model:'model'+(i+2),failed:0,
              failures:{refused:0,uncertain:0,beforeOutput:0,afterOutput:0,unknown:0}}));
            return {enabled:op!=='disable',total:days===1?0:6600,dropped:1,warnings:1,release:'abc',
              groups:days===1||op==='clear'?[]:[modern,legacyHub,...filler]};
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
      assert.match(view.text,/Hub outcomes · 1 refused · 1 uncertain start · 2 failed before text · 1 failed after text/);
      assert.doesNotMatch(view.text,/5 failed|unknown failure|0 stale/);
      assert.match(view.text,/Missing paint · 1 hidden tab · 2 offscreen · 3 unobserved · 4 offscreen \(unverified\)/);
      await page.select('#response-filter','1');
      const legacyText=await page.$eval('#response-body',el=>el.innerText);
      assert.match(legacyText,/Hub outcomes · 2 failed \(breakdown unavailable\)/);
      assert.match(legacyText,/Missing paint · 5 offscreen \(unverified\) · 1 unavailable/);
      await page.select('#response-filter','2');
      const zeroFailText=await page.$eval('#response-body',el=>el.innerText);
      assert.doesNotMatch(zeroFailText,/Hub outcomes/);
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
