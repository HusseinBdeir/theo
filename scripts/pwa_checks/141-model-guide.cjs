'use strict';

// Adversarial #141: shared v2/v1 model guide and picker decisions across workloads, transports, and viewports without local model scoring or draft mutation.
module.exports = {
  async run({ assert, evalJs }) {
    const result = await evalJs(`(async () => {
      const read = window.__theoTestWs.readModelGuide;
      const api = window.__theoTestWs.getModelRecommenderApi();
      const $ = id => document.getElementById(id);
      const dialog = $('model-guide');
      const task = $('guide-task');
      const guideWl = $('guide-workload');
      const peer = $('guide-peer');
      const pickerPop = $('model-picker-popover');
      const pickerTask = $('picker-task');
      const pickerWl = $('picker-workload');
      const pickerRank = $('picker-ranking');
      const pickerDec = $('picker-decision');
      const pickerRec = $('model-picker-rec');
      const composer = $('composer-input');
      await Promise.resolve(window.__theoTestWs?.syncData?.({ toast: false })).catch(() => {});
      const prevActivePane = document.querySelector('.view-pane.active')?.dataset?.view || '';
      const prevPinnedNav = sessionStorage.getItem('theo_pinned_nav_v1');
      if (!$('view-chat')?.classList.contains('active')) {
        (document.querySelector('#mobile-bottom-dock [data-tab="chat"]') ||
         document.querySelector('.dock-btn[data-tab="chat"]'))?.click();
      }
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => setTimeout(r, 90));
      const origDraft = composer.value;
      const sentinelDraft = 'Refactor sync transport — sentinel 141 must never leave client or mutate';
      composer.value = sentinelDraft;
      const beforeModel = $('composer-model-label')?.textContent || '';
      const beforeAcct = $('composer-account-btn')?.textContent || '';
      const beforePrefs = localStorage.getItem('theo_remote_prefs_v1');
      const beforeDrafts = localStorage.getItem('theo_composer_drafts_v1');

      const nowMs = Date.now();
      const nowSec = nowMs / 1000;
      const desk = { id: 'desk-141', name: 'Desk 141', online: true };
      const restrictions = {
        'llm-training': {
          'claude-opus-5-6': 'excluded',
          'gpt-6.3-astra': 'allowed',
          'gemini-4-carbon': 'unverified',
          'gpt-6.1-terra': 'allowed',
          'gpt-7-luna': 'allowed',
          'gemini-4-hydrogen': 'allowed',
          'claude-haiku-5-5': 'allowed'
        },
        'llm-pretraining': {
          'claude-opus-5-6': 'excluded',
          'gpt-6.3-astra': 'allowed',
          'gemini-4-carbon': 'allowed',
          'gpt-6.1-terra': 'allowed',
          'gpt-7-luna': 'allowed',
          'gemini-4-hydrogen': 'allowed',
          'claude-haiku-5-5': 'allowed'
        },
        'specialized-kernels': {
          'claude-opus-5-6': 'excluded',
          'gemini-4-carbon': 'unverified',
          'gpt-6.3-astra': 'allowed',
          'gpt-6.1-terra': 'allowed',
          'gpt-7-luna': 'allowed',
          'gemini-4-hydrogen': 'allowed',
          'claude-haiku-5-5': 'allowed'
        }
      };

      // Ordinary default snapshot (workload: 'none' on every decision — matches actual Hub/Python transport).
      const v2NoneGuide = {
        version: 1,
        at: nowSec - 15,
        missing: [],
        gaps: [],
        checked: { google: nowSec - 60, rates: nowSec - 60, tests: nowSec - 60 },
        changes: [{ at: nowSec - 120, added: ['claude-opus-5-6'], absent: [] }],
        models: {
          'claude-opus-5-6': { provider: 'claude', rates: [5, 25] },
          'gpt-6.3-astra': { provider: 'codex', rates: [2.5, 10] },
          'gemini-4-carbon': { provider: 'gemini', rates: [1.25, 5] },
          'gpt-6.1-terra': { provider: 'codex', rates: [1.5, 6] },
          'gpt-7-luna': { provider: 'codex', rates: [1, 1] },
          'gemini-4-hydrogen': { provider: 'gemini', rates: [2, 2] },
          'claude-haiku-5-5': { provider: 'claude', rates: [3, 3] }
        },
        tasks: {
          systems: [['claude-opus-5-6', 'xhigh', 2, 2, true], ['gpt-6.3-astra', 'xhigh', 2, 1, true]],
          code: [['claude-opus-5-6', 'xhigh', 2, 2, true], ['gpt-6.3-astra', 'high', 2, 1, true]],
          visual: [['gpt-6.1-terra', 'xhigh', 2, 2, true], ['gemini-4-carbon', 'high', 2, 1, true]],
          ui: [['gemini-4-carbon', 'high', 2, 0, true], ['claude-opus-5-6', 'xhigh', 1, 0, false]],
          quick: [['gpt-7-luna', 'xhigh', 2, 2, true], ['gemini-4-hydrogen', 'xhigh', 2, 1, true], ['claude-haiku-5-5', 'fixed', 2, 1, false]],
          reason: [['gpt-6.3-astra', 'xhigh', 2, 2, true], ['claude-opus-5-6', 'xhigh', 2, 1, true]],
          review: [['claude-opus-5-6', 'xhigh', 2, 1, false]]
        },
        decisionVersion: 2,
        decisions: {
          systems: {
            schemaVersion: 2, policyVersion: 1, task: 'systems', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] },
            bestAvailable: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] },
            reasonCodes: [], excluded: []
          },
          code: {
            schemaVersion: 2, policyVersion: 1, task: 'code', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] },
            bestAvailable: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] },
            reasonCodes: [], excluded: []
          },
          visual: {
            schemaVersion: 2, policyVersion: 1, task: 'visual', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'gpt-6.1-terra', provider: 'codex', effort: 'xhigh', confidence: 'compared', evidence: ['osworld-verified-anthropic'] },
            bestAvailable: { model: 'gpt-6.1-terra', provider: 'codex', effort: 'xhigh', confidence: 'compared', evidence: ['osworld-verified-anthropic'] },
            reasonCodes: ['frontier_unverified'], excluded: []
          },
          ui: {
            schemaVersion: 2, policyVersion: 1, task: 'ui', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'gemini-4-carbon', provider: 'antigravity', effort: 'high', confidence: 'role-only', evidence: [] },
            bestAvailable: { model: 'gemini-4-carbon', provider: 'antigravity', effort: 'high', confidence: 'role-only', evidence: [] },
            reasonCodes: ['effort_highest_supported', 'role_only_evidence'], excluded: []
          },
          quick: {
            schemaVersion: 2, policyVersion: 1, task: 'quick', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'gpt-7-luna', provider: 'codex', effort: 'xhigh', confidence: 'role-only', evidence: ['rates'] },
            bestAvailable: { model: 'gemini-4-hydrogen', provider: 'antigravity', effort: 'xhigh', confidence: 'role-only', evidence: ['rates'] },
            reasonCodes: ['quota'], excluded: []
          },
          reason: {
            schemaVersion: 2, policyVersion: 1, task: 'reason', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'unverified',
            best: { model: 'gpt-6.3-astra', provider: 'codex', effort: 'xhigh', confidence: 'compared', evidence: ['hle-diamond-anthropic'] },
            bestAvailable: null,
            reasonCodes: ['unverified'], excluded: []
          },
          review: {
            schemaVersion: 2, policyVersion: 1, task: 'review', decisionAtMs: nowMs - 5000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] },
            bestAvailable: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] },
            reasonCodes: [], excluded: []
          }
        },
        restrictions,
        scores: [
          ['frontiercode-2-0-main-anthropic', { 'claude-opus-5-6': 90, 'gpt-6.3-astra': 70 }],
          ['terminal-bench-science-0-1', { 'gpt-6.3-astra': 66, 'gemini-4-carbon': 63 }],
          ['terminal-bench-4-1', { 'claude-opus-5-6': 74, 'gpt-6.3-astra': 71 }],
          ['osworld-verified-anthropic', { 'gpt-6.1-terra': 72, 'gemini-4-carbon': 70 }],
          ['hle-diamond-anthropic', { 'gpt-6.3-astra': 51, 'claude-opus-5-6': 49 }]
        ]
      };

      const buildScopedGuide = (wl, hostId = 'desk-141', decisionAtMs = Date.now() - 3000) => {
        const at = decisionAtMs / 1000;
        const rTable = restrictions[wl] || {};
        const decs = {};
        const scopedTasks = {};
        for (const [k, base] of Object.entries(v2NoneGuide.decisions)) {
          const origRows = v2NoneGuide.tasks[k] || [];
          const allowedRows = origRows.filter(r => rTable[r[0]] === 'allowed');
          scopedTasks[k] = allowedRows;
          const excluded = origRows
            .filter(r => rTable[r[0]] !== 'allowed')
            .map(r => ({ model: r[0], reason: rTable[r[0]] === 'excluded' ? wl : 'unverified_model' }));
          const topRow = allowedRows.find(r => r[2] > 0) || null;
          if (!topRow) {
            decs[k] = {
              ...base, decisionAtMs, workload: wl, workloads: [wl], hostId,
              status: 'blocked', best: null, bestAvailable: null, reasonCodes: ['restricted'], excluded
            };
          } else {
            const rawProv = v2NoneGuide.models[topRow[0]]?.provider || 'codex';
            const prov = rawProv === 'gemini' ? 'antigravity' : rawProv;
            const c = { model: topRow[0], provider: prov, effort: topRow[1], confidence: 'compared', evidence: ['frontiercode-2-0-main-anthropic'] };
            const isUnver = base.status === 'unverified';
            decs[k] = {
              ...base, decisionAtMs, workload: wl, workloads: [wl],
              hostId,
              status: isUnver ? 'unverified' : 'ok',
              best: c,
              bestAvailable: isUnver ? null : c,
              reasonCodes: isUnver ? ['unverified'] : ['effort_highest_supported'],
              excluded
            };
          }
        }
        return { ...v2NoneGuide, at, tasks: scopedTasks, decisions: decs };
      };

      const withHost = (guide, hostId, decisionAtMs = Date.now() - 3000) => ({
        ...guide,
        at: decisionAtMs / 1000,
        decisions: Object.fromEntries(
          Object.entries(guide.decisions).map(([k, d]) => [
            k,
            { ...d, hostId, decisionAtMs }
          ])
        )
      });

      const v1Hourly = {
        version: 1,
        at: nowSec - 2400,
        missing: [],
        gaps: [],
        checked: {},
        changes: [{ at: nowSec - 120, added: ['<img src=x onerror=alert(1)>'], absent: [] }],
        models: {
          'gpt-9-test': { provider: 'codex', rates: [2, 8] },
          'gemini-9-test': { provider: 'gemini', rates: null }
        },
        tasks: {
          code: [['gpt-9-test', 'high', 2, 1, true], ['gemini-9-test', 'medium', 1, 0, false]],
          ui: [['gemini-9-test', 'medium', 1, 0, false], ['gpt-9-test', 'high', 2, 1, true]]
        },
        scores: [['frontiercode-2-0-main-anthropic', { 'gpt-9-test': 80, 'gemini-9-test': 79 }]]
      };

      const select = (el, key) => { el.value = key; el.dispatchEvent(new Event('change')); };
      const requestedUrls = [];
      const transportForDesk = (device = desk, responder = null) => ({
        connMode: 'local',
        localBridgeBase: location.origin,
        localWsDevice: device,
        authFetchLocal: async (url, init) => {
          const s = String(url);
          requestedUrls.push(s);
          const u = new URL(s);
          const method = String(init?.method || 'GET').toUpperCase();
          if (method !== 'GET' || init?.body != null || u.origin !== location.origin) {
            throw new Error('Invalid method, origin, or body on guide fetch: ' + method + ' ' + s);
          }
          if (s.includes('sentinel') || /Llama|tickets|inference/i.test(s)) {
            throw new Error('Draft leaked to guide');
          }
          if (u.pathname === '/api/model-guide') {
            const keys = [...u.searchParams.keys()];
            if (keys.length > 1 || (keys.length === 1 && keys[0] !== 'workload')) {
              throw new Error('Unexpected query parameters on /api/model-guide: ' + u.search);
            }
            const qWl = u.searchParams.get('workload');
            if (qWl !== null && !['llm-training', 'llm-pretraining', 'specialized-kernels'].includes(qWl)) {
              throw new Error('Unpermitted workload parameter on /api/model-guide: ' + qWl);
            }
            const expectedHref = qWl === null
              ? location.origin + '/api/model-guide'
              : location.origin + '/api/model-guide?workload=' + qWl;
            if (u.href !== expectedHref) {
              throw new Error('Non-canonical /api/model-guide URL: ' + u.href);
            }
          } else if (u.pathname === '/api/file-preview') {
            const expectedLegacy = location.origin + '/api/file-preview?path=Reports%2Ftheo-models%2Fcurrent.json&workspaceId=theo-memory';
            if (u.href !== expectedLegacy) {
              throw new Error('Unexpected /api/file-preview URL: ' + u.href);
            }
          } else {
            throw new Error('Unexpected guide endpoint: ' + u.pathname);
          }
          if (responder) return responder(u, init);
          const wl = u.searchParams.get('workload') || 'none';
          const payload = wl === 'none' ? withHost(v2NoneGuide, device?.id || 'desk-141') : buildScopedGuide(wl, device?.id || 'desk-141');
          return new Response(JSON.stringify({ ok: true, guide: payload }));
        }
      });

      const check = {};
      try {
        if (pickerPop.hidden) $('composer-model-btn').click();
        document.querySelector('#model-picker-popover [data-model-guide]').click();
        check.open = dialog.open && Boolean(document.querySelector('#acct-details-modal [data-model-guide]'));

        // 1. Default live endpoint (/api/model-guide) returns workload:none across all tasks, zero draft leak, no parallel picker suggestion card
        requestedUrls.length = 0;
        const liveDeskTransport = transportForDesk(desk);
        await read(liveDeskTransport);
        const parsedUrl = new URL(requestedUrls[0]);
        check.v2Endpoint = parsedUrl.pathname === '/api/model-guide' && parsedUrl.search === '';
        check.v2Status = $('guide-status').textContent.includes('Live guide') &&
          $('guide-status').textContent.includes('Desk 141') &&
          !$('guide-status').textContent.includes('Limited') &&
          $('guide-log').textContent.includes('Catalog rev sample-a') &&
          !dialog.querySelector('img');
        check.noParallelPickerEngine = Boolean(pickerRec && pickerRec.hidden && pickerRec.textContent === '' &&
          !pickerPop.querySelector('[data-apply-model-rec], [data-picker-newchat-rec]'));

        // 2. Visible v2 unified vs two-output answers in #model-guide under workload:none + explicit workload scoping (?workload=llm-training & specialized-kernels)
        const statusCard = () => dialog.querySelector('[data-guide-slot="available"]') || dialog.querySelector('[data-guide-slot="best"]');
        select(task, 'systems');
        const sysCards = dialog.querySelectorAll('.guide-model');
        const sysBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        check.v2Systems = sysCards.length === 1 &&
          sysCards[0].classList.contains('is-available') &&
          sysCards[0].classList.contains('is-unified') &&
          sysBest.includes('Claude Opus 5.6') && sysBest.includes('Extra high effort') && sysBest.split('Available now').length === 2 &&
          sysBest.includes('Compared benchmarks') &&
          sysBest.includes('Available now on Desk 141') &&
          $('guide-result').textContent.includes('GPT-6.3 Astra') &&
          $('guide-result').textContent.includes('90%');

        select(task, 'quick');
        const quickCards = dialog.querySelectorAll('.guide-model');
        const quickBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        const quickAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        check.v2QuickQuota = quickCards.length === 2 &&
          quickBest.includes('GPT-7 Luna') && quickBest.includes('Extra high effort') &&
          quickAvail.includes('Availability change') && quickAvail.includes('Gemini 4 Hydrogen') &&
          quickAvail.includes('Extra high effort') && quickAvail.includes('Quota exhausted');

        select(task, 'visual');
        const visBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        select(task, 'ui');
        const uiBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        select(task, 'reason');
        const reasonCards = dialog.querySelectorAll('.guide-model');
        const reasonAvail = statusCard()?.textContent || '';
        check.v2VisualUiReason = visBest.includes('GPT-6.1 Terra') && visBest.includes('Extra high effort') &&
          uiBest.includes('Gemini 4 Carbon') && uiBest.includes('High effort') && uiBest.includes('Role-based fit') &&
          reasonCards.length === 1 && reasonCards[0].classList.contains('is-unverified') &&
          reasonAvail.includes('GPT-6.3 Astra') && reasonAvail.includes('Availability unverified');

        // Explicit workload requests over actual ?workload=... transport
        requestedUrls.length = 0;
        await read(liveDeskTransport, 'llm-training');
        const trainUrl = new URL(requestedUrls[0]);
        const trainGuideWl = guideWl.value;
        select(task, 'code');
        const codeTrainTxt = $('guide-result').textContent;
        await read(liveDeskTransport, 'specialized-kernels');
        const kernUrl = new URL(requestedUrls[1]);
        const kernGuideWl = guideWl.value;
        select(task, 'review');
        const revCards = dialog.querySelectorAll('.guide-model');
        const revBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        check.v2ScopedWorkloads = trainUrl.pathname === '/api/model-guide' &&
          trainUrl.searchParams.get('workload') === 'llm-training' &&
          trainGuideWl === 'llm-training' &&
          kernGuideWl === 'specialized-kernels' &&
          codeTrainTxt.includes('GPT-6.3 Astra') && codeTrainTxt.includes('High effort') &&
          codeTrainTxt.includes('LLM training') && codeTrainTxt.includes('Excluded options (1)') &&
          codeTrainTxt.includes('Claude Opus 5.6') &&
          kernUrl.searchParams.get('workload') === 'specialized-kernels' &&
          revCards.length === 1 && revCards[0].classList.contains('is-blocked') &&
          revBest.includes('No eligible model') && revBest.includes('No eligible route') &&
          revBest.includes('Restricted by workload policy');

        await read(liveDeskTransport, 'none');

        // Static workload view reads shared restrictions object (allowed / excluded / unverified)
        select(task, 'llm-training');
        const wlText = $('guide-result').textContent;
        const opusState = dialog.querySelector('[data-restriction-model="claude-opus-5-6"] strong')?.textContent;
        const astraState = dialog.querySelector('[data-restriction-model="gpt-6.3-astra"] strong')?.textContent;
        const carbonState = dialog.querySelector('[data-restriction-model="gemini-4-carbon"] strong')?.textContent;
        check.v2Restrictions = peer.parentElement.hidden && opusState === 'Excluded' &&
          astraState === 'Allowed' && carbonState === 'Check support' && wlText.includes('Shared planner policy');

        // Published comparisons prefix isolation & model filter preservation
        select(task, 'terminal-bench-science');
        const sciOk = $('guide-result').textContent.includes('66%') && !$('guide-result').textContent.includes('74%');
        select(task, 'terminal-bench');
        const termOk = $('guide-result').textContent.includes('74%') && !$('guide-result').textContent.includes('66%');
        select(task, 'frontiercode');
        select(peer, 'gpt-6.3-astra');
        const filtOk = !peer.parentElement.hidden && $('guide-result').textContent.includes('Anthropic') &&
          $('guide-result').textContent.includes('90%') &&
          dialog.querySelector('.guide-score.selected')?.textContent.includes('GPT-6.3 Astra');
        check.v2Benchmarks = sciOk && termOk && filtOk;

        // 3. Shared decision in #model-picker-popover + ambiguous/training draft guard + responsive geometry (375 & 1440)
        select(task, 'quick');
        if (pickerPop.hidden) $('composer-model-btn').click();
        select(pickerTask, 'quick');
        const pickerDecText = pickerDec?.textContent || '';
        check.pickerShared = !pickerRank.hidden && !pickerDec.hidden &&
          $('picker-rank-status').textContent.includes('Desk 141') &&
          $('picker-rank-status').textContent.includes('Live') &&
          pickerDecText.includes('Quick tasks guide') &&
          pickerDecText.includes('GPT-7 Luna') &&
          pickerDecText.includes('Gemini 4 Hydrogen') &&
          pickerDecText.includes('Quota exhausted') &&
          pickerDecText.includes('Hub checks prompt and plan policy at launch') &&
          !pickerDecText.toLowerCase().includes('authorized for');

        const vw = window.innerWidth;
        const bestBox = dialog.querySelector('[data-guide-slot="best"]').getBoundingClientRect();
        const availBox = dialog.querySelector('[data-guide-slot="available"]').getBoundingClientRect();
        const closeBox = $('guide-close').getBoundingClientRect();
        const guideScroll = $('guide-public');
        const noOverflow = guideScroll.scrollWidth <= guideScroll.clientWidth + 1 &&
          pickerPop.scrollWidth <= pickerPop.clientWidth + 1 &&
          document.documentElement.scrollWidth <= vw + 1;
        const layoutFit = vw <= 480
          ? (availBox.top >= bestBox.bottom - 1 &&
              Math.round(closeBox.width) >= 44 &&
              Math.round(closeBox.height) >= 44 &&
              Math.round(pickerTask.getBoundingClientRect().height) >= 44 &&
              Math.round(pickerWl.getBoundingClientRect().height) >= 44 &&
              parseFloat(getComputedStyle(pickerTask).fontSize) >= 16 &&
              parseFloat(getComputedStyle(pickerWl).fontSize) >= 16)
          : (Math.abs(bestBox.top - availBox.top) <= 2 && availBox.left >= bestBox.right);
        check.responsiveLayout = Boolean(noOverflow && layoutFit);

        // Ambiguous / training draft with no explicit workload requires workload selection and suppresses generic recommendation
        composer.value = 'Fine tune Llama 3 on support tickets — sentinel 141';
        select(pickerTask, 'code');
        const unscopedRec = api.recommendAccountAndModel({ promptText: composer.value });
        const unscopedDecTxt = pickerDec?.textContent || '';
        const unscopedNoMatchesHdr = !$('model-picker-body').querySelector('[data-model-group="matches"]');
        composer.value = 'Review inference only. Do not train an LLM. — sentinel 141';
        select(pickerTask, 'review');
        const negatedRec = api.recommendAccountAndModel({ promptText: composer.value });
        const negatedRequiresScope = pickerWl.value === '' && negatedRec.requiresWorkloadScope && negatedRec.recommended === null;

        // Selecting explicit workload in picker fetches ?workload=llm-pretraining without sending draft;
        // replacing the draft with an incompatible scope must drop the prior workload choice and suppress Fable/generic match.
        composer.value = 'Fine tune Llama 3 on support tickets — sentinel 141';
        requestedUrls.length = 0;
        select(pickerWl, 'llm-pretraining');
        await new Promise(r => setTimeout(r, 40));
        select(pickerTask, 'code');
        const scopedDecTxt = pickerDec?.textContent || '';

        select(pickerWl, 'llm-training');
        await new Promise(r => setTimeout(r, 40));
        // Editing from "Fine tune Llama 3..." to "Train Llama 3..." must NOT silently become 'none' or offer Opus
        composer.value = 'Train Llama 3 on support tickets. — sentinel 141';
        select(pickerTask, 'code');
        const rewordedTrainRec = api.recommendAccountAndModel({ promptText: composer.value });
        const rewordedTrainGuarded = pickerWl.value === '' &&
          rewordedTrainRec.requiresWorkloadScope === true &&
          rewordedTrainRec.recommended === null &&
          (pickerDec?.textContent || '').includes('Select a workload scope') &&
          !(pickerDec?.textContent || '').includes('Claude Opus 5.6');

        // Re-select llm-training on current draft, then replace with pretraining or ambiguous text -> must require renewed scope
        select(pickerWl, 'llm-training');
        await new Promise(r => setTimeout(r, 40));
        composer.value = 'Research LLM pretraining optimizers. — sentinel 141';
        select(pickerTask, 'code');
        const incompatAfterEditRec = api.recommendAccountAndModel({ promptText: composer.value });
        const incompatClearedScope = pickerWl.value === '' &&
          incompatAfterEditRec.requiresWorkloadScope === true &&
          incompatAfterEditRec.recommended === null &&
          (pickerDec?.textContent || '').includes('Select a workload scope') &&
          !$('model-picker-body').querySelector('[data-model-group="matches"]');

        composer.value = 'Adjust learning rate schedule for this run. — sentinel 141';
        select(pickerTask, 'code');
        const ambiguousEditRec = api.recommendAccountAndModel({ promptText: composer.value });
        const ambiguousEditGuarded = pickerWl.value === '' &&
          ambiguousEditRec.requiresWorkloadScope === true &&
          ambiguousEditRec.recommended === null;

        check.trainingDraftGuard = unscopedRec.requiresWorkloadScope === true &&
          unscopedRec.recommended === null &&
          unscopedDecTxt.includes('Select a workload scope') &&
          !unscopedDecTxt.includes('Claude Opus 5.6') &&
          unscopedNoMatchesHdr &&
          negatedRequiresScope &&
          requestedUrls.some(u => new URL(u).searchParams.get('workload') === 'llm-pretraining') &&
          scopedDecTxt.includes('LLM pretraining research') &&
          scopedDecTxt.includes('GPT-6.3 Astra') &&
          scopedDecTxt.includes('Excluded: Claude Opus 5.6') &&
          rewordedTrainGuarded &&
          incompatClearedScope &&
          ambiguousEditGuarded;

        // Reset picker workload choice and restore sentinelDraft
        select(pickerWl, '');
        composer.value = sentinelDraft;

        // 4. Remote WS getModelGuide binds strictly to intended host, supports cmd.workload, and invalidates immediately when host goes offline
        const wsCalls = [];
        const pcB = { id: 'pc-b', online: true, name: 'Bound Desk' };
        const wsTransport = {
          prefs: { selectedDeviceFilter: 'pc-b' },
          edgeWsAuthed: true,
          edgeWs: { readyState: 1 },
          getUnifiedFleetDevices: () => [{ id: 'pc-a', online: true, name: 'Wrong Desk' }, pcB],
          sendWsRpc: async (_, msg) => {
            wsCalls.push([msg.targetDeviceId, msg.cmd?.type, msg.cmd?.workload || 'none']);
            const wl = msg.cmd?.workload || 'none';
            const g = wl === 'none' ? withHost(v2NoneGuide, 'pc-b') : buildScopedGuide(wl, 'pc-b');
            return { result: { ok: true, guide: g } };
          }
        };
        await read(wsTransport, 'llm-training');
        await read(wsTransport, 'none');
        select(pickerTask, 'systems');
        const liveBeforeOffline = !pickerRank.hidden && pickerDec.textContent.includes('Available now') && pickerDec.textContent.includes('Recommended');

        // Closing and reconnecting Edge WS within 2 minutes must NOT revive the old recommendation without another request
        const stWs = window.__theoTestWs.getState();
        const savedWsProvs = stWs ? stWs.providers : undefined;
        let edgeReconnectCleared = false;
        try {
          if (stWs && !api.getSignedInProviderAccounts('antigravity').length) {
            stWs.providers = {
              ...(stWs.providers || {}),
              antigravity: {
                active: true,
                available: true,
                account: { email: 'ws141@example.com', available: true, plan: 'Google AI Pro' },
                accounts: [{
                  id: 'antigravity:ws141@example.com',
                  active: true,
                  available: true,
                  account: { email: 'ws141@example.com', available: true, plan: 'Google AI Pro' },
                  usage: { allLimits: [{ key: 'gemini-weekly', pool: 'gemini', pct: 20, reset: Date.now() + 86400000 }] }
                }]
              }
            };
          }
          composer.value = 'Redesign UI layout — sentinel 141';
          const wsOldSuggestion = api.recommendAccountAndModel({ promptText: composer.value });
          const wsHadSuggestion = Boolean(wsOldSuggestion.recommended);
          wsTransport.edgeWs = null;
          wsTransport.edgeWsAuthed = false;
          select(pickerTask, 'ui');
          const closedEdgeHidden = pickerRank.hidden;
          wsTransport.edgeWs = { readyState: 1 };
          wsTransport.edgeWsAuthed = true;
          select(pickerTask, 'ui');
          select(task, 'ui');
          const notRevivedAfterReconnect = pickerRank.hidden &&
            wsCalls.length === 2 &&
            statusCard().classList.contains('is-unverified') &&
            api.recommendAccountAndModel({ promptText: composer.value }).recommended === null;
          const oldApplyBlockedAfterReconnect = api.applyModelRecommendation(wsOldSuggestion);
          edgeReconnectCleared = Boolean(
            wsHadSuggestion &&
            closedEdgeHidden &&
            notRevivedAfterReconnect &&
            oldApplyBlockedAfterReconnect?.applied === false &&
            oldApplyBlockedAfterReconnect?.staleRecommendation === true
          );

          // Mixed local + Edge transport: local bridge connected to pc-local while pc-b is selected through Edge;
          // replacing edgeWs with a new socket after 1 request must NOT retain 'ok' or permit the old suggestion.
          let mixedWsCalls = 0;
          const mixedTransport = {
            connMode: 'local',
            localBridgeBase: location.origin,
            localWsDevice: { id: 'pc-local', online: true, name: 'Local Desk' },
            prefs: { selectedDeviceFilter: 'pc-b' },
            edgeWsAuthed: true,
            edgeWs: { readyState: 1 },
            getUnifiedFleetDevices: () => [{ id: 'pc-local', online: true, name: 'Local Desk' }, pcB],
            authFetchLocal: async () => {
              throw new Error('Mixed remote target must not query local bridge');
            },
            sendWsRpc: async (_, msg) => {
              mixedWsCalls += 1;
              const wl = msg.cmd?.workload || 'none';
              const g = wl === 'none' ? withHost(v2NoneGuide, 'pc-b') : buildScopedGuide(wl, 'pc-b');
              return { result: { ok: true, guide: g } };
            }
          };
          await read(mixedTransport, 'none');
          select(task, 'ui');
          select(pickerTask, 'ui');
          const mixedOldSuggestion = api.recommendAccountAndModel({ promptText: composer.value });
          const mixedLiveBefore = mixedWsCalls === 1 &&
            Boolean(mixedOldSuggestion.recommended) &&
            statusCard().classList.contains('is-available');
          mixedTransport.edgeWs = { readyState: 1 };
          select(task, 'ui');
          select(pickerTask, 'ui');
          const mixedClearedOnSocketReplace = mixedWsCalls === 1 &&
            pickerRank.hidden &&
            statusCard().classList.contains('is-unverified') &&
            !statusCard().classList.contains('is-available') &&
            api.recommendAccountAndModel({ promptText: composer.value }).recommended === null;
          const mixedOldApplyBlocked = api.applyModelRecommendation(mixedOldSuggestion);
          edgeReconnectCleared = Boolean(
            edgeReconnectCleared &&
            mixedLiveBefore &&
            mixedClearedOnSocketReplace &&
            mixedOldApplyBlocked?.applied === false &&
            mixedOldApplyBlocked?.staleRecommendation === true
          );

          await read(wsTransport, 'none');
          // Same Edge socket: toggling selected remote PC offline then online must evict cache and reject prior offer
          const sameSocketOffer = api.recommendAccountAndModel({ promptText: composer.value });
          const sameSocketHadOffer = Boolean(sameSocketOffer.recommended) && wsCalls.length === 3;
          pcB.online = false;
          const whileOfflineCleared = api.recommendAccountAndModel({ promptText: composer.value }).recommended === null;
          pcB.online = true;
          select(pickerTask, 'ui');
          select(task, 'ui');
          const sameSocketApplyAfterOnline = api.applyModelRecommendation(sameSocketOffer);
          const sameSocketNotRevived = wsCalls.length === 3 &&
            pickerRank.hidden &&
            statusCard().classList.contains('is-unverified') &&
            api.recommendAccountAndModel({ promptText: composer.value }).recommended === null &&
            sameSocketApplyAfterOnline?.applied === false &&
            sameSocketApplyAfterOnline?.staleRecommendation === true;
          edgeReconnectCleared = Boolean(
            edgeReconnectCleared &&
            sameSocketHadOffer &&
            whileOfflineCleared &&
            sameSocketNotRevived
          );
          await read(wsTransport, 'none');
          // Replace Edge socket without close event, then immediately refresh and switch guide tasks:
          // new guide tasks must display available (not marked disconnected by old-entry eviction), while pre-replace offer stays blocked.
          const preImmediateRefreshOffer = api.recommendAccountAndModel({ promptText: composer.value });
          wsTransport.edgeWs = { readyState: 1 };
          await read(wsTransport, 'none');
          select(task, 'systems');
          const sysAvailAfterImmediateRefresh = statusCard().classList.contains('is-available') &&
            !statusCard().classList.contains('is-unverified');
          select(task, 'ui');
          select(pickerTask, 'ui');
          const uiAvailAfterImmediateRefresh = statusCard().classList.contains('is-available') &&
            !pickerRank.hidden &&
            Boolean(api.recommendAccountAndModel({ promptText: composer.value }).recommended);
          const preImmediateApplyBlocked = api.applyModelRecommendation(preImmediateRefreshOffer);
          edgeReconnectCleared = Boolean(
            edgeReconnectCleared &&
            Boolean(preImmediateRefreshOffer.recommended) &&
            sysAvailAfterImmediateRefresh &&
            uiAvailAfterImmediateRefresh &&
            preImmediateApplyBlocked?.applied === false &&
            preImmediateApplyBlocked?.staleRecommendation === true
          );
        } finally {
          composer.value = sentinelDraft;
          if (stWs) stWs.providers = savedWsProvs;
        }

        pcB.online = false;
        select(pickerTask, 'systems');
        select(task, 'systems');
        const offlineInvalidated = pickerRank.hidden &&
          dialog.querySelectorAll('.guide-model').length === 1 &&
          statusCard().classList.contains('is-unverified') &&
          statusCard().textContent.includes('Availability unverified') &&
          api.recommendAccountAndModel({ promptText: 'Fix bug' }).recommended === null;
        check.wsHostAndOffline = wsCalls.length === 5 &&
          wsCalls[0][0] === 'pc-b' && wsCalls[0][1] === 'getModelGuide' && wsCalls[0][2] === 'llm-training' &&
          wsCalls[1][0] === 'pc-b' && wsCalls[1][1] === 'getModelGuide' && wsCalls[1][2] === 'none' &&
          liveBeforeOffline && edgeReconnectCleared && offlineInvalidated;

        // 5. Limited file-preview NEVER renders verified live availability even when file has decisionVersion:2 & status:ok
        let v2FilePreviewPath = '';
        await read(transportForDesk(desk, u => {
          if (u.pathname === '/api/model-guide') return new Response('Not Found', { status: 404 });
          v2FilePreviewPath = u.searchParams.get('path') || '';
          return new Response(JSON.stringify({ ok: true, content: JSON.stringify(withHost(v2NoneGuide, 'desk-141')) }));
        }));
        select(task, 'systems');
        select(pickerTask, 'systems');
        const limitedV2AvailEl = statusCard();
        const limitedV2AvailTxt = limitedV2AvailEl?.textContent || '';
        const limitedV2PickerTxt = pickerDec?.textContent || '';
        check.limitedV2NeverVerified = v2FilePreviewPath === 'Reports/theo-models/current.json' &&
          $('guide-status').textContent.includes('Limited (legacy host)') &&
          dialog.querySelectorAll('.guide-model').length === 1 &&
          limitedV2AvailEl.classList.contains('is-unverified') &&
          !limitedV2AvailEl.classList.contains('is-available') &&
          limitedV2AvailTxt.includes('Availability unverified') &&
          !limitedV2AvailTxt.includes('Available now') &&
          $('picker-rank-status').textContent.includes('Limited') &&
          limitedV2PickerTxt.includes('Availability unverified') &&
          !pickerDec.querySelector('.is-ok') &&
          api.recommendAccountAndModel({ promptText: 'Refactor sync' }).recommended === null;

        // 6. Legacy v1 hourly report fallback (40m old: >120s, <2h) accepted ONLY on default workload:none limited file-preview
        await read(transportForDesk({ id: 'old-pc', name: 'Older Desk', online: true }, u => {
          if (u.pathname === '/api/model-guide') return new Response('Not Found', { status: 404 });
          return new Response(JSON.stringify({ ok: true, content: JSON.stringify(v1Hourly) }));
        }));
        select(task, 'ui');
        check.legacyHourlyFallback = $('guide-status').textContent.includes('Limited (legacy host)') &&
          $('guide-status').textContent.includes('Older Desk') &&
          dialog.querySelectorAll('.guide-model').length === 1 &&
          dialog.querySelector('[data-guide-slot="best"]').textContent.includes('Gemini 9 Test') &&
          dialog.querySelector('[data-guide-slot="best"]').textContent.includes('Availability unverified') &&
          !dialog.querySelector('img') &&
          $('guide-log').textContent.toLowerCase().includes('<img src=x onerror=alert(1)>');

        // 7. Match Hub freshness: 120s for live route (load validation & picker cache TTL), 2h ONLY for hourly report
        const nearExpiryMs = Date.now() - 119250;
        const nearExpiryGuide = withHost(v2NoneGuide, 'desk-141', nearExpiryMs);
        await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: nearExpiryGuide }))));
        const liveBefore120s = !$('guide-content').hidden && !pickerRank.hidden;
        await new Promise(r => setTimeout(r, 900));
        select(pickerTask, 'systems');
        const expiredAfter120s = pickerRank.hidden && pickerDec.hidden;

        await read(transportForDesk(desk, () => new Response(JSON.stringify({
          ok: true, guide: { ...withHost(v2NoneGuide, 'desk-141'), at: Date.now() / 1000 - 130 }
        }))));
        const liveAtOver120sRejected = $('guide-content').hidden && $('guide-status').textContent.includes('Outdated');

        const staleDecGuide = withHost(v2NoneGuide, 'desk-141', Date.now() - 130000);
        staleDecGuide.at = Date.now() / 1000 - 5;
        await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: staleDecGuide }))));
        const liveDecOver120sRejected = $('guide-content').hidden && $('guide-status').textContent.includes('Outdated');

        await read(transportForDesk(desk, u => {
          if (u.pathname === '/api/model-guide') return new Response('Not Found', { status: 404 });
          return new Response(JSON.stringify({ ok: true, content: JSON.stringify({ ...v1Hourly, at: Date.now() / 1000 - 7500 }) }));
        }));
        const hourlyOver2hRejected = $('guide-content').hidden && $('guide-status').textContent.includes('Outdated');
        check.freshnessRules = Boolean(liveBefore120s && expiredAfter120s && liveAtOver120sRejected && liveDecOver120sRejected && hourlyOver2hRejected);

        // 8. Reject wrong/mismatched effort, invalid hostEfforts, missing/fit=0 task row, unverified/excluded workload entry, missing v2 fields, wrong/missing host
        const freshNone = () => withHost(v2NoneGuide, 'desk-141', Date.now() - 1000);
        const expectMalformed = async (payload, wl = 'none', device = desk) => {
          await read(transportForDesk(device, () => new Response(JSON.stringify({ ok: true, guide: payload }))), wl);
          return $('guide-content').hidden && pickerRank.hidden && $('guide-status').textContent.includes('Invalid');
        };

        // Verified host-limited effort downgrade (best=xhigh, bestAvailable=high with hostEfforts:['low','medium','high'] under effort_host_limited) is ACCEPTED
        const validHostLimited = freshNone();
        validHostLimited.decisions.systems = {
          ...validHostLimited.decisions.systems,
          reasonCodes: ['effort_host_limited'],
          bestAvailable: {
            ...validHostLimited.decisions.systems.bestAvailable,
            effort: 'high',
            hostEfforts: ['low', 'medium', 'high']
          }
        };
        await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: validHostLimited }))), 'none');
        select(task, 'systems');
        select(pickerTask, 'systems');
        const hlGuideAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        const hlPickerTxt = pickerDec?.textContent || '';
        check.v2HostLimitedEffort = !$('guide-content').hidden &&
          dialog.querySelector('[data-guide-slot="best"]')?.textContent?.includes('Extra high effort') &&
          hlGuideAvail.includes('Availability change') &&
          hlGuideAvail.includes('High effort') &&
          hlGuideAvail.includes('Adjusted to highest host-supported effort') &&
          hlPickerTxt.includes('Best available:') &&
          hlPickerTxt.includes('High') &&
          hlPickerTxt.includes('Adjusted to highest host-supported effort');

        const wrongEffort = freshNone();
        wrongEffort.decisions.systems = {
          ...wrongEffort.decisions.systems,
          best: { ...wrongEffort.decisions.systems.best, effort: 'wrong' },
          bestAvailable: { ...wrongEffort.decisions.systems.bestAvailable, effort: 'wrong' }
        };
        const wrongEffortRejected = await expectMalformed(wrongEffort);

        // Known effort ('medium') that mismatches task row ('xhigh') without verified host-limited downgrade
        const mismatchedKnownEffort = freshNone();
        mismatchedKnownEffort.decisions.systems = {
          ...mismatchedKnownEffort.decisions.systems,
          best: { ...mismatchedKnownEffort.decisions.systems.best, effort: 'medium' },
          bestAvailable: { ...mismatchedKnownEffort.decisions.systems.bestAvailable, effort: 'medium' }
        };
        const mismatchedKnownEffortRejected = await expectMalformed(mismatchedKnownEffort);

        // Changed bestAvailable effort ('high' vs row 'xhigh') without effort_host_limited / hostEfforts
        const unverifiedAvailDowngrade = freshNone();
        unverifiedAvailDowngrade.decisions.systems = {
          ...unverifiedAvailDowngrade.decisions.systems,
          bestAvailable: { ...unverifiedAvailDowngrade.decisions.systems.bestAvailable, effort: 'high' }
        };
        const unverifiedAvailDowngradeRejected = await expectMalformed(unverifiedAvailDowngrade);

        // effort_host_limited with missing hostEfforts, hostEfforts containing preferred xhigh, or non-highest choice ('medium' when 'high' is in hostEfforts)
        const hlNoArr = freshNone();
        hlNoArr.decisions.systems = {
          ...hlNoArr.decisions.systems,
          reasonCodes: ['effort_host_limited'],
          bestAvailable: { ...hlNoArr.decisions.systems.bestAvailable, effort: 'high' }
        };
        const hlNoArrRejected = await expectMalformed(hlNoArr);

        const hlIncludesPref = freshNone();
        hlIncludesPref.decisions.systems = {
          ...hlIncludesPref.decisions.systems,
          reasonCodes: ['effort_host_limited'],
          bestAvailable: { ...hlIncludesPref.decisions.systems.bestAvailable, effort: 'high', hostEfforts: ['low', 'medium', 'high', 'xhigh'] }
        };
        const hlIncludesPrefRejected = await expectMalformed(hlIncludesPref);

        const hlWrongPick = freshNone();
        hlWrongPick.decisions.systems = {
          ...hlWrongPick.decisions.systems,
          reasonCodes: ['effort_host_limited'],
          bestAvailable: { ...hlWrongPick.decisions.systems.bestAvailable, effort: 'medium', hostEfforts: ['low', 'medium', 'high'] }
        };
        const hlWrongPickRejected = await expectMalformed(hlWrongPick);

        // Candidate absent from task rows or with fit===0 in task rows
        const missingTaskRowCand = freshNone();
        missingTaskRowCand.decisions.review = {
          ...missingTaskRowCand.decisions.review,
          best: { model: 'gpt-6.3-astra', provider: 'codex', effort: 'xhigh', confidence: 'compared', evidence: [] },
          bestAvailable: { model: 'gpt-6.3-astra', provider: 'codex', effort: 'xhigh', confidence: 'compared', evidence: [] }
        };
        const missingTaskRowRejected = await expectMalformed(missingTaskRowCand);

        const zeroFitCand = freshNone();
        zeroFitCand.tasks = { ...zeroFitCand.tasks, review: [['claude-opus-5-6', 'xhigh', 0, 1, false]] };
        const zeroFitRejected = await expectMalformed(zeroFitCand);

        const droppedWorkloadRejected = await expectMalformed(freshNone(), 'llm-training');

        const fabricatedDefaultWl = freshNone();
        fabricatedDefaultWl.decisions.code = { ...fabricatedDefaultWl.decisions.code, workload: 'llm-training' };
        const fabricatedDefaultRejected = await expectMalformed(fabricatedDefaultWl, 'none');

        const excludedLeak = buildScopedGuide('llm-training', 'desk-141');
        excludedLeak.tasks = { ...excludedLeak.tasks, code: [['claude-opus-5-6', 'xhigh', 2, 2, true], ...excludedLeak.tasks.code] };
        excludedLeak.decisions.code = {
          ...excludedLeak.decisions.code,
          best: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: [] },
          bestAvailable: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'compared', evidence: [] }
        };
        const excludedCandidateRejected = await expectMalformed(excludedLeak, 'llm-training');

        // 'unverified' (not 'allowed') model in restrictions['llm-training'] ('gemini-4-carbon') must also be rejected
        const unverifiedWlLeak = buildScopedGuide('llm-training', 'desk-141');
        unverifiedWlLeak.tasks = { ...unverifiedWlLeak.tasks, ui: [['gemini-4-carbon', 'high', 2, 0, true]] };
        unverifiedWlLeak.decisions.ui = {
          ...unverifiedWlLeak.decisions.ui,
          status: 'ok',
          hostId: 'desk-141',
          best: { model: 'gemini-4-carbon', provider: 'antigravity', effort: 'high', confidence: 'role-only', evidence: [] },
          bestAvailable: { model: 'gemini-4-carbon', provider: 'antigravity', effort: 'high', confidence: 'role-only', evidence: [] }
        };
        const unverifiedWlCandidateRejected = await expectMalformed(unverifiedWlLeak, 'llm-training');

        const liveV1Rejected = await expectMalformed({ ...v1Hourly, at: Date.now() / 1000 - 5 });

        const missingPolicyVer = freshNone();
        delete missingPolicyVer.decisions.systems.policyVersion;
        const noPolicyRejected = await expectMalformed(missingPolicyVer);

        const okNullAvail = freshNone();
        okNullAvail.decisions.systems = { ...okNullAvail.decisions.systems, bestAvailable: null };
        const okMissingAvailRejected = await expectMalformed(okNullAvail);

        const okNullHost = freshNone();
        okNullHost.decisions.systems = { ...okNullHost.decisions.systems, hostId: null };
        const okMissingDecHostRejected = await expectMalformed(okNullHost);

        const okMissingClientHostRejected = await expectMalformed(freshNone(), 'none', null);

        const okWrongHost = freshNone();
        okWrongHost.decisions.systems = { ...okWrongHost.decisions.systems, hostId: 'pc-other' };
        const okWrongHostRejected = await expectMalformed(okWrongHost);

        await read({});
        const offlineRejected = $('guide-content').hidden && $('guide-status').textContent.includes('No report');

        check.strictLiveV2 = Boolean(
          wrongEffortRejected && mismatchedKnownEffortRejected && unverifiedAvailDowngradeRejected &&
          hlNoArrRejected && hlIncludesPrefRejected && hlWrongPickRejected &&
          missingTaskRowRejected && zeroFitRejected &&
          droppedWorkloadRejected && fabricatedDefaultRejected &&
          excludedCandidateRejected && unverifiedWlCandidateRejected &&
          liveV1Rejected && noPolicyRejected && okMissingAvailRejected &&
          okMissingDecHostRejected && okMissingClientHostRejected && okWrongHostRejected && offlineRejected
        );

        // 8.25. Decision explanation v1 prose, peer-switch top-card stability, rate_coverage null-rate guard, skipped prose, and legacy fallback
        const explainGuide = freshNone();
        explainGuide.models = {
          ...explainGuide.models,
          'gpt-6-luna': { provider: 'codex', rates: [0.1, 0.5] },
          'gemini-helium': { provider: 'gemini', rates: [1.5, 7.5] },
          'claude-unpriced-5-5': { provider: 'claude', rates: null }
        };
        for (const wlKey of ['llm-training', 'llm-pretraining', 'specialized-kernels']) {
          explainGuide.restrictions = {
            ...explainGuide.restrictions,
            [wlKey]: {
              ...explainGuide.restrictions[wlKey],
              'gpt-6-luna': 'allowed',
              'gemini-helium': 'allowed',
              'claude-unpriced-5-5': 'allowed'
            }
          };
        }
        explainGuide.tasks = {
          ...explainGuide.tasks,
          quick: [
            ['gpt-6-luna', 'xhigh', 2, 0, true],
            ['gemini-helium', 'xhigh', 1, 0, true],
            ['claude-unpriced-5-5', 'high', 2, 0, false]
          ]
        };
        explainGuide.decisions = {
          ...explainGuide.decisions,
          quick: {
            schemaVersion: 2, policyVersion: 1, task: 'quick', decisionAtMs: Date.now() - 1000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh', confidence: 'role-only', evidence: [] },
            bestAvailable: { model: 'gpt-6-luna', provider: 'codex', effort: 'xhigh', confidence: 'role-only', evidence: [] },
            reasonCodes: [], excluded: [], skipped: [{ model: 'gpt-7-luna', reason: 'quota' }],
            explanation: {
              v: 1,
              order: ['fit', 'project', 'price4to1', 'net', 'family', 'version', 'id'],
              fresh: { host: 'current', catalog: 'current', rates: 'unknown' },
              change: null,
              peers: [
                {
                  model: 'gemini-helium',
                  decisive: 'fit',
                  basis: ['family_rule', 'provider_speed'],
                  shared: [],
                  project: 'not_requested',
                  confidence: 'limited',
                  missing: ['quick_time', 'corrections', 'subscription_use']
                },
                {
                  model: 'claude-unpriced-5-5',
                  decisive: 'rate_coverage',
                  basis: ['family_rule', 'family_rule'],
                  shared: [],
                  project: 'insufficient',
                  confidence: 'limited',
                  missing: ['quick_time', 'corrections', 'rates', 'project_outcomes', 'subscription_use']
                }
              ]
            }
          }
        };
        await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: explainGuide }))), 'none');
        select(task, 'quick');
        select(peer, 'gemini-helium');
        const topCardRef = dialog.querySelector('[data-guide-slot="best"]');
        const heliumTxt = $('guide-result').textContent;
        const quickApprovedMatch = dialog.querySelectorAll('.guide-model').length === 1 &&
          topCardRef.textContent.includes('GPT-6 Luna') && topCardRef.textContent.includes('Extra high effort') && topCardRef.textContent.split('Available now').length === 2 &&
          heliumTxt.includes('Why Luna over Gemini Helium?') &&
          heliumTxt.includes('THEO gives Luna priority by default for quick tasks. The provider describes Helium as fast.') &&
          heliumTxt.includes("Luna's published input and output rates are each one fifteenth of Helium's.") &&
          heliumTxt.includes('Price breaks ties within a fit level. It did not decide this comparison.') &&
          heliumTxt.includes('Limited confidence.') &&
          heliumTxt.includes('No shared quick-task test establishes which finishes sooner or needs fewer corrections. Subscription usage may differ.') &&
          heliumTxt.includes('Skipped on host: GPT-7 Luna (Quota exhausted on higher-ranked route).') &&
          !/(family_rule|provider_speed|price4to1|rate_coverage|quick_time|subscription_use)/.test(heliumTxt);
        select(peer, 'claude-unpriced-5-5');
        const topCardAfterPeerSwitch = dialog.querySelector('[data-guide-slot="best"]');
        const unpricedTxt = $('guide-result').textContent;
        const peerPinAndNullRateGuard = topCardRef === topCardAfterPeerSwitch &&
          unpricedTxt.includes('Why Luna over Claude Unpriced 5.5?') &&
          unpricedTxt.includes('has published reference rates while') &&
          unpricedTxt.includes('has no verified rate') &&
          !/fifteenth|lower 4:1|cheaper|saves/i.test(unpricedTxt) &&
          !/(family_rule|rate_coverage|project_outcomes)/.test(unpricedTxt);
        check.v2ExplanationAndPeerPin = Boolean(quickApprovedMatch && peerPinAndNullRateGuard);

        // 8.5. Revalidate recommendation provenance against current host, scope, draft/selection, fresh shared choice, and live catalog effort support
        const st141 = window.__theoTestWs.getState();
        const savedProvs141 = st141 ? st141.providers : undefined;
        const savedClCat141 = st141?.claudeModelCatalog;
        try {
          if (st141) {
            st141.providers = {
              ...(st141.providers || {}),
              ...(api.getSignedInProviderAccounts('antigravity').length ? {} : {
                antigravity: {
                  active: true,
                  available: true,
                  account: { email: 'prov141@example.com', available: true, plan: 'Google AI Pro' },
                  accounts: [{
                    id: 'antigravity:prov141@example.com',
                    active: true,
                    available: true,
                    account: { email: 'prov141@example.com', available: true, plan: 'Google AI Pro' },
                    usage: { allLimits: [{ key: 'gemini-weekly', pool: 'gemini', pct: 20, reset: Date.now() + 86400000 }] }
                  }]
                }
              }),
              ...(api.getSignedInProviderAccounts('claude').length ? {} : {
                claude: {
                  active: true,
                  available: true,
                  account: { email: 'cl141@example.com', available: true, plan: 'Claude Max' },
                  accounts: [{
                    id: 'claude:cl141@example.com',
                    active: true,
                    available: true,
                    account: { email: 'cl141@example.com', available: true, plan: 'Claude Max' },
                    usage: { allLimits: [{ key: 'claude-weekly', pct: 25, reset: Date.now() + 86400000 }] }
                  }]
                }
              })
            };
          }
          desk.online = true;
          await read(transportForDesk(desk), 'none');
          composer.value = 'Redesign UI layout — sentinel 141';
          const offeredUi = api.recommendAccountAndModel({ promptText: composer.value });
          const hasOffered = Boolean(offeredUi.recommended && offeredUi.provenance?.hostId === 'desk-141');

          // (a) Draft mutation invalidates cached recommendation
          composer.value = 'Fine tune Llama 3 on support tickets — sentinel 141';
          const rejDraft = api.applyModelRecommendation(offeredUi);
          composer.value = 'Redesign UI layout — sentinel 141';

          // (b) Workload scope change invalidates cached recommendation
          select(pickerWl, 'llm-training');
          const rejScope = api.applyModelRecommendation(offeredUi);
          select(pickerWl, '');

          // (c) Host going offline invalidates cached recommendation
          desk.online = false;
          const rejOffline = api.applyModelRecommendation(offeredUi);
          desk.online = true;

          // (d) Underlying guide refreshing to a different bestAvailable invalidates previously offered suggestion
          await read(transportForDesk(desk), 'none');
          const offeredUi2 = api.recommendAccountAndModel({ promptText: composer.value });
          const shiftedGuide = freshNone();
          shiftedGuide.tasks = {
            ...shiftedGuide.tasks,
            ui: [...shiftedGuide.tasks.ui, ['gemini-4-hydrogen', 'xhigh', 1, 0, false]]
          };
          shiftedGuide.decisions.ui = {
            ...shiftedGuide.decisions.ui,
            bestAvailable: { model: 'gemini-4-hydrogen', provider: 'antigravity', effort: 'xhigh', confidence: 'role-only', evidence: [] }
          };
          await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: shiftedGuide }))), 'none');
          const rejShifted = api.applyModelRecommendation(offeredUi2);

          // (e) Stale catalog: XHigh offered, then effective catalog drops XHigh for same modelId -> must reject instead of retargeting to High
          api.ingestLiveClaudeCatalog({
            updatedAt: Date.now() + 1000,
            activeDefaultModelId: 'claude-opus-5-6',
            models: [
              { modelId: 'claude-opus-5-6', label: 'Claude Opus 5.6', family: 'opus', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'xhigh', inClientPicker: true },
              { modelId: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', family: 'haiku', supportsThinking: false, efforts: ['fixed'], inClientPicker: true }
            ]
          });
          await read(transportForDesk(desk), 'none');
          composer.value = 'Systems architecture migration — sentinel 141';
          const offeredXHigh = api.recommendAccountAndModel({ promptText: composer.value });
          const xhighWasOffered = offeredXHigh.recommended?.modelId === 'claude-opus-5-6' && offeredXHigh.recommended?.effort === 'xhigh';
          api.ingestLiveClaudeCatalog({
            updatedAt: Date.now() + 2000,
            activeDefaultModelId: 'claude-opus-5-6',
            models: [
              { modelId: 'claude-opus-5-6', label: 'Claude Opus 5.6', family: 'opus', efforts: ['low', 'medium', 'high'], supportsXHigh: false, defaultEffort: 'high', inClientPicker: true },
              { modelId: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', family: 'haiku', supportsThinking: false, efforts: ['fixed'], inClientPicker: true }
            ]
          });
          const rejDroppedXHigh = api.applyModelRecommendation(offeredXHigh);
          const rejDirectDroppedXHigh = api.applyModelRecommendation({
            provider: 'claude', accountId: 'claude:cl141@example.com', modelId: 'claude-opus-5-6', effort: 'xhigh'
          });
          const rejProvSpecificEffort = api.applyModelRecommendation({
            provider: 'claude', accountId: 'claude:cl141@example.com', modelId: 'claude-opus-5-6', effort: 'max'
          });

          // Fixed-effort suggestion rejected if catalog changes model to require thinking effort
          const haikuFixedGuide = freshNone();
          haikuFixedGuide.decisions.quick = {
            ...haikuFixedGuide.decisions.quick,
            best: { model: 'claude-haiku-5-5', provider: 'claude', effort: 'fixed', confidence: 'role-only', evidence: ['rates'] },
            bestAvailable: { model: 'claude-haiku-5-5', provider: 'claude', effort: 'fixed', confidence: 'role-only', evidence: ['rates'] },
            reasonCodes: ['fixed_effort']
          };
          await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: haikuFixedGuide }))), 'none');
          const offeredFixed = api.recommendAccountAndModel({ promptText: composer.value, task: 'quick' });
          const fixedWasOffered = offeredFixed.recommended?.modelId === 'claude-haiku-5-5' && offeredFixed.recommended?.effort === '';
          api.ingestLiveClaudeCatalog({
            updatedAt: Date.now() + 3000,
            activeDefaultModelId: 'claude-opus-5-6',
            models: [
              { modelId: 'claude-opus-5-6', label: 'Claude Opus 5.6', family: 'opus', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'xhigh', inClientPicker: true },
              { modelId: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', family: 'haiku', supportsThinking: true, efforts: ['low', 'medium', 'high'], inClientPicker: true }
            ]
          });
          const rejFlippedFixed = api.applyModelRecommendation(offeredFixed);

          // (f) Underlying guide expiring (>120s) invalidates previously offered suggestion
          const expGuide = withHost(v2NoneGuide, 'desk-141', Date.now() - 119350);
          await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: expGuide }))), 'none');
          composer.value = 'Redesign UI layout — sentinel 141';
          const offeredNearExp = api.recommendAccountAndModel({ promptText: composer.value });
          await new Promise(r => setTimeout(r, 750));
          const rejExpired = api.applyModelRecommendation(offeredNearExp);

          check.staleProvenanceGuard = Boolean(
            hasOffered && xhighWasOffered && fixedWasOffered &&
            rejDraft?.applied === false && rejDraft?.staleRecommendation === true && rejDraft?.staleReason === 'draft_changed' &&
            rejScope?.applied === false && rejScope?.staleRecommendation === true && rejScope?.staleReason === 'scope_changed' &&
            rejOffline?.applied === false && rejOffline?.staleRecommendation === true && rejOffline?.staleReason === 'host_offline' &&
            rejShifted?.applied === false && rejShifted?.staleRecommendation === true && rejShifted?.staleReason === 'shared_choice_changed' &&
            rejDroppedXHigh?.applied === false && rejDroppedXHigh?.staleRecommendation === true && rejDroppedXHigh?.staleReason === 'catalog_effort_unsupported' &&
            rejDirectDroppedXHigh?.applied === false && rejDirectDroppedXHigh?.staleRecommendation === true && rejDirectDroppedXHigh?.staleReason === 'catalog_effort_unsupported' &&
            rejProvSpecificEffort?.applied === false && rejProvSpecificEffort?.staleRecommendation === true && rejProvSpecificEffort?.staleReason === 'catalog_effort_unsupported' &&
            rejFlippedFixed?.applied === false && rejFlippedFixed?.staleRecommendation === true && rejFlippedFixed?.staleReason === 'catalog_effort_unsupported' &&
            rejExpired?.applied === false && rejExpired?.staleRecommendation === true && rejExpired?.staleReason === 'guide_expired'
          );
        } finally {
          desk.online = true;
          select(pickerWl, '');
          composer.value = sentinelDraft;
          api.ingestLiveClaudeCatalog(
            savedClCat141 && Array.isArray(savedClCat141.models)
              ? { ...savedClCat141, updatedAt: Date.now() + 5000 }
              : { updatedAt: Date.now() + 5000, models: [] }
          );
          if (st141) st141.providers = savedProvs141;
        }

        // 8.75. Wave 3 guide.health (dates, source condition, unknown counts, scheduler, route directPeers/families/sensitive/presetOnly/presetSensitive/narrow/indirect),
        // actionable vs informational views, why available differs, actual MKA (Climb WSR) label & visual scope caveat, and older-host compatibility
        await read(liveDeskTransport, 'none');
        const olderV2NoHealthClean = $('guide-health-bar')?.hidden === true &&
          $('guide-status').textContent.includes('7 actionable tasks') &&
          $('guide-status').textContent.includes('reference views') &&
          !$('guide-status').textContent.includes('task types');

        const wave3HealthGuide = freshNone();
        wave3HealthGuide.models = {
          ...wave3HealthGuide.models,
          'gemini-helium': { provider: 'gemini', rates: [1.5, 7.5] }
        };
        for (const wlKey of ['llm-training', 'llm-pretraining', 'specialized-kernels']) {
          wave3HealthGuide.restrictions = {
            ...wave3HealthGuide.restrictions,
            [wlKey]: { ...wave3HealthGuide.restrictions[wlKey], 'gemini-helium': 'allowed' }
          };
        }
        wave3HealthGuide.scores = [
          ...wave3HealthGuide.scores,
          ['mka', { 'gemini-helium': 84.4, 'gemini-4-hydrogen': 84.0 }],
          ['video-mme-v2', { 'gemini-helium': 87.5, 'gemini-4-hydrogen': 87.0 }]
        ];
        wave3HealthGuide.tasks = {
          ...wave3HealthGuide.tasks,
          visual: [['gemini-helium', 'xhigh', 2, 2, true], ['gemini-4-hydrogen', 'xhigh', 2, 1, true]],
          quick: [['gpt-7-luna', 'xhigh', 2, 2, true], ['gemini-4-hydrogen', 'xhigh', 2, 1, true], ['claude-haiku-5-5', 'fixed', 2, 1, false]]
        };
        wave3HealthGuide.decisions = {
          ...wave3HealthGuide.decisions,
          visual: {
            schemaVersion: 2, policyVersion: 1, task: 'visual', decisionAtMs: Date.now() - 1000,
            workload: 'none', workloads: [], hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'gemini-helium', provider: 'antigravity', effort: 'xhigh', confidence: 'compared', evidence: ['mka', 'video-mme-v2'] },
            bestAvailable: { model: 'gemini-helium', provider: 'antigravity', effort: 'xhigh', confidence: 'compared', evidence: ['mka', 'video-mme-v2'] },
            reasonCodes: [], excluded: []
          },
          quick: {
            ...wave3HealthGuide.decisions.quick,
            decisionAtMs: Date.now() - 1000,
            skipped: [{ model: 'gpt-7-luna', reason: 'quota' }],
            reasonCodes: [],
            explanation: {
              v: 1,
              order: ['fit', 'project', 'price4to1', 'net', 'family', 'version', 'id'],
              fresh: { host: 'current', catalog: 'current', rates: 'current' },
              change: 'quota',
              peers: [{
                model: 'gemini-4-hydrogen',
                decisive: 'price4to1',
                basis: ['family_rule', 'family_rule'],
                shared: [],
                project: 'not_requested',
                confidence: 'limited',
                missing: ['quick_time', 'corrections', 'subscription_use']
              }]
            }
          }
        };
        wave3HealthGuide.health = {
          v: 1,
          scheduler: { lastRun: nowSec - 180, lastScan: nowSec - 300, status: 'current' },
          sources: {
            tests: { at: nowSec - 100000, mode: 'download', status: 'overdue', rows: 14, unknown: 2, failures: 1 },
            rates: { at: nowSec - 3600, mode: 'download', status: 'current', rows: 28, unknown: 0, failures: 0 },
            google: { at: nowSec - 3600, mode: 'download', status: 'current', rows: 9, unknown: 0, failures: 0 },
            astra: { at: nowSec - 700000, mode: 'static', status: 'review', rows: 6, unknown: 0, failures: 0 },
            anthropic: { at: nowSec - 180000, mode: 'static', status: 'current', rows: 8, unknown: 0, failures: 0 },
            '<img src=x onerror=alert(1)>': { at: nowSec, mode: 'download', status: 'failed', rows: -3, unknown: 99, failures: 5 }
          },
          routes: {
            visual: { leader: ['gemini-helium','xhigh'], previous: ['gemini-4-hydrogen','xhigh'],
              changedAt: nowSec - 75 * 3600, missedRunAt: nowSec - 7200, disagreementAt: nowSec - 3600,
              directPeers: 1, families: 2, sensitive: true, presetOnly: false, presetSensitive: false, narrow: true, indirect: true },
            ui: { directPeers: 0, families: 0, sensitive: false, presetOnly: true, presetSensitive: false, narrow: false, indirect: false },
            quick: { directPeers: 0, families: 1, sensitive: false, presetOnly: true, presetSensitive: true, narrow: false, indirect: false },
            code: { directPeers: 3, families: 3, sensitive: false, presetOnly: false, presetSensitive: false, narrow: false, indirect: false }
          }
        };
        await read(transportForDesk(desk, () => new Response(JSON.stringify({ ok: true, guide: wave3HealthGuide }))), 'none');
        const hBar = $('guide-health-bar');
        const hBarTxt = hBar?.textContent || '';
        const statusHealthTxt = $('guide-status')?.textContent || '';
        const logHtmlTxt = $('guide-log')?.textContent || '';
        const healthSourcesAndCountsOk = Boolean(
          hBar && !hBar.hidden && hBar.classList.contains('is-warn') &&
          $('guide-status').classList.contains('guide-warning') &&
          statusHealthTxt.includes('2 unknown source rows') &&
          statusHealthTxt.includes('Google tests (Overdue (>24h))') &&
          hBarTxt.includes('Hourly job · Current') &&
          hBarTxt.includes('local scan') &&
          hBarTxt.includes('2 unknown rows') &&
          hBarTxt.includes('Google tests (download, Overdue (>24h)') &&
          hBarTxt.includes('OpenAI Astra snapshot (static, Needs review') &&
          logHtmlTxt.includes('14 rows · 2 unknown · 1 failure') &&
          logHtmlTxt.includes('Static snapshot · Needs review') &&
          !dialog.querySelector('img')
        );

        const optgroupLabels = [...task.querySelectorAll('optgroup')].map(g => g.label);
        const optgroupsSeparated = optgroupLabels.includes('Recommendations (actionable)') &&
          optgroupLabels.includes('Workload restrictions (policy)') &&
          optgroupLabels.includes('Published comparisons (informational)');

        select(task, 'visual');
        const visOutTxt = $('guide-result').textContent;
        const visMkaAndSensitivityOk = Boolean(
          dialog.querySelector('[data-guide-scope="actionable"]') &&
          visOutTxt.includes('MKA (Climb WSR)') &&
          !(/\bMka\b/.test(visOutTxt)) &&
          visOutTxt.includes('Video-MME v2') &&
          visOutTxt.includes('Default changed ' + new Date((nowSec - 75 * 3600) * 1000).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})) &&
          /from Gemini 4 Hydrogen .* to Gemini Helium/.test(visOutTxt) &&
          visOutTxt.includes('Hourly gap detected') && visOutTxt.includes('Guide disagreement detected') &&
          visOutTxt.includes('1 direct peer · 2 benchmark families') &&
          visOutTxt.includes('Removing one benchmark family changes the winner.') &&
          visOutTxt.includes('The scores are close, and the top two lack a direct comparison.') &&
          visOutTxt.includes('Neither measures how accurately a model spots defects in your screenshots')
        );

        select(task, 'quick');
        const quickOutTxt = $('guide-result').textContent;
        const quickPresetAndAvailDiffOk = Boolean(
          quickOutTxt.includes('0 direct peers · 1 benchmark family') &&
          quickOutTxt.includes('A task preset sets the order') &&
          quickOutTxt.includes('Benchmark scores alone would put a different model first.') &&
          quickOutTxt.includes('Why available differs:') &&
          quickOutTxt.includes('Gemini 4 Hydrogen (Extra high)') &&
          quickOutTxt.includes('Quota exhausted on higher-ranked route')
        );

        select(task, 'code');
        const codeOutTxt = $('guide-result').textContent;
        const codeStableOk = codeOutTxt.includes('3 direct peers · 3 benchmark families') &&
          codeOutTxt.includes('The same model leads after removing any one benchmark family.');

        select(task, 'mka');
        const mkaBenchTxt = $('guide-result').textContent;
        const mkaInformationalOk = Boolean(
          dialog.querySelector('[data-guide-scope="informational"]') &&
          mkaBenchTxt.includes('Informational benchmark view') &&
          mkaBenchTxt.includes('MKA (Climb WSR)') &&
          mkaBenchTxt.includes('Neither measures how accurately a model spots defects in your screenshots')
        );

        select(task, 'llm-training');
        const policyScopeOk = Boolean(dialog.querySelector('[data-guide-scope="policy"]'));

        // Limited shared file-preview report must never expose local scan timestamp from scheduler
        await read(transportForDesk(desk, u => {
          if (u.pathname === '/api/model-guide') return new Response('Not Found', { status: 404 });
          return new Response(JSON.stringify({ ok: true, content: JSON.stringify(wave3HealthGuide) }));
        }), 'none');
        const sharedStrippedScan = !(($('guide-health-bar')?.textContent || '').includes('local scan')) &&
          !(($('guide-log')?.textContent || '').includes('Last local scan'));

        const healthNoOverflow = $('guide-public').scrollWidth <= $('guide-public').clientWidth + 1;
        check.wave3GuideHealthAndMka = Boolean(
          olderV2NoHealthClean && healthSourcesAndCountsOk && optgroupsSeparated &&
          visMkaAndSensitivityOk && quickPresetAndAvailDiffOk && codeStableOk &&
          mkaInformationalOk && policyScopeOk && sharedStrippedScan && healthNoOverflow
        );

        // 8.85. Wave 3 opt-in draft task+difficulty assignment (default blank, zero inference, both required, anti-bleed across sessions/parents/cleared prompts)
        const prefs141 = api.getPrefs();
        const savedSelTid = prefs141?.selectedThreadId;
        const savedCompMode = prefs141?.composerMode;
        const hadParentKey = Boolean(prefs141 && Object.hasOwn(prefs141, 'newSessionParentId'));
        const savedParentId = prefs141?.newSessionParentId;
        try {
          if (pickerPop.hidden) $('composer-model-btn').click();
          composer.value = 'Implement OAuth PKCE callback handler and unit tests — sentinel 141';
          select(pickerTask, 'code');
          if (prefs141) {
            prefs141.selectedThreadId = '__new__';
            prefs141.composerMode = 'new-antigravity';
            prefs141.newSessionParentId = '';
          }
          read.clearEvaluationAssignment?.();
          api.renderModelPickerPopover('antigravity', api.getEffectiveSessionModelConfig(null, 'antigravity', true));
          const evalWrap = $('picker-eval-assignment');
          const dTask = $('draft-eval-task');
          const dComp = $('draft-eval-complexity');
          const dClear = $('draft-eval-clear');

          // Picker 'Rank for' infers 'code', while opt-in draft task+difficulty stay blank and return null
          const defaultBlankNoInference = Boolean(
            evalWrap && !evalWrap.hidden &&
            pickerTask.value === 'code' &&
            dTask.value === '' && dComp.value === '' &&
            read.readEvaluationAssignment() === null
          );

          // Choosing only one field returns null
          select(dTask, 'code');
          const onlyTaskNull = read.readEvaluationAssignment() === null && !dClear.hidden;
          select(dTask, '');
          select(dComp, 'high');
          const onlyCompNull = read.readEvaluationAssignment() === null;

          // Choosing both explicitly returns { v: 1, task, complexity }
          select(dTask, 'systems');
          const bothSetVal = read.readEvaluationAssignment();
          const bothExplicitOk = bothSetVal?.v === 1 && bothSetVal?.task === 'systems' && bothSetVal?.complexity === 'high';

          // Mobile / desktop responsive geometry with #picker-eval-assignment visible
          const evalPickerFit = pickerPop.scrollWidth <= pickerPop.clientWidth + 1 &&
            (window.innerWidth > 480 || (
              Math.round(dTask.getBoundingClientRect().height) >= 44 &&
              Math.round(dComp.getBoundingClientRect().height) >= 44 &&
              parseFloat(getComputedStyle(dTask).fontSize) >= 16
            ));

          // Clearing typed composer prompt clears opt-in assignment on next picker sync (prevents prompt bleed without mutating saved drafts)
          composer.value = '';
          api.renderModelPickerRecommendation();
          const clearedOnEmptyPrompt = read.readEvaluationAssignment() === null && dTask.value === '' && dComp.value === '';

          // Re-set on new prompt, then link under a parent -> suppressed & cleared
          composer.value = 'Independent task before parent link';
          select(dTask, 'review');
          select(dComp, 'medium');
          const beforeParentOk = read.readEvaluationAssignment()?.task === 'review';
          if (prefs141) prefs141.newSessionParentId = 'parent-root-141';
          const linkedDraftCleared = read.readEvaluationAssignment() === null && dTask.value === '' && dComp.value === '' && evalWrap.hidden;
          if (prefs141) prefs141.newSessionParentId = '';

          // Re-set on unlinked new draft, then switch to an existing session -> suppressed & cleared (prevents session bleed)
          api.renderModelPickerPopover('antigravity', api.getEffectiveSessionModelConfig(null, 'antigravity', true));
          select(dTask, 'ui');
          select(dComp, 'low');
          const beforeSwitchOk = read.readEvaluationAssignment()?.task === 'ui';
          if (prefs141) {
            prefs141.composerMode = 'reply';
            prefs141.selectedThreadId = 'existing-thread-141';
          }
          const sessionSwitchCleared = read.readEvaluationAssignment() === null && dTask.value === '' && dComp.value === '' && evalWrap.hidden;

          // Returning to a fresh new draft remains blank
          if (prefs141) {
            prefs141.composerMode = 'new-antigravity';
            prefs141.selectedThreadId = '__new__';
          }
          api.renderModelPickerPopover('antigravity', api.getEffectiveSessionModelConfig(null, 'antigravity', true));
          const freshDraftBlankAfterReturn = read.readEvaluationAssignment() === null && dTask.value === '' && dComp.value === '' && !evalWrap.hidden;

          // Explicit Clear button resets selections
          select(dTask, 'quick');
          select(dComp, 'low');
          dClear.click();
          const clearBtnWorked = read.readEvaluationAssignment() === null && dTask.value === '' && dComp.value === '' && dClear.hidden;

          check.wave3OptInEvaluationAssignment = Boolean(
            defaultBlankNoInference && onlyTaskNull && onlyCompNull && bothExplicitOk &&
            evalPickerFit && clearedOnEmptyPrompt && beforeParentOk && linkedDraftCleared &&
            beforeSwitchOk && sessionSwitchCleared && freshDraftBlankAfterReturn && clearBtnWorked
          );
        } finally {
          read.clearEvaluationAssignment?.();
          if (prefs141) {
            prefs141.selectedThreadId = savedSelTid;
            prefs141.composerMode = savedCompMode;
            if (hadParentKey) prefs141.newSessionParentId = savedParentId;
            else delete prefs141.newSessionParentId;
          }
          composer.value = sentinelDraft;
          api.renderModelPickerRecommendation();
        }

        // 9. Non-mutation of draft, model, account, and storage
        check.draftPreserved = composer.value === sentinelDraft &&
          ($('composer-model-label')?.textContent || '') === beforeModel &&
          ($('composer-account-btn')?.textContent || '') === beforeAcct &&
          localStorage.getItem('theo_remote_prefs_v1') === beforePrefs &&
          localStorage.getItem('theo_composer_drafts_v1') === beforeDrafts;

        return check;
      } finally {
        composer.value = origDraft;
        if (pickerWl) select(pickerWl, '');
        if (dialog.open) dialog.close();
        if (!pickerPop.hidden) $('btn-close-model-picker')?.click();
        if (prevActivePane && prevActivePane !== 'chat') {
          document.querySelector('.dock-btn[data-tab="' + prevActivePane + '"]')?.click();
        }
        if (prevPinnedNav === null) sessionStorage.removeItem('theo_pinned_nav_v1');
        else sessionStorage.setItem('theo_pinned_nav_v1', prevPinnedNav);
      }
    })()`);
    for (const k of [
      'open', 'v2Endpoint', 'v2Status', 'noParallelPickerEngine', 'v2Systems', 'v2QuickQuota',
      'v2VisualUiReason', 'v2ScopedWorkloads', 'v2Restrictions', 'v2Benchmarks',
      'pickerShared', 'responsiveLayout', 'trainingDraftGuard', 'wsHostAndOffline',
      'limitedV2NeverVerified', 'legacyHourlyFallback', 'freshnessRules',
      'v2HostLimitedEffort', 'strictLiveV2', 'v2ExplanationAndPeerPin',
      'staleProvenanceGuard', 'wave3GuideHealthAndMka', 'wave3OptInEvaluationAssignment', 'draftPreserved'
    ]) {
      assert.strictEqual(result[k], true, '#141 model guide ' + k + ': ' + JSON.stringify(result));
    }
    console.log('[PASS] Adversarial #141: model guide compares host evidence and preserves the draft');
  }
};
