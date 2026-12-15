'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {eligible} = require('../js/orchestration-fleet.js');

test('creation requires an outcome host, an empty path and eligible account at dispatch', () => {
  const input = {cwd:'', review:true, accountRef:'a', outcome:{projectName:'contract-analysis'}};
  const state = {supported:true, outcomeVersion:1, accounts:[{ref:'a'}], reviewAvailable:true};
  assert.equal(eligible({state},input),true);
  for (const change of [{outcomeVersion:'1'}, {reviewAvailable:undefined}, {reviewEligible:['b']},
    {reviewEligible:null}, {load:{eligible:[]}}]) {
    assert.equal(eligible({state:{...state,...change}},input),false);
  }
  assert.equal(eligible({state,busy:true},input),false);
  assert.equal(eligible({state},{...input,cwd:'/theo'}),false);
  assert.equal(eligible({state:{...state,workspaces:['/theo'],reviewEligible:[]}},
    {...input,cwd:'/theo',outcome:{projectName:''}}),false);
});

// Run the real composer and controls with a local synchronous planner and fake server.
async function exercise() {
  const check = (value,message) => { if (!value) throw Error(message); };
  const flush = () => new Promise(resolve => setTimeout(resolve,20));
  const q = selector => document.querySelector(selector);
  const form = () => q('form').elements;
  const set = (name,value) => {
    const el = form()[name];
    el.value = value;
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const start = () => q('[type=submit]');
  const toggle = async open => { q('#theo-auto').open = open; await flush(); };
  const requests = [], queued = [];
  let planned, count = 0;
  window.TheoOutcome = {plan({prompt,origin,parallel,projectName,review,visual}) {
    const steps = parallel ? [
      {id:'interface',title:'Build interface',paths:['ui/']},
      {id:'logic',title:'Build logic',paths:['logic/']},
      {id:'integrate',title:'Integrate',dependsOn:['interface','logic']}
    ] : [{id:'build',title:prompt}];
    if (review) steps.push({id:'review',title:'Independent review'});
    if (visual) steps.push({id:'visual',title:'Visual check'});
    planned = {origin,parallel,projectName,steps,revision:++count,repairLimit:2};
    return planned;
  }};
  const state = {supported:true,outcomeVersion:1,workspaces:[],accounts:[{ref:'a'},{ref:'b'}],
    reviewAvailable:true,reviewEligible:['a'],reviewReason:'No isolated reviewer for this account',
    load:{eligible:['a','b'],slots:1,accountRef:'a',projects:[],baseline:'abc',version:1}};
  const ctx = {threadId:'original',deviceId:'local',cwd:'/theo',prompt:'Build a contract-analysis PWA'};
  TheoAutoFleet.bind({
    devices:()=>[{id:'local'}],locked:()=>false,connected:()=>true,openThread(){},context:()=>ctx,
    async request(id,input) {
      if (input.action === 'state') return structuredClone(state);
      requests.push(input);
      return {...state,job:{jobId:'started',status:'Running',terminal:false,tasks:[]}};
    },
    async queue(cmd) {
      queued.push(cmd);
      return {id:cmd.id,phase:'waiting',expires:Date.now()+1800000,terminal:false};
    }
  });
  await toggle(true);
  check(form().projectName.value === 'contract-analysis' && form().parallel.checked,'PWA proposal');
  check(q('[data-plan-steps]').textContent.includes('After 1, 2'),'step dependencies');
  check(start().textContent === 'Start project' && !start().disabled,'zero workspace creation');
  check(document.documentElement.scrollWidth <= innerWidth,'narrow layout');
  const planner = window.TheoOutcome;
  delete window.TheoOutcome;
  set('prompt','Build a notes app');
  check(start().disabled && q('[data-fleet-readiness]').textContent.includes('Plan unavailable'),'no silent fallback');
  window.TheoOutcome = planner;
  set('prompt','Build a tiny timer app');
  check(!form().parallel.checked,'simple app stays small');
  set('prompt','Build a contract-analysis PWA');
  set('projectName','a'.repeat(49));
  check(start().disabled,'slug length');
  set('projectName','../bad');
  check(start().disabled,'invalid name');
  set('projectName','private-example');
  form().parallel.click();
  set('prompt','Build a contract-analysis PWA with <img> examples');
  check(!q('[data-plan-steps] img') && planned.steps.length === 1,'scope replan and escape');
  form().review.click();
  set('accountRef','b');
  check(start().disabled && form().review.checked && q('[data-fleet-readiness]').textContent.includes('No isolated reviewer'),'blocked review retained');
  set('accountRef','a');
  await toggle(false);
  await toggle(true);
  check(form().projectName.value === 'private-example' && !form().parallel.checked && form().review.checked,'draft restored');
  check(!requests.length && !queued.length,'preview never dispatches');
  form().visual.click();
  check(planned.steps.some(step=>step.id==='visual'),'visual check included');
  form().parallel.click();
  const revision = planned.revision;
  state.reviewEligible = [];
  start().click();
  await flush();
  check(!requests.length && !queued.length,'lost reviewer blocked');
  state.reviewEligible = ['a'];
  state.outcomeVersion = 0;
  start().click();
  await flush();
  check(!requests.length && !queued.length,'stale capability blocked');
  state.outcomeVersion = 1;
  start().click();
  start().click();
  await flush();
  const first = requests[0];
  check(requests.length === 1 && !queued.length && first.cwd === '' && !first.baseline,'direct creation once');
  check(first.outcome.revision === revision && first.outcome.origin === 'original' &&
    first.outcome.projectName === 'private-example' && first.outcome.parallel && first.review && first.visual,'accepted plan');
  await toggle(false);
  ctx.threadId = 'other';
  ctx.prompt = 'Fix spelling in ISABI';
  state.workspaces = ['/theo','/isabi'];
  await toggle(true);
  check(planned.projectName === '' && !planned.parallel && planned.steps.length === 1,'focused existing edit');
  set('prompt','Compare ISABI and THEO');
  check(start().disabled,'ambiguous target');
  set('cwd','@new');
  set('projectName','another');
  check(planned.projectName === 'another' && !planned.parallel,'explicit creation');
  set('cwd','/isabi');
  set('prompt','Fix spelling in ISABI');
  start().click();
  await flush();
  check(requests[1]?.cwd === '/isabi' && requests[1].outcome.projectName === '' &&
    requests[1].outcome.origin === 'other','existing direct');
  await toggle(false);
  ctx.threadId = 'queue';
  state.load.projects = [{path:'/isabi',id:'isabi'}];
  await toggle(true);
  start().click();
  await flush();
  check(queued.length === 1 && queued[0].task.cwd === '/isabi' && !queued[0].task.outcome,'simple queue preserved');
  await toggle(false);
  ctx.threadId = 'legacy';
  delete state.outcomeVersion;
  state.load.projects = [];
  await toggle(true);
  check(!q('option[value="@new"]') && q('.theo-auto-fleet__plan').hidden,'legacy workspace only');
  start().click();
  await flush();
  check(requests[2]?.cwd === '/isabi' && !('outcome' in requests[2]),'legacy direct unchanged');
  await toggle(false);
}

const chrome = process.env.THEO_PANEL_CHROME;
test('inline outcome plan, draft, review and dispatch in offline Chrome', {
  skip:chrome ? false : 'Set THEO_PANEL_CHROME to a local Chrome executable'
}, () => {
  const root = fs.realpathSync(os.tmpdir());
  const profile = fs.realpathSync(fs.mkdtempSync(path.join(root,'theo-outcome-')));
  assert.equal(path.dirname(profile),root);
  try {
    const file = path.join(profile,'outcome.html');
    const asset = name => pathToFileURL(path.resolve(__dirname,'..',name)).href;
    fs.writeFileSync(file,`<!doctype html><meta charset="utf-8">
      <link rel="stylesheet" href="${asset('css/orchestration-controls.css')}">
      <link rel="stylesheet" href="${asset('css/orchestration-fleet.css')}">
      <details id="theo-auto"><summary>Orchestrate</summary>
        <label>Server<select id="auto-host"></select></label>
        <span id="auto-route"></span><button id="auto-retry">Retry</button>
        <div id="auto-controls"></div>
      </details><pre id="result">Pending</pre>
      <script src="${asset('js/orchestration-panel.js')}"></script>
      <script src="${asset('js/orchestration-controls.js')}"></script>
      <script src="${asset('js/orchestration-fleet.js')}"></script>
      <script>(${exercise.toString()})().then(()=>result.textContent='PASS',e=>result.textContent=e.stack)</script>`);
    const run = spawnSync(chrome,['--headless','--disable-gpu','--disable-background-networking',
      '--disable-sync','--disable-component-update','--no-first-run','--no-default-browser-check',
      '--host-resolver-rules=MAP * ~NOTFOUND','--proxy-server=127.0.0.1:0','--window-size=390,844',
      '--user-data-dir='+profile,'--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],
    {encoding:'utf8',timeout:25000,windowsHide:true});
    assert.ifError(run.error);
    assert.equal(run.status,0,run.stderr);
    assert.equal(run.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1],'PASS');
  } finally {
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
});
