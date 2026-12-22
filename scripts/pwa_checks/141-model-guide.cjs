'use strict';

// Adversarial #141: shared v2/v1 model guide and picker decisions across transports and viewports without mutating a session or draft.
module.exports = {
  async run({ assert, evalJs }) {
    const result = await evalJs(`(async () => {
      const read = window.__theoTestWs.readModelGuide;
      const $ = id => document.getElementById(id);
      const dialog = $('model-guide');
      const task = $('guide-task');
      const peer = $('guide-peer');
      const pickerPop = $('model-picker-popover');
      const pickerTask = $('picker-task');
      const pickerRank = $('picker-ranking');
      const pickerDec = $('picker-decision');
      const composer = $('composer-input');
      const prevActivePane = document.querySelector('.view-pane.active')?.dataset?.view || '';
      const prevPinnedNav = sessionStorage.getItem('theo_pinned_nav_v1');
      if (!$('view-chat')?.classList.contains('active')) {
        document.querySelector('.dock-btn[data-tab="chat"]')?.click();
      }
      window.dispatchEvent(new Event('resize'));
      const origDraft = composer.value;
      const sentinelDraft = 'Draft sentinel 141 — must never leave client or mutate';
      composer.value = sentinelDraft;
      const beforeModel = $('composer-model-label')?.textContent || '';
      const beforeAcct = $('composer-account-btn')?.textContent || '';
      const beforePrefs = localStorage.getItem('theo_remote_prefs_v1');
      const beforeDrafts = localStorage.getItem('theo_composer_drafts_v1');

      const nowSec = Math.floor(Date.now() / 1000);
      const nowMs = Date.now();
      const v2Guide = {
        version: 1,
        decisionVersion: 2,
        policyVersion: 1,
        hostId: 'desk-141',
        catalogRevision: 'sample-a',
        evidenceRevision: 'sample-e',
        at: nowSec - 30,
        missing: [],
        gaps: [],
        checked: { google: nowSec - 60, rates: nowSec - 60, tests: nowSec - 60 },
        changes: [{ at: nowSec - 120, added: ['<img src=x onerror=alert(1)>'], absent: [] }],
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
          code: [['gpt-6.3-astra', 'high', 2, 2, true], ['gemini-4-carbon', 'high', 2, 1, false]],
          visual: [['gpt-6.1-terra', 'xhigh', 2, 2, true], ['gemini-4-carbon', 'high', 2, 1, true]],
          ui: [['gemini-4-carbon', 'high', 2, 0, true], ['claude-opus-5-6', 'xhigh', 1, 0, false]],
          quick: [['gpt-7-luna', 'xhigh', 2, 2, true], ['gemini-4-hydrogen', 'xhigh', 2, 1, true], ['claude-haiku-5-5', 'fixed', 2, 1, false]],
          reason: [['gpt-6.3-astra', 'xhigh', 2, 2, true], ['claude-opus-5-6', 'xhigh', 2, 1, true]],
          review: []
        },
        decisions: {
          systems: {
            schemaVersion: 2, policyVersion: 1, task: 'systems', decisionAtMs: nowMs - 5000,
            workload: 'none', hostId: 'desk-141', catalogRevision: 'sample-a', evidenceRevision: 'sample-e',
            status: 'ok',
            best: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'high', evidence: ['frontiercode-2-0-main-anthropic'] },
            bestAvailable: { model: 'claude-opus-5-6', provider: 'claude', effort: 'xhigh', confidence: 'high', evidence: ['frontiercode-2-0-main-anthropic'] },
            reasonCodes: ['quality_order'], excluded: []
          },
          code: {
            schemaVersion: 2, policyVersion: 1, task: 'code', decisionAtMs: nowMs - 5000,
            workload: 'llm-training', hostId: 'desk-141', status: 'ok',
            best: { model: 'gpt-6.3-astra', provider: 'codex', effort: 'high', confidence: 'high', evidence: ['frontiercode-2-0-main-anthropic'] },
            bestAvailable: { model: 'gpt-6.3-astra', provider: 'codex', effort: 'high', confidence: 'high', evidence: ['frontiercode-2-0-main-anthropic'] },
            reasonCodes: ['highest_supported_effort'],
            excluded: [{ model: 'claude-opus-5-6', reason: 'llm-training' }]
          },
          visual: {
            schemaVersion: 2, policyVersion: 1, task: 'visual', decisionAtMs: nowMs - 5000,
            workload: 'none', hostId: 'desk-141', status: 'ok',
            best: { model: 'gpt-6.1-terra', provider: 'codex', effort: 'xhigh', confidence: 'medium', evidence: ['osworld-verified-anthropic'] },
            bestAvailable: { model: 'gpt-6.1-terra', provider: 'codex', effort: 'xhigh', confidence: 'medium', evidence: ['osworld-verified-anthropic'] },
            reasonCodes: [], excluded: []
          },
          ui: {
            schemaVersion: 2, policyVersion: 1, task: 'ui', decisionAtMs: nowMs - 5000,
            workload: 'none', hostId: 'desk-141', status: 'ok',
            best: { model: 'gemini-4-carbon', provider: 'antigravity', effort: 'high', confidence: 'role_only', evidence: ['role_fit'] },
            bestAvailable: { model: 'gemini-4-carbon', provider: 'antigravity', effort: 'high', confidence: 'role_only', evidence: ['role_fit'] },
            reasonCodes: ['role_only'], excluded: []
          },
          quick: {
            schemaVersion: 2, policyVersion: 1, task: 'quick', decisionAtMs: nowMs - 5000,
            workload: 'none', hostId: 'desk-141', status: 'ok',
            best: { model: 'gpt-7-luna', provider: 'codex', effort: 'xhigh', confidence: 'high', evidence: ['rates'] },
            bestAvailable: { model: 'gemini-4-hydrogen', provider: 'antigravity', effort: 'xhigh', confidence: 'high', evidence: ['rates'] },
            reasonCodes: ['quota'], excluded: []
          },
          reason: {
            schemaVersion: 2, policyVersion: 1, task: 'reason', decisionAtMs: nowMs - 5000,
            workload: 'none', hostId: 'desk-141', status: 'unverified',
            best: { model: 'gpt-6.3-astra', provider: 'codex', effort: 'xhigh', confidence: 'high', evidence: ['hle-diamond-anthropic'] },
            bestAvailable: null,
            reasonCodes: ['unverified'], excluded: []
          },
          review: {
            schemaVersion: 2, policyVersion: 1, task: 'review', decisionAtMs: nowMs - 5000,
            workload: 'specialized-kernels', hostId: 'desk-141', status: 'blocked',
            best: null, bestAvailable: null,
            reasonCodes: ['restricted'],
            excluded: [{ model: 'claude-opus-5-6', reason: 'restricted' }]
          }
        },
        restrictions: {
          'llm-training': {
            'claude-opus-5-6': 'excluded',
            'gpt-6.3-astra': 'allowed',
            'gemini-4-carbon': 'unverified'
          },
          'llm-pretraining': {
            'claude-opus-5-6': 'excluded',
            'gpt-6.3-astra': 'allowed'
          },
          'specialized-kernels': {
            'claude-opus-5-6': 'excluded',
            'gemini-4-carbon': 'unverified'
          }
        },
        scores: [
          ['frontiercode-2-0-main-anthropic', { 'claude-opus-5-6': 90, 'gpt-6.3-astra': 70 }],
          ['terminal-bench-science-0-1', { 'gpt-6.3-astra': 66, 'gemini-4-carbon': 63 }],
          ['terminal-bench-4-1', { 'claude-opus-5-6': 74, 'gpt-6.3-astra': 71 }],
          ['osworld-verified-anthropic', { 'gpt-6.1-terra': 72, 'gemini-4-carbon': 70 }],
          ['hle-diamond-anthropic', { 'gpt-6.3-astra': 51, 'claude-opus-5-6': 49 }]
        ]
      };

      const v1Legacy = {
        version: 1,
        at: nowSec - 20,
        missing: [],
        gaps: [],
        checked: {},
        changes: [],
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
      const check = {};
      try {
        if (pickerPop.hidden) $('composer-model-btn').click();
        document.querySelector('#model-picker-popover [data-model-guide]').click();
        check.open = dialog.open && Boolean(document.querySelector('#acct-details-modal [data-model-guide]'));

        // 1. Primary local v2 endpoint (/api/model-guide) with zero draft leakage
        let requestedUrl = '';
        await read({
          connMode: 'local',
          localBridgeBase: location.origin,
          localWsDevice: { id: 'desk-141', name: 'Desk 141', online: true },
          authFetchLocal: async (url, init) => {
            requestedUrl = String(url);
            if (requestedUrl.includes('sentinel') || init?.body) throw new Error('Draft leaked');
            return new Response(JSON.stringify({ ok: true, guide: v2Guide }));
          }
        });
        const parsedUrl = new URL(requestedUrl);
        check.v2Endpoint = parsedUrl.pathname === '/api/model-guide' && parsedUrl.search === '';
        check.v2Status = $('guide-status').textContent.includes('Live guide') &&
          $('guide-status').textContent.includes('Desk 141') &&
          !$('guide-status').textContent.includes('Limited') &&
          !dialog.querySelector('img');

        // 2. Visible v2 Two-Output answers in #model-guide across tasks, restrictions & benchmarks
        select(task, 'systems');
        const sysBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        const sysAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        check.v2Systems = sysBest.includes('Claude Opus 5.6') && sysBest.includes('Extra high effort') &&
          sysBest.includes('High confidence') && sysAvail.includes('Matches best') &&
          sysAvail.includes('Available now on Desk 141') &&
          $('guide-result').textContent.includes('GPT-6.3 Astra') &&
          $('guide-result').textContent.includes('90%');

        select(task, 'quick');
        const quickBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        const quickAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        check.v2QuickQuota = quickBest.includes('GPT-7 Luna') && quickBest.includes('Extra high effort') &&
          quickAvail.includes('Availability change') && quickAvail.includes('Gemini 4 Hydrogen') &&
          quickAvail.includes('Extra high effort') && quickAvail.includes('Quota exhausted');

        select(task, 'code');
        const codeTxt = $('guide-result').textContent;
        check.v2CodeExcluded = codeTxt.includes('GPT-6.3 Astra') && codeTxt.includes('High effort') &&
          codeTxt.includes('LLM training') && codeTxt.includes('Excluded options (1)') &&
          codeTxt.includes('Claude Opus 5.6');

        select(task, 'visual');
        const visBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        select(task, 'ui');
        const uiBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        check.v2VisualUi = visBest.includes('GPT-6.1 Terra') && visBest.includes('Extra high effort') &&
          uiBest.includes('Gemini 4 Carbon') && uiBest.includes('High effort') && uiBest.includes('Role-based fit');

        select(task, 'reason');
        const reasonAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        select(task, 'review');
        const revBest = dialog.querySelector('[data-guide-slot="best"]')?.textContent || '';
        const revAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        check.v2UnverifiedBlocked = reasonAvail.includes('Availability unverified') &&
          revBest.includes('No eligible model') && revAvail.includes('No eligible route') &&
          revAvail.includes('Restricted by workload policy');

        // Workload view reads shared restrictions object (allowed / excluded / unverified)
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

        // 3. Shared decision visible in #model-picker-popover + responsive phone (375) & desktop (1440) geometry
        select(task, 'quick');
        if (pickerPop.hidden) $('composer-model-btn').click();
        select(pickerTask, 'quick');
        const pickerDecText = pickerDec?.textContent || '';
        check.pickerShared = !pickerRank.hidden && !pickerDec.hidden &&
          $('picker-rank-status').textContent.includes('Desk 141') &&
          $('picker-rank-status').textContent.includes('Live') &&
          pickerDecText.includes('Quick tasks') &&
          pickerDecText.includes('GPT-7 Luna') &&
          pickerDecText.includes('Gemini 4 Hydrogen') &&
          pickerDecText.includes('Quota exhausted');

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
              parseFloat(getComputedStyle(pickerTask).fontSize) >= 16)
          : (Math.abs(bestBox.top - availBox.top) <= 2 && availBox.left >= bestBox.right);
        check.responsiveLayout = Boolean(noOverflow && layoutFit);

        // 4. Remote WS getModelGuide binds strictly to intended host (never Promise.any across other online PCs)
        const wsTargets = [];
        const boundGuide = { ...v2Guide, hostId: 'pc-b', decisions: { ...v2Guide.decisions, quick: { ...v2Guide.decisions.quick, hostId: 'pc-b' }, systems: { ...v2Guide.decisions.systems, hostId: 'pc-b' }, code: { ...v2Guide.decisions.code, hostId: 'pc-b' }, visual: { ...v2Guide.decisions.visual, hostId: 'pc-b' }, ui: { ...v2Guide.decisions.ui, hostId: 'pc-b' }, reason: { ...v2Guide.decisions.reason, hostId: 'pc-b' }, review: { ...v2Guide.decisions.review, hostId: 'pc-b' } } };
        await read({
          prefs: { selectedDeviceFilter: 'pc-b' },
          edgeWsAuthed: true,
          edgeWs: { readyState: 1 },
          getUnifiedFleetDevices: () => [
            { id: 'pc-a', online: true, name: 'Wrong Desk' },
            { id: 'pc-b', online: true, name: 'Bound Desk' }
          ],
          sendWsRpc: async (_, msg) => {
            wsTargets.push([msg.targetDeviceId, msg.cmd?.type]);
            return { result: { ok: true, guide: boundGuide } };
          }
        });
        check.wsHostBound = wsTargets.length === 1 && wsTargets[0][0] === 'pc-b' &&
          wsTargets[0][1] === 'getModelGuide' && $('guide-status').textContent.includes('Bound Desk');

        // 5. Legacy older-host fallback (404 / unsupported getModelGuide -> file-preview labeled Limited)
        let legacyPreviewPath = '';
        await read({
          connMode: 'local',
          localBridgeBase: location.origin,
          localWsDevice: { id: 'old-pc', name: 'Older Desk', online: true },
          authFetchLocal: async url => {
            const u = new URL(url);
            if (u.pathname === '/api/model-guide') return new Response('Not Found', { status: 404 });
            legacyPreviewPath = u.searchParams.get('path') || '';
            return new Response(JSON.stringify({ ok: true, content: JSON.stringify(v1Legacy) }));
          }
        });
        select(task, 'ui');
        const legacyAvail = dialog.querySelector('[data-guide-slot="available"]')?.textContent || '';
        check.legacyFallback = legacyPreviewPath === 'Reports/theo-models/current.json' &&
          $('guide-status').textContent.includes('Limited (legacy host)') &&
          $('guide-status').textContent.includes('Older Desk') &&
          dialog.querySelector('[data-guide-slot="best"]').textContent.includes('Gemini 9 Test') &&
          legacyAvail.includes('Availability unverified') &&
          $('picker-rank-status').textContent.includes('Limited');

        // 6. Expired (>120s) host availability facts downgrade bestAvailable to unverified
        const expiredFactsGuide = {
          ...v2Guide,
          at: nowSec - 10,
          decisions: {
            ...v2Guide.decisions,
            systems: { ...v2Guide.decisions.systems, decisionAtMs: nowMs - 180000 }
          }
        };
        await read({
          connMode: 'local',
          localBridgeBase: location.origin,
          localWsDevice: { id: 'desk-141', name: 'Desk 141', online: true },
          authFetchLocal: async () => new Response(JSON.stringify({ ok: true, guide: expiredFactsGuide }))
        });
        select(task, 'systems');
        check.staleHostFacts = dialog.querySelector('[data-guide-slot="available"]').textContent.includes('Availability unverified') &&
          dialog.querySelector('[data-guide-slot="available"]').textContent.includes('expired');

        // 7. Reject stale (>2h) snapshot, malformed v2 payload, wrong hostId, and offline/ok:false
        await read({
          connMode: 'local',
          localBridgeBase: location.origin,
          authFetchLocal: async () => new Response(JSON.stringify({ ok: true, guide: { ...v2Guide, at: nowSec - 10000 } }))
        });
        const staleRejected = $('guide-content').hidden && pickerRank.hidden &&
          $('guide-status').textContent.includes('Outdated');

        await read({
          connMode: 'local',
          localBridgeBase: location.origin,
          authFetchLocal: async () => new Response(JSON.stringify({ ok: true, guide: { ...v2Guide, decisions: 'bad' } }))
        });
        const malformedRejected = $('guide-content').hidden && pickerRank.hidden &&
          $('guide-status').textContent.includes('Invalid');

        await read({
          prefs: { selectedDeviceFilter: 'pc-b' },
          edgeWsAuthed: true,
          edgeWs: { readyState: 1 },
          getUnifiedFleetDevices: () => [{ id: 'pc-b', online: true, name: 'Bound Desk' }],
          sendWsRpc: async () => ({ result: { ok: true, guide: { ...v2Guide, hostId: 'pc-other' } } })
        });
        const wrongHostRejected = $('guide-content').hidden && $('guide-status').textContent.includes('Invalid');

        await read({});
        const offlineRejected = $('guide-content').hidden && $('guide-status').textContent.includes('No report');
        check.rejections = Boolean(staleRejected && malformedRejected && wrongHostRejected && offlineRejected);

        // 8. Non-mutation of draft, model, account, and storage
        check.draftPreserved = composer.value === sentinelDraft &&
          ($('composer-model-label')?.textContent || '') === beforeModel &&
          ($('composer-account-btn')?.textContent || '') === beforeAcct &&
          localStorage.getItem('theo_remote_prefs_v1') === beforePrefs &&
          localStorage.getItem('theo_composer_drafts_v1') === beforeDrafts;

        return check;
      } finally {
        composer.value = origDraft;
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
      'open', 'v2Endpoint', 'v2Status', 'v2Systems', 'v2QuickQuota', 'v2CodeExcluded',
      'v2VisualUi', 'v2UnverifiedBlocked', 'v2Restrictions', 'v2Benchmarks',
      'pickerShared', 'responsiveLayout', 'wsHostBound', 'legacyFallback',
      'staleHostFacts', 'rejections', 'draftPreserved'
    ]) {
      assert.strictEqual(result[k], true, '#141 model guide ' + k + ': ' + JSON.stringify(result));
    }
    console.log('[PASS] Adversarial #141: model guide compares host evidence and preserves the draft');
  }
};
