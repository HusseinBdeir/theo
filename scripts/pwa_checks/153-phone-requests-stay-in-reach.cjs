'use strict';

// Adversarial #153: THEO Mobile Wave 2, requests on a phone. Touch, mock PC and mock dispatcher only.
// A waiting worker stays in reach while its family or group is closed. Reading a request or its
// alert never decides. A repeated or stale decision is not sent. A refresh cannot move a press.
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
      throw Error('#153 timeout ' + label);
    };
    const now = Date.now();
    const pc = { id: 'pc153', name: 'Studio', local: true, online: true, lastSeen: now };
    const row = (id, title, age, extra = {}) => {
      const at = now - age * 60000;
      return { id, title, at, updatedAt: at, lastWorkedAt: at, provider: 'claude', folder: 'Atlas', model: 'Claude Opus 5.5',
        deviceId: pc.id, deviceName: pc.name, status: 'completed', dot: 'idle', stepCount: 4, open: false, unread: false, ...extra };
    };
    const working = { status: 'working', dot: 'running' };
    const waiting = { status: 'waiting', dot: 'waiting' };
    const ask = (id, session, title, detail, age) => ({ id, approvalId: id, sessionId: session, provider: 'claude', title,
      kind: 'command', toolName: 'Write', detail, createdAt: now - age * 60000 });
    // Two families. One is in Today and one in a named group. Each has one worker waiting for an approval.
    const state = () => ({
      ok: true, generatedAt: now, device: { ...pc, role: 'host' }, devices: [pc], workspaces: [],
      groups: [{ id: 'grp153', name: 'Release week', collapsed: true }],
      providers: { claude: { signedIn: true, models: ['Claude Opus 5.5'], account: { email: 'fixture153@example.com' } } },
      approvals: [
        ask('ask153', 'proof153', 'Review export', 'Replace preview.pdf in Atlas with the new export', 3),
        ask('ask153b', 'signoff153', 'Sign off report', 'Publish the Orchid report to the shared folder', 21)
      ],
      rows: [
        row('launch153', 'Launch checklist', 2, working),
        row('proof153', 'Review export', 3, { ...waiting, parentId: 'launch153' }),
        row('audit153', 'Audit links', 4, { ...working, parentId: 'launch153' }),
        row('checks153', 'Run checks', 5, { parentId: 'launch153' }),
        row('exportA153', 'Polish export', 6, { unread: true, dot: 'unread' }),
        row('exportB153', 'Polish export', 7, { folder: 'Orchid', unread: true, dot: 'unread' }),
        row('exportC153', 'Polish export', 8, { folder: 'Harbor' }),
        row('build153', 'Build phone preview', 9, working),
        ...Array.from({ length: 5 }, (_, n) => row('notes153-' + n, 'Meeting notes ' + (n + 1), 10 + n, { folder: 'Juniper' })),
        row('nightly153', 'Nightly sync', 20, { ...working, folder: 'Orchid', group: 'grp153' }),
        row('signoff153', 'Sign off report', 21, { ...waiting, folder: 'Orchid', group: 'grp153', parentId: 'nightly153' }),
        row('tidy153', 'Tidy logs', 22, { folder: 'Orchid', group: 'grp153', parentId: 'nightly153' })
      ]
    });
    const closed = { collapsedParentSessions: { launch153: true, nightly153: true }, collapsedSessionGroups: { grp153: true },
      notif: { standaloneSessions: true, parentSessions: true, subSessions: true } };
    const keys = ['theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_composer_drafts_v1',
      'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1'];

    function install() {
      const T = window.t153 = { sent: [], reply: null };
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
      // One element per conversation, whatever list draws it.
      T.rows = id => T.all('#view-sessions [data-session-id]').filter(el =>
        !el.parentElement.closest('[data-session-id]') && (!id || el.dataset.sessionId === id));
      T.reviews = id => T.rows(id).flatMap(el => T.all('button', el)
        .filter(b => b.dataset.reviewRequest || /^review\b/i.test(T.name(b))));
      T.review = id => T.reviews(id)[0];
      T.title = id => { const el = T.rows(id)[0]; return el && (el.querySelector('.sess-title') || el); };
      T.shown = el => {
        if (!T.visible(el)) return false;
        const top = T.visible(T.q('#phone-scope')) ? T.q('#phone-scope').getBoundingClientRect().bottom : 0;
        const bar = T.q('#phone-toolbar');
        const bottom = T.visible(bar) ? bar.getBoundingClientRect().top : innerHeight;
        const r = el.getBoundingClientRect();
        return r.top >= top - 1 && r.bottom <= bottom + 1;
      };
      T.decisions = container => T.all(container + ' [data-approve-act]').map(el => {
        const b = el.getBoundingClientRect();
        return [el.dataset.approveAct, el.dataset.sessId, el.dataset.appId, !el.disabled &&
          Math.min(b.width, b.height) >= 44 && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))];
      }).sort();
      T.pending = () => window.__theoTestWs.getState().approvals.map(a => a.approvalId).sort();
      // Everything a tap can open over the list: a sheet, the row menu or a conversation.
      T.surfaces = () => [...Array.from(document.querySelectorAll('dialog[open]'), d => d.id || d.className),
        ...(T.visible(T.q('#ide-context-menu')) ? ['ide-context-menu'] : []),
        ...(T.visible(T.q('#view-chat.active')) ? ['chat ' + (T.q('#phone-thread').dataset.thread || '')] : [])];
      T.said = () => [T.q('#toast-stack')?.innerText || '', T.q('#phone-review').open ? T.q('#phone-review').innerText : '',
        ...JSON.parse(sessionStorage.getItem('theo_toast_history_v1') || '[]').map(t => t.text || '')].join('\n');
      // The mock dispatcher. Nothing reaches a transport. Every command is recorded.
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__THEO_TEST_QUARANTINE_RES = async cmd => {
        T.sent.push([cmd.type, cmd.decision || cmd.action || '', cmd.sessionId || '', cmd.approvalId || '']);
        return T.reply ? T.reply(cmd) : { ok: false, noRetry: true, error: 'Unexpected fixture command' };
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
    const boot = async (snap = state(), prefs = closed, alerts = []) => {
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
      await page((snap, threads, prefs, alerts, keys) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        keys.forEach(key => localStorage.removeItem(key));
        if (alerts.length) localStorage.setItem('theo_remote_notifications_v1', JSON.stringify(alerts));
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({ activeTab: 'sessions', themeUserSet: true, theme: 'light',
          sound: false, customBridgeUrl: location.origin, cloudUrl: location.origin + '/store', cloudKey: 'fixture-153',
          openEditorTabs: [], ...prefs }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads, updatedAt: Date.now() }));
      }, snap, threads, prefs, alerts, keys);
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'boot');
      await page(install);
      await wait('t153.rows().length > 0', 'Sessions list');
      await sleep(320);
      taps = 0;
    };
    // A target is a selector, or [finder, id] for t153.review, t153.title and t153.rows.
    const point = (target, scroll = false) => page((target, scroll) => {
      const el = typeof target === 'string' ? t153.all(target)[0] : [t153[target[0]](target[1])].flat()[0];
      if (!t153.visible(el) || el.disabled) return null;
      if (scroll) el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const b = el.getBoundingClientRect();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      const over = document.elementFromPoint(x, y);
      return { x, y, hit: el.contains(over), over: over?.id || over?.className || over?.tagName };
    }, target, scroll);
    const touch = async (type, p) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y }] });
    const tap = async (target, scroll = false) => {
      const p = await point(target, scroll);
      assert.ok(p?.hit, '#153 reachable ' + JSON.stringify(target) + ' ' + JSON.stringify(p));
      await touch('touchStart', p);
      await touch('touchEnd', p);
      taps++;
      await sleep(240);
      return p;
    };
    // The PC's next snapshot, drawn the way a live frame draws it.
    const draw = async next => {
      srv.mockStatePayload = next;
      await page(next => {
        const test = window.__theoTestWs;
        Object.assign(test.getState(), { approvals: next.approvals, rows: next.rows });
        test.renderAll();
      }, next);
    };
    const sent = () => evalJs('t153.sent');
    // Folding a named group tells the PC, as it always has. Nothing else may go out.
    const quiet = async (label, allowed = []) => assert.deepStrictEqual((await sent()).filter(c => !allowed.includes(c[1])), [],
      '#153 nothing sent while ' + label);
    const count = () => evalJs('t153.q("#phone-waiting").innerText.trim()');
    const sheet = () => page(() => ({ open: t153.q('#phone-review').open, decisions: t153.decisions('#phone-review'),
      text: t153.q('#phone-review').innerText, focus: !!document.activeElement?.matches('[data-approve-act]') }));
    // Home to the request's Review: directly when its row shows one, else through Needs you.
    const reach = async id => {
      taps = 0;
      if (!await evalJs('!!t153.review(' + JSON.stringify(id) + ')')) await tap('[data-phone-status="needs_input"]');
      await tap(['review', id], true);
      await wait('t153.q("#phone-review").open', 'Review for ' + id);
      assert.ok(taps <= 2, '#153 at most two taps from home to the request of ' + id + ', took ' + taps);
    };
    const proof = [['approve', 'proof153', 'ask153', true], ['reject', 'proof153', 'ask153', true]];
    const signoff = [['approve', 'signoff153', 'ask153b', true], ['reject', 'signoff153', 'ask153b', true]];

    async function reviewInTwoTaps() {
      await boot();
      assert.strictEqual(await count(), '2', '#153 both waiting workers are counted with their families closed');
      await reach('proof153');
      const shown = await sheet();
      assert.deepStrictEqual(shown.decisions, proof, '#153 the sheet offers this request and no other');
      assert.match(shown.text, /Replace preview\.pdf in Atlas with the new export/);
      assert.ok(!shown.focus, '#153 opening Review does not rest focus on a decision');
      // Back must dismiss Review even when Sessions is the first page opened.
      const leave = { Close: () => tap('#phone-review [data-phone-close]'),
        Back: () => evalJs('history.back()'),
        Escape: async () => { for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); } };
      for (const [how, dismiss] of Object.entries(leave)) {
        if (!(await sheet()).open) await reach('proof153');
        await dismiss();
        await sleep(350);
        assert.ok(!(await sheet()).open && await evalJs('t153.visible(t153.q("#view-sessions.active"))'), '#153 ' + how + ' dismisses Review and stays on Sessions');
        assert.deepStrictEqual(await evalJs('t153.pending()'), ['ask153', 'ask153b'], '#153 ' + how + ' leaves both requests waiting');
      }
      assert.strictEqual(await count(), '2');
      await quiet('reading and dismissing a request');
    }

    async function closedFamilyShowsWaitingWorker() {
      await boot();
      const home = await page(() => {
        const toggle = t153.all('#view-sessions [data-sub-toggle="launch153"]')[0];
        const worker = t153.rows('proof153');
        const side = el => { const r = el.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); };
        return { expanded: toggle?.getAttribute('aria-expanded'), toggle: toggle ? t153.name(toggle) : '',
          worker: worker.map(el => [t153.shown(el), el.innerText.replace(/\s+/g, ' ')]),
          review: t153.reviews('proof153').map(t153.name), done: t153.rows('checks153').length,
          touch: [toggle, ...t153.reviews('proof153')].filter(Boolean).map(side) };
      });
      assert.strictEqual(home.expanded, 'false', '#153 the family starts closed');
      assert.ok(/\b3\b/.test(home.toggle) && /worker|linked|session/i.test(home.toggle), '#153 the parent names its worker count: ' + home.toggle);
      assert.strictEqual(home.worker.length, 1, '#153 a waiting worker shows once while its family is closed');
      assert.ok(home.worker[0][0], '#153 the waiting worker is on the first screen');
      assert.match(home.worker[0][1], /Launch checklist/, '#153 a worker shown outside its family names its parent');
      assert.strictEqual(home.done, 0, '#153 a finished worker stays inside the closed family');
      assert.strictEqual(home.review.length, 1, '#153 one Review for the request');
      assert.match(home.review[0], /^review\b/i);
      assert.ok(home.touch.every(side => side >= 44), '#153 the worker toggle and Review are 44px touch targets: ' + home.touch);
      await reach('proof153');
      assert.strictEqual(taps, 1, '#153 one tap from home to the request of a closed family');
      assert.deepStrictEqual((await sheet()).decisions, proof);
      await tap('#phone-review [data-phone-close]');
      // One tap on the parent exposes its workers. The waiting one is never drawn twice.
      taps = 0;
      await tap('[data-sub-toggle="launch153"]');
      const open = await page(() => ['proof153', 'audit153', 'checks153'].map(id => t153.rows(id).length));
      assert.deepStrictEqual([taps, open], [1, [1, 1, 1]], '#153 one tap shows every worker once');
      await tap('[data-sub-toggle="launch153"]');
      assert.deepStrictEqual(await page(() => ['proof153', 'checks153'].map(id => t153.rows(id).length)), [1, 0],
        '#153 closing the family keeps the waiting worker');
      await quiet('opening and closing a family');
    }

    async function closedGroupKeepsRequest() {
      await boot();
      const group = '#view-sessions .session-group-toggle[data-group-id="grp153"]';
      const header = () => page(group => {
        const toggle = t153.q(group);
        return { expanded: toggle.getAttribute('aria-expanded'), review: t153.reviews('signoff153').length,
          says: [toggle.innerText, ...Array.from(toggle.querySelectorAll('[aria-label]'), el => el.getAttribute('aria-label'))].join(' ') };
      }, group);
      const told = h => h.review > 0 || /need|waiting|request|review/i.test(h.says);
      const start = await header();
      assert.strictEqual(start.expanded, 'false', '#153 the group starts closed');
      assert.ok(told(start), '#153 a closed group still says a request waits inside: ' + start.says);
      await reach('signoff153');
      const shown = await sheet();
      assert.deepStrictEqual(shown.decisions, signoff);
      assert.match(shown.text, /Publish the Orchid report/);
      await tap('#phone-review [data-phone-close]');
      if (await evalJs('t153.q(\'[data-phone-status="needs_input"]\').getAttribute("aria-pressed") === "true"')) await tap('[data-phone-status="all"]');
      // A named group is two taps away, and folding it again hides no request.
      taps = 0;
      await tap('#phone-jump');
      await tap('#phone-groups [data-jump-group="grp153"]', true);
      await wait('t153.q(' + JSON.stringify(group) + ').getAttribute("aria-expanded") === "true"', 'jump opens the group');
      assert.strictEqual(taps, 2, '#153 two taps to a named group');
      assert.ok(await page(group => t153.shown(t153.q(group)) && t153.rows('nightly153').length === 1, group), '#153 the group is in view');
      await tap(group, true);
      const folded = await header();
      assert.strictEqual(folded.expanded, 'false');
      assert.ok(told(folded) && await count() === '2', '#153 folding the group keeps its request counted and named');
      await reach('signoff153');
      await tap('#phone-review [data-phone-close]');
      assert.deepStrictEqual(await evalJs('t153.pending()'), ['ask153', 'ask153b']);
      await quiet('folding and jumping to a group', ['groupToggle']);
    }

    async function alertNeverDecides() {
      const tag = 'theo-app-proof153';
      await boot(state(), closed, [{ id: tag, tag, title: 'Approval Needed · Review export',
        body: 'Replace preview.pdf in Atlas with the new export', threadId: 'proof153', provider: 'claude', tab: 'chat', ts: Date.now(), checked: false }]);
      await tap('.phone-menu-trigger');
      await tap('#phone-menu-alerts');
      await wait('t153.visible(t153.q("#notif-modal"))', 'Alerts');
      const alerts = await page(() => t153.all('#notif-modal-body [data-notif-open]')
        .filter(el => /Review export|Replace preview\.pdf/.test(el.innerText)).map(el => el.dataset.notifOpen));
      assert.strictEqual(alerts.length, 1, '#153 one alert for the worker request');
      await tap('#notif-modal-body [data-notif-open="' + alerts[0] + '"]', true);
      await wait('t153.q("#phone-review").open || t153.q("#phone-thread").dataset.thread === "proof153"', 'the alert opens its request');
      await sleep(300);
      const where = (await sheet()).open ? '#phone-review' : '#view-chat';
      assert.deepStrictEqual(await evalJs('t153.decisions(' + JSON.stringify(where) + ')'), proof, '#153 the alert leads to its own request, undecided');
      assert.deepStrictEqual(await evalJs('t153.pending()'), ['ask153', 'ask153b'], '#153 opening an alert approves nothing');
      if (where === '#phone-review') await tap('#phone-review [data-phone-close]');
      else await evalJs('history.back()');
      await wait('t153.visible(t153.q("#view-sessions.active")) && !t153.q("#phone-review").open', 'back on Sessions');
      await sleep(300);
      assert.strictEqual(await count(), '2', '#153 reading an alert leaves the request waiting');
      assert.deepStrictEqual((await sent()).filter(c => c[0] === 'approve'), []);
    }

    async function oneDecision() {
      await boot();
      await page(() => {
        t153.reply = cmd => cmd.type !== 'approve' ? { ok: false, noRetry: true, error: 'Unexpected fixture command' }
          : new Promise(done => setTimeout(() => done({ ok: true, mode: 'local', out: { resolved: true } }), 250));
      });
      await reach('proof153');
      const p = await point('#phone-review [data-approve-act="approve"]');
      assert.ok(p?.hit, '#153 Approve is reachable');
      for (let n = 0; n < 2; n++) {
        await touch('touchStart', p);
        await touch('touchEnd', p);
        await sleep(60);
      }
      await wait('!t153.pending().includes("ask153")', 'the decision is confirmed');
      await sleep(350);
      assert.deepStrictEqual((await sent()).filter(c => c[0] === 'approve'), [['approve', 'approve', 'proof153', 'ask153']],
        '#153 a double tap sends one decision');
      assert.deepStrictEqual(await evalJs('t153.pending()'), ['ask153b'], '#153 the other request keeps waiting');
      if ((await sheet()).open) assert.deepStrictEqual((await sheet()).decisions, signoff);
    }

    async function repeatedRequest() {
      // Two copies of a PC's list can carry one request. It stays one request.
      const twice = state();
      twice.approvals.push({ ...twice.approvals[0] });
      await boot(twice);
      assert.strictEqual(await count(), '2', '#153 a request reported twice is counted once');
      if (!await evalJs('!!t153.review("proof153")')) await tap('[data-phone-status="needs_input"]');
      assert.strictEqual(await evalJs('t153.reviews("proof153").length'), 1, '#153 a request reported twice shows one Review');
      await tap(['review', 'proof153'], true);
      await wait('t153.q("#phone-review").open || t153.q("#phone-thread").dataset.thread === "proof153"', 'the repeated request opens once');
      await sleep(300);
      const shown = await sheet();
      if (shown.open) assert.deepStrictEqual(shown.decisions, proof, '#153 one pair of decisions for a request reported twice');
      assert.deepStrictEqual((await sent()).filter(c => c[0] === 'approve'), []);
    }

    async function requestBeforeItsSession() {
      // A refresh can carry a request before its session. It is counted and shown, and answered only once the session is there.
      const ghost = ask('ask153g', 'ghost153', 'Archive notes', 'Archive the Harbor meeting notes', 0);
      const early = state();
      early.approvals.push(ghost);
      await boot(early);
      const before = await page(() => ({ count: t153.q('#phone-waiting').innerText.trim(),
        told: /Archive the Harbor meeting notes/.test(t153.q('#sessions-full-list').innerText),
        answerable: t153.all('#view-sessions [data-review-request="a:ask153g"], #view-sessions [data-app-id="ask153g"]').length }));
      assert.deepStrictEqual(before, { count: '3', told: true, answerable: 0 }, '#153 a request ahead of its session is counted and shown, with no answer yet');
      const next = state();
      next.approvals.push(ghost);
      next.rows.unshift(row('ghost153', 'Archive notes', 0, { ...waiting, folder: 'Harbor' }));
      await draw(next);
      await wait('t153.rows("ghost153").length === 1', 'the session arrives');
      assert.strictEqual(await count(), '3', '#153 the arriving session does not count its request twice');
      await reach('ghost153');
      assert.deepStrictEqual((await sheet()).decisions, [['approve', 'ghost153', 'ask153g', true], ['reject', 'ghost153', 'ask153g', true]]);
      await tap('#phone-review [data-phone-close]');
      await quiet('a request arriving before its session');
    }

    async function searchReachesClosedWork() {
      await boot();
      await tap('#sess-search-input');
      await send('Input.insertText', { text: 'tidy logs' });
      await wait('t153.rows().length === 1 && t153.rows("tidy153").length === 1', 'search finds a worker inside a closed family of a closed group');
      taps = 0;
      await tap(['title', 'tidy153']);
      await wait('t153.q("#phone-thread").dataset.thread === "tidy153"', 'the result opens');
      assert.strictEqual(taps, 1, '#153 a search result opens in one tap');
      await quiet('searching closed work');
    }

    async function staleDecisions() {
      const changes = {
        replaced: s => { Object.assign(s.approvals.find(a => a.approvalId === 'ask153'), { id: 'ask153x', approvalId: 'ask153x', detail: 'Delete preview.pdf in Atlas' }); },
        edited: s => { s.approvals.find(a => a.approvalId === 'ask153').detail = 'Delete preview.pdf in Atlas'; },
        withdrawn: s => { s.approvals = s.approvals.filter(a => a.approvalId !== 'ask153'); Object.assign(s.rows.find(r => r.id === 'proof153'), { status: 'working', dot: 'running' }); },
        offline: null
      };
      for (const [name, change] of Object.entries(changes)) {
        await boot();
        await reach('proof153');
        const next = state();
        if (change) {
          change(next);
          await draw(next);
        } else await page(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); });
        await sleep(200);
        // The sheet may still show what was read. Its answer must not go out.
        const approve = '#phone-review [data-approve-act="approve"][data-app-id="ask153"]';
        const offered = await point(approve);
        if (offered?.hit) await tap(approve);
        await sleep(350);
        assert.deepStrictEqual((await sent()).filter(c => c[0] === 'approve'), [], '#153 a ' + name + ' request sends no decision');
        // A disconnected phone may keep the sheet for after reconnecting. A request the PC changed is gone.
        const after = await sheet();
        assert.ok(!after.open || !after.decisions.some(d => d[2] === 'ask153'), '#153 a ' + name + ' request is not left open to answer');
        if (offered?.hit) assert.match(await evalJs('t153.said()'), /changed|refresh|reconnect|no longer|answered|offline/i, '#153 says why the ' + name + ' answer did not go');
        if (name === 'replaced') assert.deepStrictEqual(await evalJs('t153.pending()'), ['ask153b', 'ask153x'], '#153 the replacing request still waits');
      }
    }

    async function refreshDuringPress() {
      // The finger goes down, the PC's refresh arrives, the finger lifts. On a phone the tap's click follows the
      // lift a moment later and goes to whatever is under the finger by then. The page's own events model that
      // gap here: a real touch leaves it to the browser, and the order then varies from run to run.
      const pressAndRefresh = async (target, extra) => {
        const p = await point(target, true);
        assert.ok(p?.hit, '#153 reachable before the refresh ' + JSON.stringify(target));
        const finger = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: p.x, clientY: p.y };
        await page(finger => {
          const el = document.elementFromPoint(finger.clientX, finger.clientY);
          t153.finger = { ...finger, el };
          el.dispatchEvent(new PointerEvent('pointerdown', finger));
        }, finger);
        const next = state();
        next.rows.unshift(...extra.rows);
        next.approvals.unshift(...(extra.approvals || []));
        await draw(next);
        await sleep(150);
        return page(async () => {
          const { el, ...finger } = t153.finger;
          (el.isConnected ? el : document).dispatchEvent(new PointerEvent('pointerup', finger));
          await new Promise(done => setTimeout(done, 40));
          const under = document.elementFromPoint(finger.clientX, finger.clientY);
          under?.click();
          await new Promise(done => setTimeout(done, 500));
          return under?.closest('[data-session-id]')?.dataset.sessionId || '';
        });
      };
      const surfaces = () => evalJs('t153.surfaces()');

      // A pinned conversation's request lands above the pressed Review. Pinned work leads every list.
      await boot();
      if (!await evalJs('!!t153.review("proof153")')) await tap('[data-phone-status="needs_input"]');
      const top = () => evalJs('t153.rows("proof153")[0].getBoundingClientRect().top');
      const before = await top();
      let under = await pressAndRefresh(['review', 'proof153'], { rows: [row('urgent153', 'Wipe build cache', 0, { ...waiting, pinned: true, pinnedAt: now })],
        approvals: [ask('ask153u', 'urgent153', 'Wipe build cache', 'Delete every cached Atlas build', 0)] });
      const opened = await sheet();
      let over = await surfaces();
      assert.ok(over.every(s => s === 'phone-review') && (!opened.open || JSON.stringify(opened.decisions) === JSON.stringify(proof)),
        '#153 a press on Review opens that request or nothing after a refresh. It landed on ' + under + ' and opened ' + JSON.stringify([over, opened.decisions]));
      if (opened.open) await tap('#phone-review [data-phone-close]');
      assert.ok(await top() > before + 20, '#153 the fixture moved the pressed row once the refresh was drawn');
      assert.strictEqual(await count(), '3', '#153 the held refresh is drawn after the press and drops no request');
      assert.deepStrictEqual(await evalJs('t153.pending()'), ['ask153', 'ask153b', 'ask153u']);
      await quiet('a refresh under a press on Review');

      // Two newer conversations land above the pressed row.
      await boot();
      under = await pressAndRefresh(['title', 'exportC153'], { rows: [row('newest153', 'Fresh arrival', 0), row('newer153', 'Second arrival', 0)] });
      over = await surfaces();
      assert.ok(!over.length || over.join() === 'chat exportC153',
        '#153 a press on one conversation opens it or nothing after a refresh. It landed on ' + under + ' and opened ' + JSON.stringify(over));
      assert.deepStrictEqual((await sent()).filter(c => c[0] === 'approve'), []);
    }

    async function selection() {
      await boot();
      await tap('[data-phone-status="needs_input"]');
      await tap('#phone-more');
      await tap('#phone-filters #btn-sess-select-toggle', true);
      await wait('t153.q("#view-sessions").classList.contains("is-select-mode")', 'Select mode');
      const control = await point(['review', 'proof153']);
      if (control?.hit) await tap(['review', 'proof153']);
      else await tap(['title', 'proof153'], true);
      const picked = await page(() => ({ review: t153.q('#phone-review').open, chat: t153.visible(t153.q('#view-chat.active')),
        selected: t153.rows('proof153')[0]?.getAttribute('aria-selected'), count: t153.q('#sess-bulk-count').innerText.trim() }));
      assert.deepStrictEqual(picked, { review: false, chat: false, selected: 'true', count: '1 selected' },
        '#153 while selecting, a tap on a waiting row selects it and opens nothing');
      await evalJs('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');
      await wait('!t153.q("#view-sessions").classList.contains("is-select-mode")', 'leave Select mode');
      assert.ok(await evalJs('!!t153.review("proof153")'), '#153 Review returns after selecting');
      await quiet('selecting a waiting row');
    }

    async function onceEach() {
      await boot();
      const lists = {};
      const read = async name => { lists[name] = await page(() => ({ ids: t153.rows().map(el => el.dataset.sessionId),
        requests: t153.reviews().map(b => b.dataset.reviewRequest || t153.name(b) + ' ' + b.closest('[data-session-id]').dataset.sessionId),
        twins: ['exportA153', 'exportB153', 'exportC153'].map(id => t153.rows(id)[0]?.innerText.replace(/\s+/g, ' ') || '') })); };
      await read('closed');
      await tap('#view-sessions .session-group-toggle[data-group-id="grp153"]', true);
      for (const id of ['launch153', 'nightly153']) await tap('[data-sub-toggle="' + id + '"]', true);
      await read('open');
      await tap('[data-phone-status="needs_input"]');
      await read('needs you');
      await tap('#phone-unread');
      await read('unread');
      for (const [name, list] of Object.entries(lists)) {
        assert.strictEqual(new Set(list.ids).size, list.ids.length, '#153 one row per conversation in ' + name + ': ' + list.ids);
        assert.strictEqual(new Set(list.requests).size, list.requests.length, '#153 one Review per request in ' + name + ': ' + list.requests);
      }
      assert.strictEqual(lists.open.ids.length, state().rows.length, '#153 every conversation is listed with groups and families open');
      assert.deepStrictEqual(lists['needs you'].ids.sort(), ['proof153', 'signoff153']);
      assert.deepStrictEqual(lists.unread.ids.sort(), ['exportA153', 'exportB153']);
      const [atlas, orchid, harbor] = lists.open.twins;
      assert.ok(/Atlas/.test(atlas) && /Orchid/.test(orchid) && /Harbor/.test(harbor), '#153 lookalike titles show their project: ' + lists.open.twins);
      await quiet('folding and filtering', ['groupToggle']);
    }

    try {
      const failed = [];
      for (const test of [reviewInTwoTaps, closedFamilyShowsWaitingWorker, closedGroupKeepsRequest, alertNeverDecides,
        oneDecision, repeatedRequest, requestBeforeItsSession, staleDecisions, refreshDuringPress, selection, onceEach, searchReachesClosedWork]) {
        try {
          await test();
        } catch (err) {
          console.error('#153', test.name, err.stack);
          failed.push(test.name);
        }
      }
      assert.deepStrictEqual(failed, [], '#153 failed request scenarios');
      console.log('[PASS] Adversarial #153: a waiting worker stays in reach with its family or group closed, reading a request or its alert never decides, a repeated or stale decision is not sent, and a refresh cannot move a press');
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
