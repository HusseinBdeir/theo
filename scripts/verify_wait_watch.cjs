'use strict';
// Render the real status templates and palette with synthetic runs. No account or session is touched.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { openGateBrowserSession, openIsolatedPageTarget } = require('./_gate_browser.cjs');
const root = path.resolve(__dirname, '..');
async function read(file) {
  if (!process.argv.includes('--live')) return fs.readFileSync(path.join(root, file), 'utf8');
  const res = await fetch('https://theo.husseinbdeir.workers.dev/' + file + '?watch=' + Date.now());
  assert.equal(res.status, 200);
  return res.text();
}
function section(src, name) {
  const a = src.indexOf('  function ' + name + '('), b = src.indexOf('\n  }',a);
  assert(a >= 0 && b > a, name);
  return src.slice(a, b + 4);
}
async function main() {
  const [views,chat,css,html,sidebar] = await Promise.all(['js/views.js','js/chat.js','css/theo.css','index.html','js/sidebar.js'].map(read));
  assert(html.includes('id="chat-wait-watch"'));
  assert(sidebar.includes('S.waitWatchHtml?.(r)'));
  const browser = await openGateBrowserSession({label:'wait-watch', rootDir:root});
  try {
    const tab = await openIsolatedPageTarget(browser.cdp);
    const expression = [
      '(() => {',
      'document.head.appendChild(document.createElement("style")).textContent=' + JSON.stringify(css) + ';',
      ...['activityWarning','activityIcon','activityBadge','sessionActivity','refreshSessionActivity'].map(name=>section(views,name)),
      'const shell=' + JSON.stringify(html.match(/<div id="session-activity"[\s\S]*?<\/div>/)[0]) + ';',
      section(views,'formatSilentAge'),section(views,'waitWatchHtml'),section(chat,'deriveClientLiveActivity'),
      'const now=Date.now(); let S; return (' + function test() {
        S = {esc: v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
          appState:{rows:[{id:'worker',title:'<worker>'}],activeDirectRuns:[{threadId:'worker',startedAt:now-10800000}]}};
        const markup = ['waiting','prolonged','loop'].map(level=> waitWatchHtml({waitWatch:{level,minutes:27,count:3,commandAt:now-120000}},true)).join('');
        document.body.innerHTML = '<div id="chat-wait-watch">' + markup + waitWatchHtml({waitReviews:[{id:'worker',minutes:31,completedSteps:6}]},true) + '</div>';
        const strip = document.querySelector('#chat-wait-watch');
        // A completed transcript can arrive before the running dot clears.
        const exec = {name:'exec', label:'Exec', summary:'exec', kind:'tool'};
        const stale = {liveActivity:{active:true,verb:'Working on',target:'exec',kind:'tool'}};
        const reply = {text:'All checks passed.', totalTurnTools:21};
        const stream = {...reply,isStreaming:true};
        const done = {...exec,state:'done'};
        const running = {...exec,state:'running'};
        const activity = {
          finished: deriveClientLiveActivity(reply,[exec],stale,true),
          completed: deriveClientLiveActivity(reply,[done],stale,true),
          between: deriveClientLiveActivity(stream,[done],stale,true),
          streaming: deriveClientLiveActivity(stream,[exec],stale,true),
          active: deriveClientLiveActivity(stream,[running],stale,true),
          parallel: deriveClientLiveActivity(stream,[{state:'running',kind:'read',file:'live.js'},done],stale,true)
        };
        document.body.insertAdjacentHTML('afterbegin', shell + '<span class="ide-dot unread"></span>');
        S.$ = id => document.getElementById(id);
        S.isSessionActivelyRunning = () => true;
        S.threadsCache = {};
        S.prefs = {selectedThreadId:'worker'};
        const bar = S.$('session-activity');
        const paint = row => {
          refreshSessionActivity({id:'a',...row});
          return bar.dataset.kind;
        };
        const off = {preflight:{state:'stalled'},unread:true,turnComplete:true,lastAssistantText:'Checks running'};
        const results = [
          paint({status:'working',runStartedAt:now-60000, statusLabel:'Running <bad>'}),
          bar.querySelector('.activity-clock').textContent,
          !bar.querySelector('bad'),
          paint({preflight:{state:'running',startedAt:now-60000}}),
          paint({preflight:{state:'unknown'}}),
          paint({turnComplete:true,lastAssistantText:'ok'}),
          paint({status:'waiting'}), paint({}), paint({bgTasks:[{state:'stalled'}]}),
          paint({cutOff:{}}), paint(off), activityBadge(off).includes('svg'), off.unread
        ];
        S.isRowHostOffline = () => true;
        results.push(paint(off),activityBadge(off));
        S.isRowHostOffline = () => false;
        refreshSessionActivity(null);
        results.push(bar.hidden);
        paint(off);
        const palettes = ['light','dark'].map(theme=>{
          document.documentElement.dataset.theme=theme;
          const yellow = getComputedStyle(strip.querySelector('.ww-prolonged')).backgroundColor;
          const queued = {waitWatch:{level:'waiting',minutes:21,count:4,browserQueued:true,sharedMonitor:true}};
          const triangle = bar.querySelector('svg');
          const distinct = getComputedStyle(triangle).color !== getComputedStyle(document.querySelector('.ide-dot.unread')).backgroundColor;
          return {results, distinct, activity,yellow, compact:waitWatchHtml(queued), detail:waitWatchHtml(queued,true),
            icons:strip.querySelectorAll('svg').length,repeat:!!strip.querySelector('.ww-loop path'),
            parent:strip.querySelector('[data-open-chat]')?.dataset.openChat, noInjection:!strip.querySelector('worker'),
            timer:deriveClientLiveActivity({createdAt:new Date().toISOString()},[],{id:'worker'},true).elapsedLabel};
        });
        return palettes;
      }.toString() + ')()',
      '})()'
    ];
    const res=await browser.cdp.send('Runtime.evaluate',{expression:expression.join('\n'),returnByValue:true},tab.sessionId);
    assert(!res.exceptionDetails,res.exceptionDetails?.exception?.description);
    for (const result of res.result.value) {
      const a = result.activity;
      assert.match(result.results[1], /^1m /);
      result.results[1] = 'timer';
      assert.deepEqual(result.results,['working','timer',true,'background','idle','completed','waiting','idle',
        'stalled','stalled','stalled',true,true,'idle','',true]);
      assert(result.distinct);
      assert.equal(a.finished,null);
      assert.equal(a.completed,null);
      assert.equal(a.between.target,'');
      assert.equal(a.streaming.target,'');
      assert.equal(a.streaming.stepCount,21);
      assert.equal(a.active.target,'exec');
      assert.equal(a.parallel.target,'live.js');
      assert.equal(result.yellow,'rgb(245, 227, 106)');
      assert.equal(result.icons,4);
      assert.match(result.compact,/Browser queue · Shared monitor/);
      assert.match(result.detail,/Waiting for a shared browser slot/);
      assert.match(result.detail,/Another session is watching/);
      assert.doesNotMatch(result.detail,/Possible loop/);
      assert(result.repeat && result.noInjection);
      assert.equal(result.parent,'worker');
      assert.match(result.timer,/^180m /);
    }
    await tab.close();
    console.log('PASS session activity, timer, offline, stalled triangle and unread dot in both themes');
    console.log('PASS clock, loop, parent link, yellow in light and dark, three-hour turn, completed and parallel tools');
  } finally { await browser.close(); }
}
main().catch(err=>{console.error(err);process.exitCode=1;});
