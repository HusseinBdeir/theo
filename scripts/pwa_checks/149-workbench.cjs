'use strict';

// #149. Loopback only. Measure the rendered workbench, including keyboard and
// hit testing. Never dispatch to a host, open a file externally or use OS input.
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, sleep }) {
    const previous = [srv.mockStatePayload, srv.mockThreadHandler];
    const send = (method, args = {}) => cdp.send(method, args, sessionId);
    const page = (fn, ...args) => evalJs('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const now = Date.now();
    const pc = { id: 'pc149', name: 'Studio', local: true, online: true, lastSeen: now };
    const files = ['src/report.js', 'src/removed.js', 'src/missing.js',
      'src/تقرير-' + 'internationalization-'.repeat(6) + '結論.js', 'src/removed-no-diff.js'];
    const workspace = { id: 'Atlas', name: 'Atlas', path: 'C:/fixture/Atlas', deviceId: pc.id,
      branch: 'main', modifiedFiles: files.map((path, i) => ({ path, status: i === 1 ? 'D' : i === 4 ? ' D' : 'M' })) };
    const titles = ['Prepare browser plan', 'Check workspace access', 'Update navigation', 'Review December release',
      'Test menu placement', 'Compare two layouts', 'Verify keyboard behavior', 'مراجعة المشروع الطويلة 日本語 ' + 'Atlas '.repeat(12)];
    const rows = Array.from({ length: 18 }, (_, i) => ({
      id: 'case149-' + i, title: titles[i] || 'Report ' + i, folder: 'Atlas', workspaceId: 'Atlas',
      provider: 'claude', model: 'Claude Opus 5.5', deviceId: pc.id, deviceName: pc.name,
      status: 'idle', dot: 'idle', open: true, at: now - 60000 * (i + 1), lastWorkedAt: now - 60000 * (i + 1)
    }));
    const id = rows[0].id;
    const messages = Array.from({ length: 24 }, (_, i) => [
      { id: 'u149-' + i, role: 'user', text: 'Review section ' + i },
      { id: 'a149-' + i, role: 'assistant', text: 'Section ' + i + '. ' + 'The previous paragraph stays in place. '.repeat(3) }
    ]).flat();
    // The same conversation with one reply that names a file (Wave 3 reading checks).
    const reader = messages.map((m, i) => i === 9 ? { ...m, text: m.text + ' The change is in [report.js](' + files[0] + ').' } : m);
    const tasks = [{ id: 'past149', state: 'completed', kind: 'bash', summary: 'Old report' },
      { id: 'live149', state: 'running', kind: 'bash', summary: 'Build index', startedAt: now - 10000 }];
    const keys = ['theo_composer_drafts_v1', 'theo_remote_prefs_v1', 'theo_remote_cache_v3',
      'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1'];
    const resize = async (width, height, mobile = width <= 600 || height <= 440) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      await sleep(300);
    };
    const wait = async (condition, why) => {
      for (let i = 0; i < 80; i++) {
        if (await evalJs(condition)) return;
        await sleep(50);
      }
      throw Error('#149 timeout ' + why);
    };
    function install(ws, paths) {
      window.q149 = sel => document.querySelector(sel);
      window.visible149 = el => !!el?.getClientRects().length &&
        el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      window.all149 = sel => Array.from(document.querySelectorAll(sel)).filter(visible149);
      window.point149 = el => {
        if (!visible149(el)) return null;
        const { left, top, width, height } = el.getBoundingClientRect();
        const x = left + width / 2, y = top + height / 2;
        // Sample whole CSS pixels inside the required 44px square. Chrome
        // rounds a half-pixel at the shared edge into the adjacent button.
        const hit = (dx, dy) => el.contains(document.elementFromPoint(x + dx, y + dy));
        const misses = [];
        const axis = (cx, cy) => {
          const probe = (px, py) => {
            const target = document.elementFromPoint(px, py);
            if (!el.contains(target)) misses.push([px, py, target?.id || target?.className || 'outside']);
          };
          for (let i = -22; i < 22; i++) {
            probe(cx + i, cy);
            probe(cx, cy + i);
          }
          return !misses.length;
        };
        const touch = width >= 44 && height >= 44 && x >= 22 && y >= 22 &&
          x + 22 <= innerWidth && y + 22 <= innerHeight && axis(Math.round(x), Math.round(y));
        return { x, y, width, height, hit: hit(0, 0), touch, misses };
      };
      window.actions149 = [];
      window.confirmations149 = [];
      window.confirm = msg => { confirmations149.push(msg); return false; };
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__THEO_TEST_QUARANTINE_RES = async cmd => {
        actions149.push(cmd.type);
        return { ok: false, noRetry: true, error: 'Unexpected command' };
      };
      const local = window.fetch.bind(window);
      window.fetch = async (url, options) => {
        const u = new URL(url.url || url, location.href);
        const method = options?.method || url.method || 'GET';
        if (u.origin === location.origin && u.pathname === '/api/suggest-prompt') return Response.json({ ok: true, prompt: '' });
        if (u.origin !== location.origin || !['GET', 'HEAD'].includes(method)) {
          actions149.push([method, u.pathname]);
          return new Response('{}', { status: 403 });
        }
        if (u.pathname === '/api/studio-capabilities') return Response.json({ ok: true, workspace: ws });
        if (u.pathname !== '/api/file-preview') return local(url, options);
        const path = u.searchParams.get('path');
        if (path === paths[1]) return Response.json({ ok: false, error: 'Deleted file', gitDiff: '@@ -1 +0,0 @@\n-removed149' });
        if (path === paths[4]) return Response.json({ ok: false, error: 'File not found' });
        if (path === paths[2]) return Response.json({ ok: false, error: 'Preview unavailable' });
        return Response.json({ ok: true, relPath: path, content: 'const reviewed149 = true;' });
      };
    }
    async function boot(width = 390, height = 844, mode = 'sessions') {
      const chat = mode !== 'sessions';
      const data = structuredClone(rows);
      const ws = mode === 'empty' ? { ...workspace, modifiedFiles: [] } : workspace;
      if (mode === 'multiple') data[0].bgTasks = [...tasks, { ...tasks[1], id: 'other149', summary: 'Check index' }];
      if (mode === 'inspector') data[0].bgTasks = tasks;
      if (mode === 'live') Object.assign(data[0], { dot: 'running', status: 'working' });
      if (!chat) {
        Object.assign(data[1], { status: 'waiting', needsInput: true, dot: 'waiting' });
        Object.assign(data[3], { status: 'failed', dot: 'error', statusLabel: 'Failed' });
        Object.assign(data[5], { unread: true, dot: 'unread', title: 'Compare two layouts [Attached Files saved on workstation]: - pasted-image.png' });
        data[6].title = 'Read-only link check. Verify you can read the current workspace. Do not edit or run commands.';
        Object.assign(data[4], { status: 'working', dot: 'running', statusLabel: 'Running tests' });
      }
      const snap = srv.mockStatePayload = { ok: true, generatedAt: now, device: { ...pc, role: 'host' },
        devices: [pc], rows: data, workspaces: [ws], groups: [], approvals: [],
        providers: { claude: { signedIn: true, models: ['Claude Opus 5.5'], account: { email: 'test149@example.com' } } } };
      const threads = { [id]: { ...data[0], messages: mode === 'reader' ? reader : messages } };
      if (!chat) threads[data[3].id] = { ...data[3], messages: [], cloudSend: { state: 'failed', started: now,
        message: { id: 'lost149', role: 'user', text: 'Keep draft' }, cmdId: 'local149', text: 'Failed' } };
      srv.mockThreadHandler = sp => threads[sp.get('id')];
      await resize(width, height);
      await send('Emulation.setTouchEmulationEnabled', { enabled: width <= 768, maxTouchPoints: 5 });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page((state, threads, chat, keys) => {
        keys.forEach(k => localStorage.removeItem(k));
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.setItem('__theo_test_keep_drafts', '1');
        if (!chat) localStorage.setItem(keys[0], JSON.stringify({ v: 1,
          items: { 'case149-2': { text: 'Unsent report', refs: [], at: Date.now() } } }));
        localStorage.setItem(keys[1], JSON.stringify({ activeTab: chat ? 'chat' : 'sessions', selectedThreadId: state.rows[0].id,
          composerMode: 'reply', openEditorTabs: state.rows.slice(0, 4).map(r => r.id), customBridgeUrl: location.origin,
          cloudUrl: location.origin + '/store', cloudKey: 'fixture-149',
          theme: 'light', themeUserSet: true, palette: 'daylight', sound: false }));
        localStorage.setItem(keys[2], JSON.stringify({ state, snapshot: state, threads, updatedAt: Date.now() }));
      }, snap, threads, chat, keys);
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'boot');
      await page(install, ws, files);
      await sleep(400);
    }
    const visible = sel => page(s => visible149(q149(s)), sel);
    const text = sel => page(s => q149(s).innerText.trim(), sel);
    const click = async (sel, touch = false) => {
      const p = await page(s => point149(q149(s)), sel);
      assert.ok(p?.hit && (!touch || p.touch), '#149 reachable ' + sel + ' ' + JSON.stringify(p));
      const { x, y } = p;
      if (touch) {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
      await sleep(220);
    };
    const key = async (key, code, modifiers = 0) => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, windowsVirtualKeyCode: code, modifiers });
      await sleep(180);
    };
    const cards = '#sessions-full-list .session-card';
    const card = i => cards + '[data-session-id="case149-' + i + '"]';
    const search = '#open-cmd-palette, #mobile-cmd-btn, [data-open-cmd-palette], #phone-menu-search';
    async function sessions() {
      await boot();
      const layout = await page(selector => {
        const top = q149('#phone-scope').getBoundingClientRect().bottom;
        const bottom = q149('#phone-toolbar').getBoundingClientRect().top;
        const rows = all149(selector).map(el => {
          const r = el.getBoundingClientRect(), title = el.querySelector('.sess-title'), state = el.querySelector('.phone-state');
          const button = el.querySelector('[data-sess-ctx-menu]');
          const p = point149(button);
          const glyph = button.querySelector('svg').getBoundingClientRect();
          return { complete: r.top >= top && r.bottom <= bottom && p?.hit, left: r.left, right: innerWidth - r.right,
            title: parseFloat(getComputedStyle(title).fontSize), meta: parseFloat(getComputedStyle(state).fontSize),
            lines: el.querySelectorAll('.sess-meta-text > *').length, label: state.innerText.trim(),
            ordered: title.getBoundingClientRect().bottom <= state.getBoundingClientRect().top + 1,
            icon: [glyph.width, glyph.height], touch: p.touch, more: [p.width, p.height], name: button.getAttribute('aria-label') };
        });
        return { complete: rows.filter(r => r.complete).length, rows };
      }, cards);
      const first = layout.rows[0];
      console.log('#149 390×844 complete', layout.complete, first, layout.rows.slice(1, 5).map(r => r.label));
      assert.ok(layout.complete >= 7);
      assert.strictEqual(layout.rows.length, rows.length);
      assert.ok(layout.rows.every(r => r.ordered && r.lines === 1 && r.label && r.name && !/Claude|Opus/i.test(r.label)));
      assert.match(await text(card(1) + ' .phone-state'), /needs you|reply needed|request/i);
      assert.match(await text(card(2) + ' .phone-state'), /draft/i);
      assert.match(await text(card(3) + ' .phone-state'), /failed|not sent/i);
      assert.match(await text(card(4) + ' .phone-state'), /running tests/i);
      assert.ok(layout.rows.every(r => r.title >= 16 && r.meta >= 14 && (!r.complete || r.touch)));
      assert.ok(first.icon.every(n => n >= 18 && n <= 20), '#149 action icon size');
      assert.ok(first.left >= 16 && first.left === first.right);
      assert.strictEqual(await text(card(5) + ' .sess-title'), 'Compare two layouts');
      assert.strictEqual(await text(card(6) + ' .sess-title'), 'Read-only link check');
      assert.strictEqual(await text('#phone-unread-count'), '1');
      await click('#phone-jump', true);
      await click('#phone-groups [data-jump-group]', true);
      assert.ok(!await visible('#phone-groups'));
      await click('#phone-unread', true);
      assert.deepStrictEqual(await page(s => all149(s).map(el => el.dataset.sessionId), cards), ['case149-5']);
      await click('#phone-unread', true);
      assert.strictEqual(await page(s => all149(s).length, cards), rows.length);
      const before = await page(s => all149(s).map(el => el.getBoundingClientRect().top), cards);
      await page(() => {
        const ws = window.__theoTestWs;
        ws.getState().rows.find(r => r.id === 'case149-4').statusLabel = 'Reading workspace files';
        ws.renderAll();
      });
      await wait('q149("#sessions-full-list [data-session-id=case149-4] .phone-state")?.innerText.includes("Reading")', 'progress update');
      assert.deepStrictEqual(await page(s => all149(s).map(el => el.getBoundingClientRect().top), cards), before);
      await click(card(0) + ' [data-sess-ctx-menu]', true);
      assert.ok(await visible('#ide-context-menu.is-phone-sheet'));
      await key('Escape', 27);
      assert.ok(!await visible('#ide-context-menu'));
      await reveal(card(17));
      assert.ok(await page(s => point149(q149(s))?.hit, card(17)), '#149 last session reachable');
    }

    // Resolve alpha against the actual painted ancestors before computing WCAG luminance.
    async function themes() {
      await boot();
      const results = await page(async () => {
        const rgb = str => str.match(/[\d.]+/g).map(Number);
        const mix = (fg, bg) => bg.map((v, i) => v + (fg[i] - v) * (fg[3] ?? 1));
        const background = el => !el ? [255, 255, 255] : mix(rgb(getComputedStyle(el).backgroundColor), background(el.parentElement));
        const lum = c => c.map(v => v / 255).reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] *
          (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
        const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
        const out = [];
        for (const opt of document.querySelectorAll('#palette-grid [data-set-palette]')) {
          const palette = opt.dataset.setPalette;
          Object.assign(document.documentElement.dataset, { palette, theme: palette === 'daylight' ? 'light' : 'dark' });
          await new Promise(resolve => setTimeout(resolve, 400));
          const contrast = selector => {
            const el = q149(selector), bg = background(el);
            return ratio(mix(rgb(getComputedStyle(el).color), bg), bg);
          };
          out.push({ palette, text: ['.sess-title', '.phone-state', '.sess-age', '[data-session-id="case149-1"] .phone-state', '[data-session-id="case149-3"] .phone-state'].map(contrast),
            icons: ['.sess-more-btn', '#btn-sess-new-session'].map(contrast) });
        }
        return out;
      });
      console.log('#149 contrast', JSON.stringify(results, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
      assert.deepStrictEqual(results.map(r => r.palette).sort(), ['daylight', 'espresso', 'graphite', 'velvet']);
      assert.ok(results.every(r => Math.min(...r.text) >= 4.5 && Math.min(...r.icons) >= 3));
    }
    async function menus() {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await boot(390, 844, 'chat');
      for (const [w, h] of [[390, 844], [320, 640], [360, 800], [430, 932], [600, 900], [844, 390], [768, 960], [1024, 768], [1440, 900], [390, 844]]) {
        await resize(w, h);
        const phone = w <= 600 || h <= 440;
        await send('Emulation.setTouchEmulationEnabled', { enabled: phone || w === 768, maxTouchPoints: 5 });
        await click('#btn-chat-more', phone || w === 768);
        const info = await page(() => {
          const menu = q149('#chat-more-menu'), r = menu.getBoundingClientRect();
          const b = q149('#btn-chat-more').getBoundingClientRect();
          return { w: innerWidth, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
            anchor: b.right >= r.left && b.left <= r.right && Math.abs(r.top - b.bottom) <= 16,
            focus: menu.contains(document.activeElement), backdrop: visible149(q149('#chat-more-backdrop')),
            overflow: menu.scrollWidth - menu.clientWidth, motion: menu.getAnimations().length,
            actions: all149('#chat-more-menu [role^=menuitem]').map(el => el.offsetHeight),
            unnamed: all149('#view-chat button, #chat-more-menu button').filter(el =>
              !el.innerText.trim() && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')).map(el => el.id || el.className) };
        });
        console.log('#149 session menu', w, h, JSON.stringify(info));
        assert.strictEqual(info.w, w);
        assert.deepStrictEqual(info.unnamed, [], '#149 named actions');
        assert.ok(info.top >= 0 && info.bottom <= h + 1 && info.left >= 0 && info.right <= w + 1 && info.overflow <= 1);
        assert.ok(phone ? info.backdrop && Math.abs(info.bottom - h) <= 1 && info.actions.every(n => n >= 44)
          : !info.backdrop && info.anchor && (w !== 768 || info.actions.every(n => n >= 44)), '#149 sheet on phone, anchored menu otherwise');
        assert.ok(info.focus && info.actions.length && !info.motion);
        await key('End', 35);
        assert.ok(await page(() => {
          const last = all149('#chat-more-menu [role^=menuitem]:not(:disabled)').at(-1);
          const css = getComputedStyle(last);
          return document.activeElement === last && last.matches(':focus-visible') && point149(last)?.hit &&
            (parseFloat(css.outlineWidth) >= 1 || css.boxShadow !== 'none');
        }), '#149 last menu action reachable with a visible focus indicator');
        await key('Escape', 27);
        assert.ok(!await visible('#chat-more-menu') && await evalJs('document.activeElement.id === "btn-chat-more"'));
      }
      await send('Emulation.setEmulatedMedia', { features: [] });
    }

    async function navigation() {
      for (const width of [390, 768, 1024, 1440]) {
        await boot(width, width === 390 ? 844 : 900, 'chat');
        if (width === 390) {
          const height = await evalJs('q149("#ide-workbench-topbar").getBoundingClientRect().height');
          console.log('#149 390px normal chat header', height);
          assert.ok(height >= 44 && height <= 56 && await visible('#phone-thread'), '#149 same header bounds as #28');
          await click('#phone-chat-menu', true);
        }
        const entries = await page(s => all149(s).map(e => e.id), search);
        console.log('#149 search', width, entries);
        assert.strictEqual(entries.length, 1, '#149 one global search at ' + width);
        await click('#' + entries[0], width <= 768);
        await wait('visible149(q149("#cmd-modal"))', 'search');
        await key('Escape', 27);
        assert.ok(!await visible('#cmd-modal'));
        if (width === 390) continue;
        assert.ok(await visible('#ide-editor-tabs') && await visible('#btn-toggle-inspector'));
        await key('k', 75, 2);
        assert.ok(await visible('#cmd-modal'), '#149 Ctrl+K');
        await key('Escape', 27);
        if (width === 1440) {
          await click('#btn-split-editor');
          assert.ok(await visible('#split-pane-head-left') && await visible('#split-pane-head-right'));
          await click('#btn-split-editor');
          assert.ok(!await visible('#split-pane-head-right'));
        }
      }
    }
    async function reading() {
      await boot(390, 844, 'live');
      const jump = '#btn-chat-jump-bottom';
      const input = '#composer-input';
      const draft = 'مراجعة التقرير قبل التسليم — Atlas 結論';
      assert.ok(!await visible(jump));
      await click(input, true);
      await send('Input.insertText', { text: draft });
      await sleep(350);
      await page(() => {
        q149('#composer-input').setSelectionRange(2, 7, 'backward');
        q149('#chat-stream').scrollTop = 190;
      });
      await wait('visible149(q149("#btn-chat-jump-bottom"))', 'Jump away from bottom');
      // Keep the original VisualViewport listeners. Shrink the area as the
      // keyboard opens, then restore its native size before rotating.
      const priorBottom = await evalJs('q149("#chat-stream").scrollTop + q149("#chat-stream").clientHeight');
      for (const height of [458, 844]) {
        await page(h => {
          if (h === innerHeight) delete visualViewport.height;
          else Object.defineProperty(visualViewport, 'height', { configurable: true, value: h });
          visualViewport.dispatchEvent(new Event('resize'));
          window.dispatchEvent(new Event('resize'));
        }, height);
        await sleep(300);
        const box = await page(() => {
          const el = q149('#composer-input'), field = el.getBoundingClientRect();
          const jump = q149('#btn-chat-jump-bottom').getBoundingClientRect();
          return [document.activeElement === el, field.bottom, jump.bottom, field.top, q149('#chat-stream').scrollTop, q149('#chat-stream').clientHeight];
        });
        console.log('#149 keyboard', height, box);
        assert.ok(box[0] && box[1] <= height + 1 && box[2] <= box[3]);
        // While the keyboard covers part of the stream the last visible
        // line stays put. Dismissal restores the original scroll offset.
        assert.ok(Math.abs(box[4] + box[5] - priorBottom) <= 1, '#149 reading edge at ' + height);
        if (height === 844) assert.ok(Math.abs(box[4] - 190) <= 1);
      }
      await page(() => {
        for (let i = 1; i <= 12; i++) window.__theoHandleStreamDelta({
          threadId: 'case149-0', provider: 'claude', status: 'working', fullText: 'Live paragraph '.repeat(i) + i,
          toolSteps: [], activeTool: ''
        });
      });
      await wait('q149("#chat-stream").innerText.includes("Live paragraph 12")', 'last delta painted');
      for (const [w, h] of [[390, 844], [844, 390], [768, 960], [1440, 900], [390, 844]]) {
        await resize(w, h);
        const pos = await page(() => {
          const el = q149('#composer-input');
          return [el.value, el.selectionStart, el.selectionEnd, el.selectionDirection, el === document.activeElement,
            q149('#chat-stream').scrollTop, document.documentElement.scrollWidth - innerWidth];
        });
        console.log('#149 reader', w, pos.slice(1));
        assert.deepStrictEqual(pos.slice(0, 5), [draft, 2, 7, 'backward', true]);
        assert.ok(Math.abs(pos[5] - 190) <= 1 && pos[6] === 0);
      }
      await click(jump, true);
      await wait('!visible149(q149("#btn-chat-jump-bottom"))', 'jump hides at bottom');
      assert.ok(await page(() => {
        const e = q149('#chat-stream');
        return Math.abs(e.scrollHeight - e.scrollTop - e.clientHeight) <= 1;
      }));
    }
    // Wave 3 (docs/theo-mobile-next.md): the line being read stays put through a new turn and a file preview,
    // and the unsent text keeps its selection.
    async function readingHolds() {
      await boot(390, 844, 'reader');
      const chip = '#chat-stream [data-preview-file$="' + files[0] + '"]';
      await click('#composer-input', true);
      await send('Input.insertText', { text: 'note for later' });
      await sleep(300);
      await page(selector => {
        q149('#composer-input').setSelectionRange(2, 6);
        q149(selector).scrollIntoView({ block: 'center', behavior: 'instant' });
      }, chip);
      await wait('visible149(q149("#btn-chat-jump-bottom"))', 'reading above the end');
      const place = () => page(selector => {
        const stream = q149('#chat-stream'), input = q149('#composer-input');
        return { line: q149(selector).getBoundingClientRect().top, scroll: stream.scrollTop,
          draft: [input.value, input.selectionStart, input.selectionEnd], thread: q149('#phone-thread').dataset.thread };
      }, chip);
      const before = await place();
      assert.ok(before.scroll > 100 && before.line > 60 && before.line < 600, '#149 a line in the middle of the conversation ' + JSON.stringify(before));
      const same = (after, label) => {
        assert.ok(Math.abs(after.line - before.line) <= 1 && Math.abs(after.scroll - before.scroll) <= 1,
          '#149 the line being read after ' + label + ' ' + JSON.stringify([before, after]));
        assert.deepStrictEqual([after.draft, after.thread], [['note for later', 2, 6], id], '#149 draft and conversation after ' + label);
      };
      // A finished turn arrives from the PC while older text is being read.
      srv.mockThreadHandler = sp => sp.get('id') === id ? { ...rows[0], messages: [...reader,
        { id: 'u149-new', role: 'user', text: 'One more check' }, { id: 'a149-new', role: 'assistant', text: 'Fresh section arrived.' }] } : undefined;
      await page(id => window.__theoTestWs.fetchThreadDetail(id, 'claude', { backgroundRefresh: true }).then(() => true), id);
      await wait('q149("#chat-stream").innerText.includes("Fresh section arrived.")', 'the new turn is drawn');
      same(await place(), 'a new turn');
      assert.ok(await visible('#btn-chat-jump-bottom'), '#149 the way to the newest message stays offered');
      // The file named in the message opens over the conversation. Close and Back each return to the same line.
      for (const close of ['#btn-close-inspector', '#view-chat [data-phone-back]']) {
        await click(chip);
        await wait('visible149(q149("#ide-inspector-pane")) && q149("#ide-inspector-body").innerText.includes("reviewed149")', 'file preview');
        await click(close);
        await wait('!visible149(q149("#ide-inspector-pane"))', 'preview closed by ' + close);
        same(await place(), 'a preview closed by ' + close);
      }
    }

    async function largeText() {
      await boot(320, 700);
      const row = card(7);
      await reveal(row);
      const result = await page(s => {
        const el = q149(s);
        const title = el.querySelector('.sess-title');
        title.dir = 'rtl';
        const elements = [title, el.querySelector('.phone-state'), el.querySelector('.sess-age'), q149('#sess-search-input')];
        const sizes = elements.map(e => parseFloat(getComputedStyle(e).fontSize));
        elements.forEach((e, i) => e.style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
        const r = title.getBoundingClientRect(), state = elements[1].getBoundingClientRect();
        return { size: parseFloat(getComputedStyle(title).fontSize), direction: getComputedStyle(title).direction,
          overlap: r.bottom - state.top, overflow: document.documentElement.scrollWidth - innerWidth,
          clipped: state.bottom > el.getBoundingClientRect().bottom + 1 };
      }, row);
      console.log('#149 enlarged RTL', result);
      assert.ok(result.direction === 'rtl' && result.size >= 32 && result.overlap <= 1 && !result.clipped && !result.overflow);
      await click(row + ' [data-sess-ctx-menu]', true);
      assert.strictEqual(await text('#ide-context-menu .ctx-sheet-title'), titles[7].trim());
    }
    const pane = '#ide-inspector-pane';
    const body = '#ide-inspector-body';
    const view = tab => '[data-insp-tab="' + tab + '"]';
    const pick = i => body + ' [data-preview-file="' + files[i] + '"]';
    const pathLabel = '#ide-inspector-subbar .insp-sub-path-txt';
    const unavailable = '[data-step-mention-file], [data-insp-ask-review], [data-insp-view-mode], [data-insp-dlv-export], [data-insp-full-stage]';
    const actions = sels => page((root, sel) => Array.from(q149(root).querySelectorAll(sel)).filter(visible149)
      .map(el => el.innerText.trim()), pane, sels);
    const reveal = async sel => {
      await page(s => q149(s).scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }), sel);
      await sleep(100);
    };
    async function inspector() {
      await click('#btn-toggle-inspector');
      await wait('q149("#ide-inspector-body").innerText.includes("reviewed149")', 'source');
      assert.strictEqual(await text(pathLabel), files[0]);
      assert.ok(await visible(pane + ' [data-insp-copy-code]') && await visible(pane + ' [data-step-mention-file]'));
    }
    async function previews() {
      await boot(1440, 900, 'inspector');
      await inspector();
      await reveal(pick(2));
      await click(pick(2));
      await wait('visible149(q149("#ide-inspector-body [data-ui-state-act]"))', 'preview remedy');
      const inert = await actions(unavailable + ', [data-insp-copy-code]');
      console.log('#149 unavailable', await text(pathLabel), inert);
      assert.strictEqual(await text(pathLabel), files[2]);
      assert.match(await text(body), /preview unavailable/i);
      assert.match(await text(body + ' [data-ui-state-act]'), /retry|reconnect/i);
      assert.deepStrictEqual(inert, [], '#149 no commands requiring a readable file');
      await reveal(pick(0));
      await click(pick(0));
      assert.deepStrictEqual(await actions('[data-insp-view-mode="diff"]'), [], '#149 no diff on plain source');
      await reveal(pick(3));
      await click(pick(3));
      assert.strictEqual(await text(pathLabel), files[3]);
      assert.strictEqual(await page(s => q149(s).getAttribute('aria-label'), pick(3)), files[3]);
      await resize(768, 960);
      assert.ok(await page(s => {
        const el = q149(s), r = el.getBoundingClientRect();
        const a = q149('#ide-inspector-pane').getBoundingClientRect();
        return visible149(el) && r.left >= a.left && r.right <= a.right + 1 && a.right <= innerWidth &&
          el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
      }, pathLabel), '#149 inspect the complete multilingual path');
      assert.ok(await visible(pane + ' [data-insp-copy-code]'));
    }
    async function git() {
      await boot(1440, 900, 'inspector');
      await inspector();
      await click(view('git'));
      const changes = await page(() => all149('#ide-inspector-body .studio-git-file-row').map(row => [
        row.querySelector('.studio-git-status')?.innerText, row.querySelector('[data-preview-file]')?.dataset.previewFile,
        !!row.querySelector('[data-step-mention-file]'), row.getBoundingClientRect().bottom
      ]));
      const bulk = await page(() => all149('#ide-inspector-pane [data-git-prompt-action]').map(el =>
        [el.dataset.gitPromptAction, !!el.closest('#ide-inspector-body .insp-bulk-actions'), el.getBoundingClientRect().top]));
      console.log('#149 Git', changes.map(([status,, mention]) => [status, mention]), bulk);
      assert.deepStrictEqual(changes.map(c => c[1]), files);
      assert.strictEqual(changes[1][0], 'Deleted');
      assert.deepStrictEqual(changes.map(c => c[2]), [true, false, true, true, false]);
      assert.deepStrictEqual(bulk.map(b => b[0]).sort(), ['commit', 'review']);
      assert.ok(bulk.every(([, group, top]) => group && top > changes.at(-1)[3]), '#149 bulk actions after all paths');
      await click(pick(1));
      await wait('q149("#ide-inspector-body").innerText.includes("removed149")', 'actual deletion diff');
      assert.strictEqual(await text(pathLabel), files[1]);
      assert.deepStrictEqual(await actions(unavailable), []);
      assert.match(await text(pane + ' [data-insp-copy-code]'), /copy diff/i);
      await click(view('git'));
      await reveal(pick(4));
      await click(pick(4));
      await wait('visible149(q149("#ide-inspector-body [data-studio-cap-refresh]"))', 'recovery without deletion diff');
      assert.strictEqual(await text(pathLabel), files[4]);
      assert.match(await text(body), /file deleted/i);
      assert.deepStrictEqual(await actions(unavailable + ', [data-insp-copy-code]'), []);
    }
    async function taskList() {
      for (const count of [1, 2, 0]) {
        await boot(1440, 900, count === 1 ? 'inspector' : count === 2 ? 'multiple' : 'empty');
        await click('#btn-toggle-inspector');
        await click(view('tasks'));
        const stop = await actions('[data-bg-act="stop-session-all"]');
        const ids = await page(() => all149('#ide-inspector-body [data-bg-act="stop-task"]').map(el => el.dataset.taskId).sort());
        const contents = await text(body);
        console.log('#149 tasks', ids, stop, contents.slice(0, 70));
        assert.deepStrictEqual(ids, ['live149', 'other149'].slice(0, count));
        assert.strictEqual(stop.length, Number(count > 1), '#149 no redundant bulk stop');
        if (count) {
          assert.ok(contents.indexOf('Build index') >= 0 && contents.indexOf('Build index') < contents.indexOf('Old report'));
          const one = body + ' [data-bg-act="stop-task"][data-task-id="live149"]';
          assert.ok(await page(s => point149(q149(s))?.hit, one), '#149 running task leads');
          await click(one);
          const prompts = await evalJs('confirmations149');
          assert.strictEqual(prompts.length, 1);
          assert.match(prompts[0], /Stop.*Build index.*Prepare browser plan/i);
          if (count > 1) {
            const all = pane + ' [data-bg-act="stop-session-all"]';
            await reveal(all);
            await click(all);
            const after = await evalJs('confirmations149');
            assert.strictEqual(after.length, 2);
            assert.match(after[1], /Stop all 2 running tasks.*Prepare browser plan/i);
          }
          assert.strictEqual((await actions('[data-bg-act="stop-task"]')).length, count);
          assert.deepStrictEqual(await evalJs('actions149'), [], '#149 cancelling never reaches transport');
        } else {
          assert.match(contents, /no background tasks|offline/i);
          await click(view('git'));
          assert.deepStrictEqual(await actions('[data-git-prompt-action]'), []);
          assert.match(await text(body), /clean|refresh|reconnect/i);
          await click(view('files'));
          assert.match(await text(body), /select|click|choose|reconnect/i);
        }
      }
    }
    try {
      const errors = [];
      for (const test of [sessions, themes, largeText, menus, navigation, reading, readingHolds, previews, git, taskList]) {
        try {
          await test();
          assert.deepStrictEqual(await evalJs('actions149'), [], '#149 fixture actions');
        } catch (err) {
          console.error('#149', test.name, err.stack);
          errors.push(test.name);
        }
      }
      assert.deepStrictEqual(errors, [], '#149 failed workbench scenarios');
      console.log('[PASS] Adversarial #149: Sessions, reading, resize, navigation, Files, Git and tasks');
    } finally {
      [srv.mockStatePayload, srv.mockThreadHandler] = previous;
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.setEmulatedMedia', { features: [] });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await resize(1440, 900);
      await page(keys => {
        sessionStorage.removeItem('__theo_test_keep_drafts');
        sessionStorage.removeItem('theo_pinned_nav_v1');
        keys.forEach(k => localStorage.removeItem(k));
      }, keys);
    }
  }
};
