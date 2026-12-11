'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #106: the message box on a phone keyboard, set beside WhatsApp (owner 2026-12-11: "look at the
// difference between the keyboard and text box setup for the PWAs and the one of whatsapp. the PWA needs an upgrade
// in this"; picked one row while typing). A phone keyboard shrinks only window.visualViewport, so iOS slid the whole
// app up to show the box: the top bar went off the screen and a slice of the bottom tabs sat between the box and the
// keyboard. Headless Chromium draws no keyboard, so a stand-in visualViewport is moved the way one moves it. While the
// box has focus and a keyboard covers the screen, the app fits what still shows (top bar at its top), the bottom tabs
// go, the box sits on the keyboard on one row (+, text, buttons), and the chat keeps what sat just above the box. The
// chevron brings mode and model back without taking focus; focus alone, a small cover, a pinch zoom, a wide window
// or the keyboard going down leave the app as it was.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState106 = srv.mockStatePayload;
    const prevThreadHandler106 = srv.mockThreadHandler;
    const now106 = Date.now();
    srv.mockStatePayload = {
      ok: true,
      groups: [],
      rows: [
        { id: 'kb106', title: 'Message box on the keyboard', provider: 'claude', folder: 'bhfirms/theo', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', open: true, unread: false, at: now106 - 5000 }
      ],
      approvals: [],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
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
      const more = document.getElementById('btn-composer-kb-more');
      return {
        open: root.classList.contains('composer-kb-open'),
        extras: root.classList.contains('composer-kb-extras'),
        props: ['--kb-vv-h', '--kb-vv-top'].filter((p) => root.style.getPropertyValue(p)),
        shell: r(document.querySelector('.app-shell')),
        topbar: r(document.querySelector('.ide-workbench-topbar')),
        dock: r(document.getElementById('mobile-bottom-dock')),
        box: r(document.getElementById('composer-box')),
        plus: r(document.getElementById('btn-composer-attach')),
        input: r(document.getElementById('composer-input')),
        action: r(document.getElementById('composer-action-slot')),
        model: r(document.getElementById('composer-model-btn')),
        more: r(more),
        moreExpanded: more ? more.getAttribute('aria-expanded') : '',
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

      // 1. At rest: two rows (model on the second), bottom tabs under the box, no chevron. Focus alone fits nothing.
      const rest106 = await evalJs(`(async () => { const s = document.getElementById('chat-stream'); s.scrollTop = s.scrollHeight; await ${frames106}; return window.__k106Probe(); })()`);
      assert.ok(rest106.overflow > 300, `#106 fixture: the chat scrolls: ${JSON.stringify(rest106)}`);
      assert.deepStrictEqual(
        { open: rest106.open, dock: rest106.dock.shown, model: rest106.model.shown, more: rest106.more.shown, twoRows: rest106.model.top > rest106.input.bottom - 2, dockUnderBox: rest106.dock.top >= rest106.box.bottom },
        { open: false, dock: true, model: true, more: false, twoRows: true, dockUnderBox: true },
        `#106 at rest: ${JSON.stringify(rest106)}`
      );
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
        onKeyboard: p.box.bottom <= band.bottom && p.box.bottom >= band.bottom - 12,
        oneRow: p.plus.shown && p.action.shown && p.more.shown && [p.plus, p.input, p.action, p.more].every((e) => e.top < p.input.bottom && e.bottom > p.input.top),
        order: p.plus.right <= p.input.left + 1 && p.input.right <= p.more.left + 1 && p.more.right <= p.action.left + 1,
        modelGone: !p.model.shown,
        chevronShut: p.moreExpanded === 'false',
        endKept: p.dist <= 2,
        typing: p.typing
      });
      const oneRowOk106 = { open: true, extras: false, shellFits: true, topbarShows: true, noTabs: true, onKeyboard: true, oneRow: true, order: true, modelGone: true, chevronShut: true, endKept: true, typing: true };
      assert.deepStrictEqual(oneRow106(up106, band106), oneRowOk106, `#106 keyboard up: ${JSON.stringify({ rest: rest106, up: up106 })}`);
      assert.ok(up106.box.height < rest106.box.height - 20, `#106 one row is shorter than two: ${JSON.stringify({ rest: rest106.box, up: up106.box })}`);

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

      // 4. The chevron: a press takes no focus (the keyboard stays), mode and model come back as a second row, the chat
      //    keeps its end; pressed again, one row
      const more106 = await evalJs(`(async () => {
        const b = document.getElementById('btn-composer-kb-more');
        const pd = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch' });
        const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        b.dispatchEvent(pd);
        b.dispatchEvent(md);
        b.click();
        await ${frames106};
        return { pd: pd.defaultPrevented, md: md.defaultPrevented, p: window.__k106Probe() };
      })()`);
      assert.deepStrictEqual(
        { pd: more106.pd, md: more106.md, extras: more106.p.extras, model: more106.p.model.shown, twoRows: more106.p.model.top > more106.p.input.bottom - 2, expanded: more106.p.moreExpanded, typing: more106.p.typing, endKept: more106.p.dist <= 2, onKeyboard: more106.p.box.bottom <= 150 + 844 - 386 },
        { pd: true, md: true, extras: true, model: true, twoRows: true, expanded: 'true', typing: true, endKept: true, onKeyboard: true },
        `#106 chevron opens mode and model: ${JSON.stringify(more106)}`
      );
      const less106 = await evalJs(`(async () => { document.getElementById('btn-composer-kb-more').click(); await ${frames106}; return window.__k106Probe(); })()`);
      assert.deepStrictEqual(oneRow106(less106, { top: 150, bottom: 150 + 844 - 386 }), oneRowOk106, `#106 chevron again: ${JSON.stringify(less106)}`);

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
      assert.deepStrictEqual([bar106.open, bar106.dock.shown], [false, true], `#106 a 90 px bar fits nothing: ${JSON.stringify(bar106)}`);

      // 7. Keyboard down: every number and class cleared, the tabs and both rows back where they were
      await kb106(844 - 386, 300);
      await evalJs(`(async () => { document.getElementById('btn-composer-kb-more').click(); await ${frames106}; return true; })()`);
      const down106 = await kb106(844, 0);
      assert.deepStrictEqual(
        { open: down106.open, extras: down106.extras, props: down106.props, dock: down106.dock.shown, model: down106.model.shown, box: [down106.box.top, down106.box.bottom], shell: [down106.shell.top, down106.shell.bottom], expanded: down106.moreExpanded },
        { open: false, extras: false, props: [], dock: true, model: true, box: [rest106.box.top, rest106.box.bottom], shell: [0, 844], expanded: 'false' },
        `#106 keyboard down: ${JSON.stringify({ rest: rest106, down: down106 })}`
      );

      // 8. Focus leaving the box with the keyboard still reported up (iOS's Done) lets go at once
      await kb106(844 - 386, 300);
      const blur106 = await evalJs(`(async () => { document.getElementById('composer-input').blur(); await ${frames106}; return window.__k106Probe(); })()`);
      assert.deepStrictEqual([blur106.open, blur106.props, blur106.dock.shown], [false, [], true], `#106 blur: ${JSON.stringify(blur106)}`);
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

      // 10. A desktop-wide window (over 1024 px) is never fitted, whatever the viewport reports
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

      console.log('[PASS] Adversarial #106: message box on a phone keyboard (while the box has focus and a keyboard covers the screen, the app fits what shows with its top bar at the top, the bottom tabs go, the box sits on the keyboard on one row: +, text, chevron, send; a pan follows; the chevron brings mode and model back without taking focus; the chat keeps what sat above the box; focus alone, a pinch zoom, a 90 px bar, a blur, the keyboard going down or a wide window leave it as it was; landscape fits)');
    } finally {
      srv.mockStatePayload = prevState106;
      srv.mockThreadHandler = prevThreadHandler106;
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        document.getElementById('composer-input')?.blur();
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
