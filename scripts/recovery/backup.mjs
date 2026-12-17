import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash, randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {openVault,sealVault} from '../../recovery/vault.mjs';
import {captureSession,handoff} from './sessions.mjs';
import {captureProject,restoreProject} from './project.mjs';

const [action,file,secretFile,dest,id] = process.argv.slice(2);
const hash = data=>createHash('sha256').update(data).digest('hex');
const random = ()=>randomBytes(32).toString('hex');
const write = (path,data)=>writeFile(path,data,{flag:'wx',mode:0o600});
async function secret(path) {
  const value = (await readFile(path,'utf8')).trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(value) || value==='0'.repeat(64)) throw Error('Invalid secret file.');
  return value;
}
function r2(op,name,path) {
  const cli = process.env.THEO_WRANGLER_JS || join(homedir(),'.local','node','node_modules','wrangler','bin','wrangler.js');
  execFileSync(process.execPath,[cli,'r2','object',op,'theo-portability-v1/'+name,'--remote',...(path?['--file',path]:[])],
    {stdio:'pipe',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
}
async function run() {
  if (action==='pack') {
    const selection = JSON.parse((await readFile(file,'utf8')).replace(/^\uFEFF/,''));
    const doc = {createdAt:new Date().toISOString(),sessions:[],drafts:selection.drafts||[],preferences:selection.preferences||{}};
    for (const spec of selection.sessions||[]) doc.sessions.push(await captureSession(spec));
    if (selection.project) doc.project = await captureProject(selection.project.root,selection.project.approvedUntracked);
    if (!doc.project && !doc.sessions.length && !doc.drafts.length) throw Error('Empty selection.');
    const key = random();
    const bytes = await sealVault(doc,key);
    await write(secretFile,key);
    await write(dest,bytes);
    await openVault(await readFile(dest),key);
    console.log('Verified local snapshot',hash(bytes),bytes.length,'bytes. Store the recovery key separately.');
  } else if (action==='publish') {
    // Publishing is always explicit. Rerunning after interruption reuses the
    // same ciphertext address. Each recipient gets an independent grant.
    const bytes = await readFile(file);
    await openVault(bytes,await secret(secretFile));
    const digest = hash(bytes);
    const token = random();
    const scratch = await mkdtemp(join(tmpdir(),'theo-publish-'));
    try {
      const copy = join(scratch,'encrypted');
      await write(copy,bytes);
      r2('put','snapshots/'+digest,copy);
      const check = join(scratch,'check');
      r2('get','snapshots/'+digest,check);
      if (hash(await readFile(check))!==digest) throw Error('Remote verification failed.');
      const grant = join(scratch,'grant');
      await write(grant,digest);
      await write(dest,token);
      r2('put','grants/'+hash(token),grant);
      console.log('Verified encrypted R2 snapshot',digest,'and issued a separate read grant.');
    } finally { await rm(scratch,{recursive:true,force:true}); }
  } else if (action==='download') {
    const token = await secret(file);
    const res = await fetch('https://theo.husseinbdeir.workers.dev/api/recovery',{
      redirect:'error',headers:{Authorization:'Bearer '+token}
    });
    if (!res.ok) throw Error('Grant unavailable.');
    const bytes = new Uint8Array(await res.arrayBuffer());
    await openVault(bytes,await secret(secretFile));
    await write(dest,bytes);
    console.log('Verified downloaded snapshot',hash(bytes));
  } else if (action==='revoke') {
    r2('delete','grants/'+hash(await secret(file)));
    console.log('Grant removed. Copies already downloaded remain available.');
  } else if (['verify','restore-project','handoff'].includes(action)) {
    const doc = await openVault(await readFile(file),await secret(secretFile));
    if (action==='restore-project') await restoreProject(doc.project,dest);
    if (action==='handoff') {
      const session = doc.sessions.find(s=>s.id===id);
      if (!session) throw Error('Session absent.');
      await write(dest,handoff(session));
    }
    console.log('Verified',doc.createdAt,doc.sessions.length,'sessions',doc.drafts.length,'drafts',doc.project?'with project':'');
  } else throw Error('See docs/recovery.md for pack, verify, publish, revoke, handoff and restore-project.');
}
run().catch(e=>{
  console.error(e instanceof SyntaxError ? 'Malformed JSON input.' : e.status ? 'Wrangler operation failed. Check CLI authentication and bucket access.' : e.message);
  process.exitCode=1;
});
