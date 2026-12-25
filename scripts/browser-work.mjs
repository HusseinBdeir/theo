import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import gate from './_gate_browser.cjs';

const installed = path.join(os.homedir(), '.theo', 'browser-mcp');
const moduleAt = file => import(pathToFileURL(file).href);

let pool;
async function startPublic() {
  const { puppeteer } = await moduleAt(path.join(installed,'node_modules/chrome-devtools-mcp/out/Default/gen/src/third_party/browser.js'));
  return puppeteer.launch({headless:true,executablePath:gate.findEdgeBinary(),pipe:true});
}

function destinations(urls) {
  if (!Array.isArray(urls) || !urls.length) throw Error('Expected URLs');
  return urls.map(value=>{
    const url=new URL(value);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) throw Error('Expected HTTP(S) without credentials');
    return url.href;
  });
}

// For explicit, authorized public status checks only. No browser, cookies,
// redirect following, automatic retries or interpretation as a rendered page.
export async function checkPublicStatus(urls,{signal,timeoutMs=10000}={}) {
  const addresses=destinations(urls).map(value=>{
    const url=new URL(value);
    url.hash='';
    return url.href;
  });
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs<1 || timeoutMs>60000) throw Error('Invalid timeout');
  signal?.throwIfAborted();
  const results=new Map();
  const queue=[...new Set(addresses)].values();
  async function read() {
    for (const url of queue) {
      signal?.throwIfAborted();
      const deadline=AbortSignal.timeout(timeoutMs);
      const start=performance.now();
      try {
        const res=await fetch(url,{method:'HEAD',credentials:'omit',redirect:'manual',
          signal:signal ? AbortSignal.any([signal,deadline]) : deadline});
        results.set(url,{status:res.status,elapsedMs:Math.round(performance.now()-start)});
      } catch {
        signal?.throwIfAborted();
        results.set(url,{status:null,error:deadline.aborted?'timeout':'unreachable'});
      }
    }
  }
  await Promise.all([read(),read()]);
  return addresses.map(url=>({...results.get(url)}));
}

// Trusted local callers only. A callback is never replayed, including after a browser crash.
export async function withBrowserWork(urls, inspect, options={}) {
  const {signedIn=false, signal, onStatus, threadId, testKey, readOnly=testKey!==undefined}=options;
  // An omitted wait lets the Hub account for release time on signed reads.
  const {waitMs=signedIn ? (readOnly ? undefined : 600000) : 120000}=options;
  if (typeof readOnly!=='boolean' || (testKey!==undefined &&
      (signedIn || !readOnly || typeof testKey!=='string' || !testKey.trim() || testKey.length>180)))
    throw Error('Use a stable testKey only for isolated public tests');
  if (!Array.isArray(urls) || !urls.length || typeof inspect!=='function' ||
      (waitMs!==undefined && (!Number.isSafeInteger(waitMs) || waitMs<=0 || waitMs>600000)))
    throw Error('Invalid browser request');
  const addresses=destinations(urls);

  if (signedIn) {
    const helper=await moduleAt(path.join(installed,'theo-browser-mcp.mjs'));
    if (!helper.MANAGED_THEO_CHECK) throw Error('Update the signed-in browser helper first');
    return helper.withTheoCheck(addresses,inspect,{waitMs,signal,onStatus,threadId,readOnly,requireSeat:true,deferWrite:options.deferWrite});
  }
  const {default:work}=await moduleAt(path.join(process.env.THEO_HUB_ROOT || path.join(os.homedir(),'.theo','hub'),'browser-work.js'));
  return work.run('public',async (abort,working,cleaning)=>{
    if (!pool) {
      const entry={users:0};
      entry.ready=startPublic().then(browser=>{
        browser.once('disconnected',()=>{ if (pool===entry) pool=undefined; });
        return browser;
      });
      pool=entry;
    }
    const current=pool;
    current.users++;
    let browser, context, closing;
    const stop=()=>context && (closing ||= context.close());
    const cancel=()=>{stop()?.catch(()=>{});};
    try {
      browser=await current.ready;
      abort.throwIfAborted();
      context=await browser.createBrowserContext();
      abort.addEventListener('abort',cancel,{once:true});
      abort.throwIfAborted();
      const pages=await Promise.all(addresses.map(async url=>{
        const page=await context.newPage();
        await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
        return page;
      }));
      working();
      return await inspect(pages,abort);
    } finally {
      cleaning();
      abort.removeEventListener('abort',cancel);
      try { await stop(); } finally {
        if (--current.users===0) {
          if (pool===current) pool=undefined;
          await browser?.close();
        }
      }
    }
  },{waitMs,signal,onStatus,threadId,readOnly,testKey,slotFile:process.env.ISABI_APP_SRC ?
    path.join(process.env.ISABI_APP_SRC,'build','_browser_slot.mjs') : undefined});
}

