'use strict';

// Adversarial #146: the phone Alerts panel filters both live activity and old alerts after a preference change.
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, sleep }) {
    const previous = srv.mockStatePayload;
    const snap = {
      ok: true, groups: [], approvals: [],
      rows: ['solo146', 'root146', 'child146'].map(id => ({
        id, title: id, parentId: id === 'child146' ? 'root146' : '',
        provider: 'codex', status: 'idle', unread: true, stepCount: 7, at: Date.now() - 90000
      }))
    };
    const navigate = async path => {
      await cdp.send('Page.navigate', { url: baseUrl + path }, sessionId);
      await sleep(300);
    };
    try {
      srv.mockStatePayload = snap;
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true }, sessionId);
      await navigate('/manifest.json');
      await evalJs(`(() => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        localStorage.removeItem('theo_remote_notifications_v1');
        localStorage.removeItem('theo_remote_checked_notifs_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'pulse' }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: ${JSON.stringify(snap)}, threads: {}, updatedAt: Date.now() }));
      })()`);
      const open = async () => {
        await navigate('/?nosse=1&allowprobe=1');
        for (let n = 0; n < 80 && !await evalJs('Boolean(window.__theoTestWs)'); n++) await sleep(75);
        return evalJs(`(() => {
          const test = window.__theoTestWs;
          test.setAppStateForTest(${JSON.stringify(snap)});
          test.renderAll();
          const menu = document.getElementById('phone-top-menu');
          if (!menu?.offsetWidth) throw Error('#146 missing visible Menu');
          menu.click();
          const alerts = document.querySelector('#phone-menu[open] #phone-menu-alerts');
          if (!alerts?.offsetWidth) throw Error('#146 missing Alerts route');
          alerts.click();
          if (document.getElementById('phone-menu').open) throw Error('#146 Menu behind Alerts');
          document.getElementById('notif-panel-gear').click();
          const area = document.getElementById('notif-panel-settings');
          window.read146 = () => {
            const count = document.getElementById('mobile-push-badge').textContent;
            const badge = document.getElementById('phone-menu-count-top');
            const name = count === '0' ? 'Menu' : 'Menu, ' + count + ' unread alert' + (count === '1' ? '' : 's');
            if (badge.textContent !== count || !!badge.offsetWidth !== (count !== '0') || menu.getAttribute('aria-label') !== name)
              throw Error('#146 Menu count or accessible name out of sync');
            return {
              choices: Array.from(area.querySelectorAll('[data-nf]'), el => el.checked),
              shown: ['solo146','root146','child146'].map(id => document.getElementById('notif-modal-body').textContent.includes(id)),
              count,
              fits: area.clientWidth > 0 && area.scrollWidth <= area.clientWidth + 1
            };
          };
          return window.read146();
        })()`);
      };
      assert.deepStrictEqual(await open(), { choices: [true,true,false], shown: [true,true,false], count: '2', fits: true });
      const changed = await evalJs(`(() => {
        for (const key of ['subSessions','parentSessions','standaloneSessions']) {
          document.querySelector('#notif-panel-settings [data-nf="' + key + '"]').click();
        }
        return window.read146();
      })()`);
      assert.deepStrictEqual(changed, { choices: [false,false,true], shown: [false,false,true], count: '1', fits: true });
      assert.deepStrictEqual(await open(), changed, 'phone choices survive a reload');
      const requests = await evalJs(`(() => {
        const t = window.__theoTestWs;
        const state = t.getState();
        t.checkLiveStateNotifications(state);
        state.approvals = state.rows.map(r => ({ sessionId: r.id, id: 'ask-' + r.id, title: r.id, kind: 'question' }));
        t.checkLiveStateNotifications(state);
        t.renderAll();
        return [window.read146().shown, t.getState().approvals.length,
          JSON.parse(sessionStorage.getItem('theo_toast_history_v1') || '[]').filter(p => p.nav?.threadId).map(p => p.nav.threadId)];
      })()`);
      assert.deepStrictEqual(requests, [[false,false,true], 3, ['child146']], 'mute notifications without hiding requests in the Inbox');
      const muted = await evalJs(`(() => {
        document.querySelector('#notif-panel-settings [data-nf="subSessions"]').click();
        return window.read146();
      })()`);
      assert.deepStrictEqual(muted, { choices: [false,false,false], shown: [false,false,false], count: '0', fits: true });
      const anotherTab = await evalJs(`(() => {
        const key = 'theo_remote_prefs_v1';
        const next = JSON.parse(localStorage.getItem(key));
        next.notif.parentSessions = true;
        const newValue = JSON.stringify(next);
        localStorage.setItem(key, newValue);
        window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
        return window.read146();
      })()`);
      assert.deepStrictEqual(anotherTab.choices, [false,true,false], 'follow the other tab before renewing push');
      assert.deepStrictEqual(anotherTab.shown, [false,true,false]);
      console.log('[PASS] Adversarial #146: phone session choices filter alerts, badge and history across reloads and tab changes');
    } finally {
      srv.mockStatePayload = previous;
      await evalJs(`(() => {
        document.getElementById('notif-modal-close')?.click();
        for (const suffix of ['prefs_v1','cache_v3','notifications_v1','checked_notifs_v1']) localStorage.removeItem('theo_remote_' + suffix);
        sessionStorage.removeItem('theo_toast_history_v1');
      })()`).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
    }
  }
};
