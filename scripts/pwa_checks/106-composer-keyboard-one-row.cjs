'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #106: the last phone row contains only attachment, text and action.
// Simulate both visual viewport pan and resize. The full layout viewport stays put.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState106 = srv.mockStatePayload;
    const prevThreadHandler106 = srv.mockThreadHandler;
    const now106 = Date.now();
    srv.mockStatePayload = {
      ok: true,
      generatedAt: now106,
      device: { id: 'pc106', name: 'Theo', role: 'host' },
      devices: [{ id: 'pc106', name: 'Theo', online: true, local: true, lastSeen: now106 }],
      groups: [],
      rows: [
        { id: 'kb106', deviceId: 'pc106', title: 'Message box on the keyboard', provider: 'claude', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', open: true, unread: false, at: now106 - 5000 }
      ],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
    for (const [provider, entry] of Object.entries(srv.mockStatePayload.providers)) {
      const account = { ...entry.account, available: true };
      entry.accounts = [{ id: provider + ':test@example.com', provider, active: true, available: true,
        account, usage: { at: now106, limits: [{ key: 'weekly', label: 'Weekly', pct: 10 }] } }];
    }
    const msgs106 = [];
    for (let i = 0; i < 12; i += 1) {
      msgs106.push({ id: `u106-${i}`, role: 'user', text: `Question ${i + 1} about the message box`, toolCalls: [] });
      msgs106.push({ id: `a106-${i}`, role: 'assistant', text: `Answer ${i + 1}. The suite is still running; its log stays empty until it ends. Waiting for it.`, toolCalls: [] });
    }
    const thrMap106 = { kb106: { id: 'kb106', provider: 'claude', title: 'Message box on the keyboard', model: 'Claude Opus 5.5', messages: msgs106 } };
    srv.mockThreadHandler = (sp) => thrMap106[sp.get('id')] || null;
    const waitCond106 = async (expr, label, timeoutMs = 5000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Adversarial #106 timeout: ${label} ${JSON.stringify(await evalJs('window.__k106Probe ? window.__k106Probe() : null').catch(() => null))}`);
    };
    // Everything a step compares, in the page's own coordinates
    const probe106 = `window.__k106Probe = () => {
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height), shown: cs.display !== 'none' && cs.visibility !== 'hidden' && b.width > 0 && b.height > 0 }; };
      const root = document.documentElement;
      const stream = document.getElementById('chat-stream');
      const plus = document.getElementById('btn-composer-attach');
      return {
        open: root.classList.contains('composer-kb-open'),
        extras: root.classList.contains('composer-kb-extras'),
        props: ['--kb-vv-h', '--kb-vv-top'].filter((p) => root.style.getPropertyValue(p)),
        shell: r(document.querySelector('.app-shell')),
        topbar: r(document.querySelector('.ide-workbench-topbar')),
        dock: r(document.getElementById('mobile-bottom-dock')),
        box: r(document.getElementById('composer-box')),
        plus: r(plus),
        input: r(document.getElementById('composer-input')),
        action: r(document.getElementById('composer-action-slot')),
        model: r(document.getElementById('phone-auto')),
        send: r(document.getElementById('composer-send-btn')),
        steer: r(document.getElementById('composer-steer-btn')),
        summary: document.getElementById('phone-auto').innerText,
        selects: r(document.getElementById('composer-routing-row')),
        text: document.getElementById('composer-input').value,
        plusExpanded: plus.getAttribute('aria-expanded'),
        dist: stream ? Math.round(stream.scrollHeight - stream.scrollTop - stream.clientHeight) : -1,
        overflow: stream ? stream.scrollHeight - stream.clientHeight : -1,
        typing: document.activeElement?.id === 'composer-input'
      };
    };`;
    const settled106 = `(document.getElementById('view-chat')?.getAnimations?.() || []).every((a) => a.playState !== 'running')`;
    const frames106 = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 20))))`;
    // kb(height, offsetTop, scale): the stand-in keyboard; height = innerHeight means no keyboard
    const kb106 = async (h, top, scale = 1) =>
      evalJs(`(async () => { window.__k106Kb(${h}, ${top}, ${scale}); await ${frames106}; return window.__k106Probe(); })()`);
    const loadPhone106 = async (w, h) => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await waitCond106(`Boolean(document.getElementById('composer-box')?.getBoundingClientRect().height > 0)`, `message box at ${w}x${h}`);
      await waitCond106(settled106, `chat view settled at ${w}x${h}`);
    };
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          composerRouteExpanded: true,
          selectedThreadId: 'kb106',
          openEditorTabs: ['kb106'],
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thrMap106)})`);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond106(`Boolean(document.getElementById('mobile-sync-btn'))`, 'boot sync btn');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      await waitCond106(`document.querySelectorAll('#chat-stream .turn-bubble.user, #chat-stream [data-turn-role="user"]').length >= 6 || (document.getElementById('chat-stream')?.scrollHeight || 0) > (document.getElementById('chat-stream')?.clientHeight || 0) + 400`, 'phone chat with history');
      await evalJs(`(() => {
        ${probe106}
        // The stand-in keyboard: window.visualViewport is [Replaceable], and the app reads it again on every focus
        const fake = new EventTarget();
        Object.assign(fake, { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
        window.__k106RealVV = window.visualViewport;
        Object.defineProperty(window, 'visualViewport', { configurable: true, enumerable: true, get: () => fake });
        window.__k106Kb = (h, top, scale) => {
          fake.width = window.innerWidth;
          fake.height = h;
          fake.offsetTop = top;
          fake.pageTop = top;
          fake.scale = scale;
          fake.dispatchEvent(new Event('resize'));
          fake.dispatchEvent(new Event('scroll'));
        };
        return window.visualViewport === fake;
      })()`);
      assert.strictEqual(await evalJs(`window.visualViewport === window.__k106RealVV`), false, '#106 the stand-in visualViewport is in place');
      await waitCond106(settled106, 'chat view settled');

      // 1. At rest and with a software keyboard, tools stay above the input.
      const rest106 = await evalJs(`(async () => { const s = document.getElementById('chat-stream'); s.scrollTop = s.scrollHeight; await ${frames106}; return window.__k106Probe(); })()`);
      assert.ok(rest106.overflow > 300, `#106 fixture: the chat scrolls: ${JSON.stringify(rest106)}`);
      assert.ok(!rest106.open && !rest106.dock.shown && rest106.model.shown &&
        rest106.model.bottom <= rest106.input.top + 1 && rest106.box.bottom <= 844, JSON.stringify(rest106));
      const focus106 = await evalJs(`(async () => { document.getElementById('composer-input').focus(); await ${frames106}; return window.__k106Probe(); })()`);
      assert.deepStrictEqual([focus106.open, focus106.typing, focus106.props], [false, true, []], `#106 focus alone fits nothing: ${JSON.stringify(focus106)}`);

      // 2. Keyboard up (336 px plus the iOS bar = 386) and iOS slides the app up 300 px to show the box: the app fits
      //    the 458 px that show, its top bar at the top of them, no bottom tabs, the box on the keyboard on one row,
      //    the chat's end still just above the box
      const up106 = await kb106(844 - 386, 300);
      const band106 = { top: 300, bottom: 300 + 844 - 386 };
      const oneRow106 = (p, band) => ({
        open: p.open,
        extras: p.extras,
        shellFits: p.shell.top === band.top && p.shell.bottom === band.bottom,
        topbarShows: p.topbar.top === band.top,
        noTabs: !p.dock.shown,
        onKeyboard: band.bottom - p.action.bottom >= 0 && band.bottom - p.action.bottom <= 8,
        oneRow: [p.plus, p.input, p.action].every((e) => e.shown && e.top < p.input.bottom && e.bottom > p.input.top),
        order: p.plus.right <= p.input.left + 1 && p.input.right <= p.action.left + 1,
        toolsAbove: p.model.shown && p.model.bottom <= p.input.top + 1,
        endKept: p.dist <= 2,
        typing: p.typing
      });
      const oneRowOk106 = { open: true, extras: false, shellFits: true, topbarShows: true, noTabs: true, onKeyboard: true, oneRow: true, order: true, toolsAbove: true, endKept: true, typing: true };
      assert.deepStrictEqual(oneRow106(up106, band106), oneRowOk106, JSON.stringify(up106));

      if (process.env.THEO_PWA_SHOT_DIR) {
        // A picture with a drawn keyboard where the real one would be (the band starts at 0 for the shot)
        await kb106(844 - 386, 0);
        await evalJs(`(() => {
          const k = document.createElement('div');
          k.id = 'k106-fake-kb';
          k.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:386px;z-index:99;background:#2b2b2e;border-top:1px solid #444';
          document.body.appendChild(k);
          document.querySelectorAll('.toast-stack').forEach((t) => { t.dataset.k106Vis = t.style.visibility; t.style.visibility = 'hidden'; });
          return true;
        })()`);
        const shot106 = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'message-box-keyboard-phone.png'), Buffer.from(shot106.data, 'base64'));
        await evalJs(`(() => {
          document.getElementById('k106-fake-kb')?.remove();
          document.querySelectorAll('.toast-stack').forEach((t) => { t.style.visibility = t.dataset.k106Vis || ''; delete t.dataset.k106Vis; });
          return true;
        })()`);
        await kb106(844 - 386, 300);
      }

      // 3. A pan follows the band; the fitted height and the chat stay
      const pan106 = await kb106(844 - 386, 150);
      assert.deepStrictEqual(oneRow106(pan106, { top: 150, bottom: 150 + 844 - 386 }), oneRowOk106, `#106 pan: ${JSON.stringify(pan106)}`);

      // 4. A previously expanded desktop preference cannot put selectors below the phone field.
      assert.ok(!pan106.selects.shown);
      const tools = await evalJs(`(async () => {
        const plus = document.getElementById('btn-composer-attach');
        const input = document.getElementById('composer-input');
        input.value = 'At the caret';
        input.setSelectionRange(3, 6);
        plus.click();
        await ${frames106};
        const probe = window.__k106Probe();
        const menu = document.getElementById('composer-plus-menu').getBoundingClientRect();
        plus.click();
        await ${frames106};
        const result = [probe.plusExpanded, menu.height > 0 && menu.top >= 150 && menu.bottom <= 608,
          window.__k106Probe().typing, input.selectionStart, input.selectionEnd];
        input.value = '';
        return result;
      })()`);
      assert.deepStrictEqual(tools, ['true', true, true, 3, 6], 'Plus stays above the keyboard and retains the caret');
      // 5. A chat read part-way up keeps the same reply just above the box when the keyboard comes and goes
      const mid106 = await evalJs(`(async () => {
        window.__k106Kb(844, 0, 1);
        await ${frames106};
        const s = document.getElementById('chat-stream');
        s.scrollTop = Math.max(0, s.scrollHeight - s.clientHeight - 260);
        await ${frames106};
        const before = window.__k106Probe().dist;
        window.__k106Kb(844 - 386, 0, 1);
        await ${frames106};
        const up = window.__k106Probe();
        window.__k106Kb(844, 0, 1);
        await ${frames106};
        return { before, up: up.dist, upOpen: up.open, down: window.__k106Probe().dist };
      })()`);
      assert.ok(mid106.upOpen && Math.abs(mid106.up - mid106.before) <= 2 && Math.abs(mid106.down - mid106.before) <= 2, `#106 the chat keeps its place: ${JSON.stringify(mid106)}`);

      // 6. Not a keyboard: a pinch zoom, or a cover of 100 px or less (a hardware keyboard's shortcut bar)
      const zoom106 = await kb106(422, 100, 2);
      assert.deepStrictEqual([zoom106.open, zoom106.props], [false, []], `#106 a pinch zoom fits nothing: ${JSON.stringify(zoom106)}`);
      const bar106 = await kb106(844 - 90, 0);
      assert.deepStrictEqual([bar106.open, bar106.dock.shown], [false, false], `#106 a 90 px bar fits nothing: ${JSON.stringify(bar106)}`);

      // 7. Keyboard down: every number and class cleared, the tabs and both rows back where they were
      await kb106(844 - 386, 300);
      const down106 = await kb106(844, 0);
      assert.deepStrictEqual([down106.open, down106.extras, down106.props, down106.box.top, down106.box.bottom,
        down106.shell.top, down106.shell.bottom], [false, false, [], rest106.box.top, rest106.box.bottom, 0, 844], JSON.stringify(down106));

      // 8. Focus leaving the box with the keyboard still reported up (iOS's Done) lets go at once
      await kb106(844 - 386, 300);
      const blur106 = await evalJs(`(async () => { document.getElementById('composer-input').blur(); await ${frames106}; return window.__k106Probe(); })()`);
      assert.deepStrictEqual([blur106.open, blur106.props, blur106.dock.shown], [false, [], false], `#106 blur: ${JSON.stringify(blur106)}`);
      await kb106(844, 0);

      // 9. Landscape 844x390 with a 200 px keyboard: one row on the keyboard in the 190 px left, top bar at the top
      await loadPhone106(844, 390);
      const land106 = await evalJs(`(async () => {
        document.getElementById('composer-input').focus();
        window.__k106Kb(390 - 200, 0, 1);
        await ${frames106};
        return window.__k106Probe();
      })()`);
      const landFit106 = oneRow106(land106, { top: 0, bottom: 190 });
      assert.deepStrictEqual({ ...landFit106, endKept: true }, oneRowOk106, `#106 landscape: ${JSON.stringify(land106)}`);
      await kb106(390, 0);

      // 10. A running conversation must keep Queue and Steer distinct.
      await loadPhone106(390, 844);
      await kb106(844, 0);
      Object.assign(srv.mockStatePayload.rows[0], { status: 'working', dot: 'running', steerable: true, at: Date.now() });
      await evalJs(`document.getElementById('mobile-sync-btn').click()`);
      const enterText = async (value) => evalJs(`(() => {
        const el = document.getElementById('composer-input');
        el.focus();
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await enterText('Test follow-up');
      await waitCond106('!document.getElementById("composer-steer-btn").hidden', 'steerable reply');
      const running = await kb106(458, 0);
      assert.ok(running.send.shown && running.steer.shown && running.send.bottom <= 458 &&
        running.steer.bottom <= 458 && running.send.right <= 390, JSON.stringify(running));
      const actions = await evalJs(`['composer-send-btn', 'composer-steer-btn', 'btn-chat-stop'].map(id => {
        const el = document.getElementById(id);
        const box = el.getBoundingClientRect();
        return { label: el.getAttribute('aria-label'), size: Math.min(box.width, box.height),
          reachable: el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
      })`);
      assert.deepStrictEqual(actions.map(a => a.label.split(/[^a-z]+/i)[0]), ['Queue', 'Steer', 'Stop']);
      assert.ok(actions.every(a => a.size >= 44 && a.reachable), '#106 running controls ' + JSON.stringify(actions));
      await enterText('');
      await kb106(844, 0);

      // 11. New, with the route preference expanded and automatic account UI available.
      await evalJs(`document.querySelector('#view-chat [data-phone-back]').click()`);
      await waitCond106('document.getElementById("btn-sess-new-session").offsetWidth > 0', 'New visible after Back');
      await evalJs(`document.getElementById('btn-sess-new-session').click()`);
      await waitCond106('window.__k106Probe().model.shown && /Default/i.test(window.__k106Probe().summary) && window.__k106Probe().typing', 'new draft ready to type');
      await enterText('Keep my draft');
      for (let i = 0; i < 10; ++i) {
        const top = i % 2 ? 150 : 0;
        const draft = await kb106(458, top);
        const gap = top + 458 - draft.send.bottom;
        assert.ok(draft.model.shown && /Default/i.test(draft.summary) && draft.model.bottom <= draft.input.top + 1 &&
          !draft.selects.shown && draft.send.shown && draft.send.right <= 390 &&
          gap >= 0 && gap <= 8 && draft.send.bottom - draft.model.top <= 112 &&
          draft.typing && draft.text === 'Keep my draft', JSON.stringify(draft));
        const closed = await kb106(844, 0);
        assert.deepStrictEqual([closed.open, closed.shell.top, closed.shell.bottom, closed.text],
          [false, 0, 844, 'Keep my draft']);
      }
      await evalJs(`(() => {
        window.__106commands = [];
        window.__THEO_TEST_QUARANTINE_RES = async cmd => {
          window.__106commands.push(cmd);
          return {ok:true, mode:'local_ws', out:{ok:true,threadId:'confirmed-106'}};
        };
        const send = document.getElementById('composer-send-btn');
        window.__106voice = 0;
        window.__THEO_MOCK_SPEECH_REC = class { constructor() { window.__106voice++; } start() {} };
        const tap = () => new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
        send.dispatchEvent(tap());
        send.click();
        // The second physical tap may hit the newly revealed voice control at the same coordinates.
        setTimeout(() => document.getElementById('btn-composer-voice').dispatchEvent(tap()), 80);
      })()`);
      await waitCond106("window.__106commands.length > 0", 'mock dispatch');
      await new Promise(r => setTimeout(r, 150));
      assert.strictEqual(await evalJs('window.__106voice'), 0, 'second tap must not start dictation');
      await evalJs('delete window.__THEO_MOCK_SPEECH_REC');
      const sent = await evalJs('window.__106commands');
      assert.deepStrictEqual(sent.map(c => [c.type, c.prompt, c.newSession, c.targetDeviceId]),
        [['send', 'Keep my draft', true, 'pc106']], 'double tap must never interrupt the new session');
      assert.ok(!sent[0].pinSessionAccount && sent[0].model && sent[0].provider, 'automatic choice stays unpinned');

      // 12. A desktop-wide window is never fitted.
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await waitCond106(`window.innerWidth === 1440`, 'desktop width');
      const wide106 = await evalJs(`(async () => {
        document.getElementById('composer-input').focus();
        window.__k106Kb(900 - 380, 0, 1);
        await ${frames106};
        return window.__k106Probe();
      })()`);
      assert.deepStrictEqual([wide106.open, wide106.props], [false, []], `#106 a wide window fits nothing: ${JSON.stringify(wide106)}`);
      await kb106(900, 0);

      console.log('[PASS] Adversarial #106: phone tools above text, running reply and New, ten keyboard cycles, pan, landscape, scroll anchoring and desktop');
    } finally {
      srv.mockStatePayload = prevState106;
      srv.mockThreadHandler = prevThreadHandler106;
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        document.getElementById('composer-input')?.blur();
        window.__THEO_TEST_QUARANTINE_RES = null;
        delete window.__106commands;
        if (window.__k106RealVV !== undefined) Object.defineProperty(window, 'visualViewport', { configurable: true, enumerable: true, writable: true, value: window.__k106RealVV });
        document.documentElement.classList.remove('composer-kb-open', 'composer-kb-extras');
        ['--kb-vv-h', '--kb-vv-top'].forEach((p) => document.documentElement.style.removeProperty(p));
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
    }
  }
};
