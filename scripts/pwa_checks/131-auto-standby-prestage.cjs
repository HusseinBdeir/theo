'use strict';

// Adversarial #131: Automatic >=90% active-account standby pre-staging on __new__ drafts (2026-12-13):
//   1. Whenever a provider's active account crosses >=90% (5hr or 7d) and a signed-in standby has headroom (<90%),
//      __new__ automatically pre-stages the highest-headroom standby without sending accountSwitch.
//   2. Unprobed standbys and >=90% standbys are skipped; XSS nicknames render escaped in #composer-standby-strip.
//   3. 1-tap Undo chip clears the pre-staged standby, suppresses re-staging while the active account stays >=90%,
//      preserves explicit model overrides (fromPhasePlanModel), and resets once active drops <90% or on successful send.
//   4. Busy-host guard skips pre-staging when switching would disturb running chats, except Claude standbys with
//      startsInOwnFolder: true (which send expectOwnFolder: true). Re-evaluates automatically on live renderAll().
//   5. Strict __new__ scope: <90% active, expired 95% bar, reply mode, __home__, manual account pick, and PIN lock
//      never pre-stage or expose Undo; manual model pick still persists provider defaults; reload keeps Undo chip;
//      390x844 phone layout has 0 horizontal overflow and Undo remains inside viewport.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThread = srv.mockThreadHandler;
    const now131 = Date.now();
    const DEV131 = 'pc131';
    const REPLY_ID = '13100000-0000-4000-8000-000000000001';

    const mkAgyAcct = (email, active, pct5h, pct7d, extra = {}) => ({
      id: `antigravity:${email}`,
      provider: 'antigravity',
      active,
      available: true,
      nickname: extra.nickname || email.split('@')[0],
      account: { available: true, email, plan: extra.plan || 'Google AI Ultra (20x)' },
      usage: {
        allLimits: extra.unprobed
          ? []
          : [
              {
                key: 'gemini-5h',
                label: 'Session (5hr)',
                pool: 'gemini',
                pct: pct5h,
                usedPercent: pct5h,
                reset: extra.reset5h ?? now131 + 3 * 3600000
              },
              {
                key: 'gemini-weekly',
                label: 'Weekly (7 day)',
                pool: 'gemini',
                pct: pct7d,
                usedPercent: pct7d,
                reset: extra.reset7d ?? now131 + 5 * 86400000
              }
            ]
      },
      ...extra
    });

    const mkClaudeAcct = (email, active, pct5h, pct7d, extra = {}) => ({
      id: `claude:${email}`,
      provider: 'claude',
      active,
      available: true,
      nickname: extra.nickname || email.split('@')[0],
      account: { available: true, email, plan: extra.plan || 'Claude Max' },
      usage: {
        allLimits: extra.unprobed
          ? []
          : [
              {
                key: 'session',
                label: 'Session (5hr)',
                pct: pct5h,
                usedPercent: pct5h,
                reset: extra.reset5h ?? now131 + 3 * 3600000
              },
              {
                key: 'weekly',
                label: 'Weekly (7 day)',
                pct: pct7d,
                usedPercent: pct7d,
                reset: extra.reset7d ?? now131 + 5 * 86400000
              }
            ]
      },
      ...extra
    });

    const mkSnap = ({ agyAccounts, claudeAccounts, rows = [] }) => ({
      ok: true,
      generatedAt: now131,
      device: { id: DEV131, name: 'Host131', role: 'host' },
      devices: [{ id: DEV131, name: 'Host131', online: true, local: true, sessionCount: rows.length, lastSeen: now131 }],
      groups: [],
      workspaces: [{ id: 'w131-theo', name: 'theo', path: 'C:/x/bhfirms/theo', deviceId: DEV131, branch: 'main', dirtyCount: 0 }],
      approvals: [],
      topSessions: [],
      rows: [
        {
          id: REPLY_ID,
          title: 'Existing Antigravity reply thread',
          provider: 'antigravity',
          folder: 'theo',
          model: 'Gemini 4 Carbon (High)',
          status: 'completed',
          dot: 'idle',
          at: now131 - 5000,
          updatedAt: Math.floor((now131 - 5000) / 1000),
          lastWorkedAt: now131 - 5000,
          deviceId: DEV131,
          open: true
        },
        ...rows
      ],
      providers: {
        antigravity: {
          active: true,
          available: true,
          signedIn: agyAccounts.length > 0,
          account: agyAccounts.find((a) => a.active)?.account || agyAccounts[0]?.account || {},
          accounts: agyAccounts
        },
        claude: {
          active: true,
          available: true,
          signedIn: claudeAccounts.length > 0,
          account: claudeAccounts.find((a) => a.active)?.account || claudeAccounts[0]?.account || {},
          accounts: claudeAccounts
        }
      }
    });

    const seed131 = async ({
      snap,
      tab = 'chat',
      composerMode = 'new-antigravity',
      selectedThreadId = '__new__',
      width = 1440,
      height = 900,
      prefsExtra = {},
      drafts = null
    }) => {
      srv.mockStatePayload = snap;
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: width <= 640 ? 3 : 1, mobile: width <= 640 },
        sessionId
      );
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(80);
      await evalJs(`((s, prefsEx, dr) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: ${JSON.stringify(tab)},
          composerMode: ${JSON.stringify(composerMode)},
          selectedThreadId: ${JSON.stringify(selectedThreadId)},
          openEditorTabs: [${JSON.stringify(REPLY_ID)}],
          selectedDeviceFilter: 'all',
          composerTargetDevice: 'auto',
          theme: 'dark',
          themeUserSet: true,
          palette: 'graphite',
          desktopWorkbenchBootV92: true,
          sidebarCollapsed: false,
          edgeAccessKey: 'a'.repeat(64),
          edgeRelayUrl: 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws',
          ...prefsEx
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: s, snapshot: s, threads: {}, updatedAt: Date.now() }));
        if (dr) localStorage.setItem('theo_composer_drafts_v1', JSON.stringify(dr));
        else localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })(${JSON.stringify(snap)}, ${JSON.stringify(prefsExtra)}, ${JSON.stringify(drafts)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await sleep(500);
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = async () => ({ ok: true, mode: 'local_ws', out: { ok: true } });
        window.__theoLastQuarantinedCmd = null;
        return true;
      })()`);
    };

    try {
      // -----------------------------------------------------------------------
      // 1. Antigravity >=90% (5hr=92%) picks highest-headroom standby, skips unprobed & >=90% standby,
      //    XSS-escapes nickname, emits zero accountSwitch, highlights picker pill, and sends accountId.
      // -----------------------------------------------------------------------
      const evilNick = 'StandbyBest<img src=x onerror="window.__xss131=1">';
      const snapAgy1 = mkSnap({
        agyAccounts: [
          mkAgyAcct('agy-active@example.com', true, 92, 40, { nickname: 'AgyMain' }),
          mkAgyAcct('agy-unprobed@example.com', false, 0, 0, { unprobed: true, nickname: 'AgyUnprobed' }),
          mkAgyAcct('agy-near@example.com', false, 90, 20, { nickname: 'AgyNear90' }),
          mkAgyAcct('agy-mid@example.com', false, 55, 60, { nickname: 'AgyMid40' }),
          mkAgyAcct('agy-best@example.com', false, 15, 22, { nickname: evilNick })
        ],
        claudeAccounts: [mkClaudeAcct('cl-main@example.com', true, 10, 20, { nickname: 'ClMain' })]
      });

      await seed131({ snap: snapAgy1 });
      const res1 = await evalJs(`(async () => {
        window.__xss131 = 0;
        const api = window.__theoTestWs.getModelRecommenderApi();
        const strip = document.getElementById('composer-standby-strip');
        const ov = api.getNewDraftModelOverride();
        const st = api.getNewDraftStandbyPrestageState();
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const activePillId = document.querySelector('#model-picker-accounts .vs-model-acct-pill.active')?.dataset?.pickerSelectAccount || '';
        document.getElementById('composer-model-btn')?.click();
        return {
          stripHidden: Boolean(strip?.hidden),
          stripText: strip?.textContent?.trim() || '',
          xssCount: (window.__xss131 || 0) + (strip?.querySelectorAll('img').length || 0),
          ovAccountId: ov?.accountId || '',
          autoPrestaged: Boolean(ov?.autoPrestaged),
          triggerWindow: st?.triggerWindow || '',
          triggerUsedPct: st?.triggerUsedPct ?? null,
          targetHeadroomPct: st?.targetHeadroomPct ?? null,
          activePillId,
          sentCmdOnBoot: window.__theoLastQuarantinedCmd
        };
      })()`);
      assert.strictEqual(res1.stripHidden, false, `#131 standby strip must show when active AGY >=90%: ${JSON.stringify(res1)}`);
      assert.strictEqual(res1.ovAccountId, 'antigravity:agy-best@example.com', `#131 must pick highest headroom standby (78% free): ${JSON.stringify(res1)}`);
      assert.strictEqual(res1.autoPrestaged, true);
      assert.strictEqual(res1.triggerWindow, '5hr');
      assert.strictEqual(res1.triggerUsedPct, 92);
      assert.strictEqual(res1.targetHeadroomPct, 78);
      assert.strictEqual(res1.activePillId, 'antigravity:agy-best@example.com', '#131 picker pill highlights pre-staged standby');
      assert.strictEqual(res1.xssCount, 0, '#131 standby strip must escape nickname markup');
      assert.ok(res1.stripText.includes('<img src=x') && res1.stripText.includes('78% free') && res1.stripText.includes('AgyMain 5hr at 92%'), `#131 strip copy: ${res1.stripText}`);
      assert.strictEqual(res1.sentCmdOnBoot, null, '#131 auto pre-staging must send zero accountSwitch commands on open');

      // Manual model change in picker while auto-pre-staged still persists provider default AND keeps Undo chip
      const resModelPick = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        document.querySelector('#model-picker-body .vs-model-eff-chip[data-select-model-combo="gemini-4-hydrogen:medium"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        const p = api.getPrefs();
        const ov = api.getNewDraftModelOverride();
        const strip = document.getElementById('composer-standby-strip');
        return {
          defaultModel: p.selectedModelByProvider?.antigravity || '',
          defaultEffort: p.selectedThinkingEffort?.antigravity || '',
          ovAccountId: ov?.accountId || '',
          autoPrestaged: Boolean(ov?.autoPrestaged),
          stripHidden: Boolean(strip?.hidden)
        };
      })()`);
      assert.strictEqual(resModelPick.defaultModel, 'gemini-4-hydrogen', '#131 model pick while auto-pre-staged persists provider default');
      assert.strictEqual(resModelPick.defaultEffort, 'medium', '#131 effort pick while auto-pre-staged persists provider default');
      assert.strictEqual(resModelPick.ovAccountId, 'antigravity:agy-best@example.com');
      assert.strictEqual(resModelPick.autoPrestaged, true);
      assert.strictEqual(resModelPick.stripHidden, false);

      // Sending on auto-pre-staged __new__ carries accountId and clears suppression afterwards
      const resSend1 = await evalJs(`(async () => {
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        inp.value = 'Start on highest headroom standby';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        return window.__theoLastQuarantinedCmd;
      })()`);
      assert.strictEqual(resSend1?.type, 'send');
      assert.strictEqual(resSend1?.accountId, 'antigravity:agy-best@example.com', `#131 send transmits pre-staged accountId: ${JSON.stringify(resSend1)}`);
      assert.strictEqual(Boolean(resSend1?.expectOwnFolder), false);

      // -----------------------------------------------------------------------
      // 2. 1-Tap Undo chip: clears accountId, hides strip, stays suppressed across live renderAll(),
      //    preserves fromPhasePlanModel override, sends without accountId, resets when active drops <90%.
      // -----------------------------------------------------------------------
      await seed131({ snap: snapAgy1 });
      const resUndo = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const seededDefaultBefore = api.getPrefs().selectedModelByProvider?.antigravity || '';
        api.setSessionModelConfig({
          provider: 'antigravity',
          modelId: 'gemini-4-carbon',
          effort: 'high',
          persistProviderDefault: false,
          fromPhasePlanModel: true
        });
        window.__theoTestWs.renderChatView(false);
        const beforeUndoOv = api.getNewDraftModelOverride();
        // Red-team High round 2 regression: tapping effort on an auto-pre-staged draft that already has its own
        // scoped model (fromPhasePlanModel) must NOT promote that scoped model into prefs.selectedModelByProvider.
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 35));
        document.querySelector('#model-picker-body [data-toggle-model-effort-bar]')?.click();
        await new Promise((r) => setTimeout(r, 25));
        document.querySelector('#model-picker-body [data-select-ai-effort="medium"]')?.click();
        await new Promise((r) => setTimeout(r, 35));
        const afterScopedEffortPref = api.getPrefs().selectedModelByProvider?.antigravity || '';
        const afterScopedEffortOv = api.getNewDraftModelOverride();
        const stripBefore = document.getElementById('composer-standby-strip')?.hidden;
        document.querySelector('#composer-standby-strip [data-standby-prestage-undo]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        const afterUndoOv = api.getNewDraftModelOverride();
        const stripAfter = document.getElementById('composer-standby-strip')?.hidden;

        // Live snapshot refresh with same >=90% active stays undone
        window.__theoTestWs.renderAll();
        const afterRefreshOv = api.getNewDraftModelOverride();
        const stripAfterRefresh = document.getElementById('composer-standby-strip')?.hidden;

        // Send after undo omits accountId
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        inp.value = 'Send on active after undo';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        const cmdAfterUndo = window.__theoLastQuarantinedCmd;

        return {
          seededDefaultBefore,
          afterScopedEffortPref,
          afterScopedEffortModel: afterScopedEffortOv?.modelId || '',
          afterScopedEffortAcct: afterScopedEffortOv?.accountId || '',
          beforeUndoAcct: beforeUndoOv?.accountId || '',
          beforeUndoPhase: Boolean(beforeUndoOv?.fromPhasePlanModel),
          stripBefore,
          afterUndoAcct: afterUndoOv?.accountId || '',
          afterUndoModel: afterUndoOv?.modelId || '',
          afterUndoPhase: Boolean(afterUndoOv?.fromPhasePlanModel),
          afterUndoAuto: Boolean(afterUndoOv?.autoPrestaged),
          stripAfter,
          afterRefreshAcct: afterRefreshOv?.accountId || '',
          stripAfterRefresh,
          sentAcctAfterUndo: cmdAfterUndo?.accountId || ''
        };
      })()`);
      assert.strictEqual(resUndo.afterScopedEffortPref, resUndo.seededDefaultBefore, '#131 effort tap on fromPhasePlanModel + autoPrestage must NOT overwrite provider default');
      assert.strictEqual(resUndo.afterScopedEffortModel, 'gemini-4-carbon', '#131 effort tap keeps scoped fromPhasePlanModel');
      assert.strictEqual(resUndo.afterScopedEffortAcct, 'antigravity:agy-best@example.com');
      assert.strictEqual(resUndo.beforeUndoAcct, 'antigravity:agy-best@example.com');
      assert.strictEqual(resUndo.beforeUndoPhase, true);
      assert.strictEqual(resUndo.stripBefore, false);
      assert.strictEqual(resUndo.afterUndoAcct, '', '#131 Undo clears staged accountId');
      assert.strictEqual(resUndo.afterUndoModel, 'gemini-4-carbon', '#131 Undo preserves explicit fromPhasePlanModel');
      assert.strictEqual(resUndo.afterUndoPhase, true);
      assert.strictEqual(resUndo.afterUndoAuto, false);
      assert.strictEqual(resUndo.stripAfter, true, '#131 Undo hides #composer-standby-strip');
      assert.strictEqual(resUndo.afterRefreshAcct, '', '#131 Undo suppression holds across live renderAll()');
      assert.strictEqual(resUndo.stripAfterRefresh, true);
      assert.strictEqual(resUndo.sentAcctAfterUndo, '', '#131 Send after Undo sends no accountId');

      // Dropping active <90% then crossing >=90% again re-arms pre-staging
      await seed131({ snap: snapAgy1 });
      const resRearm = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const st = window.__theoTestWs.getState();
        document.querySelector('#composer-standby-strip [data-standby-prestage-undo]')?.click();
        const undoneHidden = Boolean(document.getElementById('composer-standby-strip')?.hidden);
        st.providers.antigravity.accounts[0].usage.allLimits[0].pct = 70;
        st.providers.antigravity.accounts[0].usage.allLimits[0].usedPercent = 70;
        window.__theoTestWs.renderAll();
        const belowHidden = Boolean(document.getElementById('composer-standby-strip')?.hidden);
        st.providers.antigravity.accounts[0].usage.allLimits[0].pct = 93;
        st.providers.antigravity.accounts[0].usage.allLimits[0].usedPercent = 93;
        window.__theoTestWs.renderAll();
        return {
          undoneHidden,
          belowHidden,
          rearmedHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          rearmedAcct: api.getNewDraftModelOverride()?.accountId || ''
        };
      })()`);
      assert.deepStrictEqual(
        resRearm,
        {
          undoneHidden: true,
          belowHidden: true,
          rearmedHidden: false,
          rearmedAcct: 'antigravity:agy-best@example.com'
        },
        `#131 active dropping <90% and crossing >=90% again re-arms pre-staging: ${JSON.stringify(resRearm)}`
      );

      // -----------------------------------------------------------------------
      // 3. Claude >=90% (7d=91%) + Busy host guard + startsInOwnFolder + live unblocking on renderAll()
      // -----------------------------------------------------------------------
      const snapBusyClaudeOwn = mkSnap({
        agyAccounts: [mkAgyAcct('agy-ok@example.com', true, 20, 30, { nickname: 'AgyOk' })],
        claudeAccounts: [
          mkClaudeAcct('cl-active@example.com', true, 50, 91, { nickname: 'ClMain' }),
          mkClaudeAcct('cl-own@example.com', false, 12, 18, { nickname: 'ClOwn', startsInOwnFolder: true })
        ],
        rows: [
          {
            id: '131-busy-cl',
            title: 'Running Claude chat',
            provider: 'claude',
            folder: 'theo',
            status: 'working',
            dot: 'running',
            at: now131 - 1000,
            deviceId: DEV131,
            open: true
          }
        ]
      });
      await seed131({ snap: snapBusyClaudeOwn, composerMode: 'new-claude', selectedThreadId: '__new__' });
      const resClOwn = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const st = api.getNewDraftStandbyPrestageState();
        const ov = api.getNewDraftModelOverride();
        const stripHiddenBefore = Boolean(document.getElementById('composer-standby-strip')?.hidden);
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        inp.value = 'Run on ownFolder Claude standby';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        return {
          stripHidden: stripHiddenBefore,
          stripHiddenAfterSend: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          triggerWindow: st?.triggerWindow || '',
          triggerUsedPct: st?.triggerUsedPct ?? null,
          ownFolder: Boolean(ov?.ownFolder),
          acct: ov?.accountId || '',
          cmdAcct: window.__theoLastQuarantinedCmd?.accountId || '',
          cmdOwnFolder: Boolean(window.__theoLastQuarantinedCmd?.expectOwnFolder)
        };
      })()`);
      assert.strictEqual(resClOwn.stripHidden, false, '#131 Claude standby with startsInOwnFolder pre-stages even while another Claude chat runs');
      assert.strictEqual(resClOwn.stripHiddenAfterSend, true, '#131 standby strip hides after sending new session');
      assert.strictEqual(resClOwn.triggerWindow, '7d');
      assert.strictEqual(resClOwn.triggerUsedPct, 91);
      assert.strictEqual(resClOwn.ownFolder, true);
      assert.strictEqual(resClOwn.acct, 'claude:cl-own@example.com');
      assert.strictEqual(resClOwn.cmdAcct, 'claude:cl-own@example.com');
      assert.strictEqual(resClOwn.cmdOwnFolder, true);

      // Without startsInOwnFolder on a busy host, neither Claude nor Antigravity pre-stages;
      // once the running Antigravity chat finishes, live renderAll() pre-stages automatically.
      const snapBusyClNoOwn = mkSnap({
        agyAccounts: [mkAgyAcct('agy-ok@example.com', true, 20, 30)],
        claudeAccounts: [
          mkClaudeAcct('cl-active@example.com', true, 50, 91, { nickname: 'ClMain' }),
          mkClaudeAcct('cl-noown@example.com', false, 12, 18, { nickname: 'ClNoOwn' })
        ],
        rows: [
          {
            id: '131-busy-cl-2',
            title: 'Running Claude chat 2',
            provider: 'claude',
            folder: 'theo',
            status: 'working',
            dot: 'running',
            at: now131 - 1000,
            deviceId: DEV131,
            open: true
          }
        ]
      });
      await seed131({ snap: snapBusyClNoOwn, composerMode: 'new-claude', selectedThreadId: '__new__' });
      const resBusyClNoOwn = await evalJs(`(() => ({
        stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
        acct: window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride()?.accountId || ''
      }))()`);
      assert.deepStrictEqual(resBusyClNoOwn, { stripHidden: true, acct: '' }, '#131 busy Claude host without startsInOwnFolder must not pre-stage');

      const snapBusyAgy = mkSnap({
        agyAccounts: [
          mkAgyAcct('agy-active@example.com', true, 94, 40, { nickname: 'AgyMain' }),
          mkAgyAcct('agy-free@example.com', false, 10, 15, { nickname: 'AgyFree' })
        ],
        claudeAccounts: [mkClaudeAcct('cl-ok@example.com', true, 10, 10)],
        rows: [
          {
            id: '131-busy-agy',
            title: 'Running AGY chat',
            provider: 'antigravity',
            folder: 'theo',
            status: 'working',
            dot: 'running',
            at: now131 - 1000,
            deviceId: DEV131,
            open: true
          }
        ]
      });
      await seed131({ snap: snapBusyAgy, composerMode: 'new-antigravity', selectedThreadId: '__new__' });
      const resBusyAgy = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const whileBusy = {
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          acct: api.getNewDraftModelOverride()?.accountId || ''
        };
        const st = window.__theoTestWs.getState();
        const busyRow = st.rows.find((r) => r.id === '131-busy-agy');
        if (busyRow) { busyRow.status = 'completed'; busyRow.dot = 'idle'; }
        window.__theoTestWs.renderAll();
        const afterIdle = {
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          acct: api.getNewDraftModelOverride()?.accountId || ''
        };
        return { whileBusy, afterIdle };
      })()`);
      assert.deepStrictEqual(resBusyAgy.whileBusy, { stripHidden: true, acct: '' }, '#131 running AGY chat blocks pre-staging');
      assert.deepStrictEqual(resBusyAgy.afterIdle, { stripHidden: false, acct: 'antigravity:agy-free@example.com' }, '#131 completing AGY chat auto-pre-stages on live renderAll()');

      // -----------------------------------------------------------------------
      // 4. Scope & edge guards: <90%, expired bar, reply mode, __home__, manual account pick,
      //    PIN lock, reload persistence, and 390x844 phone layout
      // -----------------------------------------------------------------------
      const snap89AndExpired = mkSnap({
        agyAccounts: [
          mkAgyAcct('agy-89@example.com', true, 89, 95, { reset7d: now131 - 60000 }),
          mkAgyAcct('agy-sb@example.com', false, 10, 10)
        ],
        claudeAccounts: [mkClaudeAcct('cl-ok@example.com', true, 10, 10)]
      });
      await seed131({ snap: snap89AndExpired });
      const res89 = await evalJs(`(() => ({
        stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
        acct: window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride()?.accountId || ''
      }))()`);
      assert.deepStrictEqual(res89, { stripHidden: true, acct: '' }, '#131 89% active + expired 95% bar must not pre-stage');

      // Reply mode & Home must never pre-stage
      await seed131({ snap: snapAgy1, composerMode: 'reply', selectedThreadId: REPLY_ID });
      const resReplyAndHome = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const onReply = {
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          newOv: api.getNewDraftModelOverride()
        };
        window.__theoTestWs.openHomeTab();
        const onHome = {
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          newOv: api.getNewDraftModelOverride()
        };
        return { onReply, onHome };
      })()`);
      assert.deepStrictEqual(resReplyAndHome.onReply, { stripHidden: true, newOv: null }, '#131 reply mode never pre-stages');
      assert.deepStrictEqual(resReplyAndHome.onHome, { stripHidden: true, newOv: null }, '#131 Home never pre-stages');

      // Manual standby pick is not overwritten by auto-pre-staging, and PIN lock blocks Undo
      await seed131({ snap: snapAgy1, composerMode: 'new-antigravity', selectedThreadId: '__new__' });
      const resManualAndPin = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        // PIN lock hides strip & blocks Undo
        const pinOverlay = document.getElementById('pin-overlay');
        if (pinOverlay) pinOverlay.hidden = false;
        window.__theoTestWs.renderChatView(false);
        const hiddenUnderPin = Boolean(document.getElementById('composer-standby-strip')?.hidden);
        document.querySelector('#composer-standby-strip [data-standby-prestage-undo]')?.click();
        const stillAutoUnderPin = Boolean(api.getNewDraftModelOverride()?.autoPrestaged);
        if (pinOverlay) pinOverlay.hidden = true;
        window.__theoTestWs.renderChatView(false);
        const restoredAfterUnlock = Boolean(document.getElementById('composer-standby-strip')?.hidden === false);

        // Manual pick of AgyMid40 clears autoPrestaged and stays intact across renderAll()
        await api.withMockRemoteDispatchForTest(async () => {
          document.getElementById('composer-model-btn')?.click();
          await new Promise((r) => setTimeout(r, 40));
          document.querySelector('#model-picker-accounts [data-picker-select-account="antigravity:agy-mid@example.com"]')?.click();
          await new Promise((r) => setTimeout(r, 40));
        }, async () => ({ ok: true }));
        window.__theoTestWs.renderAll();
        const ovAfterManual = api.getNewDraftModelOverride();
        return {
          hiddenUnderPin,
          stillAutoUnderPin,
          restoredAfterUnlock,
          manualAcct: ovAfterManual?.accountId || '',
          manualAutoFlag: Boolean(ovAfterManual?.autoPrestaged),
          stripHiddenAfterManual: Boolean(document.getElementById('composer-standby-strip')?.hidden)
        };
      })()`);
      assert.deepStrictEqual(
        resManualAndPin,
        {
          hiddenUnderPin: true,
          stillAutoUnderPin: true,
          restoredAfterUnlock: true,
          manualAcct: 'antigravity:agy-mid@example.com',
          manualAutoFlag: false,
          stripHiddenAfterManual: true
        },
        `#131 PIN lock & manual pick isolation: ${JSON.stringify(resManualAndPin)}`
      );

      // Reload persistence with typed __new__ draft + 390x844 phone layout geometry
      await seed131({
        snap: snapAgy1,
        width: 390,
        height: 844,
        drafts: {
          version: 1,
          items: {
            __new__: {
              text: 'Typed draft surviving reload',
              refs: [],
              updatedAt: now131,
              modelOverride: {
                provider: 'antigravity',
                modelId: 'gemini-4-carbon',
                effort: 'high',
                accountId: 'antigravity:agy-best@example.com',
                autoPrestaged: true,
                autoPrestageOnly: true,
                autoPrestagedFromId: 'antigravity:agy-active@example.com',
                autoPrestagedTriggerWindow: '5hr',
                autoPrestagedTriggerPct: 92,
                autoPrestagedHeadroomPct: 78
              }
            }
          }
        }
      });
      const resReloadPhone = await evalJs(`(() => {
        const strip = document.getElementById('composer-standby-strip');
        const undoBtn = strip?.querySelector('[data-standby-prestage-undo]');
        const r = undoBtn ? undoBtn.getBoundingClientRect() : null;
        const sr = strip ? strip.getBoundingClientRect() : null;
        return {
          stripHidden: Boolean(strip?.hidden),
          scrollW: document.documentElement.scrollWidth,
          undoWidth: r ? Math.round(r.width) : 0,
          undoRight: r ? Math.round(r.right) : 0,
          stripRight: sr ? Math.round(sr.right) : 0
        };
      })()`);
      assert.strictEqual(resReloadPhone.stripHidden, false, '#131 reloaded typed __new__ draft restores auto-pre-stage strip');
      assert.ok(resReloadPhone.scrollW <= 390, `#131 phone layout has 0 horizontal overflow: ${JSON.stringify(resReloadPhone)}`);
      assert.ok(resReloadPhone.undoWidth >= 32 && resReloadPhone.undoRight <= 390, `#131 phone Undo button stays inside viewport: ${JSON.stringify(resReloadPhone)}`);

      // Red-team High regression: changing default model in another view while autoPrestageOnly draft holds an older
      // modelId, returning to __new__, and clicking only an effort chip must NOT revert model or default back to old model.
      await seed131({
        snap: snapAgy1,
        prefsExtra: {
          selectedModelByProvider: { antigravity: 'gemini-4-hydrogen', claude: 'claude-opus-5-5' },
          selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' }
        },
        drafts: {
          version: 1,
          items: {
            __new__: {
              text: 'Draft holding stale autoPrestageOnly modelId',
              refs: [],
              updatedAt: now131,
              modelOverride: {
                provider: 'antigravity',
                modelId: 'gemini-4-carbon',
                effort: 'high',
                accountId: 'antigravity:agy-best@example.com',
                autoPrestaged: true,
                autoPrestageOnly: true,
                autoPrestagedFromId: 'antigravity:agy-active@example.com',
                autoPrestagedTriggerWindow: '5hr',
                autoPrestagedTriggerPct: 92,
                autoPrestagedHeadroomPct: 78
              }
            }
          }
        }
      });
      const resEffortPreservesDefault = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const labelBefore = document.getElementById('composer-model-label')?.textContent?.trim() || '';
        document.getElementById('composer-model-btn')?.click();
        await new Promise((r) => setTimeout(r, 40));
        document.querySelector('#model-picker-body [data-toggle-model-effort-bar]')?.click();
        await new Promise((r) => setTimeout(r, 30));
        document.querySelector('#model-picker-body [data-select-ai-effort="medium"]')?.click();
        await new Promise((r) => setTimeout(r, 40));
        return {
          labelBefore,
          labelAfter: document.getElementById('composer-model-label')?.textContent?.trim() || '',
          prefModel: api.getPrefs().selectedModelByProvider?.antigravity || '',
          prefEffort: api.getPrefs().selectedThinkingEffort?.antigravity || '',
          ovAcct: api.getNewDraftModelOverride()?.accountId || '',
          ovModel: api.getNewDraftModelOverride()?.modelId || '',
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden)
        };
      })()`);
      assert.ok(/Hydrogen/i.test(resEffortPreservesDefault.labelBefore), `#131 autoPrestageOnly shows Hydrogen default: ${JSON.stringify(resEffortPreservesDefault)}`);
      assert.ok(/Hydrogen.*Medium/i.test(resEffortPreservesDefault.labelAfter), `#131 effort-only tap keeps Hydrogen: ${JSON.stringify(resEffortPreservesDefault)}`);
      assert.strictEqual(resEffortPreservesDefault.prefModel, 'gemini-4-hydrogen', '#131 effort-only tap must not overwrite Hydrogen default');
      assert.strictEqual(resEffortPreservesDefault.prefEffort, 'medium');
      assert.strictEqual(resEffortPreservesDefault.ovAcct, 'antigravity:agy-best@example.com');
      assert.strictEqual(resEffortPreservesDefault.ovModel, 'gemini-4-hydrogen');
      assert.strictEqual(resEffortPreservesDefault.stripHidden, false);

      // Red-team Medium regression: Undo persists across page reload (does not re-stage standby after reload).
      await evalJs(`(() => {
        document.querySelector('#composer-standby-strip [data-standby-prestage-undo]')?.click();
        return true;
      })()`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1` }, sessionId);
      await sleep(500);
      const resReloadAfterUndo = await evalJs(`(() => ({
        stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
        acct: window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride()?.accountId || '',
        undoActiveId: window.__theoTestWs.getModelRecommenderApi().getPrefs().standbyPrestageUndoByProv?.antigravity?.activeAccountId || ''
      }))()`);
      assert.deepStrictEqual(
        resReloadAfterUndo,
        { stripHidden: true, acct: '', undoActiveId: 'antigravity:agy-active@example.com' },
        `#131 Undo persists across reload: ${JSON.stringify(resReloadAfterUndo)}`
      );

      // Red-team Low regression: PC busy refusal on send applies a transient undo (keeps immediate failure render calm,
      // then re-arms automatically once transient window elapses).
      await seed131({ snap: snapAgy1 });
      const resTransientBusy = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        window.__THEO_TEST_QUARANTINE_RES = async () => ({
          ok: false,
          busy: true,
          blocked: 'antigravity_busy',
          error: 'Another Antigravity chat is running'
        });
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        inp.value = 'Try send while PC secretly busy';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 80));
        const immediate = {
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          acct: api.getNewDraftModelOverride()?.accountId || '',
          transientUntil: Number(api.getPrefs().standbyPrestageUndoByProv?.antigravity?.transientUntil || 0)
        };
        api.syncNewDraftStandbyPrestage({ nowMs: immediate.transientUntil + 1000 });
        window.__theoTestWs.renderChatView(false);
        const afterExpiry = {
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          acct: api.getNewDraftModelOverride()?.accountId || ''
        };
        return { immediate, afterExpiry };
      })()`);
      assert.strictEqual(resTransientBusy.immediate.stripHidden, true, '#131 busy refusal hides standby strip immediately');
      assert.strictEqual(resTransientBusy.immediate.acct, '', '#131 busy refusal strips staged accountId');
      assert.ok(resTransientBusy.immediate.transientUntil > Date.now(), '#131 busy refusal records transientUntil');
      assert.strictEqual(resTransientBusy.afterExpiry.stripHidden, false, '#131 standby re-stages after transient window expires');
      assert.strictEqual(resTransientBusy.afterExpiry.acct, 'antigravity:agy-best@example.com');

      // Red-team Medium round 2 regression: applyModelRecommendation targeting the active account strips and suppresses
      // auto-pre-staged standby so the active-account choice is honored.
      await seed131({ snap: snapAgy1 });
      const resRecActive = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const applied = api.applyModelRecommendation({
          provider: 'antigravity',
          accountId: 'antigravity:agy-active@example.com',
          isStandbyAccount: false,
          modelId: 'gemini-4-carbon',
          effort: 'high',
          switchMode: 'none'
        });
        window.__theoTestWs.renderChatView(false);
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        inp.value = 'Send on recommended active account';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        return {
          appliedOk: Boolean(applied?.applied),
          stagedAfter: applied?.stagedAccountId || '',
          ovAcct: api.getNewDraftModelOverride()?.accountId || '',
          stripHidden: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          cmdAcct: window.__theoLastQuarantinedCmd?.accountId || ''
        };
      })()`);
      assert.deepStrictEqual(
        resRecActive,
        { appliedOk: true, stagedAfter: '', ovAcct: '', stripHidden: true, cmdAcct: '' },
        `#131 applyModelRecommendation targeting active clears auto-pre-stage: ${JSON.stringify(resRecActive)}`
      );

      // Red-team Low round 2 regression: account_home_unavailable records non-transient undo (does not re-stage after 25s).
      const snapClOwnHome = mkSnap({
        agyAccounts: [mkAgyAcct('agy-ok@example.com', true, 10, 10)],
        claudeAccounts: [
          mkClaudeAcct('cl-active@example.com', true, 50, 92, { nickname: 'ClMain' }),
          mkClaudeAcct('cl-own@example.com', false, 12, 18, { nickname: 'ClOwn', startsInOwnFolder: true })
        ]
      });
      await seed131({ snap: snapClOwnHome, composerMode: 'new-claude', selectedThreadId: '__new__' });
      const resHomeUnavail = await evalJs(`(async () => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        window.__THEO_TEST_QUARANTINE_RES = async () => ({
          ok: false,
          noRetry: true,
          blocked: 'account_home_unavailable',
          error: 'Own folder not ready'
        });
        window.__theoLastQuarantinedCmd = null;
        const inp = document.getElementById('composer-input');
        inp.value = 'Try ownFolder Claude when host folder unavailable';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn')?.click();
        for (let i = 0; i < 40 && !window.__theoLastQuarantinedCmd; i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 80));
        const undoEntry = api.getPrefs().standbyPrestageUndoByProv?.claude || null;
        api.syncNewDraftStandbyPrestage({ nowMs: Date.now() + 25000 });
        window.__theoTestWs.renderChatView(false);
        return {
          hasUndo: Boolean(undoEntry?.activeAccountId),
          hasTransient: Boolean(undoEntry?.transientUntil),
          stripHiddenAfter25s: Boolean(document.getElementById('composer-standby-strip')?.hidden),
          acctAfter25s: api.getNewDraftModelOverride()?.accountId || ''
        };
      })()`);
      assert.deepStrictEqual(
        resHomeUnavail,
        { hasUndo: true, hasTransient: false, stripHiddenAfter25s: true, acctAfter25s: '' },
        `#131 account_home_unavailable uses non-transient undo: ${JSON.stringify(resHomeUnavail)}`
      );

      console.log(
        '[PASS] Adversarial #131: >=90% active-account standby pre-staging on __new__ drafts ' +
          '(highest headroom selection, 1-tap Undo + suppression reset, busy-host & startsInOwnFolder guards, reload & 390x844 layout)'
      );
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThread;
      await cdp
        .send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId)
        .catch(() => {});
      await evalJs(`(() => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        const pinOverlay = document.getElementById('pin-overlay');
        if (pinOverlay) pinOverlay.hidden = true;
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
