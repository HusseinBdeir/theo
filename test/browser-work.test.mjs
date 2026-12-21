import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {checkPublicStatus,withBrowserWork,runBrowserTask} from '../scripts/browser-work.mjs';

test('invalid URLs and cancelled jobs never start',async()=>{
  for (const opts of [{testKey:''},{testKey:'x',readOnly:false},{testKey:'x',signedIn:true}])
    await assert.rejects(withBrowserWork(['http://localhost'],()=>{},opts),/testKey/);
  for(const url of ['file:///x','https://user:password@example.org']) await assert.rejects(withBrowserWork([url],()=>{}),/HTTP/);
  await assert.rejects(withBrowserWork(['https://example.org'],()=>{},{signal:AbortSignal.abort()}),/abort/i);
});
test('headless public work isolates storage and cleans up failed actions',async t=>{
  const server=http.createServer((req,res)=>res.end('<title>Fixture</title>'));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port;
  const events=[];
  let calls=0;
  const run=async i=>withBrowserWork([url,url],async ([a,b])=>{
    calls++;
    assert.equal(await a.title(),'Fixture');
    assert.equal(await a.evaluate(()=>localStorage.getItem('id')),null);
    await a.evaluate(x=>localStorage.setItem('id',x),String(i));
    await b.waitForFunction(()=>!!localStorage.getItem('id'));
    assert.equal(await b.evaluate(()=>localStorage.getItem('id')),String(i));
    if(i===0) throw Error('assertion');
    return i;
  },{testKey:'isolation-'+i,onStatus:e=>events.push(e.state),waitMs:240000});
  const results=await Promise.allSettled([run(0),run(1)]);
  assert.match(String(results[0].reason),/assertion/);
  assert.ok(events.includes('Failed'));
  assert.ok(!events.includes('Uncertain'));
  assert.equal(results[1].value,1,String(results[1].reason));
  assert.equal(calls,2);
  assert.equal(events.filter(x=>x==='Closed').length,2);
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
  const fs=await import('node:fs');
  const path=await import('node:path');
  const os=await import('node:os');
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'theo-signed-fixture-'));
  const dir=path.join(home,'.theo','browser-mcp');
  fs.mkdirSync(dir,{recursive:true});
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'theo-browser-mcp.mjs'), [
    'export const MANAGED_THEO_CHECK=true;',
    'export function withTheoCheck(urls,inspect,{signal,requireSeat}) {',
    "  if (!requireSeat) throw Error('Seat not required');",
    '  return inspect(urls.map(url=>({url:()=>url.endsWith("/login") ? "https://other.invalid/" : url})),signal,(write,category)=>{if(write!==true || category!=="form") throw Error("Missing write category")});',
    '}'
  ].join('\n'));
  const {default:system}=await import('node:os');
  const mock=t.mock.method(system,'homedir',()=>home);
  const helper=await import('../scripts/browser-work.mjs?signed-fixture');
  mock.mock.restore();
  const req={intent:'submit',actionType:'form',accountKey:'owner',recordKey:'order',urls:['https://fixture.invalid/'],deadlineAt:Date.now()+10000};
  let submitted=0;
  const handlers={account:async()=> 'owner',
    receipt:async()=>({status:submitted?'confirmed':'absent'}),
    perform:async()=>{submitted++;throw Error('Lost acknowledgment');}};
  await assert.rejects(helper.runBrowserTask({...req,accountKey:'other'},handlers),/sign-in/);
  await assert.rejects(helper.runBrowserTask({...req,urls:['https://fixture.invalid/login']},handlers),/Destination/);
  await assert.rejects(helper.runBrowserTask(req,{...handlers,receipt:async()=>null}),/unconfirmed/);
  assert.equal(submitted,0);
  assert.equal((await helper.runBrowserTask(req,handlers)).status,'confirmed');
  assert.equal((await helper.runBrowserTask(req,handlers)).status,'confirmed');
  assert.equal(submitted,1);
});
