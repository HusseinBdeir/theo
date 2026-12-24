'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { openGateBrowserSession, openIsolatedPageTarget } = require('../scripts/_gate_browser.cjs');

// Shared Contract v1 isolated headless browser suite for Linked chat vs Planned worker.
// All network is blocked via CDP Network.setBlockedURLs; index.html loads locally and talks only to an
// in-memory synthetic Hub WebSocket with disposable synthetic fixtures. Zero live sends or external state.
function createSyntheticHubHarness() {
  return function installSyntheticHub(bootSpec) {
    window.__hubFailures = [];
    window.addEventListener('error', (e) => window.__hubFailures.push(e.error?.stack || e.message));
    window.addEventListener('unhandledrejection', (e) =>
      window.__hubFailures.push(e.reason?.stack || String(e.reason))
    );
    window.__THEO_ALLOW_MOCK_WS = true;
    window.__THEO_MOCK_BRIDGE_TOKEN = 'synth-link-v1';

    const stateKey = '__synth_hub_store_v1';
    const savedHub = sessionStorage.getItem(stateKey);
    const device = {
      id: 'pc-synth-v1',
      name: 'Synth Workstation',
      online: true,
      capabilities: ['codex']
    };
    const now = Date.now();

    const makeCatalog = (models) => ({
      updatedAt: now,
      models
    });
    const baseProviders = {
      claude: {
        signedIn: true,
        active: true,
        email: 'claude@example.com',
        accounts: [
          {
            id: 'claude:synth',
            displayName: 'Claude Synth',
            email: 'claude@example.com',
            active: true,
            eligible: true,
            hasCredential: true,
            account: { available: true, signedOut: false },
            usage: { at: now, limits: [{ key: '5hr', label: '5h', pct: 18 }] }
          },
          {
            id: 'claude:secondary',
            displayName: 'Claude Secondary',
            email: 'claude2@example.com',
            active: false,
            eligible: true,
            hasCredential: true,
            account: { available: true, signedOut: false },
            usage: { at: now, limits: [{ key: '5hr', label: '5h', pct: 7 }] }
          }
        ]
      },
      antigravity: {
        signedIn: true,
        active: true,
        email: 'agy@example.com',
        accounts: [
          {
            id: 'antigravity:synth',
            displayName: 'Antigravity Synth',
            email: 'agy@example.com',
            active: true,
            eligible: true,
            hasCredential: true,
            account: { available: true, signedOut: false },
            usage: { at: now, limits: [{ key: '5hr', label: '5h', pct: 12 }] }
          }
        ]
      },
      codex: {
        signedIn: true,
        active: true,
        email: 'codex@example.com',
        accounts: [
          {
            id: 'codex:synth',
            displayName: 'Codex Synth',
            email: 'codex@example.com',
            active: true,
            eligible: true,
            hasCredential: true,
            account: { available: true, signedOut: false },
            usage: { at: now, limits: [{ key: '5hr', label: '5h', pct: 9 }] }
          }
        ]
      }
    };

    const initialStore = savedHub
      ? JSON.parse(savedHub)
      : {
          seq: 0,
          rollbackOldHub: false,
          toolFreeUnavailable: false,
          holdNextDelivery: false,
          holdReceiptOnlyNext: false,
          extraDevices: [],
          workerRegistrations: 0,
          workerLaunches: 0,
          planMutations: 0,
          sentCommands: [],
          statusChecks: [],
          deliveries: {},
          rows: [
            {
              id: 'root',
              provider: 'claude',
              title: 'Release rollout plan',
              folder: 'theo',
              group: 'grp-rollout',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 50000,
              updatedAt: now - 50000,
              open: true,
              linkedChatV1: true,
              planReview: 'Recheck the plan before execution'
            },
            {
              id: 'child-a',
              provider: 'claude',
              title: 'Live response diagnostics',
              folder: 'theo',
              group: 'grp-rollout',
              parentId: 'root',
              parentUpdatedAt: now - 40000,
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 40000,
              updatedAt: now - 40000,
              open: true
            },
            {
              id: 'child-b',
              provider: 'claude',
              title: 'Canary deployment log',
              folder: 'theo',
              group: 'grp-rollout',
              parentId: 'root',
              parentUpdatedAt: now - 30000,
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 30000,
              updatedAt: now - 30000
            },
            {
              id: 'legacy-root',
              provider: 'claude',
              title: 'Older Hub checked plan',
              folder: 'theo',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 25000,
              updatedAt: now - 25000,
              open: true,
              planReview: 'Recheck the plan before execution'
            },
            {
              id: 'current-root',
              provider: 'claude',
              title: 'Current verified wave plan',
              folder: 'theo',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 20000,
              updatedAt: now - 20000,
              open: true,
              linkedChatV1: true,
              planReview: 'Planning checks passed 11/11 \u00b7 Execution verification pending'
            },
            {
              id: 'plain-root',
              provider: 'claude',
              title: 'Ordinary notes thread',
              planReview: 'Draft \u00b7 missing planning checks or verified link',
              folder: 'theo',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 15000,
              updatedAt: now - 15000,
              open: true
            },
            {
              id: 'ordinary-root',
              provider: 'claude',
              title: 'Ordinary family root',
              folder: 'theo',
              group: 'grp-rollout',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 14000,
              updatedAt: now - 14000,
              open: true
            },
            {
              id: 'checked-child',
              provider: 'claude',
              title: 'Child owning checked plan',
              folder: 'theo',
              group: 'grp-rollout',
              parentId: 'ordinary-root',
              parentUpdatedAt: now - 13000,
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 13000,
              updatedAt: now - 13000,
              open: true,
              linkedChatV1: true,
              planReview: 'Recheck the plan before execution'
            },
            {
              id: 'mixed-legacy-child',
              provider: 'claude',
              title: 'Child owning older Hub plan',
              folder: 'theo',
              group: 'grp-rollout',
              parentId: 'ordinary-root',
              parentUpdatedAt: now - 12000,
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 12000,
              updatedAt: now - 12000,
              planReview: 'Recheck the plan before execution'
            },
            {
              id: 'codex-plan-root',
              provider: 'codex',
              readOnly: false,
              title: 'Codex rollout plan',
              folder: 'theo',
              group: 'grp-rollout',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 11000,
              updatedAt: now - 11000,
              open: true,
              linkedChatV1: true,
              planReview: 'Recheck the plan before execution'
            },
            {
              id: 'codex-diag-child',
              provider: 'codex',
              readOnly: false,
              title: 'Codex live diagnostics',
              folder: 'theo',
              group: 'grp-rollout',
              parentId: 'codex-plan-root',
              parentUpdatedAt: now - 10500,
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 10500,
              updatedAt: now - 10500,
              open: true
            },
            {
              id: 'codex-plain-root',
              provider: 'codex',
              readOnly: false,
              title: 'Codex ordinary investigation',
              folder: 'theo',
              status: 'idle',
              deviceId: device.id,
              deviceName: device.name,
              at: now - 10000,
              updatedAt: now - 10000,
              open: true
            }
          ],
          threads: {
            root: {
              id: 'root',
              provider: 'claude',
              title: 'Release rollout plan',
              folder: 'theo',
              messages: [
                { id: 'm-root-1', role: 'user', text: 'Draft multi-wave release plan', createdAt: new Date(now - 60000).toISOString() },
                { id: 'm-root-2', role: 'assistant', text: '# Release rollout plan\nRoot sentinel 900. Wave 1 and Wave 2 checked by older Hub.\n\n**Suggestions (not built):**\n1. Correct the title. Impact: Moderate. Timing: Now. Build: S (header)\n2. Check spacing. Impact: Moderate. Timing: Now. Build: S (header)\n\nRecommended grouping: Session A = #1 + #2.\n', createdAt: new Date(now - 55000).toISOString() }
              ]
            },
            'child-a': {
              id: 'child-a',
              provider: 'claude',
              title: 'Live response diagnostics',
              folder: 'theo',
              messages: [
                { id: 'm-ca-1', role: 'user', text: 'Check build status', createdAt: new Date(now - 45000).toISOString() },
                { id: 'm-ca-2', role: 'assistant', text: 'Build 901 merged. No deployment evidence.', createdAt: new Date(now - 40000).toISOString() }
              ]
            },
            'child-b': {
              id: 'child-b',
              provider: 'claude',
              title: 'Canary deployment log',
              folder: 'theo',
              messages: [
                { id: 'm-cb-1', role: 'user', text: 'Deploy canary', createdAt: new Date(now - 35000).toISOString() },
                { id: 'm-cb-2', role: 'assistant', text: 'Build 902 deployed', createdAt: new Date(now - 30000).toISOString() }
              ]
            },
            'legacy-root': {
              id: 'legacy-root',
              provider: 'claude',
              title: 'Older Hub checked plan',
              folder: 'theo',
              messages: [
                { id: 'm-lr-1', role: 'assistant', text: '# Older Hub Plan', createdAt: new Date(now - 25000).toISOString() }
              ]
            },
            'current-root': {
              id: 'current-root',
              provider: 'claude',
              title: 'Current verified wave plan',
              folder: 'theo',
              messages: [
                { id: 'm-cr-1', role: 'assistant', text: '# Current Plan\nPlanning checks passed 11/11.', createdAt: new Date(now - 20000).toISOString() }
              ]
            },
            'plain-root': {
              id: 'plain-root',
              provider: 'claude',
              title: 'Ordinary notes thread',
              folder: 'theo',
              messages: [
                { id: 'm-pr-1', role: 'assistant', text: 'Plain notes with no plan.', createdAt: new Date(now - 15000).toISOString() }
              ]
            },
            'ordinary-root': {
              id: 'ordinary-root',
              provider: 'claude',
              title: 'Ordinary family root',
              folder: 'theo',
              messages: [
                { id: 'm-or-1', role: 'assistant', text: 'Ordinary root sentinel 950 with no plan.', createdAt: new Date(now - 14000).toISOString() }
              ]
            },
            'checked-child': {
              id: 'checked-child',
              provider: 'claude',
              title: 'Child owning checked plan',
              folder: 'theo',
              messages: [
                { id: 'm-cc-1', role: 'assistant', text: 'Build 903 staged. No deployment evidence.', createdAt: new Date(now - 13000).toISOString() }
              ]
            },
            'mixed-legacy-child': {
              id: 'mixed-legacy-child',
              provider: 'claude',
              title: 'Child owning older Hub plan',
              folder: 'theo',
              messages: [
                { id: 'm-mlc-1', role: 'assistant', text: 'Legacy child 904.', createdAt: new Date(now - 12000).toISOString() }
              ]
            },
            'codex-plan-root': {
              id: 'codex-plan-root',
              provider: 'codex',
              title: 'Codex rollout plan',
              folder: 'theo',
              messages: [
                { id: 'm-cpr-1', role: 'assistant', text: '# Codex Plan\nBuild 905 root plan. No deployment evidence.', createdAt: new Date(now - 11000).toISOString() }
              ]
            },
            'codex-diag-child': {
              id: 'codex-diag-child',
              provider: 'codex',
              title: 'Codex live diagnostics',
              folder: 'theo',
              messages: [
                { id: 'm-cdc-1', role: 'assistant', text: 'Build 905 merged on Codex. No deployment evidence.', createdAt: new Date(now - 10500).toISOString() }
              ]
            },
            'codex-plain-root': {
              id: 'codex-plain-root',
              provider: 'codex',
              title: 'Codex ordinary investigation',
              folder: 'theo',
              messages: [
                { id: 'm-cplr-1', role: 'assistant', text: 'Ordinary Codex notes.', createdAt: new Date(now - 10000).toISOString() }
              ]
            }
          }
        };

    const persistHub = () => sessionStorage.setItem(stateKey, JSON.stringify(window.__synthHub));
    window.__synthHub = initialStore;
    persistHub();

    if (bootSpec && !sessionStorage.getItem('__synth_prefs_seeded')) {
      sessionStorage.setItem('__synth_prefs_seeded', '1');
      sessionStorage.removeItem('theo_pinned_nav_v1');
      localStorage.setItem(
        'theo_remote_prefs_v1',
        JSON.stringify({
          activeTab: bootSpec.phone ? 'sessions' : 'chat',
          composerMode: 'reply',
          selectedThreadId: bootSpec.phone ? '__home__' : 'root',
          openEditorTabs: ['root', 'child-a', 'current-root', 'legacy-root', 'plain-root'],
          edgeAccessKey: 'synth-key',
          theme: 'dark',
          themeUserSet: true
        })
      );
    }

    function projectRows() {
      const hub = window.__synthHub;
      return hub.rows
        .filter((r) => {
          // On rollback to an older Hub, synthetic chat-only threads remain protected/separate from runnable worker sessions.
          if (hub.rollbackOldHub && r.syntheticChatOnly && bootSpec?.hideSyntheticOnRollback) return false;
          return true;
        })
        .map((r) => {
          const copy = JSON.parse(JSON.stringify(r));
          if (hub.rollbackOldHub) {
            delete copy.linkedChatV1;
            delete copy.linkedMode;
            delete copy.linkedSourceId;
          }
          return copy;
        });
    }

    function buildSnapshot() {
      const extraDevs = Array.isArray(window.__synthHub?.extraDevices) ? window.__synthHub.extraDevices : [];
      return {
        generatedAt: Date.now(),
        device,
        devices: [device, ...extraDevs],
        providers: baseProviders,
        groups: [{ id: 'grp-rollout', name: 'Rollout Family' }],
        workspaces: [{ id: 'theo', name: 'theo', deviceId: device.id, branch: 'detached' }],
        codexModelCatalog: makeCatalog([
          { id: 'gpt-6.3-astra', slugId: 'gpt-6.3-astra', cliModel: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', supportsEffort: true, efforts: ['medium', 'high', 'xhigh'], defaultEffort: 'high' }
        ]),
        rows: projectRows()
      };
    }

    function answerFromPermittedContext(sourceId, rootId, question) {
      const hub = window.__synthHub;
      // Hub uses ONLY the selected context conversation (sourceId when chosen, else rootId), never mixing root text into a selected child.
      const selectedId = String(sourceId || rootId || '').trim();
      const permittedIds = selectedId && hub.threads[selectedId] ? [selectedId] : [];
      const corpus = permittedIds
        .flatMap((id) => (hub.threads[id]?.messages || []).map((m) => m.text))
        .join('\n');
      const has900 = /sentinel 900/i.test(corpus);
      const has901 = /Build 901 merged/i.test(corpus);
      const noDeploy = /No deployment evidence/i.test(corpus);
      const has902 = /Build 902/i.test(corpus);
      const has903 = /Build 903 staged/i.test(corpus);
      const has905 = /Build 905/i.test(corpus);
      const has950 = /sentinel 950/i.test(corpus);
      if (has902 || (selectedId !== 'root' && has900) || (selectedId !== 'ordinary-root' && has950)) {
        return `LEAK: saw non-selected context in (${permittedIds.join(',')})`;
      }
      if (/which build/i.test(question)) {
        if (has905) return 'Build 905 is the only build in the selected conversation.';
        if (has903) return 'Build 903 is the only build in the selected conversation.';
        return has901 ? 'Build 901 is the only build in the selected conversation.' : 'No build found in context.';
      }
      if (/is this live/i.test(question)) {
        if (has905 && noDeploy) {
          return 'Build 905 merged on Codex, but deployment is unconfirmed (no deployment evidence in this thread).';
        }
        if (has903 && noDeploy) {
          return 'Build 903 staged, but deployment is unconfirmed (no deployment evidence in this thread).';
        }
        return has901 && noDeploy
          ? 'Build 901 merged, but deployment is unconfirmed (no deployment evidence in this thread).'
          : 'Status unknown.';
      }
      return `Answered from (${permittedIds.join(',')}): ${has903 ? 'Build 903 unconfirmed' : has901 ? 'Build 901 unconfirmed' : 'general'}.`;
    }

    function executeSend(cmd) {
      const hub = window.__synthHub;
      const dedupKey = cmd.cmdId || cmd.id || '';
      const draftKey = cmd.draftThreadId || '';
      // Idempotency: replaying the same delivery or draftThreadId returns the original outcome without double-creating.
      const existingByCmd = dedupKey && hub.deliveries[dedupKey];
      const existingByDraft =
        draftKey &&
        Object.values(hub.deliveries).find((d) => d && d.draftThreadId && d.draftThreadId === draftKey);
      const prior = existingByCmd || existingByDraft;
      if (prior) {
        return JSON.parse(JSON.stringify(prior.outcome));
      }

      hub.sentCommands.push(JSON.parse(JSON.stringify(cmd)));
      const prompt = String(cmd.prompt || '').trim();
      const probeMatch = prompt.match(/^THEO verify worker ([\w-]+)$/i);

      // Existing thread follow-up: Hub independently enforces stored answer-only mode from its own record.
      if (!cmd.newSession) {
        const targetRow = hub.rows.find((r) => r.id === (cmd.threadId || cmd.id));
        if (!targetRow) {
          return { ok: false, blocked: 'linked_chat', noRetry: true, error: 'Conversation not found on this Hub.' };
        }
        if (targetRow.syntheticChatOnly || targetRow.linkedMode === 'chat') {
          if (String(cmd.provider || '').toLowerCase() !== 'claude') {
            return {
              ok: false,
              blocked: 'linked_chat',
              noRetry: true,
              error: 'Linked chat only supports Claude Code text questions.'
            };
          }
          if (Array.isArray(cmd.attachments) && cmd.attachments.length > 0) {
            return {
              ok: false,
              blocked: 'linked_chat',
              noRetry: true,
              error: 'Linked chat only supports Claude Code text questions without attachments.'
            };
          }
          if (hub.rollbackOldHub || hub.toolFreeUnavailable) {
            return {
              ok: false,
              blocked: 'linked_chat',
              noRetry: true,
              error: 'Answer-only tool-free mode is unavailable on this Hub. Your draft is preserved.'
            };
          }
          const sourceId = targetRow.linkedSourceId || targetRow.parentId;
          const replyText = answerFromPermittedContext(sourceId, targetRow.parentId, prompt);
          const thread = hub.threads[targetRow.id];
          const ts = new Date().toISOString();
          thread.messages.push(
            { id: `u-${++hub.seq}`, role: 'user', text: prompt, createdAt: ts },
            { id: `a-${++hub.seq}`, role: 'assistant', text: replyText, createdAt: ts, status: 'DONE' }
          );
          targetRow.at = Date.now();
          targetRow.updatedAt = targetRow.at;
          targetRow.lastAssistantText = replyText;
          const outcome = {
            ok: true,
            started: true,
            accepted: true,
            threadId: targetRow.id,
            id: targetRow.id,
            linkedMode: 'chat',
            linkedSourceId: sourceId
          };
          if (dedupKey) hub.deliveries[dedupKey] = { draftThreadId: draftKey, outcome };
          persistHub();
          return outcome;
        }
        // Legacy worker receipt delivery on current-root ("THEO verify results")
        if (targetRow.id === 'current-root' && /^THEO verify results$/i.test(prompt)) {
          const verifiedWorkers = hub.rows.filter(
            (r) => r.parentId === 'current-root' && r.workerId && /^THEO-OK-/.test(r.lastAssistantText || '')
          );
          if (!verifiedWorkers.length) {
            return { ok: false, blocked: 'plan_verification', noRetry: true, error: 'No matching completed result on a linked worker yet.' };
          }
          for (const vw of verifiedWorkers) {
            vw.planReview = 'Worker \u00b7 result delivered to parent';
          }
          targetRow.planReview = 'Planning checks passed 11/11 \u00b7 1 worker link verified';
          hub.threads['current-root'].messages.push(
            { id: `u-${++hub.seq}`, role: 'user', text: prompt, createdAt: new Date().toISOString() },
            { id: `a-${++hub.seq}`, role: 'assistant', text: `Verified worker receipt for ${verifiedWorkers.map((w) => w.workerId).join(', ')}.`, createdAt: new Date().toISOString(), status: 'DONE' }
          );
          persistHub();
          return { ok: true, started: true, accepted: true, threadId: 'current-root', id: 'current-root' };
        }
        return { ok: true, started: true, accepted: true, threadId: targetRow.id, id: targetRow.id };
      }

      // New session
      const parentId = String(cmd.parentId || '').trim();
      const parentRow = parentId ? hub.rows.find((r) => r.id === parentId) : null;

      if (cmd.linkedMode === 'chat') {
        if (hub.rollbackOldHub || parentId === 'legacy-root') {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'Update THEO Hub on this computer to ask questions in Linked chat under a plan.'
          };
        }
        if (!parentRow) {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'Linked parent plan was not found on this computer. Open or restore the parent first.'
          };
        }
        const rawSource = String(cmd.linkedSourceId || parentId).trim();
        const sourceRow = hub.rows.find((r) => r.id === rawSource);
        if (!sourceRow || (sourceRow.id !== parentId && sourceRow.parentId !== parentId)) {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'Selected context source does not belong to this plan family.'
          };
        }
        const rowHasCheckedPlan = (r) =>
          Boolean(r && r.linkedChatV1 === true && r.linkedMode !== 'chat' && !r.syntheticChatOnly);
        if (!rowHasCheckedPlan(parentRow) && !rowHasCheckedPlan(sourceRow)) {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'This parent has no checked plan on this PC. Reload, then use a normal linked session.'
          };
        }
        if (cmd.targetDeviceId && cmd.targetDeviceId !== device.id) {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: `Wrong target PC (${cmd.targetDeviceId}); conversation belongs to ${device.id}.`
          };
        }
        if (String(cmd.provider || '').toLowerCase() !== 'claude') {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'Linked chat only supports Claude Code text questions.'
          };
        }
        if (Array.isArray(cmd.attachments) && cmd.attachments.length > 0) {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'Linked chat only supports Claude Code text questions without attachments.'
          };
        }
        if (hub.toolFreeUnavailable) {
          return {
            ok: false,
            blocked: 'linked_chat',
            noRetry: true,
            error: 'Tool-free answer mode is unavailable for the selected provider. Your draft was not sent.'
          };
        }
        const newId = `synth-chat-${++hub.seq}`;
        const replyText = answerFromPermittedContext(sourceRow.id, parentId, prompt);
        const ts = new Date().toISOString();
        const nowRow = Date.now();
        hub.rows.unshift({
          id: newId,
          provider: cmd.provider || 'claude',
          title: prompt.slice(0, 60),
          folder: parentRow.folder || 'theo',
          group: parentRow.group || '',
          parentId,
          parentUpdatedAt: nowRow,
          status: 'idle',
          turnComplete: true,
          deviceId: device.id,
          deviceName: device.name,
          at: nowRow,
          updatedAt: nowRow,
          open: true,
          syntheticChatOnly: true,
          linkedChatV1: true,
          linkedMode: 'chat',
          linkedSourceId: sourceRow.id,
          lastAssistantText: replyText
        });
        hub.threads[newId] = {
          id: newId,
          provider: cmd.provider || 'claude',
          title: prompt.slice(0, 60),
          folder: parentRow.folder || 'theo',
          linkedMode: 'chat',
          linkedSourceId: sourceRow.id,
          linkedChatV1: true,
          messages: [
            { id: `u-${++hub.seq}`, role: 'user', text: prompt, createdAt: ts },
            { id: `a-${++hub.seq}`, role: 'assistant', text: replyText, createdAt: ts, status: 'DONE' }
          ]
        };
        const outcome = {
          ok: true,
          started: true,
          accepted: true,
          threadId: newId,
          id: newId,
          linkedMode: 'chat',
          linkedSourceId: sourceRow.id
        };
        if (dedupKey) hub.deliveries[dedupKey] = { draftThreadId: draftKey, outcome };
        persistHub();
        return outcome;
      }

      // Legacy worker / non-chat route
      if (parentRow && (parentRow.linkedChatV1 || (parentRow.planReview && parentRow.planReview !== 'Draft \u00b7 missing planning checks or verified link'))) {
        if (parentRow.id === 'root') {
          return {
            ok: false,
            blocked: 'plan_verification',
            noRetry: true,
            error: "This plan was checked by an older Hub. Open the parent and send 'Recheck the plan only.'"
          };
        }
        if (!probeMatch) {
          return {
            ok: false,
            blocked: 'plan_verification',
            noRetry: true,
            error: 'Start a linked read-only check first: THEO verify worker <session ID from plan>.'
          };
        }
        hub.workerRegistrations += 1;
        const workerId = probeMatch[1];
        const newWorkerSessionId = `worker-${workerId.toLowerCase()}-${++hub.seq}`;
        const token = 'THEO-OK-' + 'ab12cd34ef56ab12cd34ef56ab12cd34';
        const nowW = Date.now();
        hub.rows.unshift({
          id: newWorkerSessionId,
          provider: cmd.provider || 'claude',
          title: 'Read-only link check',
          folder: 'theo',
          parentId: parentRow.id,
          parentUpdatedAt: nowW,
          workerId,
          status: 'idle',
          turnComplete: true,
          deviceId: device.id,
          deviceName: device.name,
          at: nowW,
          updatedAt: nowW,
          open: true,
          lastAssistantText: token
        });
        hub.threads[newWorkerSessionId] = {
          id: newWorkerSessionId,
          provider: cmd.provider || 'claude',
          title: 'Read-only link check',
          folder: 'theo',
          messages: [
            { id: `u-${++hub.seq}`, role: 'user', text: `Read-only link check. If accessible reply exactly ${token}`, createdAt: new Date().toISOString() },
            { id: `a-${++hub.seq}`, role: 'assistant', text: token, createdAt: new Date().toISOString(), status: 'DONE' }
          ]
        };
        const outcome = { ok: true, started: true, accepted: true, threadId: newWorkerSessionId, id: newWorkerSessionId };
        if (dedupKey) hub.deliveries[dedupKey] = { draftThreadId: draftKey, outcome };
        persistHub();
        return outcome;
      }

      // Ordinary link without a plan
      const plainChildId = `plain-child-${++hub.seq}`;
      const nowP = Date.now();
      hub.rows.unshift({
        id: plainChildId,
        provider: cmd.provider || 'claude',
        title: prompt.slice(0, 60) || 'Linked session',
        folder: 'theo',
        ...(parentId ? { parentId, parentUpdatedAt: nowP } : {}),
        status: 'idle',
        turnComplete: true,
        deviceId: device.id,
        deviceName: device.name,
        at: nowP,
        updatedAt: nowP,
        open: true
      });
      hub.threads[plainChildId] = {
        id: plainChildId,
        provider: cmd.provider || 'claude',
        title: prompt.slice(0, 60) || 'Linked session',
        folder: 'theo',
        messages: [
          { id: `u-${++hub.seq}`, role: 'user', text: prompt, createdAt: new Date().toISOString() },
          { id: `a-${++hub.seq}`, role: 'assistant', text: 'Ordinary linked reply.', createdAt: new Date().toISOString(), status: 'DONE' }
        ]
      };
      const outcome = { ok: true, started: true, accepted: true, threadId: plainChildId, id: plainChildId };
      if (dedupKey) hub.deliveries[dedupKey] = { draftThreadId: draftKey, outcome };
      persistHub();
      return outcome;
    }

    const sockets = new Set();
    window.__pushHubState = () => {
      persistHub();
      const frame = { type: 'state', state: buildSnapshot() };
      for (const ws of sockets) ws.reply(frame);
      if (window.__theoTestWs?.getThreadsCache) {
        const cache = window.__theoTestWs.getThreadsCache();
        for (const [tid, t] of Object.entries(window.__synthHub.threads)) {
          cache[tid] = JSON.parse(JSON.stringify(t));
        }
        window.__theoTestWs.renderAll?.();
      }
    };

    // Route headless-quarantined send commands (navigator.webdriver=true under _gate_browser.cjs)
    // through the exact same in-memory synthetic Hub contract v1 handler.
    window.__THEO_TEST_QUARANTINE_RES = async (directCmd) => {
      if (!directCmd || directCmd.type !== 'send') {
        return { ok: true, mode: 'local_ws' };
      }
      const hub = window.__synthHub;
      if (hub.holdNextDelivery) {
        hub.holdNextDelivery = false;
        const outcome = executeSend(directCmd);
        return new Promise((resolve) => {
          window.__releaseHeldDelivery = () => {
            if (outcome.ok) queueMicrotask(() => window.__pushHubState());
            resolve(
              outcome.ok === false
                ? {
                    ok: false,
                    mode: 'local_ws',
                    blocked: outcome.blocked,
                    noRetry: Boolean(outcome.noRetry),
                    error: outcome.error,
                    out: outcome
                  }
                : { ok: true, mode: 'local_ws', out: outcome }
            );
          };
        });
      }
      const outcome = executeSend(directCmd);
      if (outcome.ok === false) {
        return {
          ok: false,
          mode: 'local_ws',
          blocked: outcome.blocked,
          noRetry: Boolean(outcome.noRetry),
          error: outcome.error,
          out: outcome
        };
      }
      queueMicrotask(() => window.__pushHubState());
      return { ok: true, mode: 'local_ws', out: outcome };
    };

    window.WebSocket = class extends EventTarget {
      constructor() {
        super();
        this.readyState = 1;
        sockets.add(this);
        queueMicrotask(() => this.dispatchEvent(new Event('open')));
      }
      reply(frame) {
        if (this.readyState !== 1) return;
        this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) }));
      }
      send(raw) {
        const frame = JSON.parse(raw);
        if (frame.type === 'auth' || frame.type === 'auth_client') {
          this.reply({ type: 'auth_ok', device, state: buildSnapshot() });
          return;
        }
        const reqId = frame.reqId;
        const cmd = frame.cmd || frame;
        if (cmd.type === 'getThread' || cmd.type === 'requestThread') {
          const tid = cmd.threadId || cmd.id;
          const detail = window.__synthHub.threads[tid] || null;
          this.reply({
            type: 'rpc_res',
            reqId,
            result: detail ? { ok: true, id: tid, thread: detail, ...detail } : { ok: false, error: 'Not found' }
          });
          return;
        }
        if (cmd.type === 'deliveryStatus') {
          const cid = cmd.deliveryId || cmd.cmdId;
          const targetDev = String(cmd.targetDeviceId || frame.targetDeviceId || device.id).trim();
          window.__synthHub.statusChecks = window.__synthHub.statusChecks || [];
          window.__synthHub.statusChecks.push({ targetDeviceId: targetDev, deliveryId: cid });
          sessionStorage.setItem(stateKey, JSON.stringify(window.__synthHub));
          if (targetDev !== device.id) {
            this.reply({
              type: 'rpc_res',
              reqId,
              result: { ok: true, deliveryVersion: 1, cmdId: cid, deviceId: targetDev, revision: 1, state: 'uncertain' }
            });
            return;
          }
          const rec = window.__synthHub.deliveries[cid];
          if (!rec) {
            this.reply({
              type: 'rpc_res',
              reqId,
              result: { ok: true, deliveryVersion: 1, cmdId: cid, deviceId: device.id, revision: 1, state: 'uncertain' }
            });
          } else if (rec.held) {
            this.reply({
              type: 'rpc_res',
              reqId,
              result: { ok: true, deliveryVersion: 1, cmdId: cid, deviceId: device.id, revision: 1, state: 'received' }
            });
          } else {
            this.reply({
              type: 'rpc_res',
              reqId,
              result: {
                ok: true,
                deliveryVersion: 1,
                cmdId: cid,
                deviceId: device.id,
                revision: 2,
                state: rec.stateOverride || (rec.outcome?.ok === false ? 'failed' : 'done'),
                ...(rec.outcome !== undefined ? { outcome: rec.outcome } : {})
              }
            });
          }
          return;
        }
        if (cmd.type === 'send') {
          const hub = window.__synthHub;
          const cid = cmd.cmdId || cmd.id;
          if (hub.holdReceiptOnlyNext) {
            hub.holdReceiptOnlyNext = false;
            hub.sentCommands.push(JSON.parse(JSON.stringify(cmd)));
            hub.deliveries[cid] = { draftThreadId: cmd.draftThreadId || '', held: true };
            persistHub();
            this.reply({
              type: 'rpc_res',
              reqId,
              result: {
                ok: true,
                deliveryVersion: 1,
                cmdId: cid,
                deviceId: device.id,
                revision: 1,
                state: 'received'
              }
            });
            return;
          }
          if (hub.holdNextDelivery) {
            hub.holdNextDelivery = false;
            const outcome = executeSend(cmd);
            if (hub.deliveries[cid]) hub.deliveries[cid].held = true;
            window.__releaseHeldDelivery = () => {
              if (hub.deliveries[cid]) hub.deliveries[cid].held = false;
              for (const s of sockets) {
                s.reply({ type: 'stream', delta: { deliveryId: cid, deviceId: device.id, revision: 2 } });
              }
              queueMicrotask(() => window.__pushHubState());
            };
            this.reply({
              type: 'rpc_res',
              reqId,
              result: {
                ok: true,
                deliveryVersion: 1,
                cmdId: cid,
                deviceId: device.id,
                revision: 1,
                state: 'received'
              }
            });
            return;
          }
          const outcome = executeSend(cmd);
          if (cmd.deliveryVersion === 1) {
            this.reply({
              type: 'rpc_res',
              reqId,
              result: {
                ok: true,
                deliveryVersion: 1,
                cmdId: cid,
                deviceId: device.id,
                revision: 2,
                state: outcome.ok === false ? 'failed' : 'done',
                outcome
              }
            });
          } else {
            this.reply({ type: 'rpc_res', reqId, result: outcome });
          }
          if (outcome.ok) {
            queueMicrotask(() => window.__pushHubState());
          }
          return;
        }
        if (cmd.type === 'getState' || cmd.action === 'state') {
          this.reply({ type: 'rpc_res', reqId, result: { ok: true, deviceId: device.id, state: buildSnapshot() } });
          return;
        }
        this.reply({ type: 'rpc_res', reqId, result: { ok: true, deviceId: device.id } });
      }
      close() {
        this.readyState = 3;
        sockets.delete(this);
      }
    };
  };
}

