// Each version gets its own directory and grant. A new or interrupted run
// cannot replace an earlier snapshot or reactivate a revoked device.
import {createHash,randomBytes} from 'node:crypto';
import {readFile,writeFile,rename,mkdir,mkdtemp,rm,lstat,link,copyFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {openVault,sealVault,limit} from '../../recovery/vault.mjs';
import {captureSession,handoff} from './sessions.mjs';
import {packFile,restoreFile} from './chunks.mjs';
import {transferAsync} from './store.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = /^[a-f0-9]{64}$/;
const random = () => randomBytes(32).toString('hex');
const write = (path,data) => writeFile(path,data,{flag:'wx',mode:0o600});
const index = dir => join(dir,'index.theovault');
const empty = () => ({createdAt:new Date().toISOString(),sessions:[],drafts:[],preferences:{}});
const check = (condition,message) => { if (!condition) throw Error(message); };
function volume(dir,digest) {
  check(typeof digest==='string' && hex.test(digest),'Invalid volume identifier');
  return join(dir,digest+'.theovault');
}
async function secret(path) {
  const value = (await readFile(path,'utf8')).trim().toLowerCase();
  check(hex.test(value) && value!=='0'.repeat(64),'Invalid key or grant');
  return value;
}
async function checked(path,digest) {
  const stat = await lstat(path);
  check(stat.isFile() && stat.size<=limit,'Invalid volume file');
  const data = await readFile(path);
  if (digest) check(hash(data)===digest,'Encrypted volume integrity failure');
  return data;
}
function members(doc) {
  const lib=doc.library;
  check(lib?.version===1 && Array.isArray(lib.sessions) && Array.isArray(lib.files),'Expected a library');
  check(new Set(lib.sessions.map(s=>s.id)).size===lib.sessions.length,'Duplicate session ID');
  check(new Set(lib.files.map(f=>f.name.toLowerCase())).size===lib.files.length,'Duplicate file name');
  const parts=[...new Set([...lib.sessions.map(s=>s.digest),...lib.files.flatMap(f=>f.parts)])];
  check(parts.length<=16000 && parts.every(d=>typeof d==='string' && hex.test(d)),'Invalid library or more than 16000 parts');
  return parts;
}
async function readIndex(dir,key) {
  const bytes=await checked(index(dir));
  const doc=await openVault(bytes,key);
  return {doc,bytes,parts:members(doc)};
}
async function savePart(dir,digest,bytes) {
  check(hash(bytes)===digest,'Encrypted volume integrity failure');
  const target=volume(dir,digest);
  const temp=target+'.'+random()+'.partial';
  await write(temp,bytes);
  try {
    try { await link(temp,target); }
    catch(e) {
      if(e.code==='EEXIST') await checked(target,digest);
      else await copyFile(temp,target,1); // COPYFILE_EXCL
    }
  } finally { await rm(temp,{force:true}); }
}
export async function packLibrary(selection,key,dir,previous) {
  const prior=previous ? (await readIndex(previous,key)).doc.library : null;
  const doc={...empty(),preferences:selection.preferences??{},drafts:selection.drafts??[],
    library:{version:1,sessions:[],files:[]}};
  const lib=doc.library;
  check((selection.sessions?.length || selection.files?.length || doc.drafts.length),'Empty selection');
  check(!selection.project,'Use backup.mjs for a Git worktree or select a separate bundle file.');
  await mkdir(dir,{mode:0o700});
  const put=async bytes=>{
    const digest=hash(bytes);
    await savePart(dir,digest,bytes);
    return digest;
  };
  // Reuse only authenticated ciphertext from the previous version. No
  // filesystem timestamps or plaintext hashes are sent to the server.
  async function reuse(digest) {
    const source=volume(previous,digest);
    await checked(source,digest);
    const target=volume(dir,digest);
    try { await copyFile(source,target,1); }
    catch(e) { if(e.code!=='EEXIST') throw e; }
    await checked(target,digest);
  }
  for (const spec of selection.sessions||[]) {
    const session=await captureSession(spec);
    const fingerprint=hash(JSON.stringify(session));
    const same=prior?.sessions.find(s=>s.id===session.id && s.fingerprint===fingerprint);
    const {messages,files,...meta}=session;
    if (same) await reuse(same.digest);
    const digest=same?.digest || await put(await sealVault({...empty(),sessions:[session]},key));
    lib.sessions.push({...meta,digest,fingerprint});
  }
  for (const path of selection.files||[]) {
    const entry=await packFile(path,key,put);
    const same=prior?.files.find(f=>f.name===entry.name && f.sha256===entry.sha256);
    if (same) {
      for (const part of same.parts) await reuse(part);
      for (const part of entry.parts) await rm(volume(dir,part));
    }
    lib.files.push(same||entry);
  }
  const parts=members(doc);
  await write(index(dir),await sealVault(doc,key));
  return parts.length;
}

export async function verifyLibrary(dir,key) {
  const {doc,parts}=await readIndex(dir,key);
  const read=async d=>openVault(await checked(volume(dir,d),d),key);
  for (const session of doc.library.sessions) {
    const part=await read(session.digest);
    check(hash(JSON.stringify(part.sessions[0]))===session.fingerprint,'Session mismatch');
  }
  for (const file of doc.library.files) {
    const whole=createHash('sha256');
    let size=0;
    for (const digest of file.parts) {
      const part=await read(digest);
      check(typeof part.chunk==='string','Invalid chunk');
      const bytes=Buffer.from(part.chunk,'base64');
      whole.update(bytes);
      size+=bytes.length;
    }
    check(size===file.size && whole.digest('hex')===file.sha256,'File content mismatch');
  }
  return parts.length;
}

export async function publish(dir,key,grantFile,store=transferAsync,feed) {
  if (feed) check(hex.test(feed),'Invalid feed');
  await verifyLibrary(dir,key);
  const {bytes,parts}=await readIndex(dir,key);
  const root=hash(bytes);
  const scratch=await mkdtemp(join(tmpdir(),'theo-library-'));
  try {
    async function upload(digest) {
      const data=digest===root ? bytes : await checked(volume(dir,digest),digest);
      const name='snapshots/'+digest;
      const checkRemote=async()=>{
        const dest=join(scratch,random());
        try { await store('get',name,dest); await checked(dest,digest); }
        finally { await rm(dest,{force:true}); }
      };
      try { await checkRemote(); return; }
      catch(e) {
        // A failed GET may mean a missing object. Re-uploading the exact
        // ciphertext at its hash cannot overwrite another version.
        if (!e.status && typeof e.code!=='number' && e.code!=='ENOENT') throw e;
      }
      const path=join(scratch,digest);
      await write(path,data);
      await store('put',name,path);
      await rm(path);
      for (let attempt=0; ; attempt++) {
        try { await checkRemote(); break; }
        catch(e) { if (attempt>=2) throw e; }
      }
    }
    for (let i=0; i<parts.length; i+=3) {
      const results=await Promise.allSettled(parts.slice(i,i+3).map(upload));
      const failed=results.find(r=>r.status==='rejected');
      if (failed) throw failed.reason;
      if (store===transferAsync) console.log('Verified remote parts',Math.min(i+3,parts.length),'of',parts.length);
    }
    await upload(root);
    const token=random();
    const grant=join(scratch,'grant');
    await write(grant,[root,...parts].join('\n'));
    if (feed) return await store('put','feeds/'+feed,grant);
    await write(grantFile,token);
    await store('put','grants/'+hash(token),grant);
  } finally { await rm(scratch,{recursive:true,force:true}); }
}

export async function pair(feed,grantFile,store=transferAsync) {
  check(hex.test(feed),'Invalid feed');
  const temp=await mkdtemp(join(tmpdir(),'theo-device-'));
  try {
    const file=join(temp,'device');
    const token=random();
    await write(file,'feed:'+feed);
    await write(grantFile,token);
    await store('put','grants/'+hash(token),file);
  } finally { await rm(temp,{recursive:true,force:true}); }
}

// Each publisher directory belongs to one device and one selection. A
// second device gets its own feed, so offline writes cannot overwrite it.
export async function sync(selection,key,dir,store=transferAsync) {
  const feed=await secret(join(dir,'publisher.id'));
  const lock=join(dir,'running');
  await mkdir(lock);
  try {
    const cursor=join(dir,'latest');
    const previous=await readFile(cursor,'utf8').catch(e=>{
      if(e.code!=='ENOENT') throw e;
    });
    if(previous) check(hex.test(previous),'Invalid version');
    const id=random();
    const version=join(dir,id);
    const old=previous && join(dir,previous);
    await packLibrary(selection,key,version,old);
    if (old) {
      const a=await readIndex(old,key), b=await readIndex(version,key);
      if (JSON.stringify({...a.doc,createdAt:null})===JSON.stringify({...b.doc,createdAt:null})) {
        // Only a newly generated identical working copy is disposable.
        await rm(version,{recursive:true,force:true});
        return 'No changes';
      }
    }
    await publish(version,key,null,store,feed);
    const next=join(dir,id+'.next');
    await write(next,id);
    await rename(next,cursor);
    return 'Verified and published '+id;
  } finally { await rm(lock,{recursive:true,force:true}); }
}

export async function remote(token,digest,request=fetch) {
  const headers={Authorization:'Bearer '+token,Connection:'close'};
  if(digest) headers['X-Theo-Part']=digest;
  for (let attempt=0; ; attempt++) {
    try {
      const res=await request('https://theo.husseinbdeir.workers.dev/api/recovery',{
        headers,redirect:'error',signal:AbortSignal.timeout(120000)
      });
      if (res.status===429 || res.status>=500) {
        await res.body?.cancel();
        throw new TypeError('Temporary transfer failure');
      }
      check(res.ok && Number(res.headers.get('content-length'))<=limit,'Grant unavailable or invalid response');
      return new Uint8Array(await res.arrayBuffer());
    } catch(e) {
      if (attempt>=5 || !(e instanceof TypeError || e.name==='TimeoutError')) throw e;
      await delay(250*2**attempt);
    }
  }
}

export async function download(dir,key,get) {
  const bytes=await get();
  const parts=members(await openVault(bytes,key));
  try { await mkdir(dir,{mode:0o700}); }
  catch(e) {
    if (e.code!=='EEXIST' || !(await lstat(dir)).isDirectory()) throw e;
    await checked(index(dir),hash(bytes));
  }
  try { await write(index(dir),bytes); }
  catch(e) { if(e.code!=='EEXIST') throw e; await checked(index(dir),hash(bytes)); }
  for (const d of parts) {
    try { await checked(volume(dir,d),d); }
    catch(e) { if(e.code!=='ENOENT') throw e; await savePart(dir,d,await get(d)); }
  }
  return verifyLibrary(dir,key);
}

async function main() {
  const [op,source,keyPath,target,extra]=process.argv.slice(2);
  if(op==='key') { await write(source,random()); return; }
  if(op==='init') {
    await mkdir(source,{mode:0o700});
    await write(join(source,'publisher.id'),random());
    return;
  }
  if(op==='pair') return pair(await secret(join(source,'publisher.id')),keyPath);
  const key=await secret(keyPath);
  if(op==='sync' || op==='watch') {
    const selection=JSON.parse((await readFile(source,'utf8')).replace(/^\uFEFF/,''));
    do {
      try { console.log(new Date().toISOString(),await sync(selection,key,target)); }
      catch(e) {
        if(op==='sync') throw e;
        console.error('Backup failed. The next hourly run will retry.');
      }
      if(op==='watch') await delay(3600000);
    } while(op==='watch');
    return;
  }
  if(op==='pack') {
    const selection=JSON.parse((await readFile(source,'utf8')).replace(/^\uFEFF/,''));
    await packLibrary(selection,key,target,extra);
    console.log('Verified local volumes:',await verifyLibrary(target,key));
  } else if(op==='verify') console.log('Verified volumes:',await verifyLibrary(source,key));
  else if(op==='publish') {
    await publish(source,key,target);
    console.log('Verified remote volumes and issued a new device grant.');
  } else if(op==='download') {
    const token=await secret(source);
    console.log('Verified downloaded volumes:',await download(target,key,d=>remote(token,d)));
  } else if(op==='restore-files') {
    const {doc}=await readIndex(source,key);
    await mkdir(target,{mode:0o700});
    for (const f of doc.library.files) await restoreFile(f,key,d=>checked(volume(source,d),d),target);
    console.log('Restored files:',doc.library.files.length);
  } else if(op==='handoff') {
    const {doc}=await readIndex(source,key);
    const s=doc.library.sessions.find(s=>s.id===extra);
    check(s,'Session absent');
    const part=await openVault(await checked(volume(source,s.digest),s.digest),key);
    await write(target,handoff(part.sessions[0]));
  } else throw Error('See docs/recovery.md for library commands.');
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) main().catch(e=>{
  console.error(e instanceof SyntaxError?'Invalid JSON input':e.status||typeof e.code==='number'?'Wrangler operation failed':e.message);
  process.exitCode=1;
});
