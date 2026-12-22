'use strict';

// Adversarial #157: the PC and the phone show the same facts and act the same way (owner 2026-12-22: "make sure that
// there is parity between the pc and mobile versions of theo"). An audit of every action and fact on both layouts found
// these reachable on one only. Phone gains: account details, a waiting sign-in, updates held and bridge notices, Hide
// Desktop, linked sessions, why a session or a change waits, headings in Jump to, quoting a file's line. PC gains: the
// question before a task Stop, live-only stops, Undo after a pin or a read mark, no answer sent while the PC is away.
// Also what a stop's answer from the PC means: stopped, already over, or some of several.
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, sleep }) {
    const previous = [srv.mockStatePayload, srv.mockThreadHandler];
    const send = (method, args = {}) => cdp.send(method, args, sessionId);
    const page = (fn, ...args) => evalJs('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const now = Date.now();
    const pc = { id: 'pc157', name: 'Studio', local: true, online: true, lastSeen: now };
    const task = (id, summary) => ({ id, fullId: id, state: 'running', kind: 'bash', summary, startedAt: now - 60000 });
    const base = (n, extra) => ({ id: 'par157-' + n, title: 'Session ' + n, folder: 'Atlas', provider: 'claude', model: 'Claude Opus 5.6',
      deviceId: pc.id, deviceName: pc.name, status: 'idle', dot: 'idle', open: true, at: now - 60000 * n, lastWorkedAt: now - 60000 * n, ...extra });
    const rows = () => [
      base(1, { title: 'Atlas rollout plan' }),
      base(2, { title: 'Build the importer', parentId: 'par157-1', bgTasks: [task('t157a', 'Build index'), task('t157b', 'Check index')] }),
      base(3, { title: 'Write the guide', parentId: 'par157-1' }),
      base(4, { title: 'Paused report', limitWait: { since: now - 300000, until: now + 3600000, label: 'Session (5hr)', pool: 'core', why: 'at_limit' } }),
      base(5, { title: 'Desktop notes', claudeDesktop: true }),
      base(6, { title: 'Unread review', unread: true, dot: 'unread' }),
      base(7, { title: 'Other work' })
    ];
    const open = 'par157-2';
    const messages = [
      { id: 'u157', role: 'user', text: 'Plan the importer' },
      { id: 'a157', role: 'assistant', text: '# Importer plan\n\nWe start small.\n\n## Read the files\n\nThen [report.js](src/report.js).\n\n### Phase 2: Match rows\n\nCompare keys.\n\n### Small print\n\nNothing else.' }
    ];
    const why = 'Its check failed on main and it needs a rebase';
    const state = () => ({
      ok: true, generatedAt: now, device: { ...pc, role: 'host' }, devices: [pc], rows: rows(), groups: [], approvals: [],
      workspaces: [{ id: 'Atlas', name: 'Atlas', path: 'C:/fixture/Atlas', deviceId: pc.id, branch: 'main', modifiedFiles: [{ path: 'src/report.js', status: 'M' }] }],
      hotSwapHold: { held: true, file: 'remote.js', error: 'The new version failed its start check.' },
      bridge: { skipMessage: 'Claude Code changed its window; THEO waits for an update.' },
      releaseQueue: { v: 1, changedAt: now - 60000, lock: { version: '1.2.3', holder: 'Importer', pc: 'Studio', acquiredAt: now - 60000 }, releasing: [], waiting: [], waitingTotal: 0, nextBatchSize: 3, stale: [], shipped: [],
        leftOut: [{ id: 'e157', label: 'Importer', summary: 'Faster import', branch: 'wt/importer', leftOutAt: now - 600000, why }] },
      providers: { claude: { signedIn: true, models: ['Claude Opus 5.6'], account: { email: 'main157@example.com', available: true },
        accounts: [{ id: 'claude:main157@example.com', provider: 'claude', active: true, available: true, account: { email: 'main157@example.com', available: true },
          usage: { at: now, limits: [{ key: 'weekly', label: 'Weekly', pct: 20 }] } }] } },
      pendingAccountLogin: { active: true, provider: 'claude', label: 'spare157', awaitingCode: true, startedAt: now, hostId: pc.id }
    });
    const keys = ['theo_composer_drafts_v1', 'theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1'];
    const wait = async (condition, reason) => {
      for (let i = 0; i < 100; i++) {
        if (await evalJs(condition)) return;
        await sleep(50);
      }
      throw Error('#157 timeout: ' + reason);
    };
    const install = () => {
      window.q157 = (sel, root = document) => root.querySelector(sel);
      window.seen157 = (el) => Boolean(el?.getClientRects().length && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      window.all157 = (sel) => [...document.querySelectorAll(sel)].filter(seen157);
      window.box157 = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width), h: Math.round(r.height) }; };
      window.sent157 = [];
      window.asked157 = [];
      window.say157 = false;
      window.confirm = (msg) => { asked157.push(msg); return say157; };
      window.toasts157 = () => all157('#toast-stack .toast-msg').map((t) => t.innerText.trim());
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.reply157 = async () => ({ ok: false, noRetry: true, error: 'Fixture refused' });
      window.__THEO_TEST_QUARANTINE_RES = (cmd) => { sent157.push(cmd); return reply157(cmd); };
      const local = window.fetch.bind(window);
      window.fetch = async (url, options) => {
        const u = new URL(url.url || url, location.href);
        if (u.origin === location.origin && u.pathname === '/api/studio-capabilities') return Response.json({ ok: true, workspace: window.__theoTestWs.getState().workspaces[0] });
        if (u.origin === location.origin && u.pathname === '/api/file-preview')
          return Response.json({ ok: true, relPath: u.searchParams.get('path'), content: 'const a = 1;\nconst b = 2;\nmodule.exports = a + b;\n// ' + 'long line '.repeat(60) + '\n' });
        return local(url, options);
      };
    };
    async function boot(width, height, { tab = 'chat', select = open, change } = {}) {
      const snap = state();
      change?.(snap);
      srv.mockStatePayload = snap;
      const threads = Object.fromEntries(snap.rows.map((r) => [r.id, { ...r, messages: r.id === open ? messages : messages.slice(0, 1) }]));
      srv.mockThreadHandler = (sp) => threads[sp.get('id')];
      const phone = width <= 600;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
      await send('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: 5 });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page((snap, threads, tab, select, keys) => {
        keys.forEach((k) => localStorage.removeItem(k));
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem(keys[1], JSON.stringify({ activeTab: tab, selectedThreadId: select, composerMode: 'reply', openEditorTabs: snap.rows.map((r) => r.id),
          customBridgeUrl: location.origin, cloudUrl: location.origin + '/store', cloudKey: 'fixture-157', theme: 'dark', themeUserSet: true, sound: false }));
        localStorage.setItem(keys[2], JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
      }, snap, threads, tab, select, keys);
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'boot');
      await page(install);
      await sleep(400);
    }
    const tap = async (sel) => {
      const p = await page((s) => {
        const el = all157(s)[0];
        el?.scrollIntoView({ block: 'center' });
        return el && box157(el);
      }, sel);
      assert.ok(p, '#157 on screen: ' + sel);
      await sleep(80);
      const { x, y } = await page((s) => box157(all157(s)[0]), sel);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(260);
      return p;
    };
    const press = async (sel) => {
      await wait('all157(' + JSON.stringify(sel) + ').length > 0', 'on screen: ' + sel);
      await page((s) => all157(s)[0].click(), sel);
      await sleep(200);
    };
    // A link that is down, and a PC whose network is down.
    const link = (mode) => page((mode) => { const ws = window.__theoTestWs; window.link157 ??= ws.connMode(); ws.connMode(mode || link157); }, mode);
    const noNetwork = (on) => page((on) => { if (on) Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); else delete navigator.onLine; }, on);
    const text = (sel) => page((s) => q157(s)?.innerText.replace(/\s+/g, ' ').trim() || '', sel);
    const shoot = async (name) => {
      if (!process.env.THEO_CHECK_SHOTS) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      require('fs').writeFileSync(require('path').join(process.env.THEO_CHECK_SHOTS, name + '.png'), Buffer.from(data, 'base64'));
    };

    async function phoneAccounts() {
      await boot(390, 844, { tab: 'sessions' });
      await tap('#phone-top-menu');
      await tap('#phone-menu-accounts');
      await wait('seen157(q157("#pulse-quota-grid"))', 'Accounts & usage');
      const notices = await page(() => all157('.pulse-host-notice').map((n) => n.innerText.replace(/\s+/g, ' ').trim()));
      assert.strictEqual(notices.length, 2, '#157 both notices of the PC on a phone: ' + JSON.stringify(notices));
      assert.match(notices[0], /THEO updates held \(remote\.js\).*failed its start check/);
      assert.match(notices[1], /Bridge Notice.*waits for an update/);
      const why157 = await page(() => {
        const head = q157('#pulse-release-line-card [data-pulse-rel-toggle]');
        if (head.getAttribute('aria-expanded') !== 'true') head.click();
        return all157('.ide-rl-why').map((n) => ({ text: n.innerText, cut: n.scrollWidth > n.clientWidth + 1, size: parseFloat(getComputedStyle(n).fontSize) }));
      });
      assert.ok(why157.some((w) => w.text.includes(why) && !w.cut && w.size >= 11), '#157 why a change was left out is text on a phone: ' + JSON.stringify(why157));
      assert.ok(why157.some((w) => w.text === 'Release lock: Importer on Studio'), '#157 who holds the release lock: ' + JSON.stringify(why157));
      await shoot('phone-accounts-top');
      const banner = '#pulse-pending-login-slot';
      assert.match(await text(banner), /Signing in: Claude Code \(spare157\).*confirmation code/);
      const sizes = await page((s) => [...q157(s).querySelectorAll('button')].map((b) => box157(b).h), banner);
      assert.ok(sizes.length === 2 && sizes.every((h) => h >= 44), '#157 sign-in buttons are touch targets: ' + sizes);
      await page((s) => q157(s).scrollIntoView({ block: 'center' }), banner);
      await shoot('phone-sign-in');
      await page(() => { window.reply157 = async () => ({ ok: true, mode: 'edge_ws', out: { ok: true } }); });
      await tap(banner + ' [data-pending-login-act="cancel"]');
      await wait('!seen157(q157("#pulse-pending-login-slot"))', 'the sign-in leaves after Cancel');
      assert.ok(await page(() => sent157.some((c) => c.subAction === 'accountSignInCancel' && c.liveOnly)), '#157 Cancel reaches the PC, live only');
      await tap('#pulse-acct-details-btn');
      await wait('seen157(q157("#acct-details-modal"))', 'account details on a phone');
      const modal = await page(() => {
        const r = q157('#acct-details-modal .acct-details-nav').getBoundingClientRect();
        return { nav: [...document.querySelectorAll('#acct-details-modal .acct-details-nav button')].map((b) => b.innerText.trim()), inside: r.left >= 0 && r.right <= innerWidth + 1,
          text: q157('#acct-details-modal').innerText, overflow: document.documentElement.scrollWidth - innerWidth };
      });
      assert.ok(modal.nav.length === 2 && modal.inside && modal.overflow === 0 && /main157/.test(modal.text), '#157 accounts and computers: ' + JSON.stringify(modal).slice(0, 400));
      await shoot('phone-account-details');
      await press('#acct-details-close');
    }

    async function phoneList() {
      await boot(390, 844, { tab: 'sessions' });
      await tap('#phone-more');
      await wait('seen157(q157("#btn-sess-hide-desktop"))', 'Hide Desktop in Filters');
      await shoot('phone-filters');
      const chip = await page(() => { const b = q157('#btn-sess-hide-desktop'); return { ...box157(b), label: b.innerText, on: b.getAttribute('aria-pressed') }; });
      assert.ok(chip.h >= 44 && chip.label === 'Hide Desktop' && chip.on === 'false', '#157 Hide Desktop on a phone: ' + JSON.stringify(chip));
      await page(() => { window.reply157 = async () => ({ ok: true, mode: 'edge_ws', out: { ok: true } }); });
      await tap('#btn-sess-hide-desktop');
      await wait('q157("#btn-sess-hide-desktop").getAttribute("aria-pressed") === "true"', 'the button says the chats are hidden');
      assert.strictEqual(await text('#btn-sess-hide-desktop'), 'Desktop Hidden');
      const card = '#sessions-full-list .session-card[data-session-id="par157-5"]';
      assert.strictEqual(await page((s) => document.querySelectorAll(s).length, card), 0, '#157 hidden from the list');
      await tap('#btn-sess-hide-desktop');
      await wait('document.querySelectorAll(' + JSON.stringify(card) + ').length === 1', 'and back');
      await page(() => q157('#phone-filters [data-phone-close]')?.click());
      await sleep(200);
      for (const [id, expected] of [['par157-4', /Paused on the .*Session \(5hr\).* until /], ['par157-5', /Claude Desktop chat/]]) {
        await tap('#sessions-full-list .session-card[data-session-id="' + id + '"] [data-sess-ctx-menu]');
        assert.match(await text('#ide-context-menu .ctx-sheet-meta'), expected, '#157 the row sheet says what the PC\'s hover card does');
        if (id === 'par157-4') await shoot('phone-row-sheet');
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27 });
        await sleep(200);
      }
    }

    async function phoneChat() {
      await boot(390, 844);
      await tap('#phone-thread');
      await wait('q157("#phone-switcher").open', 'session switcher');
      await shoot('phone-switcher');
      const linked = await page(() => {
        const list = [...q157('#phone-switch-list').children];
        const end = list.findIndex((n, i) => i && n.tagName === 'H3');
        return { first: list[0].innerText, ids: list.slice(1, end).map((b) => b.dataset.switchSession), parent: list[1].innerText,
          repeats: list.filter((n) => n.dataset?.switchSession === 'par157-1').length };
      });
      assert.deepStrictEqual([linked.first.toLowerCase(), linked.ids, linked.repeats], ['linked', ['par157-1', 'par157-3'], 1], '#157 the parent and the linked sessions first, once each');
      assert.match(linked.parent, /Atlas rollout plan[\s\S]*Parent/);
      await tap('#phone-switch-list [data-switch-session="par157-1"]');
      await wait('q157("#phone-thread").dataset.thread === "par157-1"', 'the parent opens');
      await boot(390, 844, { select: 'par157-7' });
      await tap('#phone-thread');
      assert.ok(!/^linked$/im.test(await page(() => q157('#phone-switch-list').innerText)), '#157 no Linked group without linked sessions');

      await boot(390, 844);
      await tap('#btn-chat-more');
      await tap('#phone-index-open');
      await wait('q157("#phone-index").open', 'Jump to');
      const heads = await page(() => [...document.querySelectorAll('.phone-index-list button')].filter((b) => q157('small', b).innerText.toLowerCase() === 'heading').map((b) => q157('span', b).innerText));
      assert.deepStrictEqual(heads, ['Importer plan', 'Read the files', 'Phase 2: Match rows'], '#157 the headings the PC outline lists');
      await shoot('phone-jump');
      await page(() => q157('#phone-index [data-phone-close]').click());

      // A line of a file: no button takes a tap until its line is tapped.
      await tap('#btn-chat-more');
      await tap('#btn-chat-more-files');
      await wait('all157("#ide-inspector-body [data-preview-file]").length > 0', 'Files');
      await tap('#ide-inspector-body [data-preview-file]');
      await wait('all157(".insp-code-row").length >= 3', 'the file');
      const line = '.insp-code-row[data-ln="2"]';
      const button = (sel) => page((s) => { const c = getComputedStyle(q157(s + ' .insp-quote-line-btn')); return [c.opacity, c.pointerEvents]; }, sel);
      assert.deepStrictEqual(await button(line), ['0', 'none'], '#157 a hidden quote button takes no tap');
      await tap(line + ' .insp-ln');
      assert.deepStrictEqual(await button(line), ['1', 'auto']);
      const laid = await page(() => all157('.insp-code-row').slice(0, 3).map((r) => { const [n, c] = [q157('.insp-ln', r), q157('.insp-code-txt', r)].map((el) => el.getBoundingClientRect()); return n.right <= c.left + 1 && Math.abs(n.top - c.top) < 4; }));
      assert.deepStrictEqual(laid, [true, true, true], '#157 each line number sits before its code, on one row');
      await page(() => window.__theoTestWs.renderAll());
      await sleep(200);
      assert.deepStrictEqual(await button(line), ['1', 'auto'], '#157 a live update keeps the line\'s button');
      await shoot('phone-quote-line');
      const kept = await page((s) => {
        const surface = q157('.insp-code-surface');
        surface.scrollLeft = 1200;
        const r = q157(s + ' .insp-quote-line-btn').getBoundingClientRect(), box = surface.getBoundingClientRect();
        const at = { moved: surface.scrollLeft > 900, inside: r.left >= box.left && r.right <= box.right };
        surface.scrollLeft = 0;
        return at;
      }, line);
      assert.deepStrictEqual(kept, { moved: true, inside: true }, '#157 the button stays on screen beside a long line');
      await tap(line + ' .insp-quote-line-btn');
      assert.match(await evalJs('q157("#composer-input").value'), /@src\/report\.js#L2/, '#157 the line is quoted');
    }

    // Every way to stop a task asks the same question on both layouts, names it and never leaves it in a queue.
    async function stops() {
      const pcTask = '#ide-sidebar-bgtasks [data-bg-act="stop-task"][data-task-id="t157b"]';
      const press = async (sel) => {
        await wait('!!q157(' + JSON.stringify(sel) + ')?.closest("section, details, dialog, div[id]")', 'offered: ' + sel);
        await page((s) => q157(s).click(), sel);
        await sleep(200);
      };
      await boot(1440, 900);
      await shoot('pc-chat');
      await press(pcTask);
      assert.match(await evalJs('asked157.at(-1)'), /Stop .Check index. in .Build the importer. on Studio\?/, '#157 the PC asks too, and names the task');
      assert.strictEqual(await evalJs('sent157.length'), 0, '#157 No sends nothing');
      assert.ok(!await page(() => seen157(q157('#ide-inspector-pane'))), '#157 the Stop in a PC task row does not open the row');
      await page(() => { window.say157 = true; });
      await press(pcTask);
      assert.deepStrictEqual(await page(() => sent157.map((c) => [c.subAction, c.taskId, c.targetDeviceId, c.liveOnly])), [['cancelBgTask', 't157b', pc.id, true]],
        '#157 a stop from the PC layout is live only');
      await link('offline');
      await page(() => { sent157.length = 0; asked157.length = 0; });
      await press(pcTask);
      const offline = await page(() => ({ asked: asked157.length, sent: sent157.length, toast: toasts157().join(' ') }));
      await link('');
      // Without a network, the PC still reaches the THEO service running on it.
      await page(() => window.__theoTestWs.connMode('local', location.origin));
      await noNetwork(true);
      await page(() => { window.say157 = false; });
      await press(pcTask);
      const alone = await evalJs('asked157.length');
      await noNetwork(false);
      await page(() => window.__theoTestWs.connMode(link157, ''));
      assert.strictEqual(alone, 1, '#157 a PC without a network can stop its own task');
      assert.deepStrictEqual([offline.asked, offline.sent], [0, 0], '#157 no stop while disconnected');
      assert.match(offline.toast, /Refresh the connection/);

      const own = (extra) => ({ ok: extra.ok !== false, mode: 'edge_ws', out: { sessionId: open, ...extra } });
      const answer = async (width, act, reply) => {
        await boot(width, width > 600 ? 900 : 844);
        if (width <= 600) { await tap('#btn-chat-more'); await tap('#phone-tasks'); await wait('all157("#bg-tasks-popover [data-bg-act=stop-task]").length === 2', 'Tasks'); }
        if (width <= 600 && act === 'all') {
          const head = await page(() => { const b = q157('#btn-stop-all-bgtasks'); const [i, t] = [q157('svg', b), q157('span', b)].map((n) => n.getBoundingClientRect());
            return { beside: i.right <= t.left + 1 && Math.abs((i.top + i.bottom) / 2 - (t.top + t.bottom) / 2) <= 2, h: box157(b).h }; });
          assert.ok(head.beside && head.h >= 44, '#157 the Stop All icon sits beside its label: ' + JSON.stringify(head));
          await shoot('phone-tasks');
        }
        await page((reply) => { window.say157 = true; window.reply157 = async () => reply; q157('#toast-stack').replaceChildren(); }, reply);
        if (act === 'all') await press(width > 600 ? '#ide-bgtasks-stop-all' : '#btn-stop-all-bgtasks');
        else await press(width > 600 ? pcTask : '#bg-tasks-popover [data-bg-act="stop-task"][data-task-id="t157b"]');
        await wait('toasts157().length > 0', 'the answer');
        return page(() => ({ toast: toasts157().at(-1),
          left: (window.__theoTestWs.getState().rows.find((r) => r.id === 'par157-2').bgTasks || []).filter((t) => t.state === 'running').map((t) => t.id) }));
      };
      for (const width of [1440, 390]) {
        let r = await answer(width, 'one', own({ ok: true, subAction: 'cancelBgTask', taskId: 't157b', stopped: true }));
        assert.match(r.toast, /^Stopped "Check index"/);
        assert.deepStrictEqual(r.left, ['t157a']);
        r = await answer(width, 'one', own({ ok: true, subAction: 'cancelBgTask', taskId: 't157b', stopped: false, ended: true }));
        assert.match(r.toast, /^"Check index" had already ended/, '#157 already over is not called stopped');
        assert.deepStrictEqual(r.left, ['t157a'], '#157 and it leaves the running list');
        r = await answer(width, 'one', own({ ok: false, subAction: 'cancelBgTask', taskId: 't157b', stopped: false, error: 'The PC could not end its process' }));
        assert.match(r.toast, /Could not stop "Check index": The PC could not end its process\. It is still listed/);
        assert.deepStrictEqual(r.left, ['t157a', 't157b']);
        r = await answer(width, 'all', own({ ok: false, subAction: 'cancelAllBgTasks', stopped: false, total: 2, stoppedTaskIds: ['t157a'], endedTaskIds: [], failedTaskIds: ['t157b'], error: '1 of 2 did not stop. The PC could not end its process' }));
        assert.match(r.toast, /Could not stop all of .*1 of 2 did not stop.*What did not stop is still listed/);
        assert.deepStrictEqual(r.left, ['t157b'], '#157 only what ended leaves the list');
        r = await answer(width, 'all', own({ ok: true, subAction: 'cancelAllBgTasks', stopped: false, ended: true, total: 2, stoppedTaskIds: [], endedTaskIds: ['t157a', 't157b'] }));
        assert.match(r.toast, /Nothing was left to stop/);
        assert.deepStrictEqual(r.left, []);
      }
    }

    async function sessionStop() {
      const running = (snap) => { Object.assign(snap.rows[1], { status: 'working', dot: 'running' }); };
      for (const width of [390, 1440]) {
        await boot(width, 844, { change: running });
        await page(() => { const i = q157('#composer-input'); i.focus(); i.value = '/stop'; i.dispatchEvent(new Event('input', { bubbles: true })); });
        await wait('all157("#composer-slash-popover [data-slash-id], #composer-slash-popover button").length > 0', '/stop offered');
        await press('#composer-slash-popover [data-slash-id="/stop"], #composer-slash-popover button');
        await sleep(200);
        const got = await page(() => ({ asked: asked157.slice(), stops: sent157.filter((c) => c.subAction === 'interrupt').length }));
        if (width === 390) {
          assert.strictEqual(got.asked.length, 1, '#157 /stop on a phone asks like its Stop button: ' + JSON.stringify(got));
          assert.match(got.asked[0], /Stop .Build the importer.\?/);
          assert.strictEqual(got.stops, 0, '#157 No keeps it running');
        } else assert.deepStrictEqual([got.asked.length, got.stops], [0, 1], '#157 the PC stops a session at once');
      }
    }

    async function pcActions() {
      await boot(1440, 900, { tab: 'sessions' });
      await page(() => { window.reply157 = async () => ({ ok: true, mode: 'edge_ws', out: { ok: true } }); });
      const act = (id, action, val) => page((id, action, val) => {
        q157('#toast-stack').replaceChildren();
        const b = document.createElement('button');
        Object.assign(b.dataset, { sessAct: action, id, val });
        document.body.append(b);
        b.click();
        b.remove();
      }, id, action, val);
      for (const [id, action, val, field] of [['par157-7', 'pin', 'true', 'pinned'], ['par157-6', 'unread', 'false', 'unread']]) {
        await act(id, action, val);
        await wait('all157("#toast-stack button").some((b) => /undo/i.test(b.innerText))', 'Undo after ' + action + ' on the PC');
        const value = () => page((id, f) => Boolean(window.__theoTestWs.getState().rows.find((r) => r.id === id)[f]), id, field);
        const before = await value();
        await page(() => all157('#toast-stack button').find((b) => /undo/i.test(b.innerText)).click());
        await sleep(300);
        assert.notStrictEqual(await value(), before, '#157 Undo puts back the ' + action);
      }
      // An answer to a request goes out only while the PC that asked can take it.
      const desk = { id: 'desk157', name: 'Desk', local: false, online: false, lastSeen: now - 3600000 };
      const ask = (sessionId) => ({ approvalId: 'ap-' + sessionId, sessionId, kind: 'permission', provider: 'claude', title: 'Other work', detail: 'Run the build' });
      const decide = (sessId) => page(async (sessId) => {
        q157('#toast-stack').replaceChildren();
        sent157.length = 0;
        const b = document.createElement('button');
        Object.assign(b.dataset, { approveAct: 'approve', appId: 'ap-' + sessId, sessId, prov: 'claude' });
        document.body.append(b);
        b.click();
        b.remove();
        await new Promise((r) => setTimeout(r, 200));
        return { sent: sent157.filter((c) => c.type === 'approve').length, toast: toasts157().join(' ') };
      }, sessId);
      await boot(1440, 900, { change: (snap) => {
        snap.devices.push(desk);
        Object.assign(snap.rows[5], { deviceId: desk.id, deviceName: desk.name, unread: false });
        Object.assign(snap.rows[6], { archived: true, bgTasks: [task('t157z', 'Serve the site')] });
        snap.approvals = [...['par157-7', 'par157-6', 'par157-3', 'late157'].map(ask), { ...ask('gone157'), deviceId: desk.id }];
      } });
      await link('offline');
      const away = await decide('par157-3');
      await link('');
      assert.strictEqual(away.sent, 0, '#157 the PC sends no approval while it is disconnected');
      assert.match(away.toast, /Reconnect and refresh this request/);
      for (const id of ['par157-6', 'gone157']) {
        const gone = await decide(id);
        assert.ok(gone.sent === 0 && /Reconnect and refresh/.test(gone.toast), '#157 nor to a PC that is away, with or without the session row: ' + JSON.stringify([id, gone]));
      }
      for (const [id, reason] of [['par157-3', 'once connected'], ['par157-7', 'for a session in history'], ['late157', 'before the session row arrives']]) {
        assert.strictEqual((await decide(id)).sent, 1, '#157 the PC answers a request ' + reason);
      }
      // A session in history can still have a task running; the PC offers its Stop and sends it.
      await page(() => { window.say157 = true; sent157.length = 0; asked157.length = 0;
        const b = document.createElement('button');
        Object.assign(b.dataset, { bgAct: 'stop-task', sessId: 'par157-7', taskId: 't157z', prov: 'claude' });
        document.body.append(b); b.click(); b.remove(); });
      await wait('sent157.length > 0', 'the stop of a task in history');
      assert.deepStrictEqual(await page(() => [asked157.length, sent157[0].subAction, sent157[0].taskId]), [1, 'cancelBgTask', 't157z']);
      // Shown twice nowhere: with the sidebar on screen, Pulse leaves its notices and the sign-in to it.
      const once = await page(() => ({ side: all157('#ide-host-health-stack .ide-health-card').length, pulse: all157('.pulse-host-notice').length,
        login: all157('.ide-pending-login-banner').length, why: all157('.ide-rl-why').length }));
      assert.deepStrictEqual(once, { side: 2, pulse: 0, login: 1, why: 0 }, '#157 the PC shows each notice once');
      await boot(820, 1180, { tab: 'pulse' });
      const tablet = await page(() => ({ side: all157('#ide-host-health-stack .ide-health-card').length, pulse: all157('.pulse-host-notice').length,
        login: all157('.ide-pending-login-banner').length, details: all157('#pulse-acct-details-btn').length }));
      assert.deepStrictEqual(tablet, { side: 0, pulse: 2, login: 1, details: 1 }, '#157 a tablet has no sidebar, so Pulse carries them');
    }

    try {
      const only = process.env.THEO_CHECK_157;
      for (const part of [phoneAccounts, phoneList, phoneChat, stops, sessionStop, pcActions]) {
        if (only && !only.split(',').includes(part.name)) continue;
        await part();
        console.log('#157 ' + part.name + ' ok');
      }
      // Commits a stalled branch still holds stay on screen on a phone; only the hours pill gives way.
      await boot(390, 844);
      const pills = await page(() => {
        const host = document.createElement('div');
        host.append(...['uw-stale-pill', 'uw-stale-pill uw-ahead'].map((c) => Object.assign(document.createElement('span'), { className: c, textContent: '+3' })));
        document.body.append(host);
        const shown = [...host.children].map((n) => getComputedStyle(n).display !== 'none');
        host.remove();
        return shown;
      });
      assert.deepStrictEqual(pills, [false, true], '#157 the count of commits not shipped stays on a phone');
      console.log('[PASS] Adversarial #157: the PC and the phone show the same facts and act the same way, and a stop says what the PC did');
    } finally {
      [srv.mockStatePayload, srv.mockThreadHandler] = previous;
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(150);
      await page((keys) => keys.forEach((k) => localStorage.removeItem(k)), keys);
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'page put back');
    }
  }
};