async function openSynthAppPage(cdp, { phone, width, height, hideSyntheticOnRollback = false, realWsTransport = false }) {
  const page = await openIsolatedPageTarget(cdp);
  const send = (method, params) => cdp.send(method, params, page.sessionId);
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(`${expression} -> ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    }
    return r.result.value;
  };
  const wait = async (expr, label, timeoutMs = 8000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await js(expr)) return true;
      await new Promise((r) => setTimeout(r, 35));
    }
    throw new Error(`Timed out waiting for ${label}`);
  };
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Page.enable');
  const harnessFn = createSyntheticHubHarness();
  const bootArg = JSON.stringify({ phone, hideSyntheticOnRollback });
  const webdriverPrefix = realWsTransport
    ? 'Object.defineProperty(navigator, "webdriver", { get: () => false, configurable: true }); window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;'
    : '';
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `${webdriverPrefix}(${harnessFn})(${bootArg});`
  });
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    mobile: phone,
    deviceScaleFactor: phone ? 2 : 1
  });
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });

  const appUrl = pathToFileURL(path.resolve(__dirname, '../index.html')).href;
  const connectReady = async () => {
    await wait('Boolean(window.__theoTestWs && document.getElementById("composer-input"))', 'app boot');
    await js('__theoTestWs.connectLocalWs("http://synth.invalid")');
    await wait('(window.__theoTestWs.getState()?.rows || []).length >= 6', 'synthetic rows hydrated');
    await js('__theoTestWs.renderAll()');
  };

  await send('Page.navigate', { url: appUrl });
  await connectReady();

  const reload = async () => {
    await send('Page.reload', {});
    await connectReady();
  };

  const setComposerText = async (value) => {
    await js(`(() => {
      const inp = document.getElementById('composer-input');
      inp.value = ${JSON.stringify(value)};
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
  };

  const submitComposer = async () => {
    await js(`(() => {
      document.getElementById('chat-composer-form').requestSubmit();
      return true;
    })()`);
  };

  const assertLayout = async (selector) => {
    const box = await js(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.hidden) return null;
      const r = el.getBoundingClientRect();
      const composer = document.getElementById('composer-box').getBoundingClientRect();
      const smallBtns = [...el.querySelectorAll('button')]
        .filter((b) => !b.hidden && b.offsetWidth > 0 && b.offsetHeight < ${phone ? 44 : 18})
        .map((b) => b.textContent.trim() + ':' + b.offsetHeight);
      return {
        shown: el.offsetWidth > 0,
        wide: el.scrollWidth - el.clientWidth,
        edgeDelta: Math.max(Math.abs(r.left - composer.left), Math.abs(r.right - composer.right)),
        left: r.left,
        right: r.right,
        vw: window.innerWidth,
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        smallBtns
      };
    })()`);
    assert.ok(box && box.shown, `Expected visible ${selector}`);
    assert.ok(box.edgeDelta <= 1, `Linked strip must align with composer: ${JSON.stringify(box)}`);
    assert.ok(box.wide <= 1 && box.left >= -1 && box.right <= box.vw + 1 && box.pageOverflow <= 1,
      `Layout overflow on ${selector}: ${JSON.stringify(box)}`);
    assert.deepEqual(box.smallBtns, [], `Touch target height failure on ${selector}: ${JSON.stringify(box)}`);
  };

  return { page, send, js, wait, reload, setComposerText, submitComposer, assertLayout };
}

test('Contract v1 linked session questions', async (t) => {
  const browser = await openGateBrowserSession({ label: 'theo-linked-session-questions' });
  t.after(() => browser.close());

  await t.test('unchecked proposal keeps the ordinary linked session workflow', async () => {
    const { js, wait, submitComposer, setComposerText, page } = await openSynthAppPage(browser.cdp, { phone: false, width: 1366, height: 768 });
    try {
      await js('window.__theoTestWs.openNewLinkedSession("plain-root", "claude")');
      const prefix = await js('document.getElementById("composer-input").value');
      assert.match(prefix, /^Context: \[Plan: Ordinary notes thread\]\(conversation:\/\/plain-root\)/);
      assert.equal(await js('document.getElementById("composer-linked-mode").hidden'), true);
      await setComposerText(prefix + 'Is this live?');
      await submitComposer();
      await wait('window.__synthHub.sentCommands.length === 1', 'ordinary link sent');
      const cmd = await js('window.__synthHub.sentCommands[0]');
      assert.equal(cmd.parentId, 'plain-root');
      assert.equal(cmd.linkedMode, undefined);
      assert.equal(cmd.linkedSourceId, undefined);
    } finally { await page.close(); }
  });

  await t.test('grouped work on a checked plan remains a worker request and rejection records no start', async () => {
    const { js, wait, submitComposer, page } = await openSynthAppPage(browser.cdp, { phone: false, width: 1366, height: 768 });
    try {
      await js('document.querySelector("#ide-sidebar-tree .ide-tree-row[data-ide-open-session=\\"root\\"]").click()');
      await js('window.__pushHubState()');
      await wait('document.getElementById("chat-stream").innerText.includes("Recommended grouping")', 'grouping reply');
      await wait('!!document.querySelector("#chat-stream [data-grouping-start]")', 'grouping button');
      await js('document.querySelector("#chat-stream [data-grouping-start]").click()');
      await wait('document.getElementById("composer-linked-mode").dataset.linkedMode === "worker"', 'grouping opens worker draft');
      await submitComposer();
      await wait('document.getElementById("composer-linked-mode").dataset.tone === "error"', 'unchecked work rejected');
      const cmd = await js('window.__synthHub.sentCommands.at(-1)');
      assert.equal(cmd.parentId, 'root');
      assert.notEqual(cmd.linkedMode, 'chat');
      assert.deepEqual(await js('window.__theoGrouping.starts()'), {});
      assert.deepEqual(await js('window.__theoGrouping.draftStarts()'), {});
    } finally { await page.close(); }
  });

  await t.test('switching a grouping to a question never starts work, even with a draft warning on a checked plan', async () => {
    const { js, wait, submitComposer, page } = await openSynthAppPage(browser.cdp, { phone: false, width: 1366, height: 768 });
    try {
      await js('window.__synthHub.rows.find(r => r.id === "root").planReview = window.__synthHub.rows.find(r => r.id === "plain-root").planReview');
      await js('document.querySelector("#ide-sidebar-tree .ide-tree-row[data-ide-open-session=\\"root\\"]").click()');
      await js('window.__pushHubState()');
      await wait('document.getElementById("chat-stream").innerText.includes("Recommended grouping")', 'grouping reply');
      await wait('!!document.querySelector("#chat-stream [data-grouping-start]")', 'grouping button');
      await js('document.querySelector("#chat-stream [data-grouping-start]").click()');
      await wait('document.getElementById("composer-linked-mode").dataset.linkedMode === "worker"', 'grouping opens worker draft');
      await js('document.querySelector("#composer-linked-mode [data-linked-mode-pick=\\"chat\\"]").click()');
      await submitComposer();
      await wait('window.__synthHub.sentCommands.at(-1)?.linkedMode === "chat"', 'grouping sent as chat');
      await wait('window.__synthHub.rows.some(r => r.linkedMode === "chat")', 'chat created');
      assert.deepEqual(await js('window.__theoGrouping.starts()'), {});
      assert.deepEqual(await js('window.__theoGrouping.draftStarts()'), {});
    } finally { await page.close(); }
  });

  await t.test('ordinary child keeps root provider and a hand-typed reference survives picking a checked plan', async () => {
    const { js, wait, setComposerText, page } = await openSynthAppPage(browser.cdp, { phone: false, width: 1366, height: 768 });
    try {
      await js('Object.assign(window.__synthHub.rows.find(r => r.id === "child-b"), {parentId:"plain-root", provider:"antigravity"}); window.__pushHubState()');
      await wait('window.__theoTestWs.getState().rows.find(r => r.id === "child-b")?.parentId === "plain-root"', 'ordinary child updated');
      await js('window.__theoTestWs.openNewLinkedSession("child-b", "antigravity")');
      assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-claude');
      const typed = 'Context: [Plan: My own reference](conversation://unrelated)\n\nCompare these two';
      await setComposerText(typed);
      await js('document.getElementById("btn-chat-more").click()');
      await js('document.getElementById("btn-chat-more-link").click()');
      await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"root\\"]").click()');
      await wait('document.getElementById("composer-linked-mode").dataset.linkedMode === "chat"', 'plan selected');
      assert.equal(await js('document.getElementById("composer-input").value'), typed);
    } finally { await page.close(); }
  });

  await t.test('an ordinary child still cites its parent when the list omits the parent row', async () => {
    const { js, wait, page } = await openSynthAppPage(browser.cdp, { phone: false, width: 1366, height: 768 });
    try {
      await js('window.__synthHub.rows.find(r => r.id === "child-b").parentId = "unlisted-root"; window.__pushHubState()');
      await wait('window.__theoTestWs.getState().rows.find(r => r.id === "child-b")?.parentId === "unlisted-root"', 'partial list');
      await js('window.__theoTestWs.openNewLinkedSession("child-b", "claude")');
      assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'unlisted-root');
      assert.match(await js('document.getElementById("composer-input").value'), /\(conversation:\/\/unlisted-root\)/);
    } finally { await page.close(); }
  });

  await t.test('desktop: shared child-a scenario, reload follow-up, idempotent replay, entry points, rejections, older Hub, rollback and legacy workers', async () => {
    const view = await openSynthAppPage(browser.cdp, { phone: false, width: 1366, height: 768 });
    const { js, wait, reload, setComposerText, submitComposer, assertLayout, page } = view;
    try {
    // 1. Shared scenario: start New linked session from child-a under root (which has an old checked plan).
    const beforeRootReview = await js('window.__synthHub.rows.find(r => r.id === "root").planReview');
    await js(`(() => {
      const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="child-a"]');
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 80 }));
      return true;
    })()`);
    await wait('Boolean(document.querySelector("#ide-context-menu:not([hidden]) [data-ctx-menu-act=\\"new-linked\\"][data-id=\\"child-a\\"]"))',
      'New Linked Session offered on child-a under plan root');
    await js('document.querySelector("#ide-context-menu [data-ctx-menu-act=\\"new-linked\\"][data-id=\\"child-a\\"]").click()');
    await wait('!document.getElementById("composer-linked-mode").hidden', 'Linked mode strip visible');
    await assertLayout('#composer-linked-mode');

    const preSendUi = await js(`(() => {
      const strip = document.getElementById('composer-linked-mode');
      return {
        mode: strip.dataset.linkedMode,
        source: strip.dataset.linkedSource,
        chatPressed: strip.querySelector('[data-linked-mode-pick="chat"]')?.getAttribute('aria-pressed'),
        workerPressed: strip.querySelector('[data-linked-mode-pick="worker"]')?.getAttribute('aria-pressed'),
        text: strip.innerText.replace(/\\s+/g, ' ').trim(),
        box: document.getElementById('composer-input').value
      };
    })()`);
    assert.equal(preSendUi.mode, 'chat');
    assert.equal(preSendUi.source, 'child-a');
    assert.equal(preSendUi.chatPressed, 'true');
    assert.equal(preSendUi.workerPressed, 'false');
    assert.match(preSendUi.text, /Source:\s*Live response diagnostics\s*·\s*Plan:\s*Release rollout plan/);
    assert.match(preSendUi.text, /Claude Code answers from this source/i);
    assert.match(preSendUi.text, /shared context/i);
    assert.equal(preSendUi.box, '', 'App must not embed automatic worker command or parent context into chat prompts');

    // Ask "Is this live?" -> 901 unconfirmed, no 902.
    await setComposerText('Is this live?');
    await submitComposer();
    await wait('window.__synthHub.sentCommands.length === 1', 'first linked chat send');
    const firstCmd = await js('window.__synthHub.sentCommands[0]');
    assert.equal(firstCmd.newSession, true);
    assert.equal(firstCmd.parentId, 'root');
    assert.equal(firstCmd.linkedSourceId, 'child-a');
    assert.equal(firstCmd.linkedMode, 'chat');
    assert.equal(firstCmd.prompt, 'Is this live?');
    assert.doesNotMatch(firstCmd.prompt, /conversation:\/\/|THEO verify/i);
    assert.match(firstCmd.cmdId, /^cmd-/);
    assert.match(firstCmd.draftThreadId, /^draft-new-/);

    await wait('document.getElementById("chat-stream").innerText.includes("Build 901")', '901 reply rendered');
    const stream1 = await js('document.getElementById("chat-stream").innerText');
    assert.match(stream1, /901/);
    assert.match(stream1, /unconfirmed/i);
    assert.doesNotMatch(stream1, /902/);
    assert.doesNotMatch(stream1, /900/, 'Selected child context only: root sentinel 900 must never be mixed in');
    assert.equal(firstCmd.targetDeviceId, 'pc-synth-v1', 'Linked chat send pins targetDeviceId to owning PC');
    const createdChatId = await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId');
    assert.match(createdChatId, /^synth-chat-/);

    // Zero worker registrations, launches, or plan mutations.
    const countsAfterFirst = await js(`({
      regs: window.__synthHub.workerRegistrations,
      launches: window.__synthHub.workerLaunches,
      mutations: window.__synthHub.planMutations,
      review: window.__synthHub.rows.find(r => r.id === 'root').planReview,
      chatChildren: window.__synthHub.rows.filter(r => r.syntheticChatOnly).length
    })`);
    assert.deepEqual(countsAfterFirst, {
      regs: 0,
      launches: 0,
      mutations: 0,
      review: beforeRootReview,
      chatChildren: 1
    });

    // 2. Reload then ask "Which build?" => 901, carrying linkedMode='chat'.
    await reload();
    await js(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${createdChatId}"]')?.click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(createdChatId)}`,
      'reopened answer-only child after reload');
    await wait('document.querySelector("#composer-linked-mode [data-linked-active-mode=\\"chat\\"]") !== null',
      'answer-only child badge shown after reload');
    await setComposerText('Which build?');
    await submitComposer();
    await wait('window.__synthHub.sentCommands.length === 2', 'follow-up sent after reload');
    const followUpCmd = await js('window.__synthHub.sentCommands[1]');
    assert.equal(followUpCmd.newSession, false);
    assert.equal(followUpCmd.threadId, createdChatId);
    assert.equal(followUpCmd.linkedMode, 'chat');
    assert.equal(followUpCmd.prompt, 'Which build?');
    await wait('document.getElementById("chat-stream").innerText.includes("Build 901 is the only build")', 'follow-up 901 answer');
    const stream2 = await js('document.getElementById("chat-stream").innerText');
    assert.doesNotMatch(stream2, /902/);

    // 3. Replaying same delivery must not double-create.
    await js('window.__theoTestWs.openNewLinkedSession("child-a", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'second linked draft');
    await js('window.__synthHub.holdNextDelivery = true');
    await setComposerText('Is this live or which build merged?');
    await submitComposer();
    await wait('Object.keys(window.__synthHub.deliveries).length >= 3', 'held delivery recorded once on Hub');
    const heldState = await js(`(() => {
      const tid = window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId;
      const d = window.__theoTestWs.getThreadsCache()[tid]?.cloudSend;
      return { tid, cmdId: d?.cmdId || '', childrenCount: window.__synthHub.rows.filter(r => r.syntheticChatOnly).length };
    })()`);
    assert.equal(heldState.childrenCount, 2, 'single new child created before replay');
    assert.ok(heldState.cmdId, 'held delivery has cmdId');
    // Replay the exact same send command directly + check delivery status -> must not double-create!
    const replayDup = await js(`(() => {
      const lastCmd = window.__synthHub.sentCommands.at(-1);
      return window.__synthHub.deliveries[lastCmd.cmdId].outcome.threadId;
    })()`);
    await js('window.__releaseHeldDelivery()');
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(replayDup)}`,
      'held delivery settled to single child');
    assert.equal(await js('window.__synthHub.rows.filter(r => r.syntheticChatOnly).length'), 2,
      'replaying/settling same delivery must not double-create');

    // 4. Entry points: Alt+L shortcut guards (text field, archived sidebar row, draft row) + chat shortcut on child-a, link picker source switch, provider switch, split pane, and Open parent keeping draft & attachment intact.
    await js('document.querySelector("#ide-sidebar-tree .ide-tree-row[data-ide-open-session=\\"child-a\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "child-a"', 'focused child-a');
    // Alt+L inside composer textarea must be ignored.
    const textFieldNoop = await js(`(() => {
      const inp = document.getElementById('composer-input');
      inp.focus();
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
      return window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId;
    })()`);
    assert.equal(textFieldNoop, 'child-a', 'Alt+L inside text field must be a no-op');
    // Alt+L targeting an archived row inside #ide-sidebar-tree must be a strict no-op (sidebar owns #ide-sidebar-tree).
    const archivedTreeNoop = await js(`(async () => {
      const st = window.__theoTestWs.getState();
      if (!st.rows.some((r) => r.id === 'arc-synth')) {
        st.rows.push({ id: 'arc-synth', title: 'Archived synth row', provider: 'claude', archived: true, at: Date.now() - 90000, deviceId: 'pc-synth-v1', status: 'idle' });
      }
      document.querySelector('#history-desktop [data-history-toggle]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      const arcRow = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="arc-synth"]');
      arcRow?.focus();
      arcRow?.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));
      const sel = window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId;
      document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click();
      await new Promise((r) => setTimeout(r, 20));
      return { drewArc: Boolean(arcRow), sel };
    })()`);
    assert.deepEqual(archivedTreeNoop, { drewArc: true, sel: 'child-a' }, 'Alt+L on archived row in #ide-sidebar-tree must not branch active chat session');
    // Alt+L in Chat view outside #ide-sidebar-tree and outside text fields opens linked draft for child-a.
    await js(`(() => {
      document.activeElement?.blur?.();
      const chatView = document.getElementById('view-chat') || document.body;
      chatView.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
    })()`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'Alt+L opened linked draft');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    // Alt+L on __new__ draft row inside #ide-sidebar-tree is also a strict no-op.
    const draftTreeNoop = await js(`(() => {
      const draftRow = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]');
      draftRow?.focus();
      draftRow?.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
      return document.getElementById('composer-linked-mode').dataset.linkedSource;
    })()`);
    assert.equal(draftTreeNoop, 'child-a');

    // Link picker: switch source to child-b and back to child-a while keeping typed draft.
    await setComposerText('Draft kept across source, split, provider and rejection');
    await js('document.querySelector("#composer-linked-mode [data-linked-change-source]").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'link picker open');
    await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"child-b\\"]").click()');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "child-b"', 'source switched to child-b');
    await js('document.querySelector("#composer-linked-mode [data-linked-change-source]").click()');
    await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"child-a\\"]").click()');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "child-a"', 'source switched back to child-a');

    // Provider switch in model picker preserves parentId, sourceId, linkedMode, and clean prompt; Hub refuses Antigravity & Codex on Linked chat.
    await js(`(() => {
      document.getElementById('composer-model-btn').click();
      document.querySelector('#model-picker-providers [data-picker-provider="antigravity"]').click();
      document.getElementById('btn-close-model-picker').click();
    })()`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode === "new-antigravity"', 'provider switched to antigravity');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    await submitComposer();
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "error"', 'Antigravity linked chat refused by Hub');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy")?.textContent || ""'),
      /Claude Code text questions/i);
    assert.equal(await js('document.getElementById("composer-input").value'), 'Draft kept across source, split, provider and rejection');

    // Switch to Codex -> Hub refuses Codex on Linked chat and preserves draft + child-a source.
    await js(`(() => {
      document.getElementById('composer-model-btn').click();
      document.querySelector('#model-picker-providers [data-picker-provider="codex"]').click();
      document.getElementById('btn-close-model-picker').click();
    })()`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode === "new-codex"', 'provider switched to codex');
    await submitComposer();
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "error"', 'Codex linked chat refused by Hub');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy")?.textContent || ""'),
      /Claude Code text questions/i);
    assert.equal(await js('document.getElementById("composer-input").value'), 'Draft kept across source, split, provider and rejection');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');

    // Switch back to Claude Code for split pane, attachment refusal, tool-free unavailable refusal, and Open parent -> New linked session round-trip.
    await js(`(() => {
      document.getElementById('composer-model-btn').click();
      document.querySelector('#model-picker-providers [data-picker-provider="claude"]').click();
      document.getElementById('btn-close-model-picker').click();
    })()`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode === "new-claude"', 'provider switched back to claude');

    // Split pane focus round-trip preserves parentId, sourceId, and linkedMode.
    await js(`(() => {
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.splitViewOpen = true;
      p.splitLeftThreadId = 'root';
      p.splitRightThreadId = '__new__';
      p.splitFocusedPane = 'right';
      window.__theoTestWs.renderAll();
      document.getElementById('chat-primary-col').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    })()`);
    await js('document.querySelector("[data-split-pane=\\"left\\"]").click()');
    await js('document.querySelector("[data-split-pane=\\"right\\"]").click()');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    await js(`(() => {
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.splitViewOpen = false;
      p.splitLeftThreadId = '';
      p.splitRightThreadId = '';
      window.__theoTestWs.renderAll();
    })()`);

    // Stage attachment: before-send warning shown, Hub refuses attachment on Linked chat, AND tool-free unavailable refusal preserves question, attachment & link!
    await js(`(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['diagnostic note'], 'diag.txt', { type: 'text/plain' }));
      const inp = document.getElementById('composer-file-input');
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      const refBtn = document.createElement('button');
      refBtn.setAttribute('data-cmd-attach-repo', 'theo');
      refBtn.setAttribute('data-cmd-repo-path', 'theo');
      document.body.appendChild(refBtn);
      refBtn.click();
      refBtn.remove();
    })()`);
    await wait('document.querySelectorAll("#composer-attachments [data-remove-attach]").length === 2', 'file and repo ref attachments staged');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy")?.textContent || ""'),
      /Claude Code text questions only/i);
    await submitComposer();
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "error"', 'attachment on linked_chat refused');
    const afterReject = await js(`({
      text: document.getElementById('composer-input').value,
      atts: document.querySelectorAll('#composer-attachments [data-remove-attach]').length,
      parent: window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId,
      source: window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionSourceId,
      mode: window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionLinkedMode,
      err: document.querySelector('#composer-linked-mode .composer-linked-copy')?.textContent || ''
    })`);
    assert.equal(afterReject.text, 'Draft kept across source, split, provider and rejection');
    assert.equal(afterReject.atts, 2);
    assert.equal(afterReject.parent, 'root');
    assert.equal(afterReject.source, 'child-a');
    assert.equal(afterReject.mode, 'chat');
    assert.match(afterReject.err, /without attachments/i);

    // Wave 2 Blocker #1 & P1: Open parent -> New linked session again (both on root AND on child-a, plus Planned worker mode) preserves stored text, attachment pills, stored attachment refs, sourceId ('child-a') and mode!
    const sentBeforeOpenParent = await js('window.__synthHub.sentCommands.length');
    await js('document.querySelector("#composer-linked-mode [data-linked-open-parent=\\"root\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "root"', 'opened parent root');
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeOpenParent, 'Open parent never auto-submits');
    // Reopen via New linked session on parent root (openNewLinkedSession("root")), NOT just clicking __new__!
    await js('window.__theoTestWs.openNewLinkedSession("root", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'reopened via openNewLinkedSession on root');
    const reopenedFromRoot = await js(`(() => {
      const store = JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}');
      const savedNew = store.items?.['__new__'] || {};
      return {
        box: document.getElementById('composer-input').value,
        attsDom: document.querySelectorAll('#composer-attachments [data-remove-attach]').length,
        storedText: savedNew.text || '',
        storedRefs: Array.isArray(savedNew.refs) ? savedNew.refs.length : 0,
        source: document.getElementById('composer-linked-mode').dataset.linkedSource,
        mode: document.getElementById('composer-linked-mode').dataset.linkedMode
      };
    })()`);
    assert.deepEqual(reopenedFromRoot, {
      box: 'Draft kept across source, split, provider and rejection',
      attsDom: 2,
      storedText: 'Draft kept across source, split, provider and rejection',
      storedRefs: 1,
      source: 'child-a',
      mode: 'chat'
    }, 'Open parent then New linked session on root must preserve text, attachment refs, sourceId and mode');

    // Switch mode to Planned worker, Open parent again, then openNewLinkedSession("root") -> preserves Planned worker mode, text, attachment refs, and child-a source!
    await js('document.querySelector("#composer-linked-mode [data-linked-mode-pick=\\"worker\\"]").click()');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'worker');
    await js('document.querySelector("#composer-linked-mode [data-linked-open-parent=\\"root\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "root"', 'opened parent root in worker mode');
    await js('window.__theoTestWs.openNewLinkedSession("root", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'reopened worker draft via openNewLinkedSession');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'worker');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Draft kept across source, split, provider and rejection');
    assert.equal(await js('document.querySelectorAll("#composer-attachments [data-remove-attach]").length'), 2);

    // Clear draft attachments & text before next checks.
    await js(`(() => {
      let btn;
      while ((btn = document.querySelector('#composer-attachments [data-remove-attach]'))) btn.click();
    })()`);
    await setComposerText('');

    // 5. Legacy planReview root WITHOUT capability (older Hub): warns update & blocks Linked chat locally, while preserving exact THEO verify worker ID!
    await js('window.__theoTestWs.openNewLinkedSession("legacy-root", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "legacy-root"', 'opened linked draft on legacy-root');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    assert.match(await js('document.getElementById("composer-linked-mode").innerText'), /Update THEO Hub/i);
    const sentBeforeLegacyBlock = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Is this live on older Hub?');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeLegacyBlock, 'Older Hub without linkedChatV1 must not execute chat send');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Is this live on older Hub?');

    // Exact "THEO verify worker B" on legacy-root stays legacy worker route (no chat fields)!
    await setComposerText('THEO verify worker B');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeLegacyBlock + 1}`, 'exact THEO verify worker B sent on legacy-root');
    const legacyVerifyCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(legacyVerifyCmd.parentId, 'legacy-root');
    assert.equal(legacyVerifyCmd.linkedMode, undefined);
    assert.equal(legacyVerifyCmd.linkedSourceId, undefined);

    // 6. Test legacy current and stale Planned workers separately.
    // 6a. Stale plan root ('root') in explicit Planned worker mode -> rejected by Hub worker check, draft & parent kept.
    await js('window.__theoTestWs.openNewLinkedSession("root", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "root"', 'linked draft on stale root');
    await js('document.querySelector("#composer-linked-mode [data-linked-mode-pick=\\"worker\\"]").click()');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'worker');
    await setComposerText('THEO verify worker A');
    await submitComposer();
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "error"', 'stale worker plan rejected');
    const staleWorkerCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(staleWorkerCmd.linkedMode, undefined);
    assert.equal(staleWorkerCmd.linkedSourceId, undefined);
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy").textContent'),
      /older Hub.*Recheck the plan only/i);
    assert.equal(await js('document.getElementById("composer-input").value'), 'THEO verify worker A');
    await setComposerText('');

    // 6b. Current plan root ('current-root') in explicit Planned worker mode -> verifies worker and returns receipt to parent!
    await js('window.__theoTestWs.openNewLinkedSession("current-root", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "current-root"', 'linked draft on current-root');
    await js('document.querySelector("#composer-linked-mode [data-linked-mode-pick=\\"worker\\"]").click()');
    const sentBeforeCurWorker = await js('window.__synthHub.sentCommands.length');
    await setComposerText('THEO verify worker B');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeCurWorker + 1}`, 'verified worker probe sent');
    const curWorkerCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(curWorkerCmd.parentId, 'current-root');
    assert.equal(curWorkerCmd.linkedMode, undefined);
    assert.equal(curWorkerCmd.linkedSourceId, undefined);
    await wait('document.getElementById("chat-stream").innerText.includes("THEO-OK-")', 'worker probe returned THEO-OK');
    // Return receipt to current-root
    await js('document.querySelector("#ide-sidebar-tree .ide-tree-row[data-ide-open-session=\\"current-root\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "current-root"', 'opened current-root');
    await setComposerText('THEO verify results');
    await submitComposer();
    await wait('document.getElementById("chat-stream").innerText.includes("Verified worker receipt for B")', 'parent receipt confirmed');

    // 6c. P1: Selecting that verified worker (which projects planReview: 'Worker · result delivered to parent' WITHOUT linkedChatV1) under capable same-device parent 'current-root' shows NO old-Hub warning and sends Linked chat cleanly; whereas a worker with planReview under incapable 'legacy-root' still warns and blocks!
    const verifiedWorkerId = await js('window.__synthHub.rows.find(r => r.parentId === "current-root" && r.workerId === "B")?.id || ""');
    assert.ok(verifiedWorkerId, 'verified worker B row exists');
    const verifiedWorkerFields = await js(`(() => {
      const r = window.__synthHub.rows.find(x => x.id === ${JSON.stringify(verifiedWorkerId)});
      return { planReview: r?.planReview || '', linkedChatV1: Boolean(r?.linkedChatV1) };
    })()`);
    assert.deepEqual(verifiedWorkerFields, { planReview: 'Worker \u00b7 result delivered to parent', linkedChatV1: false });
    await js(`window.__theoTestWs.openNewLinkedSession(${JSON.stringify(verifiedWorkerId)}, "claude")`);
    await wait(`document.getElementById("composer-linked-mode").dataset.linkedSource === ${JSON.stringify(verifiedWorkerId)}`,
      'selected verified worker as source under capable parent');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone || ""'), '',
      'Capable same-device parent must not show false old-Hub warning on verified worker source');
    const sentBeforeWorkerSourceChat = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Question using verified worker source');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeWorkerSourceChat + 1}`, 'linked chat from verified worker source sent');
    const workerSourceChatCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(workerSourceChatCmd.parentId, 'current-root');
    assert.equal(workerSourceChatCmd.linkedSourceId, verifiedWorkerId);
    assert.equal(workerSourceChatCmd.linkedMode, 'chat');

    // Verify legacy-root worker child (truly incapable host: neither parent nor worker has linkedChatV1) STILL displays old-Hub warning and blocks send!
    const legacyWorkerId = await js('window.__synthHub.rows.find(r => r.parentId === "legacy-root" && r.workerId === "B")?.id || ""');
    assert.ok(legacyWorkerId, 'legacy-root worker row exists');
    await js(`(() => {
      const lw = window.__synthHub.rows.find(r => r.id === ${JSON.stringify(legacyWorkerId)});
      if (lw) lw.planReview = 'Worker \u00b7 result delivered to parent';
      window.__pushHubState();
    })()`);
    await js(`window.__theoTestWs.openNewLinkedSession(${JSON.stringify(legacyWorkerId)}, "claude")`);
    await wait(`document.getElementById("composer-linked-mode").dataset.linkedSource === ${JSON.stringify(legacyWorkerId)}`,
      'selected worker under incapable legacy-root');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy").textContent'), /Update THEO Hub/i);
    await setComposerText('');

    // 6d. P0: Save a linked-chat draft on 'current-root', Open parent, remove BOTH linkedChatV1 AND planReview (rollback), then reopen via New linked session -> saved explicit 'chat' mode is preserved (never erased to ordinary send) and blocked until capability returns!
    await js('window.__theoTestWs.openNewLinkedSession("current-root", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "current-root"', 'linked chat draft on current-root');
    await setComposerText('Saved linked chat across capability removal');
    await js('document.querySelector("#composer-linked-mode [data-linked-open-parent=\\"current-root\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "current-root"', 'opened parent current-root');
    const savedCurPlanMeta = await js(`(() => {
      const cr = window.__synthHub.rows.find(r => r.id === 'current-root');
      const prev = { linkedChatV1: cr.linkedChatV1, planReview: cr.planReview };
      delete cr.linkedChatV1;
      delete cr.planReview;
      window.__pushHubState();
      return prev;
    })()`);
    await js('window.__theoTestWs.openNewLinkedSession("current-root", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"',
      'reopened saved draft via openNewLinkedSession after capability removal');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionLinkedMode'), 'chat',
      'Explicit saved chat mode must be preserved when reopened under rollback');
    assert.equal(await js('document.getElementById("composer-linked-mode").hidden'), false);
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Saved linked chat across capability removal');
    const sentBeforeRollbackDraftSend = await js('window.__synthHub.sentCommands.length');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeRollbackDraftSend,
      'Preserved chat mode must block send while capability is absent');
    // Restore capability on current-root -> warning clears and draft sends as Linked chat!
    await js(`((prev) => {
      const cr = window.__synthHub.rows.find(r => r.id === 'current-root');
      cr.linkedChatV1 = prev.linkedChatV1;
      cr.planReview = prev.planReview;
      window.__pushHubState();
    })(${JSON.stringify(savedCurPlanMeta)})`);
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeRollbackDraftSend + 1}`, 'resumed send after capability restored');
    assert.equal(await js('window.__synthHub.sentCommands.at(-1).linkedMode'), 'chat');

    // 6e. Acceptance workflow: Codex checked plan root ('codex-plan-root') and Codex child ('codex-diag-child') visibly preselect Claude Code on a brand new empty Linked chat when Claude is supported on the owning PC, succeed on first Send without altering the Codex session, preserve ordinary Codex links ('codex-plain-root'), and avoid preselecting Claude if Claude is signed out!
    await js('window.__theoTestWs.openNewLinkedSession("codex-plan-root", "codex")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "codex-plan-root"',
      'opened fresh linked chat from Codex plan root');
    const codexRootPreselect = await js(`({
      composerMode: window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode,
      modelLabel: document.getElementById('composer-model-label')?.textContent?.trim() || '',
      draftRowProv: document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.dataset.sessionProv || '',
      stripCopy: document.querySelector('#composer-linked-mode .composer-linked-copy')?.textContent || '',
      codexRootStillCodex: window.__synthHub.rows.find(r => r.id === 'codex-plan-root')?.provider
    })`);
    assert.equal(codexRootPreselect.composerMode, 'new-claude', 'Fresh Linked chat from Codex plan root must visibly preselect Claude Code');
    assert.match(codexRootPreselect.modelLabel, /Claude|Opus/i);
    assert.equal(codexRootPreselect.draftRowProv, 'claude');
    assert.match(codexRootPreselect.stripCopy, /Claude Code answers from this source/i);
    assert.equal(codexRootPreselect.codexRootStillCodex, 'codex');

    // Open Codex child ('codex-diag-child') in desktop chat, start a fresh Linked chat from it, and press Send immediately -> succeeds as Claude chat!
    await js('document.querySelector("#ide-sidebar-tree .ide-tree-row[data-ide-open-session=\\"codex-diag-child\\"]")?.click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "codex-diag-child"', 'viewing codex-diag-child');
    await js('window.__theoTestWs.openNewLinkedSession("codex-diag-child", "codex")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "codex-diag-child"',
      'opened fresh linked chat from Codex child');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-claude');
    const sentBeforeCodexChat = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Is this live?');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeCodexChat + 1}`, 'Codex-rooted Linked chat sent via preselected Claude Code');
    const codexToClaudeCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(codexToClaudeCmd.provider, 'claude');
    assert.equal(codexToClaudeCmd.parentId, 'codex-plan-root');
    assert.equal(codexToClaudeCmd.linkedSourceId, 'codex-diag-child');
    assert.equal(codexToClaudeCmd.linkedMode, 'chat');
    await wait('document.getElementById("chat-stream").innerText.includes("Build 905 merged on Codex")',
      'Claude chat answered from Codex child source');
    assert.equal(await js('window.__synthHub.rows.find(r => r.id === "codex-plan-root")?.provider'), 'codex');
    assert.equal(await js('window.__synthHub.rows.find(r => r.id === "codex-diag-child")?.provider'), 'codex');

    // Ordinary Codex link ('codex-plain-root', no checked plan) preserves Codex provider & Context prefill!
    await js('window.__theoTestWs.openNewLinkedSession("codex-plain-root", "codex")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'ordinary Codex linked draft');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-codex',
      'Ordinary link without checked plan keeps Codex provider');
    assert.equal(await js('document.getElementById("composer-linked-mode").hidden'), true);
    assert.match(await js('document.getElementById("composer-input").value'), /^Context: \[Plan: Codex ordinary investigation\]\(conversation:\/\/codex-plain-root\)/);
    await setComposerText('');

    // When Claude Code is NOT supported (signed out) on the owning PC, opening Linked chat on codex-plan-root does not preselect unsigned-in Claude!
    await js(`(() => {
      const st = window.__theoTestWs.getState();
      st.providers.claude.signedIn = false;
      for (const a of st.providers.claude.accounts) {
        a.signedOut = true;
        a.account.signedOut = true;
        a.account.available = false;
      }
      document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="codex-plan-root"]')?.click();
      window.__theoTestWs.openNewLinkedSession('codex-plan-root', 'codex');
    })()`);
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-codex',
      'Must not preselect Claude Code when Claude is unavailable on owning PC');
    await js(`(() => {
      const st = window.__theoTestWs.getState();
      st.providers.claude.signedIn = true;
      for (const a of st.providers.claude.accounts) {
        a.signedOut = false;
        a.account.signedOut = false;
        a.account.available = true;
      }
      window.__pushHubState();
    })()`);

    // 6f. Explicit-choice regressions:
    // (1) Relinking an existing ordinary draft with typed text and an explicitly selected provider/model override to a checked Codex source preserves provider, modelOverride, and typed text!
    await js('window.__theoTestWs.openNewLinkedSession("plain-root", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'ordinary draft opened');
    await js(`(() => {
      document.getElementById('composer-model-btn').click();
      document.querySelector('#model-picker-providers [data-picker-provider="antigravity"]').click();
      document.getElementById('btn-close-model-picker').click();
    })()`);
    await setComposerText('Context: [Plan: Ordinary notes thread](conversation://plain-root)\n\nRelinked ordinary draft keeps explicit provider and model');
    await js('document.getElementById("btn-chat-more").click()');
    await js('document.getElementById("btn-chat-more-link").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'picker opened on existing ordinary draft');
    await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"codex-diag-child\\"]").click()');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "codex-diag-child"',
      'relinked existing ordinary draft to checked Codex child');
    const afterRelinkToCodex = await js(`(() => {
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      const meta = JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}').items?.['__new__'] || {};
      return {
        composerMode: p.composerMode,
        parentId: p.newSessionParentId,
        sourceId: p.newSessionSourceId,
        box: document.getElementById('composer-input').value,
        savedOv: meta.modelOverride || null
      };
    })()`);
    assert.equal(afterRelinkToCodex.composerMode, 'new-antigravity', 'Relinking existing ordinary draft must not override explicit provider to Claude');
    assert.equal(afterRelinkToCodex.parentId, 'codex-plan-root');
    assert.equal(afterRelinkToCodex.sourceId, 'codex-diag-child');
    assert.equal(afterRelinkToCodex.box, 'Relinked ordinary draft keeps explicit provider and model');
    assert.equal(afterRelinkToCodex.savedOv?.provider, 'antigravity');
    assert.equal(afterRelinkToCodex.savedOv?.modelId, 'gemini-4-carbon');
    assert.equal(afterRelinkToCodex.savedOv?.effort, 'high');
    await setComposerText('');

    // (2) Reopening a saved same-root linked chat preserves explicit model, effort, and account (while fresh Codex source with no choice still defaults to Claude)!
    await js('document.querySelector("#ide-sidebar-tree .ide-tree-row[data-ide-open-session=\\"codex-diag-child\\"]")?.click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "codex-diag-child"', 'back on codex-diag-child');
    await js('window.__theoTestWs.openNewLinkedSession("codex-diag-child", "codex")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "codex-diag-child"', 'fresh linked chat on codex-diag-child');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-claude');
    await js(`(() => {
      document.getElementById('composer-model-btn').click();
      document.querySelector('#model-picker-accounts [data-picker-select-account="claude:secondary"]')?.click();
      document.querySelector('#model-picker-popover [data-select-model-combo="claude-sonnet-5-6:medium"]')?.click();
    })()`);
    await setComposerText('Is this live with explicit Sonnet medium and secondary account?');
    await js('document.querySelector("#composer-linked-mode [data-linked-open-parent=\\"codex-plan-root\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "codex-plan-root"', 'opened codex-plan-root');
    await js('window.__theoTestWs.openNewLinkedSession("codex-plan-root", "codex")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'reopened same-root linked chat');
    const reopenedExplicitOv = await js(`(() => {
      const storeOv = JSON.parse(localStorage.getItem('theo_composer_drafts_v1') || '{}').items?.['__new__']?.modelOverride || null;
      return {
        mode: window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode,
        source: document.getElementById('composer-linked-mode').dataset.linkedSource,
        label: document.getElementById('composer-model-label')?.textContent?.trim() || '',
        storeOv
      };
    })()`);
    assert.equal(reopenedExplicitOv.mode, 'new-claude');
    assert.equal(reopenedExplicitOv.source, 'codex-diag-child');
    assert.match(reopenedExplicitOv.label, /Sonnet 5\.6/i);
    assert.equal(reopenedExplicitOv.storeOv?.modelId, 'claude-sonnet-5-6');
    assert.equal(reopenedExplicitOv.storeOv?.effort, 'medium');
    assert.equal(reopenedExplicitOv.storeOv?.accountId, 'claude:secondary');
    const sentBeforeExplicitOvSend = await js('window.__synthHub.sentCommands.length');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeExplicitOvSend + 1}`, 'sent reopened linked chat with explicit model/effort/account');
    const explicitOvCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(explicitOvCmd.provider, 'claude');
    assert.match(String(explicitOvCmd.model || ''), /sonnet-5-6/i);
    assert.equal(explicitOvCmd.effort, 'medium');
    assert.equal(explicitOvCmd.accountId, 'claude:secondary');

    // (3) Check #122 parity: Antigravity child under a read-only non-plan Codex root opens new-antigravity with only automatic prefill, and then New linked session on its read-only Codex root switches to new-claude!
    await js(`(() => {
      const hub = window.__synthHub;
      if (!hub.rows.some(r => r.id === 'ro-codex-root')) {
        const ts = Date.now() - 9000;
        hub.rows.push(
          { id: 'ro-codex-root', provider: 'codex', title: 'Ledger rule in Codex', folder: 'theo', status: 'idle', deviceId: 'pc-synth-v1', at: ts, updatedAt: ts, open: true },
          { id: 'ro-agy-kid', provider: 'antigravity', title: 'AGY child under read-only Codex', folder: 'theo', parentId: 'ro-codex-root', parentUpdatedAt: ts + 100, status: 'idle', deviceId: 'pc-synth-v1', at: ts + 100, updatedAt: ts + 100, open: true }
        );
        window.__pushHubState();
      }
    })()`);
    await js('window.__theoTestWs.openNewLinkedSession("ro-agy-kid", "antigravity")');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-antigravity');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'ro-codex-root');
    await js('window.__theoTestWs.openNewLinkedSession("ro-codex-root", "codex")');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-claude',
      '#122 read-only non-plan Codex root with only automatic prefill must switch to new-claude');
    assert.match(await js('document.getElementById("composer-input").value'),
      /^Context: \[Plan: Ledger rule in Codex\]\(conversation:\/\/ro-codex-root\)/);
    await setComposerText('');

    // 7. No plan => existing behavior unchanged.
    await js('window.__theoTestWs.openNewLinkedSession("plain-root", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'ordinary linked draft');
    assert.equal(await js('document.getElementById("composer-linked-mode").hidden'), true, 'No plan hides linked mode strip');
    assert.match(await js('document.getElementById("composer-input").value'), /^Context: \[Plan: Ordinary notes thread\]\(conversation:\/\/plain-root\)/);
    const sentBeforePlain = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Context: [Plan: Ordinary notes thread](conversation://plain-root)\n\nOrdinary question');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforePlain + 1}`, 'ordinary linked send');
    const plainCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(plainCmd.parentId, 'plain-root');
    assert.equal(plainCmd.linkedMode, undefined);
    assert.equal(plainCmd.linkedSourceId, undefined);

    // 7b. Wave 2 Blocker #2 & P0: Selected checked child ('checked-child') under an ordinary root ('ordinary-root') routes to Linked chat, keeps ordinary-root for grouping, uses checked-child only, handles picker + prefill for both, protects mixed-version legacy child, blocks restored chat lacking both linkedChatV1 and planReview, and pins delivery to owning PC!
    await js(`(() => {
      const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="checked-child"]');
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 90 }));
      return true;
    })()`);
    await wait('Boolean(document.querySelector("#ide-context-menu:not([hidden]) [data-ctx-menu-act=\\"new-linked\\"][data-id=\\"checked-child\\"]"))',
      'New Linked Session offered on checked-child under ordinary-root');
    await js('document.querySelector("#ide-context-menu [data-ctx-menu-act=\\"new-linked\\"][data-id=\\"checked-child\\"]").click()');
    await wait('!document.getElementById("composer-linked-mode").hidden', 'linked mode strip visible for checked-child');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'ordinary-root');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'checked-child');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    assert.equal(await js('document.getElementById("composer-input").value'), '', 'No automatic Context prefill on checked child');

    // The picker sets an ordinary parent without adding text. Switching back restores Linked chat.
    await js('document.querySelector("#composer-linked-mode [data-linked-change-source]").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'picker opened from checked-child draft');
    await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"plain-root\\"]").click()');
    await wait('document.getElementById("composer-linked-mode").hidden === true', 'ordinary root hides linked strip');
    assert.equal(await js('document.getElementById("composer-input").value'), '', 'picker keeps an empty draft empty');
    await js('document.getElementById("btn-chat-more").click()');
    await js('document.getElementById("btn-chat-more-link").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'picker reopened from plain-root draft');
    assert.match(await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"checked-child\\"]")?.innerText || ""'), /Checked plan/);
    await js('document.querySelector("#link-parent-list [data-link-parent-pick=\\"checked-child\\"]").click()');
    await wait('!document.getElementById("composer-linked-mode").hidden', 'picker switched back to checked-child Linked chat');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'ordinary-root');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'checked-child');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    assert.equal(await js('document.getElementById("composer-input").value'), '', 'Switching back to checked-child strips automatic Context prefill');

    // Pinning check: even if another online PC is selected in prefs, Linked chat pins targetDeviceId to owning PC ('pc-synth-v1').
    await js(`(() => {
      window.__synthHub.extraDevices = [{ id: 'pc-other-v1', name: 'Other PC', online: true }];
      window.__pushHubState();
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.composerTargetDevice = 'pc-other-v1';
    })()`);
    const sentBeforeCheckedChild = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Is this live?');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeCheckedChild + 1}`, 'checked-child linked chat sent');
    const checkedChildCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(checkedChildCmd.parentId, 'ordinary-root');
    assert.equal(checkedChildCmd.linkedSourceId, 'checked-child');
    assert.equal(checkedChildCmd.linkedMode, 'chat');
    assert.equal(checkedChildCmd.targetDeviceId, 'pc-synth-v1', 'Must pin delivery to owning PC, never composerTargetDevice pc-other-v1');
    await wait('document.getElementById("chat-stream").innerText.includes("Build 903 staged")', '903 reply from checked-child');
    assert.doesNotMatch(await js('document.getElementById("chat-stream").innerText'), /950/, 'No ordinary-root 950 text mixed into checked-child answer');
    const childPlanChatId = await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId');
    assert.match(childPlanChatId, /^synth-chat-/);
    await js(`(() => {
      window.__synthHub.extraDevices = [];
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.composerTargetDevice = 'auto';
      window.__pushHubState();
    })()`);

    // 7c. V Finding 2 regressions: answer-only linked chats (linkedChatV1:true, linkedMode:'chat') must NEVER be classified as checked-plan owners!
    // (a) Link Picker must NOT tag answer-only linked chats ('createdChatId' under 'root' or 'childPlanChatId' under 'ordinary-root') as "Checked plan", while genuine checked-plan owners ('root', 'checked-child') keep "Checked plan".
    await js('window.__theoTestWs.openNewLinkedSession("checked-child", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "checked-child"', 'linked draft on checked-child');
    await js('document.querySelector("#composer-linked-mode [data-linked-change-source]").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'link picker open for Finding 2 label check');
    const pickerPlanTags = await js(`((chatUnderRoot, chatUnderOrdinary) => ({
      rootText: document.querySelector('#link-parent-list [data-link-parent-pick="root"]')?.innerText || '',
      checkedChildText: document.querySelector('#link-parent-list [data-link-parent-pick="checked-child"]')?.innerText || '',
      chatUnderRootText: document.querySelector('#link-parent-list [data-link-parent-pick="' + chatUnderRoot + '"]')?.innerText || '',
      chatUnderOrdinaryText: document.querySelector('#link-parent-list [data-link-parent-pick="' + chatUnderOrdinary + '"]')?.innerText || ''
    }))(${JSON.stringify(createdChatId)}, ${JSON.stringify(childPlanChatId)})`);
    assert.match(pickerPlanTags.rootText, /Checked plan/, 'Genuine checked root stays tagged Checked plan');
    assert.match(pickerPlanTags.checkedChildText, /Checked plan/, 'Source-owned checked child stays tagged Checked plan');
    assert.ok(pickerPlanTags.chatUnderRootText.length > 0, 'Answer-only chat under root listed in Link Picker');
    assert.doesNotMatch(pickerPlanTags.chatUnderRootText, /Checked plan/, 'Answer-only linked chat under root must not be tagged Checked plan');
    assert.ok(pickerPlanTags.chatUnderOrdinaryText.length > 0, 'Answer-only chat under ordinary-root listed in Link Picker');
    assert.doesNotMatch(pickerPlanTags.chatUnderOrdinaryText, /Checked plan/, 'Answer-only linked chat under ordinary-root must not be tagged Checked plan');

    // (c1) Picking answer-only 'childPlanChatId' under 'ordinary-root' in Link Picker switches to an ordinary link (preserving any typed draft text) and never submits a failing linkedMode:'chat' send against (ordinary-root, childPlanChatId)!
    await js('document.getElementById("link-parent-close").click()');
    await setComposerText('Context: [My reference](conversation://unrelated)\n\nDraft kept when switching source from checked-child to answer-only sibling');
    await js('document.querySelector("#composer-linked-mode [data-linked-change-source]").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'reopened picker to select childPlanChatId');
    await js(`document.querySelector('#link-parent-list [data-link-parent-pick="${childPlanChatId}"]').click()`);
    await wait('document.getElementById("composer-linked-mode").hidden === true',
      'picking answer-only chat under non-plan root exits Linked chat mode');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'ordinary-root');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionLinkedMode'), '');
    assert.equal(await js('document.getElementById("composer-input").value'),
      'Context: [My reference](conversation://unrelated)\n\nDraft kept when switching source from checked-child to answer-only sibling');
    const sentBeforeChildChatOrdinary = await js('window.__synthHub.sentCommands.length');
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeChildChatOrdinary + 1}`,
      'ordinary link from answer-only child under ordinary-root sent cleanly');
    const childChatOrdinaryCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(childChatOrdinaryCmd.parentId, 'ordinary-root');
    assert.equal(childChatOrdinaryCmd.linkedMode, undefined, 'Must not send failing linkedMode:chat against ordinary-root + answer-only chat');

    // (c2) Context menu, sub-row action, Chat More, and Alt+L / openNewLinkedSession on 'childPlanChatId' under 'ordinary-root':
    // menus do not misclassify 'childPlanChatId' as a plan owner, protected checked-child drafts stay protected, and fresh openNewLinkedSession(childPlanChatId) opens an ordinary link!
    const childChatMenuFlags = await js(`((cid) => {
      const row = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="' + cid + '"]');
      const inlineNewLinked = Boolean(row?.querySelector('[data-ide-sess-act="new-linked"]'));
      row?.click();
      const chatMoreNewLinkedHidden = Boolean(document.getElementById('btn-chat-more-new-linked')?.hidden);
      row?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 95 }));
      const ctxNewLinked = Boolean(document.querySelector('#ide-context-menu:not([hidden]) [data-ctx-menu-act="new-linked"][data-id="' + cid + '"]'));
      document.body.click();
      return { inlineNewLinked, chatMoreNewLinkedHidden, ctxNewLinked };
    })(${JSON.stringify(childPlanChatId)})`);
    assert.deepEqual(childChatMenuFlags, {
      inlineNewLinked: false,
      chatMoreNewLinkedHidden: true,
      ctxNewLinked: false
    }, 'Answer-only linked chat under ordinary-root must not offer plan-owner child New Linked Session');

    // Protected draft on (ordinary-root, checked-child) stays protected if openNewLinkedSession(childPlanChatId) is invoked!
    await js('window.__theoTestWs.openNewLinkedSession("checked-child", "claude")');
    await setComposerText('Protected checked-child draft');
    await js(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${childPlanChatId}"]')?.click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(childPlanChatId)}`,
      'viewing childPlanChatId with saved checked-child draft');
    await js(`window.__theoTestWs.openNewLinkedSession(${JSON.stringify(childPlanChatId)}, "claude")`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'reopened saved same-root draft');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'checked-child',
      'Protected checked-child draft keeps checked-child source');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Protected checked-child draft');
    await setComposerText('');

    // With empty draft, Alt+L / openNewLinkedSession on 'childPlanChatId' opens an ordinary link under 'ordinary-root' (never failing linkedMode:'chat')!
    await js(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${childPlanChatId}"]')?.click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(childPlanChatId)}`,
      'focused childPlanChatId for Alt+L');
    await js(`(() => {
      document.activeElement?.blur?.();
      (document.getElementById('view-chat') || document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true })
      );
    })()`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'Alt+L on childPlanChatId opened draft');
    assert.equal(await js('document.getElementById("composer-linked-mode").hidden'), true);
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionLinkedMode'), '');
    assert.match(await js('document.getElementById("composer-input").value'),
      /^Context: \[Plan: Ordinary family root\]\(conversation:\/\/ordinary-root\)/);
    await setComposerText('');

    // Defense-in-depth: if prefs carry stale (ordinary-root, childPlanChatId, linkedMode:'chat'), resolveLinkedPlanState blocks locally without sending!
    await js(`((cid) => {
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.newSessionParentId = 'ordinary-root';
      p.newSessionSourceId = cid;
      p.newSessionLinkedMode = 'chat';
      window.__theoTestWs.renderAll();
    })(${JSON.stringify(childPlanChatId)})`);
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "warn"',
      'stale chat mode against (ordinary-root, answer-only chat) warns locally');
    const sentBeforeStaleChatSource = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Blocked locally instead of Hub refusal loop');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeStaleChatSource,
      'Must block locally and never send failing linkedMode:chat against ordinary-root + answer-only chat');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Blocked locally instead of Hub refusal loop');
    await setComposerText('');

    // (b) Unlinked answer-only linked chat: unlinking leaves it as a root with linkedChatV1:true, linkedMode:'chat'; Link Picker does not tag it "Checked plan" and New Linked Session opens an ordinary link!
    await js(`((cid) => {
      const r = window.__synthHub.rows.find((x) => x.id === cid);
      r.parentId = '';
      r.parentUpdatedAt = Date.now() + 1000;
      window.__pushHubState();
    })(${JSON.stringify(childPlanChatId)})`);
    await js('window.__theoTestWs.openNewLinkedSession("plain-root", "claude")');
    await js('document.getElementById("btn-chat-more").click()');
    await js('document.getElementById("btn-chat-more-link").click()');
    await wait('!document.getElementById("link-parent-modal").hidden', 'picker open for unlinked answer-only chat');
    const unlinkedPickerLabel = await js(`document.querySelector('#link-parent-list [data-link-parent-pick="${childPlanChatId}"]')?.innerText || ''`);
    assert.ok(unlinkedPickerLabel.length > 0, 'Unlinked answer-only chat visible in Link Picker');
    assert.doesNotMatch(unlinkedPickerLabel, /Checked plan/, 'Unlinked answer-only chat must not be tagged Checked plan');
    await js('document.getElementById("link-parent-close").click()');
    await setComposerText('');
    await js(`window.__theoTestWs.openNewLinkedSession(${JSON.stringify(childPlanChatId)}, "claude")`);
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"',
      'New Linked Session on unlinked answer-only chat');
    assert.equal(await js('document.getElementById("composer-linked-mode").hidden'), true,
      'Unlinked answer-only chat must open an ordinary link, not Linked chat');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), childPlanChatId);
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionLinkedMode'), '');
    assert.match(await js('document.getElementById("composer-input").value'),
      new RegExp('^Context: \\[Plan: .*\\]\\(conversation://' + childPlanChatId + '\\)'));
    const sentBeforeUnlinkedChatChild = await js('window.__synthHub.sentCommands.length');
    await setComposerText(`Context: [Plan: Is this live?](conversation://${childPlanChatId})\n\nOrdinary follow-on from unlinked chat`);
    await submitComposer();
    await wait(`window.__synthHub.sentCommands.length === ${sentBeforeUnlinkedChatChild + 1}`,
      'ordinary link under unlinked answer-only chat sent');
    const unlinkedChatChildCmd = await js('window.__synthHub.sentCommands.at(-1)');
    assert.equal(unlinkedChatChildCmd.parentId, childPlanChatId);
    assert.equal(unlinkedChatChildCmd.linkedMode, undefined);

    // 7d. V Finding 4 regression: archived answer-only linked chat opened from History on an up-to-date Hub shows History restore guidance (never false "Update THEO Hub"), blocks send while preserving draft, and resumes once moved to recent!
    await js(`((cid) => {
      const r = window.__synthHub.rows.find((x) => x.id === cid);
      r.archived = true;
      window.__pushHubState();
      document.querySelector('#history-desktop [data-history-toggle]')?.click();
    })(${JSON.stringify(createdChatId)})`);
    await wait(`Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${createdChatId}"]'))`,
      'archived answer-only chat visible in History');
    await js(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${createdChatId}"]').click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(createdChatId)}`,
      'opened archived answer-only chat from History');
    const archivedStripBeforeSend = await js(`({
      hidden: document.getElementById('composer-linked-mode').hidden,
      tone: document.getElementById('composer-linked-mode').dataset.tone || '',
      copy: document.querySelector('#composer-linked-mode .composer-linked-copy')?.textContent || ''
    })`);
    assert.equal(archivedStripBeforeSend.hidden, false);
    assert.equal(archivedStripBeforeSend.tone, 'warn');
    assert.equal(
      archivedStripBeforeSend.copy,
      'This linked chat is in History. Move it to recent before asking follow-up questions.'
    );
    assert.doesNotMatch(archivedStripBeforeSend.copy, /Update THEO Hub/i);
    const sentBeforeArchivedChatFollowUp = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Follow-up while linked chat is in History');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeArchivedChatFollowUp,
      'Archived linked chat must block follow-up send locally');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Follow-up while linked chat is in History');
    assert.equal(
      await js('document.querySelector("#composer-linked-mode .composer-linked-copy")?.textContent || ""'),
      'This linked chat is in History. Move it to recent before asking follow-up questions.'
    );
    // Restore the session, reload and confirm the archived warning has cleared.
    await js(`((cid) => {
      const r = window.__synthHub.rows.find((x) => x.id === cid);
      r.archived = false;
      r.restoredAt = Date.now();
      window.__synthHub.threads[cid].archived = false;
      window.__pushHubState();
      document.querySelector('#ide-sidebar-filters [data-side-filter="all"]')?.click();
    })(${JSON.stringify(createdChatId)})`);
    await reload();
    await js(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${createdChatId}"]')?.click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(createdChatId)}`, 'restored linked chat is viewable');
    await wait('!document.getElementById("composer-linked-mode").dataset.tone',
      'restoring linked chat from History clears warning');
    await setComposerText('');

    // Mixed-version legacy child ('mixed-legacy-child' has planReview without linkedChatV1 under 'ordinary-root') warns & blocks Linked chat locally.
    await js('window.__theoTestWs.openNewLinkedSession("mixed-legacy-child", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "mixed-legacy-child"', 'opened mixed-legacy-child');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    const sentBeforeMixedLegacy = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Question on mixed legacy child');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeMixedLegacy, 'Mixed legacy child without linkedChatV1 must block locally');
    await setComposerText('');

    // P0: Restored chat draft on a row WITHOUT linkedChatV1 AND WITHOUT planReview must NOT send to old Hub!
    await js(`(() => {
      window.__theoTestWs.openNewLinkedSession('plain-root', 'claude');
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.newSessionLinkedMode = 'chat';
      window.__theoTestWs.renderAll();
    })()`);
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "warn"', 'restored chat without linkedChatV1/planReview warns');
    const sentBeforeUncapChat = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Restored chat on rolled-back Hub without planReview');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeUncapChat,
      'P0: Restored chat without linkedChatV1 and without planReview must require positive capability and never send');
    await setComposerText('');

    // 8. Rollback protection: Hub rolls back (no longer projects linkedChatV1), follow-up AND user turn edit on answer-only child are blocked locally BEFORE mutating transcript or draft!
    await js(`document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${createdChatId}"]')?.click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(createdChatId)}`,
      'focused answer-only child before rollback');
    await js('window.__synthHub.rollbackOldHub = true; window.__pushHubState();');
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "warn"', 'rollback warning shown on answer-only child');
    const sentBeforeRollbackSend = await js('window.__synthHub.sentCommands.length');
    await setComposerText('Follow-up after Hub rollback');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeRollbackSend,
      'Rollback must block provider execution when answer-only capability is absent');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Follow-up after Hub rollback');
    await setComposerText('');

    // P1: Turn edit on answer-only child after rollback must block BEFORE truncating transcript, mutating row status, or clearing active edit draft.
    const msgSnapBeforeEdit = await js(`JSON.stringify((window.__theoTestWs.getThreadsCache()[${JSON.stringify(createdChatId)}]?.messages || []).map(m => ({ id: m.id, role: m.role, text: m.text })))`);
    await js('document.querySelector("#chat-stream [data-edit-user-turn]")?.click()');
    await wait('Boolean(document.querySelector("#chat-stream .user-edit-textarea"))', 'opened user turn edit box');
    await js(`(() => {
      const box = document.querySelector('#chat-stream .user-edit-textarea');
      box.value = 'Edited turn after rollback';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#chat-stream [data-user-edit-submit="1"]')?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    const afterRollbackEdit = await js(`({
      sent: window.__synthHub.sentCommands.length,
      msgs: JSON.stringify((window.__theoTestWs.getThreadsCache()[${JSON.stringify(createdChatId)}]?.messages || []).map(m => ({ id: m.id, role: m.role, text: m.text }))),
      rowStatus: (window.__theoTestWs.getState()?.rows || []).find(r => r.id === ${JSON.stringify(createdChatId)})?.status || '',
      editBoxStillOpen: Boolean(document.querySelector('#chat-stream .user-edit-textarea')),
      editDraft: document.querySelector('#chat-stream .user-edit-textarea')?.value || ''
    })`);
    assert.equal(afterRollbackEdit.sent, sentBeforeRollbackSend, 'Rollback edit must send 0 commands');
    assert.equal(afterRollbackEdit.msgs, msgSnapBeforeEdit, 'Rollback edit must not truncate or mutate transcript');
    assert.equal(afterRollbackEdit.rowStatus, 'idle', 'Rollback edit must not flip row status to working');
    assert.equal(afterRollbackEdit.editBoxStillOpen, true, 'Rollback edit keeps edit draft open');
    assert.equal(afterRollbackEdit.editDraft, 'Edited turn after rollback');

    assert.deepEqual(await js('window.__hubFailures'), []);
    } finally {
      await page.close().catch(() => {});
    }
  });

  await t.test('narrow mobile (390x844): touch New linked session on child-a, 0px overflow, 44px controls, reload follow-up and rejection recovery', async () => {
    const view = await openSynthAppPage(browser.cdp, { phone: true, width: 390, height: 844 });
    const { js, wait, reload, setComposerText, submitComposer, assertLayout, page } = view;
    try {
    // Expand root's children if collapsed on phone Sessions list, then open session actions sheet on child-a.
    await wait('Boolean(document.querySelector("#sessions-full-list .session-card[data-session-id=\\"root\\"]"))', 'phone root card');
    await js(`(() => {
      const subBtn = document.querySelector('#sessions-full-list .session-card[data-session-id="root"] [data-sub-toggle="root"]');
      if (subBtn && subBtn.getAttribute('aria-expanded') === 'false') subBtn.click();
    })()`);
    await wait('Boolean(document.querySelector("#sessions-full-list .session-card[data-session-id=\\"child-a\\"] [data-sess-ctx-menu=\\"child-a\\"]"))',
      'phone child-a card menu button');
    await js('document.querySelector("#sessions-full-list .session-card[data-session-id=\\"child-a\\"] [data-sess-ctx-menu=\\"child-a\\"]").click()');
    await wait('Boolean(document.querySelector("#ide-context-menu:not([hidden]) [data-ctx-menu-act=\\"new-linked\\"][data-id=\\"child-a\\"]"))',
      'phone action sheet offers New Linked Session on child-a');
    await js('document.querySelector("#ide-context-menu [data-ctx-menu-act=\\"new-linked\\"][data-id=\\"child-a\\"]").click()');
    await wait('!document.getElementById("composer-linked-mode").hidden', 'phone linked mode strip visible');

    // Verify 390px narrow mobile layout: 0px overflow and >= 44px touch targets!
    await assertLayout('#composer-linked-mode');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    assert.equal(await js('document.getElementById("composer-input").value'), '');

    // Send "Is this live?" on phone -> 901 unconfirmed, no 902.
    await setComposerText('Is this live?');
    await submitComposer();
    await wait('window.__synthHub.sentCommands.length === 1', 'phone linked chat send');
    const cmd1 = await js('window.__synthHub.sentCommands[0]');
    assert.equal(cmd1.parentId, 'root');
    assert.equal(cmd1.linkedSourceId, 'child-a');
    assert.equal(cmd1.linkedMode, 'chat');
    assert.equal(cmd1.prompt, 'Is this live?');

    await wait('document.getElementById("chat-stream").innerText.includes("Build 901")', 'phone 901 reply');
    const mobileReply = await js('document.getElementById("chat-stream").innerText');
    assert.match(mobileReply, /901[\s\S]*unconfirmed/i);
    assert.doesNotMatch(mobileReply, /902/);
    const chatId = await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId');

    // Reload on phone, navigate back into chatId, ask "Which build?" -> 901.
    await reload();
    await js(`(() => {
      if (window.__theoTestWs.getModelRecommenderApi().getPrefs().activeTab !== 'sessions') {
        document.querySelector('[data-phone-go="sessions"]')?.click();
      }
      const subBtn = document.querySelector('#sessions-full-list .session-card[data-session-id="root"] [data-sub-toggle="root"]');
      if (subBtn && subBtn.getAttribute('aria-expanded') === 'false') subBtn.click();
    })()`);
    await wait(`Boolean(document.querySelector('#sessions-full-list .session-card[data-session-id="${chatId}"]'))`, 'phone answer-only card after reload');
    await js(`document.querySelector('#sessions-full-list .session-card[data-session-id="${chatId}"]').click()`);
    await wait(`window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === ${JSON.stringify(chatId)}`, 'phone opened answer-only child');
    await assertLayout('#composer-linked-mode');

    await setComposerText('Which build?');
    await submitComposer();
    await wait('window.__synthHub.sentCommands.length === 2', 'phone follow-up sent');
    assert.equal(await js('window.__synthHub.sentCommands[1].linkedMode'), 'chat');
    await wait('document.getElementById("chat-stream").innerText.includes("Build 901 is the only build")', 'phone follow-up 901 answer');

    // Rejection on phone holds send note without retry button (noRetry:true) and keeps draft intact.
    await js('window.__synthHub.toolFreeUnavailable = true');
    await setComposerText('Phone draft preserved on rejection');
    await submitComposer();
    await wait('!document.getElementById("phone-send-note").hidden', 'phone held-send note shown');
    const phoneNote = await js(`({
      note: document.getElementById('phone-send-note-text').textContent,
      actHidden: document.getElementById('phone-send-note-act').hidden,
      box: document.getElementById('composer-input').value
    })`);
    assert.match(phoneNote.note, /tool-free.*mode is unavailable/i);
    assert.equal(phoneNote.actHidden, true, 'linked_chat noRetry:true must not offer Retry connection button on phone');
    assert.equal(phoneNote.box, 'Phone draft preserved on rejection');
    await assertLayout('#composer-linked-mode');

    // Ordinary offline noRetry:true refusal (check #147) MUST preserve "Retry connection" and "Send again when ready"!
    await js(`(() => {
      window.__synthHub.toolFreeUnavailable = false;
      const origQ = window.__THEO_TEST_QUARANTINE_RES;
      window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
        if (cmd && cmd.threadId === 'plain-root') {
          return { ok: false, noRetry: true, error: 'Computer offline' };
        }
        return origQ(cmd);
      };
      if (window.__theoTestWs.getModelRecommenderApi().getPrefs().activeTab !== 'sessions') {
        document.querySelector('#view-chat [data-phone-back]')?.click();
      }
    })()`);
    await wait('Boolean(document.querySelector("#sessions-full-list .session-card[data-session-id=\\"plain-root\\"]"))',
      'phone plain-root card visible');
    await js('document.querySelector("#sessions-full-list .session-card[data-session-id=\\"plain-root\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "plain-root"',
      'opened plain-root on phone');
    await setComposerText('keep this');
    await submitComposer();
    await wait('!document.getElementById("phone-send-note").hidden', 'ordinary offline refusal note shown');
    const ordinaryOfflineNote = await js(`({
      note: document.getElementById('phone-send-note-text').textContent,
      actHidden: document.getElementById('phone-send-note-act').hidden,
      actLabel: document.getElementById('phone-send-note-act').textContent.trim(),
      box: document.getElementById('composer-input').value
    })`);
    assert.match(ordinaryOfflineNote.note, /offline/i);
    assert.match(ordinaryOfflineNote.note, /send again/i);
    assert.equal(ordinaryOfflineNote.actHidden, false, 'Ordinary offline noRetry refusal must keep Retry connection button');
    assert.equal(ordinaryOfflineNote.actLabel, 'Retry connection');
    assert.equal(ordinaryOfflineNote.box, 'keep this');
    await setComposerText('');

    // V Finding 1 phone control regression: even with multi-PC fleet, composerTargetDevice='pc-other-v1', phoneDraftDeviceId='pc-other-v1', selectedDeviceFilter='pc-other-v1', and an ordinary root without row.deviceId, Linked chat on checked-child pins selector, sendRequest, cloudSend, and pendingNewSessionBind to 'pc-synth-v1'!
    await js(`(() => {
      window.__THEO_TEST_QUARANTINE_RES = (cmd) => {
        const hub = window.__synthHub;
        if (hub.holdNextDelivery) {
          hub.holdNextDelivery = false;
          return new Promise((resolve) => {
            window.__releasePhonePinHold = () => {
              const out = { ok: true, started: true, accepted: true, threadId: 'synth-phone-pin-1', id: 'synth-phone-pin-1', linkedMode: 'chat', linkedSourceId: 'checked-child' };
              hub.sentCommands.push(JSON.parse(JSON.stringify(cmd)));
              resolve({ ok: true, mode: 'local_ws', out });
            };
          });
        }
        return { ok: true, mode: 'local_ws' };
      };
      window.__synthHub.extraDevices = [{ id: 'pc-other-v1', name: 'Other PC', online: true }];
      const ord = window.__synthHub.rows.find((r) => r.id === 'ordinary-root');
      if (ord) delete ord.deviceId;
      window.__pushHubState();
      window.__theoTestWs.openNewLinkedSession('checked-child', 'claude');
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.composerTargetDevice = 'pc-other-v1';
      p.phoneDraftDeviceId = 'pc-other-v1';
      p.selectedDeviceFilter = 'pc-other-v1';
      window.__theoTestWs.renderAll();
      window.__synthHub.holdNextDelivery = true;
    })()`);
    const phoneSelectorState = await js(`({
      disabled: Boolean(document.getElementById('composer-device-select')?.disabled),
      value: document.getElementById('composer-device-select')?.value || ''
    })`);
    assert.deepEqual(phoneSelectorState, { disabled: true, value: 'pc-synth-v1' },
      'Phone destination selector must stay disabled and pinned to source device pc-synth-v1');
    await setComposerText('Phone multi-PC pinned send');
    await submitComposer();
    await wait('Object.keys(window.__theoTestWs.getThreadsCache()).some(k => k.startsWith("draft-new-"))',
      'phone draft created in flight');
    const phoneInFlightPin = await js(`(() => {
      const draftId = Object.keys(window.__theoTestWs.getThreadsCache()).find((k) => k.startsWith('draft-new-'));
      const saved = draftId ? window.__theoTestWs.getThreadsCache()[draftId]?.cloudSend : null;
      const stored = saved?.cmdId ? JSON.parse(localStorage.getItem('theo_delivery_v1:' + saved.cmdId) || '{}') : {};
      const bind = (window.__theoDelivery?.pending?.() || []).find((b) => b.draftThreadId === draftId);
      return {
        cloudTarget: saved?.targetDeviceId || '',
        storedTarget: stored.targetDeviceId || '',
        bindTarget: bind?.targetDeviceId || ''
      };
    })()`);
    assert.equal(phoneInFlightPin.cloudTarget, 'pc-synth-v1');
    assert.equal(phoneInFlightPin.storedTarget, 'pc-synth-v1');
    assert.equal(phoneInFlightPin.bindTarget, 'pc-synth-v1');
    await js('window.__releasePhonePinHold()');
    await wait('window.__synthHub.sentCommands.at(-1)?.prompt === "Phone multi-PC pinned send"', 'phone pinned command recorded');
    assert.equal(await js('window.__synthHub.sentCommands.at(-1).targetDeviceId'), 'pc-synth-v1');

    assert.deepEqual(await js('window.__hubFailures'), []);
    } finally {
      await page.close().catch(() => {});
    }
  });

  await t.test('a final receipt with an explicit error shows the cause after reload', async () => {
    const { js, wait, reload, setComposerText, submitComposer, page } =
      await openSynthAppPage(browser.cdp, {phone:false,width:1366,height:768,realWsTransport:true});
    try {
    await js('window.__theoTestWs.openNewLinkedSession("child-a", "claude")');
    await js('window.__synthHub.holdReceiptOnlyNext = true');
    await setComposerText('Concrete rejection');
    await submitComposer();
    await wait('Object.values(window.__synthHub.deliveries).some(d => d && d.held)', 'second v1 receipt held before reload');
    await js(`(() => {
      const hub = window.__synthHub;
      const cid = hub.sentCommands.at(-1).cmdId;
      hub.deliveries[cid].held = false;
      hub.deliveries[cid].stateOverride = 'done';
      hub.deliveries[cid].outcome = { ok: false, error: 'Fixture failure on this computer' };
      sessionStorage.setItem('__synth_hub_store_v1', JSON.stringify(hub));
      return { cid, sentCount: hub.sentCommands.length };
    })()`);
    await reload();
    await js(`(() => {
      const draftTabs = Object.keys(window.__theoTestWs.getThreadsCache()).filter(k => k.startsWith('draft-new-'));
      if (draftTabs[0]) {
        const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
        p.selectedThreadId = draftTabs[0];
        p.composerMode = 'reply';
        window.__theoTestWs.renderAll();
      }
    })()`);
    await wait('document.body.innerText.includes("Fixture failure on this computer")', 'specific receipt error');
    assert.equal(await js('window.__synthHub.sentCommands.length'), 1);
    } finally { await page.close(); }
  });

  await t.test('wire WebSocket deliveryVersion 1: sendWsRpc receipt, duplicate frame replay idempotency, done-state linked_chat rejection, Restore draft and parked draft resume', async () => {
    const view = await openSynthAppPage(browser.cdp, {
      phone: false,
      width: 1366,
      height: 768,
      realWsTransport: true
    });
    const { js, wait, reload, setComposerText, submitComposer, page } = view;
    try {
    // 1. Parked linked draft via New Session Tab (+) preserves child-a sourceId and chat mode on reopen.
    await js('window.__theoTestWs.openNewLinkedSession("child-a", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "child-a"', 'linked draft on child-a');
    await setComposerText('Parked question for child-a');
    await js('document.getElementById("ide-editor-tabs-add").click()');
    await wait('document.getElementById("composer-linked-mode").hidden === true', 'unlinked new session hides linked strip');
    assert.equal(await js('document.getElementById("composer-input").value'), '');
    await js('window.__theoTestWs.openNewLinkedSession("root", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "child-a"',
      'resuming parked draft from root preserves child-a sourceId');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Parked question for child-a');

    // 2. Real transport.js sendWsRpc with deliveryVersion: 1 + duplicate replay of exact same cmdId/draftThreadId.
    await js('window.__synthHub.holdNextDelivery = true');
    await setComposerText('Is this live?');
    await submitComposer();
    await wait('window.__synthHub.sentCommands.length === 1', 'wire WS v1 send received');
    const wireCmd = await js('window.__synthHub.sentCommands[0]');
    assert.equal(wireCmd.deliveryVersion, 1);
    assert.equal(wireCmd.parentId, 'root');
    assert.equal(wireCmd.linkedSourceId, 'child-a');
    assert.equal(wireCmd.linkedMode, 'chat');
    assert.equal(wireCmd.prompt, 'Is this live?');

    // Replay the exact same wire command over the live socket while delivery v1 is in 'received' state -> still 1 child!
    const afterReplayCount = await js(`(() => {
      const hub = window.__synthHub;
      const before = hub.rows.filter((r) => r.syntheticChatOnly).length;
      // Re-feed identical delivery through synthetic Hub RPC
      const ws = new window.WebSocket('ws://synth.invalid');
      ws.send(JSON.stringify({ type: 'rpc', reqId: 'replay-dup-1', cmd: hub.sentCommands[0] }));
      ws.close();
      return { before, after: hub.rows.filter((r) => r.syntheticChatOnly).length, sentLen: hub.sentCommands.length };
    })()`);
    assert.deepEqual(afterReplayCount, { before: 1, after: 1, sentLen: 1 }, 'replaying identical delivery must not double-create');
    await js('window.__releaseHeldDelivery()');
    await wait('document.getElementById("chat-stream").innerText.includes("Build 901")', 'v1 WS delivery settled cleanly');
    assert.equal(await js('window.__synthHub.rows.filter((r) => r.syntheticChatOnly).length'), 1);

    // 3. Real transport.js deliveryVersion: 1 when Hub settles state:'done' with outcome:{ok:false, blocked:'linked_chat', noRetry:true}
    await js('window.__theoTestWs.openNewLinkedSession("child-a", "claude")');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'new linked draft');
    await js(`(() => {
      window.__synthHub.toolFreeUnavailable = true;
      // Force state:'done' carrying ok:false outcome to exercise directResponse doneFail branch
      const origSend = window.WebSocket.prototype.send;
      window.__origWsSend = origSend;
      window.WebSocket.prototype.send = function(raw) {
        const frame = JSON.parse(raw);
        if (frame.cmd?.type === 'send') {
          this.reply({
            type: 'rpc_res',
            reqId: frame.reqId,
            result: {
              ok: true,
              deliveryVersion: 1,
              cmdId: frame.cmd.cmdId || frame.cmd.id,
              deviceId: 'pc-synth-v1',
              revision: 2,
              state: 'done',
              outcome: {
                ok: false,
                blocked: 'linked_chat',
                noRetry: true,
                error: 'Tool-free mode unavailable on done receipt.'
              }
            }
          });
          return;
        }
        return origSend.call(this, raw);
      };
    })()`);
    await setComposerText('Question rejected via v1 done receipt');
    await submitComposer();
    await wait('document.getElementById("composer-linked-mode").dataset.tone === "error"', 'done-state v1 rejection surfaced');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Question rejected via v1 done receipt');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy").textContent'),
      /Tool-free mode unavailable on done receipt/);

    // 3b. Unknown start on state:'done' (e.g. outcome:{ok:false} without linked_chat/plan_verification) stays delivery_unknown (unconfirmed), NOT unwrapped as a terminal rejection.
    await js(`(() => {
      window.WebSocket.prototype.send = function(raw) {
        const frame = JSON.parse(raw);
        if (frame.cmd?.type === 'send') {
          this.reply({
            type: 'rpc_res',
            reqId: frame.reqId,
            result: {
              ok: true,
              deliveryVersion: 1,
              cmdId: frame.cmd.cmdId || frame.cmd.id,
              deviceId: 'pc-synth-v1',
              revision: 2,
              state: 'done',
              outcome: { ok: false }
            }
          });
          return;
        }
        if (frame.cmd?.type === 'deliveryStatus') {
          const cid = frame.cmd.deliveryId || frame.cmd.cmdId;
          this.reply({
            type: 'rpc_res',
            reqId: frame.reqId,
            result: {
              ok: true,
              deliveryVersion: 1,
              cmdId: cid,
              deviceId: 'pc-synth-v1',
              revision: 3,
              state: 'cancelled'
            }
          });
          return;
        }
        return window.__origWsSend.call(this, raw);
      };
    })()`);
    await setComposerText('Unknown done start remains delivery_unknown');
    await submitComposer();
    await wait('Boolean(document.querySelector("[data-delivery-action=\\"check\\"]"))',
      'unknown start on done receipt stays unconfirmed (delivery_unknown) with Check status');
    await js('document.querySelector("[data-delivery-action=\\"check\\"]").click()');
    await wait('Boolean(document.querySelector("[data-delivery-action=\\"restore\\"]"))', 'Restore draft after check');
    await js('document.querySelector("[data-delivery-action=\\"restore\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'restored draft after unknown done');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Unknown done start remains delivery_unknown');
    await setComposerText('');

    // 4. Restore draft from an uncertain delivery restores parentId, sourceId ('child-a'), linkedMode ('chat') and text;
    //    AND if selected source ('child-a') is archived or reparented before Restore draft, preserves 'child-a' and requires reselection instead of substituting 'root'!
    await js(`(() => {
      window.WebSocket.prototype.send = function(raw) {
        const frame = JSON.parse(raw);
        if (frame.cmd?.type === 'send') {
          this.reply({
            type: 'rpc_res',
            reqId: frame.reqId,
            result: {
              ok: true,
              deliveryVersion: 1,
              cmdId: frame.cmd.cmdId || frame.cmd.id,
              deviceId: 'pc-synth-v1',
              revision: 2,
              state: 'uncertain'
            }
          });
          return;
        }
        if (frame.cmd?.type === 'deliveryStatus') {
          const cid = frame.cmd.deliveryId || frame.cmd.cmdId;
          this.reply({
            type: 'rpc_res',
            reqId: frame.reqId,
            result: {
              ok: true,
              deliveryVersion: 1,
              cmdId: cid,
              deviceId: 'pc-synth-v1',
              revision: 3,
              state: 'cancelled'
            }
          });
          return;
        }
        return window.__origWsSend.call(this, raw);
      };
    })()`);
    await setComposerText('Cancelled delivery recovers child-a source even after reparent');
    await submitComposer();
    await wait('Boolean(document.querySelector("[data-delivery-action=\\"check\\"], [data-delivery-action=\\"restore\\"]"))',
      'delivery recovery action rendered');
    await js('document.querySelector("[data-delivery-action=\\"check\\"]")?.click()');
    await wait('Boolean(document.querySelector("[data-delivery-action=\\"restore\\"]"))', 'Restore draft button visible');
    // Reparent child-a out of root BEFORE clicking Restore draft -> must preserve child-a sourceId and block send until reselected!
    await js(`(() => {
      const ca = window.__synthHub.rows.find(r => r.id === 'child-a');
      ca.parentId = 'plain-root';
      ca.parentUpdatedAt = Date.now();
      window.__pushHubState();
    })()`);
    await js('document.querySelector("[data-delivery-action=\\"restore\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"', 'restored to new draft after reparent');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Cancelled delivery recovers child-a source even after reparent');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'root');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionSourceId'), 'child-a',
      'Must preserve reparented sourceId child-a instead of substituting root');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy").textContent'), /Change source/i);
    // Archive child-a too -> still preserves child-a and blocks send locally until reselected!
    await js(`(() => {
      const ca = window.__synthHub.rows.find(r => r.id === 'child-a');
      ca.parentId = 'root';
      ca.archived = true;
      window.__pushHubState();
    })()`);
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'warn');
    const sentBeforeArchivedSourceSend = await js('window.__synthHub.sentCommands.length');
    await submitComposer();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(await js('window.__synthHub.sentCommands.length'), sentBeforeArchivedSourceSend,
      'Archived selected source must block locally rather than substituting root');
    // Unarchive child-a & restore real mock WebSocket send before reload receipt tests.
    await js(`(() => {
      const ca = window.__synthHub.rows.find(r => r.id === 'child-a');
      ca.archived = false;
      window.__synthHub.toolFreeUnavailable = false;
      window.WebSocket.prototype.send = window.__origWsSend;
      window.__pushHubState();
    })()`);
    await setComposerText('');

    // 5. Post-reload receipt recovery:
    // 5a. Definitive linked_chat rejection on receipt lookup after reload settles to failed WITHOUT retrying send, and Restore draft restores question + child-a link!
    await js('window.__theoTestWs.openNewLinkedSession("child-a", "claude")');
    await wait('document.getElementById("composer-linked-mode").dataset.linkedSource === "child-a"', 'linked draft on child-a before reload test');
    await js('window.__synthHub.holdReceiptOnlyNext = true');
    await setComposerText('Question rejected on receipt lookup after reload');
    await submitComposer();
    await wait('Object.values(window.__synthHub.deliveries).some(d => d && d.held)', 'v1 receipt held before reload');
    const heldBeforeReload = await js(`(() => {
      const hub = window.__synthHub;
      const cid = hub.sentCommands.at(-1).cmdId;
      hub.deliveries[cid].held = false;
      hub.deliveries[cid].stateOverride = 'done';
      hub.deliveries[cid].outcome = {
        ok: false,
        blocked: 'linked_chat',
        noRetry: true,
        error: 'Definitive linked_chat rejection recovered after reload.'
      };
      sessionStorage.setItem('__synth_hub_store_v1', JSON.stringify(hub));
      return { cid, sentCount: hub.sentCommands.length };
    })()`);
    await reload();
    await js('window.__theoTestWs.getModelRecommenderApi && window.__theoDelivery && true');
    // Open the pending draft tab so status actions are visible and trigger immediate recheck.
    await js(`(() => {
      const draftTabs = Object.keys(window.__theoTestWs.getThreadsCache()).filter(k => k.startsWith('draft-new-'));
      if (draftTabs[0]) {
        const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
        p.selectedThreadId = draftTabs[0];
        p.composerMode = 'reply';
        window.__theoTestWs.renderAll();
      }
    })()`);
    await wait('Boolean(document.querySelector("[data-delivery-action=\\"restore\\"]"))',
      'post-reload definitive linked_chat rejection offers Restore draft');
    assert.equal(await js('window.__synthHub.sentCommands.length'), heldBeforeReload.sentCount,
      'Reload receipt recovery must never blindly retry the send');
    await js('document.querySelector("[data-delivery-action=\\"restore\\"]").click()');
    await wait('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId === "__new__"',
      'restored draft after post-reload linked_chat rejection');
    assert.equal(await js('document.getElementById("composer-input").value'), 'Question rejected on receipt lookup after reload');
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().newSessionParentId'), 'root');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedSource'), 'child-a');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.linkedMode'), 'chat');
    assert.equal(await js('document.getElementById("composer-linked-mode").dataset.tone'), 'error');
    assert.match(await js('document.querySelector("#composer-linked-mode .composer-linked-copy").textContent'),
      /Definitive linked_chat rejection recovered after reload/);
    await setComposerText('');

    // 5b. P1: Reload recovery done receipt with ONLY {ok:false} stays delivery_unknown (unconfirmed with Check status), NEVER unwrapped as failed or retried!
    await js('window.__theoTestWs.openNewLinkedSession("child-a", "claude")');
    await js('window.__synthHub.holdReceiptOnlyNext = true');
    await setComposerText('Reload done receipt with bare ok:false stays delivery_unknown');
    await submitComposer();
    await wait('Object.values(window.__synthHub.deliveries).some(d => d && d.held)', 'second v1 receipt held before reload');
    const bareDoneBeforeReload = await js(`(() => {
      const hub = window.__synthHub;
      const cid = hub.sentCommands.at(-1).cmdId;
      hub.deliveries[cid].held = false;
      hub.deliveries[cid].stateOverride = 'done';
      hub.deliveries[cid].outcome = { ok: false };
      sessionStorage.setItem('__synth_hub_store_v1', JSON.stringify(hub));
      return { cid, sentCount: hub.sentCommands.length };
    })()`);
    await reload();
    await js(`(() => {
      const draftTabs = Object.keys(window.__theoTestWs.getThreadsCache()).filter(k => k.startsWith('draft-new-'));
      if (draftTabs[0]) {
        const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
        p.selectedThreadId = draftTabs[0];
        p.composerMode = 'reply';
        window.__theoTestWs.renderAll();
      }
    })()`);
    await wait('Boolean(document.querySelector("[data-delivery-action=\\"check\\"]"))',
      'post-reload bare {ok:false} done receipt stays delivery_unknown with Check status');
    const bareDoneState = await js(`(() => {
      const draftTabs = Object.keys(window.__theoTestWs.getThreadsCache()).filter(k => k.startsWith('draft-new-'));
      const d = draftTabs[0] ? window.__theoTestWs.getThreadsCache()[draftTabs[0]]?.cloudSend : null;
      return { state: d?.state || '', sentCount: window.__synthHub.sentCommands.length };
    })()`);
    assert.ok(['checking', 'uncertain'].includes(bareDoneState.state), `Expected checking/uncertain, got ${bareDoneState.state}`);
    assert.equal(bareDoneState.sentCount, bareDoneBeforeReload.sentCount, 'Bare {ok:false} done receipt after reload must never retry');

    assert.deepEqual(await js('window.__hubFailures'), []);
    } finally {
      await page.close().catch(() => {});
    }
  });

  await t.test('websocket delivery stays on the plan PC across a conflicting filter and reload', async () => {
    const { js, wait, reload, setComposerText, submitComposer, page } =
      await openSynthAppPage(browser.cdp, {phone:false,width:1366,height:768,realWsTransport:true});
    try {
    // Exercise a competing device preference in a fresh browser context.
    // With extraDevices:[{id:'pc-other-v1', online:true}], composerTargetDevice='pc-other-v1', and selectedDeviceFilter='pc-other-v1' (plus auto/all check),
    // cloudSend.targetDeviceId and pendingNewSessionBind.targetDeviceId stay pinned to 'pc-synth-v1', v1 'received' receipts from 'pc-synth-v1' are accepted -> settled, and post-reload deliveryStatus targets 'pc-synth-v1' (never 'pc-other-v1')!
    await js(`(async () => {
      // Clear any leftover unconfirmed draft from 5b first
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('theo_delivery_v1:')) localStorage.removeItem(k);
      }
      const cache = window.__theoTestWs.getThreadsCache();
      for (const k of Object.keys(cache)) {
        if (k.startsWith('draft-new-')) delete cache[k];
      }
      window.__synthHub.extraDevices = [{ id: 'pc-other-v1', name: 'Other Workstation', online: true }];
      window.__synthHub.statusChecks = [];
      window.__pushHubState();
      await window.__theoTestWs.connectEdgeWs('https://synth-edge.invalid');
      window.__theoTestWs.openNewLinkedSession('checked-child', 'claude');
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.composerTargetDevice = 'pc-other-v1';
      p.selectedDeviceFilter = 'pc-other-v1';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
      window.__theoTestWs.renderAll();
      window.__synthHub.holdNextDelivery = true;
    })()`);
    assert.equal(await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().composerMode'), 'new-claude',
      'A competing PC filter must not change the provider for a linked question');
    await setComposerText('Is this live?');
    await submitComposer();
    await wait('Object.keys(window.__theoTestWs.getThreadsCache()).some(k => k.startsWith("draft-new-"))',
      'multi-PC v1 draft created');
    await wait(`(() => {
      const id = Object.keys(window.__theoTestWs.getThreadsCache()).find((k) => k.startsWith('draft-new-'));
      return id && window.__theoTestWs.getThreadsCache()[id]?.cloudSend?.stage === 'received';
    })()`, 'v1 received receipt from pc-synth-v1 accepted despite composerTargetDevice=pc-other-v1');
    const multiPcInFlight = await js(`(() => {
      const draftId = Object.keys(window.__theoTestWs.getThreadsCache()).find((k) => k.startsWith('draft-new-'));
      const saved = window.__theoTestWs.getThreadsCache()[draftId]?.cloudSend || {};
      const stored = saved.cmdId ? JSON.parse(localStorage.getItem('theo_delivery_v1:' + saved.cmdId) || '{}') : {};
      const lastCmd = window.__synthHub.sentCommands.at(-1) || {};
      const bind = (window.__theoDelivery?.pending?.() || []).find((b) => b.draftThreadId === draftId);
      return {
        draftId,
        cmdId: saved.cmdId,
        wireTarget: lastCmd.targetDeviceId || '',
        cloudTarget: saved.targetDeviceId || '',
        bindTarget: bind?.targetDeviceId || '',
        cloudDevice: saved.deviceId || '',
        stage: saved.stage || '',
        storedTarget: stored.targetDeviceId || '',
        devSelectVal: document.getElementById('composer-device-select')?.value || '',
        devSelectDisabled: Boolean(document.getElementById('composer-device-select')?.disabled)
      };
    })()`);
    assert.equal(multiPcInFlight.wireTarget, 'pc-synth-v1');
    assert.equal(multiPcInFlight.cloudTarget, 'pc-synth-v1', 'cloudSend.targetDeviceId must never be overwritten with pc-other-v1');
    assert.equal(multiPcInFlight.bindTarget, 'pc-synth-v1', 'pendingNewSessionBind.targetDeviceId must be pinned to pc-synth-v1');
    assert.equal(multiPcInFlight.storedTarget, 'pc-synth-v1', 'persisted delivery targetDeviceId must stay pc-synth-v1');
    assert.equal(multiPcInFlight.cloudDevice, 'pc-synth-v1');
    assert.equal(multiPcInFlight.stage, 'received');

    // Verify pendingNewSessionBind.targetDeviceId by releasing held v1 delivery and confirming clean settlement & bind!
    await js('window.__releaseHeldDelivery()');
    await wait('document.getElementById("chat-stream").innerText.includes("Build 903 staged")',
      'multi-PC v1 receipt settled to checked-child answer');
    const settledMultiPcId = await js('window.__theoTestWs.getModelRecommenderApi().getPrefs().selectedThreadId');
    assert.match(settledMultiPcId, /^synth-chat-/);

    // Also test composerTargetDevice='auto' + selectedDeviceFilter='all' pinning AND post-reload deliveryStatus targeting 'pc-synth-v1' BEFORE any receipt sets cloudSend.deviceId!
    await js(`(() => {
      window.__synthHub.statusChecks = [];
      window.__theoTestWs.openNewLinkedSession('checked-child', 'claude');
      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.composerTargetDevice = 'auto';
      p.selectedDeviceFilter = 'all';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
      window.__synthHub.holdReceiptOnlyNext = true;
    })()`);
    await setComposerText('Which build?');
    await submitComposer();
    await wait('Object.values(window.__synthHub.deliveries).some(d => d && d.held)', 'held receipt before reload');
    // Switch prefs back to pc-other-v1 AND strip saved.deviceId from stored delivery to prove targetDeviceId alone pins post-reload deliveryStatus + pendingNewSessionBind to pc-synth-v1!
    const reloadPinMeta = await js(`(() => {
      const hub = window.__synthHub;
      const lastCmd = hub.sentCommands.at(-1);
      const cid = lastCmd.cmdId;
      const outcome = {
        ok: true,
        started: true,
        accepted: true,
        threadId: 'synth-chat-reload-pin',
        id: 'synth-chat-reload-pin',
        linkedMode: 'chat',
        linkedSourceId: 'checked-child'
      };
      const nowR = Date.now();
      hub.rows.unshift({
        id: 'synth-chat-reload-pin',
        provider: 'claude',
        title: 'Which build?',
        folder: 'theo',
        group: 'grp-rollout',
        parentId: 'ordinary-root',
        parentUpdatedAt: nowR,
        status: 'idle',
        turnComplete: true,
        deviceId: 'pc-synth-v1',
        deviceName: 'Synth Workstation',
        at: nowR,
        updatedAt: nowR,
        open: true,
        syntheticChatOnly: true,
        linkedChatV1: true,
        linkedMode: 'chat',
        linkedSourceId: 'checked-child',
        lastAssistantText: 'Build 903 is the only build in the selected conversation.'
      });
      hub.threads['synth-chat-reload-pin'] = {
        id: 'synth-chat-reload-pin',
        provider: 'claude',
        title: 'Which build?',
        folder: 'theo',
        linkedMode: 'chat',
        linkedSourceId: 'checked-child',
        linkedChatV1: true,
        messages: [
          { id: 'u-rpin', role: 'user', text: 'Which build?', createdAt: new Date(nowR).toISOString() },
          { id: 'a-rpin', role: 'assistant', text: 'Build 903 is the only build in the selected conversation.', createdAt: new Date(nowR).toISOString(), status: 'DONE' }
        ]
      };
      hub.deliveries[cid] = { draftThreadId: lastCmd.draftThreadId, held: false, outcome };
      hub.statusChecks = [];
      sessionStorage.setItem('__synth_hub_store_v1', JSON.stringify(hub));

      const rawDel = JSON.parse(localStorage.getItem('theo_delivery_v1:' + cid) || '{}');
      const targetBeforeStrip = rawDel.targetDeviceId || '';
      delete rawDel.deviceId;
      rawDel.stage = 'transit';
      rawDel.state = 'waiting';
      localStorage.setItem('theo_delivery_v1:' + cid, JSON.stringify(rawDel));

      const p = window.__theoTestWs.getModelRecommenderApi().getPrefs();
      p.composerTargetDevice = 'pc-other-v1';
      p.selectedDeviceFilter = 'pc-other-v1';
      localStorage.setItem('theo_remote_prefs_v1', JSON.stringify(p));
      return { cid, draftId: lastCmd.draftThreadId, targetBeforeStrip };
    })()`);
    assert.equal(reloadPinMeta.targetBeforeStrip, 'pc-synth-v1',
      'Even with composerTargetDevice=auto, cloudSend.targetDeviceId is pinned to pc-synth-v1');
    assert.equal(
      await js(`((did) => (window.__theoDelivery?.pending?.() || []).find((b) => b.draftThreadId === did)?.targetDeviceId || '')(${JSON.stringify(reloadPinMeta.draftId)})`),
      'pc-synth-v1',
      'Even with composerTargetDevice=auto, pendingNewSessionBind.targetDeviceId is pinned to pc-synth-v1'
    );
    await reload();
    await js('window.__theoTestWs.connectEdgeWs("https://synth-edge.invalid")');
    await wait(`(window.__synthHub.statusChecks || []).some((c) => c.deliveryId === ${JSON.stringify(reloadPinMeta.cid)})`,
      'post-reload deliveryStatus poll fired');
    const postReloadChecks = await js(
      `(window.__synthHub.statusChecks || []).filter((c) => c.deliveryId === ${JSON.stringify(reloadPinMeta.cid)})`
    );
    assert.ok(postReloadChecks.length >= 1);
    assert.ok(
      postReloadChecks.every((c) => c.targetDeviceId === 'pc-synth-v1'),
      `Expected post-reload deliveryStatus to target pc-synth-v1 only, got ${JSON.stringify(postReloadChecks)}`
    );
    await wait(`!window.__theoTestWs.getThreadsCache()[${JSON.stringify(reloadPinMeta.draftId)}]?.cloudSend`,
      'post-reload deliveryStatus settled cleanly from pc-synth-v1');

    assert.deepEqual(await js('window.__hubFailures'), []);
    } finally {
      await page.close().catch(() => {});
    }
  });
});
