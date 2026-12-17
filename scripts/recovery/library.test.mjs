import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync,writeFileSync} from 'node:fs';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {packLibrary,publish,verifyLibrary,download,sync,pair,remote} from './library.mjs';
import {openVault} from '../../recovery/vault.mjs';
import worker from '../../cloudflare/worker.js';

const key=()=>randomBytes(32).toString('hex');
const hash=x=>createHash('sha256').update(x).digest('hex');

test('independent versions, interrupted transfer, device isolation, sparse reads and revoke',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'theo-lib-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=name=>join(dir,name);
  const secret=key();
  const source=path('log.jsonl');
  const data=path('notes.txt');
  await writeFile(source,JSON.stringify({message:{role:'user',content:'History'}}));
  await writeFile(data,'file');
  const selection={sessions:[{provider:'claude',source,id:'one',title:'First',archived:true}],files:[data]};
  const a=path('old'),b=path('new');
  await packLibrary(selection,secret,a);
  await assert.rejects(packLibrary(selection,secret,a));
  await assert.rejects(verifyLibrary(a,key()));
  await writeFile(data,'new file');
  await packLibrary(selection,secret,b,a);
  const manifest=async root=>(await openVault(await readFile(join(root,'index.theovault')),secret)).library;
  const old=await manifest(a),current=await manifest(b);
  assert.equal(old.sessions[0].digest,current.sessions[0].digest);
  assert.notEqual(old.files[0].parts[0],current.files[0].parts[0]);
  const objects=new Map();
  const store=(op,name,file)=>{
    if(op==='put') objects.set(name,readFileSync(file));
    else if(!objects.has(name)) throw Object.assign(Error('missing'),{status:1});
    else writeFileSync(file,objects.get(name));
  };
  const env={RECOVERY:{get:async name=>{
    const body=objects.get(name);
    return body && {body,size:body.length,text:async()=>body.toString()};
  }}};
  await assert.rejects(publish(a,secret,path('fail'),(op,name,file)=>{
    if(op==='put') throw Error('offline');
    store(op,name,file);
  }));
  assert.equal(objects.size,0);
  await publish(a,secret,path('device1'),store);
  await publish(b,secret,path('device2'),store);
  assert.equal(objects.size,7);
  const one=await readFile(path('device1'),'utf8'),two=await readFile(path('device2'),'utf8');
  async function fetchPart(token,digest) {
    const headers={Authorization:'Bearer '+token};
    if(digest) headers['X-Theo-Part']=digest;
    const res=await worker.fetch(new Request('https://example.com/api/recovery',{headers}),env);
    if(!res.ok) throw Error('denied');
    return new Uint8Array(await res.arrayBuffer());
  }
  await assert.rejects(fetchPart(one,current.files[0].parts[0]),/denied/);
  await assert.rejects(fetchPart(two,'../unexpected'),/denied/);
  const restored=path('recovered');
  await assert.rejects(download(restored,secret,d=>{
    if(d===current.files[0].parts[0]) throw Error('interrupted');
    return fetchPart(two,d);
  }),/interrupted/);
  let reads=0;
  await download(restored,secret,d=>{reads++;return fetchPart(two,d);});
  assert.equal(reads,2);
  await assert.rejects(download(restored,secret,d=>fetchPart(one,d)));
  objects.delete('grants/'+hash(one));
  await assert.rejects(fetchPart(one),/denied/);
  await assert.rejects(fetchPart(one,old.sessions[0].digest),/denied/);
  await fetchPart(two,current.sessions[0].digest);
  const publisher=path('publisher'),feed=key();
  await mkdir(publisher);
  await writeFile(join(publisher,'publisher.id'),feed);
  await sync(selection,secret,publisher,store);
  await pair(feed,path('phone'),store);
  await pair(feed,path('laptop'),store);
  const phone=await readFile(path('phone'),'utf8');
  const laptop=await readFile(path('laptop'),'utf8');
  const first=await fetchPart(phone);
  assert.equal(await sync(selection,secret,publisher,store),'No changes');
  objects.delete('grants/'+hash(phone));
  await writeFile(data,'third file');
  await assert.rejects(sync(selection,secret,publisher,(op,name,file)=>{
    if (name.startsWith('feeds/')) throw Error('interrupted');
    store(op,name,file);
  }));
  assert.deepEqual(await fetchPart(laptop),first);
  await sync(selection,secret,publisher,store);
  await assert.rejects(fetchPart(phone),/denied/);
  assert.notDeepEqual(await fetchPart(laptop),first);
  await assert.rejects(sync(selection,key(),publisher,store));
  await writeFile(join(restored,current.sessions[0].digest+'.theovault'),'bad');
  await assert.rejects(verifyLibrary(restored,secret));
});

test('a closed connection retries its volume, a denied grant fails immediately',async()=>{
  let attempts=0;
  const data=await remote(key(),key(),async()=>{
    if(!attempts++) throw new TypeError('terminated');
    return new Response('complete');
  });
  assert.equal(Buffer.from(data).toString(),'complete');
  assert.equal(attempts,2);
  await assert.rejects(remote(key(),key(),async()=>{
    attempts++;
    return new Response(null,{status:404});
  }),/Grant unavailable/);
  assert.equal(attempts,3);
});
