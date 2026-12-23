import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {withBrowserWork} from './browser-work.mjs';
import fixtureHelpers from './verify_experience.cjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const {buildWorkbenchFixture,startStaticServer}=fixtureHelpers;
const {cachePayload,openTabs}=buildWorkbenchFixture();
const id=openTabs[0],thread=cachePayload.threads[id];
const text='[THEO planning correction] Check the draft and its preview. <img src=x onerror="throw 1">';
thread.messages=[
  {role:'user',id:'owner',text:'Do we need a separate plan?',createdAt:new Date().toISOString()},
  {role:'assistant',id:'answer',text:'The phases are ready for verification.'},
  {role:'user',id:'check',text,automaticCheck:{turn:'fixture',reason:'multi'}},
  {role:'assistant',id:'done',text:'All assignments are complete. The preview is verified.'},
  {role:'user',id:'copy',text}
];
const {srv,port}=await startStaticServer(root,{cachePayload});
const url='http://127.0.0.1:'+port;
try {
  await withBrowserWork([url+'/manifest.json'],async ([page])=>{
    await page.setRequestInterception(true);
    page.on('request',req=>req.url().startsWith(url+'/')?req.continue():req.abort());
    await page.evaluateOnNewDocument(()=>{
      const observer=new MutationObserver(()=>{
        if(!document.documentElement)return;
        observer.disconnect();
        const lang=sessionStorage.getItem('fixtureLocale')||'en';
        document.documentElement.lang=lang;
        document.documentElement.dir=lang==='ar'?'rtl':'ltr';
      });
      observer.observe(document,{childList:true});
    });
    for(const [width,lang,label] of [[1366,'en','THEO automatic check'],[390,'en','THEO automatic check'],
      [390,'fr','Vérification automatique THEO'],[390,'ar','تحقق تلقائي من THEO']]){
      await page.evaluate(locale=>sessionStorage.setItem('fixtureLocale',locale),lang);
      await page.setViewport({width,height:850});
      await page.evaluate(({cachePayload,id,openTabs})=>{
        cachePayload.updatedAt=cachePayload.state.generatedAt=Date.now();
        localStorage.setItem('theo_remote_cache_v3',JSON.stringify(cachePayload));
        localStorage.setItem('theo_remote_prefs_v1',JSON.stringify({selectedThreadId:id,openEditorTabs:openTabs,theme:'dark',themeUserSet:true,palette:'graphite',activeTab:'chat',desktopWorkbenchBootV92:true,composerMode:'reply'}));
      },{cachePayload,id,openTabs});
      await page.goto(url+'/?nosse=1',{waitUntil:'domcontentloaded'});
      const sel='.turn-automatic-check';
      await page.waitForSelector(sel,{visible:true,timeout:10000});
      assert.equal(await page.$$eval(sel,els=>els.length),1);
      assert.equal(await page.$eval(sel,el=>el.querySelector('strong').textContent),label);
      assert.equal(await page.$eval(sel,el=>getComputedStyle(el).direction),lang==='ar'?'rtl':'ltr');
      assert.equal(await page.$eval(sel,el=>el.querySelector('details').open),false);
      await page.focus(sel+' summary');
      await page.keyboard.press('Enter');
      assert.ok(await page.$eval(sel,el=>el.querySelector('details').open && !el.querySelector('img') && el.scrollWidth<=el.clientWidth+1));
      assert.equal(await page.$eval(sel,el=>el.querySelector('pre').textContent),text);
      await page.keyboard.press('Enter');
      const out=path.join(os.homedir(),'.theo','task-previews',process.env.CODEX_THREAD_ID||'automatic-check');
      fs.mkdirSync(out,{recursive:true});
      await page.screenshot({path:path.join(out,'automatic-'+width+'-'+lang+'.png')});
      console.log('PASS automatic label, keyboard, wrapping and pasted prompt',width,lang);
    }
  },{testKey:'theo/chat/automatic-check',waitMs:600000,onStatus:event=>console.log(event.reason||event.status||'browser seat')});
}finally{srv.close();}
