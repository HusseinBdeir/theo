'use strict';

// Exercise the production dialog and transport adapter against isolated mock hosts (legacy v1 + canonical v2 + keyboard & narrow/desktop checks).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openGateBrowserSession, openIsolatedPageTarget } = require('../scripts/_gate_browser.cjs');
const rootDir = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(rootDir, file), 'utf8');

function extractGuideAssets() {
  const html = read('index.html').match(/<dialog id="model-guide"[\s\S]*?<\/dialog>/)[0];
  const models = read('js/models.js');
  const source = models.slice(models.indexOf('const guideTasks ='), models.indexOf('// What a provider name means'));
  const css = read('css/theo.css');
  return { html, source, css };
}

test('Model performance is host-bound, private and responsive (legacy v1 Hub compatibility)', async () => {
  const browser = await openGateBrowserSession({rootDir,label:'model-performance-v1'});
  try {
    const page = await openIsolatedPageTarget(browser.cdp);
    const send = (key,params) => browser.cdp.send(key,params,page.sessionId);
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    }
    const { html, source, css } = extractGuideAssets();
    const harness = `
      const $ = id=>document.getElementById(id);
      document.head.innerHTML='<meta name="viewport" content="width=device-width, initial-scale=1">';
      const style=document.createElement('style');
      style.textContent=${JSON.stringify(css)};
      document.head.appendChild(style);
      document.body.innerHTML=${JSON.stringify(html)};
      const calls=[];
      const poor='<img src=x onerror=alert(1)>';
      const desk={id:'desk', name:'Desktop',online:true};
      const settings={collection:true,ranking:false,excludedProjects:[]};
      const row={firstCheck:false,id:'session-hash',current:true,project:'theo',task:'code',complexity:'medium',model:'gpt-example',effort:'high',at:Date.now()};
      const payload={ok:true,projects:['theo',poor],settings,coverage:{provider:{found:5,imported:4,verified:1,usageOnly:3,excluded:1}},
        previews:[{project:'theo',task:'code',complexity:'unknown',personalWeight:.02,discount:.2,source:'firstCheck',
          scores:[{model:'gpt-example',effort:'high',roots:3,blended:50.3,benchmark:50,personal:65},
            {model:poor,effort:'high',roots:7,blended:49,benchmark:50,personal:0}]}],
        receipt:{reason:poor,project:'theo',task:'code',winner:'gpt-example',gap:1,personalWeight:0.2},
        rows:[row],summaries:[{...row,score:83,total:12,verified:9,roots:6,personalWeight:.2,trend:3,signals:{accepted:{n:9,score:80}},missing:['review']}]};
      function reply(q) {
        calls.push(q);
        if(q.op==='feedback') row.feedback = q.feedback==='undo' ? null : q.feedback;
        if(q.op==='settings') Object.assign(settings,q);
        if(q.op==='exclude') settings.excludedProjects = q.excluded ? [q.project] : [];
        return payload;
      }
      const S={ $,prefs:{selectedThreadId:'active'},appState:{rows:[{id:'active',deviceId:'desk'}]},
        esc:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
        connMode:'local',localBridgeBase:'https://test.invalid',localWsDevice:desk,
        getUnifiedFleetDevices:()=>[desk,{id:'other',name:'Other',online:true}],
        authFetchLocal:async (url,opts)=>{
          if(!url.endsWith('/api/model-evaluation')||opts.method!=='POST') throw Error('wrong endpoint');
          return new Response(JSON.stringify(reply(JSON.parse(opts.body))));
        }};
      function setPickerHtml(el,html){el.innerHTML=html}
      (()=>{${source}})();
      $('model-guide').showModal();
      const click=id=>$(id).click();
      const pick=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new Event('change'))};
      const act=q=>document.querySelector(q).click();
      click('guide-performance');
    `;
    await evaluate(harness);
    assert.equal(await evaluate("calls[0].sessionId"), 'active');
    assert.equal(await evaluate("calls[0].reportVersion"), 2);
    assert.equal(await evaluate("calls[0].days"), 30);
    assert.equal(await evaluate("$('eval-content').hidden"),false);
    assert.equal(await evaluate(`$('eval-days-bar').hidden && ['model','provider','complexity','effort'].every(
      field => $('eval-'+field).closest('label').hidden) &&
      !$('eval-report').querySelector('[data-label-act],option[value="interruption"]')`),true);
    assert.equal(await evaluate("document.querySelectorAll('img').length"),0);
    assert.equal(await evaluate("$('eval-report').textContent.includes('Early recommendations')"),false);
    const report = () => evaluate("$('eval-report').textContent");
    assert.doesNotMatch(await report(), /deployed|Deployment confirmed|Post-release speed check|Passed on first review/);
    await evaluate(`Object.assign(payload.coverage.provider,{delivered:2,slower:1,usageOnly:2});
      Object.assign(row,{delivered:true,review:true,firstPass:false})`);
    await evaluate("act('[data-control=ranking]')");
    assert.match(await report(), /2 deployed \(1 with slowdowns\)/);
    assert.match(await report(), /1 with verified quality evidence/);
    assert.match(await report(), /Deployment confirmed.*do not count as acceptance/);
    assert.match(await report(), /Independent review .* Passed/);
    assert.match(await report(), /Passed on first review .* No/);
    assert.doesNotMatch(await report(), /Post-release speed check/);
    await evaluate("row.speedPassed=false;row.review=false;click('guide-refresh')");
    assert.match(await report(), /Post-release speed check .* Slowdown detected/);
    assert.match(await report(), /Independent review .* Changes requested/);
    await evaluate("row.speedPassed=true;click('guide-refresh')");
    assert.match(await report(), /Post-release speed check .* Passed/);
    assert.match(await evaluate("$('eval-report').textContent"),/98% benchmarks .* 2% session results/);
    assert.equal(await evaluate("document.querySelectorAll('img').length"),0);
    for (const width of [320,390,1080,1440]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:720,deviceScaleFactor:1,mobile:width<600});
      assert.equal(await evaluate(`document.querySelectorAll('details').forEach(d=>d.open=true);
        $('guide-private').scrollWidth <= $('guide-private').clientWidth+1`),true,'overflow at '+width);
    }
    await evaluate(`act('[data-control=ranking]')`);
    await evaluate(`pick('eval-project','theo')`);
    await evaluate(`pick('eval-task','code')`);
    assert.deepEqual(await evaluate(`[calls.at(-1).project,calls.at(-1).task]`),['theo','code']);
    await evaluate(`act('[data-feedback=accepted]')`);
    assert.deepEqual(await evaluate(`[calls.at(-2).feedback, calls.at(-2).task, calls.at(-2).complexity]`), ['accepted', 'code', 'medium']);
    await evaluate(`act('[data-feedback=undo]')`);
    assert.equal(await evaluate(`calls.at(-2).feedback`),'undo');
    await evaluate(`act('[data-control=ranking]')`);
    assert.equal(await evaluate(`settings.ranking`),true);
    await evaluate(`window.confirm=()=>false;act('[data-control=erase]')`);
    assert.equal(await evaluate(`calls.some(c=>c.op==='erase')`),false);
    await evaluate(`S.prefs.selectedDeviceFilter='other';act('[data-control=collection]')`);
    assert.equal(await evaluate(`settings.collection && $('eval-content').hidden`),true);
    await evaluate(`S.prefs.selectedDeviceFilter='desk';S.connMode='edge';S.edgeWs={readyState:1};S.edgeWsAuthed=true;
      S.sendWsRpc=async (_,m)=>({result:m.targetDeviceId==='desk'&&m.cmd.type==='model_evaluation'?reply(m.cmd):null});click('guide-refresh')`);
    assert.equal(await evaluate(`!$('eval-content').hidden && calls.every(c=>c.targetDeviceId==='desk')`),true);
    await evaluate(`payload.summaries=[];payload.rows=[];click('guide-refresh')`);
    assert.equal(await evaluate(`$('eval-report').textContent.includes('No comparable')`),true);
    assert.equal(await evaluate(`$('model-guide').close();new Promise(resolve=>setTimeout(()=>resolve(!$('eval-report').textContent),100))`),true);
    await page.close();
  } finally { await browser.close(); }
});

