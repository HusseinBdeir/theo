'use strict';

// Adversarial #120: a session card names the model the session ran on, a model picked for its next message stands
// across the replies of the model it was picked over, and Fable 5.2 is a frontier model with its own limit (owner
// 2026-12-12: "there is an issue with model selector. As u see most of them show opus and not fable. Also in one
// session it shows fable 5.1 ... it is showing fable 5.2 as a legacy model"). Holds:
//   1. Fable names: a name without a version is the newest Fable the PC lists (never "Fable 5.1"); a name with one
//      keeps it.
//   2. Pools: the "Fable limit" bar limits Fable only; Fable is held by it and by the shared bars; an account that
//      reports no Fable bar shows Fable no number.
//   3. A card with no pick names the PC's model and nothing else.
//   4. A pick made on a session running Fable: the card still names Fable and adds "Next: Claude Opus 5.5", also
//      while the PC echoes the pick as the row's `model` (its ranModel still Fable); a pick the PC reports from
//      another device shows as the other card's Next; a second pick during the echo keeps Fable as the model it was
//      made over; the PC's next Fable reply (a newer date, same model) leaves the pick standing, so the next message
//      goes on Opus (before: dropped at that reply); a reload keeps it (ranModelAtPick survives the prefs clean-up).
//   5. The PC reports the session on Opus (the pick went out): the pick is spent, the card names Opus alone.
//   6. The rule itself: a pick yields when the session changed model elsewhere; one saved before the rule keeps the
//      old date rule.
//   7. The picker lists Fable 5.2 under Frontier Reasoning with its own bar, no Legacy & Experimental group for
//      Claude, and the Fable bar does not pull Opus down.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState120 = srv.mockStatePayload;
    const prevThreadHandler120 = srv.mockThreadHandler;
    const now120 = Date.now();
    const FABLE_S = 'a1200001-0000-4000-8000-000000000001';
    const OPUS_S = 'a1200002-0000-4000-8000-000000000002';
    const T0 = now120 - 120000;
    const catModel = (modelId, label, family, extra = {}) => ({
      modelId,
      slugId: modelId,
      family,
      label,
      displayName: label,
      defaultEffort: family === 'opus' ? 'xhigh' : 'high',
      efforts: ['low', 'medium', 'high', 'xhigh'],
      supportsThinking: true,
      supportsXHigh: true,
      supports1m: true,
      contextLimit: 1000000,
      inClientPicker: true,
      isLatest: true,
      tagTitle: '1M',
      cliValue: modelId,
      ...extra
    });
    const catalog120 = {
      updatedAt: now120,
      sourceKind: 'check-120',
      activeDefaultModelId: 'claude-opus-5-5',
      activeDefaultLabel: 'Claude Opus 5.5',
      latestPerFamily: { fable: 'claude-fable-5-2', opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' },
      models: [
        catModel('claude-opus-5-5', 'Claude Opus 5.5', 'opus'),
        catModel('claude-fable-5-2', 'Fable 5.2', 'fable'),
        catModel('claude-sonnet-5-5', 'Claude Sonnet 5.5', 'sonnet'),
        catModel('claude-haiku-5-5', 'Claude Haiku 5.5', 'haiku'),
        catModel('claude-opus-4-6', 'Claude Opus 4.6', 'opus', { isLatest: false, tagTitle: '' }),
        catModel('claude-fable-5', 'Fable 5', 'fable', { inClientPicker: false, isLatest: false, tagTitle: '' }),
        catModel('claude-fable-5-1', 'Fable 5.1', 'fable', { inClientPicker: false, isLatest: false, tagTitle: '' })
      ]
    };
    const resetAt120 = now120 + 6 * 24 * 3600 * 1000;
    const limits120 = [
      { key: 'session', label: 'Session (5hr)', pct: 0, reset: 0, expired: false },
      { key: 'weekly', label: 'Weekly (7 day)', pct: 60, reset: resetAt120, expired: false },
      { key: 'fable', label: 'Fable limit', pct: 92, reset: resetAt120, expired: false },
      { key: 'claude-fable', label: 'Fable limit', pct: 92, reset: resetAt120, expired: false }
    ];
    const baseRow120 = { provider: 'claude', folder: 'theo', branch: 'main', status: 'completed', dot: 'idle', at: T0 };
    // As the PC sends them (theo-hub data.js): `model` is what the session is set to (a pick shows there until a newer
    // reply), `ranModel` what its replies came from.
    const stateWith = (fableRow, opusRow = {}) => ({
      ok: true,
      groups: [],
      groupOrder: [],
      rows: [
        { ...baseRow120, id: FABLE_S, title: 'Commence Phase 10 check 120', model: 'Fable 5.2', modelUpdatedAt: T0, ranModel: 'Fable 5.2', ranModelAt: T0, ...fableRow },
        { ...baseRow120, id: OPUS_S, title: 'For the accounts check 120', model: 'Claude Opus 5.5', modelUpdatedAt: T0, ranModel: 'Claude Opus 5.5', ranModelAt: T0, ...opusRow }
      ],
      workspaces: [{ id: 'w120-theo', name: 'theo', path: 'C:/x/bhfirms/theo', branch: 'main', dirtyCount: 0 }],
      approvals: [],
      claudeModelCatalog: catalog120,
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: {
          signedIn: true,
          account: { email: 'test@example.com' },
          usage: { allLimits: limits120, limits: limits120 },
          models: ['Claude Opus 5.5', 'Fable 5.2']
        }
      }
    });
    const thr120 = {
      [FABLE_S]: { id: FABLE_S, provider: 'claude', title: 'Commence Phase 10 check 120', model: 'Fable 5.2', messages: [{ id: 'u120-f', role: 'user', text: 'Phase 10', toolCalls: [] }] },
      [OPUS_S]: { id: OPUS_S, provider: 'claude', title: 'For the accounts check 120', model: 'Claude Opus 5.5', messages: [{ id: 'u120-o', role: 'user', text: 'Accounts', toolCalls: [] }] }
    };
    srv.mockStatePayload = stateWith({});
    srv.mockThreadHandler = (sp) => thr120[sp.get('id')] || null;

    const waitCond120 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(`JSON.stringify((window.__theoTestWs?.getState?.()?.rows || []).filter((r) => r && /^a120/.test(r.id)).map((r) => ({ id: r.id.slice(0, 8), model: r.model, hostModel: r.hostModel || '', at: r.modelUpdatedAt })))`).catch(() => '');
      throw new Error(`Adversarial #120 timeout: ${label} ${diag}`);
    };
    // The PC's list comes in through the app's own sync, so the picks are laid on it as they are live.
    const syncTo120 = async (fableRow, label, opusRow = {}) => {
      srv.mockStatePayload = stateWith(fableRow, opusRow);
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      await waitCond120(
        `(() => { const r = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(FABLE_S)}); return Boolean(r && Number(r.modelUpdatedAt) === ${Number(fableRow.modelUpdatedAt || T0)}); })()`,
        label
      );
      await evalJs(`(() => { window.__theoTestWs.renderAll(); return true; })()`);
    };
    const readCard120 = (id) =>
      evalJs(`(() => { const el = document.querySelector('#view-sessions .session-card[data-session-id="${id}"]');
        if (!el) return '';
        el.querySelector('[data-sess-ctx-menu]').click();
        const sheet = document.querySelector('#ide-context-menu.is-phone-sheet:not([hidden])');
        const details = sheet.querySelector('.ctx-sheet-meta').textContent;
        sheet.querySelector('[data-ctx-sheet-close]').click();
        return details.replace(/\\s+/g, ' ').trim();
      })()`);
    const pickState120 = () =>
      evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const row = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(FABLE_S)}) || null;
        const saved = api.getPrefs().threadModelConfig?.[${JSON.stringify(FABLE_S)}] || null;
        const stands = api.savedSessionModelPick(row, 'claude');
        const cfg = api.getEffectiveSessionModelConfig(row, 'claude', false);
        return { ran: api.rowRanModel(row), stands: Boolean(stands), ranAtPick: saved?.ranModelAtPick || '', nextModelId: cfg.modelId, nextLabel: cfg.displayLabel };
      })()`);

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions',
          composerMode: 'reply',
          selectedThreadId: ${JSON.stringify(FABLE_S)},
          openEditorTabs: [${JSON.stringify(FABLE_S)}, ${JSON.stringify(OPUS_S)}],
          threadModelConfig: {},
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thr120)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond120(`Boolean(document.getElementById('mobile-sync-btn')) && Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi)`, 'boot');
      await evalJs(`((cat) => { window.__theoTestWs.getModelRecommenderApi().ingestLiveClaudeCatalog(cat); return true; })(${JSON.stringify(catalog120)})`);
      await syncTo120({ modelUpdatedAt: T0 }, 'first list');

      // 1. Fable names.
      const names120 = await evalJs(`(() => {
        const n = window.__theoTestWs.getModelRecommenderApi().normalizeDisplayModel;
        return {
          bare: n('fable', 'claude'),
          cap: n('Fable', 'claude'),
          id1m: n('claude-fable-5-2[1m]', 'claude'),
          label: n('Fable 5.2', 'claude'),
          oneOne: n('claude-fable-5-1', 'claude'),
          five: n('fable-5', 'claude'),
          spaced: n('Fable 5.2 · XHigh', 'claude')
        };
      })()`);
      assert.deepStrictEqual(
        names120,
        { bare: 'Fable 5.2', cap: 'Fable 5.2', id1m: 'Fable 5.2', label: 'Fable 5.2', oneOne: 'Fable 5.1', five: 'Fable 5', spaced: 'Fable 5.2 (XHigh)' },
        JSON.stringify(names120)
      );

      // 2. Pools: Fable's own bar limits Fable only.
      const pools120 = await evalJs(`((limits) => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const at = (fablePct) => {
          const p = api.extractAccountPoolSnapshot({ provider: 'claude', limits: limits.map((b) => (/fable/i.test(b.key) ? { ...b, pct: fablePct } : b)) });
          return { opus: p.claudeOpus.remainingPct, sonnet: p.claudeSonnet.remainingPct, fable: p.claudeFable.remainingPct };
        };
        const noFableBar = api.extractAccountPoolSnapshot({ provider: 'claude', limits: limits.filter((b) => !/fable/i.test(b.key)) });
        return {
          low: at(92),
          half: at(50),
          out: at(100),
          none: { opus: noFableBar.claudeOpus.remainingPct, sonnet: noFableBar.claudeSonnet.remainingPct, fable: noFableBar.claudeFable.remainingPct }
        };
      })(${JSON.stringify(limits120)})`);
      assert.deepStrictEqual(
        pools120,
        {
          low: { opus: 40, sonnet: 40, fable: 8 },
          half: { opus: 40, sonnet: 40, fable: 40 },
          out: { opus: 40, sonnet: 40, fable: 0 },
          none: { opus: 40, sonnet: 40, fable: null }
        },
        JSON.stringify(pools120)
      );

      // 3. No pick: each card names its PC's model and nothing else.
      const fableCard0 = await readCard120(FABLE_S);
      const opusCard0 = await readCard120(OPUS_S);
      assert.ok(fableCard0.includes('Fable 5.2') && !fableCard0.includes('Next:') && !fableCard0.includes('Fable 5.1'), JSON.stringify(fableCard0));
      assert.ok(opusCard0.includes('Claude Opus 5.5') && !opusCard0.includes('Next:') && !/Fable/.test(opusCard0), JSON.stringify(opusCard0));

      // 4. Opus picked on the session running Fable.
      await evalJs(`(() => {
        window.__theoTestWs.getModelRecommenderApi().setSessionModelConfig({ threadId: ${JSON.stringify(FABLE_S)}, provider: 'claude', modelId: 'claude-opus-5-5', effort: 'xhigh' });
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      const picked120 = await pickState120();
      assert.deepStrictEqual(
        { ran: picked120.ran, stands: picked120.stands, ranAtPick: picked120.ranAtPick, nextModelId: picked120.nextModelId },
        { ran: 'Fable 5.2', stands: true, ranAtPick: 'claude-fable-5-2', nextModelId: 'claude-opus-5-5' },
        JSON.stringify(picked120)
      );
      const fableCard1 = await readCard120(FABLE_S);
      assert.ok(fableCard1.includes('Fable 5.2') && fableCard1.includes('Next: Claude Opus 5.5'), JSON.stringify(fableCard1));
      assert.ok(!(await readCard120(OPUS_S)).includes('Next:'), 'the other card has no pick');

      //    The PC echoes the pick (the phone's setModel): its row's `model` is the pick, dated after it, and its
      //    ranModel still Fable. A pick from another device shows on the other card as its Next.
      const echoAt120 = Date.now() + 5000;
      await syncTo120(
        { model: 'Claude Opus 5.5 (XHigh)', effort: 'xhigh', modelUpdatedAt: echoAt120 },
        'the PC echoes the pick',
        { model: 'Claude Sonnet 5.5 (High)', modelUpdatedAt: echoAt120 }
      );
      const echoed120 = await pickState120();
      assert.deepStrictEqual(
        { ran: echoed120.ran, stands: echoed120.stands, nextModelId: echoed120.nextModelId },
        { ran: 'Fable 5.2', stands: true, nextModelId: 'claude-opus-5-5' },
        `the PC's echo of the pick is not a run on it: ${JSON.stringify(echoed120)}`
      );
      const fableCardEcho = await readCard120(FABLE_S);
      assert.ok(
        fableCardEcho.includes('Fable 5.2') && fableCardEcho.includes('Next: Claude Opus 5.5') && !/Opus 5\.5 \(XHigh\)/.test(fableCardEcho),
        JSON.stringify(fableCardEcho)
      );
      const opusCardElsewhere = await readCard120(OPUS_S);
      assert.ok(opusCardElsewhere.includes('Claude Opus 5.5') && opusCardElsewhere.includes('Next: Claude Sonnet 5.5'), JSON.stringify(opusCardElsewhere));
      //    A second pick while the echo shows (an effort change) keeps the model it was made over: still Fable.
      await evalJs(`(() => {
        window.__theoTestWs.getModelRecommenderApi().setSessionModelConfig({ threadId: ${JSON.stringify(FABLE_S)}, provider: 'claude', modelId: 'claude-opus-5-5', effort: 'high' });
        window.__theoTestWs.renderAll();
        return true;
      })()`);
      const repicked120 = await pickState120();
      assert.deepStrictEqual(
        { ranAtPick: repicked120.ranAtPick, stands: repicked120.stands, nextModelId: repicked120.nextModelId },
        { ranAtPick: 'claude-fable-5-2', stands: true, nextModelId: 'claude-opus-5-5' },
        JSON.stringify(repicked120)
      );

      //    The PC's next Fable reply: a newer date, the same model (the PC drops its echo). The pick stands.
      const replyAt120 = Date.now() + 30000;
      await syncTo120({ modelUpdatedAt: replyAt120, ranModelAt: replyAt120 }, 'a newer Fable reply');
      const afterReply120 = await pickState120();
      assert.deepStrictEqual(
        { ran: afterReply120.ran, stands: afterReply120.stands, nextModelId: afterReply120.nextModelId },
        { ran: 'Fable 5.2', stands: true, nextModelId: 'claude-opus-5-5' },
        `a newer reply on the same model must leave the pick standing: ${JSON.stringify(afterReply120)}`
      );
      const fableCard2 = await readCard120(FABLE_S);
      assert.ok(fableCard2.includes('Fable 5.2') && fableCard2.includes('Next: Claude Opus 5.5'), JSON.stringify(fableCard2));

      //    A reload keeps the pick and the model it was made over.
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond120(`Boolean(document.getElementById('mobile-sync-btn')) && Boolean(window.__theoTestWs && window.__theoTestWs.getModelRecommenderApi)`, 'reboot');
      await evalJs(`((cat) => { window.__theoTestWs.getModelRecommenderApi().ingestLiveClaudeCatalog(cat); return true; })(${JSON.stringify(catalog120)})`);
      await syncTo120({ modelUpdatedAt: replyAt120, ranModelAt: replyAt120 }, 'list after reload');
      const reloaded120 = await pickState120();
      assert.deepStrictEqual(
        { ran: reloaded120.ran, stands: reloaded120.stands, ranAtPick: reloaded120.ranAtPick, nextModelId: reloaded120.nextModelId },
        { ran: 'Fable 5.2', stands: true, ranAtPick: 'claude-fable-5-2', nextModelId: 'claude-opus-5-5' },
        JSON.stringify(reloaded120)
      );
      const fableCard3 = await readCard120(FABLE_S);
      assert.ok(fableCard3.includes('Fable 5.2') && fableCard3.includes('Next: Claude Opus 5.5'), JSON.stringify(fableCard3));

      // 5. The PC reports the session on Opus: the pick went out and is spent.
      await syncTo120(
        { model: 'Claude Opus 5.5', ranModel: 'Claude Opus 5.5', modelUpdatedAt: replyAt120 + 30000, ranModelAt: replyAt120 + 30000 },
        'the session on Opus'
      );
      const spent120 = await pickState120();
      assert.deepStrictEqual(
        { ran: spent120.ran, stands: spent120.stands, nextModelId: spent120.nextModelId },
        { ran: 'Claude Opus 5.5', stands: false, nextModelId: 'claude-opus-5-5' },
        JSON.stringify(spent120)
      );
      const fableCard4 = await readCard120(FABLE_S);
      assert.ok(fableCard4.includes('Claude Opus 5.5') && !fableCard4.includes('Next:') && !/Fable/.test(fableCard4), JSON.stringify(fableCard4));

      // 6. The rule on its own.
      const rule120 = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const cfgs = api.getPrefs().threadModelConfig;
        const id = 'a1200009-0000-4000-8000-000000000009';
        const t = Date.now() - 1000;
        const ask = (cfg, row) => { cfgs[id] = cfg; const r = Boolean(api.savedSessionModelPick({ id, ...row }, 'claude')); delete cfgs[id]; return r; };
        const pick = { modelId: 'claude-sonnet-5-5', effort: 'high', provider: 'claude', updatedAt: t };
        return {
          olderList: ask({ ...pick, ranModelAtPick: 'claude-opus-5-5' }, { model: 'Fable 5.2', modelUpdatedAt: t - 10 }),
          sameModelNewer: ask({ ...pick, ranModelAtPick: 'claude-opus-5-5' }, { model: 'Claude Opus 5.5', modelUpdatedAt: t + 10 }),
          changedElsewhere: ask({ ...pick, ranModelAtPick: 'claude-opus-5-5' }, { model: 'Fable 5.2', modelUpdatedAt: t + 10 }),
          overLaidPick: ask({ ...pick, ranModelAtPick: 'claude-opus-5-5' }, { model: 'Claude Sonnet 5.5 (High)', hostModel: 'Claude Opus 5.5', modelUpdatedAt: t + 10 }),
          echoedPick: ask({ ...pick, ranModelAtPick: 'claude-opus-5-5' }, { model: 'Claude Sonnet 5.5 (High)', ranModel: 'Claude Opus 5.5', modelUpdatedAt: t + 10 }),
          sameModelPickNewer: ask({ ...pick, modelId: 'claude-opus-5-5', ranModelAtPick: 'claude-opus-5-5' }, { model: 'Claude Opus 5.5', modelUpdatedAt: t + 10 }),
          sameModelPickOlder: ask({ ...pick, modelId: 'claude-opus-5-5', ranModelAtPick: 'claude-opus-5-5' }, { model: 'Claude Opus 5.5', modelUpdatedAt: t - 10 }),
          oldPickNewer: ask(pick, { model: 'Claude Opus 5.5', modelUpdatedAt: t + 10 }),
          oldPickOlder: ask(pick, { model: 'Claude Opus 5.5', modelUpdatedAt: t - 10 })
        };
      })()`);
      assert.deepStrictEqual(
        rule120,
        {
          olderList: true,
          sameModelNewer: true,
          changedElsewhere: false,
          overLaidPick: true,
          echoedPick: true,
          sameModelPickNewer: false,
          sameModelPickOlder: true,
          oldPickNewer: false,
          oldPickOlder: true
        },
        JSON.stringify(rule120)
      );

      // 7. The picker: Fable 5.2 under Frontier Reasoning with its own bar; Opus keeps the shared one.
      const picker120 = await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const row = (window.__theoTestWs.getState()?.rows || []).find((x) => x && x.id === ${JSON.stringify(FABLE_S)}) || null;
        api.renderModelPickerPopover('claude', api.getEffectiveSessionModelConfig(row, 'claude', false));
        const body = document.getElementById('model-picker-body');
        const groupOf = (el) => {
          let n = el;
          while (n && !(n.classList && n.classList.contains('vs-model-group-hdr'))) n = n.previousElementSibling;
          return n ? n.textContent.trim() : '';
        };
        const rowFor = (id) => body?.querySelector('[data-select-ai-model="' + id + '"]')?.closest('.vs-model-family-row, .vs-model-menu-item') || null;
        const pctOf = (id) => (rowFor(id)?.querySelector('.vs-model-quota-pct')?.textContent || '').trim();
        const fableRow = rowFor('claude-fable-5-2');
        return {
          fableGroup: fableRow ? groupOf(fableRow) : 'missing',
          fableSecondary: Boolean(fableRow && fableRow.classList.contains('is-secondary-model')),
          fablePct: pctOf('claude-fable-5-2'),
          opusPct: pctOf('claude-opus-5-5'),
          legacyHdr: Array.from(body?.querySelectorAll('.vs-model-group-hdr') || []).some((h) => /legacy/i.test(h.textContent || ''))
        };
      })()`);
      assert.deepStrictEqual(
        picker120,
        { fableGroup: 'Frontier Reasoning', fableSecondary: false, fablePct: '8%', opusPct: '40%', legacyHdr: false },
        JSON.stringify(picker120)
      );

      console.log('[PASS] Adversarial #120: the session actions sheet names the model its session ran on with the next message\'s pick beside it, a pick stands across replies of the model it was made over, Fable reads 5.2 and sits in Frontier Reasoning with its own limit');
    } finally {
      srv.mockStatePayload = prevState120;
      srv.mockThreadHandler = prevThreadHandler120;
      await evalJs(`(() => {
        try { document.getElementById('btn-close-model-picker')?.click(); } catch {}
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.clearDeviceMetricsOverride', {}, sessionId).catch(() => {});
    }
  }
};
