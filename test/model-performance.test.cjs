'use strict';

// Exercise the production dialog and transport adapter against two isolated mock hosts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openGateBrowserSession, openIsolatedPageTarget } = require('../scripts/_gate_browser.cjs');
const rootDir = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(rootDir, file), 'utf8');

test('Model performance is host-bound, private and responsive', async () => {
  const browser = await openGateBrowserSession({rootDir,label:'model-performance'});
  try {
    const page = await openIsolatedPageTarget(browser.cdp);
    const send = (key,params) => browser.cdp.send(key,params,page.sessionId);
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    }
    const html = read('index.html').match(/<dialog id="model-guide"[\s\S]*?<\/dialog>/)[0];
    const models = read('js/models.js');
    const source = models.slice(models.indexOf('const guideTasks ='),models.indexOf('// What a provider name means'));
    const harness = `
      const $ = id=>document.getElementById(id);
      document.head.innerHTML='<meta name="viewport" content="width=device-width, initial-scale=1">';
      const style=document.createElement('style');
      style.textContent=${JSON.stringify(read('css/theo.css'))};
      document.head.appendChild(style);
      document.body.innerHTML=${JSON.stringify(html)};
      const calls=[];
      const poor='<img src=x onerror=alert(1)>';
      const desk={id:'desk', name:'Desktop',online:true};
      const settings={collection:true,ranking:false,excludedProjects:[]};
      const row={firstCheck:false,id:'session-hash',current:true,project:'theo',task:'code',complexity:'medium',model:'gpt-example',effort:'high',at:Date.now()};
      const payload={ok:true,projects:['theo',poor],settings,coverage:{provider:{found:5,imported:4,verified:1,usageOnly:3,excluded:1}},
        previews:[{project:'theo',task:'code',complexity:'unknown',personalWeight:.02,discount:.2,source:'firstCheck',
          scores:[{model:'gpt-example',effort:'high',roots:3,blended:50.3,benchmark:50,personal:65},
            {model:poor,effort:'high',roots:7,blended:49,benchmark:50,personal:0}]}],
        receipt:{reason:poor,project:'theo',task:'code',winner:'gpt-example',gap:1,personalWeight:0.2},
        rows:[row],summaries:[{...row,score:83,total:12,verified:9,roots:6,personalWeight:.2,trend:3,signals:{accepted:{n:9,score:80}},missing:['review']}]};
      function reply(q) {
        calls.push(q);
        if(q.op==='feedback') row.feedback = q.feedback==='undo' ? null : q.feedback;
        if(q.op==='settings') Object.assign(settings,q);
        if(q.op==='exclude') settings.excludedProjects = q.excluded ? [q.project] : [];
        return payload;
      }
      const S={ $,prefs:{selectedThreadId:'active'},appState:{rows:[{id:'active',deviceId:'desk'}]},
        esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
        connMode:'local',localBridgeBase:'https://test.invalid',localWsDevice:desk,
        getUnifiedFleetDevices:()=>[desk,{id:'other',name:'Other',online:true}],
        authFetchLocal:async (url,opts)=>{
          if(!url.endsWith('/api/model-evaluation')||opts.method!=='POST') throw Error('wrong endpoint');
          return new Response(JSON.stringify(reply(JSON.parse(opts.body))));
        }};
      function setPickerHtml(el,html){el.innerHTML=html}
      (()=>{${source}})();
      $('model-guide').showModal();
      const click=id=>$(id).click();
      const pick=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('change'))};
      const act=q=>document.querySelector(q).click();
      click('guide-performance');
    `;
    await evaluate(harness);
    assert.equal(await evaluate("calls[0].sessionId"), 'active');
    assert.equal(await evaluate("$('eval-content').hidden"),false);
    assert.equal(await evaluate("document.querySelectorAll('img').length"),0);
    assert.equal(await evaluate("$('eval-report').textContent.includes('Early recommendations')"),false);
    const report = () => evaluate("$('eval-report').textContent");
    assert.doesNotMatch(await report(), /deployed|Deployment confirmed|Post-release speed check|Passed on first review/);
    await evaluate(`Object.assign(payload.coverage.provider,{delivered:2,slower:1,usageOnly:2});
      Object.assign(row,{delivered:true,review:true,firstPass:false})`);
    await evaluate("act('[data-control=ranking]')");
    assert.match(await report(), /2 deployed \(1 with slowdowns\)/);
    assert.match(await report(), /1 with verified quality evidence/);
    assert.match(await report(), /Deployment confirmed.*do not count as acceptance/);
    assert.match(await report(), /Independent review .* Passed/);
    assert.match(await report(), /Passed on first review .* No/);
    assert.doesNotMatch(await report(), /Post-release speed check/);
    await evaluate("row.speedPassed=false;row.review=false;click('guide-refresh')");
    assert.match(await report(), /Post-release speed check .* Slowdown detected/);
    assert.match(await report(), /Independent review .* Changes requested/);
    await evaluate("row.speedPassed=true;click('guide-refresh')");
    assert.match(await report(), /Post-release speed check .* Passed/);
    assert.match(await evaluate("$('eval-report').textContent"),/98% benchmarks .* 2% session results/);
    assert.equal(await evaluate("document.querySelectorAll('img').length"),0);
    for (const width of [320,390,1080]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:width<600});
      assert.equal(await evaluate(`document.querySelectorAll('details').forEach(d=>d.open=true);
        $('guide-private').scrollWidth <= $('guide-private').clientWidth+1`),true,'overflow at '+width);
    }
    await evaluate(`act('[data-control=ranking]')`);
    await evaluate(`pick('eval-project','theo')`);
    await evaluate(`pick('eval-task','code')`);
    assert.deepEqual(await evaluate(`[calls.at(-1).project,calls.at(-1).task]`),['theo','code']);
    await evaluate(`act('[data-feedback=accepted]')`);
    assert.equal(await evaluate(`calls.at(-2).feedback`),'accepted');
    await evaluate(`act('[data-feedback=undo]')`);
    assert.equal(await evaluate(`calls.at(-2).feedback`),'undo');
    await evaluate(`act('[data-control=ranking]')`);
    assert.equal(await evaluate(`settings.ranking`),true);
    await evaluate(`window.confirm=()=>false;act('[data-control=erase]')`);
    assert.equal(await evaluate(`calls.some(c=>c.op==='erase')`),false);
    await evaluate(`S.prefs.selectedDeviceFilter='other';act('[data-control=collection]')`);
    assert.equal(await evaluate(`settings.collection && $('eval-content').hidden`),true);
    await evaluate(`S.prefs.selectedDeviceFilter='desk';S.connMode='edge';S.edgeWs={readyState:1};S.edgeWsAuthed=true;
      S.sendWsRpc=async (_,m)=>({result:m.targetDeviceId==='desk'&&m.cmd.type==='model_evaluation'?reply(m.cmd):null});click('guide-refresh')`);
    assert.equal(await evaluate(`!$('eval-content').hidden && calls.every(c=>c.targetDeviceId==='desk')`),true);
    await evaluate(`payload.summaries=[];payload.rows=[];click('guide-refresh')`);
    assert.equal(await evaluate(`$('eval-report').textContent.includes('No comparable')`),true);
    assert.equal(await evaluate(`$('model-guide').close();new Promise(resolve=>setTimeout(()=>resolve(!$('eval-report').textContent),100))`),true);
    await page.close();
  } finally { await browser.close(); }
});
