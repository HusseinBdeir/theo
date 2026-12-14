'use strict';

// Adversarial #131. Host selection replaces implicit standby pins, including restored drafts.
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
      assert.equal(res1.ovAccountId, '');
      assert.equal(res1.autoPrestaged, false);
      assert.equal(res1.stripHidden, true);
      assert.equal(res1.xssCount, 0);
      assert.equal(res1.sentCmdOnBoot, null);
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
      assert.strictEqual(resModelPick.defaultModel, 'gemini-4-hydrogen', '#131 model pick without pinning an account persists provider default');
      assert.strictEqual(resModelPick.defaultEffort, 'medium', '#131 effort pick without pinning an account persists provider default');
      assert.equal(resModelPick.ovAccountId, '');
      assert.equal(resModelPick.autoPrestaged, false);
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
      assert.equal(Object.hasOwn(resSend1, 'accountId'), false);
      assert.equal(Boolean(resSend1.expectOwnFolder), false);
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
          stillAutoUnderPin: false,
          restoredAfterUnlock: false,
          manualAcct: 'antigravity:agy-mid@example.com',
          manualAutoFlag: false,
          stripHiddenAfterManual: true
        },
        `#131 PIN lock & manual pick isolation: ${JSON.stringify(resManualAndPin)}`
      );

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
          scrollW: document.documentElement.scrollWidth, acct: window.__theoTestWs.getModelRecommenderApi().getNewDraftModelOverride()?.accountId || '',
          undoWidth: r ? Math.round(r.width) : 0,
          undoRight: r ? Math.round(r.right) : 0,
          stripRight: sr ? Math.round(sr.right) : 0
        };
      })()`);
      assert.equal(resReloadPhone.stripHidden, true);
      assert.equal(resReloadPhone.acct, '');
      assert.ok(resReloadPhone.scrollW <= 390, 'phone layout must fit the viewport');
      console.log('[PASS] Adversarial #131: host-selected drafts omit accountId, explicit pins survive, obsolete standby pins do not reload');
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