test('Model performance v2 canonical lifecycle, anti-zero safeguards, searchable history, label ops and keyboard bridge', async () => {
  const browser = await openGateBrowserSession({rootDir,label:'model-performance-v2'});
  try {
    const page = await openIsolatedPageTarget(browser.cdp);
    const send = (key,params) => browser.cdp.send(key,params,page.sessionId);
    async function evaluate(expression) {
      const result = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    }
    const { html, source, css } = extractGuideAssets();
    const harness = `
      const $ = id => document.getElementById(id);
      document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1">';
      const style = document.createElement('style');
      style.textContent = ${JSON.stringify(css)};
      document.head.appendChild(style);
      document.body.innerHTML = '<button type="button" id="open-guide-trigger" data-model-guide>Model guide</button>' + ${JSON.stringify(html)};
      const nowMs = Date.now();
      const nowSec = nowMs / 1000;
      const desk = { id: 'desk-v2', name: 'Desk V2', online: true };
      const calls = [];
      const settings = { collection: true, ranking: false, excludedProjects: [] };

      const liveGuide = {
        version: 1,
        at: nowSec - 10,
        missing: [],
        gaps: [],
        checked: { google: nowSec - 40, rates: nowSec - 40, tests: nowSec - 40 },
        models: {
          'gpt-6-luna': { provider: 'codex', rates: [0.1, 0.5] },
          'gemini-helium': { provider: 'gemini', rates: [1.5, 7.5] },
          'claude-opus-5-6': { provider: 'claude', rates: [5, 25] }
        },
        tasks: {
          quick: [['gpt-6-luna', 'xhigh', 2, 0, true], ['gemini-helium', 'xhigh', 1, 0, true]],
          code: [['claude-opus-5-6', 'xhigh', 2, 1, true], ['gpt-6-luna', 'xhigh', 1, 0, false]],
          systems: [['claude-opus-5-6', 'xhigh', 2, 1, true]],
          ui: [['claude-opus-5-6', 'xhigh', 2, 1, true], ['gemini-helium', 'xhigh', 1, 0, true]],
          visual: [['claude-opus-5-6', 'xhigh', 2, 1, true], ['gemini-helium', 'xhigh', 1, 0, true]],
          reason: [['claude-opus-5-6', 'xhigh', 2, 1, true]],
          review: [['claude-opus-5-6', 'xhigh', 2, 1, true]]
        },
        restrictions: {
          'llm-training': { 'gpt-6-luna': 'allowed', 'gemini-helium': 'allowed', 'claude-opus-5-6': 'excluded' },
          'llm-pretraining': { 'gpt-6-luna': 'allowed', 'gemini-helium': 'allowed', 'claude-opus-5-6': 'excluded' },
          'specialized-kernels': { 'gpt-6-luna': 'allowed', 'gemini-helium': 'allowed', 'claude-opus-5-6': 'excluded' }
        },
        decisionVersion: 2,
        decisions: Object.fromEntries(['code', 'systems', 'ui', 'visual', 'quick', 'reason', 'review'].map(k => [k, {
          schemaVersion: 2, policyVersion: 1, task: k, decisionAtMs: nowMs - 2000,
          workload: 'none', workloads: [], hostId: 'desk-v2', catalogRevision: 'cat-1', evidenceRevision: 'ev-1',
          status: 'ok',
          best: k === 'quick'
            ? { model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh', confidence: 'role-only', evidence: [] }
            : { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: [] },
          bestAvailable: k === 'quick'
            ? { model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh', confidence: 'role-only', evidence: [] }
            : { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: [] },
          reasonCodes: [], excluded: [],
          ...(k === 'quick' ? {
            explanation: {
              v: 1,
              order: ['fit', 'project', 'price4to1', 'net', 'family', 'version', 'id'],
              fresh: { host: 'current', catalog: 'current', rates: 'unknown' },
              change: null,
              peers: [{
                model: 'gemini-helium',
                decisive: 'fit',
                basis: ['family_rule', 'provider_speed'],
                shared: [],
                project: 'not_requested',
                confidence: 'limited',
                missing: ['quick_time', 'corrections', 'subscription_use']
              }]
            }
          } : {})
        }])),
        scores: []
      };

      Object.assign(liveGuide.decisions.review, {status: 'unverified', best: null, bestAvailable: null});
      const rows = [
        {
          id: 'row-luna-1', project: 'project-111122223333', model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh',
          task: 'unknown', complexity: 'unknown', at: nowMs - 3600000,
          suggestedTask: 'quick', suggestedComplexity: 'low', suggestionConfidence: 'medium',
          timing: { firstMs: 1400, activeMs: 18000, completionMs: 38000 },
          ops: { retries: 1, interruptions: 1 },
          corrections: 0, repairs: 0, subscription: 2, subscriptionUnit: 'requests',
          review: true, firstPass: true
        },
        {
          id: 'row-luna-excl', project: 'project-111122223333', model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh',
          task: 'quick', complexity: 'low', at: nowMs - 7200000,
          excluded: true, reason: 'quota', feedback: 'exclude'
        },
        {
          id: 'row-luna-selected', project: 'project-111122223333', model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh',
          task: 'code', taskSource: 'test-run', complexity: 'unknown', at: nowMs - 1810000
        },
        {
          id: 'row-luna-testrun', project: 'project-111122223333', model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh',
          task: 'code', taskSource: 'test-run',
          complexity: 'unknown', at: nowMs - 1800000,
          firstCheck: true
        }
      ];

      let activeScenario = 'baseline';
      let activeTrends = null;
      let activeExtraTotals = null;
      function buildModelsForScenario() {
        if (activeScenario === 'baseline') {
          // Matches baseline.json synthetic expectedCards: [1, 1, 1] across current, try, history
          return [
            {
              model: 'gpt-6-luna', group: 'current', available: true, lastAt: nowMs - 3600000,
              providers: ['codex'], efforts: ['xhigh'], total: 2, verified: 1, roots: 1,
              accepted: 1, acceptedN: 1, firstPass: 1, firstPassN: 1, defects: null, defectsN: 0,
              corrections: 0, correctionsN: 1, medianMs: 38000, msN: 1, msMethod: 'completed-turn-duration-v1', tokenMethod: 'thread-total-v1',
              activity: {medianMs: 20000, msN: 2, msMethod: 'completed-turn-duration-v1'},
              firstMs: 1400, firstMsN: 2, activeMs: 18000, activeMsN: 2,
              retries: 1, retriesN: 2, repairs: null, repairsN: 0,
              tokens: 14200, tokensN: 1, subscription: 2, subscriptionN: 1, subscriptionUnit: 'requests',
              details: [{
                project: 'project-111122223333', task: 'quick', complexity: 'low', provider: 'codex',
                model: 'gpt-6-luna', effort: 'xhigh', total: 2, verified: 1, roots: 1,
                accepted: 1, firstPass: 1, defects: 0, trend: null, missing: ['regression'],
                signals: { firstPass: { n: 1, score: 100 }, regression: { n: 0, score: null } }
              }]
            },
            // Duplicate model entry to prove client-side canonical deduplication
            {
              model: 'gpt-6-luna', group: 'current', available: true, lastAt: nowMs - 9000000,
              providers: ['codex'], efforts: ['high'], total: 1, verified: 0, roots: 0
            },
            {
              model: 'gemini-helium', group: 'try', available: true, lastAt: null,
              providers: ['antigravity'], efforts: ['xhigh'], total: 0, verified: 0, roots: 0,
              accepted: null, firstPass: null, firstPassN: 0, defects: null, defectsN: 0,
              corrections: null, correctionsN: 0, medianMs: null, msN: 0,
              tokens: null, tokensN: 0, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
            },
            {
              model: 'gpt-5.6-luna', group: 'history', available: false, lastAt: nowMs - 86400000 * 12,
              providers: ['codex'], efforts: ['high'], total: 1, verified: 0, roots: 0,
              accepted: null, firstPass: null, firstPassN: 0, defects: null, defectsN: 0,
              corrections: null, correctionsN: 0, medianMs: null, msN: 0,
              tokens: 8500, tokensN: 1, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
            }
          ];
        }
        // Rich multi-state matrix: active empty evidence, temporarily unavailable quota route, contradictory fast-failure model, stale unknown picker, and 2 searchable history models
        return [
          {
            model: 'gemini-4-carbon', group: 'current', offered: true, available: null, lastAt: nowMs - 1800000,
            providers: ['antigravity'], efforts: ['high'], total: 707, verified: 0, roots: 0,
            accepted: null, firstPass: null, firstPassN: 0, defects: null, defectsN: 0,
            corrections: null, correctionsN: 0, medianMs: null, msN: 0,
            tokens: 14200000, tokensN: 706, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
          },
          {
            model: 'claude-opus-5-6', group: 'current', available: false, reason: 'quota', lastAt: nowMs - 5400000,
            providers: ['claude'], efforts: ['xhigh'], total: 18, verified: 15, roots: 15,
            accepted: 7, acceptedN: 15, firstPass: 5, firstPassN: 15, defects: 3, defectsN: 15,
            corrections: 8, correctionsN: 15, medianMs: 19000, msN: 15,
            tokens: 420000, tokensN: 18, subscription: null, subscriptionN: 0, subscriptionUnit: null,
            details: [{
              project: 'project-111122223333', task: 'code', complexity: 'high', provider: 'claude',
              model: 'claude-opus-5-6', effort: 'xhigh', total: 18, verified: 15, roots: 15,
              accepted: 7, firstPass: 5, defects: 3, trend: -6, missing: [],
              signals: { firstPass: { n: 15, score: 33 }, regression: { n: 15, score: 80 } }
            }]
          },
          {
            model: 'gemini-4-neon', group: 'unknown', available: null, lastAt: nowMs - 12000000,
            providers: ['antigravity'], efforts: ['xhigh'], total: 4, verified: 2, roots: 2,
            accepted: 2, firstPass: 2, firstPassN: 2, defects: null, defectsN: 0,
            corrections: 0, correctionsN: 2, medianMs: 55000, msN: 4,
            tokens: 90000, tokensN: 4, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
          },
          {
            model: 'gemini-helium', group: 'try', available: true, lastAt: null,
            providers: ['antigravity'], efforts: ['xhigh'], total: 0, verified: 0, roots: 0,
            accepted: null, firstPass: null, firstPassN: 0, defects: null, defectsN: 0,
            corrections: null, correctionsN: 0, medianMs: null, msN: 0,
            tokens: null, tokensN: 0, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
          },
          {
            model: 'gpt-5.6-luna', group: 'history', available: false, lastAt: nowMs - 86400000 * 14,
            providers: ['codex'], efforts: ['high'], total: 3, verified: 1, roots: 1,
            accepted: 1, firstPass: 1, firstPassN: 1, defects: null, defectsN: 0,
            corrections: null, correctionsN: 0, medianMs: 41000, msN: 2,
            tokens: 21000, tokensN: 3, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
          },
          {
            model: 'claude-opus-5-4', group: 'history', available: false, lastAt: nowMs - 86400000 * 25,
            providers: ['claude'], efforts: ['high'], total: 5, verified: 2, roots: 2,
            accepted: 2, firstPass: 2, firstPassN: 2, defects: null, defectsN: 0,
            corrections: null, correctionsN: 0, medianMs: 64000, msN: 4,
            tokens: 110000, tokensN: 5, subscription: null, subscriptionN: 0, subscriptionUnit: null, details: []
          }
        ];
      }

      function replyEval(q) {
        calls.push(q);
        const applyOwnerLabels = r => {
          if ('task' in q) {
            r.task = q.task;
            r.taskSource = q.task === 'unknown' ? null : 'owner';
            r.taskInferred = false;
          }
          if ('complexity' in q) {
            r.complexity = q.complexity;
            r.complexitySource = q.complexity === 'unknown' ? null : 'owner';
            r.complexityInferred = false;
          }
        };
        if (q.op === 'label') {
          const r = rows.find(x => x.id === q.id);
          if (r) applyOwnerLabels(r);
        }
        if (q.op === 'feedback') {
          const r = rows.find(x => x.id === q.id);
          if (r) {
            if (q.feedback === 'undo') { r.feedback = null; r.excluded = false; r.reason = null; }
            else {
              r.feedback = q.feedback;
              r.excluded = q.feedback === 'exclude';
              if ('reason' in q) r.reason = q.reason || null;
              applyOwnerLabels(r);
            }
          }
        }
        const days = [7, 30, 90].includes(q.days) ? q.days : 30;
        const models = buildModelsForScenario();
        const filteredRows = rows.filter(r => (!q.model || r.model === q.model) && (!q.task || r.task === q.task || r.suggestedTask === q.task));
        return {
          ok: true,
          settings,
          projects: ['project-111122223333'],
          coverage: {
            antigravity: { found: 1593, imported: 707, verified: 0, usageOnly: 707, excluded: 886, reasons: { missingEffort: 886 } },
            claude: { found: 775, imported: 407, verified: 0, usageOnly: 407, excluded: 368 },
            codex: { found: 486, imported: 459, verified: 1, usageOnly: 458, excluded: 27 }
          },
          summaries: [],
          previews: [],
          rows: filteredRows,
          more: false,
          receipt: null,
          performance: {
            version: 2,
            days,
            totals: { total: 1573, verified: 1, ...(activeExtraTotals || {}) },
            ...(activeTrends ? { trends: activeTrends } : {}),
            models,
            options: {
              providers: ['antigravity', 'claude', 'codex'],
              efforts: ['low', 'medium', 'high', 'xhigh', 'fixed'],
              models: models.map(m => m.model)
            },
            projectLabels: { 'project-111122223333': 'THEO PWA' }
          }
        };
      }

      const S = {
        $,
        isHeadlessBrowser: true,
        prefs: { selectedThreadId: '__new__' },
        appState: { device: desk, rows: [] },
        esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
        connMode: 'local',
        localBridgeBase: 'https://test.invalid',
        localWsDevice: desk,
        getUnifiedFleetDevices: () => [desk],
        authFetchLocal: async (url, opts) => {
          if (url.includes('/api/model-guide')) {
            return new Response(JSON.stringify({ ok: true, guide: liveGuide }));
          }
          if (url.endsWith('/api/model-evaluation') && opts?.method === 'POST') {
            return new Response(JSON.stringify(replyEval(JSON.parse(opts.body))));
          }
          throw Error('unexpected url: ' + url);
        }
      };
      function setPickerHtml(el, h) { el.innerHTML = h; }
      (() => { ${source} })();
      window.__v2Test = {
        S, calls, rows,
        setScenario: s => { activeScenario = s; },
        setTrends: t => { activeTrends = t; },
        setExtraTotals: t => { activeExtraTotals = t; }
      };
    `;
    await evaluate(harness);

    // 1. Open guide via trigger, verify Quick recommendation prose & keyboard jump to Model performance
    await evaluate(`document.getElementById('open-guide-trigger').click()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    await evaluate(`const t = document.getElementById('guide-task'); t.value = 'review'; t.dispatchEvent(new Event('change'));`);
    assert.match(await evaluate(`document.getElementById('guide-result').textContent`), /No confirmed match/);
    assert.equal(await evaluate(`document.getElementById('guide-peer').disabled && !document.querySelector('[data-guide-evidence]')`), true);
    await evaluate(`t.value = 'quick'; t.dispatchEvent(new Event('change'));`);
    const quickText = await evaluate(`document.getElementById('guide-result').textContent`);
    assert.match(quickText, /Recommended · Available now on [^\n]+GPT-6 LunaExtra high effort/);
    assert.match(quickText, /Why Luna over Gemini Helium\?/);
    assert.match(quickText, /Price breaks ties within a fit level\. It did not decide this comparison\./);

    // Focus the keyboard bridge button and press Enter via CDP key events
    await evaluate(`document.querySelector('[data-guide-evidence="gpt-6-luna"]').focus()`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await evaluate(`new Promise(r => setTimeout(r, 50))`);

    assert.equal(await evaluate(`document.getElementById('guide-private').hidden`), false);
    assert.equal(await evaluate(`document.getElementById('guide-performance').getAttribute('aria-pressed')`), 'true');
    assert.equal(await evaluate(`document.getElementById('eval-task').value`), 'quick');
    assert.equal(await evaluate(`document.querySelector('[data-model-card="gpt-6-luna"]').open`), true);
    assert.equal(await evaluate(`document.activeElement === document.querySelector('[data-model-card="gpt-6-luna"] > summary')`), true);

    // 2. Verify baseline.json synthetic expectedCards === [1, 1, 1] (no duplicate cards for gpt-6-luna)
    const cardCounts = await evaluate(`[
      document.querySelectorAll('[data-eval-group="current"] [data-model-card]').length,
      document.querySelectorAll('[data-eval-group="try"] [data-model-card]').length,
      document.querySelectorAll('[data-eval-group="history"] [data-model-card]').length
    ]`);
    assert.deepEqual(cardCounts, [1, 1, 1]);

    // Verify friendly project label resolved without leaking raw path, plus additive model metrics
    const lunaCardText = await evaluate(`document.querySelector('[data-model-card="gpt-6-luna"]').textContent`);
    assert.match(lunaCardText, /THEO PWA/);
    assert.match(lunaCardText, /First pass 1\/1 \(100%\)/);
    assert.match(lunaCardText, /Accepted 1\/1/);
    assert.match(lunaCardText, /Accepted median 38 s \(1\)/);
    assert.match(lunaCardText, /completed turn duration · thread total/);
    assert.match(lunaCardText, /All activity includes/);
    assert.match(lunaCardText, /First response \(all sessions\)1\.4 s \(2\)/);
    assert.match(lunaCardText, /Active work \(all sessions\)18 s \(2\)/);
    assert.match(lunaCardText, /2 requests \(1\)/);

    // Verify try card states missing evidence with zero fabricated 0% or 0s
    const tryCardText = await evaluate(`document.querySelector('[data-model-card="gemini-helium"]').textContent`);
    assert.match(tryCardText, /Available to try/);
    assert.match(tryCardText, /at least 15 independent assignments per model/);
    assert.doesNotMatch(tryCardText, /\b0%|\b0 s\b/);

    // 3. Keyboard drill into supporting sessions -> verify suggestions are NOT auto-selected & op:'label' works without rating
    await evaluate(`document.querySelector('[data-control="inspect-model"][data-model="gpt-6-luna"]').focus()`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    assert.equal(await evaluate(`document.activeElement?.id`), 'eval-sessions');
    assert.equal(await evaluate(`window.__v2Test.calls.at(-1).model`), 'gpt-6-luna');

    // Suggested labels must NOT auto-select in the <select> fields
    const preLabelState = await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-1"]');
      row.open = true;
      return {
        taskVal: row.querySelector('[data-field="task"]').value,
        compVal: row.querySelector('[data-field="complexity"]').value,
        sugText: row.querySelector('[data-row-suggestion]')?.textContent || '',
        telemetry: row.textContent
      };
    })()`);
    assert.equal(preLabelState.taskVal, '');
    assert.equal(preLabelState.compVal, '');
    assert.match(preLabelState.sugText, /Suggested label \(unverified · Medium confidence\): Task: Quick tasks · Difficulty: Low/);
    assert.match(preLabelState.telemetry, /First response 1\.4 s · Active work 18 s · Completed 38 s/);
    assert.match(preLabelState.telemetry, /1 retry · 1 interruption/);
    assert.match(preLabelState.telemetry, /2 requests/);

    // Confirm suggestion sends op:'label' without requiring a rating
    await evaluate(`document.querySelector('[data-row="row-luna-1"] [data-label-act="confirm-suggestion"]').click()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const confirmCall = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.equal(confirmCall.op, 'label');
    assert.equal(confirmCall.task, 'quick');
    assert.equal(confirmCall.complexity, 'low');
    assert.equal(await evaluate(`Boolean(document.querySelector('[data-row="row-luna-1"] [data-row-suggestion]'))`), false);

    // Clearing labels back to Unclassified/Unknown sends 'unknown' on Save labels
    await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-1"]');
      row.open = true;
      row.querySelector('[data-field="task"]').value = '';
      row.querySelector('[data-field="complexity"]').value = '';
      row.querySelector('[data-label-act="save"]').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const clearCall = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.equal(clearCall.op, 'label');
    assert.equal(clearCall.task, 'unknown');
    assert.equal(clearCall.complexity, 'unknown');

    // Excluded session shows exclusion reason and supports undo
    const exclText = await evaluate(`document.querySelector('[data-row="row-luna-excl"]').textContent`);
    assert.match(exclText, /Excluded from scoring · Quota/);
    assert.match(exclText, /Exclude \(Quota\)/);

    // One-tap rating + undo rating preserves open row and saved labels; combined label clear + rating sends 'unknown'
    await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-1"]');
      row.open = true;
      row.querySelector('[data-field="task"]').value = 'quick';
      row.querySelector('[data-field="complexity"]').value = 'low';
      row.querySelector('[data-field="reason"]').value = 'quality';
      row.querySelector('[data-feedback="fixes"]').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const rateCall = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.deepEqual([rateCall.op, rateCall.feedback, rateCall.task, rateCall.complexity, rateCall.reason],
      ['feedback', 'fixes', 'quick', 'low', 'quality']);
    assert.equal(await evaluate(`document.querySelector('[data-row="row-luna-1"]').open`), true);

    await evaluate(`document.querySelector('[data-row="row-luna-1"] [data-feedback="undo"]').click()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const undoCall = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.deepEqual([undoCall.op, undoCall.feedback], ['feedback', 'undo']);

    // The preceding drill-down filtered to quick tasks. Include coding before rating its inferred label.
    await evaluate(`(() => {
      const filter = document.getElementById('eval-task');
      filter.value = '';
      filter.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 60))`);
    // A test-run inferred task is NEVER preselected or silently promoted on rating;
    // untouched inferred Task + owner selects difficulty + rates sends ONLY changed complexity (no task);
    // subsequent rating sends NO unchanged labels; intentional clearing sends 'unknown';
    // explicit confirm via op:'label' promotes taskSource to 'owner'.
    const inferredInitial = await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-testrun"]');
      row.open = true;
      return {
        summary: row.querySelector('summary')?.textContent || '',
        inferredBox: row.querySelector('[data-row-inferred]')?.textContent || '',
        taskVal: row.querySelector('[data-field="task"]').value,
        compVal: row.querySelector('[data-field="complexity"]').value
      };
    })()`);
    assert.match(inferredInitial.summary, /Coding \(inferred from a test run\)/);
    assert.match(inferredInitial.inferredBox, /Inferred label \(inferred from a test run .* not counted until confirmed\): Task: Coding/);
    assert.equal(inferredInitial.taskVal, '');
    assert.equal(inferredInitial.compVal, '');

    // Owner picks Difficulty='medium' without touching Task and clicks Accepted -> actual POST body must omit 'task'
    await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-testrun"]');
      row.open = true;
      row.querySelector('[data-field="complexity"]').value = 'medium';
      row.querySelector('[data-feedback="accepted"]').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const rateInferredCheck = await evaluate(`(() => {
      const req = window.__v2Test.calls.at(-2);
      const stored = window.__v2Test.rows.find(r => r.id === 'row-luna-testrun');
      const domRow = document.querySelector('[data-row="row-luna-testrun"]');
      return {
        req,
        hasTaskInReq: Object.prototype.hasOwnProperty.call(req, 'task'),
        storedTaskSource: stored.taskSource,
        storedCompSource: stored.complexitySource,
        domTaskVal: domRow.querySelector('[data-field="task"]').value,
        domCompVal: domRow.querySelector('[data-field="complexity"]').value,
        stillShowsInferred: Boolean(domRow.querySelector('[data-row-inferred]'))
      };
    })()`);
    assert.equal(rateInferredCheck.req.op, 'feedback');
    assert.equal(rateInferredCheck.req.id, 'row-luna-testrun');
    assert.equal(rateInferredCheck.req.feedback, 'accepted');
    assert.equal(rateInferredCheck.req.complexity, 'medium');
    assert.equal(rateInferredCheck.hasTaskInReq, false);
    assert.equal(rateInferredCheck.storedTaskSource, 'test-run');
    assert.equal(rateInferredCheck.storedCompSource, 'owner');
    assert.equal(rateInferredCheck.domTaskVal, '');
    assert.equal(rateInferredCheck.domCompVal, 'medium');
    assert.equal(rateInferredCheck.stillShowsInferred, true);

    // Changing rating without touching labels sends NO unchanged task or complexity
    await evaluate(`document.querySelector('[data-row="row-luna-testrun"] [data-feedback="fixes"]').click()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const unchangedLabelsRateReq = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.equal(unchangedLabelsRateReq.op, 'feedback');
    assert.equal(unchangedLabelsRateReq.feedback, 'fixes');
    assert.equal('task' in unchangedLabelsRateReq, false);
    assert.equal('complexity' in unchangedLabelsRateReq, false);

    // Intentionally clearing trusted difficulty back to Unknown ('') while rating sends complexity:'unknown' and still omits untouched inferred task
    await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-testrun"]');
      row.open = true;
      row.querySelector('[data-field="complexity"]').value = '';
      row.querySelector('[data-feedback="accepted"]').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const clearCompOnRateReq = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.equal(clearCompOnRateReq.op, 'feedback');
    assert.equal(clearCompOnRateReq.complexity, 'unknown');
    assert.equal('task' in clearCompOnRateReq, false);

    // Deliberately selecting the same value as an inference is different from echoing it.
    await evaluate(`(() => {
      const row = document.querySelector('[data-row="row-luna-selected"]');
      row.open = true;
      row.querySelector('[data-field="task"]').value = 'code';
      row.querySelector('[data-feedback="accepted"]').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const selected = await evaluate(`window.__v2Test.calls.at(-2)`);
    assert.deepEqual([selected.op, selected.task, selected.confirmTask], ['feedback','code',true]);

    // Explicit confirmation via existing op:'label' action promotes inferred task to 'owner'
    await evaluate(`document.querySelector('[data-row="row-luna-testrun"] [data-label-act="confirm-inferred"]').click()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    const confirmInferredCheck = await evaluate(`(() => {
      const req = window.__v2Test.calls.at(-2);
      const stored = window.__v2Test.rows.find(r => r.id === 'row-luna-testrun');
      const domRow = document.querySelector('[data-row="row-luna-testrun"]');
      return {
        req,
        storedTaskSource: stored.taskSource,
        domTaskVal: domRow.querySelector('[data-field="task"]').value,
        hasInferredBox: Boolean(domRow.querySelector('[data-row-inferred]'))
      };
    })()`);
    assert.equal(confirmInferredCheck.req.op, 'label');
    assert.equal(confirmInferredCheck.req.id, 'row-luna-testrun');
    assert.equal(confirmInferredCheck.req.task, 'code');
    assert.equal(confirmInferredCheck.storedTaskSource, 'owner');
    assert.equal(confirmInferredCheck.domTaskVal, 'code');
    assert.equal(confirmInferredCheck.hasInferredBox, false);

    // Wave 3 performance.trends warning banner (brief, visible, XSS-safe, prefers checkedAt over snapshot at) + totals counts & reasons
    const driftStampCheck = await evaluate(`(async () => {
      const snapAt = Date.now() - 14 * 86400000;
      const chkAt = Date.now() - 60000;
      const fmt = ms => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      window.__v2Test.setTrends({
        cadence: 'weekly',
        at: snapAt,
        checkedAt: chkAt,
        driftTasks: ['code', 'review', '<img src=x onerror=alert(1)>']
      });
      window.__v2Test.setExtraTotals({ roots: 1, unknownTask: 1238, unknownComplexity: 1840, excluded: 886 });
      document.getElementById('guide-refresh').click();
      await new Promise(r => setTimeout(r, 40));
      const txt = document.querySelector('[data-eval-trends="drift"]')?.textContent || '';
      return {
        txt,
        hasCheckedAt: txt.includes(fmt(chkAt)),
        hasOldSnapAt: txt.includes(fmt(snapAt))
      };
    })()`);
    assert.match(driftStampCheck.txt, /Quality drift warning .* Coding, Code review \(weekly check/);
    assert.equal(driftStampCheck.hasCheckedAt, true);
    assert.equal(driftStampCheck.hasOldSnapAt, false);
    assert.equal(await evaluate(`document.querySelectorAll('img').length`), 0);
    const periodSummaryTxt = await evaluate(`document.getElementById('eval-report').textContent`);
    assert.match(periodSummaryTxt, /1238 unknown task · 1840 unknown difficulty · 886 excluded/);
    assert.match(periodSummaryTxt, /Personal ranking is off/);

    await evaluate(`(() => {
      window.__v2Test.setTrends({ cadence: 'monthly', at: Date.now() - 86400000 * 10, checkedAt: Date.now() - 60000, driftTasks: [] });
      document.getElementById('guide-refresh').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    assert.equal(await evaluate(`Boolean(document.querySelector('[data-eval-trends="drift"]'))`), false);
    assert.match(await evaluate(`document.querySelector('[data-eval-trends="clear"]')?.textContent || ''`), /no task declines detected/);
    await evaluate(`window.__v2Test.setTrends({ cadence: 'weekly', at: Date.now() - 86400000 * 10, checkedAt: Date.now() - 60000, driftTasks: ['code'] });`);

    // Direct S.readEvaluationAssignment / S.clearEvaluationAssignment contract check
    assert.equal(await evaluate(`window.__v2Test.S.readEvaluationAssignment()`), null);

    // 4. Switch to rich multi-state matrix (empty, contradictory, temporarily unavailable, stale unknown, searchable history) + period/filter checks
    await evaluate(`(() => {
      window.__v2Test.setScenario('matrix');
      document.querySelector('[data-control="clear-model"]').click();
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);

    // Period switch (7 / 90 days) and filters (complexity, provider, effort)
    await evaluate(`document.querySelector('[data-eval-days="90"]').click()`);
    await evaluate(`new Promise(r => setTimeout(r, 30))`);
    assert.equal(await evaluate(`window.__v2Test.calls.at(-1).days`), 90);
    await evaluate(`(() => {
      for (const [id, val] of [['eval-complexity', 'high'], ['eval-provider', 'claude'], ['eval-effort', 'xhigh']]) {
        const el = document.getElementById(id);
        el.value = val;
        el.dispatchEvent(new Event('change'));
      }
    })()`);
    await evaluate(`new Promise(r => setTimeout(r, 40))`);
    assert.deepEqual(await evaluate((`(() => {
      const c = window.__v2Test.calls.at(-1);
      return [c.days, c.complexity, c.provider, c.effort];
    })()`)), [90, 'high', 'claude', 'xhigh']);

    // Empty evidence card (707 sessions, 0 verified) shows '—' and never fabricates 0% or 0 s
    const emptyCardText = await evaluate(`document.querySelector('[data-model-card="gemini-4-carbon"]').textContent`);
    assert.match(emptyCardText, /707 sessions · 0 verified/);
    assert.match(emptyCardText, /In picker · Access unverified/);
    assert.doesNotMatch(emptyCardText, /Picker stale/);
    assert.doesNotMatch(emptyCardText, /\b0%|\b0 s\b/);

    // Temporarily unavailable + contradictory fast-failure model stays in Models in use with safeguard warning
    const contraCard = await evaluate(`(() => {
      const el = document.querySelector('[data-eval-group="current"] [data-model-card="claude-opus-5-6"]');
      return el ? el.textContent : '';
    })()`);
    assert.match(contraCard, /Temporarily unavailable · Quota exhausted/);
    assert.match(contraCard, /Regressions were recorded/);
    assert.match(contraCard, /affected assignments before comparing completion times/);
    assert.match(contraCard, /3 regressions in /);

    // Stale picker route renders under Status unknown, distinct from History
    const unknownText = await evaluate(`document.querySelector('[data-eval-group="unknown"] [data-model-card="gemini-4-neon"]')?.textContent || ''`);
    assert.match(unknownText, /Status unknown · Picker stale/);

    // Searchable History filters retired cards live without transferring scores
    const historyFilterCheck = await evaluate(`(() => {
      const box = document.getElementById('eval-history-group');
      box.open = true;
      const input = document.getElementById('eval-history-search');
      input.value = '5.6';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const lunaHidden = box.querySelector('[data-model-card="gpt-5.6-luna"]').hidden;
      const opusHidden = box.querySelector('[data-model-card="claude-opus-5-4"]').hidden;
      const lunaNote = box.querySelector('[data-model-card="gpt-5.6-luna"]').textContent;
      input.value = 'nonexistent-model-xyz';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const emptyShown = !document.getElementById('eval-history-empty').hidden;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { lunaHidden, opusHidden, emptyShown, nonTransfer: lunaNote.includes('never transfer to newer models') };
    })()`);
    assert.deepEqual(historyFilterCheck, { lunaHidden: false, opusHidden: true, emptyShown: true, nonTransfer: true });

    // 5. Screen-reader labels & narrow/desktop responsive overflow check (320, 390, 1080)
    const unlabeledControls = await evaluate(`(() => {
      const controls = [...document.querySelectorAll('#model-guide button, #model-guide select, #model-guide input')];
      return controls.filter(el => {
        const aria = (el.getAttribute('aria-label') || '').trim();
        const txt = (el.textContent || '').trim();
        const lbl = el.closest('label')?.textContent?.trim() || '';
        return !(aria || txt || lbl);
      }).length;
    })()`);
    assert.equal(unlabeledControls, 0, 'Every interactive control in #model-guide has an accessible label');

    for (const width of [320, 390, 1080, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 720, deviceScaleFactor: 1, mobile: width < 600 });
      const fits = await evaluate(`(() => {
        document.querySelectorAll('#model-guide details').forEach(d => { d.open = true; });
        const priv = document.getElementById('guide-private');
        return priv.scrollWidth <= priv.clientWidth + 1;
      })()`);
      assert.equal(fits, true, 'v2 Model performance overflow at ' + width);
    }

    await page.close();
  } finally {
    await browser.close();
  }
});
