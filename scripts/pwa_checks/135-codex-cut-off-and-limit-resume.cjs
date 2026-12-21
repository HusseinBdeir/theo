'use strict';

// Adversarial #135: a Codex session's "Cut off" pill and usage-limit pill (Codex plan Phase 6, owner 2026-12-13: "when
// phase 5 is done commence phase 6"). A Codex row the PC marks cut off shows the pill, says its Codex engine stopped
// (never "Claude Code process"), and its press sends cutOffResume naming Codex to the PC holding it; the open
// session's notice says the same. A Codex row waiting on a usage limit sends limitResumeNow naming Codex. A Claude
// row's press still names Claude. The phone's door lets both presses through for Codex (their rows say impl).
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState = srv.mockStatePayload;
    const prevThreadHandler = srv.mockThreadHandler;
    const now = Date.now();
    const cutAt = now - 15 * 60000;
    const rows = [
      {
        id: 'cx135-cut',
        title: 'Codex bundle build',
        provider: 'codex',
        folder: 'bhfirms/theo',
        model: 'gpt-5.5-codex',
        status: 'completed',
        dot: 'idle',
        open: true,
        unread: false,
        readOnly: false,
        deviceId: 'pc-cx135',
        at: cutAt,
        cutOff: { at: cutAt, key: 'a'.repeat(32), call: 'Command: npm', autoUntil: now + 3600000 }
      },
      {
        id: 'cx135-limit',
        title: 'Codex limit job',
        provider: 'codex',
        folder: 'bhfirms/theo',
        model: 'gpt-5.5-codex',
        status: 'failed',
        dot: 'limit',
        open: false,
        unread: false,
        readOnly: false,
        deviceId: 'pc-cx135',
        at: now - 300000,
        limitWait: { since: now - 300000, until: now + 3600000, label: 'Session (5hr)', pool: 'core', why: 'at_limit' }
      },
      {
        id: 'cl135-cut',
        title: 'Claude watch build',
        provider: 'claude',
        folder: 'bhfirms/theo',
        model: 'Claude Opus 5.5',
        status: 'completed',
        dot: 'idle',
        open: false,
        unread: false,
        deviceId: 'pc-cl135',
        at: cutAt - 1000,
        cutOff: { at: cutAt - 1000, call: 'PowerShell: Watch bundle build' }
      }
    ];
    const thr = (id, title, provider) => ({
      id,
      provider,
      title,
      model: provider === 'codex' ? 'gpt-5.5-codex' : 'Claude Opus 5.5',
      readOnly: false,
      messages: [
        { id: `u-${id}`, role: 'user', text: title, toolCalls: [] },
        { id: `a-${id}`, role: 'assistant', text: 'Running the build now.', toolCalls: [] }
      ]
    });
    const threads = {
      'cx135-cut': thr('cx135-cut', 'Codex bundle build', 'codex'),
      'cx135-limit': thr('cx135-limit', 'Codex limit job', 'codex'),
      'cl135-cut': thr('cl135-cut', 'Claude watch build', 'claude')
    };
    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Adversarial #135 timeout: ${label}`);
    };
    const pill = (id, cls) => `.ide-tree-row[data-ide-open-session="${id}"] .${cls}`;
    try {
      srv.mockStatePayload = {
        ok: true,
        groups: [],
        rows,
        approvals: [],
        providers: {
          antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
          claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
        }
      };
      srv.mockThreadHandler = (sp) => threads[sp.get('id')] || null;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: 'cx135-cut',
          openEditorTabs: ['cx135-cut'],
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(threads)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`Boolean(document.getElementById('mobile-sync-btn'))`, 'boot sync btn');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);

      // 1. The door: both presses are Codex's (their matrix rows say impl), and no other provider spelling passes.
      await waitCond(`Boolean(window.__theoTestWs && window.__theoTestWs.commandFeatureKey && window.__theoTestWs.openFeatures)`, 'test hooks');
      const door = await evalJs(`(async () => {
        const t = window.__theoTestWs;
        window.__theoLastQuarantinedCmd = null;
        const bad = await t.dispatchRemoteCommand({ type: 'sessionAction', action: 'cutOffResume', subAction: 'cutOffResume', id: 'cx135-cut', threadId: 'cx135-cut', provider: 'Codex', liveOnly: true }).catch((e) => ({ thrown: String(e) }));
        return {
          cutKey: t.commandFeatureKey({ type: 'sessionAction', subAction: 'cutOffResume' }),
          limitKey: t.commandFeatureKey({ type: 'sessionAction', subAction: 'limitResumeNow' }),
          badBlocked: (bad && bad.blocked) || '',
          badSent: window.__theoLastQuarantinedCmd,
          open: ['cut_off_mark', 'limit_wait_pill', 'auto_resume_transient_error', 'auto_quota_account_failover'].map((k) => t.openFeatures().codex.includes(k))
        };
      })()`);
      assert.deepStrictEqual(
        [door.cutKey, door.limitKey, door.badBlocked, door.badSent, door.open],
        ['cut_off_mark', 'limit_wait_pill', 'provider-unknown', null, [true, true, true, true]],
        JSON.stringify(door)
      );

      // 2. The Codex row's pill: there, its tip says the Codex engine stopped, and the open session's notice too.
      await waitCond(`Boolean(document.querySelector('${pill('cx135-cut', 'cutoff-pill')}'))`, 'Codex Cut off pill');
      await waitCond(`Boolean(document.querySelector('#chat-stream .cutoff-notice'))`, 'Codex Cut off notice in the open session');
      const words = await evalJs(`(() => ({
        tip: document.querySelector('${pill('cx135-cut', 'cutoff-pill')}')?.getAttribute('data-micro-tip') || '',
        notice: document.querySelector('#chat-stream .cutoff-notice-text')?.textContent || '',
        claudeTip: document.querySelector('${pill('cl135-cut', 'cutoff-pill')}')?.getAttribute('data-micro-tip') || ''
      }))()`);
      assert.ok(/its Codex engine stopped/.test(words.tip) && !/Claude Code/.test(words.tip), `Codex tip: ${words.tip}`);
      assert.ok(/during Command: npm/.test(words.tip), `the tip names the program: ${words.tip}`);
      assert.ok(/Its Codex engine stopped/.test(words.notice) && !/Claude Code/.test(words.notice), `Codex notice: ${words.notice}`);
      assert.ok(/its Claude Code process stopped/.test(words.claudeTip), `Claude tip unchanged: ${words.claudeTip}`);

      // 3. The Codex press names Codex and its PC; a refusal puts the pill back.
      await evalJs(`(() => {
        window.__theoLastQuarantinedCmd = null;
        window.__THEO_TEST_QUARANTINE_RES = { ok: true, mode: 'local_ws', out: { ok: true, subAction: 'cutOffResume', resumed: false, provider: 'codex', error: 'This session is running again on this PC.' } };
        document.querySelector('${pill('cx135-cut', 'cutoff-pill')}')?.click();
        return true;
      })()`);
      await waitCond(`window.__theoLastQuarantinedCmd?.subAction === 'cutOffResume'`, 'Codex Cut off press dispatches');
      const cutCmd = await evalJs(`window.__theoLastQuarantinedCmd`);
      assert.deepStrictEqual(
        [cutCmd.type, cutCmd.subAction, cutCmd.threadId, cutCmd.provider, cutCmd.liveOnly, cutCmd.targetDeviceId],
        ['sessionAction', 'cutOffResume', 'cx135-cut', 'codex', true, 'pc-cx135'],
        JSON.stringify(cutCmd)
      );
      await waitCond(`(document.querySelector('${pill('cx135-cut', 'cutoff-pill')}')?.textContent || '').trim() === 'Cut off'`, 'refusal puts the pill back');

      // Clearing a warning needs a direct reply for this exact interruption. A queued or
      // unrelated answer leaves both surfaces intact, and the command never asks for a run.
      const resolve = async (key) => evalJs(`(() => {
        window.__theoLastQuarantinedCmd = null;
        window.__THEO_TEST_QUARANTINE_RES = { ok: true, mode: 'edge_ws', out: {
          ok: true, id: 'cx135-cut', resolved: true, cutOffKey: ${JSON.stringify(key)}
        } };
        const button = document.querySelector('#chat-stream [data-cut-off-resolve]');
        const label = button.textContent;
        button.click();
        button.click();
        return label;
      })()`);
      assert.equal(await resolve('b'.repeat(32)), 'Mark as resolved');
      await waitCond(`window.__theoLastQuarantinedCmd?.subAction === 'cutOffResolve' &&
        Boolean(document.querySelector('#chat-stream [data-cut-off-resolve]:enabled'))`, 'wrong reply leaves notice');
      const cmd = await evalJs('window.__theoLastQuarantinedCmd');
      assert.deepStrictEqual([cmd.threadId, cmd.provider, cmd.liveOnly, cmd.targetDeviceId, cmd.cutOffKey, cmd.prompt],
        ['cx135-cut', 'codex', true, 'pc-cx135', 'a'.repeat(32), undefined]);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true }, sessionId);
      await waitCond(`(() => {
        const actions = document.querySelector('#chat-stream .cutoff-actions');
        const r = actions?.getBoundingClientRect();
        return r?.width > 0 && r.left >= 0 && r.right <= innerWidth && actions.scrollWidth <= actions.clientWidth;
      })()`, 'both actions fit a narrow phone');
      await resolve('a'.repeat(32));
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await waitCond(`!document.querySelector('#chat-stream .cutoff-notice') &&
        !document.querySelector('${pill('cx135-cut', 'cutoff-pill')}') &&
        !document.querySelector('${pill('cx135-cut', 'activity-badge')}') &&
        !document.querySelector('${pill('cx135-cut', 'ide-dot.cutoff')}')`, 'matching confirmation clears the warning');

      // 4. The Claude row's press still names Claude.
      await evalJs(`(() => {
        window.__theoLastQuarantinedCmd = null;
        window.__THEO_TEST_QUARANTINE_RES = { ok: true, mode: 'local_ws', out: { ok: true, subAction: 'cutOffResume', resumed: false, error: 'x' } };
        document.querySelector('${pill('cl135-cut', 'cutoff-pill')}')?.click();
        return true;
      })()`);
      await waitCond(`window.__theoLastQuarantinedCmd?.threadId === 'cl135-cut'`, 'Claude Cut off press dispatches');
      assert.strictEqual(await evalJs(`window.__theoLastQuarantinedCmd.provider`), 'claude');

      // 5. The Codex limit pill's Resume now names Codex.
      await waitCond(`Boolean(document.querySelector('${pill('cx135-limit', 'limit-pill')}'))`, 'Codex limit pill');
      await evalJs(`(() => {
        window.__theoLastQuarantinedCmd = null;
        window.__THEO_TEST_QUARANTINE_RES = null;
        document.querySelector('${pill('cx135-limit', 'limit-pill')}')?.click();
        return true;
      })()`);
      await waitCond(`window.__theoLastQuarantinedCmd?.subAction === 'limitResumeNow'`, 'Codex Resume now dispatches');
      const limCmd = await evalJs(`window.__theoLastQuarantinedCmd`);
      assert.deepStrictEqual(
        [limCmd.threadId, limCmd.provider, limCmd.liveOnly, limCmd.targetDeviceId],
        ['cx135-limit', 'codex', true, 'pc-cx135'],
        JSON.stringify(limCmd)
      );
      // A cold start can replay the same pre-resolution snapshot before the PC refreshes it.
      const replay = async () => {
        await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
        await new Promise(r => setTimeout(r, 250));
        await evalJs(`(snap => localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
          state: snap, snapshot: snap, threads: ${JSON.stringify(threads)}, updatedAt: Date.now()
        })))(${JSON.stringify(srv.mockStatePayload)})`);
        await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
        await waitCond(`document.querySelector('${pill('cl135-cut', 'cutoff-pill')}') != null &&
          window.__theoTestWs?.getState()?.rows?.some(r => r.id === 'cx135-cut' && r.cutOff?.key === '${rows[0].cutOff.key}')`, 'replayed interruption');
      };
      await replay();
      assert.equal(await evalJs(`Boolean(document.querySelector('${pill('cx135-cut', 'cutoff-pill')}'))`), false, 'resolved cutoff returned on reload');
      rows[0].cutOff.key = 'c'.repeat(32);
      await replay();
      await waitCond(`Boolean(document.querySelector('${pill('cx135-cut', 'cutoff-pill')}'))`, 'different interruption visible');
      await evalJs(`(() => {
        const key = 'theo_resolved_cuts_v1';
        const newValue = JSON.stringify(['a'.repeat(32), 'c'.repeat(32)]);
        localStorage.setItem(key, newValue);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
      })()`);
      await waitCond(`!document.querySelector('${pill('cx135-cut', 'cutoff-pill')}')`, 'resolution from another tab');
      console.log('[PASS] Adversarial #135: a Codex row\'s Cut off and limit pills say Codex and their presses name Codex; a Claude row\'s press still names Claude');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThreadHandler;
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_resolved_cuts_v1');
      })()`).catch(() => {});
    }
  }
};
