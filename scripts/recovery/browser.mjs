// Install playwright-core separately. Run from the release checkout.
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createCheck} from './cloud-check.mjs';
import {writeFile} from 'node:fs/promises';
import worker from '../../cloudflare/worker.js';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const live=process.argv.includes('--live');
const objects=new Map();
const check=live ? (process.env.THEO_CHECK_ID && {id:process.env.THEO_CHECK_ID,code:process.env.THEO_CHECK_CODE})
  : await createCheck(async(op,name,path)=>{
    if(op==='put') objects.set(name,await readFile(path));
    else if(objects.has(name)) await writeFile(path,objects.get(name));
    else throw Object.assign(Error('missing'),{code:'ENOENT'});
  });
const server=createServer(async(req,res)=>{
  const response=await worker.fetch(new Request('http://localhost'+req.url,{headers:req.headers}),{
    RECOVERY:{async get(name){
      const body=objects.get(name);
      return body && {body,size:body.length,text:async()=>body.toString()};
    }},ASSETS:{async fetch(r) {
    const file=new URL(r.url).pathname;
    const mime={html:'text/html',css:'text/css',js:'text/javascript'}[file.split('.').pop()];
    return new Response(await readFile('.'+file),{headers:{'content-type':mime||'application/octet-stream'}});
  }}});
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
if (!live) await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base=live?'https://theo.husseinbdeir.workers.dev':'http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:810}});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',m=>{if(m.type()==='error' && /Content Security Policy/i.test(m.text())) errors.push(m.text())});
    const resp=await page.goto(base+'/recovery/');
    assert.match(resp.headers()['cache-control'],/no-store/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    let demoRequests=0;
    await page.route('**/recovery/demo.theovault',route=>{
      demoRequests++;
      return demoRequests===1 ? route.abort('connectionreset') : route.continue();
    });
    await page.click('#demo');
    await page.waitForSelector('#query');
    assert(demoRequests>=2);
    await page.selectOption('#scope','archived');
    await page.fill('#query','cedar');
    await page.waitForSelector('.session');
    assert.equal(await page.locator('.session').count(),1);
    await page.click('.session');
    await page.waitForSelector('#content .relation');
    await page.click('#content .relation');
    const received=page.waitForEvent('download');
    await page.click('#content .files button');
    const file=await received;
    assert.match(await readFile(await file.path(),'utf8'),/Lookout/);
    await page.click('#close');
    assert.equal(await page.textContent('#content'),'');
    if(process.env.THEO_SYNTHETIC_PILOT) {
      const path=process.env.THEO_SYNTHETIC_PILOT;
      if(live) {
        await page.click('#remote');
        await page.fill('#token',await readFile(join(path,'two.theogrant'),'utf8'));
      } else await page.setInputFiles('#vault',join(path,'fixture.theovault'));
      await page.fill('#key',await readFile(join(path,'secret.theokey'),'utf8'));
      await page.click('#unlock [type=submit]');
      await page.waitForSelector('#query');
      assert.equal(await page.locator('.session').count(),3);
      await page.click('#close');
    }
    if (process.env.THEO_SYNTHETIC_LIBRARY) {
      const dir=process.env.THEO_SYNTHETIC_LIBRARY;
      let reads=0;
      page.on('request',r=>{ if(r.url()===base+'/api/recovery') reads++; });
      if(live) {
        await page.click('#remote');
        await page.fill('#token',await readFile(join(dir,'library.theogrant'),'utf8'));
      } else {
        const names=await readdir(join(dir,'backup'));
        await page.setInputFiles('#vault',names.filter(n=>n.endsWith('.theovault')).map(n=>join(dir,'backup',n)));
      }
      await page.fill('#key',await readFile(join(dir,'library.theokey'),'utf8'));
      await page.click('#unlock [type=submit]');
      await page.waitForSelector('#query');
      await page.selectOption('#scope','archived');
      await page.fill('#query','cedar');
      assert.equal(await page.locator('.session').count(),1);
      assert.equal(reads,live?1:0);
      await page.click('.session');
      await page.getByText('Archived survey results',{exact:true}).waitFor();
      assert.equal(reads,live?2:0);
      await page.click('#content .relation');
      await page.getByText('Parent survey',{exact:true}).waitFor();
      assert.equal(reads,live?3:0);
      if(await page.locator('#back').isVisible()) await page.click('#back');
      await page.click('#files');
      await page.getByText('survey.bin',{exact:true}).waitFor();
      assert.equal(reads,live?3:0);
      await page.click('#close');
      assert.equal(await page.textContent('#content'),'');
    }
    if(check) {
      await page.goto('about:blank');
      await page.goto(base+'/recovery/#check='+check.id);
      await page.getByText('Sample archive and attachment verified. Check code '+check.code,{exact:true}).waitFor();
      assert.equal(await page.inputValue('#scope'),'archived');
      const saved=page.waitForEvent('download');
      await page.click('#content .files button');
      assert.equal(await readFile(await (await saved).path(),'utf8'),check.code);
      await page.click('#close');
      assert.equal(await page.textContent('#content'),'');
      await page.goto('about:blank');
      await page.goto(base+'/recovery/#check='+'f'.repeat(64));
      await page.getByText(/Cloud check unavailable/).waitFor();
      assert.equal(await page.isVisible('#reader'),false);
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(base,width,'recovery verified');
  }
} finally {
  await browser.close();
  server.close();
}
