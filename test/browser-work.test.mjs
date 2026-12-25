import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkPublicStatus,withBrowserWork,runBrowserTask} from '../scripts/browser-work.mjs';

test('invalid URLs and cancelled jobs never start',async()=>{
  for (const opts of [{testKey:''},{testKey:'x',readOnly:false},{testKey:'x',signedIn:true}])
    await assert.rejects(withBrowserWork(['http://localhost'],()=>{},opts),/testKey/);
  for(const url of ['file:///x','https://user:password@example.org']) await assert.rejects(withBrowserWork([url],()=>{}),/HTTP/);
  await assert.rejects(withBrowserWork(['https://example.org'],()=>{},{signal:AbortSignal.abort()}),/abort/i);
});
// Exercise real Hub cleanup without publishing deliberate errors as user jobs.
// Only the test process sees the temporary home. The admission worker still
// uses the installed slot, normal host lock and real quiet periods.
function isolateBrowserReceipts(t) {
  const realHome=os.homedir();
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'theo-browser-fixture-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  for (const [key,root] of Object.entries({
    THEO_HUB_ROOT:path.join(realHome,'.theo','hub'),
    ISABI_APP_SRC:path.join(realHome,'bhfirms','isabi-app')
  })) {
    const previous=process.env[key];
    if (previous) continue;
    process.env[key]=root;
    t.after(()=>{
      if (previous===undefined) delete process.env[key];
      else process.env[key]=previous;
    });
  }
  t.mock.method(os,'homedir',()=>home);
  return id=>{
    const receipt=path.join('.theo','browser-work',id+'.json');
    assert.equal(fs.existsSync(path.join(realHome,receipt)),false,'fixture leaked into live browser work');
    return JSON.parse(fs.readFileSync(path.join(home,receipt),'utf8'));
  };
}

test('headless public work isolates storage and cleans up failed actions',async t=>{
  const readFixture=isolateBrowserReceipts(t);
  const server=http.createServer((req,res)=>res.end('<title>Fixture</title>'));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const events=[];
  const ids=new Set();
  const expectedFailure=Error('intentional cleanup failure');
  let calls=0;
  const run=async i=>withBrowserWork([url,url],async ([a,b])=>{
    calls++;
    assert.equal(await a.title(),'Fixture');
    assert.equal(await a.evaluate(()=>localStorage.getItem('id')),null);
    await a.evaluate(x=>localStorage.setItem('id',x),String(i));
    await b.waitForFunction(()=>!!localStorage.getItem('id'));
    assert.equal(await b.evaluate(()=>localStorage.getItem('id')),String(i));
    if(i===0) throw expectedFailure;
    return i;
  },{
    testKey:'theo/browser-work/isolation-'+i,
    onStatus:e=>{ids.add(e.id);events.push(e.state);},
    waitMs:600000
  });
  const results=await Promise.allSettled([run(0),run(1)]);
  assert.equal(results[0].reason,expectedFailure);
  assert.ok(events.includes('Failed'));
  assert.ok(!events.includes('Uncertain'));
  assert.equal(results[1].value,1,String(results[1].reason));
  assert.equal(calls,2);
  assert.equal(events.filter(x=>x==='Closed').length,2);
  assert.equal(ids.size,2);
  const receipts=Array.from(ids,readFixture);
  assert.deepEqual(receipts.map(r=>r.state).sort(),['completed','failed']);
  assert.ok(receipts.every(r=>r.actionStarted===false));
});