// Local trusted adapter. A retry is a new explicit request. Match the
// destination and signed-in account again before reading or submitting.
// Receipt probes must be read-only, record-specific and authoritative.
export async function runBrowserTask(request, handlers={}, options={}) {
  const {intent, urls, threadId, accountKey, recordKey, deadlineAt}=request;
  const addresses=destinations(urls);
  const now=Date.now();
  if (!Number.isSafeInteger(deadlineAt) || deadlineAt<=now) throw Error('Task deadline expired');
  const budget=deadlineAt-now;
  const limits=[request.waitMs,options.waitMs].filter(ms=>ms!==undefined);
  if (limits.some(ms=>!Number.isSafeInteger(ms) || ms<1 || ms>600000))
    throw Error('Invalid browser wait');
  const waitMs=intent==='signed-read' && !limits.length ? undefined : Math.min(...limits,budget,600000);
  const deadline=AbortSignal.timeout(Math.min(2147483647,Math.max(1,budget)));
  // A resumed process can receive the worker's ready message before its
  // timeout callback. Recheck wall time at the Hub's pre-opening boundary.
  const wall=new AbortController();
  const signal=AbortSignal.any([wall.signal,deadline,...(options.signal ? [options.signal] : [])]);
  const onStatus=event=>{
    try { options.onStatus?.(event); }
    finally {
      if (event.state==='Opening' && Date.now()>=deadlineAt)
        wall.abort(new DOMException('Task deadline expired','TimeoutError'));
    }
  };
  if (intent==='status' && !accountKey && !recordKey)
    return checkPublicStatus(addresses,{signal});
  const signedIn=['signed-read','submit'].includes(intent);
  if ((!signedIn && intent!=='render') || typeof handlers.perform!=='function' ||
      (signedIn && (!accountKey || typeof handlers.account!=='function')) ||
      (!signedIn && accountKey) || (intent==='submit' && (!recordKey || typeof handlers.receipt!=='function')))
    throw Error('Unsupported browser scope');
  const origins=addresses.map(url=>new URL(url).origin);
  return withBrowserWork(addresses, async(pages,abort,beginWrite)=>{
    const live=()=>{
      abort.throwIfAborted();
      if (Date.now()>=deadlineAt) throw Error('Task deadline expired');
    };
    const check=async()=>{
      live();
      const redirected=()=>pages.some((page,i)=>new URL(page.url()).origin!==origins[i]);
      if (redirected())
        throw Error('Destination changed. Verify the site before resuming.');
      if (signedIn && await handlers.account(pages,abort)!==accountKey)
        throw Error('Check sign-in and resume on the requested account.');
      if (redirected()) throw Error('Destination changed during account verification.');
      live();
    };
    await check();
    live();
    if (intent!=='submit') return handlers.perform(pages,abort);
    const receipt=await handlers.receipt(pages,recordKey,abort);
    if (receipt?.status==='confirmed') return receipt;
    if (receipt?.status!=='absent') throw Error('Receipt unconfirmed. No submission attempted.');
    await check();
    // The entire signed-in profile is reserved through receipt verification.
    // Never run perform twice, including after a transport failure.
    // Only fixed categories can appear on a paired device.
    live();
    beginWrite(true,['payment','form','save'].includes(request.actionType) ? request.actionType : 'submit');
    // Persisting the write marker may have waited for a receipt reader.
    live();
    try { await handlers.perform(pages,abort,recordKey); } catch { abort.throwIfAborted(); }
    await check();
    const result=await handlers.receipt(pages,recordKey,abort);
    if (result?.status!=='confirmed') throw Error('Outcome uncertain. Verify the receipt before retrying.');
    return result;
  },{signal,threadId,signedIn,deferWrite:intent==='submit',readOnly:intent!=='submit',waitMs,onStatus});
}
