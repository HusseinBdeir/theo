import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {openVault,sealVault} from '../../recovery/vault.mjs';
import {captureSession} from './sessions.mjs';
import worker from '../../cloudflare/worker.js';

const secret=()=>randomBytes(32).toString('hex');
const hash=data=>createHash('sha256').update(data).digest('hex');
const doc=await openVault(new Uint8Array(await readFile(new URL('../../recovery/demo.theovault',import.meta.url))),'0'.repeat(64));

test('authenticated snapshots preserve concurrent versions, archives and links',async()=>{
  const key=secret();
  const a=await sealVault(doc,key);
  const b=await sealVault({...doc,drafts:[{text:'offline change'}]},key);
  assert.deepEqual(await openVault(a,key),doc);
  assert.equal((await openVault(b,key)).drafts[0].text,'offline change');
  assert.notEqual(hash(a),hash(await sealVault(doc,key)));
  assert(!Buffer.from(a).includes(doc.sessions[0].title));
  await assert.rejects(openVault(a,secret()));
  await assert.rejects(openVault(a.subarray(0,-1),key));
  a[45]^=1;
  await assert.rejects(openVault(a,key));
  await assert.rejects(sealVault({...doc,sessions:[...doc.sessions,doc.sessions[0]]},key));
});

test('private grant cannot select a different snapshot, revoked access and incomplete uploads fail closed',async()=>{
  const objects=new Map();
  const env={RECOVERY:{get:async name=>{
    const body=objects.get(name);
    return body && {body,size:body.length,text:async()=>body};
  }}};
  const get=(token,path='',method='GET')=>worker.fetch(new Request('https://test/api/recovery'+path,{method,headers:token?{Authorization:'Bearer '+token}:{}}),env);
  const a=secret(),b=secret(),data=await sealVault(doc,secret());
  const grant='grants/'+hash(a);
  objects.set(grant,hash(data));
  assert.equal((await get(a)).status,404);
  objects.set('snapshots/'+hash(data),data);
  assert.equal((await get()).status,404);
  assert.equal((await get(a,'?key=x')).status,404);
  assert.equal((await get(b)).status,404);
  assert.equal((await get(a,'','PUT')).status,405);
  const result=await get(a);
  assert.match(result.headers.get('cache-control'),/no-store/);
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()),data);
  objects.delete(grant);
  assert.equal((await get(a)).status,404);
});

test('explicit exports preserve readable messages and file bytes, skip tool internals',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'theo-session-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const source=join(dir,'log.jsonl'),file=join(dir,'note.txt');
  await writeFile(file,'hello');
  const message={role:'user',content:[{type:'text',text:'Hi'},{type:'tool_result',text:'hidden'}]};
  for (const [provider,row] of Object.entries({codex:{type:'response_item',payload:message},claude:{message},antigravity:message})) {
    await writeFile(source,JSON.stringify(row));
    const spec={provider,id:'1',title:'Title',source,attachments:[file]};
    const s=await captureSession(spec);
    assert.deepEqual(s.messages,[{role:'user',text:'Hi'}]);
    assert.equal(s.files[0].data,'aGVsbG8=');
    await assert.rejects(captureSession({...spec,source:source+'.db'}));
    await assert.rejects(captureSession({...spec,attachments:[join(dir,'.env')]}));
  }
});