test('public status checks coalesce fragments and never follow redirects',async t=>{
  const calls=[];
  const server=http.createServer((req,res)=>{
    calls.push([req.method,req.url,req.headers.cookie]);
    if(req.url==='/a') res.writeHead(302,{location:'/not-requested','set-cookie':'test=1'});
    else res.writeHead(405);
    res.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const result=await checkPublicStatus([url+'/a',url+'/b',url+'/a#again']);
  assert.deepEqual(result.map(x=>x.status),[302,405,302]);
  assert.deepEqual(calls.sort(),[['HEAD','/a',undefined],['HEAD','/b',undefined]]);
  await assert.rejects(checkPublicStatus(['file:///secret']),/HTTP/);
  await assert.rejects(checkPublicStatus([url],{signal:AbortSignal.abort()}),/abort/i);
});

test('requests require a live deadline, identity and authoritative receipt before a write',async()=>{
  const req={urls:['https://fixture.invalid/'],deadlineAt:Date.now()+5000,intent:'submit'};
  const perform=()=>assert.fail('no action');
  await assert.rejects(runBrowserTask(req,{perform}),/scope/);
  await assert.rejects(runBrowserTask({...req,accountKey:'one',recordKey:'a'},{perform,account:()=>1}),/scope/);
  await assert.rejects(runBrowserTask({...req,deadlineAt:0}),/deadline/);
  await assert.rejects(runBrowserTask({...req,intent:'render',accountKey:'one'},{perform}),/scope/);
});

test('signed-in recovery checks identity, destination and a receipt before any resubmission',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'theo-signed-fixture-'));
  const dir=path.join(home,'.theo','browser-mcp');
  fs.mkdirSync(dir,{recursive:true});
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'theo-browser-mcp.mjs'), [
    'export const MANAGED_THEO_CHECK=true;',
    'export function withTheoCheck(urls,inspect,{signal,requireSeat,waitMs,onStatus}) {',
    "  if (!requireSeat) throw Error('Seat not required');",
    '  return inspect(urls.map(url=>({waitMs,url:()=>url.endsWith("/login") ? "https://other.invalid/" : url})),signal,(write,category)=>{if(write!==true || category!=="form") throw Error("Missing write category"); onStatus?.({state:"Working"})});',
    '}'
  ].join('\n'));
  const mock=t.mock.method(os,'homedir',()=>home);
  const helper=await import('../scripts/browser-work.mjs?signed-fixture');
  mock.mock.restore();
  const budget=opts=>helper.withBrowserWork(['https://fixture.invalid/'],([page])=>page.waitMs,
    {signedIn:true,readOnly:true,...opts});
  assert.equal(await budget({}),undefined,'leave the default signed inspection budget to the Hub');
  assert.equal(await budget({readOnly:false}),600000);
  assert.equal(await budget({waitMs:600000}),600000);
  assert.equal(await budget({waitMs:750}),750);
  await assert.rejects(budget({waitMs:0}),/Invalid/);
  const req={intent:'submit',actionType:'form',accountKey:'owner',recordKey:'order',urls:['https://fixture.invalid/'],deadlineAt:Date.now()+10000};
  let submitted=0;
  const read={...req,intent:'signed-read',deadlineAt:Date.now()+1800000};
  const inspect={account:async()=> 'owner',perform:async ([page])=>page.waitMs};
  assert.equal(await helper.runBrowserTask(read,inspect),undefined);
  assert.equal(await helper.runBrowserTask(read,inspect,{waitMs:750}),750);
  assert.equal(await helper.runBrowserTask({...read,waitMs:300},inspect,{waitMs:750}),300);
  await assert.rejects(helper.runBrowserTask(read,inspect,{waitMs:-1}),/Invalid/);
  const deadlineAt=Date.now()+5000;
  const clock=t.mock.method(Date,'now',()=>deadlineAt-100);
  try {
    await assert.rejects(helper.runBrowserTask({...read,deadlineAt},{
      account:async()=>{clock.mock.mockImplementation(()=>deadlineAt);return 'owner';},
      perform:()=>assert.fail('expired during account verification')
    }),/deadline/);
  } finally { clock.mock.restore(); }
  const handlers={account:async()=> 'owner',
    receipt:async()=>({status:submitted?'confirmed':'absent'}),
    perform:async()=>{submitted++;throw Error('Lost acknowledgment');}};
  await assert.rejects(helper.runBrowserTask({...req,accountKey:'other'},handlers),/sign-in/);
  await assert.rejects(helper.runBrowserTask({...req,urls:['https://fixture.invalid/login']},handlers),/Destination/);
  await assert.rejects(helper.runBrowserTask(req,{...handlers,receipt:async()=>null}),/unconfirmed/);
  const markerTime=t.mock.method(Date,'now',()=>req.deadlineAt-500);
  try {
    await assert.rejects(helper.runBrowserTask(req,handlers,{
      onStatus:()=>markerTime.mock.mockImplementation(()=>req.deadlineAt)
    }),/deadline/);
  } finally { markerTime.mock.restore(); }
  const stop=new AbortController();
  await assert.rejects(helper.runBrowserTask(req,handlers,{
    signal:stop.signal,onStatus:()=>stop.abort()
  }),{name:'AbortError'});
  assert.equal(submitted,0);
  assert.equal((await helper.runBrowserTask(req,handlers)).status,'confirmed');
  assert.equal((await helper.runBrowserTask(req,handlers)).status,'confirmed');
  assert.equal(submitted,1);
});

test('a signed read stops on deadline or cancellation while waiting for admission',async t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'theo-read-deadline-'));
  const dir=path.join(home,'.theo','browser-mcp');
  fs.mkdirSync(dir,{recursive:true});
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'theo-browser-mcp.mjs'),`
    export const MANAGED_THEO_CHECK=true;
    export async function withTheoCheck(urls,inspect,{signal,onStatus,readOnly,requireSeat}) {
      if (!requireSeat || !readOnly) throw Error('Invalid admission');
      onStatus?.({state:'Queued'});
      onStatus?.({state:'Opening'});
      await new Promise((resolve,reject)=>{
        signal.throwIfAborted();
        const timer=setTimeout(resolve,1000);
        signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});
      });
      return inspect([],signal);
    }
  `);
  const mock=t.mock.method(os,'homedir',()=>home);
  const helper=await import('../scripts/browser-work.mjs?queued-deadline');
  mock.mock.restore();
  const request={intent:'signed-read',accountKey:'owner',urls:['https://fixture.invalid/']};
  const blocked=()=>assert.fail('must not inspect account or page');
  const handlers={account:blocked,perform:blocked};
  await assert.rejects(helper.runBrowserTask({...request,deadlineAt:Date.now()+150},handlers),{name:'TimeoutError'});
  const controller=new AbortController();
  await assert.rejects(helper.runBrowserTask({...request,deadlineAt:Date.now()+5000},handlers,
    {signal:controller.signal,onStatus:()=>controller.abort()}),{name:'AbortError'});
  const deadlineAt=Date.now()+5000;
  await assert.rejects(helper.runBrowserTask({...request,deadlineAt},handlers,{
    onStatus:e=>{if(e.state==='Opening') t.mock.method(Date,'now',()=>deadlineAt);}
  }),/Task deadline expired/);
});
