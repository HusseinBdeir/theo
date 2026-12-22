'use strict';

// Adversarial #154: THEO Mobile Wave 2, the two phone layouts. Touch, mock PC and mock dispatcher only.
// Sessions opens Grouped and Focus is one optional switch away. Unread follows the owner across
// projects, an empty filter offers a way out, the counts follow the PC and Back returns to the same row.
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, sleep }) {
    const previous = [srv.mockStatePayload, srv.mockThreadHandler, srv.mockSearchHandler];
    const send = (method, params = {}) => cdp.send(method, params, sessionId);
    const page = (fn, ...args) => evalJs('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const wait = async (expr, label) => {
      for (let n = 0; n < 100; n++) {
        if (await evalJs(expr)) return;
        await sleep(45);
      }
      throw Error('#154 timeout ' + label);
    };
    const now = Date.now();
    const pc = { id: 'pc154', name: 'Studio', local: true, online: true, lastSeen: now };
    const row = (id, title, age, extra = {}) => {
      const at = now - age * 60000;
      return { id, title, at, updatedAt: at, lastWorkedAt: at, provider: 'claude', folder: 'Atlas', model: 'Claude Opus 5.5',
        deviceId: pc.id, deviceName: pc.name, status: 'completed', dot: 'idle', stepCount: 4, open: false, unread: false, ...extra };
    };
    const unread = { unread: true, dot: 'unread' };
    const ask = (id, session, title, detail) => ({ id, approvalId: id, sessionId: session, provider: 'claude', title,
      kind: 'command', toolName: 'Write', detail, createdAt: now - 60000 });
    // One request, the last conversation, running work and 34 unread conversations in two of three projects.
    const state = () => ({
      ok: true, generatedAt: now, device: { ...pc, role: 'host' }, devices: [pc], workspaces: [], groups: [],
      providers: { claude: { signedIn: true, models: ['Claude Opus 5.5'], account: { email: 'fixture154@example.com' } } },
      approvals: [ask('ask154', 'review154', 'Approve deploy plan', 'Replace deploy.yml in Atlas')],
      rows: [
        row('review154', 'Approve deploy plan', 1, { status: 'waiting', dot: 'waiting' }),
        row('last154', 'Draft release notes', 2),
        row('run154', 'Build phone preview', 3, { status: 'working', dot: 'running', folder: 'Orchid' }),
        row('feedback154', 'Summarise feedback', 4, unread),
        row('vendors154', 'Compare vendors', 5, unread),
        row('offsite154', 'Plan offsite', 6, { ...unread, folder: 'Orchid' }),
        row('budget154', 'Check budget', 7, { ...unread, folder: 'Orchid' }),
        ...Array.from({ length: 30 }, (_, n) => row('road154-' + n, 'Roadmap review ' + (n + 1), 10 + n, unread)),
        ...Array.from({ length: 6 }, (_, n) => row('harbor154-' + n, 'Harbor notes ' + (n + 1), 45 + n, { folder: 'Harbor' }))
      ]
    });
    const keys = ['theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_composer_drafts_v1',
      'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1'];

    function install() {
      const T = window.t154 = { sent: [] };
      T.q = selector => document.querySelector(selector);
      T.visible = el => !!el?.getClientRects().length && el.checkVisibility({ visibilityProperty: true });
      T.all = (selector, root = document) => Array.from(root.querySelectorAll(selector)).filter(T.visible);
      // The name a screen reader announces, as far as these controls need it.
      T.name = el => {
        const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
        const text = ids.map(id => document.getElementById(id)?.innerText || '').join(' ').trim() ||
          el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.innerText || '';
        return text.replace(/\s+/g, ' ').trim();
      };
      // A layout choice is found by its name alone: a button, tab or radio called Grouped or Focus.
      T.control = name => T.all('button, [role="tab"], [role="radio"], [role="menuitemradio"], [role="switch"], input[type="radio"]')
        .find(el => new RegExp('^' + name + '\\b', 'i').test(T.name(el)));
      T.on = el => ['aria-pressed', 'aria-selected', 'aria-checked'].some(a => el.getAttribute(a) === 'true') || el.checked === true;
      T.layout = () => ['Grouped', 'Focus'].filter(name => { const el = T.control(name); return el && T.on(el); }).join('+');
      // One element per conversation, whatever list draws it.
      T.rows = id => T.all('#view-sessions [data-session-id]').filter(el =>
        !el.parentElement.closest('[data-session-id]') && (!id || el.dataset.sessionId === id));
      T.ids = () => T.rows().map(el => el.dataset.sessionId);
      T.review = id => T.rows(id).flatMap(el => T.all('button', el)
        .filter(b => b.dataset.reviewRequest || /^review\b/i.test(T.name(b))))[0];
      T.title = id => { const el = T.rows(id)[0]; return el && (el.querySelector('.sess-title') || el); };
      T.band = () => {
        const scope = T.q('#phone-scope'), bar = T.q('#phone-toolbar');
        return [Math.max(T.q('#view-container').getBoundingClientRect().top, T.visible(scope) ? scope.getBoundingClientRect().bottom : 0),
          T.visible(bar) ? bar.getBoundingClientRect().top : innerHeight];
      };
      T.shown = id => {
        const [top, bottom] = T.band();
        return T.rows(id).some(el => { const r = el.getBoundingClientRect(); return r.top >= top - 1 && r.bottom <= bottom + 1; });
      };
      // Where the list is: its first row in view and one further down to open.
      T.place = () => {
        const [top, bottom] = T.band();
        const rows = T.rows().map(el => { const r = el.getBoundingClientRect(); return { id: el.dataset.sessionId, y: r.top, end: r.bottom }; });
        const inside = rows.filter(r => r.y >= top && r.end <= bottom);
        return { first: rows.find(r => r.end > top + 1), pick: inside[3]?.id, scroll: T.q('#view-container').scrollTop };
      };
      T.filters = () => ({ query: T.q('#sess-search-input').value, project: T.q('#phone-project').value,
        unread: T.q('#phone-unread').getAttribute('aria-pressed') });
      T.pending = () => window.__theoTestWs.getState().approvals.map(a => a.approvalId).sort();
      // The mock dispatcher. Marking a conversation read is the one routine command. All are recorded.
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__THEO_TEST_QUARANTINE_RES = async cmd => {
        T.sent.push([cmd.type, cmd.decision || cmd.action || '']);
        return cmd.type === 'sessionAction' && cmd.action === 'unread' ? { ok: true, mode: 'quarantined' }
          : { ok: false, noRetry: true, error: 'Unexpected fixture command' };
      };
      window.confirm = () => false;
      window.open = () => { T.sent.push(['external']); return null; };
      const local = window.fetch.bind(window);
      window.fetch = async (url, init) => {
        const req = new URL(url.url || url, location.href);
        const method = init?.method || url.method || 'GET';
        if (req.origin === location.origin && method === 'POST' && req.pathname === '/api/suggest-prompt')
          return Response.json({ ok: true, prompt: '' });
        if (req.origin !== location.origin || !['GET', 'HEAD'].includes(method)) {
          T.sent.push([method, req.pathname]);
          return new Response('{"ok":false}', { status: 403 });
        }
        return local(url, init);
      };
    }

    let taps = 0;
    const boot = async (snap = state()) => {
      srv.mockStatePayload = snap;
      srv.mockSearchHandler = () => ({ ok: true, results: [] });
      const threads = Object.fromEntries(snap.rows.map(r => [r.id, { ...r, messages: [
        { role: 'user', id: r.id + '-u', text: 'Start ' + r.title },
        { role: 'assistant', id: r.id + '-a', text: 'Working on ' + r.title + '.' }
      ] }]));
      srv.mockThreadHandler = params => threads[params.get('id')];
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page((snap, threads, keys) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        keys.forEach(key => localStorage.removeItem(key));
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'sessions', themeUserSet: true, theme: 'light',
          sound: false, customBridgeUrl: location.origin, cloudUrl: location.origin + '/store', cloudKey: 'fixture-154',
          openEditorTabs: [], selectedThreadId: 'last154', lastReplyThreadId: 'last154' }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
      }, snap, threads, keys);
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'boot');
      await page(install);
      await wait('t154.rows().length > 0', 'Sessions list');
      await sleep(320);
      taps = 0;
    };
    // A target is a selector, or [finder, name or id] for t154.control, t154.review and t154.title.
    const point = (target, scroll = false) => page((target, scroll) => {
      const el = typeof target === 'string' ? t154.all(target)[0] : t154[target[0]](target[1]);
      if (!t154.visible(el) || el.disabled) return null;
      if (scroll) el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const b = el.getBoundingClientRect();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      const over = document.elementFromPoint(x, y);
      return { x, y, w: b.width, h: b.height, hit: el.contains(over), over: over?.id || over?.className || over?.tagName };
    }, target, scroll);
    const tap = async (target, scroll = false) => {
      const p = await point(target, scroll);
      assert.ok(p?.hit, '#154 reachable ' + JSON.stringify(target) + ' ' + JSON.stringify(p));
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      taps++;
      await sleep(240);
      return p;
    };
    const sent = () => evalJs('t154.sent');
    const routine = c => c[0] === 'sessionAction' && c[1] === 'unread';
    const quiet = async label => assert.deepStrictEqual((await sent()).filter(c => !routine(c)), [], '#154 nothing sent while ' + label);
    const ids = async () => (await evalJs('t154.ids()')).sort();
    const expected = keep => state().rows.filter(keep).map(r => r.id).sort();
    const text = selector => page(s => t154.q(s).innerText.trim(), selector);
    // The project list is a system picker on a phone. Set it the way a pick does.
    const project = async name => {
      await tap('#phone-more');
      await page(name => {
        const picker = t154.q('#phone-project');
        if (!t154.visible(picker)) throw Error('Missing project filter');
        picker.value = name;
        picker.dispatchEvent(new Event('change', { bubbles: true }));
      }, name);
      if (await evalJs('t154.q("#phone-filters").open')) await tap('#phone-filters [data-phone-close]', true);
      await sleep(200);
    };
    // Home to a layout: its control shows on Sessions, or behind Filters.
    const choose = async name => {
      taps = 0;
      const found = '!!t154.control(' + JSON.stringify(name) + ')';
      if (!await evalJs(found)) await tap('#phone-more');
      assert.ok(await evalJs(found), '#154 a control named ' + name + ' within two taps of Sessions');
      const p = await tap(['control', name], true);
      assert.ok(taps <= 2 && Math.min(p.w, p.h) >= 44, '#154 ' + name + ' is at most two taps away on a 44px target: ' + JSON.stringify([taps, p.w, p.h]));
      assert.strictEqual(await evalJs('t154.layout()'), name, '#154 ' + name + ' reads as the chosen layout');
      if (await evalJs('t154.q("#phone-filters").open')) await tap('#phone-filters [data-phone-close]', true);
    };
    const refresh = async (next, ready, label) => {
      srv.mockStatePayload = next;
      await page(next => {
        const test = window.__theoTestWs;
        Object.assign(test.getState(), { approvals: next.approvals, rows: next.rows });
        test.renderAll();
      }, next);
      await wait(ready, label);
    };
    const open = async id => {
      taps = 0;
      await tap(['title', id]);
      await wait('t154.q("#phone-thread").dataset.thread === ' + JSON.stringify(id), 'open ' + id);
      assert.strictEqual(taps, 1, '#154 a conversation on screen opens in one tap');
    };
    const back = async () => {
      await tap('#view-chat [data-phone-back]');
      await wait('t154.visible(t154.q("#view-sessions.active"))', 'Back to Sessions');
      await sleep(320);
    };
    const same = (before, after, label) => {
      assert.strictEqual(after.first?.id, before.first.id, '#154 ' + label + ': Back keeps the first row in view');
      assert.ok(Math.abs(after.first.y - before.first.y) <= 1, '#154 ' + label + ': within one pixel ' + JSON.stringify([before.first, after.first]));
    };

    async function groupedByDefault() {
      await boot();
      assert.strictEqual(await evalJs('t154.layout()'), 'Grouped', '#154 a phone with no saved choice opens Grouped');
      assert.ok(await evalJs('!!t154.control("Focus")'), '#154 Focus is offered on Sessions');
      assert.deepStrictEqual(await ids(), expected(() => true), '#154 Grouped lists every conversation once');
      await choose('Focus');
      const focus = await page(() => ({ ids: t154.ids(), first: t154.ids()[0], review: !!t154.review('review154'),
        shown: ['review154', 'last154', 'run154'].map(t154.shown) }));
      assert.strictEqual(new Set(focus.ids).size, focus.ids.length, '#154 Focus draws each conversation once: ' + focus.ids);
      assert.ok(focus.first === 'review154' && focus.review, '#154 Focus starts with the request and its Review: ' + focus.ids.slice(0, 4));
      assert.deepStrictEqual(focus.shown, [true, true, true], '#154 the request, the last conversation and running work share the first screen');
      taps = 0;
      await tap(['review', 'review154']);
      await wait('t154.q("#phone-review").open', 'Review from Focus');
      assert.strictEqual(taps, 1, '#154 one tap from Focus to the request');
      await tap('#phone-review [data-phone-close]');
      assert.deepStrictEqual(await evalJs('t154.pending()'), ['ask154']);
      await choose('Grouped');
      assert.deepStrictEqual(await ids(), expected(() => true), '#154 Grouped returns with every conversation');
      await quiet('switching layouts');
    }

    async function layoutKeepsProject() {
      await boot();
      await project('Orchid');
      const orchid = expected(r => r.folder === 'Orchid');
      assert.deepStrictEqual(await ids(), orchid);
      await choose('Focus');
      assert.deepStrictEqual([await ids(), await evalJs('t154.q("#phone-project").value')], [orchid, 'Orchid'], '#154 Focus keeps the chosen project');
      // A search from Focus still reaches a conversation in another project once the project is cleared.
      await project('');
      await tap('#sess-search-input');
      await send('Input.insertText', { text: 'harbor notes 3' });
      await wait('t154.ids().join() === "harbor154-2"', 'search from Focus');
      await tap('#phone-search-cancel');
      assert.strictEqual(await evalJs('t154.layout()'), 'Focus', '#154 Focus is still chosen after a search');
      await choose('Grouped');
      assert.deepStrictEqual(await ids(), expected(() => true));
      await quiet('filtering in Focus');
    }

    async function unreadAcrossProjects() {
      await boot();
      await tap('#phone-unread');
      const scope = async (name, label) => {
        if (name !== null) await project(name);
        const rows = expected(r => r.unread && (!name || r.folder === name));
        assert.deepStrictEqual([await ids(), (await evalJs('t154.filters()')).unread, await text('#phone-unread-count')],
          [rows, 'true', String(rows.length)], '#154 Unread stays on in ' + label);
      };
      await scope(null, 'all projects');
      await scope('Orchid', 'Orchid');
      await scope('Atlas', 'Atlas after Orchid');
      await scope('', 'all projects again');
      // A project with nothing unread says so and offers the way back.
      await project('Harbor');
      assert.deepStrictEqual([await ids(), await text('#phone-unread-count')], [[], '0']);
      assert.match(await text('#sessions-full-list'), /no (?:unread|sessions|conversations)|nothing|caught up/i, '#154 an empty filter explains itself');
      await tap('#phone-clear');
      assert.deepStrictEqual(await ids(), expected(() => true), '#154 clearing an empty filter restores the list');
      assert.deepStrictEqual(await evalJs('t154.filters()'), { query: '', project: '', unread: 'false' });
      const next = state();
      next.rows.push(row('worker154', 'Unread linked worker', 3, { ...unread, parentId: 'feedback154' }));
      await refresh(next, 't154.ids().includes("worker154")', 'linked worker visible with its parent');
      await choose('Focus');
      assert.strictEqual(await text('#phone-unread-count'), '34', '#154 the linked worker adds no unread conversation');
      assert.match(await text('.phone-focus-section:has([data-session-id="feedback154"]) h2'), /Unread\s+34/, '#154 Focus counts the parent once');
      await tap('#phone-unread');
      await scope(null, 'all projects with an unread worker');
      await quiet('filtering across projects');
    }

    async function countsFollowThePc() {
      await boot();
      const counts = () => page(() => ({ waiting: t154.q('#phone-waiting').innerText.trim(), unread: t154.q('#phone-unread-count').innerText.trim(),
        alerts: t154.visible(t154.q('#phone-menu-count-top')) ? t154.q('#phone-menu-count-top').innerText.trim() : '',
        names: [t154.name(t154.q('#phone-unread')), t154.name(t154.q('#phone-top-menu'))] }));
      const start = await counts();
      assert.deepStrictEqual([start.waiting, start.unread], ['1', '34']);
      // Two totals, two names: unread conversations on the filter, unread alerts on the menu.
      assert.ok(/unread/i.test(start.names[0]) && /session|conversation/i.test(start.names[0]) && start.names[0].includes('34'), '#154 ' + start.names[0]);
      assert.ok(/alert/i.test(start.names[1]) && !/session|conversation/i.test(start.names[1]) && start.alerts && start.names[1].includes(start.alerts), '#154 ' + start.names[1]);
      const next = state();
      next.rows.unshift(row('reply154', 'New reply arrived', 0, unread));
      await refresh(next, 't154.q("#phone-unread-count").innerText.trim() === "35"', 'a new unread conversation is counted');
      // The PC answers the request itself. Its Review goes with it.
      next.approvals = [];
      Object.assign(next.rows.find(r => r.id === 'review154'), { status: 'working', dot: 'running' });
      await refresh(next, 't154.q("#phone-waiting").innerText.trim() === ""', 'an answered request leaves the count');
      assert.ok(!await evalJs('!!t154.review("review154")'), '#154 no Review is left for an answered request');
      // A new request on another conversation is counted and two taps away at most.
      next.approvals = [ask('ask154r', 'run154', 'Build phone preview', 'Upload the Orchid preview build')];
      Object.assign(next.rows.find(r => r.id === 'run154'), { status: 'waiting', dot: 'waiting' });
      await refresh(next, 't154.q("#phone-waiting").innerText.trim() === "1"', 'a new request is counted');
      taps = 0;
      if (!await evalJs('!!t154.review("run154")')) await tap('[data-phone-status="needs_input"]');
      await tap(['review', 'run154'], true);
      await wait('t154.q("#phone-review").open', 'Review for the new request');
      assert.ok(taps <= 2 && /Upload the Orchid preview build/.test(await text('#phone-review')), '#154 the new request is two taps away at most');
      await tap('#phone-review [data-phone-close]');
      // Reading every alert clears the alert total only.
      await tap('.phone-menu-trigger');
      await tap('#phone-menu-alerts');
      await wait('t154.visible(t154.q("#notif-modal"))', 'Alerts');
      await tap('#notif-panel-check-all');
      await tap('#notif-modal-close');
      const read = await counts();
      assert.deepStrictEqual([read.alerts, read.unread, read.waiting, await evalJs('t154.pending()')], ['', '35', '1', ['ask154r']],
        '#154 marking alerts read leaves unread conversations and the request as they were');
      await quiet('counts changing');
    }

    async function backToTheSameRow() {
      await boot();
      await project('Atlas');
      await tap('#phone-unread');
      await tap('#sess-search-input');
      await send('Input.insertText', { text: 'roadmap' });
      await wait('t154.ids().length === 30 && t154.ids().every(id => id.startsWith("road154-"))', 'filtered search');
      const settle = top => page(async top => {
        t154.q('#view-container').scrollTop = top;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        return t154.place();
      }, top);
      const before = await settle(640);
      assert.ok(before.scroll > 500 && before.first && before.pick && before.pick !== before.first.id, '#154 a deep filtered list ' + JSON.stringify(before));
      await open(before.pick);
      await back();
      const after = await evalJs('t154.place()');
      assert.deepStrictEqual(await evalJs('t154.filters()'), { query: 'roadmap', project: 'Atlas', unread: 'true' }, '#154 Back keeps the query and both filters');
      same(before, after, 'filtered Grouped list');
      await quiet('opening a filtered result and coming back');
    }

    async function backInFocus() {
      await boot();
      await choose('Focus');
      const before = await page(async () => {
        t154.q('#view-container').scrollTop = 420;
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        return t154.place();
      });
      assert.ok(before.scroll > 300 && before.first && before.pick && before.pick !== before.first.id, '#154 a scrolled Focus list ' + JSON.stringify(before));
      await open(before.pick);
      await back();
      assert.strictEqual(await evalJs('t154.layout()'), 'Focus', '#154 Back returns to Focus');
      same(before, await evalJs('t154.place()'), 'Focus');
      await quiet('opening a conversation from Focus and coming back');
    }

    async function fitsEveryPhoneWidth() {
      // A long right-to-left title on the request must not push Review or the layout switch off the screen.
      const long = state();
      long.rows.find(r => r.id === 'run154').bgTasks = [{ id: 'quiet154', kind: 'bash', state: 'running',
        summary: 'Build phone preview', startedAt: now - 2400000, silentSince: now - 840000 }];
      long.rows.find(r => r.id === 'review154').title = 'مراجعة خطة النشر الطويلة قبل التسليم 日本語 ' + 'Atlas '.repeat(12);
      await boot(long);
      for (const layout of ['Grouped', 'Focus']) {
        if (layout === 'Focus') await choose('Focus');
        for (const [width, height] of [[320, 640], [375, 812], [390, 844], [430, 932]]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
          await sleep(300);
          const fit = await page(() => {
            const box = el => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(Math.min(r.width, r.height))]; };
            const age = t154.rows('run154')[0]?.querySelector('.sess-bgtask-pill [data-silent-since]');
            const timerFits = t154.visible(age) && age.getBoundingClientRect().right <= age.parentElement.getBoundingClientRect().right + 1;
            return { overflow: document.documentElement.scrollWidth - innerWidth, row: box(t154.rows('review154')[0]),
              timerFits,
              controls: [t154.control('Grouped'), t154.control('Focus'), t154.review('review154')].map(el => t154.visible(el) ? box(el) : null) };
          });
          assert.ok(fit.timerFits, '#154 silent timer fits in ' + layout + ' at ' + width + 'px');
          assert.ok(fit.overflow <= 0 && fit.row[0] >= 0 && fit.row[1] <= width &&
            fit.controls.every(c => c && c[0] >= 0 && c[1] <= width && c[2] >= 44), '#154 ' + layout + ' fits ' + width + 'px ' + JSON.stringify(fit));
        }
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await sleep(300);
      }
      await quiet('resizing');
    }

    try {
      const failed = [];
      for (const test of [groupedByDefault, layoutKeepsProject, unreadAcrossProjects, countsFollowThePc, backToTheSameRow, backInFocus, fitsEveryPhoneWidth]) {
        try {
          await test();
        } catch (err) {
          console.error('#154', test.name, err.stack);
          failed.push(test.name);
        }
      }
      assert.deepStrictEqual(failed, [], '#154 failed layout scenarios');
      console.log('[PASS] Adversarial #154: Sessions opens Grouped with Focus one optional switch away, Unread holds across projects, an empty filter offers a way out, counts follow the PC and Back returns to the same row in both layouts');
    } finally {
      [srv.mockStatePayload, srv.mockThreadHandler, srv.mockSearchHandler] = previous;
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page(keys => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        keys.forEach(key => localStorage.removeItem(key));
      }, keys);
    }
  }
};
