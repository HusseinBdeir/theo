// Install playwright-core separately. Run from the release checkout.
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import worker from '../../cloudflare/worker.js';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const server=createServer(async(req,res)=>{
  const response=await worker.fetch(new Request('http://localhost'+req.url),{ASSETS:{async fetch(r) {
    const file=new URL(r.url).pathname;
    const mime={html:'text/html',css:'text/css',js:'text/javascript'}[file.split('.').pop()];
    return new Response(await readFile('.'+file),{headers:{'content-type':mime||'application/octet-stream'}});
  }}});
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
const live=process.argv.includes('--live');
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
    await page.click('#demo');
    await page.waitForSelector('#query');
    await page.selectOption('#scope','archived');
    await page.fill('#query','cedar');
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
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(base,width,'recovery verified');
  }
} finally {
  await browser.close();
  server.close();
}
